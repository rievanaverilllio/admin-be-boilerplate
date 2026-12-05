import { Injectable, type LoggerService } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import pino, { type Logger as PinoLogger } from 'pino';
import type { AppConfig } from '../../config/configuration.js';
import type { EventCodeType } from '../constants/event-codes.constants.js';
import type { ErrorCodeType } from '../errors/error-codes.js';
import { PINO_REDACT_PATHS, pseudonymizeRef, redactLogData } from './log-redaction.js';

export interface StructuredLogFields {
  module?: string;
  event_code?: EventCodeType;
  error_code?: ErrorCodeType;
  error_instance_id?: string;
  correlation_id?: string;
  request_id?: string;
  http_method?: string;
  route_template?: string;
  status_code?: number;
  duration_ms?: number;
  tenant_ref?: string;
  actor_ref?: string;
  exception_class?: string;
  stack?: string;
  [key: string]: unknown;
}

/**
 * Centralized Pino JSON Logger (Specification Part 6 — BE-L1, BE-L4, BE-L7).
 * Writes structured JSON logs to stdout/stderr with mandatory service metadata and redaction.
 */
@Injectable()
export class AppLoggerService implements LoggerService {
  private readonly pinoLogger: PinoLogger;
  private readonly pseudonymSecret: string;

  constructor(configService: ConfigService<AppConfig, true>) {
    const serviceName = configService.get('serviceName', { infer: true });
    const nodeEnv = configService.get('nodeEnv', { infer: true });
    const releaseVersion = configService.get('releaseVersion', { infer: true });
    const logLevel = configService.get('logLevel', { infer: true });
    this.pseudonymSecret = configService.get('logging', { infer: true }).pseudonymSecret;

    const options: pino.LoggerOptions = {
      level: nodeEnv === 'test' && !process.env['ENABLE_TEST_LOGS'] ? 'silent' : logLevel,
      base: {
        service: serviceName,
        environment: nodeEnv,
        release: releaseVersion,
      },
      timestamp: () => `,"timestamp":"${new Date().toISOString()}"`,
      messageKey: 'message',
      formatters: {
        level: (label) => ({ level: label }),
      },
      redact: {
        paths: PINO_REDACT_PATHS,
        censor: '[REDACTED]',
      },
    };

    this.pinoLogger = pino(options);
  }

  pseudonymize(
    prefix: 'tnt' | 'usr' | 'ses' | 'fil' | 'tgt',
    rawValue: string | null | undefined,
  ): string | undefined {
    return pseudonymizeRef(prefix, rawValue, this.pseudonymSecret);
  }

  debug(message: string, fields?: StructuredLogFields | string): void {
    if (!this.pinoLogger.isLevelEnabled('debug')) return;
    const payload = this.normalizeFields(fields);
    this.pinoLogger.debug(payload, message);
  }

  log(message: string, fields?: StructuredLogFields | string): void {
    this.info(message, fields);
  }

  info(message: string, fields?: StructuredLogFields | string): void {
    if (!this.pinoLogger.isLevelEnabled('info')) return;
    const payload = this.normalizeFields(fields);
    this.pinoLogger.info(payload, message);
  }

  warn(message: string, fields?: StructuredLogFields | string): void {
    if (!this.pinoLogger.isLevelEnabled('warn')) return;
    const payload = this.normalizeFields(fields);
    this.pinoLogger.warn(payload, message);
  }

  error(message: string, traceOrFields?: StructuredLogFields | string, context?: string): void {
    if (!this.pinoLogger.isLevelEnabled('error')) return;
    if (typeof traceOrFields === 'string') {
      this.pinoLogger.error(
        redactLogData({
          module: context,
          stack: traceOrFields,
        }),
        message,
      );
      return;
    }

    const payload = this.normalizeFields(traceOrFields, context);
    this.pinoLogger.error(payload, message);
  }

  fatal(message: string, fields?: StructuredLogFields | string): void {
    const payload = this.normalizeFields(fields);
    this.pinoLogger.fatal(payload, message);
  }

  /**
   * Fast-path access logger for pre-sanitized, allowlisted HTTP summary fields
   * emitted by HttpLoggingInterceptor (avoids deep cloning & regex scans per request).
   */
  logAccess(fields: {
    module: 'http.access';
    correlation_id?: string;
    request_id?: string;
    http_method: string;
    route_template: string;
    status_code: number;
    duration_ms: number;
    tenant_ref?: string;
    actor_ref?: string;
  }): void {
    if (!this.pinoLogger.isLevelEnabled('info')) return;
    this.pinoLogger.info(fields, 'HTTP request completed');
  }

  /**
   * Emits a structured operational/security event with canonical BE-L6 event_code.
   */
  logEvent(
    level: 'info' | 'warn' | 'error',
    eventCode: EventCodeType,
    message: string,
    fields: Omit<StructuredLogFields, 'event_code'> = {},
  ): void {
    if (!this.pinoLogger.isLevelEnabled(level)) return;
    const payload = redactLogData({
      ...fields,
      event_code: eventCode,
    });
    this.pinoLogger[level](payload, message);
  }

  private normalizeFields(
    fields?: StructuredLogFields | string,
    fallbackContext?: string,
  ): Record<string, unknown> {
    if (!fields) {
      return fallbackContext ? { module: fallbackContext } : {};
    }
    if (typeof fields === 'string') {
      return { module: fields };
    }
    return redactLogData({
      ...(fallbackContext && !fields.module ? { module: fallbackContext } : {}),
      ...fields,
    });
  }
}

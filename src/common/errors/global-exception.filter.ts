import {
  Catch,
  HttpException,
  HttpStatus,
  Injectable,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import { Prisma } from '@prisma/client';
import type { Response } from 'express';
import { AppLoggerService } from '../logging/app-logger.service.js';
import {
  extractRouteTemplate,
  generateCorrelationId,
  generateErrorReferenceId,
  generateRequestId,
  type AppRequest,
} from '../logging/request-context.js';
import { AppException } from './app-exception.js';
import { ERROR_CATALOG, ErrorCode, type ErrorCodeType } from './error-codes.js';

interface NormalizedError {
  code: ErrorCodeType;
  httpStatus: number;
  message: string;
  fields?: Record<string, string[]>;
  module: string;
  eventCode?: AppException['eventCode'];
  internalDetails?: Record<string, unknown>;
  isInternalError: boolean;
  exceptionClass: string;
  stack?: string;
}

/**
 * Global Exception Filter (Specification Section 10.1, B13, BE-L5, BE-L9).
 *
 * Responsibilities:
 * - Normalizes EVERY error into the official BE-L5 error contract:
 *   { success: false, error: { code, message, reference_id, fields? }, meta: { correlation_id, request_id } }
 * - Never exposes stack traces, SQL queries, table/column names, filesystem paths, or secrets.
 * - Maps unknown exceptions to SYS-001 (HTTP 500).
 * - Logs the exception ONCE at the boundary with error_instance_id (reference_id) + correlation_id.
 */
@Catch()
@Injectable()
export class GlobalExceptionFilter implements ExceptionFilter {
  constructor(private readonly logger: AppLoggerService) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    if (host.getType() !== 'http') {
      throw exception;
    }

    const ctx = host.switchToHttp();
    const req = ctx.getRequest<AppRequest>();
    const res = ctx.getResponse<Response>();

    const correlationId = req.context?.correlationId ?? generateCorrelationId();
    const requestId = req.context?.requestId ?? generateRequestId();
    const referenceId = generateErrorReferenceId();
    const durationMs = req.context ? Date.now() - req.context.startedAt : 0;

    if (req.context) {
      req.context.errorLogged = true;
    }

    const normalized = this.normalizeException(exception);
    const catalogEntry = ERROR_CATALOG[normalized.code];

    // Log once at the exception boundary with full structured fields (BE-L1, BE-L4)
    const logPayload = {
      module: normalized.module,
      event_code: normalized.eventCode,
      error_code: normalized.code,
      error_instance_id: referenceId,
      correlation_id: correlationId,
      request_id: requestId,
      http_method: req.method,
      route_template: extractRouteTemplate(req),
      status_code: normalized.httpStatus,
      duration_ms: durationMs,
      tenant_ref: req.context?.tenantRef,
      actor_ref: req.context?.actorRef,
      exception_class: normalized.exceptionClass,
      ...(normalized.isInternalError && normalized.stack ? { stack: normalized.stack } : {}),
      ...(normalized.internalDetails ? { details: normalized.internalDetails } : {}),
    };

    const logLevel = normalized.isInternalError ? 'error' : catalogEntry.logLevel;
    const logMessage = normalized.isInternalError
      ? 'Unhandled or internal server error'
      : normalized.message;

    switch (logLevel) {
      case 'fatal':
        this.logger.fatal(logMessage, logPayload);
        break;
      case 'error':
        this.logger.error(logMessage, logPayload);
        break;
      case 'warn':
        this.logger.warn(logMessage, logPayload);
        break;
      default:
        this.logger.info(logMessage, logPayload);
        break;
    }

    if (normalized.code === ErrorCode.API_RATE_LIMIT_EXCEEDED && !res.getHeader('Retry-After')) {
      res.setHeader('Retry-After', '60');
    }

    res.setHeader('X-Correlation-ID', correlationId);
    res.setHeader('X-Request-ID', requestId);

    const errorBody: Record<string, unknown> = {
      code: normalized.code,
      message: normalized.message,
      reference_id: referenceId,
    };

    if (normalized.fields && Object.keys(normalized.fields).length > 0) {
      errorBody['fields'] = normalized.fields;
    }

    res.status(normalized.httpStatus).json({
      success: false,
      error: errorBody,
      meta: {
        correlation_id: correlationId,
        request_id: requestId,
      },
    });
  }

  private normalizeException(exception: unknown): NormalizedError {
    // 1. Canonical typed AppException
    if (exception instanceof AppException) {
      const httpStatus = exception.getStatus();
      return {
        code: exception.code,
        httpStatus,
        message: exception.safeMessage,
        fields: exception.fields,
        module: exception.module ?? 'application',
        eventCode: exception.eventCode,
        internalDetails: exception.internalDetails,
        isInternalError: httpStatus >= 500,
        exceptionClass: exception.name,
        stack: exception.stack,
      };
    }

    // 2. Rate limiting (ThrottlerException -> API-002 / 429)
    if (exception instanceof ThrottlerException) {
      const entry = ERROR_CATALOG[ErrorCode.API_RATE_LIMIT_EXCEEDED];
      return {
        code: ErrorCode.API_RATE_LIMIT_EXCEEDED,
        httpStatus: HttpStatus.TOO_MANY_REQUESTS,
        message: entry.defaultMessage,
        module: 'security.throttler',
        isInternalError: false,
        exceptionClass: exception.name,
      };
    }

    // 3. Prisma database exceptions — NEVER expose raw SQL, schema, or connection string
    if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      return this.mapPrismaKnownError(exception);
    }

    if (exception instanceof Prisma.PrismaClientInitializationError) {
      const entry = ERROR_CATALOG[ErrorCode.DB_UNAVAILABLE];
      return {
        code: ErrorCode.DB_UNAVAILABLE,
        httpStatus: entry.httpStatus,
        message: entry.defaultMessage,
        module: 'infrastructure.database',
        isInternalError: true,
        exceptionClass: exception.name,
        stack: exception.stack,
        internalDetails: { prismaErrorCode: exception.errorCode },
      };
    }

    if (
      exception instanceof Prisma.PrismaClientValidationError ||
      exception instanceof Prisma.PrismaClientUnknownRequestError ||
      exception instanceof Prisma.PrismaClientRustPanicError
    ) {
      const entry = ERROR_CATALOG[ErrorCode.DB_QUERY_FAILED];
      return {
        code: ErrorCode.DB_QUERY_FAILED,
        httpStatus: entry.httpStatus,
        message: entry.defaultMessage,
        module: 'infrastructure.database',
        isInternalError: true,
        exceptionClass: exception.name,
        stack: exception.stack,
      };
    }

    // 4. Generic NestJS HttpException (e.g. framework 404, 405, PayloadTooLarge, BadRequest)
    if (exception instanceof HttpException) {
      return this.mapGenericHttpException(exception);
    }

    // 4b. Express body-parser PayloadTooLargeError (status 413 / type 'entity.too.large')
    if (
      typeof exception === 'object' &&
      exception !== null &&
      ((exception as { status?: unknown }).status === HttpStatus.PAYLOAD_TOO_LARGE ||
        (exception as { type?: unknown }).type === 'entity.too.large')
    ) {
      return {
        code: ErrorCode.FILE_REJECTED,
        httpStatus: HttpStatus.PAYLOAD_TOO_LARGE,
        message: 'Ukuran permintaan melebihi batas yang diizinkan.',
        module: 'http.payload',
        isInternalError: false,
        exceptionClass: 'PayloadTooLargeError',
      };
    }

    // 5. Fallback for any unknown error -> SYS-001 (500)
    const err = exception instanceof Error ? exception : new Error(String(exception));
    const entry = ERROR_CATALOG[ErrorCode.SYS_INTERNAL_ERROR];
    return {
      code: ErrorCode.SYS_INTERNAL_ERROR,
      httpStatus: HttpStatus.INTERNAL_SERVER_ERROR,
      message: entry.defaultMessage,
      module: 'system.unhandled',
      isInternalError: true,
      exceptionClass: err.name || 'Error',
      stack: err.stack,
    };
  }

  private mapPrismaKnownError(exception: Prisma.PrismaClientKnownRequestError): NormalizedError {
    // Unique constraint (P2002) or foreign key violation (P2003) -> DB-003 (409)
    if (exception.code === 'P2002' || exception.code === 'P2003') {
      const entry = ERROR_CATALOG[ErrorCode.DB_CONFLICT];
      return {
        code: ErrorCode.DB_CONFLICT,
        httpStatus: HttpStatus.CONFLICT,
        message: entry.defaultMessage,
        module: 'infrastructure.database',
        isInternalError: false,
        exceptionClass: exception.name,
        internalDetails: { prismaCode: exception.code },
      };
    }

    // Connection pool / unreachable errors (P1001, P1002, P2024) -> DB-001 (503)
    if (exception.code === 'P1001' || exception.code === 'P1002' || exception.code === 'P2024') {
      const entry = ERROR_CATALOG[ErrorCode.DB_UNAVAILABLE];
      return {
        code: ErrorCode.DB_UNAVAILABLE,
        httpStatus: HttpStatus.SERVICE_UNAVAILABLE,
        message: entry.defaultMessage,
        module: 'infrastructure.database',
        isInternalError: true,
        exceptionClass: exception.name,
        stack: exception.stack,
        internalDetails: { prismaCode: exception.code },
      };
    }

    // Record not found (P2025) -> safe 404
    if (exception.code === 'P2025') {
      return {
        code: ErrorCode.TENANT_RESOURCE_DENIED,
        httpStatus: HttpStatus.NOT_FOUND,
        message: ERROR_CATALOG[ErrorCode.TENANT_RESOURCE_DENIED].defaultMessage,
        module: 'infrastructure.database',
        isInternalError: false,
        exceptionClass: exception.name,
        internalDetails: { prismaCode: exception.code },
      };
    }

    const entry = ERROR_CATALOG[ErrorCode.DB_QUERY_FAILED];
    return {
      code: ErrorCode.DB_QUERY_FAILED,
      httpStatus: entry.httpStatus,
      message: entry.defaultMessage,
      module: 'infrastructure.database',
      isInternalError: true,
      exceptionClass: exception.name,
      stack: exception.stack,
      internalDetails: { prismaCode: exception.code },
    };
  }

  private mapGenericHttpException(exception: HttpException): NormalizedError {
    const status = exception.getStatus();

    if (status === HttpStatus.UNAUTHORIZED) {
      return {
        code: ErrorCode.AUTH_SESSION_INVALID,
        httpStatus: status,
        message: ERROR_CATALOG[ErrorCode.AUTH_SESSION_INVALID].defaultMessage,
        module: 'http.auth',
        isInternalError: false,
        exceptionClass: exception.name,
      };
    }

    if (status === HttpStatus.FORBIDDEN) {
      return {
        code: ErrorCode.AUTH_PERMISSION_DENIED,
        httpStatus: status,
        message: ERROR_CATALOG[ErrorCode.AUTH_PERMISSION_DENIED].defaultMessage,
        module: 'http.authz',
        isInternalError: false,
        exceptionClass: exception.name,
      };
    }

    if (status === HttpStatus.TOO_MANY_REQUESTS) {
      return {
        code: ErrorCode.API_RATE_LIMIT_EXCEEDED,
        httpStatus: status,
        message: ERROR_CATALOG[ErrorCode.API_RATE_LIMIT_EXCEEDED].defaultMessage,
        module: 'http.ratelimit',
        isInternalError: false,
        exceptionClass: exception.name,
      };
    }

    if (status === HttpStatus.PAYLOAD_TOO_LARGE) {
      return {
        code: ErrorCode.FILE_REJECTED,
        httpStatus: status,
        message: ERROR_CATALOG[ErrorCode.FILE_REJECTED].defaultMessage,
        module: 'http.payload',
        isInternalError: false,
        exceptionClass: exception.name,
      };
    }

    if (status === HttpStatus.NOT_FOUND) {
      return {
        code: ErrorCode.API_VALIDATION_FAILED,
        httpStatus: HttpStatus.NOT_FOUND,
        message: 'Endpoint atau resource tidak ditemukan.',
        module: 'http.router',
        isInternalError: false,
        exceptionClass: exception.name,
      };
    }

    if (status >= 400 && status < 500) {
      return {
        code: ErrorCode.API_VALIDATION_FAILED,
        httpStatus: status,
        message: ERROR_CATALOG[ErrorCode.API_VALIDATION_FAILED].defaultMessage,
        module: 'http.request',
        isInternalError: false,
        exceptionClass: exception.name,
      };
    }

    return {
      code: ErrorCode.SYS_INTERNAL_ERROR,
      httpStatus: HttpStatus.INTERNAL_SERVER_ERROR,
      message: ERROR_CATALOG[ErrorCode.SYS_INTERNAL_ERROR].defaultMessage,
      module: 'http.server',
      isInternalError: true,
      exceptionClass: exception.name,
      stack: exception.stack,
    };
  }
}

import { HttpException } from '@nestjs/common';
import type { EventCodeType } from '../constants/event-codes.constants.js';
import { ERROR_CATALOG, type ErrorCodeType } from './error-codes.js';

export interface AppExceptionOptions {
  code: ErrorCodeType;
  /** Safe client-facing message. Defaults to the catalog's safe message. */
  message?: string;
  /** Optional HTTP status override when catalog allows multiple statuses (e.g. 400 vs 422). */
  httpStatus?: number;
  /** Safe field-level validation errors (only for API-001; never include raw secret values). */
  fields?: Record<string, string[]>;
  /** Module/context label for structured logging (e.g. 'auth.login', 'tenant.resources'). */
  module?: string;
  /** Optional operational/audit event code to emit alongside the error log. */
  eventCode?: EventCodeType;
  /** Internal diagnostic metadata logged server-side ONLY (redacted, never sent to client). */
  internalDetails?: Record<string, unknown>;
  /** Optional underlying cause for server-side diagnostics. */
  cause?: unknown;
}

/**
 * Typed domain/application exception (Specification BE-L9).
 * Carries canonical ErrorCode + safe message + HTTP status.
 */
export class AppException extends HttpException {
  readonly code: ErrorCodeType;
  readonly safeMessage: string;
  readonly fields?: Record<string, string[]>;
  readonly module?: string;
  readonly eventCode?: EventCodeType;
  readonly internalDetails?: Record<string, unknown>;

  constructor(options: AppExceptionOptions) {
    const entry = ERROR_CATALOG[options.code];
    const httpStatus = options.httpStatus ?? entry.httpStatus;
    const safeMessage = options.message ?? entry.defaultMessage;

    super(
      {
        code: options.code,
        message: safeMessage,
        fields: options.fields,
      },
      httpStatus,
      options.cause ? { cause: options.cause } : undefined,
    );

    this.name = 'AppException';
    this.code = options.code;
    this.safeMessage = safeMessage;
    this.fields = options.fields;
    this.module = options.module;
    this.eventCode = options.eventCode;
    this.internalDetails = options.internalDetails;
  }
}

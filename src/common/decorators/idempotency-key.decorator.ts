import { createParamDecorator, HttpStatus, type ExecutionContext } from '@nestjs/common';
import { HEADERS } from '../constants/headers.constants.js';
import { AppException } from '../errors/app-exception.js';
import { ErrorCode } from '../errors/error-codes.js';
import type { AppRequest } from '../logging/request-context.js';

const VALID_IDEMPOTENCY_KEY_REGEX = /^[A-Za-z0-9_.:-]{8,128}$/;

export interface IdempotencyKeyOptions {
  /** If true, throws API-001 (400) when the Idempotency-Key header is missing. Default: false. */
  required?: boolean;
}

export function extractValidatedIdempotencyKey(
  rawHeader: string | string[] | undefined,
  options: IdempotencyKeyOptions = {},
): string | undefined {
  const candidate = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
  const trimmed = candidate?.trim();

  if (!trimmed) {
    if (options.required) {
      throw new AppException({
        code: ErrorCode.API_VALIDATION_FAILED,
        httpStatus: HttpStatus.BAD_REQUEST,
        message: 'Header Idempotency-Key wajib disertakan untuk operasi ini.',
        fields: { 'idempotency-key': ['Header Idempotency-Key wajib diisi.'] },
        module: 'http.idempotency',
      });
    }
    return undefined;
  }

  if (!VALID_IDEMPOTENCY_KEY_REGEX.test(trimmed)) {
    throw new AppException({
      code: ErrorCode.API_VALIDATION_FAILED,
      httpStatus: HttpStatus.BAD_REQUEST,
      message: 'Format header Idempotency-Key tidak valid.',
      fields: {
        'idempotency-key': ['Gunakan 8–128 karakter alfanumerik atau simbol _ . : -'],
      },
      module: 'http.idempotency',
    });
  }

  return trimmed;
}

/**
 * Parameter decorator to extract and validate the `Idempotency-Key` header
 * on critical mutations (Specification Section 10 & 13).
 *
 * Example:
 *   @Post()
 *   createCharge(@IdempotencyKey({ required: true }) idempotencyKey: string) { ... }
 */
export const IdempotencyKey = createParamDecorator(
  (options: IdempotencyKeyOptions | undefined, ctx: ExecutionContext): string | undefined => {
    const req = ctx.switchToHttp().getRequest<AppRequest>();
    return extractValidatedIdempotencyKey(req.headers[HEADERS.IDEMPOTENCY_KEY], options);
  },
);

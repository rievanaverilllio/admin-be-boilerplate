import { HttpStatus, ValidationPipe, type ValidationError } from '@nestjs/common';
import { AppException } from '../errors/app-exception.js';
import { ErrorCode } from '../errors/error-codes.js';

function flattenValidationErrors(
  errors: ValidationError[],
  parentPath = '',
  accumulator: Record<string, string[]> = {},
): Record<string, string[]> {
  for (const error of errors) {
    const fieldPath = parentPath ? `${parentPath}.${error.property}` : error.property;

    if (error.constraints) {
      const messages = Object.values(error.constraints);
      if (messages.length > 0) {
        accumulator[fieldPath] = [...(accumulator[fieldPath] ?? []), ...messages];
      }
    }

    if (error.children && error.children.length > 0) {
      flattenValidationErrors(error.children, fieldPath, accumulator);
    }
  }

  return accumulator;
}

/**
 * Global DTO validation pipe (Specification Section 11.1 & BE-L5).
 *
 * - whitelist + forbidNonWhitelisted prevents mass assignment (BE-SEC-06 / BE-SEC-07).
 * - Maps all validation failures into canonical API-001 (422) without echoing raw values.
 */
export function createGlobalValidationPipe(): ValidationPipe {
  return new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
    forbidUnknownValues: true,
    validationError: {
      target: false,
      value: false,
    },
    exceptionFactory: (errors: ValidationError[]) => {
      const fields = flattenValidationErrors(errors);
      return new AppException({
        code: ErrorCode.API_VALIDATION_FAILED,
        httpStatus: HttpStatus.UNPROCESSABLE_ENTITY,
        message: 'Periksa kembali data yang dikirim.',
        fields,
        module: 'http.validation',
      });
    },
  });
}

import { HttpStatus, Injectable, type ExecutionContext } from '@nestjs/common';
import { ThrottlerGuard, type ThrottlerLimitDetail } from '@nestjs/throttler';
import type { Response } from 'express';
import { AppException } from '../errors/app-exception.js';
import { ErrorCode } from '../errors/error-codes.js';

/**
 * Custom ThrottlerGuard that throws canonical AppException(API-002)
 * and sets Retry-After header (Specification Section 16 & BE-L3).
 */
@Injectable()
export class AppThrottlerGuard extends ThrottlerGuard {
  protected override async throwThrottlingException(
    context: ExecutionContext,
    throttlerLimitDetail: ThrottlerLimitDetail,
  ): Promise<void> {
    const res = context.switchToHttp().getResponse<Response>();
    const retryAfterSeconds = Math.max(1, Math.ceil(throttlerLimitDetail.timeToExpire / 1000));
    res.setHeader('Retry-After', String(retryAfterSeconds));

    throw new AppException({
      code: ErrorCode.API_RATE_LIMIT_EXCEEDED,
      httpStatus: HttpStatus.TOO_MANY_REQUESTS,
      module: 'security.throttler',
      internalDetails: {
        limit: throttlerLimitDetail.limit,
        ttl: throttlerLimitDetail.ttl,
      },
    });
  }
}

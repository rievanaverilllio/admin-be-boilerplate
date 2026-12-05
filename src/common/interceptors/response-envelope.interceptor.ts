import {
  HttpStatus,
  Injectable,
  StreamableFile,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';
import type { Response } from 'express';
import { map, type Observable } from 'rxjs';
import { PaginatedResult } from '../dto/pagination.dto.js';
import type { AppRequest } from '../logging/request-context.js';

/**
 * Wraps successful HTTP responses into the canonical API response contract
 * (Specification Section 10.1 & BE-L5):
 *
 *   { success: true, data: ..., meta: { correlation_id, request_id, ...paginationMeta } }
 */
@Injectable()
export class ResponseEnvelopeInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') {
      return next.handle();
    }

    const req = context.switchToHttp().getRequest<AppRequest>();
    const res = context.switchToHttp().getResponse<Response>();

    return next.handle().pipe(
      map((payload: unknown) => {
        if (res.statusCode === HttpStatus.NO_CONTENT || payload instanceof StreamableFile) {
          return payload;
        }

        const baseMeta = {
          correlation_id: req.context?.correlationId,
          request_id: req.context?.requestId,
        };

        if (payload instanceof PaginatedResult) {
          return {
            success: true,
            data: payload.data,
            meta: {
              ...payload.meta,
              ...baseMeta,
            },
          };
        }

        return {
          success: true,
          data: payload ?? null,
          meta: baseMeta,
        };
      }),
    );
  }
}

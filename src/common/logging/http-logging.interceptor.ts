import {
  Injectable,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';
import type { Response } from 'express';
import { tap, type Observable } from 'rxjs';
import { AppLoggerService } from './app-logger.service.js';
import { extractRouteTemplate, type AppRequest } from './request-context.js';

/**
 * Logs each completed HTTP request ONCE at the request boundary (Specification BE-L1 & BE-L4).
 *
 * - Uses route template rather than raw URL/query string (BE-L7).
 * - Never logs request or response bodies by default.
 * - Skips error logging when GlobalExceptionFilter handles the exception so errors are logged once.
 */
@Injectable()
export class HttpLoggingInterceptor implements NestInterceptor {
  constructor(private readonly logger: AppLoggerService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') {
      return next.handle();
    }

    const req = context.switchToHttp().getRequest<AppRequest>();
    const res = context.switchToHttp().getResponse<Response>();

    return next.handle().pipe(
      tap(() => {
        if (req.context?.errorLogged) {
          return;
        }

        const durationMs = req.context ? Date.now() - req.context.startedAt : 0;
        const routeTemplate = extractRouteTemplate(req);

        this.logger.logAccess({
          module: 'http.access',
          correlation_id: req.context?.correlationId,
          request_id: req.context?.requestId,
          http_method: req.method,
          route_template: routeTemplate,
          status_code: res.statusCode,
          duration_ms: durationMs,
          tenant_ref: req.context?.tenantRef,
          actor_ref: req.context?.actorRef,
        });
      }),
    );
  }
}

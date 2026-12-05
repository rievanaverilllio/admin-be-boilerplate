import { Injectable, type NestMiddleware } from '@nestjs/common';
import type { NextFunction, Response } from 'express';
import { HEADERS } from '../constants/headers.constants.js';
import { generateRequestId, resolveCorrelationId, type AppRequest } from './request-context.js';

/**
 * Establishes correlation_id (cross-service) and request_id (per-hop api_xxx)
 * on every incoming HTTP request (Specification BE-L4).
 *
 * - Never blindly trusts arbitrary headers; validates safe character set & length.
 * - Generates a new req_<ULID> when missing or invalid.
 * - Always creates a fresh api_<ULID> for this service hop.
 * - Reflects both headers on the response for tracing.
 */
@Injectable()
export class CorrelationIdMiddleware implements NestMiddleware {
  use(req: AppRequest, res: Response, next: NextFunction): void {
    const correlationId = resolveCorrelationId(req.headers[HEADERS.CORRELATION_ID]);
    const requestId = generateRequestId();

    req.context = {
      correlationId,
      requestId,
      startedAt: Date.now(),
    };

    res.setHeader('X-Correlation-ID', correlationId);
    res.setHeader('X-Request-ID', requestId);

    next();
  }
}

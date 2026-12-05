import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { AppRequest, AuthenticatedUser } from '../logging/request-context.js';

/**
 * Injects the authenticated user identity verified by JwtAuthGuard.
 */
export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthenticatedUser | undefined => {
    const request = ctx.switchToHttp().getRequest<AppRequest>();
    return request.user;
  },
);

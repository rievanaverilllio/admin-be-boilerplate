import { createParamDecorator, SetMetadata, type ExecutionContext } from '@nestjs/common';
import type { AppRequest, VerifiedTenantContext } from '../logging/request-context.js';

export const SKIP_TENANT_CHECK_KEY = 'skipTenantCheck';

/**
 * Skips TenantContextGuard for user-global or pre-tenant endpoints
 * (e.g. /users/me, /memberships, /auth/logout).
 */
export const SkipTenantCheck = () => SetMetadata(SKIP_TENANT_CHECK_KEY, true);

/**
 * Injects the server-verified tenant context resolved from TenantMembership (SaaS-BE3).
 */
export const CurrentTenant = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): VerifiedTenantContext | undefined => {
    const request = ctx.switchToHttp().getRequest<AppRequest>();
    return request.tenant;
  },
);

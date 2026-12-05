import { Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { HEADERS } from '../constants/headers.constants.js';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator.js';
import { SKIP_TENANT_CHECK_KEY } from '../decorators/tenant.decorator.js';
import { AppLoggerService } from '../logging/app-logger.service.js';
import type { AppRequest } from '../logging/request-context.js';
import { MembershipsService } from '../../modules/memberships/services/memberships.service.js';

/**
 * Global Tenant Context Resolver Guard (Specification Section 8.1, SaaS-BE3, TEN-01..TEN-10).
 *
 * - Runs on every authenticated route unless explicitly marked @SkipTenantCheck().
 * - Reads tenant hint from X-Tenant-ID header or verified token claim — NEVER from request body.
 * - Resolves and verifies active TenantMembership and active Tenant status in DB.
 * - Populates req.tenant and pseudonymized req.context.tenantRef.
 */
@Injectable()
export class TenantContextGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly membershipsService: MembershipsService,
    private readonly logger: AppLoggerService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const skipTenantCheck = this.reflector.getAllAndOverride<boolean>(SKIP_TENANT_CHECK_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (skipTenantCheck) {
      return true;
    }

    const req = context.switchToHttp().getRequest<AppRequest>();
    if (!req.user) {
      return false;
    }

    const rawHeaderTenant = req.headers[HEADERS.TENANT_ID];
    const headerTenantId = Array.isArray(rawHeaderTenant) ? rawHeaderTenant[0] : rawHeaderTenant;
    const requestedTenantId = headerTenantId?.trim() || req.user.tokenTenantId;

    const verifiedTenant = await this.membershipsService.requireActiveMembership(
      req.user.id,
      requestedTenantId,
      req.context,
    );

    req.tenant = verifiedTenant;
    if (req.context) {
      req.context.tenantId = verifiedTenant.id;
      req.context.tenantRef = this.logger.pseudonymize('tnt', verifiedTenant.id);
    }

    return true;
  }
}

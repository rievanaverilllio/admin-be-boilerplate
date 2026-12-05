import { HttpStatus, Injectable } from '@nestjs/common';
import { EventCode } from '../../../common/constants/event-codes.constants.js';
import type { PermissionKey } from '../../../common/constants/permissions.constants.js';
import { AppException } from '../../../common/errors/app-exception.js';
import { ErrorCode } from '../../../common/errors/error-codes.js';
import type {
  RequestContext,
  VerifiedTenantContext,
} from '../../../common/logging/request-context.js';
import { PrismaService } from '../../../infrastructure/database/prisma.service.js';
import { AuditService } from '../../audit/services/audit.service.js';
import type { MembershipResponseDto } from '../dto/membership.dto.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Authoritative Tenant Membership & Isolation Resolver (Specification Section 8.1, SaaS-BE3, TEN-03, TEN-08, TEN-10).
 */
@Injectable()
export class MembershipsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  async listForUser(userId: string): Promise<MembershipResponseDto[]> {
    const memberships = await this.prisma.tenantMembership.findMany({
      where: {
        userId,
        status: 'ACTIVE',
      },
      select: {
        id: true,
        status: true,
        tenant: {
          select: { id: true, slug: true, name: true, status: true },
        },
        role: {
          select: { key: true, name: true },
        },
      },
      orderBy: { createdAt: 'asc' },
    });

    return memberships.map((m) => ({
      membershipId: m.id,
      tenantId: m.tenant.id,
      tenantSlug: m.tenant.slug,
      tenantName: m.tenant.name,
      tenantStatus: m.tenant.status,
      roleKey: m.role.key,
      roleName: m.role.name,
      membershipStatus: m.status,
    }));
  }

  /**
   * Verifies that the authenticated user has an ACTIVE membership in an ACTIVE tenant.
   * Never trusts client-supplied tenant hints without DB verification (SaaS-BE3).
   */
  async requireActiveMembership(
    userId: string,
    requestedTenantId: string | undefined,
    reqContext?: RequestContext,
  ): Promise<VerifiedTenantContext> {
    if (!requestedTenantId || !UUID_REGEX.test(requestedTenantId)) {
      throw new AppException({
        code: ErrorCode.TENANT_CONTEXT_INVALID,
        httpStatus: HttpStatus.BAD_REQUEST,
        module: 'tenant.resolver',
        eventCode: EventCode.TENANT_ACCESS_DENIED,
      });
    }

    const membership = await this.prisma.tenantMembership.findUnique({
      where: {
        tenantId_userId: {
          tenantId: requestedTenantId,
          userId,
        },
      },
      select: {
        tenantId: true,
        status: true,
        tenant: {
          select: {
            id: true,
            slug: true,
            name: true,
            status: true,
          },
        },
        role: {
          select: {
            id: true,
            key: true,
            permissions: {
              select: { permissionKey: true },
            },
          },
        },
      },
    });

    if (!membership || membership.status !== 'ACTIVE') {
      if (reqContext) {
        await this.auditService
          .record({
            tenantId: membership?.tenantId ?? null,
            actorId: userId,
            action: 'tenant.membership.verify',
            eventCode: EventCode.TENANT_ACCESS_DENIED,
            targetType: 'tenant',
            targetId: requestedTenantId,
            outcome: 'DENIED',
            correlationId: reqContext.correlationId,
            requestId: reqContext.requestId,
            metadata: { reason: 'membership_inactive_or_missing' },
          })
          .catch(() => undefined);
      }

      throw new AppException({
        code: ErrorCode.TENANT_MEMBERSHIP_INACTIVE,
        httpStatus: HttpStatus.FORBIDDEN,
        module: 'tenant.resolver',
        eventCode: EventCode.TENANT_ACCESS_DENIED,
      });
    }

    if (membership.tenant.status !== 'ACTIVE') {
      if (reqContext) {
        await this.auditService
          .record({
            tenantId: membership.tenant.id,
            actorId: userId,
            action: 'tenant.status.verify',
            eventCode: EventCode.TENANT_ACCESS_DENIED,
            targetType: 'tenant',
            targetId: membership.tenant.id,
            outcome: 'DENIED',
            correlationId: reqContext.correlationId,
            requestId: reqContext.requestId,
            metadata: { tenantStatus: membership.tenant.status },
          })
          .catch(() => undefined);
      }

      throw new AppException({
        code: ErrorCode.TENANT_SUSPENDED,
        httpStatus: HttpStatus.FORBIDDEN,
        module: 'tenant.resolver',
        eventCode: EventCode.TENANT_ACCESS_DENIED,
      });
    }

    return {
      id: membership.tenant.id,
      slug: membership.tenant.slug,
      name: membership.tenant.name,
      status: membership.tenant.status,
      roleId: membership.role.id,
      roleKey: membership.role.key,
      permissions: membership.role.permissions.map((p) => p.permissionKey as PermissionKey),
    };
  }

  /**
   * Verifies tenant switch eligibility and records TENANT.SWITCH.SUCCESS audit event (BE-L6 / TEN-03).
   */
  async switchActiveTenant(
    userId: string,
    targetTenantId: string,
    previousTenantId: string | undefined,
    reqContext: RequestContext,
  ): Promise<VerifiedTenantContext> {
    const verified = await this.requireActiveMembership(userId, targetTenantId, reqContext);

    await this.auditService.record({
      tenantId: verified.id,
      actorId: userId,
      action: 'tenant.context.switch',
      eventCode: EventCode.TENANT_SWITCH_SUCCESS,
      targetType: 'tenant',
      targetId: verified.id,
      outcome: 'SUCCESS',
      correlationId: reqContext.correlationId,
      requestId: reqContext.requestId,
      metadata: {
        previousTenantId: previousTenantId ?? null,
        targetTenantId: verified.id,
      },
    });

    return verified;
  }
}

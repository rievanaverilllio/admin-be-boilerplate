import { HttpStatus, Injectable } from '@nestjs/common';
import { EventCode } from '../../../common/constants/event-codes.constants.js';
import { AppException } from '../../../common/errors/app-exception.js';
import { ErrorCode } from '../../../common/errors/error-codes.js';
import type {
  AuthenticatedUser,
  RequestContext,
  VerifiedTenantContext,
} from '../../../common/logging/request-context.js';
import { PrismaService } from '../../../infrastructure/database/prisma.service.js';
import { AuditService } from '../../audit/services/audit.service.js';
import type { AssignRoleDto, RoleResponseDto } from '../dto/role.dto.js';

@Injectable()
export class RolesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  async listByTenant(tenantId: string): Promise<RoleResponseDto[]> {
    const roles = await this.prisma.tenantRole.findMany({
      where: { tenantId },
      include: { permissions: true },
      orderBy: { key: 'asc' },
    });

    return roles.map((r) => ({
      id: r.id,
      key: r.key,
      name: r.name,
      isSystem: r.isSystem,
      permissions: r.permissions.map((p) => p.permissionKey),
    }));
  }

  /**
   * Assigns a tenant-scoped role to an existing tenant member and writes ADMIN.PERMISSION.CHANGED audit event
   * (Specification Section 4, 18.1, BE-L6, TEN-06).
   */
  async assignRole(
    dto: AssignRoleDto,
    actor: AuthenticatedUser,
    tenant: VerifiedTenantContext,
    reqContext: RequestContext,
  ): Promise<{ membershipId: string; userId: string; roleId: string; roleKey: string }> {
    const [targetRole, membership] = await Promise.all([
      this.prisma.tenantRole.findFirst({
        where: { id: dto.roleId, tenantId: tenant.id },
      }),
      this.prisma.tenantMembership.findUnique({
        where: {
          tenantId_userId: {
            tenantId: tenant.id,
            userId: dto.userId,
          },
        },
        include: { role: { select: { id: true, key: true } } },
      }),
    ]);

    if (!targetRole || !membership || membership.status !== 'ACTIVE') {
      throw new AppException({
        code: ErrorCode.TENANT_RESOURCE_DENIED,
        httpStatus: HttpStatus.NOT_FOUND,
        module: 'roles.assignment',
      });
    }

    const updated = await this.prisma.tenantMembership.update({
      where: { id: membership.id },
      data: { roleId: targetRole.id },
    });

    await this.auditService.record({
      tenantId: tenant.id,
      actorId: actor.id,
      action: 'roles.assignment.update',
      eventCode: EventCode.ADMIN_PERMISSION_CHANGED,
      targetType: 'membership',
      targetId: updated.id,
      outcome: 'SUCCESS',
      correlationId: reqContext.correlationId,
      requestId: reqContext.requestId,
      source: 'admin',
      metadata: {
        targetUserId: dto.userId,
        previousRoleKey: membership.role.key,
        newRoleKey: targetRole.key,
      },
    });

    return {
      membershipId: updated.id,
      userId: dto.userId,
      roleId: targetRole.id,
      roleKey: targetRole.key,
    };
  }
}

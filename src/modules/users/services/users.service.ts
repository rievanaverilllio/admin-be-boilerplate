import { HttpStatus, Injectable } from '@nestjs/common';
import { Permission } from '../../../common/constants/permissions.constants.js';
import { PaginatedResult, type PaginationQueryDto } from '../../../common/dto/pagination.dto.js';
import { AppException } from '../../../common/errors/app-exception.js';
import { ErrorCode } from '../../../common/errors/error-codes.js';
import type {
  AuthenticatedUser,
  VerifiedTenantContext,
} from '../../../common/logging/request-context.js';
import { PrismaService } from '../../../infrastructure/database/prisma.service.js';
import type { UpdateUserProfileDto, UserResponseDto } from '../dto/user.dto.js';

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  async getSelf(userId: string): Promise<UserResponseDto> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        fullName: true,
        status: true,
        mfaEnabled: true,
        createdAt: true,
      },
    });

    if (!user) {
      throw new AppException({
        code: ErrorCode.AUTH_SESSION_INVALID,
        httpStatus: HttpStatus.UNAUTHORIZED,
        module: 'users',
      });
    }

    return {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      status: user.status,
      mfaEnabled: user.mfaEnabled,
      createdAt: user.createdAt.toISOString(),
    };
  }

  /**
   * Lists users who hold an ACTIVE membership in the verified tenant only (SaaS-BE2).
   */
  async listByTenant(
    tenantId: string,
    query: PaginationQueryDto,
  ): Promise<PaginatedResult<UserResponseDto>> {
    const skip = (query.page - 1) * query.pageSize;

    const [memberships, total] = await Promise.all([
      this.prisma.tenantMembership.findMany({
        where: { tenantId, status: 'ACTIVE' },
        include: {
          user: {
            select: {
              id: true,
              email: true,
              fullName: true,
              status: true,
              mfaEnabled: true,
              createdAt: true,
            },
          },
          role: { select: { key: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: query.pageSize,
      }),
      this.prisma.tenantMembership.count({
        where: { tenantId, status: 'ACTIVE' },
      }),
    ]);

    const items: UserResponseDto[] = memberships.map((m) => ({
      id: m.user.id,
      email: m.user.email,
      fullName: m.user.fullName,
      status: m.user.status,
      mfaEnabled: m.user.mfaEnabled,
      roleKey: m.role.key,
      createdAt: m.user.createdAt.toISOString(),
    }));

    return new PaginatedResult(items, total, query.page, query.pageSize);
  }

  /**
   * Updates user profile with explicit tenant boundary + resource ownership policy (Section 7.2 & B7).
   */
  async updateProfile(
    targetUserId: string,
    dto: UpdateUserProfileDto,
    actor: AuthenticatedUser,
    tenant: VerifiedTenantContext,
  ): Promise<UserResponseDto> {
    const isSelf = actor.id === targetUserId;
    const canManageUsers = tenant.permissions.includes(Permission.USERS_PROFILE_UPDATE);

    if (!isSelf && !canManageUsers) {
      throw new AppException({
        code: ErrorCode.AUTH_PERMISSION_DENIED,
        httpStatus: HttpStatus.FORBIDDEN,
        module: 'users.policy',
      });
    }

    // Verify target user belongs to the caller's verified tenant (prevents cross-tenant IDOR!)
    const targetMembership = await this.prisma.tenantMembership.findUnique({
      where: {
        tenantId_userId: {
          tenantId: tenant.id,
          userId: targetUserId,
        },
      },
      include: { role: { select: { key: true } } },
    });

    if (!targetMembership || targetMembership.status !== 'ACTIVE') {
      throw new AppException({
        code: ErrorCode.TENANT_RESOURCE_DENIED,
        httpStatus: HttpStatus.NOT_FOUND,
        module: 'users.policy',
      });
    }

    const updated = await this.prisma.user.update({
      where: { id: targetUserId },
      data: {
        ...(dto.fullName !== undefined ? { fullName: dto.fullName.trim() } : {}),
      },
      select: {
        id: true,
        email: true,
        fullName: true,
        status: true,
        mfaEnabled: true,
        createdAt: true,
      },
    });

    return {
      id: updated.id,
      email: updated.email,
      fullName: updated.fullName,
      status: updated.status,
      mfaEnabled: updated.mfaEnabled,
      roleKey: targetMembership.role.key,
      createdAt: updated.createdAt.toISOString(),
    };
  }
}

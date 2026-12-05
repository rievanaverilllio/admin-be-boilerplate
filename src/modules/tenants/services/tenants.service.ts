import { HttpStatus, Injectable } from '@nestjs/common';
import { AppException } from '../../../common/errors/app-exception.js';
import { ErrorCode } from '../../../common/errors/error-codes.js';
import type { VerifiedTenantContext } from '../../../common/logging/request-context.js';
import { PrismaService } from '../../../infrastructure/database/prisma.service.js';
import type { TenantCurrentResponseDto } from '../dto/tenant.dto.js';

@Injectable()
export class TenantsService {
  constructor(private readonly prisma: PrismaService) {}

  async getCurrent(tenantContext: VerifiedTenantContext): Promise<TenantCurrentResponseDto> {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantContext.id },
      select: {
        id: true,
        slug: true,
        name: true,
        status: true,
        planKey: true,
      },
    });

    if (!tenant) {
      throw new AppException({
        code: ErrorCode.TENANT_CONTEXT_INVALID,
        httpStatus: HttpStatus.NOT_FOUND,
        module: 'tenants',
      });
    }

    return {
      id: tenant.id,
      slug: tenant.slug,
      name: tenant.name,
      status: tenant.status,
      planKey: tenant.planKey,
      callerRoleKey: tenantContext.roleKey,
    };
  }
}

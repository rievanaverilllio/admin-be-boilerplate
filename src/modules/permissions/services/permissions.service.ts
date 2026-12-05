import { Injectable } from '@nestjs/common';
import {
  ALL_PERMISSIONS,
  type PermissionKey,
} from '../../../common/constants/permissions.constants.js';
import type {
  AuthenticatedUser,
  VerifiedTenantContext,
} from '../../../common/logging/request-context.js';
import type { EffectivePermissionsResponseDto } from '../dto/permission.dto.js';

@Injectable()
export class PermissionsService {
  getEffectivePermissions(
    user: AuthenticatedUser,
    tenant: VerifiedTenantContext,
  ): EffectivePermissionsResponseDto {
    const effective = new Set<PermissionKey>(tenant.permissions);
    if (user.isPlatformAdmin) {
      effective.add('platform.tenants.manage');
    }

    return {
      tenantId: tenant.id,
      roleKey: tenant.roleKey,
      permissions: Array.from(effective),
      catalog: ALL_PERMISSIONS,
    };
  }
}

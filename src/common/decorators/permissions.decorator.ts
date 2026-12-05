import { SetMetadata } from '@nestjs/common';
import type { PermissionKey } from '../constants/permissions.constants.js';

export const REQUIRED_PERMISSIONS_KEY = 'requiredPermissions';

/**
 * Declares required RBAC permission keys for a controller or handler (Specification Section 7.2).
 * Enforced fail-closed by PermissionsGuard.
 */
export const RequirePermissions = (...permissions: PermissionKey[]) =>
  SetMetadata(REQUIRED_PERMISSIONS_KEY, permissions);

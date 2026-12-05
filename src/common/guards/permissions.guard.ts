import { HttpStatus, Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { PermissionKey } from '../constants/permissions.constants.js';
import { REQUIRED_PERMISSIONS_KEY } from '../decorators/permissions.decorator.js';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator.js';
import { AppException } from '../errors/app-exception.js';
import { ErrorCode } from '../errors/error-codes.js';
import type { AppRequest } from '../logging/request-context.js';

/**
 * Global RBAC Permission Guard (Specification Section 7.1 & 7.2).
 *
 * Fail-closed: if required permissions are declared and the verified tenant context
 * does not include every required permission, access is denied with AUTH-004 (403).
 */
@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const requiredPermissions = this.reflector.getAllAndOverride<PermissionKey[]>(
      REQUIRED_PERMISSIONS_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (!requiredPermissions || requiredPermissions.length === 0) {
      return true;
    }

    const req = context.switchToHttp().getRequest<AppRequest>();
    if (!req.user) {
      throw new AppException({
        code: ErrorCode.AUTH_SESSION_INVALID,
        httpStatus: HttpStatus.UNAUTHORIZED,
        module: 'security.permissions',
      });
    }

    // Platform admins bypass only when explicitly authorized for platform-level keys
    const granted = new Set<PermissionKey>(req.tenant?.permissions ?? []);
    if (req.user.isPlatformAdmin) {
      granted.add('platform.tenants.manage');
    }

    const hasAll = requiredPermissions.every((perm) => granted.has(perm));
    if (!hasAll) {
      throw new AppException({
        code: ErrorCode.AUTH_PERMISSION_DENIED,
        httpStatus: HttpStatus.FORBIDDEN,
        module: 'security.permissions',
        internalDetails: {
          requiredPermissions,
        },
      });
    }

    return true;
  }
}

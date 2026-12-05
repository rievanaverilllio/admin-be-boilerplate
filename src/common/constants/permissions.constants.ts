/**
 * Canonical RBAC permission catalog (Specification Section 7 & P4).
 */
export const Permission = {
  USERS_PROFILE_READ: 'users.profile.read',
  USERS_PROFILE_UPDATE: 'users.profile.update',
  USERS_ACCOUNT_DISABLE: 'users.account.disable',
  TENANTS_CURRENT_READ: 'tenants.current.read',
  ROLES_READ: 'roles.read',
  ROLES_ASSIGNMENT_MANAGE: 'roles.assignment.manage',
  REPORTS_EXPORT: 'reports.export',
  SETTINGS_BRANDING_UPDATE: 'settings.branding.update',
  AUDIT_EVENTS_READ: 'audit.events.read',
  PROJECTS_READ: 'projects.read',
  PROJECTS_WRITE: 'projects.write',
  PROJECTS_DELETE: 'projects.delete',
  PLATFORM_TENANTS_MANAGE: 'platform.tenants.manage',
} as const;

export type PermissionKey = (typeof Permission)[keyof typeof Permission];

export const ALL_PERMISSIONS: readonly PermissionKey[] = Object.values(Permission);

/**
 * Idempotent local/staging seed script (Specification Section 24.1).
 *
 * - DILARANG dijalankan di production (otomatis menolak jika NODE_ENV=production).
 * - Menggunakan data sintetis lokal yang UUID & kredensialnya langsung cocok dengan `http/api.http`.
 * - Aman dijalankan berulang kali (upsert).
 */
import { PrismaClient } from '@prisma/client';
import argon2 from 'argon2';

if (process.env['NODE_ENV'] === 'production') {
  process.stderr.write(
    '[SEED BLOCKED] prisma/seed.mjs hanya untuk lingkungan local/test/staging, bukan production.\n',
  );
  process.exit(1);
}

const prisma = new PrismaClient();

const TENANT_A_ID = '11111111-1111-4111-8111-111111111111';
const TENANT_B_ID = '22222222-2222-4222-8222-222222222222';

const ADMIN_USER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const VIEWER_USER_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

const ROLE_A_ADMIN_ID = '44444444-4444-4444-8444-444444444444';
const ROLE_A_VIEWER_ID = '55555555-5555-4555-8555-555555555555';
const ROLE_B_ADMIN_ID = '66666666-6666-4666-8666-666666666666';

const PROJECT_A_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const PROJECT_B_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';

const TENANT_ADMIN_PERMISSIONS = [
  'users.profile.read',
  'users.profile.update',
  'users.account.disable',
  'tenants.current.read',
  'roles.read',
  'roles.assignment.manage',
  'reports.export',
  'settings.branding.update',
  'audit.events.read',
  'projects.read',
  'projects.write',
  'projects.delete',
];

const VIEWER_PERMISSIONS = ['users.profile.read', 'tenants.current.read', 'projects.read'];

async function seed() {
  const passwordHash = await argon2.hash('StrongPass123!', {
    type: argon2.argon2id,
    memoryCost: 65536,
    timeCost: 3,
    parallelism: 1,
  });

  // 1. Seed 2 tenants (untuk mempermudah pengujian isolasi lintas tenant)
  await prisma.tenant.upsert({
    where: { id: TENANT_A_ID },
    update: { name: 'Acme Corp (Tenant A)', status: 'ACTIVE', planKey: 'pro' },
    create: {
      id: TENANT_A_ID,
      slug: 'acme-corp',
      name: 'Acme Corp (Tenant A)',
      status: 'ACTIVE',
      planKey: 'pro',
    },
  });

  await prisma.tenant.upsert({
    where: { id: TENANT_B_ID },
    update: { name: 'Beta Org (Tenant B)', status: 'ACTIVE', planKey: 'starter' },
    create: {
      id: TENANT_B_ID,
      slug: 'beta-org',
      name: 'Beta Org (Tenant B)',
      status: 'ACTIVE',
      planKey: 'starter',
    },
  });

  // 2. Seed roles per tenant
  await prisma.tenantRole.upsert({
    where: { id: ROLE_A_ADMIN_ID },
    update: { name: 'Tenant Admin', isSystem: true },
    create: {
      id: ROLE_A_ADMIN_ID,
      tenantId: TENANT_A_ID,
      key: 'tenant_admin',
      name: 'Tenant Admin',
      isSystem: true,
    },
  });

  await prisma.tenantRole.upsert({
    where: { id: ROLE_A_VIEWER_ID },
    update: { name: 'Viewer', isSystem: true },
    create: {
      id: ROLE_A_VIEWER_ID,
      tenantId: TENANT_A_ID,
      key: 'viewer',
      name: 'Viewer',
      isSystem: true,
    },
  });

  await prisma.tenantRole.upsert({
    where: { id: ROLE_B_ADMIN_ID },
    update: { name: 'Tenant Admin', isSystem: true },
    create: {
      id: ROLE_B_ADMIN_ID,
      tenantId: TENANT_B_ID,
      key: 'tenant_admin',
      name: 'Tenant Admin',
      isSystem: true,
    },
  });

  // 3. Seed role permissions (idempotent)
  for (const permissionKey of TENANT_ADMIN_PERMISSIONS) {
    await prisma.rolePermission.upsert({
      where: { roleId_permissionKey: { roleId: ROLE_A_ADMIN_ID, permissionKey } },
      update: {},
      create: { tenantId: TENANT_A_ID, roleId: ROLE_A_ADMIN_ID, permissionKey },
    });
    await prisma.rolePermission.upsert({
      where: { roleId_permissionKey: { roleId: ROLE_B_ADMIN_ID, permissionKey } },
      update: {},
      create: { tenantId: TENANT_B_ID, roleId: ROLE_B_ADMIN_ID, permissionKey },
    });
  }

  for (const permissionKey of VIEWER_PERMISSIONS) {
    await prisma.rolePermission.upsert({
      where: { roleId_permissionKey: { roleId: ROLE_A_VIEWER_ID, permissionKey } },
      update: {},
      create: { tenantId: TENANT_A_ID, roleId: ROLE_A_VIEWER_ID, permissionKey },
    });
  }

  // 4. Seed local synthetic users (cocok dengan variabel di http/api.http)
  await prisma.user.upsert({
    where: { id: ADMIN_USER_ID },
    update: { fullName: 'Admin Acme (Local)', status: 'ACTIVE', passwordHash },
    create: {
      id: ADMIN_USER_ID,
      email: 'admin@acme.test',
      passwordHash,
      fullName: 'Admin Acme (Local)',
      status: 'ACTIVE',
      isPlatformAdmin: false,
      mfaEnabled: false,
    },
  });

  await prisma.user.upsert({
    where: { id: VIEWER_USER_ID },
    update: { fullName: 'Viewer Acme (Local)', status: 'ACTIVE', passwordHash },
    create: {
      id: VIEWER_USER_ID,
      email: 'viewer@acme.test',
      passwordHash,
      fullName: 'Viewer Acme (Local)',
      status: 'ACTIVE',
      isPlatformAdmin: false,
      mfaEnabled: false,
    },
  });

  // 5. Seed tenant memberships
  await prisma.tenantMembership.upsert({
    where: { tenantId_userId: { tenantId: TENANT_A_ID, userId: ADMIN_USER_ID } },
    update: { roleId: ROLE_A_ADMIN_ID, status: 'ACTIVE' },
    create: {
      tenantId: TENANT_A_ID,
      userId: ADMIN_USER_ID,
      roleId: ROLE_A_ADMIN_ID,
      status: 'ACTIVE',
    },
  });

  await prisma.tenantMembership.upsert({
    where: { tenantId_userId: { tenantId: TENANT_A_ID, userId: VIEWER_USER_ID } },
    update: { roleId: ROLE_A_VIEWER_ID, status: 'ACTIVE' },
    create: {
      tenantId: TENANT_A_ID,
      userId: VIEWER_USER_ID,
      roleId: ROLE_A_VIEWER_ID,
      status: 'ACTIVE',
    },
  });

  // 6. Seed 1 project per tenant (untuk pengujian langsung TEN-01 / TEN-04)
  await prisma.project.upsert({
    where: { id: PROJECT_A_ID },
    update: { name: 'Sample Project Tenant A' },
    create: {
      id: PROJECT_A_ID,
      tenantId: TENANT_A_ID,
      ownerId: ADMIN_USER_ID,
      name: 'Sample Project Tenant A',
      description: 'Project contoh milik Tenant A (Acme Corp)',
      status: 'ACTIVE',
    },
  });

  await prisma.project.upsert({
    where: { id: PROJECT_B_ID },
    update: { name: 'Confidential Project Tenant B' },
    create: {
      id: PROJECT_B_ID,
      tenantId: TENANT_B_ID,
      ownerId: ADMIN_USER_ID,
      name: 'Confidential Project Tenant B',
      description: 'Project contoh milik Tenant B untuk uji isolasi lintas tenant',
      status: 'ACTIVE',
    },
  });

  process.stdout.write(`Seed lokal selesai:
  - Tenant A: ${TENANT_A_ID} (acme-corp) | Project: ${PROJECT_A_ID}
  - Tenant B: ${TENANT_B_ID} (beta-org)  | Project: ${PROJECT_B_ID}
  - Admin A : admin@acme.test / StrongPass123! (role: tenant_admin)
  - Viewer A: viewer@acme.test / StrongPass123! (role: viewer)
`);
}

try {
  await seed();
} finally {
  await prisma.$disconnect();
}

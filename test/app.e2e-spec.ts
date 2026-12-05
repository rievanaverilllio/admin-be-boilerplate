import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { SignJWT } from 'jose';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/bootstrap/configure-app.js';
import { Permission } from '../src/common/constants/permissions.constants.js';
import { PrismaService } from '../src/infrastructure/database/prisma.service.js';
import { AuthTokenService } from '../src/modules/auth/services/auth-token.service.js';

const TENANT_A_ID = '11111111-1111-4111-8111-111111111111';
const TENANT_B_ID = '22222222-2222-4222-8222-222222222222';
const TENANT_SUSPENDED_ID = '33333333-3333-4333-8333-333333333333';

const USER_A_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const USER_READONLY_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const USER_REVOKED_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

const PROJECT_A_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const PROJECT_B_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';

const BFF_SECRET = 'e2e-bff-service-identity-secret-at-least-32-chars';
const JWT_SECRET = 'e2e-jwt-signing-secret-key-at-least-32-chars';

interface MockProject {
  id: string;
  tenantId: string;
  name: string;
  description: string | null;
  status: string;
  ownerId: string;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

function createInMemoryPrismaMock() {
  const now = new Date();
  let dbHealthy = true;

  const users = new Map([
    [
      USER_A_ID,
      {
        id: USER_A_ID,
        email: 'admin-a@acme.test',
        passwordHash: '$argon2id$should_never_leak',
        fullName: 'Alice Tenant A',
        status: 'ACTIVE',
        isPlatformAdmin: false,
        mfaEnabled: true,
        createdAt: now,
        updatedAt: now,
      },
    ],
    [
      USER_READONLY_ID,
      {
        id: USER_READONLY_ID,
        email: 'viewer-a@acme.test',
        passwordHash: '$argon2id$should_never_leak',
        fullName: 'Bob Viewer',
        status: 'ACTIVE',
        isPlatformAdmin: false,
        mfaEnabled: false,
        createdAt: now,
        updatedAt: now,
      },
    ],
    [
      USER_REVOKED_ID,
      {
        id: USER_REVOKED_ID,
        email: 'revoked@acme.test',
        passwordHash: '$argon2id$should_never_leak',
        fullName: 'Revoked Member',
        status: 'ACTIVE',
        isPlatformAdmin: false,
        mfaEnabled: false,
        createdAt: now,
        updatedAt: now,
      },
    ],
  ]);

  const tenants = new Map([
    [
      TENANT_A_ID,
      { id: TENANT_A_ID, slug: 'tenant-a', name: 'Tenant A', status: 'ACTIVE', planKey: 'pro' },
    ],
    [
      TENANT_B_ID,
      { id: TENANT_B_ID, slug: 'tenant-b', name: 'Tenant B', status: 'ACTIVE', planKey: 'pro' },
    ],
    [
      TENANT_SUSPENDED_ID,
      {
        id: TENANT_SUSPENDED_ID,
        slug: 'tenant-suspended',
        name: 'Suspended Tenant',
        status: 'SUSPENDED',
        planKey: 'starter',
      },
    ],
  ]);

  const memberships = new Map([
    [
      `${TENANT_A_ID}:${USER_A_ID}`,
      {
        id: 'mem-a-admin',
        tenantId: TENANT_A_ID,
        userId: USER_A_ID,
        status: 'ACTIVE',
        tenant: tenants.get(TENANT_A_ID)!,
        role: {
          id: 'role-a-admin',
          key: 'tenant_admin',
          name: 'Tenant Admin',
          permissions: [
            { permissionKey: Permission.PROJECTS_READ },
            { permissionKey: Permission.PROJECTS_WRITE },
            { permissionKey: Permission.PROJECTS_DELETE },
            { permissionKey: Permission.USERS_PROFILE_READ },
            { permissionKey: Permission.USERS_PROFILE_UPDATE },
            { permissionKey: Permission.AUDIT_EVENTS_READ },
          ],
        },
      },
    ],
    [
      `${TENANT_SUSPENDED_ID}:${USER_A_ID}`,
      {
        id: 'mem-a-suspended',
        tenantId: TENANT_SUSPENDED_ID,
        userId: USER_A_ID,
        status: 'ACTIVE',
        tenant: tenants.get(TENANT_SUSPENDED_ID)!,
        role: {
          id: 'role-susp-admin',
          key: 'tenant_admin',
          name: 'Tenant Admin',
          permissions: [{ permissionKey: Permission.PROJECTS_READ }],
        },
      },
    ],
    [
      `${TENANT_A_ID}:${USER_READONLY_ID}`,
      {
        id: 'mem-a-viewer',
        tenantId: TENANT_A_ID,
        userId: USER_READONLY_ID,
        status: 'ACTIVE',
        tenant: tenants.get(TENANT_A_ID)!,
        role: {
          id: 'role-a-viewer',
          key: 'viewer',
          name: 'Viewer',
          permissions: [{ permissionKey: Permission.PROJECTS_READ }],
        },
      },
    ],
    [
      `${TENANT_A_ID}:${USER_REVOKED_ID}`,
      {
        id: 'mem-a-revoked',
        tenantId: TENANT_A_ID,
        userId: USER_REVOKED_ID,
        status: 'REVOKED',
        tenant: tenants.get(TENANT_A_ID)!,
        role: {
          id: 'role-a-viewer',
          key: 'viewer',
          name: 'Viewer',
          permissions: [{ permissionKey: Permission.PROJECTS_READ }],
        },
      },
    ],
  ]);

  const projects = new Map<string, MockProject>([
    [
      PROJECT_A_ID,
      {
        id: PROJECT_A_ID,
        tenantId: TENANT_A_ID,
        name: 'Tenant A Project',
        description: 'Owned by Tenant A',
        status: 'ACTIVE',
        ownerId: USER_A_ID,
        version: 1,
        createdAt: now,
        updatedAt: now,
      },
    ],
    [
      PROJECT_B_ID,
      {
        id: PROJECT_B_ID,
        tenantId: TENANT_B_ID,
        name: 'Tenant B Confidential Project',
        description: 'Owned by Tenant B',
        status: 'ACTIVE',
        ownerId: USER_A_ID,
        version: 1,
        createdAt: now,
        updatedAt: now,
      },
    ],
  ]);

  const auditEvents: Array<Record<string, unknown>> = [];
  const activeSessions = new Set<string>([
    'session-admin-a',
    'session-viewer-a',
    'session-revoked',
  ]);

  return {
    setDbHealthy(healthy: boolean) {
      dbHealthy = healthy;
    },
    revokeSession(sessionId: string) {
      activeSessions.delete(sessionId);
    },
    restoreSession(sessionId: string) {
      activeSessions.add(sessionId);
    },
    getAuditEvents() {
      return auditEvents;
    },
    checkHealth: vi.fn(async () => {
      if (!dbHealthy) throw new Error('DB connection refused');
      return true;
    }),
    refreshToken: {
      findFirst: vi.fn(async ({ where }: { where: { familyId: string; userId: string } }) =>
        activeSessions.has(where.familyId) ? { id: `rt-${where.familyId}` } : null,
      ),
    },
    user: {
      findUnique: vi.fn(async ({ where }: { where: { id?: string; email?: string } }) => {
        if (where.id) return users.get(where.id) ?? null;
        if (where.email) {
          return Array.from(users.values()).find((u) => u.email === where.email) ?? null;
        }
        return null;
      }),
    },
    tenant: {
      findUnique: vi.fn(
        async ({ where }: { where: { id: string } }) => tenants.get(where.id) ?? null,
      ),
    },
    tenantMembership: {
      findUnique: vi.fn(
        async ({ where }: { where: { tenantId_userId: { tenantId: string; userId: string } } }) => {
          const key = `${where.tenantId_userId.tenantId}:${where.tenantId_userId.userId}`;
          return memberships.get(key) ?? null;
        },
      ),
      findMany: vi.fn(async () => []),
      count: vi.fn(async () => 0),
    },
    project: {
      findMany: vi.fn(async ({ where }: { where: { tenantId: string; status?: string } }) =>
        Array.from(projects.values()).filter((p) => p.tenantId === where.tenantId),
      ),
      count: vi.fn(
        async ({ where }: { where: { tenantId: string } }) =>
          Array.from(projects.values()).filter((p) => p.tenantId === where.tenantId).length,
      ),
      findFirst: vi.fn(async ({ where }: { where: { id: string; tenantId: string } }) => {
        const record = projects.get(where.id);
        if (!record || record.tenantId !== where.tenantId) return null;
        return record;
      }),
      create: vi.fn(
        async ({
          data,
        }: {
          data: { tenantId: string; ownerId: string; name: string; description: string | null };
        }) => {
          const created: MockProject = {
            id: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
            tenantId: data.tenantId,
            ownerId: data.ownerId,
            name: data.name,
            description: data.description,
            status: 'ACTIVE',
            version: 1,
            createdAt: new Date(),
            updatedAt: new Date(),
          };
          projects.set(created.id, created);
          return created;
        },
      ),
      updateMany: vi.fn(
        async ({ where }: { where: { id: string; tenantId: string; version: number } }) => {
          const record = projects.get(where.id);
          if (!record || record.tenantId !== where.tenantId || record.version !== where.version) {
            return { count: 0 };
          }
          record.version += 1;
          return { count: 1 };
        },
      ),
      deleteMany: vi.fn(async ({ where }: { where: { id: string; tenantId: string } }) => {
        const record = projects.get(where.id);
        if (!record || record.tenantId !== where.tenantId) {
          return { count: 0 };
        }
        projects.delete(where.id);
        return { count: 1 };
      }),
    },
    auditEvent: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        auditEvents.push(data);
        return data;
      }),
      findMany: vi.fn(async () => []),
      count: vi.fn(async () => 0),
    },
  };
}

describe('Backend Security, Multi-Tenant Isolation & Logging E2E (BE-SEC, TEN, BE-L11)', () => {
  let app: INestApplication<App>;
  let prismaMock: ReturnType<typeof createInMemoryPrismaMock>;
  let tokenService: AuthTokenService;
  let adminAToken: string;
  let viewerAToken: string;
  let revokedUserToken: string;

  beforeAll(async () => {
    process.env['NODE_ENV'] = 'test';
    process.env['SKIP_DB_CONNECT'] = 'true';
    process.env['DATABASE_URL'] = 'postgresql://test:test@localhost:5432/app_business';
    process.env['JWT_ALGORITHM'] = 'HS256';
    process.env['JWT_ACCESS_SECRET'] = JWT_SECRET;
    process.env['JWT_ISSUER'] = 'admin-be-boilerplate';
    process.env['JWT_AUDIENCE'] = 'admin-bff';
    process.env['REQUIRE_BFF_SERVICE_IDENTITY'] = 'true';
    process.env['BFF_SERVICE_IDENTITY_SECRET'] = BFF_SECRET;
    process.env['RATE_LIMIT_MAX'] = '200';

    prismaMock = createInMemoryPrismaMock();

    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(prismaMock)
      .compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();

    tokenService = app.get(AuthTokenService);
    adminAToken = (
      await tokenService.signAccessToken({
        userId: USER_A_ID,
        sessionId: 'session-admin-a',
        activeTenantId: TENANT_A_ID,
      })
    ).token;
    viewerAToken = (
      await tokenService.signAccessToken({
        userId: USER_READONLY_ID,
        sessionId: 'session-viewer-a',
        activeTenantId: TENANT_A_ID,
      })
    ).token;
    revokedUserToken = (
      await tokenService.signAccessToken({
        userId: USER_REVOKED_ID,
        sessionId: 'session-revoked',
        activeTenantId: TENANT_A_ID,
      })
    ).token;
  });

  beforeEach(() => {
    prismaMock.setDbHealthy(true);
    prismaMock.restoreSession('session-admin-a');
  });

  afterAll(async () => {
    await app.close();
  });

  describe('Health Probes (BE-D8)', () => {
    it('GET /health/live is public and returns minimal status without leaking internals', async () => {
      const res = await request(app.getHttpServer()).get('/health/live').expect(200);
      expect(res.body).toMatchObject({
        success: true,
        data: { status: 'ok' },
        meta: {
          correlation_id: expect.stringMatching(/^req_/),
          request_id: expect.stringMatching(/^api_/),
        },
      });
      expect(res.headers['x-powered-by']).toBeUndefined();
    });

    it('GET /health/ready requires BFF service identity when enforced, returns 200 when DB healthy and 503 DB-001 when DB down', async () => {
      await request(app.getHttpServer()).get('/health/ready').expect(401);

      await request(app.getHttpServer())
        .get('/health/ready')
        .set('x-service-identity', BFF_SECRET)
        .expect(200);

      prismaMock.setDbHealthy(false);
      const downRes = await request(app.getHttpServer())
        .get('/health/ready')
        .set('x-service-identity', BFF_SECRET)
        .expect(503);
      expect(downRes.body).toMatchObject({
        success: false,
        error: {
          code: 'DB-001',
          reference_id: expect.stringMatching(/^err_/),
        },
      });
    });
  });

  describe('Authentication & Service Boundary Negative Tests (BE-RUN-02, BE-SEC-01..03)', () => {
    it('BE-RUN-02: rejects request missing BFF service identity on protected AND internal /auth/login routes', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/users/me')
        .set('Authorization', `Bearer ${adminAToken}`)
        .expect(401);
      expect(res.body.error.code).toBe('AUTH-002');

      const loginRes = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email: 'admin-a@acme.test', password: 'StrongPassword123!' })
        .expect(401);
      expect(loginRes.body.error.code).toBe('AUTH-002');
    });

    it('immediately rejects access token with 401 AUTH-003 after session revocation', async () => {
      prismaMock.revokeSession('session-admin-a');

      const res = await request(app.getHttpServer())
        .get('/api/v1/users/me')
        .set('x-service-identity', BFF_SECRET)
        .set('Authorization', `Bearer ${adminAToken}`)
        .expect(401);

      expect(res.body.error.code).toBe('AUTH-003');
    });

    it('rejects oversized JSON request payloads (>100kb) with 413 FILE-001', async () => {
      const oversizedPayload = { name: 'a'.repeat(150_000) };

      const res = await request(app.getHttpServer())
        .post('/api/v1/projects')
        .set('x-service-identity', BFF_SECRET)
        .set('Authorization', `Bearer ${adminAToken}`)
        .set('x-tenant-id', TENANT_A_ID)
        .send(oversizedPayload)
        .expect(413);

      expect(res.body.error.code).toBe('FILE-001');
    });

    it('BE-SEC-01: rejects unauthenticated access to protected route by default (401 AUTH-002)', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/projects')
        .set('x-service-identity', BFF_SECRET)
        .expect(401);

      expect(res.body).toMatchObject({
        success: false,
        error: {
          code: 'AUTH-002',
          reference_id: expect.stringMatching(/^err_/),
        },
      });
    });

    it('BE-SEC-02: rejects token with wrong audience or invalid signature', async () => {
      const wrongAudToken = await new SignJWT({ sid: 's1' })
        .setProtectedHeader({ alg: 'HS256' })
        .setSubject(USER_A_ID)
        .setIssuer('admin-be-boilerplate')
        .setAudience('wrong-audience')
        .setJti('jti-1')
        .setIssuedAt()
        .setExpirationTime('10m')
        .sign(new TextEncoder().encode(JWT_SECRET));

      const res = await request(app.getHttpServer())
        .get('/api/v1/users/me')
        .set('x-service-identity', BFF_SECRET)
        .set('Authorization', `Bearer ${wrongAudToken}`)
        .expect(401);

      expect(res.body.error.code).toBe('AUTH-002');
    });

    it('BE-SEC-03: denies user lacking required RBAC permission (403 AUTH-004)', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/projects')
        .set('x-service-identity', BFF_SECRET)
        .set('Authorization', `Bearer ${viewerAToken}`)
        .set('x-tenant-id', TENANT_A_ID)
        .send({ name: 'Unauthorized Project' })
        .expect(403);

      expect(res.body.error.code).toBe('AUTH-004');
    });

    it('BE-SEC-12: response allowlist never exposes passwordHash on /users/me', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/users/me')
        .set('x-service-identity', BFF_SECRET)
        .set('Authorization', `Bearer ${adminAToken}`)
        .expect(200);

      expect(res.body.data).toMatchObject({
        id: USER_A_ID,
        email: 'admin-a@acme.test',
      });
      expect(res.body.data.passwordHash).toBeUndefined();
      expect(JSON.stringify(res.body)).not.toContain('should_never_leak');
    });
  });

  describe('Multi-Tenant Isolation Negative Tests (TEN-01..TEN-10 & BE-SEC-06/07)', () => {
    it('TEN-01: Tenant A attempting to read Tenant B project by ID receives 404 TENANT-003', async () => {
      const res = await request(app.getHttpServer())
        .get(`/api/v1/projects/${PROJECT_B_ID}`)
        .set('x-service-identity', BFF_SECRET)
        .set('Authorization', `Bearer ${adminAToken}`)
        .set('x-tenant-id', TENANT_A_ID)
        .expect(404);

      expect(res.body.error.code).toBe('TENANT-003');
      expect(JSON.stringify(res.body)).not.toContain('Tenant B Confidential Project');
    });

    it('TEN-02 & BE-SEC-06/07: rejects mass-assignment fields like tenantId/role with 422 API-001', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/projects')
        .set('x-service-identity', BFF_SECRET)
        .set('Authorization', `Bearer ${adminAToken}`)
        .set('x-tenant-id', TENANT_A_ID)
        .send({
          name: 'Legit Name',
          tenantId: TENANT_B_ID,
          role: 'super_admin',
        })
        .expect(422);

      expect(res.body.error.code).toBe('API-001');
      expect(res.body.error.fields).toBeDefined();
    });

    it('TEN-03: non-member forging x-tenant-id for Tenant B is rejected with 403 TENANT-002', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/projects')
        .set('x-service-identity', BFF_SECRET)
        .set('Authorization', `Bearer ${adminAToken}`)
        .set('x-tenant-id', TENANT_B_ID)
        .expect(403);

      expect(res.body.error.code).toBe('TENANT-002');
    });

    it('TEN-04: Tenant A attempting to update or delete Tenant B project is rejected with 404 TENANT-003', async () => {
      const patchRes = await request(app.getHttpServer())
        .patch(`/api/v1/projects/${PROJECT_B_ID}`)
        .set('x-service-identity', BFF_SECRET)
        .set('Authorization', `Bearer ${adminAToken}`)
        .set('x-tenant-id', TENANT_A_ID)
        .send({ name: 'Hijacked', version: 1 })
        .expect(404);
      expect(patchRes.body.error.code).toBe('TENANT-003');

      const delRes = await request(app.getHttpServer())
        .delete(`/api/v1/projects/${PROJECT_B_ID}`)
        .set('x-service-identity', BFF_SECRET)
        .set('Authorization', `Bearer ${adminAToken}`)
        .set('x-tenant-id', TENANT_A_ID)
        .expect(404);
      expect(delRes.body.error.code).toBe('TENANT-003');
    });

    it('TEN-08: user with REVOKED membership is denied with 403 TENANT-002 even with valid JWT', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/projects')
        .set('x-service-identity', BFF_SECRET)
        .set('Authorization', `Bearer ${revokedUserToken}`)
        .set('x-tenant-id', TENANT_A_ID)
        .expect(403);

      expect(res.body.error.code).toBe('TENANT-002');
    });

    it('TEN-10: accessing a SUSPENDED tenant is denied with 403 TENANT-004 and audited', async () => {
      const beforeCount = prismaMock.getAuditEvents().length;

      const res = await request(app.getHttpServer())
        .get('/api/v1/projects')
        .set('x-service-identity', BFF_SECRET)
        .set('Authorization', `Bearer ${adminAToken}`)
        .set('x-tenant-id', TENANT_SUSPENDED_ID)
        .expect(403);

      expect(res.body.error.code).toBe('TENANT-004');
      expect(prismaMock.getAuditEvents().length).toBeGreaterThan(beforeCount);
    });
  });

  describe('Correlation ID & Request ID Propagation (BE-L4 & BE-L11)', () => {
    it('propagates valid X-Correlation-ID from BFF and issues unique api_xxx X-Request-ID', async () => {
      const bffCorrelationId = 'req_01JBFFCORRELATION123456';

      const res = await request(app.getHttpServer())
        .get(`/api/v1/projects/${PROJECT_A_ID}`)
        .set('x-service-identity', BFF_SECRET)
        .set('Authorization', `Bearer ${adminAToken}`)
        .set('x-tenant-id', TENANT_A_ID)
        .set('x-correlation-id', bffCorrelationId)
        .expect(200);

      expect(res.headers['x-correlation-id']).toBe(bffCorrelationId);
      expect(res.headers['x-request-id']).toMatch(/^api_/);
      expect(res.body.meta.correlation_id).toBe(bffCorrelationId);
      expect(res.body.meta.request_id).toBe(res.headers['x-request-id']);
      expect(res.body.data.id).toBe(PROJECT_A_ID);
    });

    it('regenerates X-Correlation-ID when header is malformed/unsafe', async () => {
      const res = await request(app.getHttpServer())
        .get('/health/live')
        .set('x-correlation-id', 'bad header with spaces & $symbols!!')
        .expect(200);

      expect(res.headers['x-correlation-id']).toMatch(/^req_[0-9A-HJKMNP-TV-Z]{26}$/);
      expect(res.body.meta.correlation_id).toBe(res.headers['x-correlation-id']);
    });
  });
});

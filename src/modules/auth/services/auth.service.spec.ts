import { ConfigService } from '@nestjs/config';
import { describe, expect, it, vi } from 'vitest';
import type { AppConfig } from '../../../config/configuration.js';
import { EventCode } from '../../../common/constants/event-codes.constants.js';
import { AppException } from '../../../common/errors/app-exception.js';
import { ErrorCode } from '../../../common/errors/error-codes.js';
import type { PrismaService } from '../../../infrastructure/database/prisma.service.js';
import type { AuditService } from '../../audit/services/audit.service.js';
import type { MembershipsService } from '../../memberships/services/memberships.service.js';
import { AuthTokenService } from './auth-token.service.js';
import { AuthService } from './auth.service.js';
import { PasswordService } from './password.service.js';

describe('AuthService (Section 6.2, 6.3 & BE-SEC-14)', () => {
  const reqContext = {
    correlationId: 'req_01JAUTHUNITTEST0000000000',
    requestId: 'api_01JAUTHUNITTEST0000000000',
    startedAt: Date.now(),
  };

  const configService = {
    get: vi.fn((key: keyof AppConfig) => {
      if (key === 'jwt') {
        return {
          algorithm: 'HS256',
          accessSecret: 'unit-test-jwt-secret-key-at-least-32-chars',
          accessPrivateKey: '',
          accessPublicKey: '',
          issuer: 'admin-be-boilerplate',
          audience: 'admin-bff',
          accessTtlSeconds: 900,
          refreshTtlSeconds: 604800,
        };
      }
      return undefined;
    }),
  } as unknown as ConfigService<AppConfig, true>;

  const tokenService = new AuthTokenService(configService);
  const passwordService = new PasswordService();

  it('returns generic AUTH-001 for both nonexistent email and wrong password (prevents enumeration)', async () => {
    const validHash = await passwordService.hash('CorrectPassword123!');
    const prisma = {
      user: {
        findUnique: vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce({
          id: 'user-1',
          email: 'admin@acme.test',
          passwordHash: validHash,
          status: 'ACTIVE',
        }),
      },
    } as unknown as PrismaService;
    const auditService = {
      record: vi.fn().mockResolvedValue(undefined),
    } as unknown as AuditService;
    const membershipsService = {} as MembershipsService;

    const service = new AuthService(
      prisma,
      configService,
      passwordService,
      tokenService,
      membershipsService,
      auditService,
    );

    const err1 = await service
      .login({ email: 'nobody@acme.test', password: 'WrongPassword123!' }, reqContext)
      .catch((e: unknown) => e);
    const err2 = await service
      .login({ email: 'admin@acme.test', password: 'WrongPassword123!' }, reqContext)
      .catch((e: unknown) => e);

    expect(err1).toBeInstanceOf(AppException);
    expect(err2).toBeInstanceOf(AppException);
    expect((err1 as AppException).code).toBe(ErrorCode.AUTH_INVALID_CREDENTIALS);
    expect((err2 as AppException).code).toBe(ErrorCode.AUTH_INVALID_CREDENTIALS);
    expect((err1 as AppException).safeMessage).toBe((err2 as AppException).safeMessage);
  });

  it('detects refresh token reuse and revokes the entire token family (BE-SEC-14)', async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 2 });
    const prisma = {
      refreshToken: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'tok-old',
          userId: 'user-1',
          familyId: 'fam-1',
          activeTenantId: 'tenant-a',
          expiresAt: new Date(Date.now() + 60000),
          revokedAt: new Date(Date.now() - 1000),
          replacedByTokenId: 'tok-new',
          user: { id: 'user-1', status: 'ACTIVE' },
        }),
        updateMany,
      },
    } as unknown as PrismaService;
    const auditService = {
      record: vi.fn().mockResolvedValue(undefined),
    } as unknown as AuditService;

    const service = new AuthService(
      prisma,
      configService,
      passwordService,
      tokenService,
      {} as MembershipsService,
      auditService,
    );

    await expect(
      service.refresh({ refreshToken: 'a'.repeat(48) }, reqContext),
    ).rejects.toMatchObject({
      code: ErrorCode.AUTH_SESSION_REVOKED,
    });

    expect(updateMany).toHaveBeenCalledWith({
      where: { familyId: 'fam-1', revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
    expect(auditService.record).toHaveBeenCalledWith(
      expect.objectContaining({
        eventCode: EventCode.AUTH_SESSION_REVOKED,
        outcome: 'DENIED',
      }),
    );
  });
});

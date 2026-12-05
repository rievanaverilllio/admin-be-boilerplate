import { randomUUID } from 'node:crypto';
import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AppConfig } from '../../../config/configuration.js';
import { EventCode } from '../../../common/constants/event-codes.constants.js';
import { AppException } from '../../../common/errors/app-exception.js';
import { ErrorCode } from '../../../common/errors/error-codes.js';
import type { AuthenticatedUser, RequestContext } from '../../../common/logging/request-context.js';
import { PrismaService } from '../../../infrastructure/database/prisma.service.js';
import { AuditService } from '../../audit/services/audit.service.js';
import { MembershipsService } from '../../memberships/services/memberships.service.js';
import type {
  AuthTokensResponseDto,
  LoginDto,
  LogoutDto,
  RefreshTokenDto,
} from '../dto/auth.dto.js';
import { AuthTokenService } from './auth-token.service.js';
import { PasswordService } from './password.service.js';

/**
 * Authentication & Token Lifecycle Authority (Specification Section 6, B6, BE-SEC-14).
 */
@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService<AppConfig, true>,
    private readonly passwordService: PasswordService,
    private readonly tokenService: AuthTokenService,
    private readonly membershipsService: MembershipsService,
    private readonly auditService: AuditService,
  ) {}

  async login(dto: LoginDto, reqContext: RequestContext): Promise<AuthTokensResponseDto> {
    const normalizedEmail = dto.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({
      where: { email: normalizedEmail },
    });

    if (!user || user.status !== 'ACTIVE') {
      // Equalize Argon2id timing so attackers cannot enumerate registered emails by latency
      await this.passwordService.verifyDummy(dto.password);
      await this.recordFailedLogin(user?.id ?? null, reqContext, 'invalid_credentials');
      throw new AppException({
        code: ErrorCode.AUTH_INVALID_CREDENTIALS,
        httpStatus: HttpStatus.UNAUTHORIZED,
        module: 'auth.login',
        eventCode: EventCode.AUTH_LOGIN_FAILURE,
      });
    }

    const passwordValid = await this.passwordService.verify(user.passwordHash, dto.password);
    if (!passwordValid) {
      await this.recordFailedLogin(user.id, reqContext, 'invalid_credentials');
      throw new AppException({
        code: ErrorCode.AUTH_INVALID_CREDENTIALS,
        httpStatus: HttpStatus.UNAUTHORIZED,
        module: 'auth.login',
        eventCode: EventCode.AUTH_LOGIN_FAILURE,
      });
    }

    let activeTenantId: string | null = null;
    if (dto.tenantId) {
      const verified = await this.membershipsService.requireActiveMembership(
        user.id,
        dto.tenantId,
        reqContext,
      );
      activeTenantId = verified.id;
    }

    const familyId = randomUUID();
    const rawRefreshToken = this.tokenService.generateOpaqueRefreshToken();
    const tokenHash = this.tokenService.hashOpaqueToken(rawRefreshToken);
    const refreshTtlSeconds = this.configService.get('jwt', { infer: true }).refreshTtlSeconds;
    const expiresAt = new Date(Date.now() + refreshTtlSeconds * 1000);

    await this.prisma.refreshToken.create({
      data: {
        userId: user.id,
        familyId,
        tokenHash,
        activeTenantId,
        expiresAt,
      },
    });

    const signed = await this.tokenService.signAccessToken({
      userId: user.id,
      sessionId: familyId,
      activeTenantId,
    });

    await this.auditService.record({
      tenantId: activeTenantId,
      actorId: user.id,
      action: 'auth.login',
      eventCode: EventCode.AUTH_LOGIN_SUCCESS,
      targetType: 'session',
      targetId: familyId,
      outcome: 'SUCCESS',
      correlationId: reqContext.correlationId,
      requestId: reqContext.requestId,
      metadata: { authMethod: 'password' },
    });

    return {
      accessToken: signed.token,
      tokenType: 'Bearer',
      expiresInSeconds: signed.expiresInSeconds,
      refreshToken: rawRefreshToken,
      sessionId: familyId,
      activeTenantId,
    };
  }

  /**
   * Rotates refresh token and detects token reuse (Section 6.3 & BE-SEC-14).
   * If a previously rotated/revoked refresh token is presented, the entire token family is revoked.
   */
  async refresh(dto: RefreshTokenDto, reqContext: RequestContext): Promise<AuthTokensResponseDto> {
    const tokenHash = this.tokenService.hashOpaqueToken(dto.refreshToken);
    const existing = await this.prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    if (!existing) {
      throw new AppException({
        code: ErrorCode.AUTH_SESSION_INVALID,
        httpStatus: HttpStatus.UNAUTHORIZED,
        module: 'auth.refresh',
      });
    }

    // Reuse detection: token was already rotated or explicitly revoked -> revoke entire family!
    if (existing.revokedAt || existing.replacedByTokenId) {
      await this.prisma.refreshToken.updateMany({
        where: {
          familyId: existing.familyId,
          revokedAt: null,
        },
        data: { revokedAt: new Date() },
      });

      await this.auditService.record({
        tenantId: existing.activeTenantId,
        actorId: existing.userId,
        action: 'auth.refresh.reuse_detected',
        eventCode: EventCode.AUTH_SESSION_REVOKED,
        targetType: 'session',
        targetId: existing.familyId,
        outcome: 'DENIED',
        correlationId: reqContext.correlationId,
        requestId: reqContext.requestId,
        metadata: { reason: 'refresh_token_reuse_detected' },
      });

      throw new AppException({
        code: ErrorCode.AUTH_SESSION_REVOKED,
        httpStatus: HttpStatus.UNAUTHORIZED,
        module: 'auth.refresh',
        eventCode: EventCode.AUTH_SESSION_REVOKED,
      });
    }

    if (existing.expiresAt.getTime() <= Date.now() || existing.user.status !== 'ACTIVE') {
      throw new AppException({
        code: ErrorCode.AUTH_SESSION_INVALID,
        httpStatus: HttpStatus.UNAUTHORIZED,
        module: 'auth.refresh',
      });
    }

    const nextRawRefreshToken = this.tokenService.generateOpaqueRefreshToken();
    const nextTokenHash = this.tokenService.hashOpaqueToken(nextRawRefreshToken);
    const refreshTtlSeconds = this.configService.get('jwt', { infer: true }).refreshTtlSeconds;
    const nextExpiresAt = new Date(Date.now() + refreshTtlSeconds * 1000);
    const nextTokenId = randomUUID();

    await this.prisma.runInTransaction(async (tx) => {
      await tx.refreshToken.create({
        data: {
          id: nextTokenId,
          userId: existing.userId,
          familyId: existing.familyId,
          tokenHash: nextTokenHash,
          activeTenantId: existing.activeTenantId,
          expiresAt: nextExpiresAt,
        },
      });

      await tx.refreshToken.update({
        where: { id: existing.id },
        data: {
          revokedAt: new Date(),
          replacedByTokenId: nextTokenId,
        },
      });
    });

    const signed = await this.tokenService.signAccessToken({
      userId: existing.userId,
      sessionId: existing.familyId,
      activeTenantId: existing.activeTenantId,
    });

    return {
      accessToken: signed.token,
      tokenType: 'Bearer',
      expiresInSeconds: signed.expiresInSeconds,
      refreshToken: nextRawRefreshToken,
      sessionId: existing.familyId,
      activeTenantId: existing.activeTenantId,
    };
  }

  async logout(
    dto: LogoutDto,
    user: AuthenticatedUser,
    reqContext: RequestContext,
  ): Promise<{ revoked: true }> {
    let targetFamilyId = user.sessionId;

    if (dto.refreshToken) {
      const tokenHash = this.tokenService.hashOpaqueToken(dto.refreshToken);
      const tokenRecord = await this.prisma.refreshToken.findUnique({ where: { tokenHash } });
      if (tokenRecord && tokenRecord.userId === user.id) {
        targetFamilyId = tokenRecord.familyId;
      }
    }

    await this.prisma.refreshToken.updateMany({
      where: {
        userId: user.id,
        familyId: targetFamilyId,
        revokedAt: null,
      },
      data: { revokedAt: new Date() },
    });

    await this.auditService.record({
      tenantId: user.tokenTenantId ?? null,
      actorId: user.id,
      action: 'auth.logout',
      eventCode: EventCode.AUTH_SESSION_REVOKED,
      targetType: 'session',
      targetId: targetFamilyId,
      outcome: 'SUCCESS',
      correlationId: reqContext.correlationId,
      requestId: reqContext.requestId,
      metadata: { reason: 'user_logout' },
    });

    return { revoked: true };
  }

  private async recordFailedLogin(
    actorId: string | null,
    reqContext: RequestContext,
    reason: string,
  ): Promise<void> {
    await this.auditService
      .record({
        tenantId: null,
        actorId,
        action: 'auth.login',
        eventCode: EventCode.AUTH_LOGIN_FAILURE,
        targetType: 'session',
        targetId: null,
        outcome: 'FAILURE',
        correlationId: reqContext.correlationId,
        requestId: reqContext.requestId,
        metadata: { reason },
      })
      .catch(() => undefined);
  }
}

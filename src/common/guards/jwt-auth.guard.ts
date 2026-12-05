import { HttpStatus, Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator.js';
import { AppException } from '../errors/app-exception.js';
import { ErrorCode } from '../errors/error-codes.js';
import { AppLoggerService } from '../logging/app-logger.service.js';
import type { AppRequest } from '../logging/request-context.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { AuthTokenService } from '../../modules/auth/services/auth-token.service.js';

/**
 * Global Default-Deny Authentication Guard (Specification Section 7.1, 14, B5, BE-SEC-01, BE-SEC-02).
 *
 * - Protects ALL routes unless explicitly decorated with @Public().
 * - Verifies Bearer JWT signature, algorithm allowlist, issuer, audience, exp, nbf.
 * - Verifies user exists and account status is ACTIVE on the server.
 * - Populates req.user and pseudonymized req.context.actorRef.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokenService: AuthTokenService,
    private readonly prisma: PrismaService,
    private readonly logger: AppLoggerService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const req = context.switchToHttp().getRequest<AppRequest>();
    const rawAuth = req.headers.authorization;
    if (!rawAuth || !rawAuth.startsWith('Bearer ')) {
      throw new AppException({
        code: ErrorCode.AUTH_SESSION_INVALID,
        httpStatus: HttpStatus.UNAUTHORIZED,
        module: 'security.jwt_auth',
      });
    }

    const token = rawAuth.slice(7).trim();
    if (!token) {
      throw new AppException({
        code: ErrorCode.AUTH_SESSION_INVALID,
        httpStatus: HttpStatus.UNAUTHORIZED,
        module: 'security.jwt_auth',
      });
    }

    const claims = await this.tokenService.verifyAccessToken(token);

    // Run user status check and instant session revocation check in parallel (1 DB RTT instead of 2)
    const [user, activeSession] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: claims.sub },
        select: {
          id: true,
          email: true,
          fullName: true,
          status: true,
          isPlatformAdmin: true,
        },
      }),
      this.prisma.refreshToken.findFirst({
        where: {
          familyId: claims.sid,
          userId: claims.sub,
          revokedAt: null,
          expiresAt: { gt: new Date() },
        },
        select: { id: true },
      }),
    ]);

    if (!user || user.status !== 'ACTIVE') {
      throw new AppException({
        code: ErrorCode.AUTH_SESSION_INVALID,
        httpStatus: HttpStatus.UNAUTHORIZED,
        module: 'security.jwt_auth',
      });
    }

    if (!activeSession) {
      throw new AppException({
        code: ErrorCode.AUTH_SESSION_REVOKED,
        httpStatus: HttpStatus.UNAUTHORIZED,
        module: 'security.jwt_auth',
      });
    }

    req.user = {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      status: user.status,
      isPlatformAdmin: user.isPlatformAdmin,
      sessionId: claims.sid,
      tokenTenantId: claims.tid,
    };

    if (req.context) {
      req.context.actorId = user.id;
      req.context.actorRef = this.logger.pseudonymize('usr', user.id);
    }

    return true;
  }
}

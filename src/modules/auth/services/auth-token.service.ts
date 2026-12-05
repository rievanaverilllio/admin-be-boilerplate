import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SignJWT, importPKCS8, importSPKI, jwtVerify, type JWTPayload } from 'jose';
import type { AppConfig } from '../../../config/configuration.js';
import { AppException } from '../../../common/errors/app-exception.js';
import { ErrorCode } from '../../../common/errors/error-codes.js';

export interface AccessTokenClaims {
  sub: string;
  sid: string;
  jti: string;
  tid?: string;
}

/**
 * JWT Access Token & Opaque Refresh Token Service (Specification Section 6.3 & B6).
 *
 * Enforces:
 * - Strict algorithm allowlist (single configured algorithm, never 'none')
 * - Strict issuer, audience, exp, and nbf validation
 * - Minimal claims (sub, sid, jti, optional tid) — no sensitive PII inside JWT
 * - Memoized CryptoKey/Uint8Array so PEM/secret keys are imported once, not per request
 */
@Injectable()
export class AuthTokenService {
  private readonly jwtConfig: AppConfig['jwt'];
  private signingKeyPromise?: Promise<Uint8Array | CryptoKey>;
  private verificationKeyPromise?: Promise<Uint8Array | CryptoKey>;

  constructor(configService: ConfigService<AppConfig, true>) {
    this.jwtConfig = configService.get('jwt', { infer: true });
  }

  async signAccessToken(input: {
    userId: string;
    sessionId: string;
    activeTenantId?: string | null;
  }): Promise<{ token: string; expiresInSeconds: number; jti: string }> {
    const signingKey = await this.getSigningKey();
    const jti = randomUUID();
    const nowSeconds = Math.floor(Date.now() / 1000);

    const payload: Record<string, unknown> = {
      sid: input.sessionId,
    };
    if (input.activeTenantId) {
      payload['tid'] = input.activeTenantId;
    }

    const token = await new SignJWT(payload)
      .setProtectedHeader({ alg: this.jwtConfig.algorithm, typ: 'JWT' })
      .setSubject(input.userId)
      .setIssuer(this.jwtConfig.issuer)
      .setAudience(this.jwtConfig.audience)
      .setJti(jti)
      .setIssuedAt(nowSeconds)
      .setNotBefore(nowSeconds)
      .setExpirationTime(nowSeconds + this.jwtConfig.accessTtlSeconds)
      .sign(signingKey);

    return {
      token,
      expiresInSeconds: this.jwtConfig.accessTtlSeconds,
      jti,
    };
  }

  async verifyAccessToken(token: string): Promise<AccessTokenClaims> {
    const verificationKey = await this.getVerificationKey();

    let payload: JWTPayload;
    try {
      const verified = await jwtVerify(token, verificationKey, {
        algorithms: [this.jwtConfig.algorithm],
        issuer: this.jwtConfig.issuer,
        audience: this.jwtConfig.audience,
        clockTolerance: 5,
      });
      payload = verified.payload;
    } catch {
      throw new AppException({
        code: ErrorCode.AUTH_SESSION_INVALID,
        httpStatus: HttpStatus.UNAUTHORIZED,
        module: 'auth.token',
      });
    }

    const sub = payload.sub;
    const sid = typeof payload['sid'] === 'string' ? payload['sid'] : undefined;
    const jti = payload.jti;
    const tid = typeof payload['tid'] === 'string' ? payload['tid'] : undefined;

    if (!sub || !sid || !jti) {
      throw new AppException({
        code: ErrorCode.AUTH_SESSION_INVALID,
        httpStatus: HttpStatus.UNAUTHORIZED,
        module: 'auth.token',
      });
    }

    return { sub, sid, jti, tid };
  }

  generateOpaqueRefreshToken(): string {
    return randomBytes(48).toString('base64url');
  }

  hashOpaqueToken(rawToken: string): string {
    return createHash('sha256').update(rawToken).digest('hex');
  }

  private getSigningKey(): Promise<Uint8Array | CryptoKey> {
    if (!this.signingKeyPromise) {
      this.signingKeyPromise =
        this.jwtConfig.algorithm === 'HS256'
          ? Promise.resolve(new TextEncoder().encode(this.jwtConfig.accessSecret))
          : importPKCS8(this.jwtConfig.accessPrivateKey, this.jwtConfig.algorithm);
    }
    return this.signingKeyPromise;
  }

  private getVerificationKey(): Promise<Uint8Array | CryptoKey> {
    if (!this.verificationKeyPromise) {
      this.verificationKeyPromise =
        this.jwtConfig.algorithm === 'HS256'
          ? Promise.resolve(new TextEncoder().encode(this.jwtConfig.accessSecret))
          : importSPKI(this.jwtConfig.accessPublicKey, this.jwtConfig.algorithm);
    }
    return this.verificationKeyPromise;
  }
}

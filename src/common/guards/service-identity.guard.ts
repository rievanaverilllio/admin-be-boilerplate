import { timingSafeEqual } from 'node:crypto';
import { HttpStatus, Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import type { AppConfig } from '../../config/configuration.js';
import {
  ENDPOINT_CLASS_KEY,
  type EndpointExposureClass,
} from '../decorators/endpoint-class.decorator.js';
import { AppException } from '../errors/app-exception.js';
import { ErrorCode } from '../errors/error-codes.js';
import type { AppRequest } from '../logging/request-context.js';

/**
 * Verifies Next.js BFF workload/service identity header on internal API calls
 * (Specification Part 2 B4/B6, BE-RUN-02, BE-D6).
 *
 * - Skips ONLY routes explicitly classified as @EndpointClass('PUBLIC') (e.g. GET /health/live).
 * - Still enforces BFF service identity on @Public() INTERNAL routes such as /auth/login,
 *   /auth/refresh, and /health/ready so unauthenticated callers cannot bypass the BFF boundary.
 * - Uses constant-time comparison to avoid timing side-channels.
 */
@Injectable()
export class ServiceIdentityGuard implements CanActivate {
  private readonly bffConfig: AppConfig['bff'];
  private readonly expectedSecretBuf: Buffer;

  constructor(
    private readonly reflector: Reflector,
    configService: ConfigService<AppConfig, true>,
  ) {
    this.bffConfig = configService.get('bff', { infer: true });
    this.expectedSecretBuf = Buffer.from(this.bffConfig.serviceIdentitySecret, 'utf8');
  }

  canActivate(context: ExecutionContext): boolean {
    if (!this.bffConfig.requireServiceIdentity) {
      return true;
    }

    const endpointClass = this.reflector.getAllAndOverride<EndpointExposureClass>(
      ENDPOINT_CLASS_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (endpointClass === 'PUBLIC') {
      return true;
    }

    const req = context.switchToHttp().getRequest<AppRequest>();
    const rawHeader = req.headers[this.bffConfig.serviceIdentityHeader];
    const provided = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;

    if (!provided || !this.constantTimeEquals(provided)) {
      throw new AppException({
        code: ErrorCode.AUTH_SESSION_INVALID,
        httpStatus: HttpStatus.UNAUTHORIZED,
        message: 'Identitas layanan pemanggil tidak valid.',
        module: 'security.service_identity',
      });
    }

    return true;
  }

  private constantTimeEquals(provided: string): boolean {
    const providedBuf = Buffer.from(provided, 'utf8');
    if (providedBuf.length !== this.expectedSecretBuf.length) {
      return false;
    }
    return timingSafeEqual(providedBuf, this.expectedSecretBuf);
  }
}

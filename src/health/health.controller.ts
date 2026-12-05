import { Controller, Get, HttpStatus } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { EndpointClass } from '../common/decorators/endpoint-class.decorator.js';
import { Public } from '../common/decorators/public.decorator.js';
import { SkipTenantCheck } from '../common/decorators/tenant.decorator.js';
import { AppException } from '../common/errors/app-exception.js';
import { ErrorCode } from '../common/errors/error-codes.js';
import { PrismaService } from '../infrastructure/database/prisma.service.js';

/**
 * Health Probes (Specification Section 23 & BE-D8).
 *
 * - GET /health/live: Lightweight process liveness check (no heavy DB queries, minimal public output).
 * - GET /health/ready: Dependency readiness check with short timeout (maps DB failure to DB-001 / 503).
 *   Note: In production, Caddy only routes public domain to Next.js; NestJS /health/ready is internal-only.
 */
@ApiTags('Health')
@SkipThrottle()
@SkipTenantCheck()
@Controller('health')
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  @Public()
  @EndpointClass('PUBLIC')
  @Get('live')
  @ApiOperation({ summary: 'Process liveness probe (lightweight, no DB query)' })
  @ApiOkResponse({ description: 'Process is alive' })
  live(): { status: 'ok' } {
    return { status: 'ok' };
  }

  @Public()
  @EndpointClass('INTERNAL')
  @Get('ready')
  @ApiOperation({ summary: 'Dependency readiness probe (short-timeout database check)' })
  @ApiOkResponse({ description: 'Service is ready to serve traffic' })
  async ready(): Promise<{ status: 'ready'; checks: { database: 'up' } }> {
    try {
      await this.prisma.checkHealth(2000);
      return {
        status: 'ready',
        checks: { database: 'up' },
      };
    } catch (error) {
      throw new AppException({
        code: ErrorCode.DB_UNAVAILABLE,
        httpStatus: HttpStatus.SERVICE_UNAVAILABLE,
        module: 'health.ready',
        cause: error,
      });
    }
  }
}

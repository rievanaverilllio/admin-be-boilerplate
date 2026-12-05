import { MiddlewareConsumer, Module, type NestModule } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { GlobalExceptionFilter } from './common/errors/global-exception.filter.js';
import { OutboundHttpModule } from './common/http/outbound-http.module.js';
import { AppThrottlerGuard } from './common/guards/app-throttler.guard.js';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard.js';
import { PermissionsGuard } from './common/guards/permissions.guard.js';
import { ServiceIdentityGuard } from './common/guards/service-identity.guard.js';
import { TenantContextGuard } from './common/guards/tenant-context.guard.js';
import { ResponseEnvelopeInterceptor } from './common/interceptors/response-envelope.interceptor.js';
import { CorrelationIdMiddleware } from './common/logging/correlation-id.middleware.js';
import { HttpLoggingInterceptor } from './common/logging/http-logging.interceptor.js';
import { LoggerModule } from './common/logging/logger.module.js';
import { loadConfiguration, type AppConfig } from './config/configuration.js';
import { HealthModule } from './health/health.module.js';
import { DatabaseModule } from './infrastructure/database/database.module.js';
import { AuditModule } from './modules/audit/audit.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { MembershipsModule } from './modules/memberships/memberships.module.js';
import { PermissionsModule } from './modules/permissions/permissions.module.js';
import { ProjectsModule } from './modules/projects/projects.module.js';
import { RolesModule } from './modules/roles/roles.module.js';
import { TenantsModule } from './modules/tenants/tenants.module.js';
import { UsersModule } from './modules/users/users.module.js';

@Module({
  imports: [
    // Fail-fast configuration validation at bootstrap (Section 22 / SYS-002)
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      load: [() => loadConfiguration(process.env)],
    }),

    // Application-level rate limiting (Section 16 / BE-SEC-08)
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService<AppConfig, true>) => {
        const rateLimit = configService.get('rateLimit', { infer: true });
        return {
          throttlers: [
            {
              name: 'default',
              ttl: rateLimit.ttlMs,
              limit: rateLimit.max,
            },
          ],
        };
      },
    }),

    // Core cross-cutting infrastructure
    LoggerModule,
    OutboundHttpModule,
    DatabaseModule,
    HealthModule,

    // Modular monolith domain modules (Section 4)
    AuditModule,
    MembershipsModule,
    AuthModule,
    UsersModule,
    TenantsModule,
    RolesModule,
    PermissionsModule,
    ProjectsModule,
  ],
  providers: [
    // Request lifecycle guard order (Specification Section 5 & B3):
    // 1. Rate limiting
    { provide: APP_GUARD, useClass: AppThrottlerGuard },
    // 2. BFF service identity verification (when enabled / production)
    { provide: APP_GUARD, useClass: ServiceIdentityGuard },
    // 3. Global default-deny JWT authentication guard
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    // 4. Authoritative tenant membership & status resolver
    { provide: APP_GUARD, useClass: TenantContextGuard },
    // 5. Fail-closed RBAC permission guard
    { provide: APP_GUARD, useClass: PermissionsGuard },

    // Response normalization & single-boundary HTTP access logging
    { provide: APP_INTERCEPTOR, useClass: HttpLoggingInterceptor },
    { provide: APP_INTERCEPTOR, useClass: ResponseEnvelopeInterceptor },

    // Global canonical error normalization & single-boundary error logging (BE-L5)
    { provide: APP_FILTER, useClass: GlobalExceptionFilter },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(CorrelationIdMiddleware).forRoutes('*');
  }
}

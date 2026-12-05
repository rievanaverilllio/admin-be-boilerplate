import { RequestMethod, type INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule, type OpenAPIObject } from '@nestjs/swagger';
import type { Express } from 'express';
import helmet from 'helmet';
import { HEADERS } from '../common/constants/headers.constants.js';
import { ErrorResponseDto } from '../common/dto/error-response.dto.js';
import { AppLoggerService } from '../common/logging/app-logger.service.js';
import { createGlobalValidationPipe } from '../common/pipes/validation.pipe.js';
import type { AppConfig } from '../config/configuration.js';

export function buildOpenApiDocument(app: INestApplication, config: AppConfig): OpenAPIObject {
  const swaggerConfig = new DocumentBuilder()
    .setTitle('Admin Backend API Boilerplate')
    .setDescription(
      'Multi-tenant NestJS modular monolith API (Specification V1.4.1 — Security, Multi-Tenancy, Centralized Logging & Error Code Catalog).',
    )
    .setVersion(config.releaseVersion)
    .addBearerAuth(
      {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        description: 'Short-lived access token forwarded by Next.js BFF',
      },
      'bearer',
    )
    .addApiKey(
      {
        type: 'apiKey',
        in: 'header',
        name: HEADERS.SERVICE_IDENTITY,
        description: 'Next.js BFF workload/service identity credential',
      },
      'service-identity',
    )
    .addGlobalParameters({
      name: HEADERS.CORRELATION_ID,
      in: 'header',
      required: false,
      description: 'Cross-service correlation ID (req_<ULID>)',
      schema: { type: 'string' },
    })
    .build();

  return SwaggerModule.createDocument(app, swaggerConfig, {
    extraModels: [ErrorResponseDto],
  });
}

/**
 * Shared HTTP application configuration used by both production bootstrap (`src/main.ts`)
 * and automated E2E/security tests so runtime controls match identically.
 */
export function configureApp(app: INestApplication): void {
  const configService = app.get<ConfigService<AppConfig, true>>(ConfigService);
  const logger = app.get(AppLoggerService);

  app.useLogger(logger);

  const nodeEnv = configService.get('nodeEnv', { infer: true });
  const networkConfig = configService.get('network', { infer: true });
  const serviceName = configService.get('serviceName', { infer: true });
  const releaseVersion = configService.get('releaseVersion', { infer: true });

  const expressApp = app.getHttpAdapter().getInstance() as Express;
  expressApp.disable('x-powered-by');
  if (networkConfig.trustProxy) {
    expressApp.set('trust proxy', 1);
  }

  // Explicit body size limits to mitigate oversized-payload DoS (Section 15 & B3)
  const nestExpressApp = app as NestExpressApplication;
  if (typeof nestExpressApp.useBodyParser === 'function') {
    nestExpressApp.useBodyParser('json', { limit: '100kb' });
    nestExpressApp.useBodyParser('urlencoded', { limit: '100kb', extended: false });
  }

  // Security headers (Section 15.1 — CSP stays on Next.js web origin)
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
    }),
  );

  // Strict CORS: disabled by default when API is private behind BFF; exact allowlist only (Section 15.1 & B12)
  if (networkConfig.corsAllowedOrigins.length > 0) {
    app.enableCors({
      origin: networkConfig.corsAllowedOrigins,
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: [
        'Content-Type',
        'Authorization',
        HEADERS.CORRELATION_ID,
        HEADERS.TENANT_ID,
        HEADERS.IDEMPOTENCY_KEY,
      ],
      exposedHeaders: ['X-Correlation-ID', 'X-Request-ID', 'Retry-After'],
    });
  }

  // Versioned REST API prefix /api/v1 while keeping /health/live & /health/ready at root (Section 10 & BE-D8)
  app.setGlobalPrefix('api/v1', {
    exclude: [
      { path: 'health/live', method: RequestMethod.GET },
      { path: 'health/ready', method: RequestMethod.GET },
    ],
  });

  // Global mass-assignment-safe ValidationPipe mapping errors to API-001 (Section 11.1 & BE-L5)
  app.useGlobalPipes(createGlobalValidationPipe());

  // OpenAPI docs strictly restricted to non-production environments (Section 10, B5, BE-SEC-13)
  if (nodeEnv !== 'production') {
    const document = buildOpenApiDocument(app, {
      nodeEnv,
      port: configService.get('port', { infer: true }),
      serviceName,
      releaseVersion,
      logLevel: configService.get('logLevel', { infer: true }),
      database: configService.get('database', { infer: true }),
      jwt: configService.get('jwt', { infer: true }),
      bff: configService.get('bff', { infer: true }),
      network: networkConfig,
      rateLimit: configService.get('rateLimit', { infer: true }),
      logging: configService.get('logging', { infer: true }),
    });
    SwaggerModule.setup('api/docs', app, document);
  }

  app.enableShutdownHooks();
}

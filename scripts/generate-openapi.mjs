import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../dist/app.module.js';
import { buildOpenApiDocument, configureApp } from '../dist/bootstrap/configure-app.js';

async function generateOpenApi() {
  process.env['NODE_ENV'] = 'test';
  process.env['SKIP_DB_CONNECT'] = 'true';
  process.env['DATABASE_URL'] =
    process.env['DATABASE_URL'] ||
    'postgresql://placeholder:placeholder@localhost:5432/app_business';
  process.env['JWT_ACCESS_SECRET'] =
    process.env['JWT_ACCESS_SECRET'] || 'openapi-generation-placeholder-secret-32chars';

  const app = await NestFactory.create(AppModule, { logger: false });
  configureApp(app);

  const configService = app.get(ConfigService);
  const doc = buildOpenApiDocument(app, {
    nodeEnv: configService.get('nodeEnv'),
    port: configService.get('port'),
    serviceName: configService.get('serviceName'),
    releaseVersion: configService.get('releaseVersion'),
    logLevel: configService.get('logLevel'),
    database: configService.get('database'),
    jwt: configService.get('jwt'),
    bff: configService.get('bff'),
    network: configService.get('network'),
    rateLimit: configService.get('rateLimit'),
    logging: configService.get('logging'),
  });

  const docsDir = resolve(import.meta.dirname, '..', 'docs');
  mkdirSync(docsDir, { recursive: true });
  const outputPath = resolve(docsDir, 'openapi.json');
  writeFileSync(outputPath, `${JSON.stringify(doc, null, 2)}\n`, 'utf8');

  await app.close();
  process.stdout.write(`OpenAPI specification exported to ${outputPath}\n`);
}

await generateOpenApi();

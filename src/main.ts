import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { configureApp } from './bootstrap/configure-app.js';
import { AppLoggerService } from './common/logging/app-logger.service.js';
import type { AppConfig } from './config/configuration.js';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, {
    bufferLogs: true,
    rawBody: true,
  });

  configureApp(app);

  const configService = app.get<ConfigService<AppConfig, true>>(ConfigService);
  const logger = app.get(AppLoggerService);
  const port = configService.get('port', { infer: true });
  const nodeEnv = configService.get('nodeEnv', { infer: true });

  await app.listen(port, '0.0.0.0');

  logger.info('NestJS backend listening', {
    module: 'bootstrap',
    port,
    nodeEnv,
    openApiEnabled: nodeEnv !== 'production',
  });
}

await bootstrap();

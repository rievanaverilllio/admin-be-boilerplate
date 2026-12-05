import { Global, Module } from '@nestjs/common';
import { AppLoggerService } from './app-logger.service.js';
import { CorrelationIdMiddleware } from './correlation-id.middleware.js';
import { HttpLoggingInterceptor } from './http-logging.interceptor.js';

@Global()
@Module({
  providers: [AppLoggerService, CorrelationIdMiddleware, HttpLoggingInterceptor],
  exports: [AppLoggerService, CorrelationIdMiddleware, HttpLoggingInterceptor],
})
export class LoggerModule {}

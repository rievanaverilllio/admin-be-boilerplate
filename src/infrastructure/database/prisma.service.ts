import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient, type Prisma } from '@prisma/client';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  async onModuleInit(): Promise<void> {
    if (process.env['NODE_ENV'] === 'test' && process.env['SKIP_DB_CONNECT'] === 'true') {
      return;
    }
    await this.$connect();
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }

  /**
   * Short-timeout readiness check for GET /health/ready (BE-D8).
   */
  async checkHealth(timeoutMs = 2000): Promise<boolean> {
    const timeoutPromise = new Promise<never>((_, reject) => {
      const timer = setTimeout(() => reject(new Error('Database readiness timeout')), timeoutMs);
      timer.unref();
    });

    await Promise.race([this.$queryRaw`SELECT 1`, timeoutPromise]);
    return true;
  }

  /**
   * Explicit interactive transaction wrapper for multi-record atomic operations (Section 13 / P8).
   */
  runInTransaction<T>(
    fn: (tx: Prisma.TransactionClient) => Promise<T>,
    options?: { maxWait?: number; timeout?: number },
  ): Promise<T> {
    return this.$transaction(fn, {
      maxWait: options?.maxWait ?? 5000,
      timeout: options?.timeout ?? 10000,
    });
  }
}

import { HttpStatus, type ArgumentsHost } from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import { Prisma } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import type { AppLoggerService } from '../logging/app-logger.service.js';
import type { AppRequest } from '../logging/request-context.js';
import { AppException } from './app-exception.js';
import { ErrorCode } from './error-codes.js';
import { GlobalExceptionFilter } from './global-exception.filter.js';

function createMockHost(reqOverrides: Partial<AppRequest> = {}) {
  const headers: Record<string, string> = {};
  let statusCode = 200;
  let body: Record<string, unknown> | undefined;

  const req = {
    method: 'GET',
    url: '/api/v1/projects/123?secret=should_not_log',
    originalUrl: '/api/v1/projects/123?secret=should_not_log',
    baseUrl: '/api/v1/projects',
    route: { path: '/:id' },
    context: {
      correlationId: 'req_01JTESTCORRELATION00000000',
      requestId: 'api_01JTESTREQUESTID000000000',
      startedAt: Date.now() - 10,
      tenantRef: 'tnt_abcdef123456',
      actorRef: 'usr_123456abcdef',
    },
    ...reqOverrides,
  } as unknown as AppRequest;

  const res = {
    setHeader: vi.fn((k: string, v: string) => {
      headers[k.toLowerCase()] = v;
    }),
    getHeader: vi.fn((k: string) => headers[k.toLowerCase()]),
    status: vi.fn((code: number) => {
      statusCode = code;
      return res;
    }),
    json: vi.fn((payload: Record<string, unknown>) => {
      body = payload;
      return res;
    }),
  };

  const host = {
    getType: () => 'http',
    switchToHttp: () => ({
      getRequest: () => req,
      getResponse: () => res,
    }),
  } as unknown as ArgumentsHost;

  return {
    host,
    req,
    res,
    getStatus: () => statusCode,
    getBody: () => body,
    getHeaders: () => headers,
  };
}

describe('GlobalExceptionFilter (BE-L5 & BE-L11)', () => {
  function createMockLogger() {
    return {
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
      fatal: vi.fn(),
    } as unknown as AppLoggerService;
  }

  it('normalizes typed AppException and logs once with reference_id and correlation_id', () => {
    const logger = createMockLogger();
    const filter = new GlobalExceptionFilter(logger);
    const mock = createMockHost();

    filter.catch(
      new AppException({
        code: ErrorCode.TENANT_RESOURCE_DENIED,
        httpStatus: HttpStatus.NOT_FOUND,
        module: 'projects',
      }),
      mock.host,
    );

    expect(mock.getStatus()).toBe(404);
    expect(mock.req.context.errorLogged).toBe(true);
    expect(mock.getBody()).toMatchObject({
      success: false,
      error: {
        code: 'TENANT-003',
        reference_id: expect.stringMatching(/^err_/),
      },
      meta: {
        correlation_id: 'req_01JTESTCORRELATION00000000',
        request_id: 'api_01JTESTREQUESTID000000000',
      },
    });
    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('maps unknown exceptions to SYS-001 (500) without leaking stack traces or SQL details', () => {
    const logger = createMockLogger();
    const filter = new GlobalExceptionFilter(logger);
    const mock = createMockHost();

    filter.catch(
      new Error('SELECT * FROM users WHERE secret_col = 1 failed at /app/src/secret.ts'),
      mock.host,
    );

    expect(mock.getStatus()).toBe(500);
    const serialized = JSON.stringify(mock.getBody());
    expect(serialized).toContain('SYS-001');
    expect(serialized).not.toContain('SELECT * FROM');
    expect(serialized).not.toContain('/app/src/secret.ts');
    expect(serialized).not.toContain('stack');
    expect(logger.error).toHaveBeenCalledTimes(1);
  });

  it('maps Prisma P2002 unique constraint violation to DB-003 (409) safely', () => {
    const logger = createMockLogger();
    const filter = new GlobalExceptionFilter(logger);
    const mock = createMockHost();

    const prismaError = new Prisma.PrismaClientKnownRequestError(
      'Unique constraint failed on the fields: (`tenant_id`,`name`)',
      { code: 'P2002', clientVersion: '6.19.3' },
    );

    filter.catch(prismaError, mock.host);

    expect(mock.getStatus()).toBe(409);
    const body = mock.getBody();
    expect(body).toMatchObject({
      success: false,
      error: { code: 'DB-003' },
    });
    expect(JSON.stringify(body)).not.toContain('tenant_id');
  });

  it('maps ThrottlerException to API-002 (429) with Retry-After header', () => {
    const logger = createMockLogger();
    const filter = new GlobalExceptionFilter(logger);
    const mock = createMockHost();

    filter.catch(new ThrottlerException(), mock.host);

    expect(mock.getStatus()).toBe(429);
    expect(mock.getBody()).toMatchObject({
      success: false,
      error: { code: 'API-002' },
    });
    expect(mock.getHeaders()['retry-after']).toBeDefined();
  });
});

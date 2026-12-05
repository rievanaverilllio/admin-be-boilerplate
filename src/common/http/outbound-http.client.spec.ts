import { ConfigService } from '@nestjs/config';
import { describe, expect, it, vi } from 'vitest';
import type { AppConfig } from '../../config/configuration.js';
import { ErrorCode } from '../errors/error-codes.js';
import type { AppLoggerService } from '../logging/app-logger.service.js';
import { OutboundHttpClient } from './outbound-http.client.js';

describe('OutboundHttpClient (Section 19, B11, BE-L3)', () => {
  const publicDns = async () => [{ address: '93.184.216.34', family: 4 }];

  function createClient(allowlist: string[] = ['api.partner.test']) {
    const configService = {
      get: vi.fn((key: keyof AppConfig) => {
        if (key === 'network') {
          return {
            corsAllowedOrigins: [],
            trustProxy: false,
            outboundHostAllowlist: allowlist,
          };
        }
        return undefined;
      }),
    } as unknown as ConfigService<AppConfig, true>;

    const logger = {
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
    } as unknown as AppLoggerService;

    return {
      client: new OutboundHttpClient(configService, logger),
      logger,
    };
  }

  it('blocks non-allowlisted host and internal metadata IP (SSRF protection)', async () => {
    const { client } = createClient(['api.partner.test']);

    await expect(
      client.get('https://169.254.169.254/latest/meta-data/', { dnsLookup: publicDns }),
    ).rejects.toMatchObject({ code: ErrorCode.BIZ_RULE_VIOLATION });

    await expect(
      client.get('https://evil.example.com/data', { dnsLookup: publicDns }),
    ).rejects.toMatchObject({ code: ErrorCode.BIZ_RULE_VIOLATION });
  });

  it('strips internal headers (cookie, x-service-identity) and propagates X-Correlation-ID', async () => {
    const { client } = createClient(['api.partner.test']);
    const fetchMock = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const headers = init?.headers as Record<string, string>;
      expect(headers['cookie']).toBeUndefined();
      expect(headers['x-service-identity']).toBeUndefined();
      expect(headers['x-correlation-id']).toBe('req_01JTESTCORR');
      expect(headers['x-partner-key']).toBe('partner-public-key');

      return new Response(JSON.stringify({ status: 'ok' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    const res = await client.post<{ status: string }>(
      'https://api.partner.test/v1/webhooks',
      { event: 'invoice.paid' },
      {
        correlationId: 'req_01JTESTCORR',
        headers: {
          Cookie: '__Host-session=secret',
          'X-Service-Identity': 'internal-bff-secret',
          'X-Partner-Key': 'partner-public-key',
        },
        dnsLookup: publicDns,
        fetchImpl: fetchMock as typeof fetch,
      },
    );

    expect(res.ok).toBe(true);
    expect(res.data).toEqual({ status: 'ok' });
  });

  it('maps request timeout to API-003 (504)', async () => {
    const { client } = createClient(['api.partner.test']);
    const fetchMock = vi.fn(
      (_url: string | URL | Request, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const err = new Error('Aborted');
            err.name = 'AbortError';
            reject(err);
          });
        }),
    );

    await expect(
      client.get('https://api.partner.test/slow', {
        timeoutMs: 25,
        dnsLookup: publicDns,
        fetchImpl: fetchMock as typeof fetch,
      }),
    ).rejects.toMatchObject({
      code: ErrorCode.API_UPSTREAM_TIMEOUT,
    });
  });

  it('retries idempotent GET on 503 and succeeds, but never retries non-idempotent POST', async () => {
    const { client } = createClient(['api.partner.test']);

    let getAttempts = 0;
    const getFetch = vi.fn(async () => {
      getAttempts += 1;
      if (getAttempts === 1) {
        return new Response('temporary failure', { status: 503 });
      }
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    const okRes = await client.get<{ ok: boolean }>('https://api.partner.test/items', {
      retries: 2,
      retryDelayMs: 5,
      dnsLookup: publicDns,
      fetchImpl: getFetch as typeof fetch,
    });
    expect(okRes.data.ok).toBe(true);
    expect(getAttempts).toBe(2);

    let postAttempts = 0;
    const postFetch = vi.fn(async () => {
      postAttempts += 1;
      return new Response('server error', { status: 503 });
    });

    await expect(
      client.post(
        'https://api.partner.test/charges',
        { amount: 100 },
        {
          retries: 3,
          retryDelayMs: 5,
          dnsLookup: publicDns,
          fetchImpl: postFetch as typeof fetch,
        },
      ),
    ).rejects.toMatchObject({ code: ErrorCode.API_UPSTREAM_UNAVAILABLE });
    expect(postAttempts).toBe(1);
  });

  it('supports createScopedClient for clean external provider adapters', async () => {
    const { client } = createClient([]);
    const scoped = client.createScopedClient({
      baseUrl: 'https://api.stripe.com/v1',
      allowedHosts: ['api.stripe.com'],
      defaultHeaders: { authorization: 'Bearer rk_test_example' },
      module: 'integrations.stripe',
    });

    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      expect(String(url)).toBe('https://api.stripe.com/v1/customers?limit=5');
      return new Response(JSON.stringify({ data: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    const res = await scoped.get<{ data: unknown[] }>('/customers', {
      query: { limit: 5 },
      dnsLookup: publicDns,
      fetchImpl: fetchMock as typeof fetch,
    });

    expect(res.status).toBe(200);
    expect(res.data).toEqual({ data: [] });
  });
});

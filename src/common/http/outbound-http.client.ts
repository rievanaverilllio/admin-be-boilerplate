import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AppConfig } from '../../config/configuration.js';
import { HEADERS } from '../constants/headers.constants.js';
import { AppException } from '../errors/app-exception.js';
import { ErrorCode } from '../errors/error-codes.js';
import { AppLoggerService } from '../logging/app-logger.service.js';
import { assertSafeOutboundUrl } from '../security/ssrf-guard.js';

export type OutboundHttpMethod = 'GET' | 'HEAD' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

const IDEMPOTENT_METHODS = new Set<OutboundHttpMethod>(['GET', 'HEAD', 'PUT', 'DELETE']);

/**
 * Headers that MUST NEVER be forwarded to external third-party hosts (Specification Part 2 B11).
 */
const FORBIDDEN_OUTBOUND_HEADERS = new Set(['cookie', 'set-cookie', 'x-service-identity', 'host']);

export interface OutboundRequestOptions {
  /** Override host allowlist for this call (defaults to OUTBOUND_HOST_ALLOWLIST from env). */
  allowedHosts?: string[];
  /** Allow plain HTTP (default false — HTTPS only). Use only for controlled local mock tests. */
  allowHttp?: boolean;
  /** Request headers (sensitive internal headers are automatically stripped). */
  headers?: Record<string, string>;
  /** Query parameters safely appended via URLSearchParams. */
  query?: Record<string, string | number | boolean | undefined>;
  /** Timeout per attempt in milliseconds (default 5000ms). */
  timeoutMs?: number;
  /** Number of retries on network error / timeout / 5xx (default 0). */
  retries?: number;
  /** Base backoff delay in ms for retries (default 200ms, exponential). */
  retryDelayMs?: number;
  /** Mark a POST/PATCH call explicitly idempotent (e.g. with Idempotency-Key) to permit retry. */
  idempotent?: boolean;
  /** Propagate cross-service X-Correlation-ID header (BE-L4). */
  correlationId?: string;
  /** Maximum response size in bytes (default 2 MiB) to mitigate memory DoS (B11). */
  maxResponseBytes?: number;
  /** Whether non-2xx responses should throw AppException (default true). */
  throwOnHttpError?: boolean;
  /** Module name recorded in structured error logs. */
  module?: string;
  /** Optional custom DNS resolver (useful for unit tests). */
  dnsLookup?: (hostname: string) => Promise<Array<{ address: string; family: number }>>;
  /** Optional custom fetch implementation (useful for unit tests). */
  fetchImpl?: typeof fetch;
}

export interface OutboundResponse<T = unknown> {
  status: number;
  ok: boolean;
  headers: Record<string, string>;
  data: T;
  durationMs: number;
}

export interface ScopedOutboundClientOptions {
  baseUrl: string;
  allowedHosts?: string[];
  defaultHeaders?: Record<string, string>;
  timeoutMs?: number;
  retries?: number;
  maxResponseBytes?: number;
  module?: string;
  allowHttp?: boolean;
}

export interface ScopedOutboundHttpClient {
  get<T = unknown>(path: string, options?: OutboundRequestOptions): Promise<OutboundResponse<T>>;
  post<T = unknown>(
    path: string,
    body?: unknown,
    options?: OutboundRequestOptions,
  ): Promise<OutboundResponse<T>>;
  put<T = unknown>(
    path: string,
    body?: unknown,
    options?: OutboundRequestOptions,
  ): Promise<OutboundResponse<T>>;
  patch<T = unknown>(
    path: string,
    body?: unknown,
    options?: OutboundRequestOptions,
  ): Promise<OutboundResponse<T>>;
  delete<T = unknown>(path: string, options?: OutboundRequestOptions): Promise<OutboundResponse<T>>;
}

/**
 * Safe, reusable Outbound HTTP Client (Specification Section 19, Part 2 B11 & Part 6 BE-L3).
 *
 * Built-in protections:
 * - SSRF validation via assertSafeOutboundUrl (host allowlist + private/metadata IP block + DNS check)
 * - Per-request AbortController timeout -> maps to API-003 (504)
 * - Network / upstream 5xx failure -> maps to API-004 (503) without leaking upstream internals
 * - Safe exponential retry ONLY for idempotent operations
 * - Strips internal headers (Cookie, X-Service-Identity) to prevent credential leakage
 * - Enforces response size limit to prevent memory DoS
 * - Propagates X-Correlation-ID cleanly across external integrations
 */
@Injectable()
export class OutboundHttpClient {
  private static readonly DEFAULT_TIMEOUT_MS = 5000;
  private static readonly DEFAULT_MAX_BYTES = 2 * 1024 * 1024; // 2 MiB

  constructor(
    private readonly configService: ConfigService<AppConfig, true>,
    private readonly logger: AppLoggerService,
  ) {}

  /**
   * Creates a pre-configured client scoped to a single external provider adapter
   * (e.g. Stripe, Midtrans, Slack, Mail provider).
   */
  createScopedClient(scope: ScopedOutboundClientOptions): ScopedOutboundHttpClient {
    const normalizedBase = scope.baseUrl.replace(/\/+$/, '');
    const merge = (options?: OutboundRequestOptions): OutboundRequestOptions => ({
      allowedHosts: options?.allowedHosts ?? scope.allowedHosts,
      allowHttp: options?.allowHttp ?? scope.allowHttp,
      timeoutMs: options?.timeoutMs ?? scope.timeoutMs,
      retries: options?.retries ?? scope.retries,
      maxResponseBytes: options?.maxResponseBytes ?? scope.maxResponseBytes,
      module: options?.module ?? scope.module,
      ...options,
      headers: {
        ...scope.defaultHeaders,
        ...options?.headers,
      },
    });

    const joinUrl = (path: string) =>
      path.startsWith('http://') || path.startsWith('https://')
        ? path
        : `${normalizedBase}/${path.replace(/^\/+/, '')}`;

    return {
      get: <T = unknown>(path: string, options?: OutboundRequestOptions) =>
        this.get<T>(joinUrl(path), merge(options)),
      post: <T = unknown>(path: string, body?: unknown, options?: OutboundRequestOptions) =>
        this.post<T>(joinUrl(path), body, merge(options)),
      put: <T = unknown>(path: string, body?: unknown, options?: OutboundRequestOptions) =>
        this.put<T>(joinUrl(path), body, merge(options)),
      patch: <T = unknown>(path: string, body?: unknown, options?: OutboundRequestOptions) =>
        this.patch<T>(joinUrl(path), body, merge(options)),
      delete: <T = unknown>(path: string, options?: OutboundRequestOptions) =>
        this.delete<T>(joinUrl(path), merge(options)),
    };
  }

  get<T = unknown>(url: string, options?: OutboundRequestOptions): Promise<OutboundResponse<T>> {
    return this.request<T>('GET', url, undefined, options);
  }

  post<T = unknown>(
    url: string,
    body?: unknown,
    options?: OutboundRequestOptions,
  ): Promise<OutboundResponse<T>> {
    return this.request<T>('POST', url, body, options);
  }

  put<T = unknown>(
    url: string,
    body?: unknown,
    options?: OutboundRequestOptions,
  ): Promise<OutboundResponse<T>> {
    return this.request<T>('PUT', url, body, options);
  }

  patch<T = unknown>(
    url: string,
    body?: unknown,
    options?: OutboundRequestOptions,
  ): Promise<OutboundResponse<T>> {
    return this.request<T>('PATCH', url, body, options);
  }

  delete<T = unknown>(url: string, options?: OutboundRequestOptions): Promise<OutboundResponse<T>> {
    return this.request<T>('DELETE', url, undefined, options);
  }

  async request<T = unknown>(
    method: OutboundHttpMethod,
    rawUrl: string,
    body?: unknown,
    options: OutboundRequestOptions = {},
  ): Promise<OutboundResponse<T>> {
    const allowedHosts =
      options.allowedHosts ??
      this.configService.get('network', { infer: true }).outboundHostAllowlist;

    const safeUrl = await assertSafeOutboundUrl(rawUrl, {
      allowedHosts,
      allowHttp: options.allowHttp,
      dnsLookup: options.dnsLookup,
    });

    if (options.query) {
      for (const [key, value] of Object.entries(options.query)) {
        if (value !== undefined) {
          safeUrl.searchParams.set(key, String(value));
        }
      }
    }

    const canRetry = IDEMPOTENT_METHODS.has(method) || options.idempotent === true;
    const maxRetries = canRetry ? Math.max(0, options.retries ?? 0) : 0;
    const retryDelayMs = options.retryDelayMs ?? 200;
    const timeoutMs = options.timeoutMs ?? OutboundHttpClient.DEFAULT_TIMEOUT_MS;
    const maxResponseBytes = options.maxResponseBytes ?? OutboundHttpClient.DEFAULT_MAX_BYTES;
    const throwOnHttpError = options.throwOnHttpError ?? true;
    const moduleName = options.module ?? 'integrations.outbound_http';
    const fetchFn = options.fetchImpl ?? fetch;

    const sanitizedHeaders = this.sanitizeHeaders(options.headers, options.correlationId, body);
    const serializedBody =
      body === undefined || body === null
        ? undefined
        : typeof body === 'string'
          ? body
          : JSON.stringify(body);

    let lastError: unknown;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      const startedAt = Date.now();
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      timer.unref();

      try {
        const res = await fetchFn(safeUrl.toString(), {
          method,
          headers: sanitizedHeaders,
          body: serializedBody,
          redirect: 'error', // Prevent redirect bypass around SSRF allowlist (B11)
          signal: controller.signal,
        });

        const rawText = await this.readBoundedBody(res, maxResponseBytes, moduleName);
        const durationMs = Date.now() - startedAt;
        const parsedData = this.parseBody<T>(rawText, res.headers.get('content-type'));

        const responseHeaders: Record<string, string> = {};
        res.headers.forEach((value, key) => {
          responseHeaders[key.toLowerCase()] = value;
        });

        if (!res.ok) {
          // Retry transient 5xx / 429 on idempotent requests
          if ((res.status >= 500 || res.status === 429) && attempt < maxRetries) {
            await this.delay(retryDelayMs * 2 ** attempt);
            continue;
          }

          if (throwOnHttpError) {
            throw new AppException({
              code:
                res.status >= 500 || res.status === 429
                  ? ErrorCode.API_UPSTREAM_UNAVAILABLE
                  : ErrorCode.BIZ_RULE_VIOLATION,
              httpStatus:
                res.status >= 500 || res.status === 429
                  ? HttpStatus.SERVICE_UNAVAILABLE
                  : HttpStatus.BAD_GATEWAY,
              message:
                res.status >= 500
                  ? 'Layanan eksternal sedang tidak tersedia.'
                  : 'Layanan eksternal menolak permintaan.',
              module: moduleName,
              internalDetails: {
                upstreamHost: safeUrl.hostname,
                upstreamMethod: method,
                upstreamStatus: res.status,
                durationMs,
              },
            });
          }
        }

        this.logger.info('Outbound HTTP request completed', {
          module: moduleName,
          correlation_id: options.correlationId,
          http_method: method,
          upstream_host: safeUrl.hostname,
          status_code: res.status,
          duration_ms: durationMs,
        });

        return {
          status: res.status,
          ok: res.ok,
          headers: responseHeaders,
          data: parsedData,
          durationMs,
        };
      } catch (error) {
        if (error instanceof AppException) {
          throw error;
        }

        lastError = error;
        const isTimeout =
          error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError');

        if (attempt < maxRetries) {
          await this.delay(retryDelayMs * 2 ** attempt);
          continue;
        }

        if (isTimeout) {
          throw new AppException({
            code: ErrorCode.API_UPSTREAM_TIMEOUT,
            httpStatus: HttpStatus.GATEWAY_TIMEOUT,
            module: moduleName,
            internalDetails: {
              upstreamHost: safeUrl.hostname,
              upstreamMethod: method,
              timeoutMs,
            },
            cause: error,
          });
        }

        throw new AppException({
          code: ErrorCode.API_UPSTREAM_UNAVAILABLE,
          httpStatus: HttpStatus.SERVICE_UNAVAILABLE,
          module: moduleName,
          internalDetails: {
            upstreamHost: safeUrl.hostname,
            upstreamMethod: method,
          },
          cause: error,
        });
      } finally {
        clearTimeout(timer);
      }
    }

    throw new AppException({
      code: ErrorCode.API_UPSTREAM_UNAVAILABLE,
      httpStatus: HttpStatus.SERVICE_UNAVAILABLE,
      module: moduleName,
      cause: lastError,
    });
  }

  private sanitizeHeaders(
    inputHeaders: Record<string, string> | undefined,
    correlationId: string | undefined,
    body: unknown,
  ): Record<string, string> {
    const headers: Record<string, string> = {
      accept: 'application/json',
    };

    if (body !== undefined && body !== null && typeof body !== 'string') {
      headers['content-type'] = 'application/json';
    }

    if (inputHeaders) {
      for (const [key, value] of Object.entries(inputHeaders)) {
        const lower = key.toLowerCase();
        if (!FORBIDDEN_OUTBOUND_HEADERS.has(lower)) {
          headers[lower] = value;
        }
      }
    }

    if (correlationId) {
      headers[HEADERS.CORRELATION_ID] = correlationId;
    }

    return headers;
  }

  private async readBoundedBody(
    res: Response,
    maxBytes: number,
    moduleName: string,
  ): Promise<string> {
    const contentLength = res.headers.get('content-length');
    if (contentLength && Number.parseInt(contentLength, 10) > maxBytes) {
      throw new AppException({
        code: ErrorCode.API_UPSTREAM_UNAVAILABLE,
        httpStatus: HttpStatus.BAD_GATEWAY,
        message: 'Ukuran respons dari layanan eksternal melebihi batas yang diizinkan.',
        module: moduleName,
      });
    }

    const buffer = await res.arrayBuffer();
    if (buffer.byteLength > maxBytes) {
      throw new AppException({
        code: ErrorCode.API_UPSTREAM_UNAVAILABLE,
        httpStatus: HttpStatus.BAD_GATEWAY,
        message: 'Ukuran respons dari layanan eksternal melebihi batas yang diizinkan.',
        module: moduleName,
      });
    }

    return new TextDecoder().decode(buffer);
  }

  private parseBody<T>(rawText: string, contentType: string | null): T {
    if (!rawText) {
      return undefined as T;
    }
    if (contentType?.toLowerCase().includes('application/json')) {
      try {
        return JSON.parse(rawText) as T;
      } catch {
        return rawText as T;
      }
    }
    return rawText as T;
  }

  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const timer = setTimeout(resolve, ms);
      timer.unref();
    });
  }
}

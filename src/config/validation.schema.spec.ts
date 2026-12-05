import { afterEach, describe, expect, it, vi } from 'vitest';
import { validateEnv } from './validation.schema.js';

const VALID_BASE_ENV: Record<string, unknown> = {
  NODE_ENV: 'development',
  PORT: '3001',
  DATABASE_URL: 'postgresql://app_runtime:secret@localhost:5432/app_business',
  JWT_ALGORITHM: 'HS256',
  JWT_ACCESS_SECRET: 'a-very-strong-local-secret-at-least-32-chars',
  JWT_ISSUER: 'admin-be-boilerplate',
  JWT_AUDIENCE: 'admin-bff',
};

describe('Environment validation schema (Section 22 / SYS-002)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('accepts a valid configuration and defaults PORT to 3001', () => {
    const parsed = validateEnv(VALID_BASE_ENV);
    expect(parsed.PORT).toBe(3001);
    expect(parsed.JWT_ALGORITHM).toBe('HS256');
  });

  it('fails fast with SYS-002 when DATABASE_URL is missing', () => {
    const stderrSpy = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);

    expect(() =>
      validateEnv({
        ...VALID_BASE_ENV,
        DATABASE_URL: '',
      }),
    ).toThrow(/\[SYS-002\]/);

    expect(stderrSpy).toHaveBeenCalledWith(expect.stringContaining('"error_code":"SYS-002"'));
  });

  it('rejects wildcard CORS origin (*)', () => {
    vi.spyOn(process.stderr, 'write').mockImplementation(() => true);

    expect(() =>
      validateEnv({
        ...VALID_BASE_ENV,
        CORS_ALLOWED_ORIGINS: 'https://app.example.com, *',
      }),
    ).toThrow(/\[SYS-002\]/);
  });

  it('forbids LOG_LEVEL=debug and enforces BFF service identity secret in production', () => {
    vi.spyOn(process.stderr, 'write').mockImplementation(() => true);

    expect(() =>
      validateEnv({
        ...VALID_BASE_ENV,
        NODE_ENV: 'production',
        LOG_LEVEL: 'debug',
        BFF_SERVICE_IDENTITY_SECRET: 'short',
      }),
    ).toThrow(/\[SYS-002\]/);
  });

  it('rejects default dev LOG_PSEUDONYM_SECRET and CHANGE_ME placeholders in production', () => {
    vi.spyOn(process.stderr, 'write').mockImplementation(() => true);

    expect(() =>
      validateEnv({
        ...VALID_BASE_ENV,
        NODE_ENV: 'production',
        LOG_LEVEL: 'info',
        BFF_SERVICE_IDENTITY_SECRET: 'strong-production-bff-service-identity-secret-value',
      }),
    ).toThrow(/LOG_PSEUDONYM_SECRET/);

    expect(() =>
      validateEnv({
        ...VALID_BASE_ENV,
        NODE_ENV: 'production',
        LOG_LEVEL: 'info',
        JWT_ACCESS_SECRET: 'CHANGE_ME_AT_LEAST_32_CHARS_RANDOM_SECRET_VALUE',
        BFF_SERVICE_IDENTITY_SECRET: 'strong-production-bff-service-identity-secret-value',
        LOG_PSEUDONYM_SECRET: 'unique-production-pseudonym-hmac-key',
      }),
    ).toThrow(/JWT_ACCESS_SECRET/);
  });
});

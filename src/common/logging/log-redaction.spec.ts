import { describe, expect, it } from 'vitest';
import {
  REDACTED_VALUE,
  pseudonymizeRef,
  redactLogData,
  scrubSensitiveString,
} from './log-redaction.js';

describe('log-redaction (BE-L7 & BE-L11)', () => {
  it('redacts sensitive keys including passwords, tokens, cookies, OTP, and DB URLs recursively', () => {
    const raw = {
      email: 'safe@example.com',
      password: 'SuperSecretPassword123!',
      headers: {
        authorization: 'Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3OCJ9.signature1234',
        cookie: '__Host-session=opaque-secret-value',
        'x-service-identity': 'bff-shared-secret-value',
        'x-correlation-id': 'req_01JEXAMPLE',
      },
      nested: {
        refreshToken: 'rt_secret_token',
        otp: '123456',
        databaseUrl: 'postgresql://user:pass@db.internal:5432/app_business',
        safeField: 'visible',
      },
    };

    const redacted = redactLogData(raw);

    expect(redacted.password).toBe(REDACTED_VALUE);
    expect(redacted.headers.authorization).toBe(REDACTED_VALUE);
    expect(redacted.headers.cookie).toBe(REDACTED_VALUE);
    expect(redacted.headers['x-service-identity']).toBe(REDACTED_VALUE);
    expect(redacted.headers['x-correlation-id']).toBe('req_01JEXAMPLE');
    expect(redacted.nested.refreshToken).toBe(REDACTED_VALUE);
    expect(redacted.nested.otp).toBe(REDACTED_VALUE);
    expect(redacted.nested.databaseUrl).toBe(REDACTED_VALUE);
    expect(redacted.nested.safeField).toBe('visible');
  });

  it('scrubs Bearer tokens, JWTs, and PostgreSQL connection strings embedded inside freeform strings', () => {
    const message =
      'Failed connecting postgresql://app_runtime:s3cr3t@10.0.0.5:5432/app_business with Bearer abc.def.ghi and eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyMTIzIn0.abcdefghijk';
    const scrubbed = scrubSensitiveString(message);

    expect(scrubbed).not.toContain('s3cr3t');
    expect(scrubbed).not.toContain('10.0.0.5');
    expect(scrubbed).not.toContain('eyJhbGciOiJIUzI1NiJ9');
    expect(scrubbed).toContain(REDACTED_VALUE);
  });

  it('produces deterministic pseudonymous refs without exposing raw IDs', () => {
    const secret = 'test-pseudonym-secret-key';
    const rawTenantId = '11111111-1111-4111-8111-111111111111';

    const ref1 = pseudonymizeRef('tnt', rawTenantId, secret);
    const ref2 = pseudonymizeRef('tnt', rawTenantId, secret);
    const otherRef = pseudonymizeRef('tnt', '22222222-2222-4222-8222-222222222222', secret);

    expect(ref1).toMatch(/^tnt_[a-f0-9]{12}$/);
    expect(ref1).toBe(ref2);
    expect(ref1).not.toBe(otherRef);
    expect(ref1).not.toContain(rawTenantId);
    expect(pseudonymizeRef('usr', null, secret)).toBeUndefined();
  });
});

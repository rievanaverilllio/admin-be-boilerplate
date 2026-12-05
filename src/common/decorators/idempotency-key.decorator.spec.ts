import { describe, expect, it } from 'vitest';
import { ErrorCode } from '../errors/error-codes.js';
import { extractValidatedIdempotencyKey } from './idempotency-key.decorator.js';

describe('Idempotency-Key validation (Section 10 & 13)', () => {
  it('returns undefined when optional and header is missing', () => {
    expect(extractValidatedIdempotencyKey(undefined)).toBeUndefined();
  });

  it('throws API-001 (400) when required and header is missing', () => {
    expect(() => extractValidatedIdempotencyKey(undefined, { required: true })).toThrow(
      expect.objectContaining({ code: ErrorCode.API_VALIDATION_FAILED }),
    );
  });

  it('rejects malformed or overly short keys with API-001', () => {
    expect(() => extractValidatedIdempotencyKey('short')).toThrow(
      expect.objectContaining({ code: ErrorCode.API_VALIDATION_FAILED }),
    );
    expect(() => extractValidatedIdempotencyKey('invalid key with spaces!')).toThrow(
      expect.objectContaining({ code: ErrorCode.API_VALIDATION_FAILED }),
    );
  });

  it('accepts valid UUID / ULID / prefixed idempotency keys', () => {
    expect(extractValidatedIdempotencyKey('idem_01JEXAMPLE000000000001')).toBe(
      'idem_01JEXAMPLE000000000001',
    );
  });
});

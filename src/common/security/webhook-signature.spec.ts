import { describe, expect, it } from 'vitest';
import { ErrorCode } from '../errors/error-codes.js';
import { signWebhookPayload, verifyWebhookHmacSignature } from './webhook-signature.js';

describe('verifyWebhookHmacSignature (Section 19 & BE-SEC-11)', () => {
  const secret = 'whsec_test_signing_secret_32_characters_min';
  const rawBody = JSON.stringify({ id: 'evt_123', type: 'payment.succeeded' });
  const nowMs = 1_700_000_000_000;
  const nowSeconds = Math.floor(nowMs / 1000);

  it('accepts a valid HMAC-SHA256 signature within replay window (raw hex or sha256= prefix)', () => {
    const signature = signWebhookPayload(rawBody, nowSeconds, secret);

    expect(() =>
      verifyWebhookHmacSignature({
        rawBody,
        secret,
        signatureHeader: signature,
        timestampHeader: String(nowSeconds),
        nowMs,
      }),
    ).not.toThrow();

    expect(() =>
      verifyWebhookHmacSignature({
        rawBody,
        secret,
        signatureHeader: `sha256=${signature}`,
        timestampHeader: String(nowSeconds),
        nowMs,
      }),
    ).not.toThrow();
  });

  it('BE-SEC-11: rejects tampered payload or wrong signature', () => {
    const signature = signWebhookPayload(rawBody, nowSeconds, secret);

    expect(() =>
      verifyWebhookHmacSignature({
        rawBody: JSON.stringify({ id: 'evt_123', type: 'payment.tampered' }),
        secret,
        signatureHeader: signature,
        timestampHeader: String(nowSeconds),
        nowMs,
      }),
    ).toThrow(expect.objectContaining({ code: ErrorCode.AUTH_SESSION_INVALID }));
  });

  it('BE-SEC-11: rejects replayed webhook outside timestamp tolerance window', () => {
    const staleTimestamp = nowSeconds - 600; // 10 minutes old (> 5 min default tolerance)
    const signature = signWebhookPayload(rawBody, staleTimestamp, secret);

    expect(() =>
      verifyWebhookHmacSignature({
        rawBody,
        secret,
        signatureHeader: signature,
        timestampHeader: String(staleTimestamp),
        nowMs,
      }),
    ).toThrow(expect.objectContaining({ code: ErrorCode.AUTH_SESSION_INVALID }));
  });

  it('rejects missing signature or timestamp header', () => {
    expect(() =>
      verifyWebhookHmacSignature({
        rawBody,
        secret,
        signatureHeader: undefined,
        timestampHeader: String(nowSeconds),
        nowMs,
      }),
    ).toThrow(expect.objectContaining({ code: ErrorCode.AUTH_SESSION_INVALID }));
  });
});

import { createHmac, timingSafeEqual } from 'node:crypto';
import { HttpStatus } from '@nestjs/common';
import { AppException } from '../errors/app-exception.js';
import { ErrorCode } from '../errors/error-codes.js';

export interface VerifyWebhookOptions {
  /** Raw request body string or Buffer (compute HMAC on raw bytes, never re-serialized JSON). */
  rawBody: string | Buffer;
  /** Shared webhook signing secret stored securely in secret manager / env. */
  secret: string;
  /** Signature value sent by the provider (hex, optionally prefixed with `sha256=` or `v1=`). */
  signatureHeader: string | undefined;
  /** Unix timestamp in seconds sent by the provider for replay protection. */
  timestampHeader: string | undefined;
  /** Allowed clock skew / replay window in seconds (default 300s = 5 minutes). */
  toleranceSeconds?: number;
  /** Optional clock override in milliseconds (useful for deterministic tests). */
  nowMs?: number;
}

/**
 * Generates an HMAC-SHA256 webhook signature over `${timestamp}.${rawBody}`
 * (useful for outbound webhooks and test fixtures).
 */
export function signWebhookPayload(
  rawBody: string | Buffer,
  timestampSeconds: number | string,
  secret: string,
): string {
  const payload = `${timestampSeconds}.${Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : rawBody}`;
  return createHmac('sha256', secret).update(payload).digest('hex');
}

/**
 * Verifies inbound webhook HMAC-SHA256 signature and timestamp replay window
 * (Specification Section 15, 19 & BE-SEC-11).
 *
 * - Rejects missing/malformed timestamp or signature.
 * - Rejects replayed/expired timestamps outside tolerance window (default ±5 minutes).
 * - Uses constant-time comparison (`timingSafeEqual`) to prevent timing side-channels.
 */
export function verifyWebhookHmacSignature(options: VerifyWebhookOptions): void {
  const toleranceSeconds = options.toleranceSeconds ?? 300;
  const nowSeconds = Math.floor((options.nowMs ?? Date.now()) / 1000);

  if (!options.secret || !options.signatureHeader || !options.timestampHeader) {
    throw new AppException({
      code: ErrorCode.AUTH_SESSION_INVALID,
      httpStatus: HttpStatus.UNAUTHORIZED,
      message: 'Signature webhook tidak valid.',
      module: 'security.webhook',
    });
  }

  const parsedTimestamp = Number.parseInt(options.timestampHeader.trim(), 10);
  if (!Number.isFinite(parsedTimestamp) || parsedTimestamp <= 0) {
    throw new AppException({
      code: ErrorCode.AUTH_SESSION_INVALID,
      httpStatus: HttpStatus.UNAUTHORIZED,
      message: 'Timestamp webhook tidak valid.',
      module: 'security.webhook',
    });
  }

  if (Math.abs(nowSeconds - parsedTimestamp) > toleranceSeconds) {
    throw new AppException({
      code: ErrorCode.AUTH_SESSION_INVALID,
      httpStatus: HttpStatus.UNAUTHORIZED,
      message: 'Permintaan webhook telah kedaluwarsa.',
      module: 'security.webhook',
    });
  }

  const normalizedSig = options.signatureHeader
    .trim()
    .replace(/^(sha256=|v1=)/i, '')
    .toLowerCase();

  if (!/^[a-f0-9]{64}$/.test(normalizedSig)) {
    throw new AppException({
      code: ErrorCode.AUTH_SESSION_INVALID,
      httpStatus: HttpStatus.UNAUTHORIZED,
      message: 'Signature webhook tidak valid.',
      module: 'security.webhook',
    });
  }

  const expectedHex = signWebhookPayload(options.rawBody, parsedTimestamp, options.secret);
  const providedBuf = Buffer.from(normalizedSig, 'hex');
  const expectedBuf = Buffer.from(expectedHex, 'hex');

  if (providedBuf.length !== expectedBuf.length || !timingSafeEqual(providedBuf, expectedBuf)) {
    throw new AppException({
      code: ErrorCode.AUTH_SESSION_INVALID,
      httpStatus: HttpStatus.UNAUTHORIZED,
      message: 'Signature webhook tidak valid.',
      module: 'security.webhook',
    });
  }
}

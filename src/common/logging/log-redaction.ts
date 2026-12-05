import { createHmac } from 'node:crypto';

export const REDACTED_VALUE = '[REDACTED]';

/**
 * Pino redaction paths (Specification B13 & BE-L7).
 */
export const PINO_REDACT_PATHS: string[] = [
  'password',
  'passwordHash',
  'password_hash',
  'newPassword',
  'currentPassword',
  'token',
  'accessToken',
  'access_token',
  'refreshToken',
  'refresh_token',
  'authorization',
  'Authorization',
  'cookie',
  'Cookie',
  'set-cookie',
  'otp',
  'mfaCode',
  'secret',
  'apiKey',
  'api_key',
  'privateKey',
  'private_key',
  'databaseUrl',
  'database_url',
  'DATABASE_URL',
  'x-service-identity',
  '*.password',
  '*.passwordHash',
  '*.password_hash',
  '*.token',
  '*.accessToken',
  '*.access_token',
  '*.refreshToken',
  '*.refresh_token',
  '*.authorization',
  '*.cookie',
  '*.otp',
  '*.secret',
  '*.apiKey',
  '*.api_key',
  '*.privateKey',
  '*.databaseUrl',
  'headers.authorization',
  'headers.cookie',
  'headers["set-cookie"]',
  'headers["x-service-identity"]',
  'req.headers.authorization',
  'req.headers.cookie',
];

const SENSITIVE_KEY_REGEX =
  /pass(?:word|wd|phrase)?|token|secret|authorization|cookie|api[-_]?key|private[-_]?key|database[-_]?url|connection[-_]?string|^otp$|mfa[-_]?code|session[-_]?id|credit[-_]?card|cvv|ssn|x-service-identity/i;

const SENSITIVE_VALUE_REGEX =
  /\b(?:Bearer|Basic)\s+[A-Za-z0-9\-._~+/]+=*|\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b|\b(?:postgres(?:ql)?|rediss?):\/\/[^\s'"]+/gi;

export function isSensitiveKey(key: string): boolean {
  return SENSITIVE_KEY_REGEX.test(key);
}

export function scrubSensitiveString(value: string): string {
  if (value.length < 8) {
    return value;
  }
  return value.replace(SENSITIVE_VALUE_REGEX, REDACTED_VALUE);
}

/**
 * Deeply clones and redacts any sensitive keys or credential-like string patterns
 * before writing to logs or audit metadata (BE-L7).
 */
export function redactLogData<T>(input: T, maxDepth = 6, seen = new WeakSet<object>()): T {
  if (input === null || input === undefined) {
    return input;
  }

  if (typeof input === 'string') {
    return scrubSensitiveString(input) as T;
  }

  if (typeof input !== 'object') {
    return input;
  }

  if (input instanceof Date) {
    return input;
  }

  if (maxDepth <= 0) {
    return '[TRUNCATED]' as T;
  }

  if (seen.has(input as object)) {
    return '[CIRCULAR]' as T;
  }
  seen.add(input as object);

  if (Array.isArray(input)) {
    return input.map((item) => redactLogData(item, maxDepth - 1, seen)) as T;
  }

  const output: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(input as Record<string, unknown>)) {
    if (isSensitiveKey(key)) {
      output[key] = REDACTED_VALUE;
    } else {
      output[key] = redactLogData(val, maxDepth - 1, seen);
    }
  }
  return output as T;
}

/**
 * Generates deterministic pseudonymous references (e.g. tnt_a1b2c3d4e5f6, usr_9f8e7d6c5b4a)
 * so operators can correlate incidents without logging raw PII or raw IDs (BE-L4 & BE-L7).
 */
export function pseudonymizeRef(
  prefix: 'tnt' | 'usr' | 'ses' | 'fil' | 'tgt',
  rawValue: string | null | undefined,
  secret: string,
): string | undefined {
  if (!rawValue) return undefined;
  const digest = createHmac('sha256', secret).update(rawValue).digest('hex').slice(0, 12);
  return `${prefix}_${digest}`;
}

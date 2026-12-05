import { z } from 'zod';

const ALLOWED_JWT_ALGORITHMS = ['HS256', 'RS256', 'ES256', 'EdDSA'] as const;
const ALLOWED_LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug'] as const;
const ALLOWED_NODE_ENVS = ['development', 'test', 'staging', 'production'] as const;

const booleanFromEnv = z
  .union([z.boolean(), z.string()])
  .transform((val) => {
    if (typeof val === 'boolean') return val;
    const normalized = val.trim().toLowerCase();
    if (['true', '1', 'yes'].includes(normalized)) return true;
    if (['false', '0', 'no', ''].includes(normalized)) return false;
    return val;
  })
  .pipe(z.boolean());

export const envValidationSchema = z
  .object({
    NODE_ENV: z.enum(ALLOWED_NODE_ENVS).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3001),
    SERVICE_NAME: z.string().trim().min(1).max(64).default('admin-api'),
    RELEASE_VERSION: z.string().trim().min(1).max(64).default('0.0.1'),
    LOG_LEVEL: z.enum(ALLOWED_LOG_LEVELS).default('info'),

    DATABASE_URL: z
      .string()
      .trim()
      .min(1, 'DATABASE_URL is required')
      .refine(
        (val) => val.startsWith('postgresql://') || val.startsWith('postgres://'),
        'DATABASE_URL must use postgresql:// or postgres:// scheme',
      ),

    JWT_ALGORITHM: z.enum(ALLOWED_JWT_ALGORITHMS).default('HS256'),
    JWT_ACCESS_SECRET: z.string().optional().default(''),
    JWT_ACCESS_PRIVATE_KEY: z.string().optional().default(''),
    JWT_ACCESS_PUBLIC_KEY: z.string().optional().default(''),
    JWT_ISSUER: z.string().trim().min(1).default('admin-be-boilerplate'),
    JWT_AUDIENCE: z.string().trim().min(1).default('admin-bff'),
    JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),
    JWT_REFRESH_TTL_SECONDS: z.coerce.number().int().min(300).max(2592000).default(604800),

    REQUIRE_BFF_SERVICE_IDENTITY: booleanFromEnv.optional(),
    BFF_SERVICE_IDENTITY_HEADER: z
      .string()
      .trim()
      .toLowerCase()
      .min(1)
      .default('x-service-identity'),
    BFF_SERVICE_IDENTITY_SECRET: z.string().optional().default(''),

    CORS_ALLOWED_ORIGINS: z
      .string()
      .optional()
      .default('')
      .refine(
        (val) => !val.split(',').some((origin) => origin.trim() === '*'),
        'CORS_ALLOWED_ORIGINS must not contain wildcard (*)',
      ),
    TRUST_PROXY: booleanFromEnv.optional().default(false),

    RATE_LIMIT_TTL_MS: z.coerce.number().int().min(1000).max(3600000).default(60000),
    RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(10000).default(100),
    AUTH_RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(1000).default(10),

    LOG_PSEUDONYM_SECRET: z.string().min(16).default('dev-only-log-pseudonym-key'),
    OUTBOUND_HOST_ALLOWLIST: z.string().optional().default(''),
  })
  .superRefine((env, ctx) => {
    // Enforce signing key presence according to selected algorithm
    if (env.JWT_ALGORITHM === 'HS256') {
      if (env.JWT_ACCESS_SECRET.length < 32) {
        ctx.addIssue({
          code: 'custom',
          path: ['JWT_ACCESS_SECRET'],
          message: 'JWT_ACCESS_SECRET must be at least 32 characters when JWT_ALGORITHM=HS256',
        });
      }
    } else {
      if (!env.JWT_ACCESS_PRIVATE_KEY.trim() || !env.JWT_ACCESS_PUBLIC_KEY.trim()) {
        ctx.addIssue({
          code: 'custom',
          path: ['JWT_ACCESS_PRIVATE_KEY'],
          message:
            'JWT_ACCESS_PRIVATE_KEY and JWT_ACCESS_PUBLIC_KEY are required for asymmetric JWT algorithms',
        });
      }
    }

    // Require BFF service identity secret whenever enforcement is enabled (or in production)
    const requireBff = env.REQUIRE_BFF_SERVICE_IDENTITY ?? env.NODE_ENV === 'production';
    if (requireBff && env.BFF_SERVICE_IDENTITY_SECRET.length < 32) {
      ctx.addIssue({
        code: 'custom',
        path: ['BFF_SERVICE_IDENTITY_SECRET'],
        message:
          'BFF_SERVICE_IDENTITY_SECRET must be at least 32 characters when REQUIRE_BFF_SERVICE_IDENTITY is active',
      });
    }

    // Disallow debug log level and insecure default/placeholder secrets in production (BE-L1 & Section 22)
    if (env.NODE_ENV === 'production') {
      if (env.LOG_LEVEL === 'debug') {
        ctx.addIssue({
          code: 'custom',
          path: ['LOG_LEVEL'],
          message: 'LOG_LEVEL=debug is forbidden in production',
        });
      }

      if (
        env.LOG_PSEUDONYM_SECRET === 'dev-only-log-pseudonym-key' ||
        env.LOG_PSEUDONYM_SECRET.includes('CHANGE_ME')
      ) {
        ctx.addIssue({
          code: 'custom',
          path: ['LOG_PSEUDONYM_SECRET'],
          message: 'LOG_PSEUDONYM_SECRET must be set to a unique secret in production',
        });
      }

      if (env.JWT_ACCESS_SECRET.includes('CHANGE_ME')) {
        ctx.addIssue({
          code: 'custom',
          path: ['JWT_ACCESS_SECRET'],
          message: 'JWT_ACCESS_SECRET must not contain placeholder values in production',
        });
      }

      if (env.BFF_SERVICE_IDENTITY_SECRET.includes('CHANGE_ME')) {
        ctx.addIssue({
          code: 'custom',
          path: ['BFF_SERVICE_IDENTITY_SECRET'],
          message: 'BFF_SERVICE_IDENTITY_SECRET must not contain placeholder values in production',
        });
      }
    }
  });

export type ValidatedEnv = z.infer<typeof envValidationSchema>;

export function validateEnv(rawConfig: Record<string, unknown>): ValidatedEnv {
  const result = envValidationSchema.safeParse(rawConfig);
  if (!result.success) {
    const issues = result.error.issues.map((issue) => ({
      field: issue.path.join('.') || 'env',
      message: issue.message,
    }));

    // Emit structured FATAL log with SYS-002 before aborting startup (BE-L3 / Section 22)
    const fatalLog = {
      timestamp: new Date().toISOString(),
      level: 'fatal',
      service: String(rawConfig['SERVICE_NAME'] || 'admin-api'),
      environment: String(rawConfig['NODE_ENV'] || 'unknown'),
      release: String(rawConfig['RELEASE_VERSION'] || '0.0.1'),
      module: 'config.validation',
      error_code: 'SYS-002',
      message: 'Required configuration is missing or invalid',
      issues,
    };
    process.stderr.write(`${JSON.stringify(fatalLog)}\n`);

    const summary = issues.map((i) => `${i.field}: ${i.message}`).join('; ');
    throw new Error(`[SYS-002] Invalid environment configuration: ${summary}`);
  }

  return result.data;
}

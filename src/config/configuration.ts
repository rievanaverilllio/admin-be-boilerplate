import { validateEnv, type ValidatedEnv } from './validation.schema.js';

export interface AppConfig {
  nodeEnv: ValidatedEnv['NODE_ENV'];
  port: number;
  serviceName: string;
  releaseVersion: string;
  logLevel: ValidatedEnv['LOG_LEVEL'];
  database: {
    url: string;
  };
  jwt: {
    algorithm: ValidatedEnv['JWT_ALGORITHM'];
    accessSecret: string;
    accessPrivateKey: string;
    accessPublicKey: string;
    issuer: string;
    audience: string;
    accessTtlSeconds: number;
    refreshTtlSeconds: number;
  };
  bff: {
    requireServiceIdentity: boolean;
    serviceIdentityHeader: string;
    serviceIdentitySecret: string;
  };
  network: {
    corsAllowedOrigins: string[];
    trustProxy: boolean;
    outboundHostAllowlist: string[];
  };
  rateLimit: {
    ttlMs: number;
    max: number;
    authMax: number;
  };
  logging: {
    pseudonymSecret: string;
  };
}

export function loadConfiguration(rawEnv: Record<string, unknown> = process.env): AppConfig {
  const env = validateEnv(rawEnv);

  const corsAllowedOrigins = env.CORS_ALLOWED_ORIGINS.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  const outboundHostAllowlist = env.OUTBOUND_HOST_ALLOWLIST.split(',')
    .map((host) => host.trim().toLowerCase())
    .filter(Boolean);

  return {
    nodeEnv: env.NODE_ENV,
    port: env.PORT,
    serviceName: env.SERVICE_NAME,
    releaseVersion: env.RELEASE_VERSION,
    logLevel: env.LOG_LEVEL,
    database: {
      url: env.DATABASE_URL,
    },
    jwt: {
      algorithm: env.JWT_ALGORITHM,
      accessSecret: env.JWT_ACCESS_SECRET,
      accessPrivateKey: env.JWT_ACCESS_PRIVATE_KEY,
      accessPublicKey: env.JWT_ACCESS_PUBLIC_KEY,
      issuer: env.JWT_ISSUER,
      audience: env.JWT_AUDIENCE,
      accessTtlSeconds: env.JWT_ACCESS_TTL_SECONDS,
      refreshTtlSeconds: env.JWT_REFRESH_TTL_SECONDS,
    },
    bff: {
      requireServiceIdentity: env.REQUIRE_BFF_SERVICE_IDENTITY ?? env.NODE_ENV === 'production',
      serviceIdentityHeader: env.BFF_SERVICE_IDENTITY_HEADER,
      serviceIdentitySecret: env.BFF_SERVICE_IDENTITY_SECRET,
    },
    network: {
      corsAllowedOrigins,
      trustProxy: env.TRUST_PROXY,
      outboundHostAllowlist,
    },
    rateLimit: {
      ttlMs: env.RATE_LIMIT_TTL_MS,
      max: env.RATE_LIMIT_MAX,
      authMax: env.AUTH_RATE_LIMIT_MAX,
    },
    logging: {
      pseudonymSecret: env.LOG_PSEUDONYM_SECRET,
    },
  };
}

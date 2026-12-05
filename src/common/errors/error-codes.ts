import { HttpStatus } from '@nestjs/common';

/**
 * Canonical stable Error Code Registry (Specification Part 6 — BE-L2 & BE-L3).
 *
 * Rules:
 * - Official format: PREFIX-NNN (uppercase letters + 3 digits).
 * - One code = one stable meaning. Never repurpose or reuse published codes.
 * - Never embed dynamic IDs (tenantId, userId, recordId, dates) inside codes.
 * - NestJS is the single source of truth; frontend consumes OpenAPI / verified mirror.
 */
export const ErrorCode = {
  // AUTH — Authentication & Session
  AUTH_INVALID_CREDENTIALS: 'AUTH-001',
  AUTH_SESSION_INVALID: 'AUTH-002',
  AUTH_SESSION_REVOKED: 'AUTH-003',
  AUTH_PERMISSION_DENIED: 'AUTH-004',

  // TENANT — Multi-tenant Context, Membership & Isolation
  TENANT_CONTEXT_INVALID: 'TENANT-001',
  TENANT_MEMBERSHIP_INACTIVE: 'TENANT-002',
  TENANT_RESOURCE_DENIED: 'TENANT-003',
  TENANT_SUSPENDED: 'TENANT-004',

  // API — Validation, Rate Limit & Upstream
  API_VALIDATION_FAILED: 'API-001',
  API_RATE_LIMIT_EXCEEDED: 'API-002',
  API_UPSTREAM_TIMEOUT: 'API-003',
  API_UPSTREAM_UNAVAILABLE: 'API-004',

  // DB — Database, Query & Transaction
  DB_UNAVAILABLE: 'DB-001',
  DB_QUERY_FAILED: 'DB-002',
  DB_CONFLICT: 'DB-003',

  // FILE — Upload, Download & Object Storage
  FILE_REJECTED: 'FILE-001',
  FILE_STORAGE_UNAVAILABLE: 'FILE-002',

  // BIZ — Business Rules & Domain Conflicts
  BIZ_RULE_VIOLATION: 'BIZ-001',

  // WEB — BFF / Client Integration (reserved in unified catalog)
  WEB_BFF_BACKEND_UNREACHABLE: 'WEB-001',
  WEB_CLIENT_RUNTIME_ERROR: 'WEB-002',

  // SYS — Internal Exceptions & Configuration
  SYS_INTERNAL_ERROR: 'SYS-001',
  SYS_CONFIG_INVALID: 'SYS-002',
} as const;

export type ErrorCodeType = (typeof ErrorCode)[keyof typeof ErrorCode];

export type ErrorLogLevel = 'info' | 'warn' | 'error' | 'fatal';

export interface ErrorCatalogEntry {
  code: ErrorCodeType;
  domain: 'AUTH' | 'TENANT' | 'API' | 'DB' | 'FILE' | 'BIZ' | 'WEB' | 'SYS';
  httpStatus: number;
  logLevel: ErrorLogLevel;
  defaultMessage: string;
  definition: string;
}

export const ERROR_CATALOG: Record<ErrorCodeType, ErrorCatalogEntry> = {
  [ErrorCode.AUTH_INVALID_CREDENTIALS]: {
    code: ErrorCode.AUTH_INVALID_CREDENTIALS,
    domain: 'AUTH',
    httpStatus: HttpStatus.UNAUTHORIZED,
    logLevel: 'warn',
    defaultMessage: 'Email atau kata sandi tidak valid.',
    definition: 'Kredensial login tidak valid',
  },
  [ErrorCode.AUTH_SESSION_INVALID]: {
    code: ErrorCode.AUTH_SESSION_INVALID,
    domain: 'AUTH',
    httpStatus: HttpStatus.UNAUTHORIZED,
    logLevel: 'warn',
    defaultMessage: 'Sesi tidak valid atau telah kedaluwarsa. Silakan masuk kembali.',
    definition: 'Session tidak valid atau kedaluwarsa',
  },
  [ErrorCode.AUTH_SESSION_REVOKED]: {
    code: ErrorCode.AUTH_SESSION_REVOKED,
    domain: 'AUTH',
    httpStatus: HttpStatus.UNAUTHORIZED,
    logLevel: 'info',
    defaultMessage: 'Sesi Anda telah dicabut. Silakan masuk kembali.',
    definition: 'Session dicabut',
  },
  [ErrorCode.AUTH_PERMISSION_DENIED]: {
    code: ErrorCode.AUTH_PERMISSION_DENIED,
    domain: 'AUTH',
    httpStatus: HttpStatus.FORBIDDEN,
    logLevel: 'warn',
    defaultMessage: 'Anda tidak memiliki izin untuk melakukan tindakan ini.',
    definition: 'Permission tidak mencukupi',
  },
  [ErrorCode.TENANT_CONTEXT_INVALID]: {
    code: ErrorCode.TENANT_CONTEXT_INVALID,
    domain: 'TENANT',
    httpStatus: HttpStatus.BAD_REQUEST,
    logLevel: 'warn',
    defaultMessage: 'Konteks tenant tidak valid atau tidak ditemukan.',
    definition: 'Tenant context hilang/tidak valid',
  },
  [ErrorCode.TENANT_MEMBERSHIP_INACTIVE]: {
    code: ErrorCode.TENANT_MEMBERSHIP_INACTIVE,
    domain: 'TENANT',
    httpStatus: HttpStatus.FORBIDDEN,
    logLevel: 'warn',
    defaultMessage: 'Keanggotaan Anda pada tenant ini tidak aktif atau tidak ditemukan.',
    definition: 'Membership user tidak aktif/tidak ditemukan',
  },
  [ErrorCode.TENANT_RESOURCE_DENIED]: {
    code: ErrorCode.TENANT_RESOURCE_DENIED,
    domain: 'TENANT',
    httpStatus: HttpStatus.NOT_FOUND,
    logLevel: 'warn',
    defaultMessage: 'Data tidak ditemukan atau Anda tidak memiliki akses ke data ini.',
    definition: 'Akses lintas tenant ditolak',
  },
  [ErrorCode.TENANT_SUSPENDED]: {
    code: ErrorCode.TENANT_SUSPENDED,
    domain: 'TENANT',
    httpStatus: HttpStatus.FORBIDDEN,
    logLevel: 'warn',
    defaultMessage: 'Tenant sedang dinonaktifkan atau ditangguhkan.',
    definition: 'Tenant suspended/nonaktif',
  },
  [ErrorCode.API_VALIDATION_FAILED]: {
    code: ErrorCode.API_VALIDATION_FAILED,
    domain: 'API',
    httpStatus: HttpStatus.UNPROCESSABLE_ENTITY,
    logLevel: 'warn',
    defaultMessage: 'Periksa kembali data yang dikirim.',
    definition: 'Validasi input gagal',
  },
  [ErrorCode.API_RATE_LIMIT_EXCEEDED]: {
    code: ErrorCode.API_RATE_LIMIT_EXCEEDED,
    domain: 'API',
    httpStatus: HttpStatus.TOO_MANY_REQUESTS,
    logLevel: 'warn',
    defaultMessage: 'Terlalu banyak permintaan. Silakan coba lagi beberapa saat.',
    definition: 'Rate limit terlampaui',
  },
  [ErrorCode.API_UPSTREAM_TIMEOUT]: {
    code: ErrorCode.API_UPSTREAM_TIMEOUT,
    domain: 'API',
    httpStatus: HttpStatus.GATEWAY_TIMEOUT,
    logLevel: 'error',
    defaultMessage: 'Layanan eksternal tidak merespons tepat waktu.',
    definition: 'Upstream timeout',
  },
  [ErrorCode.API_UPSTREAM_UNAVAILABLE]: {
    code: ErrorCode.API_UPSTREAM_UNAVAILABLE,
    domain: 'API',
    httpStatus: HttpStatus.SERVICE_UNAVAILABLE,
    logLevel: 'error',
    defaultMessage: 'Layanan eksternal sedang tidak tersedia.',
    definition: 'Upstream service tidak tersedia',
  },
  [ErrorCode.DB_UNAVAILABLE]: {
    code: ErrorCode.DB_UNAVAILABLE,
    domain: 'DB',
    httpStatus: HttpStatus.SERVICE_UNAVAILABLE,
    logLevel: 'error',
    defaultMessage: 'Layanan basis data sedang tidak tersedia.',
    definition: 'Database tidak dapat dihubungi',
  },
  [ErrorCode.DB_QUERY_FAILED]: {
    code: ErrorCode.DB_QUERY_FAILED,
    domain: 'DB',
    httpStatus: HttpStatus.INTERNAL_SERVER_ERROR,
    logLevel: 'error',
    defaultMessage: 'Terjadi kesalahan saat memproses data.',
    definition: 'Query/transaksi gagal',
  },
  [ErrorCode.DB_CONFLICT]: {
    code: ErrorCode.DB_CONFLICT,
    domain: 'DB',
    httpStatus: HttpStatus.CONFLICT,
    logLevel: 'warn',
    defaultMessage: 'Data yang dikirim bentrok dengan data yang sudah ada.',
    definition: 'Conflict/constraint yang diharapkan',
  },
  [ErrorCode.FILE_REJECTED]: {
    code: ErrorCode.FILE_REJECTED,
    domain: 'FILE',
    httpStatus: HttpStatus.BAD_REQUEST,
    logLevel: 'warn',
    defaultMessage: 'Berkas ditolak karena tipe atau ukuran tidak sesuai ketentuan.',
    definition: 'File ditolak karena tipe/ukuran',
  },
  [ErrorCode.FILE_STORAGE_UNAVAILABLE]: {
    code: ErrorCode.FILE_STORAGE_UNAVAILABLE,
    domain: 'FILE',
    httpStatus: HttpStatus.SERVICE_UNAVAILABLE,
    logLevel: 'error',
    defaultMessage: 'Layanan penyimpanan berkas sedang tidak tersedia.',
    definition: 'Object storage tidak tersedia',
  },
  [ErrorCode.BIZ_RULE_VIOLATION]: {
    code: ErrorCode.BIZ_RULE_VIOLATION,
    domain: 'BIZ',
    httpStatus: HttpStatus.CONFLICT,
    logLevel: 'warn',
    defaultMessage: 'Operasi tidak dapat diproses karena aturan bisnis.',
    definition: 'Aturan bisnis menolak operasi',
  },
  [ErrorCode.WEB_BFF_BACKEND_UNREACHABLE]: {
    code: ErrorCode.WEB_BFF_BACKEND_UNREACHABLE,
    domain: 'WEB',
    httpStatus: HttpStatus.BAD_GATEWAY,
    logLevel: 'error',
    defaultMessage: 'Layanan backend tidak dapat dihubungi.',
    definition: 'BFF gagal menghubungi backend',
  },
  [ErrorCode.WEB_CLIENT_RUNTIME_ERROR]: {
    code: ErrorCode.WEB_CLIENT_RUNTIME_ERROR,
    domain: 'WEB',
    httpStatus: HttpStatus.INTERNAL_SERVER_ERROR,
    logLevel: 'error',
    defaultMessage: 'Terjadi kesalahan pada aplikasi klien.',
    definition: 'Client-side runtime/render error',
  },
  [ErrorCode.SYS_INTERNAL_ERROR]: {
    code: ErrorCode.SYS_INTERNAL_ERROR,
    domain: 'SYS',
    httpStatus: HttpStatus.INTERNAL_SERVER_ERROR,
    logLevel: 'error',
    defaultMessage: 'Terjadi kesalahan internal pada sistem.',
    definition: 'Unhandled internal exception',
  },
  [ErrorCode.SYS_CONFIG_INVALID]: {
    code: ErrorCode.SYS_CONFIG_INVALID,
    domain: 'SYS',
    httpStatus: HttpStatus.INTERNAL_SERVER_ERROR,
    logLevel: 'fatal',
    defaultMessage: 'Konfigurasi sistem tidak valid.',
    definition: 'Konfigurasi wajib hilang/tidak valid',
  },
};

export const ALL_ERROR_CODES: readonly ErrorCodeType[] = Object.values(ErrorCode);

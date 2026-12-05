import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { AppException } from '../errors/app-exception.js';
import { ErrorCode } from '../errors/error-codes.js';

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'metadata.google.internal',
  'metadata',
  'instance-data',
]);

function ipv4ToInt(ip: string): number {
  return (
    ip.split('.').reduce((acc, octet) => ((acc << 8) | Number.parseInt(octet, 10)) >>> 0, 0) >>> 0
  );
}

function isPrivateOrReservedIpv4(ip: string): boolean {
  const value = ipv4ToInt(ip);
  const ranges: Array<[number, number]> = [
    [0x00000000, 0x00ffffff], // 0.0.0.0/8 (this network)
    [0x0a000000, 0x0affffff], // 10.0.0.0/8 (RFC1918)
    [0x64400000, 0x647fffff], // 100.64.0.0/10 (CGNAT)
    [0x7f000000, 0x7fffffff], // 127.0.0.0/8 (loopback)
    [0xa9fe0000, 0xa9feffff], // 169.254.0.0/16 (link-local & cloud metadata)
    [0xac100000, 0xac1fffff], // 172.16.0.0/12 (RFC1918)
    [0xc0000000, 0xc00000ff], // 192.0.0.0/24
    [0xc0a80000, 0xc0a8ffff], // 192.168.0.0/16 (RFC1918)
    [0xe0000000, 0xffffffff], // multicast & reserved
  ];
  return ranges.some(([start, end]) => value >= start && value <= end);
}

function isPrivateOrReservedIpv6(ip: string): boolean {
  const normalized = ip.toLowerCase();
  if (normalized === '::1' || normalized === '::') return true;
  if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true; // Unique local fc00::/7
  if (normalized.startsWith('fe8') || normalized.startsWith('fe9')) return true; // Link-local fe80::/10
  if (normalized.startsWith('fea') || normalized.startsWith('feb')) return true;
  if (normalized.startsWith('::ffff:')) {
    const mappedIpv4 = normalized.slice(7);
    if (isIP(mappedIpv4) === 4) {
      return isPrivateOrReservedIpv4(mappedIpv4);
    }
  }
  return false;
}

export function isBlockedIpAddress(ip: string): boolean {
  const version = isIP(ip);
  if (version === 4) return isPrivateOrReservedIpv4(ip);
  if (version === 6) return isPrivateOrReservedIpv6(ip);
  return true;
}

export interface SsrfValidationOptions {
  allowedHosts: string[];
  allowHttp?: boolean;
  dnsLookup?: (hostname: string) => Promise<Array<{ address: string; family: number }>>;
}

/**
 * Validates outbound URLs against SSRF attacks (Specification Section 15, B11 & BE-SEC-10).
 *
 * Enforces:
 * - HTTPS protocol by default (no file://, gopher://, http:// unless explicitly permitted)
 * - Exact host allowlist
 * - Blocks loopback, private RFC1918, link-local, cloud metadata (169.254.169.254), and IPv6 local addresses
 * - Resolves DNS and validates every resolved IP to mitigate DNS rebinding
 */
export async function assertSafeOutboundUrl(
  rawUrl: string,
  options: SsrfValidationOptions,
): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new AppException({
      code: ErrorCode.API_VALIDATION_FAILED,
      httpStatus: 400,
      message: 'URL tujuan tidak valid.',
      module: 'security.ssrf',
    });
  }

  const allowedProtocols = options.allowHttp ? ['https:', 'http:'] : ['https:'];
  if (!allowedProtocols.includes(parsed.protocol)) {
    throw new AppException({
      code: ErrorCode.BIZ_RULE_VIOLATION,
      httpStatus: 400,
      message: 'Protokol URL eksternal tidak diizinkan.',
      module: 'security.ssrf',
    });
  }

  if (parsed.username || parsed.password) {
    throw new AppException({
      code: ErrorCode.BIZ_RULE_VIOLATION,
      httpStatus: 400,
      message: 'Kredensial dalam URL eksternal tidak diizinkan.',
      module: 'security.ssrf',
    });
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const allowlist = new Set(options.allowedHosts.map((h) => h.toLowerCase()));

  if (BLOCKED_HOSTNAMES.has(hostname) || !allowlist.has(hostname)) {
    throw new AppException({
      code: ErrorCode.BIZ_RULE_VIOLATION,
      httpStatus: 403,
      message: 'Host eksternal tidak terdaftar dalam allowlist.',
      module: 'security.ssrf',
    });
  }

  if (isIP(hostname) !== 0) {
    if (isBlockedIpAddress(hostname)) {
      throw new AppException({
        code: ErrorCode.BIZ_RULE_VIOLATION,
        httpStatus: 403,
        message: 'Alamat tujuan eksternal diblokir oleh kebijakan keamanan.',
        module: 'security.ssrf',
      });
    }
    return parsed;
  }

  const resolver = options.dnsLookup ?? ((host: string) => lookup(host, { all: true }));
  let records: Array<{ address: string; family: number }>;
  try {
    records = await resolver(hostname);
  } catch {
    throw new AppException({
      code: ErrorCode.API_UPSTREAM_UNAVAILABLE,
      httpStatus: 503,
      message: 'Host eksternal tidak dapat diresolusi.',
      module: 'security.ssrf',
    });
  }

  if (!records || records.length === 0 || records.some((r) => isBlockedIpAddress(r.address))) {
    throw new AppException({
      code: ErrorCode.BIZ_RULE_VIOLATION,
      httpStatus: 403,
      message: 'Alamat IP hasil resolusi host eksternal diblokir oleh kebijakan keamanan.',
      module: 'security.ssrf',
    });
  }

  return parsed;
}

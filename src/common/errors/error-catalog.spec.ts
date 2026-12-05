import { describe, expect, it } from 'vitest';
import { ALL_ERROR_CODES, ERROR_CATALOG, ErrorCode } from './error-codes.js';

describe('Error Code Catalog (BE-L2 & BE-L3)', () => {
  it('enforces official PREFIX-NNN format for every canonical error code', () => {
    const pattern = /^(AUTH|TENANT|API|DB|FILE|BIZ|WEB|SYS)-\d{3}$/;
    for (const code of ALL_ERROR_CODES) {
      expect(code).toMatch(pattern);
      expect(ERROR_CATALOG[code]).toBeDefined();
      expect(ERROR_CATALOG[code].code).toBe(code);
      expect(ERROR_CATALOG[code].defaultMessage.length).toBeGreaterThan(0);
    }
  });

  it('contains all 22 official V1.4.1 catalog codes with zero duplicates', () => {
    const uniqueCodes = new Set(ALL_ERROR_CODES);
    expect(uniqueCodes.size).toBe(ALL_ERROR_CODES.length);
    expect(ALL_ERROR_CODES.length).toBe(22);
    expect(ErrorCode.SYS_INTERNAL_ERROR).toBe('SYS-001');
    expect(ErrorCode.SYS_CONFIG_INVALID).toBe('SYS-002');
    expect(ErrorCode.TENANT_RESOURCE_DENIED).toBe('TENANT-003');
  });
});

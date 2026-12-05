import { describe, expect, it } from 'vitest';
import { assertSafeOutboundUrl, isBlockedIpAddress } from './ssrf-guard.js';

describe('SSRF outbound URL guard (B11 & BE-SEC-10)', () => {
  const publicDns = async () => [{ address: '93.184.216.34', family: 4 }];

  it('blocks loopback, RFC1918 private ranges, cloud metadata IP, and IPv6 local addresses', () => {
    expect(isBlockedIpAddress('127.0.0.1')).toBe(true);
    expect(isBlockedIpAddress('169.254.169.254')).toBe(true);
    expect(isBlockedIpAddress('10.0.0.12')).toBe(true);
    expect(isBlockedIpAddress('172.16.0.5')).toBe(true);
    expect(isBlockedIpAddress('192.168.1.10')).toBe(true);
    expect(isBlockedIpAddress('::1')).toBe(true);
    expect(isBlockedIpAddress('fe80::1')).toBe(true);
    expect(isBlockedIpAddress('::ffff:169.254.169.254')).toBe(true);
    expect(isBlockedIpAddress('93.184.216.34')).toBe(false);
  });

  it('blocks AWS/GCP metadata URLs and non-allowlisted hosts', async () => {
    await expect(
      assertSafeOutboundUrl('http://169.254.169.254/latest/meta-data/', {
        allowedHosts: ['api.stripe.com'],
        dnsLookup: publicDns,
      }),
    ).rejects.toThrow();

    await expect(
      assertSafeOutboundUrl('https://metadata.google.internal/computeMetadata/v1/', {
        allowedHosts: ['metadata.google.internal'],
        dnsLookup: publicDns,
      }),
    ).rejects.toThrow();

    await expect(
      assertSafeOutboundUrl('https://evil.example.com/hook', {
        allowedHosts: ['api.stripe.com'],
        dnsLookup: publicDns,
      }),
    ).rejects.toThrow();
  });

  it('blocks allowlisted host if DNS resolves to an internal IP (DNS rebinding)', async () => {
    await expect(
      assertSafeOutboundUrl('https://api.stripe.com/v1/charges', {
        allowedHosts: ['api.stripe.com'],
        dnsLookup: async () => [{ address: '10.20.30.40', family: 4 }],
      }),
    ).rejects.toThrow();
  });

  it('allows allowlisted HTTPS host resolving to a public IP', async () => {
    const url = await assertSafeOutboundUrl('https://api.stripe.com/v1/charges', {
      allowedHosts: ['api.stripe.com'],
      dnsLookup: publicDns,
    });
    expect(url.hostname).toBe('api.stripe.com');
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ADMIN_SESSION_SECONDS, createSessionToken, verifySessionToken } from '@/lib/adminSession';

const NOW = 1_800_000_000; // fixed clock, unix seconds

describe('admin session token', () => {
  beforeEach(() => {
    vi.stubEnv('ADMIN_USER', 'admin');
    vi.stubEnv('ADMIN_PASSWORD', 'test-password-not-real');
  });

  it('verifies a token it issued', async () => {
    const token = await createSessionToken(NOW);
    expect(token).toMatch(/^\d+\.[0-9a-f]{64}$/);
    expect(await verifySessionToken(token, NOW)).toBe(true);
    expect(await verifySessionToken(token, NOW + ADMIN_SESSION_SECONDS - 1)).toBe(true);
  });

  it('rejects a tampered signature or expiry', async () => {
    const token = await createSessionToken(NOW);
    const [expires, mac] = token.split('.');
    const flipped = mac.slice(0, -1) + (mac.endsWith('0') ? '1' : '0');
    expect(await verifySessionToken(`${expires}.${flipped}`, NOW)).toBe(false);
    // Pushing the expiry out without re-signing must fail.
    expect(await verifySessionToken(`${Number(expires) + 86_400}.${mac}`, NOW)).toBe(false);
    expect(await verifySessionToken('garbage', NOW)).toBe(false);
    expect(await verifySessionToken(undefined, NOW)).toBe(false);
  });

  it('rejects an expired token', async () => {
    const token = await createSessionToken(NOW);
    expect(await verifySessionToken(token, NOW + ADMIN_SESSION_SECONDS + 1)).toBe(false);
  });

  it('rejects all tokens once the password changes', async () => {
    const token = await createSessionToken(NOW);
    vi.stubEnv('ADMIN_PASSWORD', 'a-new-password');
    expect(await verifySessionToken(token, NOW)).toBe(false);
  });
});

import { createHmac } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { verifyWebhookSignature } from '@/lib/calcom';

const SECRET = 'test-cal-webhook-secret';
const BODY = JSON.stringify({ triggerEvent: 'BOOKING_CREATED', payload: { uid: 'bk_123' } });

function sign(body: string, secret = SECRET): string {
  return createHmac('sha256', secret).update(body, 'utf8').digest('hex');
}

describe('verifyWebhookSignature (Cal.com webhook HMAC)', () => {
  beforeEach(() => {
    vi.stubEnv('CAL_WEBHOOK_SECRET', SECRET);
  });

  it('accepts a valid signature, with or without the sha256= prefix', () => {
    expect(verifyWebhookSignature(BODY, sign(BODY))).toBe(true);
    expect(verifyWebhookSignature(BODY, `sha256=${sign(BODY)}`)).toBe(true);
  });

  it('rejects a tampered body', () => {
    const tampered = BODY.replace('bk_123', 'bk_999');
    expect(verifyWebhookSignature(tampered, sign(BODY))).toBe(false);
  });

  it('rejects a signature made with the wrong secret', () => {
    expect(verifyWebhookSignature(BODY, sign(BODY, 'some-other-secret'))).toBe(false);
  });

  it('rejects a missing or malformed header', () => {
    expect(verifyWebhookSignature(BODY, undefined)).toBe(false);
    expect(verifyWebhookSignature(BODY, null)).toBe(false);
    expect(verifyWebhookSignature(BODY, '')).toBe(false);
    expect(verifyWebhookSignature(BODY, 'sha256=')).toBe(false);
    expect(verifyWebhookSignature(BODY, 'not-hex-at-all')).toBe(false);
    expect(verifyWebhookSignature(BODY, sign(BODY).slice(0, 32))).toBe(false);
  });

  it('rejects everything when no secret is configured', () => {
    vi.stubEnv('CAL_WEBHOOK_SECRET', '');
    expect(verifyWebhookSignature(BODY, sign(BODY))).toBe(false);
  });
});

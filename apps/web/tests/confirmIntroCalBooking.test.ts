import type { SupabaseClient } from '@supabase/supabase-js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSupabase } from './fakeSupabase';

// No network: Cal.com, the CRM sync and prompt files are mocked.
vi.mock('@/lib/calcom', () => ({
  createBooking: vi.fn(),
  defaultTimeZone: () => 'UTC',
  CalComError: class CalComError extends Error {
    status = 502;
  }
}));
vi.mock('@/lib/n8n', () => ({ syncCrmEvent: vi.fn(async () => {}) }));
vi.mock('@/lib/prompts', () => ({ promptVersion: () => 'test' }));

import { createBooking } from '@/lib/calcom';
import { syncCrmEvent } from '@/lib/n8n';
import { confirmIntroCalBooking } from '@/lib/confirmIntroCalBooking';

const BOOKING = {
  uid: 'bk_abc123',
  id: 42,
  start: '2026-12-20T10:00:00.000Z',
  end: '2026-12-20T10:30:00.000Z',
  hostsMeetingUrl: null
};

function fakeDb() {
  return createFakeSupabase({
    conversations: { id: 'conv-1', lead_id: 'lead-1', language: 'en' },
    leads: { id: 'lead-1', name: 'Jane Test', email: 'jane@example.com', phone: null, status: 'new', tags: [] }
  });
}

const input = {
  externalId: 'session-1',
  start: BOOKING.start,
  email: 'jane@example.com',
  channel: 'web' as const
};

describe('confirmIntroCalBooking', () => {
  beforeEach(() => {
    vi.mocked(createBooking).mockResolvedValue(BOOKING as never);
    vi.mocked(syncCrmEvent).mockResolvedValue(undefined);
  });

  it('writes the appointment as an upsert on cal_booking_id', async () => {
    const db = fakeDb();
    const result = await confirmIntroCalBooking(db.client as unknown as SupabaseClient, input);

    expect(result.ok).toBe(true);
    const apptCalls = db.calls.filter((c) => c.table === 'appointments' && c.method !== 'from');
    expect(apptCalls).toHaveLength(1);
    expect(apptCalls[0].method).toBe('upsert');
    expect(apptCalls[0].args[0]).toMatchObject({ lead_id: 'lead-1', cal_booking_id: 'bk_abc123', status: 'booked' });
    expect(apptCalls[0].args[1]).toEqual({ onConflict: 'cal_booking_id' });
  });

  it('keeps one appointment row when the same booking is confirmed twice', async () => {
    const db = fakeDb();
    await confirmIntroCalBooking(db.client as unknown as SupabaseClient, input);
    await confirmIntroCalBooking(db.client as unknown as SupabaseClient, input);

    const upserts = db.calls.filter((c) => c.table === 'appointments' && c.method === 'upsert');
    expect(upserts).toHaveLength(2);
    expect(db.calls.some((c) => c.table === 'appointments' && c.method === 'insert')).toBe(false);
    expect(db.tables.appointments.size).toBe(1);
    expect([...db.tables.appointments.keys()]).toEqual(['bk_abc123']);
  });

  it('sends lead.booked to the CRM sync with the lead and conversation ids', async () => {
    const db = fakeDb();
    await confirmIntroCalBooking(db.client as unknown as SupabaseClient, input);
    expect(syncCrmEvent).toHaveBeenCalledWith(
      expect.objectContaining({ event: 'lead.booked' }),
      { leadId: 'lead-1', conversationId: 'conv-1' }
    );
  });
});

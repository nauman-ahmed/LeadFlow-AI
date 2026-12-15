import type { SupabaseClient } from '@supabase/supabase-js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSupabase } from './fakeSupabase';

// No network: Cal.com and the CRM sync are mocked.
vi.mock('@/lib/calcom', () => ({ cancelBooking: vi.fn(), getBookingStatus: vi.fn() }));
vi.mock('@/lib/n8n', () => ({ syncCrmEvent: vi.fn() }));

import { cancelBooking, getBookingStatus } from '@/lib/calcom';
import { syncCrmEvent } from '@/lib/n8n';
import { cancelAppointment } from '@/lib/cancelAppointment';

const inHours = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();

function fakeDb(appt: Record<string, unknown> | null = {}, otherBookings: Record<string, unknown>[] = []) {
  return createFakeSupabase(
    {
      appointments: appt && {
        id: 'appt-1',
        lead_id: 'lead-1',
        cal_booking_id: 'bk_1',
        start_at: inHours(24),
        end_at: inHours(24.5),
        status: 'booked',
        ...appt
      },
      leads: { id: 'lead-1', status: 'booked', source: 'web', language: 'en', tags: ['source:web', 'booked'] }
    },
    { appointments: otherBookings }
  );
}

const run = (db: ReturnType<typeof fakeDb>) => cancelAppointment(db.client as unknown as SupabaseClient, 'appt-1');
const updates = (db: ReturnType<typeof fakeDb>, table: string) =>
  db.calls.filter((c) => c.table === table && c.method === 'update').map((c) => c.args[0]);

describe('cancelAppointment', () => {
  beforeEach(() => {
    vi.mocked(cancelBooking).mockReset().mockResolvedValue(undefined);
    vi.mocked(getBookingStatus).mockReset().mockResolvedValue('accepted');
    vi.mocked(syncCrmEvent).mockReset();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('cancels in Cal.com, updates the appointment and lead, and tells the CRM', async () => {
    const db = fakeDb();
    expect(await run(db)).toEqual({ ok: true });
    expect(cancelBooking).toHaveBeenCalledWith('bk_1', expect.any(String));
    expect(updates(db, 'appointments')).toEqual([{ status: 'cancelled' }]);
    expect(updates(db, 'leads')).toEqual([{ status: 'qualified', tags: ['source:web'] }]);
    expect(syncCrmEvent).toHaveBeenCalledWith(
      expect.objectContaining({ event: 'lead.booking_cancelled' }),
      { leadId: 'lead-1' }
    );
  });

  it('changes nothing when Cal.com refuses', async () => {
    vi.mocked(cancelBooking).mockRejectedValue(new Error('Cal.com 500'));
    const db = fakeDb();
    expect(await run(db)).toMatchObject({ ok: false, code: 'cal_failed' });
    expect(updates(db, 'appointments')).toEqual([]);
    expect(updates(db, 'leads')).toEqual([]);
    expect(syncCrmEvent).not.toHaveBeenCalled();
  });

  it('finishes the job when the booking was already cancelled in Cal.com', async () => {
    vi.mocked(cancelBooking).mockRejectedValue(new Error('already cancelled'));
    vi.mocked(getBookingStatus).mockResolvedValue('cancelled');
    const db = fakeDb();
    expect(await run(db)).toEqual({ ok: true });
    expect(updates(db, 'appointments')).toEqual([{ status: 'cancelled' }]);
  });

  it('keeps the lead booked when it has another booking', async () => {
    const db = fakeDb({}, [{ id: 'appt-2' }]);
    expect(await run(db)).toEqual({ ok: true });
    expect(updates(db, 'leads')).toEqual([]);
  });

  it('refuses past, already cancelled and unknown appointments without calling Cal.com', async () => {
    expect(await run(fakeDb({ start_at: inHours(-1) }))).toMatchObject({ code: 'not_cancellable' });
    expect(await run(fakeDb({ status: 'cancelled' }))).toMatchObject({ code: 'not_cancellable' });
    expect(await run(fakeDb(null))).toMatchObject({ code: 'not_found' });
    expect(cancelBooking).not.toHaveBeenCalled();
  });
});

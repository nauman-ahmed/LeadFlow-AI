import type { SupabaseClient } from '@supabase/supabase-js';
import { cancelBooking, getBookingStatus } from '@/lib/calcom';
import { syncCrmEvent } from '@/lib/n8n';

export type CancelCode = 'not_found' | 'not_cancellable' | 'cal_failed' | 'not_saved';

export type CancelResult = { ok: true } | { ok: false; code: CancelCode; message: string };

/** Only upcoming bookings that exist in Cal.com can be cancelled. */
export function isCancellable(a: { status: string; start_at: string; cal_booking_id: string | null }): boolean {
  return a.status === 'booked' && Boolean(a.cal_booking_id) && Date.parse(a.start_at) > Date.now();
}

/** Cancels in Cal.com. A booking that is already cancelled there counts as done. */
async function cancelInCal(uid: string): Promise<void> {
  try {
    await cancelBooking(uid, 'Cancelled by the team');
  } catch (err) {
    const status = await getBookingStatus(uid).catch(() => '');
    if (status !== 'cancelled') throw err;
  }
}

/**
 * Cancels a booking from the admin: Cal.com first, then the appointment row, then
 * the lead. If Cal.com refuses, nothing changes here. If Cal.com accepts but the
 * row can't be saved, running it again finishes the job.
 */
export async function cancelAppointment(sb: SupabaseClient, id: string): Promise<CancelResult> {
  const { data: appt, error } = await sb
    .from('appointments')
    .select('id, lead_id, cal_booking_id, start_at, end_at, status')
    .eq('id', id)
    .maybeSingle();
  if (error) throw new Error(`appointment lookup failed: ${error.message}`);
  if (!appt) return { ok: false, code: 'not_found', message: 'Appointment not found.' };
  if (!isCancellable(appt)) {
    return { ok: false, code: 'not_cancellable', message: 'Only upcoming booked appointments can be cancelled.' };
  }

  try {
    await cancelInCal(appt.cal_booking_id);
  } catch (err) {
    console.error('[cancelAppointment] Cal.com cancel failed', id, err instanceof Error ? err.message : err);
    return { ok: false, code: 'cal_failed', message: 'Cal.com did not cancel the booking. Nothing was changed.' };
  }

  const { error: saveErr } = await sb.from('appointments').update({ status: 'cancelled' }).eq('id', id);
  if (saveErr) {
    console.error('[cancelAppointment] appointment update failed', id, saveErr.message);
    return { ok: false, code: 'not_saved', message: 'Cancelled in Cal.com, but not saved here. Try again.' };
  }

  if (appt.lead_id) await updateLead(sb, appt);
  return { ok: true };
}

/** Moves the lead back to 'qualified' unless it has another booking, and tells the CRM. */
async function updateLead(
  sb: SupabaseClient,
  appt: { id: string; lead_id: string; cal_booking_id: string; start_at: string; end_at: string }
): Promise<void> {
  const { data: lead } = await sb
    .from('leads')
    .select('id, status, source, language, tags')
    .eq('id', appt.lead_id)
    .maybeSingle();
  if (!lead) return;

  const { data: otherBookings, error } = await sb
    .from('appointments')
    .select('id')
    .eq('lead_id', appt.lead_id)
    .eq('status', 'booked')
    .neq('id', appt.id)
    .limit(1);

  let status = lead.status;
  if (!error && !otherBookings?.length) {
    if (status === 'booked') status = 'qualified';
    const tags = (lead.tags ?? []).filter((t: string) => t !== 'booked');
    const { error: leadErr } = await sb.from('leads').update({ status, tags }).eq('id', lead.id);
    if (leadErr) console.error('[cancelAppointment] lead update failed', lead.id, leadErr.message);
  }

  syncCrmEvent(
    {
      event: 'lead.booking_cancelled',
      lead: { id: lead.id, source: lead.source, language: lead.language, status },
      appointment: { cal_booking_id: appt.cal_booking_id, start_at: appt.start_at, end_at: appt.end_at },
      timestamp: new Date().toISOString()
    },
    { leadId: lead.id }
  );
}

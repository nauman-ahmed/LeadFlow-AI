import { createHash } from 'node:crypto';
import { createServerClient } from './supabase';

// Audit trail for CRM sync events (table `crm_events`). Every write here is
// best effort: a logging failure is reported with console.error and never
// reaches the visitor's or caller's request.

export type CrmEventStatus = 'pending' | 'success' | 'failed' | 'replayed';
export const CRM_EVENT_STATUSES: readonly CrmEventStatus[] = ['pending', 'success', 'failed', 'replayed'];

export interface RecordEventInput {
  leadId: string | null;
  conversationId?: string | null;
  eventType: string;
  payload: Record<string, unknown>;
  targetUrl?: string | null;
}

export interface CrmEventRow {
  id: string;
  lead_id: string | null;
  conversation_id: string | null;
  event_type: string;
  payload: Record<string, unknown>;
  status: CrmEventStatus;
  retries: number;
  last_error: string | null;
  delivered_at: string | null;
  created_at: string;
}

function errorText(err: unknown): string {
  const text = err instanceof Error ? err.message : typeof err === 'string' ? err : JSON.stringify(err);
  return (text || 'unknown error').slice(0, 1000);
}

function hashPayload(payload: Record<string, unknown>): string {
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

/** Inserts a 'pending' row. Returns its id, or null if the log could not be written. */
export async function recordEvent(input: RecordEventInput): Promise<string | null> {
  try {
    const { data, error } = await createServerClient()
      .from('crm_events')
      .insert({
        lead_id: input.leadId,
        conversation_id: input.conversationId ?? null,
        event_type: input.eventType,
        payload: input.payload,
        payload_hash: hashPayload(input.payload),
        target_url: input.targetUrl ?? null,
        status: 'pending'
      })
      .select('id')
      .single();
    if (error || !data) {
      console.error('[auditLog] recordEvent failed', input.eventType, error?.message ?? 'no row returned');
      return null;
    }
    return data.id as string;
  } catch (err) {
    console.error('[auditLog] recordEvent failed', input.eventType, err);
    return null;
  }
}

/**
 * Sets the outcome of an event. 'success' and 'replayed' stamp delivered_at and
 * clear last_error; 'failed' stores the error. Pass `retries` to record a replay attempt.
 */
export async function markEvent(
  id: string | null,
  status: Exclude<CrmEventStatus, 'pending'>,
  error?: unknown,
  opts: { retries?: number } = {}
): Promise<void> {
  if (!id) return;
  const patch: Record<string, unknown> = { status };
  if (status === 'failed') {
    patch.last_error = errorText(error);
  } else {
    patch.last_error = null;
    patch.delivered_at = new Date().toISOString();
  }
  if (opts.retries !== undefined) patch.retries = opts.retries;
  try {
    const { error: dbError } = await createServerClient().from('crm_events').update(patch).eq('id', id);
    if (dbError) console.error('[auditLog] markEvent failed', id, status, dbError.message);
  } catch (err) {
    console.error('[auditLog] markEvent failed', id, status, err);
  }
}

export type ClaimResult =
  | { ok: true; event: CrmEventRow }
  | { ok: false; reason: 'not_found' | 'not_failed'; status?: CrmEventStatus };

/**
 * Moves a failed event back to 'pending' so it can be re-sent. The status check is
 * part of the update, so two clicks on Replay can't both send the same event.
 */
export async function claimFailedEvent(id: string): Promise<ClaimResult> {
  const sb = createServerClient();
  const { data, error } = await sb
    .from('crm_events')
    .update({ status: 'pending' })
    .eq('id', id)
    .eq('status', 'failed')
    .select('id, lead_id, conversation_id, event_type, payload, status, retries, last_error, delivered_at, created_at')
    .maybeSingle();
  if (error) throw new Error(`crm_events claim failed: ${error.message}`);
  if (data) return { ok: true, event: data as CrmEventRow };

  const { data: current } = await sb.from('crm_events').select('status').eq('id', id).maybeSingle();
  if (!current) return { ok: false, reason: 'not_found' };
  return { ok: false, reason: 'not_failed', status: current.status as CrmEventStatus };
}

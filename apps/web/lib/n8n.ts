import { after } from 'next/server';
import { env } from './env';
import { claimFailedEvent, markEvent, recordEvent } from './auditLog';

export const CRM_SYNC_PATH = '/leadflow/crm-sync';

function n8nUrl(path: string): string {
  // Accept N8N_WEBHOOK_BASE_URL with or without the `/webhook` suffix; auto-add
  // it when missing so a value like `http://localhost:5678` still works.
  let base = env.N8N_WEBHOOK_BASE_URL.replace(/\/$/, '');
  if (!/\/webhook(-test)?$/.test(base)) {
    base += '/webhook';
  }
  return `${base}${path.startsWith('/') ? path : `/${path}`}`;
}

export async function callN8n<T = unknown>(path: string, body: unknown, timeoutMs = 15_000): Promise<T> {
  const url = n8nUrl(path);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-leadflow-secret': env.N8N_WEBHOOK_SECRET
      },
      body: JSON.stringify(body),
      signal: controller.signal
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`n8n ${path} ${res.status}: ${text.slice(0, 200)}`);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

export interface CrmSyncPayload extends Record<string, unknown> {
  /** Event name, e.g. 'lead.created', 'lead.booked', 'lead.handoff'. */
  event: string;
}

/**
 * Sends one event to the n8n CRM sync webhook and records it in crm_events:
 * a 'pending' row before the call, then 'success' or 'failed'. Never throws.
 */
export async function deliverCrmEvent(
  payload: CrmSyncPayload,
  refs: { leadId: string | null; conversationId?: string | null }
): Promise<void> {
  const eventId = await recordEvent({
    leadId: refs.leadId,
    conversationId: refs.conversationId ?? null,
    eventType: payload.event,
    payload,
    targetUrl: n8nUrl(CRM_SYNC_PATH)
  });
  try {
    await callN8n(CRM_SYNC_PATH, payload);
    await markEvent(eventId, 'success');
  } catch (err) {
    console.error(`[crm-sync] ${payload.event} failed`, err);
    await markEvent(eventId, 'failed', err);
  }
}

/**
 * Fire-and-forget CRM sync for request handlers. Runs after the response via
 * Next.js `after()`, which keeps a serverless function (Vercel) alive until the
 * sync and its audit-log update finish. A plain un-awaited promise could be cut
 * off once the response is sent, leaving the crm_events row stuck as 'pending'.
 * Outside a request (scripts, tests) `after()` throws, so it runs immediately.
 */
export function syncCrmEvent(
  payload: CrmSyncPayload,
  refs: { leadId: string | null; conversationId?: string | null }
): void {
  const run = () => deliverCrmEvent(payload, refs);
  try {
    after(run);
  } catch {
    void run();
  }
}

export type ReplayResult =
  | { ok: true }
  | { ok: false; code: 'not_found' | 'not_failed' | 'send_failed'; message: string };

/** Re-sends a failed event's stored payload. Sets 'replayed' on success, back to 'failed' otherwise. */
export async function replayCrmEvent(id: string): Promise<ReplayResult> {
  const claim = await claimFailedEvent(id);
  if (!claim.ok) {
    return claim.reason === 'not_found'
      ? { ok: false, code: 'not_found', message: 'Event not found.' }
      : { ok: false, code: 'not_failed', message: `Only failed events can be replayed (this one is ${claim.status}).` };
  }
  const retries = (claim.event.retries ?? 0) + 1;
  try {
    await callN8n(CRM_SYNC_PATH, claim.event.payload);
    await markEvent(id, 'replayed', undefined, { retries });
    return { ok: true };
  } catch (err) {
    await markEvent(id, 'failed', err, { retries });
    return { ok: false, code: 'send_failed', message: err instanceof Error ? err.message : String(err) };
  }
}

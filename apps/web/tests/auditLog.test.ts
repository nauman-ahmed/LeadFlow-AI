import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/supabase', () => ({ createServerClient: vi.fn() }));

import { createServerClient } from '@/lib/supabase';
import { markEvent, recordEvent } from '@/lib/auditLog';
import { deliverCrmEvent, syncCrmEvent } from '@/lib/n8n';

/** A client whose every query resolves to a database error. */
function erroringClient(message: string) {
  const result = Promise.resolve({ data: null, error: { message } });
  const b: Record<string, unknown> = {};
  for (const m of ['insert', 'update', 'select', 'eq']) b[m] = () => b;
  b.single = () => result;
  b.then = (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => result.then(res, rej);
  return { from: () => b };
}

/** A client whose queries reject outright (network down, gateway error). */
function throwingClient() {
  const b: Record<string, unknown> = {};
  for (const m of ['insert', 'update', 'select', 'eq']) b[m] = () => b;
  b.single = () => Promise.reject(new Error('fetch failed'));
  b.then = (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) =>
    Promise.reject(new Error('fetch failed')).then(res, rej);
  return { from: () => b };
}

const event = { leadId: 'lead-1', eventType: 'lead.created', payload: { event: 'lead.created' } };

describe('auditLog: a failed log write never throws', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('recordEvent returns null when the insert returns an error', async () => {
    vi.mocked(createServerClient).mockReturnValue(erroringClient('relation "crm_events" does not exist') as never);
    await expect(recordEvent(event)).resolves.toBeNull();
    expect(console.error).toHaveBeenCalled();
  });

  it('recordEvent returns null when the client cannot be created', async () => {
    vi.mocked(createServerClient).mockImplementation(() => {
      throw new Error('Missing required env var: SUPABASE_URL');
    });
    await expect(recordEvent(event)).resolves.toBeNull();
  });

  it('markEvent resolves when the update fails or rejects', async () => {
    vi.mocked(createServerClient).mockReturnValue(erroringClient('timeout') as never);
    await expect(markEvent('evt-1', 'failed', new Error('n8n 500'))).resolves.toBeUndefined();
    vi.mocked(createServerClient).mockReturnValue(throwingClient() as never);
    await expect(markEvent('evt-1', 'success')).resolves.toBeUndefined();
  });

  it('deliverCrmEvent still sends to n8n when the audit log is down', async () => {
    vi.stubEnv('N8N_WEBHOOK_BASE_URL', 'http://n8n.test/webhook');
    vi.mocked(createServerClient).mockReturnValue(throwingClient() as never);
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(deliverCrmEvent({ event: 'lead.created', lead: { id: 'lead-1' } }, { leadId: 'lead-1' })).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]).toEqual([
      'http://n8n.test/webhook/leadflow/crm-sync',
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ event: 'lead.created', lead: { id: 'lead-1' } }) })
    ]);
  });

  it('deliverCrmEvent resolves even when both the log and n8n fail', async () => {
    vi.mocked(createServerClient).mockReturnValue(throwingClient() as never);
    vi.stubGlobal('fetch', vi.fn(async () => new Response('down', { status: 503 })));
    await expect(deliverCrmEvent({ event: 'lead.handoff' }, { leadId: 'lead-1' })).resolves.toBeUndefined();
  });

  it('syncCrmEvent outside a request runs the sync straight away instead of throwing', async () => {
    vi.stubEnv('N8N_WEBHOOK_BASE_URL', 'http://n8n.test/webhook');
    vi.mocked(createServerClient).mockReturnValue(throwingClient() as never);
    const fetchMock = vi.fn(async () => new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    expect(() => syncCrmEvent({ event: 'lead.created' }, { leadId: 'lead-1' })).not.toThrow();
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
  });
});

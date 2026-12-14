import { describe, expect, it, vi } from 'vitest';

// Inside a request, the sync must be handed to Next.js after() so the
// serverless function stays alive until the sync and its log update finish.
vi.mock('next/server', () => ({ after: vi.fn() }));
vi.mock('@/lib/auditLog', () => ({
  recordEvent: vi.fn(async () => 'evt-1'),
  markEvent: vi.fn(async () => {}),
  claimFailedEvent: vi.fn()
}));

import { after } from 'next/server';
import { markEvent } from '@/lib/auditLog';
import { syncCrmEvent } from '@/lib/n8n';

describe('syncCrmEvent inside a request', () => {
  it('schedules the sync with after() and only sends when that task runs', async () => {
    vi.stubEnv('N8N_WEBHOOK_BASE_URL', 'http://n8n.test/webhook');
    const fetchMock = vi.fn(async () => new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    syncCrmEvent({ event: 'lead.created' }, { leadId: 'lead-1' });

    expect(after).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalled();

    const task = vi.mocked(after).mock.calls[0][0] as () => Promise<void>;
    await task();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(markEvent).toHaveBeenCalledWith('evt-1', 'success');
  });
});

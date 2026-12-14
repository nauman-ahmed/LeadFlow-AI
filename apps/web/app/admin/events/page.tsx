import Link from 'next/link';
import { createServerClient } from '@/lib/supabase';
import { CRM_EVENT_STATUSES, type CrmEventStatus } from '@/lib/auditLog';

export const dynamic = 'force-dynamic';

function formatDate(iso: string | null | undefined) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('en-US', { timeZone: 'UTC' });
}

const REPLAY_NOTICE: Record<string, { text: string; ok: boolean }> = {
  ok: { text: 'Event re-sent to the CRM sync and marked replayed.', ok: true },
  send_failed: { text: 'Replay failed: the CRM sync is still not accepting it. The new error is in the row.', ok: false },
  not_failed: { text: 'Only failed events can be replayed.', ok: false },
  not_found: { text: 'That event no longer exists.', ok: false },
  error: { text: 'Replay failed: the event could not be updated. Check the server logs.', ok: false }
};

type EventRow = {
  id: string;
  lead_id: string | null;
  event_type: string;
  status: CrmEventStatus;
  retries: number;
  last_error: string | null;
  created_at: string;
  leads: { name: string | null; email: string | null } | null;
};

/** CRM sync audit trail: the latest 100 events, with replay for failed ones. */
export default async function AdminEventsPage({
  searchParams
}: {
  searchParams: Promise<{ status?: string; replay?: string }>;
}) {
  const { status: rawStatus, replay } = await searchParams;
  const status = CRM_EVENT_STATUSES.includes(rawStatus as CrmEventStatus) ? (rawStatus as CrmEventStatus) : null;
  const notice = replay ? REPLAY_NOTICE[replay] : undefined;

  const sb = createServerClient();
  let query = sb
    .from('crm_events')
    .select('id, lead_id, event_type, status, retries, last_error, created_at, leads(name, email)')
    .order('created_at', { ascending: false })
    .limit(100);
  if (status) query = query.eq('status', status);
  const { data, error } = await query;
  const rows = (data ?? []) as unknown as EventRow[];

  return (
    <div className="container">
      <p>
        <Link href="/admin">← All leads</Link>
      </p>
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: 12 }}>
        <h1 style={{ margin: 0 }}>CRM events</h1>
        <span className="muted small">
          {rows.length} {rows.length === 100 ? 'latest rows' : 'rows'}
        </span>
      </div>
      <p className="muted small" style={{ marginTop: 0 }}>
        Every send to the n8n CRM sync webhook: new leads, qualified leads, bookings and handoffs.
      </p>

      <nav className="event-filters" aria-label="Filter by status">
        <Link href="/admin/events" className={status === null ? 'active' : undefined}>
          All
        </Link>
        {CRM_EVENT_STATUSES.map((s) => (
          <Link key={s} href={`/admin/events?status=${s}`} className={status === s ? 'active' : undefined}>
            {s}
          </Link>
        ))}
      </nav>

      {notice && (
        <div
          className="card"
          role="status"
          style={{ borderColor: notice.ok ? 'var(--accent)' : 'var(--danger)', color: notice.ok ? undefined : 'var(--danger)' }}
        >
          {notice.text}
        </div>
      )}

      {error && (
        <div className="card" style={{ borderColor: 'var(--danger)', color: 'var(--danger)' }}>
          <strong>Database error:</strong> {error.message}
        </div>
      )}

      {!error && rows.length === 0 && (
        <div className="card empty">
          <p>
            No {status ? <strong>{status}</strong> : null} events in <code>crm_events</code> yet. They appear
            when a lead is created, qualified, booked or asks for a person.
          </p>
        </div>
      )}

      {!error && rows.length > 0 && (
        <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
          <table className="table">
            <thead>
              <tr>
                <th>Time (UTC)</th>
                <th>Type</th>
                <th>Lead</th>
                <th>Status</th>
                <th>Error</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="small muted">{formatDate(r.created_at)}</td>
                  <td>
                    <code className="small">{r.event_type}</code>
                  </td>
                  <td>
                    {r.lead_id ? (
                      <Link href={`/admin/leads/${r.lead_id}`}>
                        {r.leads?.name || r.leads?.email || r.lead_id.slice(0, 8)}
                      </Link>
                    ) : (
                      <span className="muted">—</span>
                    )}
                  </td>
                  <td>
                    <span className={`badge event-${r.status}`}>{r.status}</span>
                    {r.retries > 0 && (
                      <span className="muted small" style={{ marginLeft: 6 }}>
                        {r.retries} {r.retries === 1 ? 'retry' : 'retries'}
                      </span>
                    )}
                  </td>
                  <td className="small event-error" title={r.last_error ?? undefined}>
                    {r.last_error ?? <span className="muted">—</span>}
                  </td>
                  <td>
                    {r.status === 'failed' && (
                      <form method="post" action={`/api/admin/events/${r.id}/replay`}>
                        <button type="submit" className="event-replay">
                          Replay
                        </button>
                      </form>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

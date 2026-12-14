import { NextResponse, type NextRequest } from 'next/server';
import { ADMIN_COOKIE, adminAccess } from '@/lib/adminSession';
import { replayCrmEvent } from '@/lib/n8n';

// Re-sends a failed CRM sync event. Admin only: middleware covers /admin pages,
// so this route runs the same check itself.
// A form post from /admin/events gets a redirect back to the page; other
// clients (curl, fetch) get JSON.

export const dynamic = 'force-dynamic';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const HTTP_STATUS = { not_found: 404, not_failed: 409, send_failed: 502 } as const;

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const access = await adminAccess(req.cookies.get(ADMIN_COOKIE)?.value, req.headers.get('authorization'));
  if (access === 'disabled') {
    return NextResponse.json({ error: 'Admin is disabled: set ADMIN_USER and ADMIN_PASSWORD.' }, { status: 503 });
  }
  if (access === 'denied') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { id } = await params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: 'Invalid event id' }, { status: 400 });
  }

  let outcome: { ok: true } | { ok: false; code: keyof typeof HTTP_STATUS | 'error'; message: string };
  try {
    outcome = await replayCrmEvent(id);
  } catch (err) {
    console.error('[admin/events/replay]', id, err);
    outcome = { ok: false, code: 'error', message: 'Replay failed: could not update the event.' };
  }

  const fromForm = (req.headers.get('accept') ?? '').includes('text/html');
  if (fromForm) {
    const back = new URL('/admin/events', req.url);
    back.searchParams.set('replay', outcome.ok ? 'ok' : outcome.code);
    return NextResponse.redirect(back, 303);
  }

  if (outcome.ok) return NextResponse.json({ ok: true, id, status: 'replayed' });
  const status = outcome.code === 'error' ? 500 : HTTP_STATUS[outcome.code];
  return NextResponse.json({ ok: false, id, error: outcome.message }, { status });
}

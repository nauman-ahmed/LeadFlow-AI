import { NextResponse, type NextRequest } from 'next/server';
import { ADMIN_COOKIE, adminAccess, safeNext } from '@/lib/adminSession';
import { cancelAppointment, type CancelCode, type CancelResult } from '@/lib/cancelAppointment';
import { createServerClient } from '@/lib/supabase';

// Cancels a booking in Cal.com and here. Admin only: middleware covers /admin
// pages, so this route runs the same check itself.
// A form post from the admin gets a redirect back to the page; other clients get JSON.

export const dynamic = 'force-dynamic';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const HTTP_STATUS: Record<CancelCode, number> = {
  not_found: 404,
  not_cancellable: 409,
  cal_failed: 502,
  not_saved: 500
};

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
    return NextResponse.json({ error: 'Invalid appointment id' }, { status: 400 });
  }

  const form = await req.formData().catch(() => null);

  let result: CancelResult | { ok: false; code: 'error'; message: string };
  try {
    result = await cancelAppointment(createServerClient(), id);
  } catch (err) {
    console.error('[admin/appointments/cancel]', id, err);
    result = { ok: false, code: 'error', message: 'Could not cancel the booking.' };
  }

  if ((req.headers.get('accept') ?? '').includes('text/html')) {
    const back = new URL(safeNext(String(form?.get('back') ?? '/admin/appointments')), req.url);
    back.searchParams.set('cancel', result.ok ? 'ok' : result.code);
    return NextResponse.redirect(back, 303);
  }

  if (result.ok) return NextResponse.json({ ok: true, id, status: 'cancelled' });
  const status = result.code === 'error' ? 500 : HTTP_STATUS[result.code];
  return NextResponse.json({ ok: false, id, error: result.message }, { status });
}

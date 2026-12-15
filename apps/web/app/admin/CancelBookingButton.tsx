'use client';

import { useState } from 'react';
import { formatTime } from '@/lib/formatTime';

/** Cancels a booking after a confirmation. `back` is the admin page to return to. */
export function CancelBookingButton({ id, back, startAt }: { id: string; back: string; startAt: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <form
      method="post"
      action={`/api/admin/appointments/${id}/cancel`}
      onSubmit={(e) => {
        const ok = window.confirm(`Cancel the booking on ${formatTime(startAt)}?\n\nThis cancels it in Cal.com and can't be undone.`);
        if (!ok) e.preventDefault();
        else setBusy(true);
      }}
    >
      <input type="hidden" name="back" value={back} />
      <button type="submit" className="cancel-booking" disabled={busy}>
        {busy ? 'Cancelling…' : 'Cancel booking'}
      </button>
    </form>
  );
}

const NOTICES: Record<string, { text: string; ok: boolean }> = {
  ok: { text: 'Booking cancelled in Cal.com and here.', ok: true },
  not_found: { text: 'That appointment no longer exists.', ok: false },
  not_cancellable: { text: 'Only upcoming booked appointments can be cancelled.', ok: false },
  cal_failed: { text: 'Cal.com did not cancel the booking. Nothing was changed. Try again, or cancel it in Cal.com.', ok: false },
  not_saved: { text: 'Cancelled in Cal.com, but not saved here. Press Cancel booking again to finish.', ok: false },
  error: { text: 'Could not cancel the booking. Check the server logs.', ok: false }
};

/** Result of the last Cancel booking click (`?cancel=` in the URL). */
export function CancelNotice({ code }: { code?: string }) {
  const notice = code ? NOTICES[code] : undefined;
  if (!notice) return null;
  return (
    <div
      className="card"
      role="status"
      style={{
        marginBottom: 16,
        borderColor: notice.ok ? 'var(--accent)' : 'var(--danger)',
        color: notice.ok ? undefined : 'var(--danger)'
      }}
    >
      {notice.text}
    </div>
  );
}

'use client';

import { useEffect, useState } from 'react';
import { formatTime } from '@/lib/formatTime';

// The server doesn't know the viewer's time zone (on Vercel it runs in UTC), so it
// renders UTC with a label, and the browser replaces that with local time.

/** A timestamp in the viewer's time zone. Hover shows the UTC time. */
export function LocalTime({ iso }: { iso: string | null | undefined }) {
  const [local, setLocal] = useState<string | null>(null);
  useEffect(() => setLocal(iso ? formatTime(iso) : null), [iso]);
  if (!iso) return <>—</>;
  const utc = `${formatTime(iso, 'UTC')} UTC`;
  return (
    <time dateTime={iso} title={utc}>
      {local ?? utc}
    </time>
  );
}

/** Names the time zone the admin pages are using. */
export function TimeZoneNote() {
  const [zone, setZone] = useState('UTC');
  useEffect(() => setZone(Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'), []);
  return <>Times: {zone.replace(/_/g, ' ')}</>;
}

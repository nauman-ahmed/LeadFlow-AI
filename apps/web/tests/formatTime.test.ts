import { describe, expect, it } from 'vitest';
import { formatTime } from '@/lib/formatTime';

// Newer Node versions put a narrow no-break space before AM/PM.
const plain = (s: string) => s.replace(/ /g, ' ');

describe('formatTime', () => {
  it('shows the same moment in the requested time zone, in winter and summer', () => {
    expect(plain(formatTime('2026-12-16T13:00:00+00:00', 'UTC'))).toBe('Dec 16, 2026, 1:00 PM');
    expect(plain(formatTime('2026-12-16T13:00:00+00:00', 'Europe/Berlin'))).toBe('Dec 16, 2026, 2:00 PM');
    expect(plain(formatTime('2026-07-16T13:00:00+00:00', 'Europe/Berlin'))).toBe('Jul 16, 2026, 3:00 PM');
  });

  it('moves to the next day when the local date differs', () => {
    expect(plain(formatTime('2026-12-14T23:30:00Z', 'Europe/Berlin'))).toBe('Dec 15, 2026, 12:30 AM');
  });
});

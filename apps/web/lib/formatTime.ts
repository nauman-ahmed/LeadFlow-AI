/** Date and time for the admin, e.g. "Dec 16, 2026, 2:00 PM". No timeZone means the runtime's own. */
export function formatTime(iso: string, timeZone?: string): string {
  return new Date(iso).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone });
}

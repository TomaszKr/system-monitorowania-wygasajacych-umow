/** Date helpers operating on ISO calendar dates (YYYY-MM-DD) to avoid time zone drift. */

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function isIsoDate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/** Today's date in the given IANA time zone, as YYYY-MM-DD. */
export function todayIso(timeZone = 'UTC', now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  return parts; // en-CA yields YYYY-MM-DD
}

/** Whole days from `from` to `to` (negative when `to` is earlier). */
export function daysBetween(from: string, to: string): number {
  const [fy, fm, fd] = from.split('-').map(Number);
  const [ty, tm, td] = to.split('-').map(Number);
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86_400_000);
}

export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/**
 * Picks the most urgent threshold that has been reached: the smallest threshold T with daysLeft <= T.
 * Returns null when the contract is already expired or no threshold has been reached yet.
 * Using "<=" (not "==") means an alert is still sent after a missed cron day.
 */
export function pickThreshold(daysLeft: number, thresholds: number[]): number | null {
  if (daysLeft < 0) return null;
  const reached = thresholds.filter((t) => daysLeft <= t);
  return reached.length ? Math.min(...reached) : null;
}

export type ContractStatus = 'expired' | 'critical' | 'warning' | 'active';

/** critical: <= 7 days, warning: <= 30 days. */
export function contractStatus(daysLeft: number): ContractStatus {
  if (daysLeft < 0) return 'expired';
  if (daysLeft <= 7) return 'critical';
  if (daysLeft <= 30) return 'warning';
  return 'active';
}

/**
 * Calendar-date helpers. The game day is the America/New_York date; every
 * route uses these instead of re-deriving it, so cron timing (UTC) can't
 * drift from the player's day.
 */

/** YYYY-MM-DD in America/New_York for the given instant (default: now). */
export function etDate(at: Date = new Date()): string {
  return at.toLocaleDateString("en-CA", { timeZone: "America/New_York" });
}

/** Today's game date. */
export function todayET(): string {
  return etDate();
}

/** YYYY-MM-DD `offset` days after `base` (pure calendar math, no time zone). */
export function addDays(base: string, offset: number): string {
  const d = new Date(base + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
}

/** Whole days from `a` to `b` (positive when b is later). */
export function daysBetween(a: string, b: string): number {
  return Math.round(
    (Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86_400_000
  );
}

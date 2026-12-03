/**
 * Pure round-picking logic for the automatic queue. No I/O, so the rules
 * that keep the game varied are unit-tested rather than living in anyone's
 * head:
 *
 *  - borough mix across all five boroughs (TARGET_MIX), and no neighborhood
 *    hogging the window,
 *  - no building repeated within BUILDING_COOLDOWN_DAYS,
 *  - beds and rent band varied day to day,
 *  - wild cards (luxury / oddity / unique location) only on Wednesdays, with
 *    an everyday listing as the Wednesday fallback.
 */
import { canonicalNeighborhood, boroughOf } from "@/lib/neighborhood-canon";
import { daysBetween } from "@/lib/dates";
import { isWildcard, isWildcardDay } from "@/lib/category";

export const QUEUE_TARGET_DAYS = 30;
export const ALERT_BELOW_DAYS = 14;
export const BUILDING_COOLDOWN_DAYS = 30;
/** The automatic queue only uses listings with a real gallery. */
export const MIN_QUEUE_PHOTOS = 5;

/**
 * Share of rounds per borough. Part of the game is learning what rent looks
 * like across the city, not just north Brooklyn. A borough with no supply
 * (Staten Island today) simply cedes its days to the others.
 */
export const TARGET_MIX: Record<string, number> = {
  Brooklyn: 0.35,
  Manhattan: 0.2,
  Queens: 0.2,
  Bronx: 0.2,
  "Staten Island": 0.05,
};
export const OTHER = "Other";
export const OTHER_SHARE = 1 - Object.values(TARGET_MIX).reduce((a, b) => a + b, 0);

export interface Candidate {
  id: string;
  neighborhood: string;
  beds: number;
  actual_rent: number;
  building_key: string | null;
  /** ISO timestamp; older first breaks ties so nothing waits forever. */
  created_at: string;
  /** Migration 0013; missing means everyday. */
  category?: string | null;
}

/** Listings allowed on `date`: wild cards on Wednesdays, everyday otherwise. */
export function eligibleFor<T extends Candidate>(date: string, candidates: T[]): T[] {
  const wildDay = isWildcardDay(date);
  const matching = candidates.filter((c) => isWildcard(c.category) === wildDay);
  if (matching.length > 0 || !wildDay) return matching;
  return candidates.filter((c) => !isWildcard(c.category)); // no wild card ready
}

/** A round already live or scheduled (inside the look-back/ahead window). */
export interface PlacedRound {
  date: string;
  neighborhood: string;
  beds: number;
  actual_rent: number;
  building_key: string | null;
}

export function mixBucket(neighborhood: string): string {
  const b = boroughOf(neighborhood);
  return b && b in TARGET_MIX ? b : OTHER;
}

function hood(neighborhood: string): string {
  return canonicalNeighborhood(neighborhood) ?? neighborhood;
}

export function rentBand(rent: number): number {
  if (rent < 2500) return 0;
  if (rent < 3500) return 1;
  if (rent < 5000) return 2;
  return 3;
}

function share(bucket: string): number {
  return bucket === OTHER ? OTHER_SHARE : TARGET_MIX[bucket];
}

/** A building can't run again within the cooldown, before or after. */
export function buildingBlocked(
  candidate: Candidate,
  date: string,
  placed: PlacedRound[]
): boolean {
  if (!candidate.building_key) return false;
  return placed.some(
    (r) =>
      r.building_key === candidate.building_key &&
      Math.abs(daysBetween(r.date, date)) < BUILDING_COOLDOWN_DAYS
  );
}

/**
 * Best candidate for `date`, given what is already placed around it.
 * Returns null when nothing is eligible (every building is cooling down).
 */
export function pickForDate(
  date: string,
  candidates: Candidate[],
  placed: PlacedRound[]
): Candidate | null {
  // Mix is measured over the rounds within the cooldown window either side.
  const window = placed.filter((r) => Math.abs(daysBetween(r.date, date)) < BUILDING_COOLDOWN_DAYS);
  const total = window.length + 1;
  const counts = new Map<string, number>();
  const hoodCounts = new Map<string, number>();
  for (const r of window) {
    const b = mixBucket(r.neighborhood);
    counts.set(b, (counts.get(b) ?? 0) + 1);
    hoodCounts.set(hood(r.neighborhood), (hoodCounts.get(hood(r.neighborhood)) ?? 0) + 1);
  }
  const prev = placed
    .filter((r) => r.date < date)
    .sort((a, b) => (a.date < b.date ? 1 : -1))[0];

  let best: { c: Candidate; score: number } | null = null;
  for (const c of eligibleFor(date, candidates)) {
    if (buildingBlocked(c, date, placed)) continue;
    const bucket = mixBucket(c.neighborhood);
    // How far this bucket is below its target share if we pick c.
    const deficit = share(bucket) * total - (counts.get(bucket) ?? 0);
    let score = deficit * 10;
    // Spread neighborhoods within a borough.
    score -= 2 * (hoodCounts.get(hood(c.neighborhood)) ?? 0);
    if (prev) {
      if (prev.beds !== c.beds) score += 2;
      if (rentBand(prev.actual_rent) !== rentBand(c.actual_rent)) score += 2;
      if (mixBucket(prev.neighborhood) === bucket) score -= 2;
      if (hood(prev.neighborhood) === hood(c.neighborhood)) score -= 4;
    }
    if (
      !best ||
      score > best.score ||
      (score === best.score &&
        (c.created_at < best.c.created_at ||
          (c.created_at === best.c.created_at && c.id < best.c.id)))
    ) {
      best = { c, score };
    }
  }
  return best?.c ?? null;
}

/**
 * Fill `dates` in order. Used by tests and as a dry run; the live refill
 * calls pickForDate one date at a time so it can skip a listing whose photos
 * fail to re-host.
 */
export function planQueue(
  dates: string[],
  candidates: Candidate[],
  placed: PlacedRound[]
): { date: string; listing: Candidate }[] {
  const pool = [...candidates];
  const allPlaced = [...placed];
  const out: { date: string; listing: Candidate }[] = [];
  for (const date of dates) {
    const pick = pickForDate(date, pool, allPlaced);
    if (!pick) continue;
    out.push({ date, listing: pick });
    pool.splice(pool.indexOf(pick), 1);
    allPlaced.push({ date, ...pick });
  }
  return out;
}

/**
 * Days of rounds on hand: consecutive dates from `today` that already have a
 * round (live or scheduled). A gap ends the count.
 */
export function daysQueued(today: string, takenDates: Iterable<string>, addDaysFn: (d: string, n: number) => string): number {
  const taken = new Set(takenDates);
  let n = 0;
  while (taken.has(addDaysFn(today, n))) n++;
  return n;
}

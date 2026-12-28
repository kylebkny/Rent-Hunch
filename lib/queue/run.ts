import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays, todayET } from "@/lib/dates";
import { rehostForQueue } from "@/lib/queue/photos";
import { sendAlertEmail } from "@/lib/alerts";
import { isWildcard, isWildcardDay } from "@/lib/category";
import { recheckPool, recheckSchedule, verifyOffMarket, type Verifiable } from "@/lib/queue/verify";
import { locationRepair } from "@/lib/exr/location";
import { fetchAll } from "@/lib/supabase/fetch-all";
import {
  ALERT_BELOW_DAYS,
  BUILDING_COOLDOWN_DAYS,
  MIN_QUEUE_PHOTOS,
  QUEUE_TARGET_DAYS,
  daysQueued,
  pickForDate,
  type Candidate,
  type PlacedRound,
} from "@/lib/queue/picker";

type Admin = SupabaseClient;

/** Sources whose off-market listings may be vetted automatically. */
const AUTO_VET_SOURCES = ["exr", "exr_archive"];

export const ATTENTION = {
  missingPhoto: "missing_photo",
  missingRent: "missing_rent",
  missingBrokerage: "missing_brokerage",
  photoUnreachable: "photo_unreachable",
  fewPhotos: "few_photos",
} as const;

interface ListingRow {
  id: string;
  neighborhood: string;
  beds: number;
  actual_rent: number;
  building_key: string | null;
  created_at: string;
  photos: string[] | null;
  source: string;
  review_status: string;
  is_off_market: boolean;
  listing_brokerage: string | null;
  needs_attention: string[] | null;
}

function one<T>(v: T | T[] | null | undefined): T | null {
  return Array.isArray(v) ? v[0] ?? null : v ?? null;
}

/**
 * Recompute needs_attention flags and auto-vet complete, off-market EXR
 * listings so no one has to click "Approve" for the queue to fill.
 * photo_unreachable is sticky: it is set when re-hosting fails and cleared
 * when an admin edits the photos.
 */
async function maintainListings(admin: Admin): Promise<{ vetted: number; flagged: number }> {
  const rows = await fetchAll<ListingRow>((from, to) =>
    admin
      .from("listings")
      .select(
        "id, neighborhood, beds, actual_rent, building_key, created_at, photos, source, review_status, is_off_market, listing_brokerage, needs_attention"
      )
      .eq("status", "active")
      .is("removed_at", null)
      .order("id")
      .range(from, to)
  );

  const toVet: string[] = [];
  // Batch flag updates by identical flag set: a first run can touch hundreds
  // of photo-less EXR drafts.
  const byFlags = new Map<string, string[]>();
  let flagged = 0;
  for (const r of rows) {
    const photos = Array.isArray(r.photos) ? r.photos : [];
    const existing = r.needs_attention ?? [];
    const flags: string[] = [];
    if (photos.length === 0) flags.push(ATTENTION.missingPhoto);
    else if (photos.length < MIN_QUEUE_PHOTOS) flags.push(ATTENTION.fewPhotos);
    if (!(r.actual_rent > 0)) flags.push(ATTENTION.missingRent);
    if (!r.listing_brokerage) flags.push(ATTENTION.missingBrokerage);
    if (existing.includes(ATTENTION.photoUnreachable)) flags.push(ATTENTION.photoUnreachable);
    if (flags.length > 0) flagged++;

    const changed =
      flags.length !== existing.length || flags.some((f) => !existing.includes(f));
    if (changed) {
      const k = flags.join(",");
      byFlags.set(k, [...(byFlags.get(k) ?? []), r.id]);
    }

    if (
      flags.every((f) => f === ATTENTION.fewPhotos) &&
      r.review_status === "draft" &&
      r.is_off_market &&
      AUTO_VET_SOURCES.includes(r.source)
    ) {
      toVet.push(r.id);
    }
  }

  for (const [k, ids] of byFlags) {
    const flags = k ? k.split(",") : [];
    for (let i = 0; i < ids.length; i += 200) {
      await admin.from("listings").update({ needs_attention: flags }).in("id", ids.slice(i, i + 200));
    }
  }

  if (toVet.length > 0) {
    await admin.from("listings").update({ review_status: "ready" }).in("id", toVet);
  }
  return { vetted: toVet.length, flagged };
}

/**
 * Correct EXR listings saved under the wrong borough (see lib/exr/location).
 * Covers used and scheduled listings too, so live and queued rounds are fixed.
 */
async function repairLocations(admin: Admin): Promise<number> {
  const rows = await fetchAll<{
    id: string; neighborhood: string; city: string | null; transit: string | null; exr_listing_url: string | null;
  }>((from, to) =>
    admin
      .from("listings")
      .select("id, neighborhood, city, transit, exr_listing_url")
      .in("source", AUTO_VET_SOURCES)
      .not("exr_listing_url", "is", null)
      .order("id")
      .range(from, to)
  );
  let repaired = 0;
  for (const row of rows) {
    const fix = locationRepair(row);
    if (!fix) continue;
    const { error } = await admin.from("listings").update(fix).eq("id", row.id);
    if (error) console.error("[queue] location repair failed", row.id, error.message);
    else {
      console.log("[queue] location repaired", row.id, `${row.neighborhood} -> ${fix.neighborhood}`);
      repaired++;
    }
  }
  return repaired;
}

/** Rounds live or scheduled from BUILDING_COOLDOWN_DAYS ago onward. */
async function loadPlaced(admin: Admin, today: string): Promise<{ placed: PlacedRound[]; taken: Set<string> }> {
  const since = addDays(today, -BUILDING_COOLDOWN_DAYS);
  const cols = "neighborhood, beds, actual_rent, building_key";
  const [{ data: live }, { data: scheduled }] = await Promise.all([
    admin.from("daily_challenges").select(`challenge_date, listings(${cols})`).gte("challenge_date", since),
    admin.from("scheduled_challenges").select(`challenge_date, listings(${cols})`).gte("challenge_date", since),
  ]);

  const placed: PlacedRound[] = [];
  const taken = new Set<string>();
  for (const row of [...(live ?? []), ...(scheduled ?? [])]) {
    const l = one(row.listings as unknown as Omit<PlacedRound, "date"> | Omit<PlacedRound, "date">[]);
    if (row.challenge_date >= today) taken.add(row.challenge_date);
    if (l) placed.push({ date: row.challenge_date, ...l });
  }
  return { placed, taken };
}

type PoolRow = Candidate & Verifiable & { photos: string[] };

/** Unreadable EXR pages in a row before we assume the site is down. */
const MAX_UNREADABLE = 3;

/**
 * Featurable listings the automatic queue may use. `minPhotos` is
 * MIN_QUEUE_PHOTOS normally; the rollover's last resort passes 1 so a day is
 * never left without a round.
 */
export async function loadCandidates(
  admin: Admin,
  minPhotos = MIN_QUEUE_PHOTOS
): Promise<PoolRow[]> {
  const data = await fetchAll<ListingRow & Verifiable & { photos: string[] }>((from, to) =>
    admin
      .from("featurable_listings")
      .select("id, neighborhood, beds, actual_rent, building_key, created_at, photos, needs_attention, category, source, exr_listing_url, permission_received, rent_kind")
      .order("id")
      .range(from, to)
  );
  // A listing already holding a future date stays status=active until its
  // day comes; without this it could be scheduled twice.
  const scheduled = await fetchAll<{ listing_id: string }>((from, to) =>
    admin.from("scheduled_challenges").select("listing_id").order("listing_id").range(from, to)
  );
  const taken = new Set(scheduled.map((r) => r.listing_id));
  return data
    .filter((r) => !taken.has(r.id))
    .filter((r) => !(r.needs_attention ?? []).includes(ATTENTION.photoUnreachable))
    .map((r) => ({
      id: r.id,
      neighborhood: r.neighborhood,
      beds: r.beds,
      actual_rent: r.actual_rent,
      building_key: r.building_key,
      created_at: r.created_at,
      category: (r as { category?: string | null }).category ?? "everyday",
      photos: Array.isArray(r.photos) ? r.photos : [],
      source: r.source,
      exr_listing_url: r.exr_listing_url,
      permission_received: r.permission_received,
      rent_kind: r.rent_kind,
    }))
    .filter((r) => r.photos.length >= minPhotos);
}

/**
 * Make a candidate ready to publish: copy its photos into our bucket. On
 * failure the listing is flagged and must be skipped.
 */
async function preparePhotos(
  admin: Admin,
  c: { id: string; photos: string[] },
  minPhotos: number
): Promise<boolean> {
  const hosted = await rehostForQueue(admin, c.photos);
  if (hosted.length > 0 && hosted.length < minPhotos) {
    // Some photos were dead links; what's left is too thin for the queue.
    await admin
      .from("listings")
      .update({ photos: hosted, needs_attention: [ATTENTION.fewPhotos] })
      .eq("id", c.id);
    return false;
  }
  if (hosted.length === 0) {
    await admin
      .from("listings")
      .update({ needs_attention: [ATTENTION.photoUnreachable] })
      .eq("id", c.id);
    return false;
  }
  if (hosted.join("\n") !== c.photos.join("\n")) {
    await admin.from("listings").update({ photos: hosted }).eq("id", c.id);
  }
  return true;
}

/**
 * Pick, prepare and reserve one listing for `date`. Shared by the refill and
 * by the daily rollover's last-resort path. Returns the listing id, or null
 * when nothing eligible remains.
 */
export async function placeOne(
  admin: Admin,
  date: string,
  pool: PoolRow[],
  placed: PlacedRound[],
  table: "scheduled_challenges" | "none",
  minPhotos = MIN_QUEUE_PHOTOS
): Promise<string | null> {
  let unreadable = 0;
  while (pool.length > 0) {
    const pick = pickForDate(date, pool, placed);
    if (!pick) return null;
    pool.splice(pool.indexOf(pick as PoolRow), 1);
    const full = pick as PoolRow;
    // Never publish a unit EXR still advertises; also picks up the advertised rent.
    const verdict = await verifyOffMarket(admin, full);
    if (verdict === "unknown" && ++unreadable >= MAX_UNREADABLE) {
      console.error("[queue] EXR pages unreadable; stopping", date);
      return null;
    }
    if (verdict !== "ok") continue;
    unreadable = 0;
    if (!(await preparePhotos(admin, full, minPhotos))) continue;

    if (table === "scheduled_challenges") {
      const { error } = await admin
        .from("scheduled_challenges")
        .insert({ challenge_date: date, listing_id: pick.id });
      if (error) {
        // Trigger refusal (rules) or a race on the date — skip this listing.
        console.error("[queue] could not schedule", date, pick.id, error.message);
        if (error.code === "23505") return null; // date already taken
        continue;
      }
    }
    await admin.from("listings").update({ status: "used" }).eq("id", pick.id);
    placed.push({ date, ...full });
    return pick.id;
  }
  return null;
}

export interface QueueHealth {
  today: string;
  days_queued: number;
  featurable: number;
  attention: Record<string, number>;
  /** Wild cards (luxury / oddity / location) ready to queue. */
  wildcards_ready: number;
  /** Wednesdays in the next ALERT_BELOW_DAYS days running an everyday listing. */
  wednesdays_without_wildcard: string[];
}

export async function queueHealth(admin: Admin, today = todayET()): Promise<QueueHealth> {
  const horizon = addDays(today, ALERT_BELOW_DAYS);
  const [{ taken }, pool, flagged, upcoming] = await Promise.all([
    loadPlaced(admin, today),
    loadCandidates(admin),
    fetchAll<{ needs_attention: string[] | null }>((from, to) =>
      admin
        .from("listings")
        .select("needs_attention")
        .eq("status", "active")
        .is("removed_at", null)
        .neq("needs_attention", "{}")
        .order("id")
        .range(from, to)
    ),
    Promise.all([
      admin.from("daily_challenges").select("challenge_date, listings(category)").gte("challenge_date", today).lte("challenge_date", horizon),
      admin.from("scheduled_challenges").select("challenge_date, listings(category)").gte("challenge_date", today).lte("challenge_date", horizon),
    ]),
  ]);
  const attention: Record<string, number> = {};
  for (const r of flagged) {
    for (const f of r.needs_attention ?? []) attention[f] = (attention[f] ?? 0) + 1;
  }
  const wednesdays_without_wildcard: string[] = [];
  for (const { data } of upcoming) {
    for (const row of data ?? []) {
      const l = one(row.listings as unknown as { category: string | null } | { category: string | null }[]);
      if (isWildcardDay(row.challenge_date) && !isWildcard(l?.category)) {
        wednesdays_without_wildcard.push(row.challenge_date);
      }
    }
  }
  return {
    today,
    days_queued: daysQueued(today, taken, addDays),
    // Unscheduled listings the queue could still use (5+ photos).
    featurable: pool.length,
    attention,
    wildcards_ready: pool.filter((c) => isWildcard(c.category)).length,
    wednesdays_without_wildcard: wednesdays_without_wildcard.sort(),
  };
}

export interface RefillResult extends QueueHealth {
  filled: number;
  vetted: number;
  /** Listings whose borough was corrected from their EXR link. */
  relocated: number;
  /** Scheduled rounds removed because EXR still advertises the unit. */
  pulled: number;
  alerted: boolean;
  stopped_early: boolean;
}

/**
 * Keep rounds scheduled for every date from today through
 * today + QUEUE_TARGET_DAYS. Idempotent: dates that already have a round are
 * left alone. Emails ALERT_EMAIL (once per day) when fewer than
 * ALERT_BELOW_DAYS consecutive days are covered afterwards.
 */
export async function refillQueue(
  admin: Admin,
  opts: { budgetMs?: number; today?: string } = {}
): Promise<RefillResult> {
  const started = Date.now();
  const budget = opts.budgetMs ?? 240_000;
  const today = opts.today ?? todayET();

  const relocated = await repairLocations(admin);
  const { vetted } = await maintainListings(admin);
  const pulled = await recheckSchedule(admin, today);
  const { placed, taken } = await loadPlaced(admin, today);
  const pool = await loadCandidates(admin);

  let filled = 0;
  let stoppedEarly = false;
  for (let i = 0; i <= QUEUE_TARGET_DAYS; i++) {
    const date = addDays(today, i);
    if (taken.has(date)) continue;
    if (Date.now() - started > budget) {
      stoppedEarly = true;
      break;
    }
    const id = await placeOne(admin, date, pool, placed, "scheduled_challenges");
    if (!id) break; // pool exhausted (or every building cooling down)
    taken.add(date);
    filled++;
  }

  if (Date.now() - started < budget - 60_000) await recheckPool(admin, today);

  const health = await queueHealth(admin, today);
  let alerted = false;
  if (health.days_queued < ALERT_BELOW_DAYS || health.wednesdays_without_wildcard.length > 0) {
    alerted = await alertLowQueue(admin, health);
  }
  return { ...health, filled, vetted, relocated, pulled, alerted, stopped_early: stoppedEarly };
}

async function alertLowQueue(admin: Admin, h: QueueHealth): Promise<boolean> {
  // One email per day: the insert is the lock.
  const { error } = await admin
    .from("queue_alerts")
    .insert({ alert_date: h.today, days_queued: h.days_queued });
  if (error) return false; // already sent today (or table missing)

  const attention = Object.entries(h.attention)
    .map(([k, v]) => `  ${k.replace(/_/g, " ")}: ${v}`)
    .join("\n");
  const low = h.days_queued < ALERT_BELOW_DAYS;
  const wed = h.wednesdays_without_wildcard;
  const sent = await sendAlertEmail(
    low
      ? `What's the Rent: ${h.days_queued} days of rounds left`
      : `What's the Rent: no wild card for ${wed.join(", ")}`,
    [
      low
        ? `Only ${h.days_queued} consecutive days of rounds are queued (alert threshold: ${ALERT_BELOW_DAYS}).`
        : `The queue is healthy (${h.days_queued} days).`,
      wed.length > 0
        ? `Wednesday ${wed.join(", ")} will run an everyday listing: no wild card (luxury / oddity / unique location) was ready. Tag one in the admin, then remove that date's round and Refill now.`
        : ``,
      ``,
      `Listings ready to queue: ${h.featurable} (wild cards: ${h.wildcards_ready})`,
      attention ? `Listings held back:\n${attention}` : `No listings are held back.`,
      ``,
      `The queue refills itself daily from leased EXR listings. To add more now:`,
      `https://game.resios.co/admin`,
    ].join("\n")
  );
  if (!sent) {
    // Let a later run (or "Refill now") try again today.
    await admin.from("queue_alerts").delete().eq("alert_date", h.today);
  }
  return sent;
}

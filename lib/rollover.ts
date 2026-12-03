import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays } from "@/lib/dates";
import { BUILDING_COOLDOWN_DAYS, type Candidate, type PlacedRound } from "@/lib/queue/picker";
import { placeOne } from "@/lib/queue/run";

export interface RolloverResult {
  challenge_id: string;
  edition: number;
  listing_id: string;
  created: boolean;
}

/**
 * Make sure `date` has a daily challenge. Uses the scheduled round when one
 * exists, otherwise picks one on the spot (same rules as the queue).
 * Idempotent and race-safe: a concurrent insert for the same date loses on
 * the unique constraint and returns the winner's row.
 */
export async function ensureChallengeFor(
  admin: SupabaseClient,
  date: string
): Promise<RolloverResult | null> {
  const existing = await findChallenge(admin, date);
  if (existing) return { ...existing, created: false };

  const { data: scheduled } = await admin
    .from("scheduled_challenges")
    .select("listing_id")
    .eq("challenge_date", date)
    .maybeSingle();

  let listingId: string | null = scheduled?.listing_id ?? null;
  if (!listingId) {
    listingId = await pickNow(admin, date);
    if (!listingId) return null;
  }

  const { data: inserted, error } = await admin
    .from("daily_challenges")
    .insert({ listing_id: listingId, challenge_date: date })
    .select("id, edition")
    .single();

  if (error || !inserted) {
    const raced = await findChallenge(admin, date);
    if (raced) return { ...raced, created: false };
    console.error("[rollover] could not create challenge", date, error?.message);
    return null;
  }

  await admin.from("listings").update({ status: "used" }).eq("id", listingId);
  if (scheduled) await admin.from("scheduled_challenges").delete().eq("challenge_date", date);
  return { challenge_id: inserted.id, edition: inserted.edition, listing_id: listingId, created: true };
}

async function findChallenge(admin: SupabaseClient, date: string) {
  const { data } = await admin
    .from("daily_challenges")
    .select("id, edition, listing_id")
    .eq("challenge_date", date)
    .maybeSingle();
  return data ? { challenge_id: data.id, edition: data.edition, listing_id: data.listing_id } : null;
}

/** Last resort when nothing was scheduled: pick with the queue's rules. */
async function pickNow(admin: SupabaseClient, date: string): Promise<string | null> {
  const { data: recent } = await admin
    .from("daily_challenges")
    .select("challenge_date, listings(neighborhood, beds, actual_rent, building_key)")
    .gte("challenge_date", addDays(date, -BUILDING_COOLDOWN_DAYS));
  const placed: PlacedRound[] = [];
  for (const r of recent ?? []) {
    const l = Array.isArray(r.listings) ? r.listings[0] : r.listings;
    if (l) placed.push({ date: r.challenge_date, ...(l as Omit<PlacedRound, "date">) });
  }
  const { data: pool } = await admin
    .from("featurable_listings")
    .select("id, neighborhood, beds, actual_rent, building_key, created_at, photos");
  const candidates = ((pool ?? []) as (Candidate & { photos: string[] })[]).map((p) => ({
    ...p,
    photos: Array.isArray(p.photos) ? p.photos : [],
  }));
  return placeOne(admin, date, candidates, placed, "none");
}

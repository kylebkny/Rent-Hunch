import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchListingPage } from "@/lib/exr/scraper";
import { decide, rotate } from "@/lib/exr/page";
import { mapWithConcurrency } from "@/lib/concurrency";
import { fetchAll } from "@/lib/supabase/fetch-all";

const EXR_SOURCES = ["exr", "exr_archive"];
const CONCURRENCY = 5;
/** Pool listings re-checked per night, on top of every scheduled round. */
const POOL_CHECKS_PER_NIGHT = 100;

export const VERIFY_COLUMNS = "id, source, exr_listing_url, permission_received, actual_rent, rent_kind";

export interface Verifiable {
  id: string;
  source: string;
  exr_listing_url: string | null;
  permission_received: boolean | null;
  actual_rent: number;
  rent_kind: string | null;
}

/**
 * Open the listing's EXR page and confirm it says "No Longer Available".
 * Saves the outcome (advertised rent, or back to on-market). Listings from
 * elsewhere, or with the broker's permission on file, need no check.
 */
export async function verifyOffMarket(
  admin: SupabaseClient,
  row: Verifiable
): Promise<"ok" | "reject" | "unknown"> {
  if (!EXR_SOURCES.includes(row.source) || !row.exr_listing_url || row.permission_received) return "ok";
  const page = await fetchListingPage(row.exr_listing_url);
  const { verdict, update } = decide(row, page);
  if (verdict !== "ok") console.log("[verify]", row.id, page.availability);
  if (Object.keys(update).length > 0) {
    const { error } = await admin.from("listings").update(update).eq("id", row.id);
    if (error) {
      console.error("[verify] update failed", row.id, error.message);
      return "unknown";
    }
    if (update.actual_rent) row.actual_rent = update.actual_rent;
  }
  return verdict;
}

/**
 * Re-check every scheduled round and pull any unit that is back on the
 * market. A page we can't read leaves its round in place for the next night.
 */
export async function recheckSchedule(admin: SupabaseClient, today: string): Promise<number> {
  const { data } = await admin
    .from("scheduled_challenges")
    .select(`challenge_date, listing_id, listings(${VERIFY_COLUMNS})`)
    .gte("challenge_date", today)
    .order("challenge_date");
  let pulled = 0;
  await mapWithConcurrency(data ?? [], CONCURRENCY, async (s) => {
    const l = (Array.isArray(s.listings) ? s.listings[0] : s.listings) as Verifiable | null;
    if (!l || (await verifyOffMarket(admin, l)) !== "reject") return;
    const { error } = await admin
      .from("scheduled_challenges")
      .delete()
      .eq("challenge_date", s.challenge_date)
      .eq("listing_id", s.listing_id);
    if (error) {
      console.error("[verify] could not unschedule", s.challenge_date, error.message);
      return;
    }
    await admin.from("listings").update({ status: "active" }).eq("id", s.listing_id);
    pulled++;
  });
  return pulled;
}

/** Work through the rest of the pool a slice a night (Free Play draws on it). */
export async function recheckPool(admin: SupabaseClient, today: string): Promise<number> {
  const rows = await fetchAll<Verifiable>((from, to) =>
    admin
      .from("listings")
      .select(VERIFY_COLUMNS)
      .in("source", EXR_SOURCES)
      .eq("status", "active")
      .eq("is_off_market", true)
      .is("removed_at", null)
      .order("id")
      .range(from, to)
  );
  const day = Math.floor(Date.parse(`${today}T00:00:00Z`) / 86_400_000);
  let rejected = 0;
  await mapWithConcurrency(rotate(rows, POOL_CHECKS_PER_NIGHT, day), CONCURRENCY, async (r) => {
    if ((await verifyOffMarket(admin, r)) === "reject") rejected++;
  });
  return rejected;
}

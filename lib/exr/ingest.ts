import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ExrListingRaw } from "@/lib/exr/scraper";
import { fetchListingPage } from "@/lib/exr/scraper";
import { decide } from "@/lib/exr/page";
import { withLinkLocation } from "@/lib/exr/location";
import { deriveTransit, KNOWN_NEIGHBORHOODS } from "@/lib/transit";
import { canonicalNeighborhood } from "@/lib/neighborhood-canon";
import { todayET } from "@/lib/dates";
import { lookupYearBuilt } from "@/lib/pluto";
import { mapWithConcurrency } from "@/lib/concurrency";
import { fetchAll, chunks } from "@/lib/supabase/fetch-all";

// PLUTO lookups run per newly-discovered listing during a sync — bound how
// many are in flight at once rather than firing the whole batch together.
const PLUTO_CONCURRENCY = 5;

// Listings that left the index and get their page opened per sync. The rest
// stay on-market (safe) and are picked up by later syncs.
const MAX_CONFIRM_PER_SYNC = 100;

const KNOWN = new Set(KNOWN_NEIGHBORHOODS.map((n) => n.toLowerCase()));
const ELIGIBLE_BOROUGHS = new Set(["brooklyn", "manhattan"]);
// Outside those boroughs, only neighborhoods the game is built around.
const ELIGIBLE_NEIGHBORHOODS = new Set(["Ridgewood"]);

export interface IngestResult {
  scraped: number;
  inserted: number;
  updated: number;
  markedOffMarket: number;
  skipped: number;
}

// We feature Brooklyn + Manhattan (the neighborhoods we have clue/transit
// data for). Other boroughs are scraped-but-skipped for now.
function isEligible(raw: ExrListingRaw): boolean {
  if (raw.borough && ELIGIBLE_BOROUGHS.has(raw.borough.toLowerCase())) return true;
  if (raw.neighborhood && KNOWN.has(raw.neighborhood.trim().toLowerCase())) return true;
  const canonical = canonicalNeighborhood(raw.neighborhood);
  if (canonical && ELIGIBLE_NEIGHBORHOODS.has(canonical)) return true;
  return false;
}

/** A scraped listing is usable only if it has the fields a puzzle needs. */
function isComplete(raw: ExrListingRaw): boolean {
  return (
    !!raw.neighborhood &&
    raw.beds !== null &&
    raw.baths !== null &&
    raw.rent !== null &&
    raw.rent > 0
  );
}

function toInsertRow(raw: ExrListingRaw) {
  const neighborhood = canonicalNeighborhood(raw.neighborhood) ?? raw.neighborhood!.trim();
  return {
    neighborhood,
    city: raw.borough?.trim() || "Brooklyn",
    beds: raw.beds!,
    // Half baths are preserved — the column is numeric(3,1). Snap to the
    // nearest 0.5 so odd scraped values (1.25) land on a real bath count.
    baths: Math.round(raw.baths! * 2) / 2,
    sqft: null,
    amenities: [],
    transit: deriveTransit(neighborhood),
    nearby: null,
    actual_rent: raw.rent!,
    photos: raw.photos, // EXR CDN URLs (hybrid); re-host at vet time if desired
    address: raw.address || null,
    // EXR doesn't scrape lat/lng, so PLUTO enrichment here runs address-only
    // — filled in just before insert, see below.
    year_built: null as number | null,
    source: "exr" as const,
    listing_brokerage: "EXR",
    review_status: "draft" as const,
    is_off_market: false,
    status: "active" as const,
    exr_listing_url: raw.exr_listing_url,
  };
}

/**
 * Reconcile a fresh scrape against the DB:
 *  - insert new listings as off-market=false drafts,
 *  - refresh rent/photos for existing (non-used) ones and mark them still
 *    on-market,
 *  - flip any previously-seen EXR listing that has left the index AND whose
 *    own page says "No Longer Available" to is_off_market=true — this is what
 *    makes it safe to feature, since we never publish a live asking price.
 */
export async function ingestScrapedListings(
  admin: SupabaseClient,
  scraped: ExrListingRaw[],
  seenUrls: string[]
): Promise<IngestResult> {
  const usable = scraped.map(withLinkLocation).filter((r) => isEligible(r) && isComplete(r));
  const skipped = scraped.length - usable.length;
  // Every URL the site showed this run — used for conservative off-market
  // detection (a listing is only "gone" when absent from the whole site).
  const seen = new Set(seenUrls);

  // Must see EVERY known row: a capped read here is what used to re-insert
  // the same unit on each sync once the table passed 1,000 EXR rows.
  const existingRows = await fetchAll<{ id: string; exr_listing_url: string | null; status: string; removed_at: string | null;
    is_off_market: boolean; actual_rent: number; rent_kind: string | null;
  }>(
    (from, to) =>
      admin
        .from("listings")
        .select("id, exr_listing_url, status, removed_at, is_off_market, actual_rent, rent_kind")
        .in("source", ["exr", "exr_archive"])
        .order("id")
        .range(from, to)
  );

  const existing = new Map<string, { id: string; status: string; removed: boolean }>();
  for (const row of existingRows ?? []) {
    if (row.exr_listing_url) {
      existing.set(row.exr_listing_url, { id: row.id, status: row.status, removed: !!row.removed_at });
    }
  }

  const toInsert: ReturnType<typeof toInsertRow>[] = [];
  const queued = new Set<string>();
  let updated = 0;

  for (const raw of usable) {
    const found = existing.get(raw.exr_listing_url);
    if (!found) {
      if (queued.has(raw.exr_listing_url)) continue; // same unit twice in one scrape
      queued.add(raw.exr_listing_url);
      toInsert.push(toInsertRow(raw));
    } else if (found.status !== "used" && !found.removed) {
      // (A taken-down unit is never refreshed: no photos come back.)
      // Refresh volatile fields; never wipe existing photos with an empty
      // set, and never touch a human's review_status.
      const update: Record<string, unknown> = { actual_rent: raw.rent!, is_off_market: false };
      if (raw.photos.length > 0) update.photos = raw.photos;
      if (raw.address) update.address = raw.address;
      await admin.from("listings").update(update).eq("id", found.id);
      updated++;
    }
  }

  // Enrich only the genuinely new rows — year_built doesn't change between
  // syncs, so there's no reason to re-look-up an existing listing every run.
  if (toInsert.length > 0) {
    await mapWithConcurrency(toInsert, PLUTO_CONCURRENCY, async (row) => {
      row.year_built = await lookupYearBuilt({ address: row.address, lat: null, lng: null });
    });
  }

  let inserted = 0;
  if (toInsert.length > 0) {
    // Belt and braces: the unique index on exr_listing_url (0012) makes a
    // duplicate impossible; ignoreDuplicates keeps one stray from failing
    // the whole batch.
    for (const batch of chunks(toInsert, 200)) {
      const { data, error } = await admin
        .from("listings")
        .upsert(batch, { onConflict: "exr_listing_url", ignoreDuplicates: true })
        .select("id");
      if (error) console.error("[exr/ingest] insert failed", error);
      else inserted += data?.length ?? 0;
    }
  }

  // Leaving the index is only a hint: we read a limited number of index
  // pages, so a unit can drop out of view while still advertised. Each one is
  // off-market only once its own page says "No Longer Available".
  const absent = existingRows.filter(
    (row) =>
      row.exr_listing_url && !seen.has(row.exr_listing_url) && row.status !== "used" && !row.removed_at && !row.is_off_market
  );
  // Random sample, so units that stay advertised don't block the others.
  const toConfirm = [...absent].sort(() => Math.random() - 0.5).slice(0, MAX_CONFIRM_PER_SYNC);

  let markedOffMarket = 0;
  await mapWithConcurrency(toConfirm, PLUTO_CONCURRENCY, async (row) => {
    const { verdict, update } = decide(row, await fetchListingPage(row.exr_listing_url as string));
    if (verdict !== "ok") return;
    const { error } = await admin
      .from("listings")
      // The day we confirmed it left the site is our best "leased" date.
      .update({ ...update, is_off_market: true, leased_at: todayET() })
      .eq("id", row.id);
    if (!error) markedOffMarket++;
  });

  return { scraped: scraped.length, inserted, updated, markedOffMarket, skipped };
}

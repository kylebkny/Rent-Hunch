import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin-auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { scrapeListingPhotos } from "@/lib/exr/scraper";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { MIN_QUEUE_PHOTOS } from "@/lib/queue/picker";

export const maxDuration = 60;

// How many listings to backfill photos for per click (fits the time budget).
const BATCH = 40;

/**
 * Backfill galleries for EXR listings (live sync or Leasing-OS archive) with
 * fewer than MIN_QUEUE_PHOTOS photos — no index scrape. A listing is only
 * updated when the page yields more photos than it already has.
 */
export async function POST() {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const admin = createAdminClient();

  const rows = await fetchAll<{ id: string; exr_listing_url: string | null; photos: unknown }>((from, to) =>
    admin
      .from("listings")
      .select("id, exr_listing_url, photos")
      .in("source", ["exr", "exr_archive"])
      .is("removed_at", null)
      .not("exr_listing_url", "is", null)
      .order("id")
      .range(from, to)
  );

  const have = new Map(rows.map((r) => [r.id, Array.isArray(r.photos) ? r.photos.length : 0]));
  const photoLess = rows.filter((r) => (have.get(r.id) ?? 0) < MIN_QUEUE_PHOTOS && r.exr_listing_url);
  const totalRemaining = photoLess.length;
  // Random sample, so pages that turn out to be gone don't block the rest
  // of the list on every click.
  const batch = [...photoLess].sort(() => Math.random() - 0.5).slice(0, BATCH);

  if (batch.length === 0) {
    return NextResponse.json({ ok: true, updated: 0, remaining: 0 });
  }

  const urlToId = new Map(batch.map((r) => [r.exr_listing_url as string, r.id]));
  const results = await scrapeListingPhotos(batch.map((r) => r.exr_listing_url as string));

  let updated = 0;
  for (const { url, photos } of results) {
    const id = urlToId.get(url);
    if (!id || photos.length <= (have.get(id) ?? 0)) continue;
    await admin.from("listings").update({ photos }).eq("id", id);
    updated++;
  }

  return NextResponse.json({ ok: true, updated, remaining: totalRemaining - updated });
}

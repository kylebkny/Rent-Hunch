import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin-auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { describeDbError } from "@/lib/db-error";
import { deleteOurPhotos } from "@/lib/queue/photos";

/**
 * One-click takedown (owner/broker request). Blanks the photos and the link
 * everywhere, pulls the listing from the queue and deletes our copies of the
 * photos. Guesses, scores and history are kept; past rounds show "Photo
 * removed at owner's request". exr_listing_url is kept only so the EXR sync
 * recognizes the unit and never re-imports it.
 */
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const { id } = await ctx.params;
  let reason = "Owner request";
  try {
    const body = (await request.json()) as { reason?: string };
    if (body.reason?.trim()) reason = body.reason.trim().slice(0, 200);
  } catch {
    // No body: default reason.
  }

  const admin = createAdminClient();
  const { data: listing } = await admin
    .from("listings")
    .select("photos, removed_at")
    .eq("id", id)
    .maybeSingle();
  if (!listing) return NextResponse.json({ error: "Listing not found" }, { status: 404 });
  if (listing.removed_at) return NextResponse.json({ ok: true, already: true });

  const { error } = await admin
    .from("listings")
    .update({
      removed_at: new Date().toISOString(),
      removal_reason: reason,
      photos: [],
      listing_url: null,
      needs_attention: [],
    })
    .eq("id", id);
  if (error) {
    return NextResponse.json({ error: describeDbError(error, "Could not take down listing") }, { status: 500 });
  }

  const { data: unscheduled } = await admin
    .from("scheduled_challenges")
    .delete()
    .eq("listing_id", id)
    .select("challenge_date");

  await deleteOurPhotos(admin, Array.isArray(listing.photos) ? (listing.photos as string[]) : []);

  return NextResponse.json({
    ok: true,
    unscheduled: (unscheduled ?? []).map((r) => r.challenge_date),
  });
}

import { NextResponse } from "next/server";
import { todayET } from "@/lib/dates";
import { isAdmin } from "@/lib/admin-auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatBedsBaths } from "@/lib/listing-options";
import { queueHealth } from "@/lib/queue/run";
import { describeDbError } from "@/lib/db-error";


export async function GET() {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const admin = createAdminClient();
  const today = todayET();

  const { data: scheduled } = await admin
    .from("scheduled_challenges")
    .select("challenge_date, listing_id, listings(neighborhood, beds, baths, actual_rent)")
    .gte("challenge_date", today)
    .order("challenge_date", { ascending: true });

  const { data: todayChallenge } = await admin
    .from("daily_challenges")
    .select("id, listing_id, listings(neighborhood, beds, baths, actual_rent)")
    .eq("challenge_date", today)
    .maybeSingle();

  // Featurable listings not yet scheduled/used — the pool the queue fills from.
  const health = await queueHealth(admin, today);
  const poolCount = health.featurable;

  const scheduledCount = scheduled?.length ?? 0;
  // Days of content on hand: today (if set) + future scheduled + the ready pool.
  const runwayDays = (todayChallenge ? 1 : 0) + scheduledCount + poolCount;

  const todayListing = todayChallenge
    ? Array.isArray(todayChallenge.listings)
      ? todayChallenge.listings[0]
      : todayChallenge.listings
    : null;

  return NextResponse.json({
    today,
    has_today: !!todayChallenge,
    pool_count: poolCount,
    runway_days: runwayDays,
    days_queued: health.days_queued,
    attention: health.attention,
    wildcards_ready: health.wildcards_ready,
    wednesdays_without_wildcard: health.wednesdays_without_wildcard,
    // Today's featured listing, so the admin can jump straight to editing
    // it (e.g. to fix a missing geocode) without hunting through the list.
    today_listing: todayChallenge
      ? {
          listing_id: todayChallenge.listing_id,
          label: todayListing
            ? `${todayListing.neighborhood} · ${formatBedsBaths(todayListing.beds, todayListing.baths)} · $${todayListing.actual_rent.toLocaleString()}`
            : "—",
        }
      : null,
    scheduled: (scheduled ?? []).map((s) => {
      const l = Array.isArray(s.listings) ? s.listings[0] : s.listings;
      return {
        challenge_date: s.challenge_date,
        listing_id: s.listing_id,
        label: l ? `${l.neighborhood} · ${formatBedsBaths(l.beds, l.baths)} · $${l.actual_rent.toLocaleString()}` : "—",
      };
    }),
  });
}

export async function POST(request: Request) {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  let body: { listing_id?: string; challenge_date?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const { listing_id, challenge_date } = body;
  if (!listing_id || !challenge_date || !/^\d{4}-\d{2}-\d{2}$/.test(challenge_date)) {
    return NextResponse.json({ error: "Missing listing or date" }, { status: 400 });
  }
  if (challenge_date <= todayET()) {
    return NextResponse.json(
      { error: "Pick a future date (use “Set as today” for today)" },
      { status: 400 }
    );
  }

  const admin = createAdminClient();

  const { data: listing } = await admin
    .from("listings")
    .select("is_off_market, permission_received, removed_at")
    .eq("id", listing_id)
    .maybeSingle();
  if (!listing) {
    return NextResponse.json({ error: "Listing not found" }, { status: 404 });
  }
  if (listing.removed_at) {
    return NextResponse.json({ error: "Listing was taken down" }, { status: 409 });
  }
  if (!listing.is_off_market && !listing.permission_received) {
    return NextResponse.json(
      { error: "Listing is still on-market and has no broker permission" },
      { status: 409 }
    );
  }

  const { data: existingChallenge } = await admin
    .from("daily_challenges")
    .select("id")
    .eq("challenge_date", challenge_date)
    .maybeSingle();
  if (existingChallenge) {
    return NextResponse.json({ error: "That date already has a challenge" }, { status: 409 });
  }

  const { error } = await admin
    .from("scheduled_challenges")
    .insert({ challenge_date, listing_id });
  if (error) {
    const status = error.code === "23505" ? 409 : 500;
    const msg =
      status === 409 ? "That date is already scheduled" : describeDbError(error, "Could not schedule");
    return NextResponse.json({ error: msg }, { status });
  }

  // Reserve the listing so it isn't double-booked or auto-picked.
  await admin.from("listings").update({ status: "used" }).eq("id", listing_id);

  return NextResponse.json({ ok: true });
}

export async function DELETE(request: Request) {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const { searchParams } = new URL(request.url);
  const date = searchParams.get("date");
  if (!date) {
    return NextResponse.json({ error: "Missing date" }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data: row } = await admin
    .from("scheduled_challenges")
    .select("listing_id")
    .eq("challenge_date", date)
    .maybeSingle();
  if (!row) {
    return NextResponse.json({ error: "Not scheduled" }, { status: 404 });
  }

  await admin.from("scheduled_challenges").delete().eq("challenge_date", date);
  // Return the listing to the eligible pool.
  await admin.from("listings").update({ status: "active" }).eq("id", row.listing_id);

  return NextResponse.json({ ok: true });
}

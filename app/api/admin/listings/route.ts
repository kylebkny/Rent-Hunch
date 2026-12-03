import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin-auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { describeDbError } from "@/lib/db-error";
import { lookupYearBuilt } from "@/lib/pluto";
import { canonicalNeighborhood } from "@/lib/neighborhood-canon";
import { isCategory } from "@/lib/category";
import { fetchAll } from "@/lib/supabase/fetch-all";

interface ListingBody {
  neighborhood?: string;
  city?: string;
  beds?: number;
  baths?: number;
  sqft?: number | null;
  amenities?: string[];
  transit?: string;
  nearby?: string | null;
  actual_rent?: number;
  photos?: string[];
  listing_url?: string | null;
  address?: string | null;
  lat?: number | null;
  lng?: number | null;
  review_status?: "draft" | "ready";
  listing_brokerage?: string | null;
  permission_received?: boolean;
  /** Leased / off the market. Defaults to true (manual entries are past rentals). */
  is_off_market?: boolean;
  source?: "manual" | "streeteasy";
  category?: string;
}

export async function GET() {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const admin = createAdminClient();
  let data: unknown[];
  try {
    data = await fetchAll<unknown>((from, to) =>
      admin
        .from("listings")
        .select("*")
        .order("created_at", { ascending: false })
        .order("id")
        .range(from, to)
    );
  } catch (error) {
    console.error("[admin/listings] load failed", error);
    return NextResponse.json(
      { error: describeDbError(error as Parameters<typeof describeDbError>[0], "Could not load listings") },
      { status: 500 }
    );
  }
  return NextResponse.json({ listings: data });
}

export async function POST(request: Request) {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  let body: ListingBody;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const errors: string[] = [];
  if (!body.neighborhood?.trim()) errors.push("neighborhood");
  if (typeof body.beds !== "number") errors.push("beds");
  // Half baths are allowed (1.5, 2.5) but nothing finer.
  if (typeof body.baths !== "number" || body.baths <= 0 || (body.baths * 2) % 1 !== 0) {
    errors.push("baths");
  }
  if (typeof body.actual_rent !== "number" || body.actual_rent <= 0) errors.push("rent");
  if (!body.transit?.trim()) errors.push("transit");
  // Every round must say whose listing it was (credit line / 175.25).
  if (!body.listing_brokerage?.trim()) errors.push("listing brokerage");
  if (errors.length > 0) {
    return NextResponse.json({ error: `Missing/invalid: ${errors.join(", ")}` }, { status: 400 });
  }

  const address = body.address?.trim() || null;
  const lat = typeof body.lat === "number" ? body.lat : null;
  const lng = typeof body.lng === "number" ? body.lng : null;

  // Independent of listing source (manual entry, or a StreetEasy import
  // saved through this same endpoint) — never blocks the save if it fails.
  const yearBuilt = await lookupYearBuilt({ address, lat, lng });

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("listings")
    .insert({
      neighborhood: canonicalNeighborhood(body.neighborhood) ?? body.neighborhood!.trim(),
      city: body.city?.trim() || "Brooklyn",
      beds: body.beds,
      baths: body.baths,
      sqft: body.sqft ?? null,
      amenities: body.amenities ?? [],
      transit: body.transit!.trim(),
      nearby: body.nearby?.trim() || null,
      actual_rent: body.actual_rent,
      photos: body.photos ?? [],
      listing_url: body.listing_url?.trim() || null,
      address,
      lat,
      lng,
      year_built: yearBuilt,
      source: body.source === "streeteasy" ? "streeteasy" : "manual",
      listing_brokerage: body.listing_brokerage!.trim(),
      permission_received: body.permission_received === true,
      is_off_market: body.is_off_market !== false,
      category: isCategory(body.category) ? body.category : "everyday",
      review_status: body.review_status ?? "ready",
      status: "active",
    })
    .select("id")
    .single();

  if (error) {
    console.error("[admin/listings] insert failed", error);
    return NextResponse.json(
      { error: describeDbError(error, "Could not create listing") },
      { status: 500 }
    );
  }
  return NextResponse.json({ id: data.id });
}

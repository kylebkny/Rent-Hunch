import { isAdmin } from "@/lib/admin-auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { teaserImage } from "@/lib/export-image";
import { cleanEdition, parseFormat } from "@/lib/export-layout";

/**
 * Admin-only "Post this round" image, no rent. Feed 1080×1350 by default,
 * Story 1080×1920 with ?format=story.
 * GET /api/admin/export/<listing id>[?edition=42][&format=story]
 */
export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!(await isAdmin())) return new Response("Forbidden", { status: 403 });
  const { id } = await ctx.params;
  const params = new URL(request.url).searchParams;
  const edition = cleanEdition(params.get("edition"));
  const format = parseFormat(params.get("format"));

  const admin = createAdminClient();
  // Clue fields only: never select the rent here.
  const { data: l } = await admin
    .from("listings")
    .select("neighborhood, city, beds, baths, transit, amenities, photos, listing_brokerage, removed_at, category")
    .eq("id", id)
    .maybeSingle();
  if (!l) return new Response("Listing not found", { status: 404 });
  if (l.removed_at) return new Response("Listing was taken down", { status: 409 });

  const name = `whats-the-rent-${edition ?? id}${format === "story" ? "-story" : ""}.png`;
  return teaserImage(l, { edition, format, filename: name });
}

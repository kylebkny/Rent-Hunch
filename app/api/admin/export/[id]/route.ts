import { isAdmin } from "@/lib/admin-auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { teaserImage } from "@/lib/export-image";

/**
 * Admin-only "Post this round" image (1080×1350, no rent).
 * GET /api/admin/export/<listing id>[?edition=42]
 */
export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!(await isAdmin())) return new Response("Forbidden", { status: 403 });
  const { id } = await ctx.params;
  const edition = new URL(request.url).searchParams.get("edition");

  const admin = createAdminClient();
  const { data: l } = await admin
    .from("listings")
    .select("neighborhood, city, beds, baths, transit, amenities, photos, listing_brokerage, removed_at, category")
    .eq("id", id)
    .maybeSingle();
  if (!l) return new Response("Listing not found", { status: 404 });
  if (l.removed_at) return new Response("Listing was taken down", { status: 409 });

  return teaserImage(l, { edition, filename: `whats-the-rent-${edition ?? id}.png` });
}

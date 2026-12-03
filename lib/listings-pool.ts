import "server-only";
import type { createAdminClient } from "@/lib/supabase/admin";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { typicalCeiling } from "@/lib/guess-slider";
import { isWildcard } from "@/lib/category";

/**
 * Rent that sizes the guess slider: the 95th percentile of featurable
 * (off-market, vetted) listings with the same bedroom count — never the
 * listing being played, which would leak it. Using a percentile rather than
 * the maximum keeps one $30k penthouse from squeezing every ordinary round
 * into the left edge of the track; the client widens the slider when a
 * player is told they're still too low at the top (lib/guess-slider.ts).
 * Falls back to the whole pool when a bedroom count is thin.
 */
export async function getSliderBasisRent(
  admin: ReturnType<typeof createAdminClient>,
  beds: number | null,
  category?: string | null
): Promise<number | null> {
  const rows = await fetchAll<{ actual_rent: number; beds: number; category: string | null }>((from, to) =>
    admin
      .from("listings")
      .select("actual_rent, beds, category")
      .eq("is_off_market", true)
      .eq("review_status", "ready")
      .is("removed_at", null)
      .order("id")
      .range(from, to)
  );
  if (isWildcard(category)) {
    // Wild-card days are where the outliers live: size to the wild-card
    // pool's top rent rather than the everyday percentile.
    const wild = rows.filter((r) => isWildcard(r.category)).map((r) => Number(r.actual_rent));
    if (wild.length > 0) return Math.max(...wild);
  }
  return typicalCeiling(rows, beds);
}

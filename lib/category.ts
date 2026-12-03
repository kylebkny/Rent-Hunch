/**
 * Listing categories (migration 0013). Everyday listings run six days a
 * week; the rest are wild cards, saved for What's the Rent Wednesday.
 */
export const CATEGORIES = ["everyday", "luxury", "oddity", "location"] as const;
export type Category = (typeof CATEGORIES)[number];

export const CATEGORY_LABEL: Record<Category, string> = {
  everyday: "Everyday",
  luxury: "Luxury",
  oddity: "Oddity",
  location: "Unique location",
};

export const WILDCARD_LABEL = "Wild card Wednesday";

export function isCategory(v: unknown): v is Category {
  return typeof v === "string" && (CATEGORIES as readonly string[]).includes(v);
}

export function isWildcard(category: string | null | undefined): boolean {
  return !!category && category !== "everyday";
}

/** Wednesday for a YYYY-MM-DD date (calendar date, no timezone math). */
export function isWildcardDay(date: string): boolean {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay() === 3;
}

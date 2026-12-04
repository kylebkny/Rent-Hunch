import { formatBaths } from "@/lib/listing-options";
import { creditLine } from "@/lib/credit";
import { isWildcard } from "@/lib/category";

/**
 * "Post this round" layout on the Resios card grid (Brand Kit v1.0, kept in
 * step with kylebkny/leasing-os lib/brand/tokens.json): 1080 wide, 56 margin,
 * masthead "resios. / WHAT'S THE RENT?" with the r stamp top right on paper
 * (never over the photo), body, footer with the call to action and credit.
 * Pure: no JSX, no fonts, so it is testable and the renderer stays thin.
 */

export type ExportFormat = "feed" | "story";

export const MARK = {
  path: "M30 80V34Q30 18 49 18H75V36H54Q47 36 47 45V80Z",
  period: { cx: 69, cy: 74, r: 6 },
  stampViewBox: "11.5 8 82 82",
} as const;

export const CARD = { width: 1080, margin: 56, stamp: 64 } as const;

export const GEOMETRY = {
  feed: { height: 1350, mastheadY: 56, ruleY: 136, bodyY: 168, bodyMaxY: 1144, footerRuleY: 1176, footerY: 1192, photoH: 560 },
  story: { height: 1920, mastheadY: 272, ruleY: 352, bodyY: 384, bodyMaxY: 1400, footerRuleY: 1432, footerY: 1448, photoH: 600 },
} as const;

export const SERIES = "What's the Rent?";
export const CTA = "Guess at game.resios.co";

export interface TeaserListing {
  neighborhood: string;
  city: string;
  beds: number;
  baths: number | string;
  transit: string | null;
  amenities: string[] | null;
  photos: string[] | null;
  listing_brokerage: string | null;
  category?: string | null;
}

export interface TeaserFields {
  series: string;
  kicker: string;
  neighborhood: string;
  clues: { label: string; value: string }[];
  photo: string | null;
  footer: string[];
  alt: string;
}

/**
 * Everything the image says, as text. Built only from the listing's clue
 * fields: the rent never reaches this function (the export route does not
 * select it), so it cannot appear in pixels, alt text or the filename.
 */
export function teaserFields(l: TeaserListing, edition: string | null): TeaserFields {
  const layout = `${l.beds === 0 ? "Studio" : `${l.beds} bed`} · ${formatBaths(Number(l.baths))}`;
  const amenities = (Array.isArray(l.amenities) ? l.amenities : []).slice(0, 3);
  const clues = [{ label: "Layout", value: layout }];
  if (l.transit) clues.push({ label: "Trains", value: l.transit });
  if (amenities.length) clues.push({ label: "Has", value: amenities.join(" · ") });
  const credit = creditLine(l.listing_brokerage);
  const photo = Array.isArray(l.photos) && l.photos.length > 0 ? l.photos[0] : null;
  return {
    series: SERIES + (edition ? ` #${edition}` : ""),
    kicker: [l.city, isWildcard(l.category) ? "Wild card" : ""].filter(Boolean).join(" · "),
    neighborhood: l.neighborhood,
    clues,
    photo,
    footer: [CTA, credit ?? ""].filter(Boolean),
    alt: `${SERIES} quiz round: a ${layout.replace(" · ", ", ").toLowerCase()} in ${l.neighborhood}, ${l.city}.${photo ? " Listing photo." : ""} Guess the rent at game.resios.co; the answer is only in the game.${credit ? ` ${credit}.` : ""}`,
  };
}

/** Accepts only a numeric edition (e.g. "42"); anything else is dropped. */
export function cleanEdition(raw: string | null): string | null {
  return raw && /^\d{1,5}$/.test(raw) ? raw : null;
}

export function parseFormat(raw: string | null): ExportFormat {
  return raw === "story" ? "story" : "feed";
}

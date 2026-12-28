/**
 * Where an EXR listing is, read from its own link. EXR links spell the
 * neighborhood out (".../2-beds-apartment-in-port-morris-the-bronx-us/<id>"),
 * which makes them the one location source that can't be polluted by the
 * other listings on an index page. Pure (no I/O) so it is tested directly.
 */
import { NYC_NEIGHBORHOODS } from "@/lib/listing-options";
import { NEIGHBORHOOD_ALIASES, boroughOf } from "@/lib/neighborhood-canon";
import { deriveTransit } from "@/lib/transit";

const slugify = (s: string) =>
  s.toLowerCase().replace(/['’.]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** EXR's own area names, folded into the neighborhood a player would recognize. */
const EXR_AREAS: Record<string, string> = {
  "west-harlem": "Harlem",
  "central-harlem": "Harlem",
  "midtown-south": "Midtown",
  "midtown-west": "Midtown",
  "midtown-manhattan": "Midtown",
  "gramercy-park": "Gramercy",
  "astoria-heights": "Astoria",
  "concourse-village": "Concourse",
  "south-richmond-hill": "Richmond Hill",
};

const BY_SLUG = new Map<string, string>([
  ...Object.entries(EXR_AREAS),
  ...Object.entries(NEIGHBORHOOD_ALIASES).map(([k, v]): [string, string] => [slugify(k), v]),
  ...NYC_NEIGHBORHOODS.map((n): [string, string] => [slugify(n), n]),
]);

export interface ListingLocation {
  neighborhood: string;
  borough: string;
}

/**
 * Null when the link doesn't name a neighborhood we know. The borough comes
 * from our own map, not the link: EXR files Melrose under Manhattan.
 */
export function exrLinkLocation(url: string | null | undefined): ListingLocation | null {
  const area = url?.match(/\/listings\/(?:\d+\/)?[^/?#]*?-in-([^/?#]+)/i)?.[1]?.toLowerCase();
  if (!area) return null;
  const place = area.replace(/-(?:ny|us)$/, "");
  const neighborhood =
    BY_SLUG.get(place) ??
    BY_SLUG.get(place.replace(/-(?:brooklyn|queens|manhattan|(?:the-)?bronx|staten-island)$/, ""));
  const borough = boroughOf(neighborhood);
  return neighborhood && borough ? { neighborhood, borough } : null;
}

/** The link's location wins over whatever the page scrape guessed. */
export function withLinkLocation<
  T extends { neighborhood: string | null; borough: string | null; exr_listing_url: string },
>(raw: T): T {
  const loc = exrLinkLocation(raw.exr_listing_url);
  return loc ? { ...raw, ...loc } : raw;
}

/**
 * Correction for a saved listing whose borough contradicts its EXR link, or
 * null. Same-borough differences are left alone: those can be a deliberate
 * edit in the admin (Bushwick vs. East Williamsburg).
 */
export function locationRepair(row: {
  neighborhood: string;
  city: string | null;
  transit: string | null;
  exr_listing_url: string | null;
}): { neighborhood: string; city: string; transit?: string } | null {
  const loc = exrLinkLocation(row.exr_listing_url);
  if (!loc) return null;
  const stored = boroughOf(row.neighborhood);
  if (stored === loc.borough && row.city === loc.borough) return null;
  // Right neighborhood, wrong borough label: keep the neighborhood.
  const neighborhood = stored === loc.borough ? row.neighborhood : loc.neighborhood;
  const derived = !row.transit || row.transit === deriveTransit(row.neighborhood);
  return { neighborhood, city: loc.borough, ...(derived ? { transit: deriveTransit(neighborhood) } : {}) };
}

/** End of the card starting at `start`: the next listing's link, at most 2,000 characters on. */
export function cardEnd(start: number, linkStarts: number[], length: number): number {
  const next = Math.min(...linkStarts.filter((i) => i > start), Infinity);
  return Math.min(length, start + 2000, next);
}

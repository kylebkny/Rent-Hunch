/**
 * One spelling per neighborhood. Every source (StreetEasy page copy, Google
 * geocoding, the EXR scrape, the Leasing-OS seed) names neighborhoods its own
 * way — "Bed-Stuy", "Bedford Stuyvesant", "Northside" — and the queue's
 * neighborhood mix, the transit lookup and the vibe copy all key on the
 * canonical name in lib/listing-options.ts.
 */
import {
  NYC_NEIGHBORHOODS,
  BROOKLYN_NEIGHBORHOODS,
  MANHATTAN_NEIGHBORHOODS,
  QUEENS_NEIGHBORHOODS,
  BRONX_NEIGHBORHOODS,
  STATEN_ISLAND_NEIGHBORHOODS,
} from "@/lib/listing-options";

/** Lowercased alternate name → canonical name. */
export const NEIGHBORHOOD_ALIASES: Record<string, string> = {
  "bed-stuy": "Bedford-Stuyvesant",
  "bed stuy": "Bedford-Stuyvesant",
  bedstuy: "Bedford-Stuyvesant",
  "bedford stuyvesant": "Bedford-Stuyvesant",
  "stuyvesant heights": "Bedford-Stuyvesant",
  "east williamsburgh": "East Williamsburg",
  "williamsburg east": "East Williamsburg",
  northside: "Williamsburg",
  southside: "Williamsburg",
  "south williamsburg": "Williamsburg",
  "north williamsburg": "Williamsburg",
  "lefferts gardens": "Prospect Lefferts Gardens",
  "prospect-lefferts gardens": "Prospect Lefferts Gardens",
  "crown heights north": "Crown Heights",
  "crown heights south": "Crown Heights",
  "fidi": "Financial District",
  "hunters point": "Long Island City",
  "flatiron district": "Flatiron",
  "hell’s kitchen": "Hell's Kitchen",
  // Marketing / sub-area names that appear in EXR data, folded into the
  // neighborhood a player would recognize.
  "little haiti": "Flatbush",
  "little caribbean": "Flatbush",
  "broadway triangle": "Williamsburg",
  "bridge plaza": "Downtown Brooklyn",
};

const CANONICAL = new Map(NYC_NEIGHBORHOODS.map((n) => [n.toLowerCase(), n]));

function key(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, " ");
}

/** Canonical name for a known spelling, or null if it isn't one we know. */
export function canonicalNeighborhood(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const k = key(raw);
  if (!k) return null;
  return CANONICAL.get(k) ?? NEIGHBORHOOD_ALIASES[k] ?? null;
}

/**
 * Every term worth searching free text for (canonical names + aliases) →
 * canonical name. Very short aliases ("fidi") are left out: they match
 * ordinary words too easily.
 */
export function neighborhoodTerms(): [term: string, canonical: string][] {
  return [
    ...NYC_NEIGHBORHOODS.map((n): [string, string] => [n.toLowerCase(), n]),
    ...Object.entries(NEIGHBORHOOD_ALIASES).filter(([term]) => term.length >= 5),
  ];
}

const BOROUGH_OF = new Map<string, string>([
  ...BROOKLYN_NEIGHBORHOODS.map((n): [string, string] => [n, "Brooklyn"]),
  ...MANHATTAN_NEIGHBORHOODS.map((n): [string, string] => [n, "Manhattan"]),
  ...QUEENS_NEIGHBORHOODS.map((n): [string, string] => [n, "Queens"]),
  ...BRONX_NEIGHBORHOODS.map((n): [string, string] => [n, "Bronx"]),
  ...STATEN_ISLAND_NEIGHBORHOODS.map((n): [string, string] => [n, "Staten Island"]),
]);

/** Borough a canonical neighborhood belongs to, or null. */
export function boroughOf(neighborhood: string | null | undefined): string | null {
  const c = canonicalNeighborhood(neighborhood);
  return c ? BOROUGH_OF.get(c) ?? null : null;
}

export type NeighborhoodSource = "geocode" | "page" | "none";

/**
 * Decide the neighborhood for an imported listing.
 *
 * Order of trust: a geocoded name we recognize (the address is exact), then
 * a recognized name from the listing page, then whatever raw text either
 * source gave. Never returns null when either source had something, so a
 * successful import can't leave the field blank.
 */
export function resolveNeighborhood(input: {
  geocoded?: string | null;
  page?: string | null;
}): { value: string | null; source: NeighborhoodSource } {
  const geo = canonicalNeighborhood(input.geocoded);
  if (geo) return { value: geo, source: "geocode" };
  const page = canonicalNeighborhood(input.page);
  if (page) return { value: page, source: "page" };
  if (input.page?.trim()) return { value: input.page.trim(), source: "page" };
  if (input.geocoded?.trim()) return { value: input.geocoded.trim(), source: "geocode" };
  return { value: null, source: "none" };
}

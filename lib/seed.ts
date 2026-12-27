/**
 * One-time Leasing-OS seed: parse the exported exr_listings rows into
 * game listings. Pure (no I/O) so the allow-list and the filters are tested.
 *
 * ONLY these columns are read; anything else in the file is ignored:
 *   address (unit stripped), neighborhood, beds, baths, rent, photo_url,
 *   lifecycle_changed_at, exr_listing_url
 */
import { canonicalNeighborhood, boroughOf } from "@/lib/neighborhood-canon";
import { exrLinkLocation } from "@/lib/exr/location";
import { deriveTransit } from "@/lib/transit";

export const SEED_COLUMNS = [
  "address",
  "neighborhood",
  "beds",
  "baths",
  "rent",
  "photo_url",
  "lifecycle_changed_at",
  "exr_listing_url",
] as const;

export const SEED_EXPORT_SQL = `select ${SEED_COLUMNS.join(", ")}
from exr_listings
where active = false and photo_url is not null and rent > 0 and neighborhood is not null;`;

// The game covers all five boroughs; part of the point is learning what
// rent looks like outside north Brooklyn.
const ELIGIBLE_BOROUGHS = new Set(["Brooklyn", "Manhattan", "Queens", "Bronx", "Staten Island"]);

export interface SeedListing {
  neighborhood: string;
  city: string;
  beds: number;
  baths: number;
  sqft: null;
  amenities: string[];
  transit: string;
  nearby: null;
  actual_rent: number;
  photos: string[];
  address: string;
  exr_listing_url: string;
  leased_at: string | null;
  source: "exr_archive";
  listing_brokerage: "EXR";
  rent_kind: "listed";
  review_status: "draft";
  is_off_market: true;
  status: "active";
}

export interface SeedParseResult {
  rows: SeedListing[];
  skipped: Record<string, number>;
}

/** Drop the apartment from a street address ("12 Main St #3C" → "12 Main St"). */
export function stripUnit(address: string): string {
  return address
    .replace(/\s*(?:#|\b(?:apt|apartment|unit|ste|suite|fl|floor)\b\.?)\s*[\w-]+\s*$/i, "")
    .replace(/[\s,]+$/, "")
    .trim();
}

/** Minimal RFC 4180 CSV parser (quoted fields, escaped quotes, CRLF). */
export function parseCsv(text: string): Record<string, string>[] {
  const records: string[][] = [];
  let field = "";
  let record: string[] = [];
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        quoted = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ",") {
      record.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      record.push(field);
      records.push(record);
      record = [];
      field = "";
    } else {
      field += ch;
    }
  }
  if (field !== "" || record.length > 0) {
    record.push(field);
    records.push(record);
  }
  const [header, ...rows] = records.filter((r) => r.some((c) => c.trim() !== ""));
  if (!header) return [];
  const keys = header.map((h) => h.trim().toLowerCase());
  return rows.map((r) => Object.fromEntries(keys.map((k, i) => [k, r[i] ?? ""])));
}

function num(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v.replace(/[$,]/g, ""));
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function str(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v.trim() : null;
}

/** Accepts the CSV download or a JSON array of row objects. */
export function parseSeed(input: string): SeedParseResult {
  const trimmed = input.trim();
  let raw: Record<string, unknown>[];
  if (trimmed.startsWith("[")) {
    const parsed = JSON.parse(trimmed);
    raw = Array.isArray(parsed) ? parsed : [];
  } else {
    raw = parseCsv(trimmed);
  }

  const skipped: Record<string, number> = {};
  const skip = (why: string) => (skipped[why] = (skipped[why] ?? 0) + 1);
  const rows: SeedListing[] = [];
  const seenUrls = new Set<string>();

  for (const r of raw) {
    const url = str(r.exr_listing_url);
    const photo = str(r.photo_url);
    const rent = num(r.rent);
    const beds = num(r.beds);
    const baths = num(r.baths);
    const address = str(r.address);
    // The link is checked first: some exported rows carry another listing's neighborhood.
    const neighborhood = exrLinkLocation(url)?.neighborhood ?? canonicalNeighborhood(str(r.neighborhood));

    if (!url) { skip("no EXR link"); continue; }
    if (seenUrls.has(url)) { skip("duplicate in file"); continue; }
    if (!photo || !/^https:\/\//i.test(photo)) { skip("no photo"); continue; }
    if (!rent || rent < 500 || rent > 50_000) { skip("no usable rent"); continue; }
    if (beds === null || beds < 0 || baths === null || baths <= 0) { skip("no beds/baths"); continue; }
    if (!address) { skip("no address"); continue; }
    if (!neighborhood) { skip("unknown neighborhood"); continue; }
    const borough = boroughOf(neighborhood);
    if (!borough || !ELIGIBLE_BOROUGHS.has(borough)) {
      skip("outside the game's area");
      continue;
    }
    seenUrls.add(url);

    const changed = str(r.lifecycle_changed_at);
    rows.push({
      neighborhood,
      city: borough,
      beds: Math.round(beds),
      baths: Math.round(baths * 2) / 2,
      sqft: null,
      amenities: [],
      transit: deriveTransit(neighborhood),
      nearby: null,
      actual_rent: Math.round(rent),
      photos: [photo],
      address: stripUnit(address),
      exr_listing_url: url,
      leased_at: changed && /^\d{4}-\d{2}-\d{2}/.test(changed) ? changed.slice(0, 10) : null,
      source: "exr_archive",
      listing_brokerage: "EXR",
      rent_kind: "listed",
      review_status: "draft",
      is_off_market: true,
      status: "active",
    });
  }
  return { rows, skipped };
}

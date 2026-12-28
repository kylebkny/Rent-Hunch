/**
 * Read one EXR listing page: is the unit really gone, what was it advertised
 * for, and which photos are its own. Pure (no I/O) so it is tested directly;
 * fetching lives in lib/exr/scraper.ts.
 */

export type Availability =
  /** The page says "No Longer Available". */
  | "gone"
  /** Available, in contract, or anything else short of that. */
  | "listed"
  /** The page no longer exists (404), so nothing confirms the unit leased. */
  | "missing"
  /** We couldn't read the page. */
  | "unknown";

export interface ListingPage {
  availability: Availability;
  /** Rent as advertised, before any free months are averaged in. */
  rent: number | null;
  photos: string[];
}

export function stripHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** The unit's own part of the page: "Similar Listings" are other apartments. */
function ownSection(html: string): string {
  const i = html.search(/>\s*Similar Listings\s*</i);
  return i === -1 ? html : html.slice(0, i);
}

/**
 * Every photo of this unit. Newer photos live under /ads_images/, older ones
 * under /listing_photos/. Building marketing (/advertisements/) and agent
 * headshots (/agents/) are left out. Renditions of one picture collapse.
 */
export function extractPhotos(fullHtml: string): string[] {
  const html = ownSection(fullHtml);
  const candidates: string[] = [];

  for (const m of html.matchAll(
    /https:\/\/[^"'\s]*\.imgix\.net\/(https?%3A%2F%2F[^?"'\s&]+(?:\.jpg|\.jpeg|\.png|\.webp|\.avif)[^"'\s]*)/gi
  )) {
    try { candidates.push(decodeURIComponent(m[1]).replace(/&amp;/g, "&")); } catch { /* ignore */ }
  }
  for (const m of html.matchAll(/(https:\/\/[^"'\s]*\.imgix\.net\/[^"'\s]+)/gi)) {
    candidates.push(m[1].replace(/&amp;/g, "&"));
  }
  for (const m of html.matchAll(/srcset=["'](https?:\/\/[^"'\s,]+)/g)) {
    candidates.push(m[1].replace(/&amp;/g, "&"));
  }
  for (const m of html.matchAll(/\/_next\/image\?url=([^&"'\s]+)/g)) {
    try {
      const decoded = decodeURIComponent(m[1]);
      if (decoded.startsWith("http")) candidates.push(decoded);
    } catch { /* ignore */ }
  }
  for (const m of html.matchAll(
    /src=["'](https?:\/\/[^"'\s]{20,}\.(?:jpg|jpeg|png|webp|avif)[^"'\s]*)["']/gi
  )) {
    candidates.push(m[1].replace(/&amp;/g, "&"));
  }

  const photos = new Set<string>();
  for (const url of candidates) {
    if (/\/(?:ads_images|listing_photos)\//i.test(url)) photos.add(url.split("?")[0]);
  }
  return [...photos];
}

export function parseListingPage(html: string): ListingPage {
  const text = stripHtml(ownSection(html));
  const photos = extractPhotos(html);
  // The header reads "<status> $<price> per month".
  const price = text.match(/\$\s*([\d,]+)(?:\.\d+)?\s*(?:per\s+month|\/\s*mo)/i);
  if (!price || price.index === undefined) return { availability: "unknown", rent: null, photos };
  const header = text.slice(0, price.index);
  return {
    availability: /no longer available/i.test(header.slice(-80)) ? "gone" : "listed",
    rent: parseInt(price[1].replace(/,/g, ""), 10) || null,
    photos,
  };
}

/**
 * What a page check means for a listing we hold as off-market.
 * "reject" takes it out of the pool until a later sync confirms it is gone.
 */
export function decide(
  row: { actual_rent: number; rent_kind?: string | null },
  page: ListingPage
): { verdict: "ok" | "reject" | "unknown"; update: { actual_rent?: number; is_off_market?: false } } {
  if (page.availability === "unknown") return { verdict: "unknown", update: {} };
  if (page.availability !== "gone") return { verdict: "reject", update: { is_off_market: false } };
  const { rent } = page;
  const fix =
    rent !== null && rent >= 500 && rent <= 50_000 && row.rent_kind !== "leased" && rent !== Number(row.actual_rent);
  return { verdict: "ok", update: fix ? { actual_rent: rent } : {} };
}

/** Today's slice of a list too long to check in one night. */
export function rotate<T>(all: T[], size: number, day: number): T[] {
  if (all.length <= size) return all;
  const start = (day * size) % all.length;
  return [...all, ...all].slice(start, start + size);
}

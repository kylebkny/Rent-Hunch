/**
 * Public-facing listing provenance.
 *
 * 19 NYCRR 175.25: advertising another broker's exclusive needs their
 * authorization, and the ad must then say "Listing provided by [broker]".
 * We show that line on every round sourced from a brokerage other than EXR
 * (leased units included — it costs nothing and keeps the credit honest).
 */

export function isExrBrokerage(brokerage: string | null | undefined): boolean {
  return !!brokerage && /^\s*exr\b/i.test(brokerage);
}

export function creditLine(brokerage: string | null | undefined): string | null {
  if (!brokerage?.trim() || isExrBrokerage(brokerage)) return null;
  return `Listing provided by ${brokerage.trim()}`;
}

/** Label for the revealed rent: everything we source is a listed asking rent. */
export function rentLabel(kind: string | null | undefined): string {
  return kind === "leased" ? "Leased rent" : "Listed rent";
}

export const PHOTO_REMOVED_NOTE = "Photo removed at owner's request";

import { ImageResponse } from "next/og";
import { brandFonts, BRAND } from "@/lib/og-fonts";
import { formatBaths } from "@/lib/listing-options";
import { creditLine } from "@/lib/credit";
import { isWildcard } from "@/lib/category";

export const TEASER_W = 1080;
export const TEASER_H = 1350;
const W = TEASER_W;
const H = TEASER_H;
const PHOTO_H = 760;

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

/**
 * "Post this round": a 1080×1350 Instagram teaser — photo, neighborhood,
 * layout, a couple of clues and the call to action. Never the rent. Other
 * brokers' listings carry the 175.25 credit line.
 */
export async function teaserImage(l: TeaserListing, opts: { edition?: string | null; filename: string }) {
  const edition = opts.edition ?? null;
  const photo = Array.isArray(l.photos) && l.photos.length > 0 ? (l.photos[0] as string) : null;
  const layout = `${l.beds === 0 ? "Studio" : `${l.beds} bed`} · ${formatBaths(Number(l.baths))}`;
  const amenities = (Array.isArray(l.amenities) ? (l.amenities as string[]) : []).slice(0, 3);
  const credit = creditLine(l.listing_brokerage);

  const clue = (label: string, value: string) => (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", borderTop: `1px solid ${BRAND.rule}`, padding: "14px 0", fontSize: 28 }}>
      <span style={{ color: BRAND.muted, textTransform: "uppercase", letterSpacing: 3, fontSize: 20, fontWeight: 600 }}>{label}</span>
      <span style={{ color: BRAND.ink, maxWidth: 640, textAlign: "right" }}>{value}</span>
    </div>
  );

  return new ImageResponse(
    (
      <div style={{ width: W, height: H, display: "flex", flexDirection: "column", background: BRAND.bg, fontFamily: "Instrument Sans" }}>
        <div style={{ display: "flex", width: W, height: PHOTO_H, background: BRAND.img, position: "relative" }}>
          {photo ? (
            // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text
            <img src={photo} width={W} height={PHOTO_H} style={{ objectFit: "cover", width: W, height: PHOTO_H }} />
          ) : null}
          <div
            style={{
              position: "absolute",
              top: 36,
              left: 40,
              display: "flex",
              background: BRAND.ink,
              color: BRAND.panelText,
              fontSize: 22,
              fontWeight: 600,
              letterSpacing: 3,
              textTransform: "uppercase",
              padding: "10px 18px",
              borderRadius: 999,
            }}
          >
            {(isWildcard(l.category) ? "Wild card Wednesday" : "What's the Rent") + (edition ? ` #${edition}` : "")}
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", padding: "40px 56px 0", flexGrow: 1 }}>
          <div style={{ display: "flex", fontSize: 22, color: BRAND.muted, textTransform: "uppercase", letterSpacing: 4, fontWeight: 600 }}>
            {l.city}
          </div>
          <div style={{ display: "flex", fontFamily: "Instrument Serif", fontSize: 96, color: BRAND.ink, lineHeight: 1, marginTop: 6 }}>
            {l.neighborhood}
          </div>
          <div style={{ display: "flex", flexDirection: "column", marginTop: 28 }}>
            {clue("Layout", layout)}
            {l.transit ? clue("Trains", l.transit) : null}
            {amenities.length > 0 ? clue("Has", amenities.join(" · ")) : null}
          </div>
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", padding: "0 56px 48px" }}>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div style={{ display: "flex", fontFamily: "Instrument Serif", fontSize: 56, color: BRAND.ink, lineHeight: 1 }}>
              What&apos;s the rent?
            </div>
            <div style={{ display: "flex", marginTop: 14, fontSize: 30, fontWeight: 600, color: BRAND.ink, borderBottom: `3px solid ${BRAND.gold}`, paddingBottom: 4, alignSelf: "flex-start" }}>
              Guess at game.resios.co
            </div>
          </div>
          {credit ? (
            <div style={{ display: "flex", fontSize: 20, color: BRAND.muted, maxWidth: 380, textAlign: "right" }}>{credit}</div>
          ) : null}
        </div>
      </div>
    ),
    {
      width: W,
      height: H,
      fonts: await brandFonts(),
      headers: { "Content-Disposition": `inline; filename="${opts.filename}"` },
    }
  );
}

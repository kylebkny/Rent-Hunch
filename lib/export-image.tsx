import { ImageResponse } from "next/og";
import { brandFonts, BRAND } from "@/lib/og-fonts";
import { CARD, GEOMETRY, MARK, teaserFields, type ExportFormat, type TeaserListing } from "@/lib/export-layout";

export type { TeaserListing } from "@/lib/export-layout";
export const TEASER_W = CARD.width;
export const TEASER_H = GEOMETRY.feed.height;

const W = CARD.width;
const M = CARD.margin;
const INNER = W - 2 * M;
const SANS = "Instrument Sans";
const SERIF = "Instrument Serif";
const px = (size: number, line: number) => ({ fontSize: size, lineHeight: `${line}px` });

/** The approved r, exact path, stamp framing: ink r, bronze period, on paper. */
function Stamp() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width={CARD.stamp} height={CARD.stamp} viewBox={MARK.stampViewBox}>
      <path d={MARK.path} fill={BRAND.ink} />
      <circle cx={MARK.period.cx} cy={MARK.period.cy} r={MARK.period.r} fill={BRAND.gold} />
    </svg>
  );
}

/**
 * "Post this round": the quiz round as a Resios card, feed 1080×1350 or
 * Story 1080×1920. Photo, neighborhood, layout and a couple of clues, the
 * call to action and, for other brokers' listings, the 175.25 credit line.
 * Never the rent: see teaserFields().
 */
export async function teaserImage(l: TeaserListing, opts: { edition?: string | null; filename: string; format?: ExportFormat }) {
  const format = opts.format ?? "feed";
  const g = GEOMETRY[format];
  const f = teaserFields(l, opts.edition ?? null);
  const long = f.neighborhood.length > 18;

  return new ImageResponse(
    (
      <div style={{ width: W, height: g.height, display: "flex", position: "relative", background: BRAND.bg, fontFamily: SANS, color: BRAND.ink }}>
        <div style={{ position: "absolute", left: M, top: g.mastheadY, height: CARD.stamp, display: "flex", alignItems: "center" }}>
          <div style={{ display: "flex", fontWeight: 600, letterSpacing: -1.53, ...px(34, 38) }}>resios.</div>
          <div style={{ display: "flex", margin: "0 18px", color: BRAND.muted, ...px(28, 36) }}>/</div>
          <div style={{ display: "flex", color: BRAND.muted, textTransform: "uppercase", letterSpacing: 2.8, ...px(28, 36) }}>{f.series}</div>
        </div>
        <div style={{ position: "absolute", left: W - M - CARD.stamp, top: g.mastheadY, display: "flex" }}>
          <Stamp />
        </div>
        <div style={{ position: "absolute", left: M, top: g.ruleY, width: INNER, height: 1, background: BRAND.rule }} />

        <div style={{ position: "absolute", left: M, top: g.bodyY, width: INNER, height: g.bodyMaxY - g.bodyY, display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", width: INNER, height: g.photoH, background: BRAND.img, overflow: "hidden" }}>
            {f.photo ? (
              // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text
              <img src={f.photo} width={INNER} height={g.photoH} style={{ objectFit: "cover", width: INNER, height: g.photoH }} />
            ) : null}
          </div>
          <div style={{ display: "flex", marginTop: 32, color: BRAND.muted, textTransform: "uppercase", letterSpacing: 2.8, fontWeight: 600, ...px(22, 30) }}>{f.kicker}</div>
          <div style={{ display: "flex", fontFamily: SERIF, marginTop: 4, ...(long ? px(68, 72) : px(84, 88)) }}>{f.neighborhood}</div>
          <div style={{ display: "flex", flexDirection: "column", marginTop: 16 }}>
            {f.clues.map((c, i) => (
              <div key={c.label} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", borderTop: i ? `1px solid ${BRAND.rule}` : "none", padding: "14px 0", ...px(30, 38) }}>
                <span style={{ color: BRAND.muted, textTransform: "uppercase", letterSpacing: 2.8, fontWeight: 600, ...px(22, 30) }}>{c.label}</span>
                <span style={{ color: BRAND.ink, maxWidth: 680, textAlign: "right" }}>{c.value}</span>
              </div>
            ))}
          </div>
        </div>

        <div style={{ position: "absolute", left: M, top: g.footerRuleY, width: INNER, height: 1, background: BRAND.rule }} />
        <div style={{ position: "absolute", left: M, top: g.footerY, width: INNER, display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", alignSelf: "flex-start", fontWeight: 600, borderBottom: `3px solid ${BRAND.gold}`, paddingBottom: 2, ...px(30, 38) }}>{f.footer[0]}</div>
          {f.footer[1] ? <div style={{ display: "flex", marginTop: 10, color: BRAND.muted, ...px(24, 32) }}>{f.footer[1]}</div> : null}
        </div>
      </div>
    ),
    {
      width: W,
      height: g.height,
      fonts: await brandFonts(),
      headers: { "Content-Disposition": `inline; filename="${opts.filename}"` },
    }
  );
}

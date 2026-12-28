import { ImageResponse } from "next/og";
import { SITE_NAME } from "@/lib/brand";
import { brandFonts, BRAND } from "@/lib/og-fonts";

export const alt = "What's the Rent? — guess the NYC rent";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const WINDOWS = [
  { x: 44, y: 78 }, { x: 89, y: 78 }, { x: 134, y: 78 },
  { x: 44, y: 123 }, { x: 89, y: 123 }, { x: 134, y: 123 },
  { x: 44, y: 168 }, { x: 89, y: 168 }, { x: 134, y: 168 },
];

export default async function Image() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          gap: 72,
          background: BRAND.bg,
          padding: "0 90px",
          fontFamily: "Instrument Sans",
        }}
      >
        <svg width="300" height="330" viewBox="0 0 200 220">
          <path d="M30 210 V58 L100 20 L170 58 V210 Z" fill="none" stroke={BRAND.ink} strokeWidth="3.5" strokeLinejoin="round" />
          <line x1="14" y1="210" x2="186" y2="210" stroke={BRAND.ink} strokeWidth="3.5" />
          {WINDOWS.map((w, i) => (
            <rect key={i} x={w.x} y={w.y} width="22" height="30" fill="none" stroke={BRAND.ink} strokeWidth="2" />
          ))}
          <rect x="88" y="182" width="24" height="28" fill="none" stroke={BRAND.ink} strokeWidth="2.5" />
        </svg>
        <div style={{ display: "flex", flexDirection: "column", maxWidth: 620 }}>
          <div style={{ display: "flex", fontSize: 24, letterSpacing: 4, textTransform: "uppercase", color: BRAND.muted, fontWeight: 600 }}>
            Daily NYC rent game
          </div>
          <div style={{ display: "flex", fontFamily: "Instrument Serif", fontSize: 104, color: BRAND.ink, lineHeight: 1, marginTop: 16 }}>
            {SITE_NAME}
          </div>
          <div style={{ display: "flex", fontSize: 34, color: BRAND.ink, marginTop: 24 }}>
            Study the listing. Guess the rent.
          </div>
          <div style={{ display: "flex", marginTop: 40, fontSize: 30, fontWeight: 600, color: BRAND.ink, borderBottom: `3px solid ${BRAND.gold}`, paddingBottom: 4, alignSelf: "flex-start" }}>
            game.resios.co
          </div>
        </div>
      </div>
    ),
    { ...size, fonts: await brandFonts() }
  );
}

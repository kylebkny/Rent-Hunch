import { BAND_LABEL, type WarmthBand } from "@/lib/scoring";

/** Bars lit per band: warmer = more ink. Exact also gets the gold accent. */
export const WARMTH_LEVEL: Record<WarmthBand, number> = {
  cold: 1,
  warm: 2,
  close: 3,
  veryClose: 4,
  exact: 4,
};

/**
 * Warmer/colder in ink weight instead of traffic-light colors: four rising
 * bars, lit up to the band's level. Inherits the surrounding text color, so
 * it reads on cream and on black panels.
 */
export function WarmthMeter({ band, className = "" }: { band: WarmthBand; className?: string }) {
  const level = WARMTH_LEVEL[band];
  return (
    <span
      role="img"
      aria-label={BAND_LABEL[band]}
      className={`inline-flex items-end gap-[2px] h-3.5 ${className}`}
    >
      {[0.35, 0.55, 0.78, 1].map((h, i) => (
        <span
          key={i}
          className={`w-[3px] rounded-[1px] ${
            i < level ? (band === "exact" ? "bg-gold" : "bg-current") : "bg-current opacity-20"
          }`}
          style={{ height: `${h * 100}%` }}
        />
      ))}
    </span>
  );
}

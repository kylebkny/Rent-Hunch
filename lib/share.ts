import { MAX_POSSIBLE_SCORE, type WarmthBand } from "@/lib/scoring";
import { SITE_NAME } from "@/lib/brand";

export interface ShareData {
  edition: number;
  score: number;
  bands: WarmthBand[];
  guessesUsed: number;
  /** Round-0 clues (already public in the game); never the rent. */
  neighborhood?: string;
  beds?: number;
  /** What's the Rent Wednesday round. */
  wildcard?: boolean;
}

// Warmer = taller block. Monochrome on purpose: no traffic-light colors.
const BLOCK: Record<WarmthBand, string> = {
  cold: "▂",
  warm: "▄",
  close: "▆",
  veryClose: "█",
  exact: "█",
};

const HEIGHT: Record<WarmthBand, number> = { cold: 0.3, warm: 0.5, close: 0.75, veryClose: 1, exact: 1 };

// Brand palette (resios.co .pub scope).
const BG = "#f3f1ec";
const INK = "#151513";
const MUTED = "#6e6c66";
const RULE = "#d9d6ce";
const GOLD = "#9a5f24";

function beds(n: number): string {
  return n === 0 ? "Studio" : `${n} bed`;
}

/**
 * The shareable result line. Non-spoiling: warmth blocks, score and the
 * round-0 clue, never the rent.
 *
 *   What's the Rent? #42
 *   Bushwick · 1 bed
 *   ▂▄▆█ 912/1000 in 4 guesses
 *   game.resios.co
 */
export function buildShareText({ edition, score, bands, guessesUsed, neighborhood, beds: b, wildcard }: ShareData): string {
  const trail = (bands.length ? bands : (["cold"] as WarmthBand[])).map((x) => BLOCK[x]).join("");
  const g = guessesUsed === 1 ? "1 guess" : `${guessesUsed} guesses`;
  const clue = neighborhood ? `${neighborhood}${b != null ? ` · ${beds(b)}` : ""}` : null;
  return [`${SITE_NAME} #${edition}${wildcard ? " · Wild card Wednesday" : ""}`, clue, `${trail} ${score}/${MAX_POSSIBLE_SCORE} in ${g}`, "game.resios.co"]
    .filter(Boolean)
    .join("\n");
}

function cssFont(varName: string, fallback: string): string {
  if (typeof document === "undefined") return fallback;
  const v = getComputedStyle(document.documentElement).getPropertyValue(varName).trim();
  return v || fallback;
}

/** Thin-line apartment facade, the game's motif. */
function drawBuilding(ctx: CanvasRenderingContext2D, cx: number, top: number, w: number, h: number) {
  const left = cx - w / 2;
  const right = cx + w / 2;
  const bottom = top + h;
  const roofY = top + h * 0.16;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 4;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(left, bottom);
  ctx.lineTo(left, roofY);
  ctx.lineTo(cx, top);
  ctx.lineTo(right, roofY);
  ctx.lineTo(right, bottom);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(left - 34, bottom);
  ctx.lineTo(right + 34, bottom);
  ctx.stroke();

  const cols = 3;
  const rows = 3;
  const marginX = w * 0.16;
  const gridTop = roofY + h * 0.1;
  const gridBottom = bottom - h * 0.24;
  const gapX = w * 0.09;
  const gapY = h * 0.07;
  const winW = (w - marginX * 2 - gapX * (cols - 1)) / cols;
  const winH = (gridBottom - gridTop - gapY * (rows - 1)) / rows;
  ctx.lineWidth = 2.5;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      ctx.strokeRect(left + marginX + c * (winW + gapX), gridTop + r * (winH + gapY), winW, winH);
    }
  }
  const doorW = w * 0.17;
  const doorH = h * 0.19;
  ctx.lineWidth = 3;
  ctx.strokeRect(cx - doorW / 2, bottom - doorH, doorW, doorH);
}

export async function renderResultCard(data: ShareData): Promise<Blob | null> {
  const size = 1080;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const serif = cssFont("--font-instrument-serif", "Georgia, serif");
  const sans = cssFont("--font-instrument-sans", "-apple-system, Helvetica, sans-serif");
  if (document.fonts?.ready) await document.fonts.ready;

  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, size, size);
  ctx.textAlign = "center";

  ctx.fillStyle = MUTED;
  ctx.font = `600 30px ${sans}`;
  ctx.fillText(`${data.wildcard ? "WILD CARD WEDNESDAY" : "DAILY NYC RENT GAME"} · #${data.edition}`, size / 2, 120);
  ctx.fillStyle = INK;
  ctx.font = `400 92px ${serif}`;
  ctx.fillText(SITE_NAME, size / 2, 215);

  drawBuilding(ctx, size / 2, 270, 240, 250);

  if (data.neighborhood) {
    ctx.fillStyle = MUTED;
    ctx.font = `500 34px ${sans}`;
    ctx.fillText(
      `${data.neighborhood}${data.beds != null ? ` · ${beds(data.beds)}` : ""}`,
      size / 2,
      585
    );
  }

  ctx.fillStyle = INK;
  ctx.font = `400 150px ${serif}`;
  ctx.fillText(String(data.score), size / 2, 745);
  ctx.fillStyle = MUTED;
  ctx.font = `500 34px ${sans}`;
  const g = data.guessesUsed === 1 ? "1 guess" : `${data.guessesUsed} guesses`;
  ctx.fillText(`of ${MAX_POSSIBLE_SCORE} · in ${g}`, size / 2, 800);

  // Warmth bars: taller and solid when warmer.
  const bands = data.bands.length ? data.bands : (["cold"] as WarmthBand[]);
  const barW = 26;
  const gap = 18;
  const maxH = 70;
  const totalW = bands.length * barW + (bands.length - 1) * gap;
  let x = (size - totalW) / 2;
  const base = 910;
  for (const band of bands) {
    const h = maxH * HEIGHT[band];
    ctx.fillStyle = band === "exact" ? GOLD : INK;
    ctx.fillRect(x, base - h, barW, h);
    x += barW + gap;
  }

  ctx.strokeStyle = RULE;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(140, 950);
  ctx.lineTo(size - 140, 950);
  ctx.stroke();

  ctx.fillStyle = INK;
  ctx.font = `600 36px ${sans}`;
  ctx.fillText("game.resios.co", size / 2, 1010);

  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), "image/png"));
}

export async function shareResult(data: ShareData): Promise<"shared" | "copied" | "downloaded" | "failed"> {
  const text = buildShareText(data);
  const blob = await renderResultCard(data);

  if (blob) {
    const file = new File([blob], "whats-the-rent.png", { type: "image/png" });
    const nav = navigator as Navigator & { canShare?: (data: { files: File[] }) => boolean };
    if (nav.canShare?.({ files: [file] }) && navigator.share) {
      try {
        await navigator.share({ files: [file], title: SITE_NAME, text });
        return "shared";
      } catch {
        // Cancelled or failed — fall through.
      }
    }
  }

  if (navigator.share) {
    try {
      await navigator.share({ title: SITE_NAME, text });
      return "shared";
    } catch {
      // Fall through.
    }
  }

  // Desktop: the text line is what people paste into chats.
  try {
    await navigator.clipboard.writeText(text);
    return "copied";
  } catch {
    // Fall through to download.
  }

  if (blob) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `whats-the-rent-${data.edition}.png`;
    a.click();
    URL.revokeObjectURL(url);
    return "downloaded";
  }
  return "failed";
}

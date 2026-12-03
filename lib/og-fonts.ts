import "server-only";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

/** Brand fonts for ImageResponse (Satori needs TTF data, not CSS). */
export async function brandFonts() {
  const dir = join(process.cwd(), "assets/fonts");
  const [serif, sans, sansSemi] = await Promise.all([
    readFile(join(dir, "InstrumentSerif-Regular.ttf")),
    readFile(join(dir, "InstrumentSans-Regular.ttf")),
    readFile(join(dir, "InstrumentSans-SemiBold.ttf")),
  ]);
  return [
    { name: "Instrument Serif", data: serif, weight: 400 as const, style: "normal" as const },
    { name: "Instrument Sans", data: sans, weight: 400 as const, style: "normal" as const },
    { name: "Instrument Sans", data: sansSemi, weight: 600 as const, style: "normal" as const },
  ];
}

export const BRAND = {
  bg: "#f3f1ec",
  ink: "#151513",
  muted: "#6e6c66",
  rule: "#d9d6ce",
  img: "#dedbd3",
  gold: "#9a5f24",
  panelText: "#f3f1ec",
  panel2: "#a9a59c",
};

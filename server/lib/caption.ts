// Render a caption line to a transparent PNG strip (1080px wide) that ffmpeg
// overlays onto the reframed video. This keeps caption burning working on any
// ffmpeg build with the `overlay` filter -- it does not require libass /
// freetype / drawtext, which several ffmpeg builds omit. Text rendering is done
// in-process with @napi-rs/canvas (prebuilt, no system libraries required).

import { createCanvas, GlobalFonts, type SKRSContext2D } from "@napi-rs/canvas";
import { writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { OUTPUT_WIDTH } from "../../shared/types.js";
import type { CaptionStyle } from "../../shared/types.js";

// Register a bundled/system font under a stable family name so rendering is
// consistent across macOS (dev) and Debian slim (Docker). First existing wins.
const FONT_FAMILY = "ClipwrightSans";
let fontRegistered = false;
function ensureFont(): string {
  if (fontRegistered) return FONT_FAMILY;
  const candidates = [
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", // Debian (Docker)
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    "/System/Library/Fonts/Supplemental/Arial Bold.ttf", // macOS
    "/System/Library/Fonts/Supplemental/Arial.ttf",
    "/Library/Fonts/Arial.ttf",
  ];
  for (const f of candidates) {
    if (existsSync(f)) {
      try {
        GlobalFonts.registerFromPath(f, FONT_FAMILY);
        fontRegistered = true;
        return FONT_FAMILY;
      } catch {
        // try the next candidate
      }
    }
  }
  // Fall back to whatever default the canvas backend provides.
  fontRegistered = true;
  return "sans-serif";
}

export interface CaptionImage {
  filePath: string;
  width: number;
  height: number;
}

function wrapLines(
  ctx: SKRSContext2D,
  text: string,
  maxWidth: number
): string[] {
  const out: string[] = [];
  // Respect explicit line breaks from the cue, then word-wrap each.
  for (const rawLine of text.split("\n")) {
    const words = rawLine.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) continue;
    let current = words[0]!;
    for (let i = 1; i < words.length; i++) {
      const candidate = `${current} ${words[i]}`;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        out.push(current);
        current = words[i]!;
      }
    }
    out.push(current);
  }
  return out.length > 0 ? out : [text];
}

/**
 * Render one caption's text to a transparent PNG and write it to disk.
 * The strip is OUTPUT_WIDTH (1080) wide; height is sized to the wrapped text.
 * When `style.box` is set, a translucent rounded box is drawn behind the text;
 * otherwise the text is stroked for contrast against arbitrary video.
 */
export async function renderCaptionImage(
  text: string,
  style: CaptionStyle,
  outPath: string
): Promise<CaptionImage> {
  const family = ensureFont();
  const width = OUTPUT_WIDTH;
  const fontSize = Math.round(style.fontSize);
  const sidePad = 48;
  const lineHeight = Math.round(fontSize * 1.28);
  const boxPadX = 28;
  const boxPadY = 18;

  // Measure with a temporary context.
  const measureCanvas = createCanvas(width, lineHeight);
  const mctx = measureCanvas.getContext("2d");
  mctx.font = `${fontSize}px "${family}"`;
  const maxTextWidth = width - sidePad * 2 - boxPadX * 2;
  const lines = wrapLines(mctx, text.replace(/\s+/g, " ").trim() || " ", maxTextWidth);

  const textBlockHeight = lines.length * lineHeight;
  const height = textBlockHeight + boxPadY * 2 + 8;

  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");
  ctx.font = `${fontSize}px "${family}"`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  // Widest line, to size the background box.
  let widest = 0;
  for (const l of lines) widest = Math.max(widest, ctx.measureText(l).width);

  if (style.box) {
    const boxW = Math.min(width - sidePad, widest + boxPadX * 2);
    const boxH = textBlockHeight + boxPadY * 2;
    const boxX = (width - boxW) / 2;
    const boxY = (height - boxH) / 2;
    const r = 14;
    ctx.fillStyle = "rgba(0,0,0,0.55)";
    ctx.beginPath();
    ctx.moveTo(boxX + r, boxY);
    ctx.arcTo(boxX + boxW, boxY, boxX + boxW, boxY + boxH, r);
    ctx.arcTo(boxX + boxW, boxY + boxH, boxX, boxY + boxH, r);
    ctx.arcTo(boxX, boxY + boxH, boxX, boxY, r);
    ctx.arcTo(boxX, boxY, boxX + boxW, boxY, r);
    ctx.closePath();
    ctx.fill();
  }

  const startY = (height - textBlockHeight) / 2 + lineHeight / 2;
  ctx.fillStyle = "#ffffff";
  ctx.strokeStyle = "rgba(0,0,0,0.85)";
  ctx.lineWidth = Math.max(2, Math.round(fontSize / 12));
  ctx.lineJoin = "round";
  for (let i = 0; i < lines.length; i++) {
    const y = startY + i * lineHeight;
    if (!style.box) ctx.strokeText(lines[i]!, width / 2, y);
    ctx.fillText(lines[i]!, width / 2, y);
  }

  await writeFile(outPath, canvas.toBuffer("image/png"));
  return { filePath: path.basename(outPath), width, height };
}

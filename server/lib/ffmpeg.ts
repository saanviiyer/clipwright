// Pure builders for the ffmpeg reframe + caption-overlay pipeline. No process
// spawning here -- these produce the filtergraph string and argv array so they
// can be unit tested. The runner in render.ts renders the caption PNGs (see
// caption.ts) and calls these.
//
// Captions are burned by overlaying pre-rendered transparent PNG strips with
// time-gated `overlay` filters. This works on any ffmpeg build with the
// `overlay` filter and does not depend on libass/freetype/drawtext (which some
// ffmpeg builds omit).

import {
  OUTPUT_WIDTH,
  OUTPUT_HEIGHT,
  type CaptionPosition,
  type ReframeMode,
} from "../../shared/types.js";

/** 9:16 target dimensions, and helpers for the aspect math. */
export const TARGET = { width: OUTPUT_WIDTH, height: OUTPUT_HEIGHT } as const;

/** Aspect ratio of the output frame (9/16 = 0.5625). */
export function targetAspectRatio(): number {
  return TARGET.width / TARGET.height;
}

/** True when width:height is 9:16 within a small tolerance. */
export function isNineBySixteen(width: number, height: number): boolean {
  if (width <= 0 || height <= 0) return false;
  return Math.abs(width / height - 9 / 16) < 1e-3;
}

/** Margin from the bottom edge for bottom-anchored captions, in px. */
export const BOTTOM_MARGIN = 90;

/**
 * The ffmpeg overlay `y` expression for a caption position. `H` is the main
 * (1920px) height and `h` is the caption strip height, both resolved by ffmpeg.
 */
export function captionYExpr(position: CaptionPosition): string {
  return position === "center" ? "(H-h)/2" : `H-h-${BOTTOM_MARGIN}`;
}

/**
 * Build the reframe segment: consumes [0:v] and produces [outLabel] as a
 * 1080x1920 frame. "crop" center-crops to fill; "blur" scales to fit over a
 * blurred, filled copy of itself.
 */
export function reframeSegment(mode: ReframeMode, outLabel: string): string {
  const w = TARGET.width;
  const h = TARGET.height;
  if (mode === "blur") {
    return (
      `[0:v]split=2[bg][fg];` +
      `[bg]scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},boxblur=20:5[bgb];` +
      `[fg]scale=${w}:${h}:force_original_aspect_ratio=decrease[fgs];` +
      `[bgb][fgs]overlay=(W-w)/2:(H-h)/2[${outLabel}]`
    );
  }
  return `[0:v]scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h}[${outLabel}]`;
}

export interface CaptionOverlay {
  /** ffmpeg input index of this caption's PNG (main video is input 0) */
  inputIndex: number;
  start: number;
  end: number;
  position: CaptionPosition;
}

export interface FilterGraphOptions {
  reframe: ReframeMode;
  captions: CaptionOverlay[];
}

/**
 * Build the full -filter_complex string: reframe [0:v] to 1080x1920, then chain
 * one time-gated overlay per caption image, ending at a labeled [vout] stream.
 */
export function buildFilterGraph(opts: FilterGraphOptions): string {
  const parts: string[] = [];
  const sorted = [...opts.captions].sort((a, b) => a.start - b.start);

  if (sorted.length === 0) {
    // No captions: reframe straight to [vout].
    return reframeSegment(opts.reframe, "vout");
  }

  parts.push(reframeSegment(opts.reframe, "base"));

  let prev = "base";
  sorted.forEach((cap, i) => {
    const outLabel = i === sorted.length - 1 ? "vout" : `ov${i}`;
    const y = captionYExpr(cap.position);
    // enable expr wrapped in single quotes so its commas aren't read as filter
    // separators inside the filtergraph.
    const enable = `enable='between(t,${cap.start.toFixed(3)},${cap.end.toFixed(3)})'`;
    parts.push(
      `[${prev}][${cap.inputIndex}:v]overlay=(W-w)/2:${y}:${enable}[${outLabel}]`
    );
    prev = outLabel;
  });

  return parts.join(";");
}

export interface RenderArgsOptions {
  inputPath: string;
  outputPath: string;
  startSec: number;
  endSec: number;
  /** absolute or cwd-relative paths of caption PNGs, in overlay order */
  captionImagePaths: string[];
  filterGraph: string;
}

/**
 * Build the full ffmpeg argv for cutting [startSec, endSec], reframing, and
 * overlaying caption images. Input-side -ss with re-encode gives an accurate,
 * frame-decoded cut whose output timeline starts at 0 (so overlay timings and
 * offset cues align). Caption PNGs are added as extra inputs after the video.
 */
export function buildRenderArgs(opts: RenderArgsOptions): string[] {
  const duration = Math.max(0, opts.endSec - opts.startSec);
  const args = ["-y", "-ss", opts.startSec.toFixed(3), "-i", opts.inputPath];

  // Caption images as additional inputs (single-frame PNGs; overlay repeats the
  // last frame for the clip's duration, and `enable` gates visibility).
  for (const img of opts.captionImagePaths) {
    args.push("-i", img);
  }

  args.push(
    "-t",
    duration.toFixed(3),
    "-filter_complex",
    opts.filterGraph,
    "-map",
    "[vout]",
    // Optional audio: "?" makes the mapping non-fatal if there is no audio.
    "-map",
    "0:a:0?",
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-crf",
    "20",
    "-pix_fmt",
    "yuv420p",
    "-c:a",
    "aac",
    "-b:a",
    "128k",
    "-movflags",
    "+faststart",
    opts.outputPath
  );
  return args;
}

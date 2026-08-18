// ffmpeg / ffprobe process runners. Uses child_process to shell out to the
// binaries on PATH (ffmpeg 8.x expected). The argument construction lives in
// ffmpeg.ts (pure, tested); this module only spawns and captures.

import { spawn } from "node:child_process";
import path from "node:path";
import { cuesForSegment, type Cue } from "../../shared/subtitles.js";
import type { CaptionStyle, ReframeMode } from "../../shared/types.js";
import {
  buildFilterGraph,
  buildRenderArgs,
  type CaptionOverlay,
} from "./ffmpeg.js";
import { renderCaptionImage } from "./caption.js";

const FFMPEG = process.env.FFMPEG_PATH || "ffmpeg";
const FFPROBE = process.env.FFPROBE_PATH || "ffprobe";

export interface ProbeResult {
  width: number;
  height: number;
  durationSec: number;
  hasAudio: boolean;
}

function run(
  cmd: string,
  args: string[],
  cwd?: string
): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += d.toString()));
    child.stderr.on("data", (d) => (stderr += d.toString()));
    child.on("error", reject);
    child.on("close", (code) => resolve({ code: code ?? -1, stdout, stderr }));
  });
}

/** Probe a video file for dimensions, duration, and whether it has audio. */
export async function probeVideo(inputPath: string): Promise<ProbeResult> {
  const { code, stdout, stderr } = await run(FFPROBE, [
    "-v",
    "error",
    "-print_format",
    "json",
    "-show_streams",
    "-show_format",
    inputPath,
  ]);
  if (code !== 0) {
    throw new Error(`ffprobe failed: ${stderr.trim() || `exit ${code}`}`);
  }
  const parsed = JSON.parse(stdout) as {
    streams?: Array<{ codec_type?: string; width?: number; height?: number }>;
    format?: { duration?: string };
  };
  const streams = parsed.streams ?? [];
  const video = streams.find((s) => s.codec_type === "video");
  const hasAudio = streams.some((s) => s.codec_type === "audio");
  if (!video || !video.width || !video.height) {
    throw new Error("No video stream found in the uploaded file.");
  }
  return {
    width: video.width,
    height: video.height,
    durationSec: Number(parsed.format?.duration ?? 0) || 0,
    hasAudio,
  };
}

export interface RenderClipOptions {
  inputPath: string;
  outputPath: string;
  /** work directory where the temp .srt is written and ffmpeg runs */
  workDir: string;
  startSec: number;
  endSec: number;
  reframe: ReframeMode;
  caption: CaptionStyle;
  cues: Cue[];
  hasAudio: boolean;
}

export interface RenderClipResult {
  outputPath: string;
  burnedCaptions: boolean;
  args: string[];
}

/**
 * Render one 9:16 short: cut the segment, reframe, and burn the overlapping
 * captions. Captions are rendered to transparent PNG strips (offset to the
 * clip's timeline) and overlaid with time-gated overlay filters -- portable
 * across ffmpeg builds that lack libass/drawtext. ffmpeg runs with cwd set to
 * workDir so the caption PNGs can be referenced by basename.
 */
export async function renderClip(opts: RenderClipOptions): Promise<RenderClipResult> {
  const segCues = cuesForSegment(opts.cues, opts.startSec, opts.endSec);

  // Render one caption PNG per overlapping cue. Video is ffmpeg input 0, so the
  // caption images occupy input indices 1..N.
  const captionImagePaths: string[] = [];
  const captions: CaptionOverlay[] = [];
  for (let i = 0; i < segCues.length; i++) {
    const cue = segCues[i]!;
    const fileName = `cap-${i}.png`;
    await renderCaptionImage(cue.text, opts.caption, path.join(opts.workDir, fileName));
    captionImagePaths.push(fileName);
    captions.push({
      inputIndex: i + 1,
      start: cue.start,
      end: cue.end,
      position: opts.caption.position,
    });
  }

  const filterGraph = buildFilterGraph({ reframe: opts.reframe, captions });

  const args = buildRenderArgs({
    inputPath: opts.inputPath,
    outputPath: opts.outputPath,
    startSec: opts.startSec,
    endSec: opts.endSec,
    captionImagePaths,
    filterGraph,
  });

  const { code, stderr } = await run(FFMPEG, args, opts.workDir);
  if (code !== 0) {
    throw new Error(`ffmpeg failed: ${stderr.split("\n").slice(-6).join("\n").trim()}`);
  }

  return {
    outputPath: opts.outputPath,
    burnedCaptions: captions.length > 0,
    args,
  };
}

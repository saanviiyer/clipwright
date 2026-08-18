// Pure subtitle logic: parse .srt / .vtt into cues, select + offset cues for a
// segment, and serialize cues back to .srt. No I/O, no side effects -- unit tested.

export interface Cue {
  /** start time in seconds */
  start: number;
  /** end time in seconds */
  end: number;
  /** caption text (may contain line breaks) */
  text: string;
}

/**
 * Parse a timestamp like "00:01:02,500" (SRT) or "00:01:02.500" (VTT) or
 * "01:02.500" (VTT short form) into seconds. Returns NaN if unparseable.
 */
export function parseTimestamp(raw: string): number {
  const t = raw.trim().replace(",", ".");
  const parts = t.split(":");
  if (parts.length < 2 || parts.length > 3) return NaN;
  let hours = 0;
  let minutes = 0;
  let seconds = 0;
  if (parts.length === 3) {
    hours = Number(parts[0]);
    minutes = Number(parts[1]);
    seconds = Number(parts[2]);
  } else {
    minutes = Number(parts[0]);
    seconds = Number(parts[1]);
  }
  if ([hours, minutes, seconds].some((n) => Number.isNaN(n))) return NaN;
  return hours * 3600 + minutes * 60 + seconds;
}

/** Format seconds as an SRT timestamp "HH:MM:SS,mmm". */
export function formatSrtTimestamp(totalSeconds: number): string {
  const clamped = Math.max(0, totalSeconds);
  const ms = Math.round(clamped * 1000);
  const hours = Math.floor(ms / 3_600_000);
  const minutes = Math.floor((ms % 3_600_000) / 60_000);
  const seconds = Math.floor((ms % 60_000) / 1000);
  const millis = ms % 1000;
  const pad = (n: number, width = 2) => String(n).padStart(width, "0");
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)},${pad(millis, 3)}`;
}

const TIME_LINE =
  /(\d{1,2}:)?\d{1,2}:\d{2}[.,]\d{1,3}\s*-->\s*(\d{1,2}:)?\d{1,2}:\d{2}[.,]\d{1,3}/;

function parseCueBlock(lines: string[]): Cue | null {
  // A block may start with a numeric index (SRT) or a cue identifier (VTT);
  // find the line containing the "-->" arrow.
  const arrowIdx = lines.findIndex((l) => l.includes("-->"));
  if (arrowIdx === -1) return null;
  const arrowLine = lines[arrowIdx];
  if (!arrowLine || !TIME_LINE.test(arrowLine)) return null;
  const [startRaw, rest] = arrowLine.split("-->");
  if (startRaw === undefined || rest === undefined) return null;
  // VTT can append cue settings after the end time (e.g. "align:start"); strip them.
  const endRaw = rest.trim().split(/\s+/)[0] ?? "";
  const start = parseTimestamp(startRaw);
  const end = parseTimestamp(endRaw);
  if (Number.isNaN(start) || Number.isNaN(end)) return null;
  const text = lines
    .slice(arrowIdx + 1)
    .join("\n")
    .trim();
  if (!text) return null;
  return { start, end, text };
}

/**
 * Parse SRT or WebVTT text into an ordered list of cues. Tolerant of both
 * comma and dot decimal separators, VTT headers, and BOM. Malformed blocks are
 * skipped rather than throwing.
 */
export function parseSubtitles(input: string): Cue[] {
  const normalized = input.replace(/^﻿/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const blocks = normalized.split(/\n{2,}/);
  const cues: Cue[] = [];
  for (const block of blocks) {
    const lines = block.split("\n");
    // Skip the WEBVTT header block and NOTE/STYLE/REGION blocks.
    const first = (lines[0] ?? "").trim();
    if (/^WEBVTT/i.test(first)) continue;
    if (/^(NOTE|STYLE|REGION)\b/.test(first)) continue;
    const cue = parseCueBlock(lines);
    if (cue) cues.push(cue);
  }
  return cues.sort((a, b) => a.start - b.start);
}

/**
 * Select the cues overlapping [startSec, endSec], clamp them to the segment
 * window, and offset their timestamps so the segment start becomes t=0.
 * Returns cues suitable for burning into a trimmed clip.
 */
export function cuesForSegment(cues: Cue[], startSec: number, endSec: number): Cue[] {
  if (endSec <= startSec) return [];
  const out: Cue[] = [];
  for (const cue of cues) {
    // overlap test
    if (cue.end <= startSec || cue.start >= endSec) continue;
    const clampedStart = Math.max(cue.start, startSec);
    const clampedEnd = Math.min(cue.end, endSec);
    if (clampedEnd <= clampedStart) continue;
    out.push({
      start: clampedStart - startSec,
      end: clampedEnd - startSec,
      text: cue.text,
    });
  }
  return out;
}

/** Serialize cues to SRT text (1-indexed, comma decimal separators). */
export function cuesToSrt(cues: Cue[]): string {
  return cues
    .map((cue, i) => {
      const idx = i + 1;
      const time = `${formatSrtTimestamp(cue.start)} --> ${formatSrtTimestamp(cue.end)}`;
      return `${idx}\n${time}\n${cue.text}`;
    })
    .join("\n\n")
    .concat("\n");
}

/** Total duration covered by the transcript, in seconds (0 if empty). */
export function transcriptDuration(cues: Cue[]): number {
  return cues.reduce((max, c) => Math.max(max, c.end), 0);
}

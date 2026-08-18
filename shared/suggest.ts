// Deterministic, transcript-derived segment suggestions. Used as the mock
// fallback when no ANTHROPIC_API_KEY is set, and as the shape the LLM must
// return. Pure and unit tested -- no lorem ipsum, everything is derived from
// the real cue text.

import type { Cue } from "./subtitles.js";
import type { SegmentSuggestion } from "./types.js";

// Common English stopwords, so salience scoring favors content words.
const STOPWORDS = new Set([
  "the", "a", "an", "and", "or", "but", "if", "then", "so", "of", "to", "in",
  "on", "at", "for", "with", "as", "is", "are", "was", "were", "be", "been",
  "it", "its", "this", "that", "these", "those", "i", "you", "he", "she", "we",
  "they", "me", "him", "her", "us", "them", "my", "your", "our", "their", "do",
  "does", "did", "have", "has", "had", "will", "would", "can", "could", "just",
  "not", "no", "yes", "up", "out", "about", "into", "than", "too", "very", "s",
  "t", "here", "there", "what", "when", "where", "how", "all", "some", "one",
]);

/** Words in a cue that look like content (length >= 4, not a stopword). */
function contentWords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s']/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !STOPWORDS.has(w));
}

/** First sentence (or the whole text) of a cue, trimmed to a caption length. */
function toCaption(text: string, max = 60): string {
  const oneLine = text.replace(/\s+/g, " ").trim();
  const sentence = oneLine.split(/(?<=[.!?])\s/)[0] ?? oneLine;
  const base = sentence.length > 8 ? sentence : oneLine;
  if (base.length <= max) return base;
  return base.slice(0, max - 1).trimEnd() + "…";
}

export interface SuggestOptions {
  /** target clip length lower bound, seconds */
  minLen?: number;
  /** target clip length upper bound, seconds */
  maxLen?: number;
  /** maximum number of suggestions to return */
  count?: number;
}

/**
 * Build short-worthy segment suggestions from a transcript. Scores each cue by
 * content-word density and keyword salience, then grows a ~15-60s window around
 * the highest-scoring cues, keeping windows non-overlapping.
 */
export function suggestSegments(
  cues: Cue[],
  opts: SuggestOptions = {}
): SegmentSuggestion[] {
  const minLen = opts.minLen ?? 15;
  const maxLen = opts.maxLen ?? 60;
  const count = opts.count ?? 4;
  if (cues.length === 0) return [];

  // Global keyword salience: how often each content word appears.
  const freq = new Map<string, number>();
  for (const cue of cues) {
    for (const w of contentWords(cue.text)) {
      freq.set(w, (freq.get(w) ?? 0) + 1);
    }
  }

  // Score each cue: content-word count plus the salience of its rarer-but-
  // recurring keywords, normalized by duration so we favor dense moments.
  const scored = cues.map((cue, index) => {
    const words = contentWords(cue.text);
    const salience = words.reduce((s, w) => s + Math.log1p(freq.get(w) ?? 0), 0);
    const duration = Math.max(1, cue.end - cue.start);
    const score = (words.length + salience) / Math.sqrt(duration);
    return { index, cue, score };
  });

  const byScore = [...scored].sort((a, b) => b.score - a.score);

  const chosen: SegmentSuggestion[] = [];
  const usedRanges: Array<[number, number]> = [];

  const overlaps = (start: number, end: number) =>
    usedRanges.some(([s, e]) => start < e && end > s);

  for (const seed of byScore) {
    if (chosen.length >= count) break;

    // Grow a window forward from the seed cue until we reach the target length.
    let startSec = seed.cue.start;
    let endSec = seed.cue.end;
    let j = seed.index + 1;
    while (j < cues.length && cues[j]!.end - startSec <= maxLen) {
      endSec = cues[j]!.end;
      if (endSec - startSec >= minLen) break;
      j += 1;
    }
    // If still too short, extend backward.
    let k = seed.index - 1;
    while (endSec - startSec < minLen && k >= 0 && endSec - cues[k]!.start <= maxLen) {
      startSec = cues[k]!.start;
      k -= 1;
    }

    endSec = Math.min(endSec, startSec + maxLen);
    if (endSec - startSec < Math.min(minLen, 3)) continue; // too short to matter
    if (overlaps(startSec, endSec)) continue;

    usedRanges.push([startSec, endSec]);
    chosen.push({
      startSec: Number(startSec.toFixed(2)),
      endSec: Number(endSec.toFixed(2)),
      hook: `Strong hook: opens on "${toCaption(seed.cue.text, 40)}"`,
      suggestedCaption: toCaption(seed.cue.text),
    });
  }

  return chosen.sort((a, b) => a.startSec - b.startSec);
}

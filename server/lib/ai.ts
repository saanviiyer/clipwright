// Segment suggestions via Claude, with a deterministic mock fallback when
// ANTHROPIC_API_KEY is not set. The mock derives real suggestions from the
// transcript (see shared/suggest.ts) -- never lorem ipsum.

import Anthropic from "@anthropic-ai/sdk";
import type { Cue } from "../../shared/subtitles.js";
import type { SegmentSuggestion } from "../../shared/types.js";
import { suggestSegments } from "../../shared/suggest.js";

const MODEL = "claude-sonnet-5";

export function isMockMode(): boolean {
  return !process.env.ANTHROPIC_API_KEY;
}

function clampSuggestions(
  raw: unknown,
  transcriptEnd: number
): SegmentSuggestion[] {
  if (!Array.isArray(raw)) return [];
  const out: SegmentSuggestion[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const o = item as Record<string, unknown>;
    const startSec = Number(o.startSec);
    const endSec = Number(o.endSec);
    if (!Number.isFinite(startSec) || !Number.isFinite(endSec)) continue;
    if (endSec <= startSec) continue;
    out.push({
      startSec: Math.max(0, startSec),
      endSec: Math.min(endSec, transcriptEnd || endSec),
      hook: typeof o.hook === "string" ? o.hook : "",
      suggestedCaption:
        typeof o.suggestedCaption === "string" ? o.suggestedCaption : "",
    });
  }
  return out;
}

function extractJsonArray(text: string): unknown {
  const start = text.indexOf("[");
  const end = text.lastIndexOf("]");
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
}

export interface SuggestResult {
  suggestions: SegmentSuggestion[];
  mock: boolean;
}

/**
 * Suggest short-worthy segments from a transcript. Sends the cues to Claude
 * when a key is configured; otherwise falls back to the deterministic,
 * transcript-derived heuristic.
 */
export async function suggestFromTranscript(cues: Cue[]): Promise<SuggestResult> {
  const transcriptEnd = cues.reduce((m, c) => Math.max(m, c.end), 0);

  if (isMockMode()) {
    return { suggestions: suggestSegments(cues), mock: true };
  }

  const client = new Anthropic();
  const transcriptText = cues
    .map((c) => `[${c.start.toFixed(1)}-${c.end.toFixed(1)}] ${c.text.replace(/\s+/g, " ")}`)
    .join("\n");

  const system =
    "You help an indie filmmaker find the most short-worthy segments of their own longform video for vertical promo clips. " +
    "Return ONLY a JSON array. Each element: {\"startSec\": number, \"endSec\": number, \"hook\": string, \"suggestedCaption\": string}. " +
    "Target 15-60 second clips, each with a strong opening hook. Use timestamps that exist in the transcript. Return 3-6 segments.";

  try {
    const resp = await client.messages.create({
      model: MODEL,
      max_tokens: 2000,
      system,
      messages: [
        {
          role: "user",
          content:
            "Transcript (each line is [start-end] text):\n\n" +
            transcriptText +
            "\n\nReturn the JSON array of suggested segments.",
        },
      ],
    });
    const textBlock = resp.content.find((b) => b.type === "text");
    const text = textBlock && textBlock.type === "text" ? textBlock.text : "";
    const parsed = extractJsonArray(text);
    const suggestions = clampSuggestions(parsed, transcriptEnd);
    if (suggestions.length === 0) {
      // Model returned nothing usable -- fall back rather than failing.
      return { suggestions: suggestSegments(cues), mock: false };
    }
    return { suggestions, mock: false };
  } catch {
    // Any API error falls back to the deterministic heuristic.
    return { suggestions: suggestSegments(cues), mock: false };
  }
}

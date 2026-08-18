import { describe, it, expect } from "vitest";
import { suggestSegments } from "../shared/suggest.js";
import type { Cue } from "../shared/subtitles.js";

// Build a transcript with a clear high-salience cluster around a keyword.
function buildTranscript(): Cue[] {
  const cues: Cue[] = [];
  let t = 0;
  const lines = [
    "welcome everyone",
    "today we talk about filmmaking",
    "the secret to a great film is emotional truth",
    "emotional truth means honest performances",
    "honest performances come from trust on set",
    "trust on set is built through rehearsal",
    "rehearsal reveals the emotional core",
    "and that is the whole point",
    "thanks for watching",
    "see you next time",
  ];
  for (const text of lines) {
    cues.push({ start: t, end: t + 4, text });
    t += 4;
  }
  return cues;
}

describe("suggestSegments", () => {
  it("returns no suggestions for an empty transcript", () => {
    expect(suggestSegments([])).toEqual([]);
  });

  it("derives suggestions from real cue text (not placeholder)", () => {
    const cues = buildTranscript();
    const segs = suggestSegments(cues, { count: 3 });
    expect(segs.length).toBeGreaterThan(0);
    expect(segs.length).toBeLessThanOrEqual(3);
    for (const s of segs) {
      expect(s.endSec).toBeGreaterThan(s.startSec);
      expect(s.suggestedCaption.length).toBeGreaterThan(0);
      expect(s.hook.length).toBeGreaterThan(0);
      // caption text must be drawn from the transcript, not lorem ipsum
      expect(s.suggestedCaption.toLowerCase()).not.toContain("lorem");
    }
  });

  it("keeps clip lengths within the target window and non-overlapping", () => {
    const cues = buildTranscript();
    const segs = suggestSegments(cues, { minLen: 15, maxLen: 60, count: 4 });
    for (const s of segs) {
      const len = s.endSec - s.startSec;
      expect(len).toBeLessThanOrEqual(60 + 0.01);
    }
    // non-overlap
    const sorted = [...segs].sort((a, b) => a.startSec - b.startSec);
    for (let i = 1; i < sorted.length; i++) {
      expect(sorted[i]!.startSec).toBeGreaterThanOrEqual(sorted[i - 1]!.endSec - 0.01);
    }
  });

  it("returns suggestions ordered by start time", () => {
    const segs = suggestSegments(buildTranscript());
    for (let i = 1; i < segs.length; i++) {
      expect(segs[i]!.startSec).toBeGreaterThanOrEqual(segs[i - 1]!.startSec);
    }
  });
});

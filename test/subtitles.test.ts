import { describe, it, expect } from "vitest";
import {
  parseSubtitles,
  parseTimestamp,
  formatSrtTimestamp,
  cuesForSegment,
  cuesToSrt,
} from "../shared/subtitles.js";

describe("parseTimestamp", () => {
  it("parses SRT comma timestamps", () => {
    expect(parseTimestamp("00:01:02,500")).toBeCloseTo(62.5, 3);
  });
  it("parses VTT dot timestamps", () => {
    expect(parseTimestamp("00:01:02.250")).toBeCloseTo(62.25, 3);
  });
  it("parses short mm:ss.mmm form", () => {
    expect(parseTimestamp("01:02.000")).toBeCloseTo(62, 3);
  });
  it("returns NaN for garbage", () => {
    expect(Number.isNaN(parseTimestamp("nope"))).toBe(true);
  });
});

describe("formatSrtTimestamp", () => {
  it("round-trips through parseTimestamp", () => {
    expect(formatSrtTimestamp(62.5)).toBe("00:01:02,500");
    expect(parseTimestamp(formatSrtTimestamp(3723.125))).toBeCloseTo(3723.125, 3);
  });
});

describe("parseSubtitles (SRT)", () => {
  const srt = `1
00:00:00,000 --> 00:00:02,000
Hello world

2
00:00:02,500 --> 00:00:05,000
Second line
with a break
`;
  it("parses cues with times and multi-line text", () => {
    const cues = parseSubtitles(srt);
    expect(cues).toHaveLength(2);
    expect(cues[0]).toEqual({ start: 0, end: 2, text: "Hello world" });
    expect(cues[1]!.text).toBe("Second line\nwith a break");
    expect(cues[1]!.start).toBeCloseTo(2.5, 3);
  });
});

describe("parseSubtitles (VTT)", () => {
  const vtt = `WEBVTT

NOTE this is a note

00:00:01.000 --> 00:00:03.000 align:start
Intro caption

00:00:03.500 --> 00:00:06.000
Another caption
`;
  it("skips WEBVTT header and NOTE, parses cues, ignores cue settings", () => {
    const cues = parseSubtitles(vtt);
    expect(cues).toHaveLength(2);
    expect(cues[0]).toEqual({ start: 1, end: 3, text: "Intro caption" });
    expect(cues[1]!.start).toBeCloseTo(3.5, 3);
  });
});

describe("parseSubtitles resilience", () => {
  it("skips malformed blocks and sorts by start", () => {
    const messy = `1
not a timestamp
bad block

2
00:00:05,000 --> 00:00:06,000
Later

3
00:00:01,000 --> 00:00:02,000
Earlier
`;
    const cues = parseSubtitles(messy);
    expect(cues).toHaveLength(2);
    expect(cues[0]!.text).toBe("Earlier");
    expect(cues[1]!.text).toBe("Later");
  });
});

describe("cuesForSegment", () => {
  const cues = [
    { start: 0, end: 2, text: "a" },
    { start: 2, end: 4, text: "b" },
    { start: 4, end: 6, text: "c" },
    { start: 6, end: 8, text: "d" },
  ];
  it("selects overlapping cues and offsets to clip start", () => {
    const seg = cuesForSegment(cues, 2, 6);
    expect(seg).toHaveLength(2);
    expect(seg[0]).toEqual({ start: 0, end: 2, text: "b" });
    expect(seg[1]).toEqual({ start: 2, end: 4, text: "c" });
  });
  it("clamps partially-overlapping cues to the segment window", () => {
    const seg = cuesForSegment(cues, 1, 5);
    // cue a (0-2) -> 0..1, cue b (2-4) -> 1..3, cue c (4-6) -> 3..4
    expect(seg).toHaveLength(3);
    expect(seg[0]).toEqual({ start: 0, end: 1, text: "a" });
    expect(seg[2]).toEqual({ start: 3, end: 4, text: "c" });
  });
  it("returns empty for an inverted or empty window", () => {
    expect(cuesForSegment(cues, 5, 5)).toEqual([]);
    expect(cuesForSegment(cues, 6, 2)).toEqual([]);
  });
});

describe("cuesToSrt", () => {
  it("serializes cues to valid, re-parseable SRT", () => {
    const cues = [
      { start: 0, end: 1.5, text: "one" },
      { start: 1.5, end: 3, text: "two" },
    ];
    const srt = cuesToSrt(cues);
    expect(srt).toContain("1\n00:00:00,000 --> 00:00:01,500\none");
    const reparsed = parseSubtitles(srt);
    expect(reparsed).toHaveLength(2);
    expect(reparsed[0]!.text).toBe("one");
    expect(reparsed[1]!.end).toBeCloseTo(3, 3);
  });
});

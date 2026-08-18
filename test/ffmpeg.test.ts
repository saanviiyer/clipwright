import { describe, it, expect } from "vitest";
import {
  buildFilterGraph,
  buildRenderArgs,
  reframeSegment,
  captionYExpr,
  isNineBySixteen,
  targetAspectRatio,
  TARGET,
  BOTTOM_MARGIN,
  type CaptionOverlay,
} from "../server/lib/ffmpeg.js";

describe("9:16 aspect math", () => {
  it("targets 1080x1920", () => {
    expect(TARGET.width).toBe(1080);
    expect(TARGET.height).toBe(1920);
  });
  it("target aspect ratio is 9/16", () => {
    expect(targetAspectRatio()).toBeCloseTo(9 / 16, 5);
  });
  it("recognizes 9:16 frames", () => {
    expect(isNineBySixteen(1080, 1920)).toBe(true);
    expect(isNineBySixteen(540, 960)).toBe(true);
    expect(isNineBySixteen(1920, 1080)).toBe(false);
    expect(isNineBySixteen(0, 0)).toBe(false);
  });
});

describe("reframeSegment", () => {
  it("crop mode fills then crops to 1080x1920 and labels the output", () => {
    const chain = reframeSegment("crop", "vout");
    expect(chain.startsWith("[0:v]")).toBe(true);
    expect(chain).toContain("scale=1080:1920:force_original_aspect_ratio=increase");
    expect(chain).toContain("crop=1080:1920");
    expect(chain.endsWith("[vout]")).toBe(true);
    expect(chain).not.toContain("overlay");
  });
  it("blur mode splits, blurs a background, and overlays the fitted foreground", () => {
    const chain = reframeSegment("blur", "base");
    expect(chain).toContain("split=2[bg][fg]");
    expect(chain).toContain("boxblur");
    expect(chain).toContain("force_original_aspect_ratio=decrease");
    expect(chain).toContain("overlay=(W-w)/2:(H-h)/2[base]");
  });
});

describe("captionYExpr", () => {
  it("bottom anchors above the bottom margin, center is vertically centered", () => {
    expect(captionYExpr("bottom")).toBe(`H-h-${BOTTOM_MARGIN}`);
    expect(captionYExpr("center")).toBe("(H-h)/2");
  });
});

describe("buildFilterGraph", () => {
  const caps: CaptionOverlay[] = [
    { inputIndex: 1, start: 0, end: 2, position: "bottom" },
    { inputIndex: 2, start: 2, end: 4, position: "bottom" },
  ];

  it("reframes then chains one time-gated overlay per caption, ending at [vout]", () => {
    const g = buildFilterGraph({ reframe: "crop", captions: caps });
    expect(g).toContain("[0:v]scale=1080:1920");
    expect(g).toContain("[base]");
    expect(g).toContain("[base][1:v]overlay=(W-w)/2:H-h-90:enable='between(t,0.000,2.000)'");
    expect(g).toContain("[2:v]overlay=");
    expect(g.endsWith("[vout]")).toBe(true);
  });

  it("wraps enable expressions in single quotes so commas survive the filtergraph", () => {
    const g = buildFilterGraph({ reframe: "crop", captions: caps });
    expect(g).toContain("enable='between(t,0.000,2.000)'");
  });

  it("with no captions, reframes straight to [vout] and adds no overlay", () => {
    const g = buildFilterGraph({ reframe: "crop", captions: [] });
    expect(g).not.toContain("overlay");
    expect(g.endsWith("[vout]")).toBe(true);
  });

  it("blur reframe still produces a single [vout] with overlays chained on", () => {
    const g = buildFilterGraph({ reframe: "blur", captions: caps });
    expect(g).toContain("overlay=(W-w)/2:(H-h)/2[base]");
    expect(g.endsWith("[vout]")).toBe(true);
  });
});

describe("buildRenderArgs", () => {
  it("cuts with input-side seek, adds caption inputs, maps [vout] + optional audio", () => {
    const args = buildRenderArgs({
      inputPath: "/in.mp4",
      outputPath: "/out.mp4",
      startSec: 12.5,
      endSec: 42.5,
      captionImagePaths: ["cap-0.png", "cap-1.png"],
      filterGraph: "[0:v]scale=1080:1920[vout]",
    });
    const joined = args.join(" ");
    // input-side seek before -i, duration after
    expect(args.indexOf("-ss")).toBeLessThan(args.indexOf("-i"));
    expect(joined).toContain("-ss 12.500");
    expect(joined).toContain("-t 30.000");
    expect(joined).toContain("-i cap-0.png");
    expect(joined).toContain("-i cap-1.png");
    expect(joined).toContain("-map [vout]");
    expect(joined).toContain("-map 0:a:0?");
    expect(joined).toContain("libx264");
    expect(joined).toContain("aac");
    expect(joined).toContain("+faststart");
    expect(args[args.length - 1]).toBe("/out.mp4");
  });

  it("renders with no caption inputs when there are none", () => {
    const args = buildRenderArgs({
      inputPath: "/in.mp4",
      outputPath: "/out.mp4",
      startSec: 0,
      endSec: 10,
      captionImagePaths: [],
      filterGraph: "[0:v]scale=1080:1920[vout]",
    });
    // exactly one -i (the video)
    expect(args.filter((a) => a === "-i")).toHaveLength(1);
  });
});

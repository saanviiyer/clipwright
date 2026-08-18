// Types shared between the client and server.

export type ReframeMode = "crop" | "blur";
export type CaptionPosition = "bottom" | "center";

export interface CaptionStyle {
  /** font size in points, relative to a 1920px-tall frame */
  fontSize: number;
  position: CaptionPosition;
  /** draw a translucent box behind the caption text */
  box: boolean;
}

export interface SegmentSuggestion {
  startSec: number;
  endSec: number;
  /** why this segment is short-worthy */
  hook: string;
  /** suggested caption / title overlay */
  suggestedCaption: string;
}

export const DEFAULT_CAPTION_STYLE: CaptionStyle = {
  fontSize: 42,
  position: "bottom",
  box: true,
};

export const DEFAULT_REFRAME: ReframeMode = "crop";

/** Output frame is a 9:16 vertical short at 1080x1920. */
export const OUTPUT_WIDTH = 1080;
export const OUTPUT_HEIGHT = 1920;

import type { Cue } from "../../shared/subtitles";
import type { CaptionStyle, ReframeMode, SegmentSuggestion } from "../../shared/types";

export interface UploadResponse {
  projectId: string;
  video: {
    name: string;
    width: number;
    height: number;
    durationSec: number;
    hasAudio: boolean;
  };
  cueCount: number;
  cues: Cue[];
  hasSubtitles: boolean;
}

export interface RenderedClip {
  file: string;
  title: string;
  startSec: number;
  endSec: number;
  burnedCaptions: boolean;
  downloadUrl: string;
}

async function asJson<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Request failed (${res.status})`);
  }
  return data as T;
}

export async function uploadFiles(video: File, subtitle: File | null): Promise<UploadResponse> {
  const form = new FormData();
  form.append("video", video);
  if (subtitle) form.append("subtitle", subtitle);
  const res = await fetch("/api/upload", { method: "POST", body: form });
  return asJson<UploadResponse>(res);
}

export async function autoTranscribe(
  projectId: string
): Promise<{ cues: Cue[]; available: boolean }> {
  const res = await fetch("/api/transcribe", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ projectId }),
  });
  return asJson<{ cues: Cue[]; available: boolean }>(res);
}

export async function fetchSuggestions(
  projectId: string
): Promise<{ suggestions: SegmentSuggestion[]; mock: boolean; note?: string }> {
  const res = await fetch("/api/suggest", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ projectId }),
  });
  return asJson(res);
}

export interface RenderClipInput {
  startSec: number;
  endSec: number;
  title?: string;
  reframe?: ReframeMode;
  caption?: Partial<CaptionStyle>;
}

export async function renderClips(
  projectId: string,
  clips: RenderClipInput[],
  ackOwnership: boolean
): Promise<{ rendered: RenderedClip[] }> {
  const res = await fetch("/api/render", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ projectId, clips, ackOwnership }),
  });
  return asJson(res);
}

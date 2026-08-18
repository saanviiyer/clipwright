// Auto-transcribe support. Clipwright's primary, fully-working path is
// subtitle upload. Auto-transcribe is best-effort: if a `whisper` CLI (openai-
// whisper) is on PATH we shell out to it; otherwise we return an honest stub
// telling the user to provide a subtitle file or install whisper. We never
// pretend to transcribe.

import { spawnSync } from "node:child_process";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { parseSubtitles, type Cue } from "../../shared/subtitles.js";

/** Return the name of an available transcriber CLI, or null if none. */
export function detectTranscriber(): string | null {
  const which = spawnSync("which", ["whisper"], { encoding: "utf8" });
  if (which.status === 0 && which.stdout.trim()) return "whisper";
  return null;
}

export type TranscribeResult =
  | { ok: true; cues: Cue[] }
  | { ok: false; message: string };

/**
 * Transcribe a video with the whisper CLI if present. Writes an .srt next to
 * the video and parses it. Falls back to an honest message otherwise.
 */
export async function transcribe(
  videoPath: string,
  workDir: string
): Promise<TranscribeResult> {
  if (detectTranscriber() !== "whisper") {
    return {
      ok: false,
      message:
        "Auto-transcribe is not available in this environment. Provide an .srt or .vtt subtitle file, " +
        "or install the whisper CLI (pip install openai-whisper) to enable auto-transcription.",
    };
  }

  const outDir = path.join(workDir, "transcript");
  const proc = spawnSync(
    "whisper",
    [videoPath, "--model", "base", "--output_format", "srt", "--output_dir", outDir],
    { encoding: "utf8" }
  );
  if (proc.status !== 0) {
    return {
      ok: false,
      message: `whisper failed: ${(proc.stderr || "").split("\n").slice(-3).join(" ").trim()}`,
    };
  }

  try {
    const entries = await readdir(outDir);
    const srt = entries.find((f) => f.endsWith(".srt"));
    if (!srt) return { ok: false, message: "whisper produced no .srt output." };
    const raw = await readFile(path.join(outDir, srt), "utf8");
    return { ok: true, cues: parseSubtitles(raw) };
  } catch (err) {
    return { ok: false, message: (err as Error).message };
  }
}

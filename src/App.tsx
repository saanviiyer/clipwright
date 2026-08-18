import { useMemo, useState } from "react";
import Upload from "./components/Upload";
import ClipCard, { type EditableClip } from "./components/ClipCard";
import {
  autoTranscribe,
  fetchSuggestions,
  renderClips,
  uploadFiles,
  type RenderedClip,
  type UploadResponse,
} from "./lib/api";
import { DEFAULT_CAPTION_STYLE, DEFAULT_REFRAME } from "../shared/types";
import type { SegmentSuggestion } from "../shared/types";

let idCounter = 0;
const newId = () => `clip-${++idCounter}`;

function suggestionToClip(s: SegmentSuggestion): EditableClip {
  return {
    id: newId(),
    startSec: Number(s.startSec.toFixed(1)),
    endSec: Number(s.endSec.toFixed(1)),
    title: s.suggestedCaption || "",
    hook: s.hook || "",
    reframe: DEFAULT_REFRAME,
    caption: { ...DEFAULT_CAPTION_STYLE },
  };
}

export default function App() {
  const [upload, setUpload] = useState<UploadResponse | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [clips, setClips] = useState<EditableClip[]>([]);
  const [ackOwnership, setAckOwnership] = useState(false);
  const [rendered, setRendered] = useState<RenderedClip[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mockAI, setMockAI] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const duration = upload?.video.durationSec ?? 0;
  const hasSubtitles = (upload?.cueCount ?? 0) > 0;

  const onUpload = async (video: File, subtitle: File | null) => {
    setError(null);
    setBusy("upload");
    try {
      const res = await uploadFiles(video, subtitle);
      setUpload(res);
      setVideoUrl(URL.createObjectURL(video));
      setClips([]);
      setRendered([]);
      setNote(
        res.hasSubtitles
          ? null
          : "No subtitles provided. Try auto-transcribe, or re-upload with an .srt/.vtt for burned-in captions."
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const onTranscribe = async () => {
    if (!upload) return;
    setError(null);
    setBusy("transcribe");
    try {
      const res = await autoTranscribe(upload.projectId);
      setUpload({ ...upload, cueCount: res.cues.length, cues: res.cues, hasSubtitles: true });
      setNote(`Auto-transcribed ${res.cues.length} caption lines.`);
    } catch (e) {
      setNote((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const onSuggest = async () => {
    if (!upload) return;
    setError(null);
    setBusy("suggest");
    try {
      const res = await fetchSuggestions(upload.projectId);
      setMockAI(res.mock);
      setClips(res.suggestions.map(suggestionToClip));
      if (res.suggestions.length === 0) {
        setNote(res.note || "No suggestions returned — add a clip manually below.");
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const addClip = () => {
    const start = 0;
    const end = Math.min(30, duration || 30);
    setClips((c) => [
      ...c,
      {
        id: newId(),
        startSec: start,
        endSec: end,
        title: "",
        hook: "",
        reframe: DEFAULT_REFRAME,
        caption: { ...DEFAULT_CAPTION_STYLE },
      },
    ]);
  };

  const onRender = async () => {
    if (!upload) return;
    setError(null);
    setBusy("render");
    try {
      const res = await renderClips(
        upload.projectId,
        clips.map((c) => ({
          startSec: c.startSec,
          endSec: c.endSec,
          title: c.title,
          reframe: c.reframe,
          caption: c.caption,
        })),
        ackOwnership
      );
      setRendered(res.rendered);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const canRender = useMemo(
    () => upload && clips.length > 0 && ackOwnership,
    [upload, clips.length, ackOwnership]
  );

  return (
    <div className="mx-auto max-w-4xl px-4 py-8">
      <header className="mb-6">
        <h1 className="text-2xl font-bold tracking-tight">Clipwright</h1>
        <p className="text-sm text-slate-400">
          Turn your own longform video into 9:16 shorts with burned-in captions.
          For content you own or have the rights to. Exports only — never posts
          anywhere for you.
        </p>
      </header>

      {error && (
        <div className="mb-4 rounded-lg border border-rose-700 bg-rose-950/50 px-4 py-3 text-sm text-rose-200">
          {error}
        </div>
      )}

      <Upload busy={busy === "upload"} onSubmit={onUpload} />

      {upload && (
        <section className="mt-6 rounded-xl border border-slate-700 bg-slate-900/60 p-6">
          <h2 className="mb-1 text-lg font-semibold">2. Analyze the transcript</h2>
          <p className="mb-3 text-sm text-slate-400">
            {upload.video.name} — {upload.video.width}×{upload.video.height},{" "}
            {duration.toFixed(1)}s, audio: {upload.video.hasAudio ? "yes" : "no"}.
            Transcript lines: {upload.cueCount}.
          </p>
          {note && <p className="mb-3 text-sm text-amber-300">{note}</p>}
          <div className="flex flex-wrap gap-3">
            {!hasSubtitles && (
              <button
                onClick={onTranscribe}
                disabled={busy !== null}
                className="rounded-lg bg-slate-700 px-4 py-2 text-sm font-medium enabled:hover:bg-slate-600 disabled:opacity-40"
              >
                {busy === "transcribe" ? "Transcribing…" : "Auto-transcribe"}
              </button>
            )}
            <button
              onClick={onSuggest}
              disabled={busy !== null || !hasSubtitles}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white enabled:hover:bg-indigo-500 disabled:opacity-40"
            >
              {busy === "suggest" ? "Finding clips…" : "Suggest short-worthy clips"}
            </button>
            {clips.length > 0 && mockAI && (
              <span className="self-center text-xs text-slate-500">
                (suggestions from the offline mock — set ANTHROPIC_API_KEY for Claude)
              </span>
            )}
          </div>
        </section>
      )}

      {upload && (clips.length > 0 || hasSubtitles) && (
        <section className="mt-6">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-lg font-semibold">3. Edit your clips</h2>
            <button
              onClick={addClip}
              className="rounded-lg bg-slate-700 px-3 py-1.5 text-sm hover:bg-slate-600"
            >
              + Add clip
            </button>
          </div>
          <div className="space-y-4">
            {clips.map((clip, i) => (
              <ClipCard
                key={clip.id}
                clip={clip}
                index={i}
                videoUrl={videoUrl}
                duration={duration}
                onChange={(updated) =>
                  setClips((cs) => cs.map((c) => (c.id === updated.id ? updated : c)))
                }
                onRemove={() => setClips((cs) => cs.filter((c) => c.id !== clip.id))}
              />
            ))}
            {clips.length === 0 && (
              <p className="text-sm text-slate-500">
                No clips yet — suggest some above, or add one manually.
              </p>
            )}
          </div>
        </section>
      )}

      {upload && clips.length > 0 && (
        <section className="mt-6 rounded-xl border border-slate-700 bg-slate-900/60 p-6">
          <h2 className="mb-3 text-lg font-semibold">4. Render & download</h2>
          <label className="mb-4 flex items-start gap-3 text-sm text-slate-300">
            <input
              type="checkbox"
              checked={ackOwnership}
              onChange={(e) => setAckOwnership(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-indigo-500"
            />
            <span>
              I confirm I own this video or have the rights to use it, and that I
              am creating clips of my own content. Clipwright exports shorts for me
              to download and post myself — it does not post anywhere on my behalf.
            </span>
          </label>
          <button
            onClick={onRender}
            disabled={!canRender || busy !== null}
            className="rounded-lg bg-emerald-600 px-4 py-2 font-medium text-white enabled:hover:bg-emerald-500 disabled:opacity-40"
          >
            {busy === "render"
              ? "Rendering…"
              : `Render ${clips.length} short${clips.length === 1 ? "" : "s"}`}
          </button>

          {rendered.length > 0 && (
            <div className="mt-5 space-y-2">
              <h3 className="text-sm font-semibold text-slate-300">
                Rendered shorts (download and post yourself):
              </h3>
              {rendered.map((r) => (
                <div
                  key={r.file}
                  className="flex items-center justify-between rounded-lg border border-slate-700 bg-slate-800/60 px-3 py-2 text-sm"
                >
                  <span>
                    {r.title}{" "}
                    <span className="text-slate-500">
                      ({r.startSec.toFixed(1)}–{r.endSec.toFixed(1)}s
                      {r.burnedCaptions ? ", captions burned" : ", no captions"})
                    </span>
                  </span>
                  <a
                    href={r.downloadUrl}
                    download
                    className="rounded-md bg-indigo-600 px-3 py-1 text-white hover:bg-indigo-500"
                  >
                    Download
                  </a>
                </div>
              ))}
              {rendered.length > 1 && (
                <div className="pt-1">
                  <button
                    onClick={() => rendered.forEach((r) => window.open(r.downloadUrl, "_blank"))}
                    className="rounded-md bg-slate-700 px-3 py-1.5 text-sm hover:bg-slate-600"
                  >
                    Download all
                  </button>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      <footer className="mt-10 border-t border-slate-800 pt-4 text-xs text-slate-600">
        Clipwright — own-content only, export-only. No downloading from other
        sites, no auto-posting.
      </footer>
    </div>
  );
}

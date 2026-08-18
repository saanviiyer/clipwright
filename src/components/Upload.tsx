import { useState } from "react";

interface Props {
  busy: boolean;
  onSubmit: (video: File, subtitle: File | null) => void;
}

export default function Upload({ busy, onSubmit }: Props) {
  const [video, setVideo] = useState<File | null>(null);
  const [subtitle, setSubtitle] = useState<File | null>(null);

  return (
    <div className="rounded-xl border border-slate-700 bg-slate-900/60 p-6">
      <h2 className="mb-1 text-lg font-semibold">1. Upload your video</h2>
      <p className="mb-4 text-sm text-slate-400">
        Clipwright is for content you own or have the rights to. Upload a film or
        episode from your own library, plus an optional subtitle file.
      </p>

      <div className="grid gap-4 md:grid-cols-2">
        <label className="block">
          <span className="mb-1 block text-sm font-medium text-slate-300">
            Video (.mp4 / .mov)
          </span>
          <input
            type="file"
            accept="video/mp4,video/quicktime,.mp4,.mov"
            onChange={(e) => setVideo(e.target.files?.[0] ?? null)}
            className="block w-full text-sm text-slate-300 file:mr-3 file:rounded-md file:border-0 file:bg-indigo-600 file:px-3 file:py-2 file:text-white hover:file:bg-indigo-500"
          />
        </label>

        <label className="block">
          <span className="mb-1 block text-sm font-medium text-slate-300">
            Subtitles (.srt / .vtt) — optional
          </span>
          <input
            type="file"
            accept=".srt,.vtt,text/plain"
            onChange={(e) => setSubtitle(e.target.files?.[0] ?? null)}
            className="block w-full text-sm text-slate-300 file:mr-3 file:rounded-md file:border-0 file:bg-slate-700 file:px-3 file:py-2 file:text-white hover:file:bg-slate-600"
          />
        </label>
      </div>

      <button
        disabled={!video || busy}
        onClick={() => video && onSubmit(video, subtitle)}
        className="mt-5 rounded-lg bg-indigo-600 px-4 py-2 font-medium text-white enabled:hover:bg-indigo-500 disabled:opacity-40"
      >
        {busy ? "Uploading…" : "Upload & analyze"}
      </button>
    </div>
  );
}

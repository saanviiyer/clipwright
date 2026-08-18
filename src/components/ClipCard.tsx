import { useEffect, useRef } from "react";
import type { CaptionStyle, ReframeMode } from "../../shared/types";

export interface EditableClip {
  id: string;
  startSec: number;
  endSec: number;
  title: string;
  hook: string;
  reframe: ReframeMode;
  caption: CaptionStyle;
}

interface Props {
  clip: EditableClip;
  index: number;
  videoUrl: string | null;
  duration: number;
  onChange: (clip: EditableClip) => void;
  onRemove: () => void;
}

function fmt(t: number): string {
  const m = Math.floor(t / 60);
  const s = (t % 60).toFixed(1).padStart(4, "0");
  return `${m}:${s}`;
}

export default function ClipCard({
  clip,
  index,
  videoUrl,
  duration,
  onChange,
  onRemove,
}: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const stopAtRef = useRef<number | null>(null);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const onTime = () => {
      if (stopAtRef.current !== null && v.currentTime >= stopAtRef.current) {
        v.pause();
        stopAtRef.current = null;
      }
    };
    v.addEventListener("timeupdate", onTime);
    return () => v.removeEventListener("timeupdate", onTime);
  }, []);

  const patch = (p: Partial<EditableClip>) => onChange({ ...clip, ...p });
  const patchCaption = (p: Partial<CaptionStyle>) =>
    onChange({ ...clip, caption: { ...clip.caption, ...p } });

  const playSegment = () => {
    const v = videoRef.current;
    if (!v) return;
    v.currentTime = clip.startSec;
    stopAtRef.current = clip.endSec;
    void v.play();
  };

  const seekTo = (t: number) => {
    const v = videoRef.current;
    if (!v) return;
    v.pause();
    stopAtRef.current = null;
    v.currentTime = t;
  };

  const clipLen = Math.max(0, clip.endSec - clip.startSec);

  return (
    <div className="rounded-xl border border-slate-700 bg-slate-900/60 p-4">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="font-semibold">
          Clip {index + 1}{" "}
          <span className="text-sm font-normal text-slate-400">
            ({fmt(clip.startSec)} → {fmt(clip.endSec)}, {clipLen.toFixed(1)}s)
          </span>
        </h3>
        <button
          onClick={onRemove}
          className="rounded-md px-2 py-1 text-sm text-rose-300 hover:bg-rose-500/10"
        >
          Remove
        </button>
      </div>

      {clip.hook && (
        <p className="mb-3 text-sm italic text-slate-400">Why: {clip.hook}</p>
      )}

      <div className="grid gap-4 md:grid-cols-[220px_1fr]">
        <div>
          {videoUrl ? (
            <video
              ref={videoRef}
              src={videoUrl}
              controls
              className="aspect-[9/16] w-full rounded-lg bg-black object-contain"
            />
          ) : (
            <div className="flex aspect-[9/16] w-full items-center justify-center rounded-lg bg-black text-xs text-slate-500">
              no preview
            </div>
          )}
          <div className="mt-2 flex gap-2">
            <button
              onClick={() => seekTo(clip.startSec)}
              className="flex-1 rounded-md bg-slate-700 px-2 py-1 text-xs hover:bg-slate-600"
            >
              Seek in
            </button>
            <button
              onClick={playSegment}
              className="flex-1 rounded-md bg-indigo-600 px-2 py-1 text-xs hover:bg-indigo-500"
            >
              ▶ Play segment
            </button>
            <button
              onClick={() => seekTo(clip.endSec)}
              className="flex-1 rounded-md bg-slate-700 px-2 py-1 text-xs hover:bg-slate-600"
            >
              Seek out
            </button>
          </div>
        </div>

        <div className="space-y-3">
          <label className="block">
            <span className="text-sm text-slate-300">Title / caption</span>
            <input
              value={clip.title}
              onChange={(e) => patch({ title: e.target.value })}
              className="mt-1 w-full rounded-md border border-slate-600 bg-slate-800 px-2 py-1.5 text-sm"
              placeholder="Promo title for this short"
            />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-sm text-slate-300">In point (s)</span>
              <input
                type="number"
                min={0}
                max={duration || undefined}
                step={0.1}
                value={clip.startSec}
                onChange={(e) => patch({ startSec: Math.max(0, Number(e.target.value)) })}
                className="mt-1 w-full rounded-md border border-slate-600 bg-slate-800 px-2 py-1.5 text-sm"
              />
            </label>
            <label className="block">
              <span className="text-sm text-slate-300">Out point (s)</span>
              <input
                type="number"
                min={0}
                max={duration || undefined}
                step={0.1}
                value={clip.endSec}
                onChange={(e) => patch({ endSec: Number(e.target.value) })}
                className="mt-1 w-full rounded-md border border-slate-600 bg-slate-800 px-2 py-1.5 text-sm"
              />
            </label>
          </div>

          {duration > 0 && (
            <div className="space-y-1">
              <input
                type="range"
                min={0}
                max={duration}
                step={0.1}
                value={clip.startSec}
                onChange={(e) =>
                  patch({ startSec: Math.min(Number(e.target.value), clip.endSec - 0.5) })
                }
                className="w-full accent-indigo-500"
              />
              <input
                type="range"
                min={0}
                max={duration}
                step={0.1}
                value={clip.endSec}
                onChange={(e) =>
                  patch({ endSec: Math.max(Number(e.target.value), clip.startSec + 0.5) })
                }
                className="w-full accent-indigo-500"
              />
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-sm text-slate-300">Reframe</span>
              <select
                value={clip.reframe}
                onChange={(e) => patch({ reframe: e.target.value as ReframeMode })}
                className="mt-1 w-full rounded-md border border-slate-600 bg-slate-800 px-2 py-1.5 text-sm"
              >
                <option value="crop">Center-crop to 9:16</option>
                <option value="blur">Scale + blurred pad</option>
              </select>
            </label>
            <label className="block">
              <span className="text-sm text-slate-300">Caption position</span>
              <select
                value={clip.caption.position}
                onChange={(e) =>
                  patchCaption({ position: e.target.value as CaptionStyle["position"] })
                }
                className="mt-1 w-full rounded-md border border-slate-600 bg-slate-800 px-2 py-1.5 text-sm"
              >
                <option value="bottom">Bottom</option>
                <option value="center">Center</option>
              </select>
            </label>
          </div>

          <div className="grid grid-cols-2 items-center gap-3">
            <label className="block">
              <span className="text-sm text-slate-300">
                Caption size: {clip.caption.fontSize}
              </span>
              <input
                type="range"
                min={20}
                max={80}
                step={1}
                value={clip.caption.fontSize}
                onChange={(e) => patchCaption({ fontSize: Number(e.target.value) })}
                className="mt-1 w-full accent-indigo-500"
              />
            </label>
            <label className="mt-5 flex items-center gap-2 text-sm text-slate-300">
              <input
                type="checkbox"
                checked={clip.caption.box}
                onChange={(e) => patchCaption({ box: e.target.checked })}
                className="h-4 w-4 accent-indigo-500"
              />
              Caption background box
            </label>
          </div>
        </div>
      </div>
    </div>
  );
}

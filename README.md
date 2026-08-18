# Clipwright

Turn your own longform video (a film or episode you own or have the rights to)
into 9:16 vertical shorts with burned-in subtitle captions, ready to download
and post yourself.

You upload a video plus an optional subtitle file, Clipwright suggests the most
short-worthy segments from the transcript, you adjust the in/out points and
captions, and it renders 1080x1920 shorts with the captions burned in.

## Guardrails (built in, not just documented)

Clipwright has two hard rules that are enforced in the app, not only described
here:

- **Own-content only.** Clipwright is for content you own or have the rights to.
  You upload your own file — there is **no** feature to download or scrape video
  from YouTube or any other site. Before any render, you must tick an explicit
  ownership acknowledgement; the server rejects render requests that do not carry
  it (`POST /api/render` returns 403 without `ackOwnership: true`).
- **No auto-posting.** Clipwright only **exports** shorts for you to download and
  post yourself. There is no connect-to-social or auto-publish feature anywhere.
  If posting were ever added, it would be a manual approve-before-publish flow —
  never automatic.

## Requirements

- **Node.js 20+**
- **ffmpeg + ffprobe on your PATH** (ffmpeg 8.x used in development). The render
  pipeline shells out to them. Override locations with `FFMPEG_PATH` /
  `FFPROBE_PATH` if they are not on PATH.
- Optional: `ANTHROPIC_API_KEY` for live Claude segment suggestions. Without it
  the app runs in **mock mode** and derives suggestions from the transcript
  locally — every other feature works identically.

## Quick start

```bash
npm install
cp .env.example .env      # optional; add ANTHROPIC_API_KEY for live suggestions
npm run dev               # client on :5173 (proxies /api to the server on :8787)
```

Open http://localhost:5173.

Production build and run:

```bash
npm run build             # type-checks, builds the client, compiles the server
npm start                 # serves the built client + /api on PORT (default 8787)
```

## How it works

1. **Upload** — a video (`.mp4` / `.mov`) plus an optional subtitle file
   (`.srt` / `.vtt`). Large uploads stream to disk (multer disk storage) in a
   per-project work directory. `ffprobe` reads the dimensions, duration, and
   whether the file has audio.
2. **Transcript** — the subtitle file is parsed (pure, tested parser) into cues
   `{ start, end, text }`. Subtitle upload is the primary, fully-working path.
   If you did not provide subtitles, an **auto-transcribe** option is offered:
   it uses the `whisper` CLI **if it is installed** (`pip install openai-whisper`)
   and otherwise returns an honest message telling you to provide a subtitle file
   or install whisper. Clipwright never pretends to transcribe.
3. **AI suggestions** — the transcript cues are sent to Claude
   (`claude-sonnet-5`), which returns suggested segments
   `{ startSec, endSec, hook, suggestedCaption }` targeting ~15–60s clips with a
   strong opening hook. With no API key, the mock fallback derives real
   suggestions from the transcript by content-word density and keyword salience
   (never placeholder text).
4. **Edit** — adjust each clip's in/out points (numeric fields or sliders), edit
   the title/caption, pick a reframe mode (center-crop to 9:16, or scale +
   blurred pad), and a caption style (font size, bottom/center position,
   background box on/off). Preview the source segment with an HTML5 video that
   seeks to the in/out points.
5. **Render** — for each clip, ffmpeg cuts the segment (input-side accurate seek
   with re-encode, so the output timeline starts at 0), reframes to 1080x1920
   9:16 via the chosen mode, and burns in the captions. The cues overlapping the
   segment are clamped to the window and offset to the clip's timeline; each is
   rendered to a transparent PNG strip (font size, bottom/center position,
   background box) and overlaid with a time-gated ffmpeg `overlay` filter. Static
   per-line captions. The PNG-overlay approach is used instead of the
   `subtitles`/`drawtext` filters so caption burning works on any ffmpeg build
   with the `overlay` filter — several ffmpeg builds omit libass/freetype (the
   local dev binary here is one), so this path is more portable.
6. **Export** — download each rendered short, or download all. Nothing is posted
   anywhere.

## Reframe modes

- **Center-crop** — `scale=...:force_original_aspect_ratio=increase,crop=1080:1920`.
  Fills the frame and crops the sides/top-bottom.
- **Blurred pad** — the source is split; one copy fills the frame and is blurred
  as a background, the other is scaled to fit and overlaid centered. No cropping
  of the subject.

## Deploy notes

- The service **must** run from the provided `Dockerfile`, which installs ffmpeg
  into the image. A plain Node environment without ffmpeg will fail at render
  time.
- Rendering is **CPU- and disk-intensive**. Use a plan with enough CPU and a
  persistent disk large enough for uploads plus rendered shorts (`render.yaml`
  requests a 20 GB disk and the `standard` plan — increase for longer or
  higher-resolution videos).
- `render.yaml` declares `ANTHROPIC_API_KEY` with `sync: false` — set it in the
  dashboard, or leave it unset to run in mock mode.
- `.dockerignore` keeps `node_modules`, build output, and the work directory out
  of the image.

## Tech

Vite + React + TypeScript (strict) + Tailwind on the client; Node + Express
(ESM) on the server, shelling out to ffmpeg/ffprobe via `child_process` and
handling uploads with multer disk storage. `concurrently` runs both in dev and
Vite proxies `/api` to the server.

## Tests

```bash
npm test
```

Vitest covers the pure logic: SRT/VTT parsing, selecting and timestamp-offsetting
cues for a segment, SRT serialization, the deterministic segment-suggestion
heuristic, and the ffmpeg reframe/overlay filter and argument builders plus the
9:16 aspect math. A real end-to-end render (synthetic source + sample subtitles
through the ffmpeg pipeline, ffprobe-confirmed 1080x1920) was verified during
development.

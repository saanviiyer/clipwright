# Clipwright

Clipwright turns your own longform video (a film or episode you own or have the rights to) into 9:16 vertical shorts with burned-in captions. You download the shorts and post them yourself.

You upload a video and an optional subtitle file. Clipwright suggests good segments from the transcript. You adjust the in and out points and the captions. Then it renders 1080x1920 shorts with the captions burned in.

## Rules the app enforces

- Own content only. You upload your own file. Clipwright has no feature to download or scrape video from YouTube or any other site. Before a render, you must tick an ownership acknowledgement. The server rejects a render request without it (`POST /api/render` returns 403 without `ackOwnership: true`).
- No auto-posting. Clipwright only exports shorts for you to download. It has no social account connection and no auto-publish feature. If posting is ever added, it will be a manual approve-before-publish flow.

## How it works

1. Upload. You upload a video (`.mp4` or `.mov`) and an optional subtitle file (`.srt` or `.vtt`). Large uploads stream to disk (multer disk storage) in a work directory for each project. `ffprobe` reads the dimensions and duration. It also checks whether the file has audio.
2. Transcript. A pure, tested parser reads the subtitle file into cues `{ start, end, text }`. Subtitle upload is the main path. If you have no subtitles, you can try auto-transcribe. It uses the `whisper` CLI if it is installed (`pip install openai-whisper`). If whisper is missing, the app tells you to provide a subtitle file or install whisper. Clipwright never fakes a transcript.
3. AI suggestions. The server sends the cues to Claude (`claude-sonnet-5`). Claude returns segments `{ startSec, endSec, hook, suggestedCaption }`. The target is clips of about 15 to 60 seconds with a strong opening hook. With no API key, a mock fallback finds segments in the transcript by content-word density and keyword salience. It never returns placeholder text.
4. Edit. For each clip you set in and out points with numbers or sliders and edit the title and caption. You also pick a reframe mode and a caption style (font size, bottom or center position, background box on or off). An HTML5 video previews the source segment.
5. Render. For each clip, ffmpeg cuts the segment with an accurate input-side seek and a re-encode, so the output starts at 0. It reframes to 1080x1920 and burns in the captions. The app clamps the overlapping cues to the clip window and shifts them to the clip timeline. It draws each cue to a transparent PNG strip and adds it with a time-gated ffmpeg `overlay` filter. Captions are static, one line at a time. The app uses PNG overlays because some ffmpeg builds do not include libass or freetype, which the `subtitles` and `drawtext` filters need. The local dev binary is one of these builds. Any ffmpeg with the `overlay` filter works.
6. Export. You download each short, or all of them. Nothing is posted anywhere.

### Reframe modes

- Center-crop. `scale=...:force_original_aspect_ratio=increase,crop=1080:1920`. The video fills the frame and the sides or top and bottom are cropped.
- Blurred pad. The app splits the source. One copy fills the frame as a blurred background. The other copy is scaled to fit and placed in the center. The subject is not cropped.

## Run it

You need Node.js 20 or newer. You also need `ffmpeg` and `ffprobe` on your PATH (development used ffmpeg 8.x). The render pipeline calls them directly.

```bash
git clone https://github.com/saanviiyer/clipwright
cd clipwright
npm install
cp .env.example .env      # optional, add ANTHROPIC_API_KEY for live suggestions
npm run dev               # client on :5173, sends /api to the server on :8787
```

Open http://localhost:5173.

Tests:

```bash
npm test
```

Vitest covers the pure logic. This includes SRT and VTT parsing, cue selection and time offsets for a segment, SRT output, the segment-suggestion heuristic, the ffmpeg filter and argument builders, and the 9:16 aspect math. A real end-to-end render was checked during development. It used a synthetic source and sample subtitles, and ffprobe confirmed 1080x1920 output.

Production:

```bash
npm run build             # type-checks, builds the client, compiles the server
npm start                 # serves the client and /api on PORT (default 8787)
```

### Deploy

- Run the service from the provided `Dockerfile`. It installs ffmpeg into the image. A plain Node environment without ffmpeg fails at render time.
- Rendering uses a lot of CPU and disk. Use a plan with enough CPU and a persistent disk big enough for uploads and rendered shorts. `render.yaml` asks for a 20 GB disk and the `standard` plan. Increase them for longer or higher-resolution videos.
- `render.yaml` declares `ANTHROPIC_API_KEY` with `sync: false`. Set it in the dashboard, or leave it unset for mock mode.
- `.dockerignore` keeps `node_modules`, build output and the work directory out of the image.

## Environment variables

| Name | Purpose | Required |
| --- | --- | --- |
| `ANTHROPIC_API_KEY` | Live Claude segment suggestions. Without it, the app runs in mock mode and all other features work the same. | Optional |
| `PORT` | Server port. Default is 8787. | Optional |
| `WORK_DIR` | Folder for uploads, temp files and rendered shorts. Default is `./work`. | Optional |
| `FFMPEG_PATH` | Path to ffmpeg if it is not on PATH. | Optional |
| `FFPROBE_PATH` | Path to ffprobe if it is not on PATH. | Optional |

## Layout

The client uses Vite, React, strict TypeScript and Tailwind. The server uses Node and Express (ESM). It calls ffmpeg and ffprobe through `child_process` and handles uploads with multer. In development, `concurrently` runs both, and Vite sends `/api` to the server.

```
server/
  index.ts           Express app and /api routes
  lib/ai.ts          Claude suggestions and mock fallback
  lib/caption.ts     caption PNG rendering
  lib/ffmpeg.ts      ffmpeg filter and argument builders
  lib/render.ts      render pipeline
  lib/transcribe.ts  optional whisper transcription
shared/
  subtitles.ts       SRT and VTT parsing and output
  suggest.ts         segment-suggestion heuristic
  types.ts           shared types
src/                 React client (App, Upload, ClipCard, api)
test/                Vitest suites
Dockerfile, render.yaml, .env.example
```

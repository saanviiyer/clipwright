// Clipwright server: handles large video/subtitle uploads (multer disk
// storage), parses subtitles, suggests segments via Claude (or the mock), and
// renders 9:16 shorts with burned-in captions by shelling out to ffmpeg.
//
// OWN-CONTENT ONLY: rendering requires an explicit ownership acknowledgement.
// This app never downloads or scrapes video from other sites -- upload only --
// and never posts anywhere; it only exports shorts for the user to download.

import express, { type Request, type Response } from "express";
import multer from "multer";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseSubtitles, type Cue } from "../shared/subtitles.js";
import {
  DEFAULT_CAPTION_STYLE,
  DEFAULT_REFRAME,
  type CaptionStyle,
  type ReframeMode,
} from "../shared/types.js";
import { suggestFromTranscript, isMockMode } from "./lib/ai.js";
import { probeVideo, renderClip, type ProbeResult } from "./lib/render.js";
import { detectTranscriber, transcribe } from "./lib/transcribe.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..", "..");
const WORK_DIR = path.resolve(process.env.WORK_DIR || path.join(ROOT, "work"));
const DIST_DIR = path.join(ROOT, "dist");
const PORT = Number(process.env.PORT || 8787);

interface Project {
  id: string;
  videoPath: string;
  videoName: string;
  cues: Cue[];
  probe: ProbeResult;
  dir: string;
  outputs: Array<{ file: string; startSec: number; endSec: number; title: string }>;
}

const projects = new Map<string, Project>();

// ---- multer: disk storage into a per-request project directory ----
const storage = multer.diskStorage({
  destination: async (req, _file, cb) => {
    try {
      let id = (req as Request & { projectId?: string }).projectId;
      if (!id) {
        id = randomUUID();
        (req as Request & { projectId?: string }).projectId = id;
      }
      const dir = path.join(WORK_DIR, id, "input");
      await mkdir(dir, { recursive: true });
      cb(null, dir);
    } catch (err) {
      cb(err as Error, "");
    }
  },
  filename: (_req, file, cb) => {
    // Keep the original extension; prefix by field so video/subtitle are distinct.
    const safe = file.originalname.replace(/[^a-zA-Z0-9._-]/g, "_");
    cb(null, `${file.fieldname}-${safe}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 2 * 1024 * 1024 * 1024 }, // 2 GB
});

const app = express();
app.use(express.json({ limit: "2mb" }));

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, mockAI: isMockMode(), transcriber: detectTranscriber() });
});

// ---- Upload: video (required) + subtitle (optional) ----
app.post(
  "/api/upload",
  upload.fields([
    { name: "video", maxCount: 1 },
    { name: "subtitle", maxCount: 1 },
  ]),
  async (req: Request, res: Response) => {
    try {
      const id = (req as Request & { projectId?: string }).projectId;
      const files = req.files as Record<string, Express.Multer.File[]> | undefined;
      const video = files?.video?.[0];
      if (!id || !video) {
        res.status(400).json({ error: "A video file is required." });
        return;
      }

      let cues: Cue[] = [];
      const subtitle = files?.subtitle?.[0];
      if (subtitle) {
        const { readFile } = await import("node:fs/promises");
        const raw = await readFile(subtitle.path, "utf8");
        cues = parseSubtitles(raw);
      }

      const probe = await probeVideo(video.path);
      const project: Project = {
        id,
        videoPath: video.path,
        videoName: video.originalname,
        cues,
        probe,
        dir: path.join(WORK_DIR, id),
        outputs: [],
      };
      projects.set(id, project);

      res.json({
        projectId: id,
        video: {
          name: video.originalname,
          width: probe.width,
          height: probe.height,
          durationSec: probe.durationSec,
          hasAudio: probe.hasAudio,
        },
        cueCount: cues.length,
        cues,
        hasSubtitles: cues.length > 0,
      });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  }
);

// ---- Auto-transcribe (real if a whisper CLI is present, else an honest stub) ----
app.post("/api/transcribe", async (req: Request, res: Response) => {
  const { projectId } = req.body as { projectId?: string };
  const project = projectId ? projects.get(projectId) : undefined;
  if (!project) {
    res.status(404).json({ error: "Unknown project." });
    return;
  }
  const result = await transcribe(project.videoPath, project.dir);
  if (!result.ok) {
    res.status(501).json({ error: result.message, available: false });
    return;
  }
  project.cues = result.cues;
  res.json({ cueCount: result.cues.length, cues: result.cues, available: true });
});

// ---- Segment suggestions (Claude or deterministic mock) ----
app.post("/api/suggest", async (req: Request, res: Response) => {
  try {
    const { projectId } = req.body as { projectId?: string };
    const project = projectId ? projects.get(projectId) : undefined;
    if (!project) {
      res.status(404).json({ error: "Unknown project." });
      return;
    }
    if (project.cues.length === 0) {
      res.json({ suggestions: [], mock: isMockMode(), note: "No transcript available." });
      return;
    }
    const { suggestions, mock } = await suggestFromTranscript(project.cues);
    res.json({ suggestions, mock });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

interface RenderClipInput {
  startSec: number;
  endSec: number;
  title?: string;
  reframe?: ReframeMode;
  caption?: Partial<CaptionStyle>;
}

// ---- Render: OWNERSHIP ACK REQUIRED. Exports shorts; never posts them. ----
app.post("/api/render", async (req: Request, res: Response) => {
  try {
    const body = req.body as {
      projectId?: string;
      clips?: RenderClipInput[];
      ackOwnership?: boolean;
    };
    const project = body.projectId ? projects.get(body.projectId) : undefined;
    if (!project) {
      res.status(404).json({ error: "Unknown project." });
      return;
    }
    if (body.ackOwnership !== true) {
      res.status(403).json({
        error:
          "Ownership acknowledgement required. Clipwright is for content you own or have the rights to.",
      });
      return;
    }
    const clips = Array.isArray(body.clips) ? body.clips : [];
    if (clips.length === 0) {
      res.status(400).json({ error: "No clips to render." });
      return;
    }

    const outDir = path.join(project.dir, "output");
    await mkdir(outDir, { recursive: true });

    const rendered: Array<{
      file: string;
      title: string;
      startSec: number;
      endSec: number;
      burnedCaptions: boolean;
      downloadUrl: string;
    }> = [];

    for (let i = 0; i < clips.length; i++) {
      const clip = clips[i]!;
      const start = Math.max(0, Number(clip.startSec) || 0);
      const end = Number(clip.endSec) || 0;
      if (end <= start) continue;

      const reframe: ReframeMode = clip.reframe ?? DEFAULT_REFRAME;
      const caption: CaptionStyle = { ...DEFAULT_CAPTION_STYLE, ...(clip.caption ?? {}) };
      const fileName = `short-${i + 1}-${Math.round(start)}s-${Math.round(end)}s.mp4`;
      const outputPath = path.join(outDir, fileName);

      const result = await renderClip({
        inputPath: project.videoPath,
        outputPath,
        workDir: outDir,
        startSec: start,
        endSec: end,
        reframe,
        caption,
        cues: project.cues,
        hasAudio: project.probe.hasAudio,
      });

      const title = clip.title?.trim() || `Short ${i + 1}`;
      project.outputs.push({ file: fileName, startSec: start, endSec: end, title });
      rendered.push({
        file: fileName,
        title,
        startSec: start,
        endSec: end,
        burnedCaptions: result.burnedCaptions,
        downloadUrl: `/api/download/${project.id}/${encodeURIComponent(fileName)}`,
      });
    }

    if (rendered.length === 0) {
      res.status(400).json({ error: "No valid clips (check in/out points)." });
      return;
    }
    res.json({ rendered });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// ---- Download a rendered short (export only; no posting) ----
app.get("/api/download/:projectId/:file", (req: Request, res: Response) => {
  const projectId = req.params.projectId ?? "";
  const project = projects.get(projectId);
  if (!project) {
    res.status(404).json({ error: "Unknown project." });
    return;
  }
  // Prevent path traversal: only serve files we recorded for this project.
  const file = path.basename(req.params.file ?? "");
  const known = project.outputs.some((o) => o.file === file);
  if (!known) {
    res.status(404).json({ error: "Unknown file." });
    return;
  }
  res.download(path.join(project.dir, "output", file), file);
});

// ---- Serve the built client in production ----
if (existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR));
  app.get(/^(?!\/api\/).*/, (_req, res) => {
    res.sendFile(path.join(DIST_DIR, "index.html"));
  });
}

async function main() {
  await mkdir(WORK_DIR, { recursive: true });
  app.listen(PORT, () => {
    console.log(`Clipwright server on http://localhost:${PORT}`);
    console.log(`  work dir: ${WORK_DIR}`);
    console.log(`  AI mode:  ${isMockMode() ? "MOCK (no ANTHROPIC_API_KEY)" : "live (claude-sonnet-5)"}`);
    console.log(`  transcriber: ${detectTranscriber() ?? "none (subtitle upload is the primary path)"}`);
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

import express, { type NextFunction, type Request, type Response } from "express";
import multer from "multer";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Anthropic from "@anthropic-ai/sdk";
import { generateBrief, runTurn, type ClaudeClient } from "./agent.js";
import { SECTIONS, progress } from "./schema.js";
import { Store, type Session, type Upload } from "./store.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(here, "..", "public");

export const OPENED_MARKER = "[The client has just opened their onboarding link. Greet them and begin.]";
const MAX_MESSAGE_CHARS = 4000;
const MAX_TURNS_PER_SESSION = 300;
const VISION_TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);
const ALLOWED_UPLOADS = new Set([
  ...VISION_TYPES,
  "image/svg+xml",
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "text/plain",
]);

export function createApp(opts: { store: Store; client: ClaudeClient; adminPassword: string; publicUrl: string }) {
  const { store, client, adminPassword, publicUrl } = opts;
  const app = express();
  const busy = new Set<string>(); // one turn at a time per session
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024 } });

  app.disable("x-powered-by");
  app.use(express.json({ limit: "100kb" }));
  app.use("/static", express.static(PUBLIC_DIR));

  // ---------- helpers ----------

  function loadSession(req: Request, res: Response): Session | undefined {
    let s: Session | undefined;
    try {
      s = store.get(String(req.params.id));
    } catch {
      s = undefined;
    }
    if (!s) res.status(404).json({ error: "This onboarding link isn't valid. Please contact TuneStack." });
    return s;
  }

  function visibleHistory(s: Session) {
    const out: { role: "client" | "assistant"; text: string }[] = [];
    for (const m of s.messages) {
      const blocks = typeof m.content === "string" ? [{ type: "text", text: m.content }] : (m.content ?? []);
      for (const b of blocks as { type: string; text?: string }[]) {
        if (b.type !== "text" || !b.text || b.text === OPENED_MARKER) continue;
        out.push({ role: m.role === "user" ? "client" : "assistant", text: b.text });
      }
    }
    return out;
  }

  function startBrief(s: Session) {
    s.briefStatus = "generating";
    s.briefError = undefined;
    store.save(s);
    generateBrief(client, s)
      .then((brief) => {
        const fresh = store.get(s.id) ?? s;
        fresh.brief = brief;
        fresh.briefStatus = "ready";
        store.save(fresh);
        console.log(`[brief] ready for ${fresh.clientName} (${fresh.id})`);
      })
      .catch((err) => {
        const fresh = store.get(s.id) ?? s;
        fresh.briefStatus = "failed";
        fresh.briefError = err instanceof Error ? err.message : String(err);
        store.save(fresh);
        console.error(`[brief] failed for ${fresh.id}:`, err);
      });
  }

  async function turn(req: Request, res: Response, s: Session, content: Anthropic.Beta.BetaContentBlockParam[]) {
    if (busy.has(s.id)) return res.status(409).json({ error: "Still working on your last message, one moment." });
    if (s.messages.length / 2 > MAX_TURNS_PER_SESSION)
      return res.status(429).json({ error: "This chat has reached its limit. The TuneStack team will contact you." });
    busy.add(s.id);
    try {
      const result = await runTurn(client, s, content);
      store.save(s);
      if (result.justCompleted) startBrief(s);
      res.json({ reply: result.reply, status: s.status, progress: result.progress });
    } catch (err) {
      console.error(`[turn] ${s.id}:`, err);
      const status = err instanceof Anthropic.RateLimitError ? 503 : 500;
      res.status(status).json({ error: "Sorry, something went wrong on our side. Please try again in a minute." });
    } finally {
      busy.delete(s.id);
    }
  }

  // ---------- client-facing ----------

  app.get("/", (_req, res) => res.type("text").send("TuneStack onboarding is running."));
  app.get("/healthz", (_req, res) => res.json({ ok: true }));

  app.get("/onboard/:id", (_req, res) => res.sendFile(path.join(PUBLIC_DIR, "onboard.html")));

  app.get("/api/s/:id", (req, res) => {
    const s = loadSession(req, res);
    if (!s) return;
    res.json({ clientName: s.clientName, status: s.status, progress: progress(s.answers), history: visibleHistory(s) });
  });

  app.post("/api/s/:id/start", async (req, res) => {
    const s = loadSession(req, res);
    if (!s) return;
    if (s.messages.length > 0) return res.json({ reply: null, status: s.status, progress: progress(s.answers) });
    await turn(req, res, s, [{ type: "text", text: OPENED_MARKER }]);
  });

  app.post("/api/s/:id/message", async (req, res) => {
    const s = loadSession(req, res);
    if (!s) return;
    const text = typeof req.body?.text === "string" ? req.body.text.trim() : "";
    if (!text) return res.status(400).json({ error: "Message is empty." });
    if (text.length > MAX_MESSAGE_CHARS) return res.status(400).json({ error: "That message is too long. Please split it up." });
    await turn(req, res, s, [{ type: "text", text }]);
  });

  app.post("/api/s/:id/upload", upload.single("file"), async (req, res) => {
    const s = loadSession(req, res);
    if (!s) return;
    const file = req.file;
    if (!file) return res.status(400).json({ error: "No file received." });
    if (!ALLOWED_UPLOADS.has(file.mimetype))
      return res.status(400).json({ error: "Please upload images, PDFs, Word or Excel files." });
    if (s.uploads.length >= 60) return res.status(400).json({ error: "Upload limit reached for this project." });

    const id = crypto.randomUUID();
    const ext = path.extname(file.originalname).replace(/[^.a-zA-Z0-9]/g, "").slice(0, 8);
    const rec: Upload = {
      id,
      originalName: path.basename(file.originalname).slice(0, 200),
      storedName: `${id}${ext}`,
      mime: file.mimetype,
      bytes: file.size,
      uploadedAt: new Date().toISOString(),
    };
    fs.writeFileSync(path.join(store.uploadDir(s.id), rec.storedName), file.buffer);
    s.uploads.push(rec);
    store.save(s);

    const note = typeof req.body?.note === "string" ? req.body.note.slice(0, 500) : "";
    const content: Anthropic.Beta.BetaContentBlockParam[] = [];
    if (VISION_TYPES.has(file.mimetype) && file.size <= 5 * 1024 * 1024) {
      content.push({
        type: "image",
        source: { type: "base64", media_type: file.mimetype as "image/png", data: file.buffer.toString("base64") },
      });
    } else if (file.mimetype === "application/pdf" && file.size <= 10 * 1024 * 1024) {
      content.push({
        type: "document",
        source: { type: "base64", media_type: "application/pdf", data: file.buffer.toString("base64") },
      });
    }
    content.push({
      type: "text",
      text: `I've uploaded a file: ${rec.originalName}${note ? `. ${note}` : ""}`,
    });
    await turn(req, res, s, content);
  });

  // ---------- staff dashboard (HTTP Basic auth, any username) ----------

  function requireAdmin(req: Request, res: Response, next: NextFunction) {
    const header = req.headers.authorization ?? "";
    const [scheme, encoded] = header.split(" ");
    const password = scheme === "Basic" && encoded ? Buffer.from(encoded, "base64").toString().split(":").slice(1).join(":") : "";
    const a = Buffer.from(password);
    const b = Buffer.from(adminPassword);
    if (adminPassword && a.length === b.length && crypto.timingSafeEqual(a, b)) return next();
    res.set("WWW-Authenticate", 'Basic realm="TuneStack admin"').status(401).send("Authentication required");
  }

  app.use(["/admin", "/api/admin"], requireAdmin);

  app.get("/admin", (_req, res) => res.sendFile(path.join(PUBLIC_DIR, "admin.html")));

  app.get("/api/admin/schema", (_req, res) => res.json(SECTIONS));

  app.get("/api/admin/sessions", (_req, res) => {
    res.json(
      store.list().map((s) => ({
        id: s.id,
        clientName: s.clientName,
        status: s.status,
        briefStatus: s.briefStatus,
        progress: progress(s.answers),
        flags: s.flags.length,
        updatedAt: s.updatedAt,
        link: `${publicUrl}/onboard/${s.id}`,
      })),
    );
  });

  app.post("/api/admin/sessions", (req, res) => {
    const clientName = String(req.body?.clientName ?? "").trim().slice(0, 200);
    if (!clientName) return res.status(400).json({ error: "clientName is required" });
    const opt = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 2000) : undefined);
    const s = store.create(clientName, opt(req.body?.packageHint), opt(req.body?.staffNotes));
    res.status(201).json({ id: s.id, link: `${publicUrl}/onboard/${s.id}` });
  });

  app.get("/api/admin/sessions/:id", (req, res) => {
    const s = loadSession(req, res);
    if (!s) return;
    res.json({
      id: s.id,
      clientName: s.clientName,
      packageHint: s.packageHint,
      staffNotes: s.staffNotes,
      status: s.status,
      progress: progress(s.answers),
      answers: s.answers,
      flags: s.flags,
      uploads: s.uploads,
      brief: s.brief,
      briefStatus: s.briefStatus,
      briefError: s.briefError,
      history: visibleHistory(s),
      link: `${publicUrl}/onboard/${s.id}`,
    });
  });

  app.post("/api/admin/sessions/:id/brief", (req, res) => {
    const s = loadSession(req, res);
    if (!s) return;
    if (s.briefStatus === "generating") return res.status(409).json({ error: "Already generating" });
    startBrief(s);
    res.status(202).json({ briefStatus: "generating" });
  });

  app.get("/api/admin/sessions/:id/brief.md", (req, res) => {
    const s = loadSession(req, res);
    if (!s) return;
    if (!s.brief) return res.status(404).send("No brief yet");
    const safe = s.clientName.replace(/[^a-z0-9]+/gi, "-").toLowerCase();
    res.attachment(`brief-${safe}.md`).type("text/markdown").send(s.brief);
  });

  app.get("/api/admin/sessions/:id/uploads/:uploadId", (req, res) => {
    const s = loadSession(req, res);
    if (!s) return;
    const u = s.uploads.find((x) => x.id === req.params.uploadId);
    if (!u) return res.status(404).send("Not found");
    res.download(path.join(store.uploadDir(s.id), u.storedName), u.originalName);
  });

  return app;
}

// ---------- entry point ----------

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.loadEnvFile(); // optional local .env; production hosts inject real env vars
  } catch {}
  const port = Number(process.env.PORT ?? 3000);
  const adminPassword = process.env.ADMIN_PASSWORD ?? "";
  if (!adminPassword) console.warn("ADMIN_PASSWORD is not set: the /admin dashboard is locked.");
  const app = createApp({
    store: new Store(process.env.DATA_DIR ?? "./data"),
    client: new Anthropic(), // reads ANTHROPIC_API_KEY from the environment
    adminPassword,
    publicUrl: (process.env.PUBLIC_URL ?? `http://localhost:${port}`).replace(/\/$/, ""),
  });
  app.listen(port, () => console.log(`TuneStack onboarding agent on http://localhost:${port}`));
}

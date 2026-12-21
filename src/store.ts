import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import type Anthropic from "@anthropic-ai/sdk";
import type { Answers } from "./schema.js";

export interface Upload {
  id: string;
  originalName: string;
  storedName: string;
  mime: string;
  bytes: number;
  uploadedAt: string;
}

export interface Session {
  id: string; // unguessable; also the secret in the client's invite link
  clientName: string;
  packageHint?: string;
  staffNotes?: string;
  createdAt: string;
  updatedAt: string;
  status: "in_progress" | "complete";
  answers: Answers;
  flags: string[]; // follow-ups the agent raised for staff
  messages: Anthropic.Beta.BetaMessageParam[];
  uploads: Upload[];
  brief?: string;
  briefStatus: "none" | "generating" | "ready" | "failed";
  briefError?: string;
  completedAt?: string;
}

export class Store {
  constructor(private dataDir: string) {
    fs.mkdirSync(path.join(dataDir, "sessions"), { recursive: true });
    fs.mkdirSync(path.join(dataDir, "uploads"), { recursive: true });
  }

  private file(id: string) {
    if (!/^[a-f0-9-]{36}$/.test(id)) throw new Error("bad session id");
    return path.join(this.dataDir, "sessions", `${id}.json`);
  }

  uploadDir(id: string) {
    const dir = path.join(this.dataDir, "uploads", id);
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }

  create(clientName: string, packageHint?: string, staffNotes?: string): Session {
    const now = new Date().toISOString();
    const s: Session = {
      id: crypto.randomUUID(),
      clientName,
      packageHint,
      staffNotes,
      createdAt: now,
      updatedAt: now,
      status: "in_progress",
      answers: {},
      flags: [],
      messages: [],
      uploads: [],
      briefStatus: "none",
    };
    this.save(s);
    return s;
  }

  get(id: string): Session | undefined {
    try {
      return JSON.parse(fs.readFileSync(this.file(id), "utf8")) as Session;
    } catch {
      return undefined;
    }
  }

  save(s: Session) {
    s.updatedAt = new Date().toISOString();
    const target = this.file(s.id);
    const tmp = `${target}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(s, null, 2));
    fs.renameSync(tmp, target);
  }

  list(): Session[] {
    return fs
      .readdirSync(path.join(this.dataDir, "sessions"))
      .filter((n) => n.endsWith(".json"))
      .map((n) => this.get(n.replace(/\.json$/, "")))
      .filter((s): s is Session => !!s)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }
}

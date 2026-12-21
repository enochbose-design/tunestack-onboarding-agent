import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { runTool, runTurn, type ClaudeClient } from "../src/agent.js";
import { SECTIONS } from "../src/schema.js";
import { Store, type Session } from "../src/store.js";
import { createApp } from "../src/server.js";

// A scripted stand-in for the Anthropic client: returns queued responses and records requests.
function fakeClient(responses: any[], brief = "# Brief\nAll good.") {
  const requests: any[] = [];
  const client = {
    beta: {
      messages: {
        create: async (params: any) => {
          requests.push(structuredClone(params));
          const r = responses.shift();
          if (!r) throw new Error("no scripted response left");
          return { stop_reason: "end_turn", ...r };
        },
        stream: (params: any) => {
          requests.push(structuredClone(params));
          return { finalMessage: async () => ({ stop_reason: "end_turn", content: [{ type: "text", text: brief }] }) };
        },
      },
    },
  } as unknown as ClaudeClient;
  return { client, requests };
}

const text = (t: string) => ({ content: [{ type: "text", text: t }] });
const toolUse = (id: string, name: string, input: unknown) => ({
  stop_reason: "tool_use",
  content: [{ type: "tool_use", id, name, input }],
});

function allRequiredAnswers() {
  return SECTIONS.flatMap((s) => s.fields.filter((f) => f.required).map((f) => ({ section: s.key, field: f.key, value: "x" })));
}

let store: Store;
let session: Session;
beforeEach(() => {
  store = new Store(fs.mkdtempSync(path.join(os.tmpdir(), "onb-")));
  session = store.create("Bula Rentals", "Professional");
});

describe("tools", () => {
  it("saves valid answers, rejects unknown fields and credentials", () => {
    const out = runTool(session, "save_answers", {
      answers: [
        { section: "business", field: "business_name", value: "Bula Rentals" },
        { section: "business", field: "nope", value: "x" },
        { section: "access", field: "hosting", value: "cPanel, password: hunter2" },
      ],
    });
    const parsed = JSON.parse(out.content);
    expect(parsed.saved).toEqual(["business.business_name"]);
    expect(parsed.rejected).toHaveLength(2);
    expect(session.answers.business.business_name).toBe("Bula Rentals");
    expect(session.answers.access?.hosting).toBeUndefined();
  });

  it("won't complete until required fields are answered", () => {
    expect(runTool(session, "complete_onboarding", { recap: "-" }).isError).toBe(true);
    runTool(session, "save_answers", { answers: allRequiredAnswers() });
    expect(runTool(session, "complete_onboarding", { recap: "-" }).isError).toBeFalsy();
    expect(session.status).toBe("complete");
  });
});

describe("runTurn", () => {
  it("runs the tool loop and sends the expected request", async () => {
    const { client, requests } = fakeClient([
      toolUse("t1", "save_answers", { answers: [{ section: "business", field: "industry", value: "Car rental" }] }),
      text("Thanks! Where are you based?"),
    ]);
    const r = await runTurn(client, session, [{ type: "text", text: "We rent cars" }]);
    expect(r.reply).toBe("Thanks! Where are you based?");
    expect(session.answers.business.industry).toBe("Car rental");
    expect(session.messages.map((m) => m.role)).toEqual(["user", "assistant", "user", "assistant"]);
    const req = requests[0];
    expect(req.model).toBe("claude-opus-5-5");
    expect(req.fallbacks).toBe("default");
    expect(req.betas).toContain("server-side-fallback-2026-07-01");
    expect(req.tool_choice).toBeUndefined();
    expect(req.system[0].cache_control).toEqual({ type: "ephemeral" });
    expect(req.system[1].text).toContain("Bula Rentals");
    // history is append-only: request 2 starts with everything request 1 sent
    expect(requests[1].messages.slice(0, 1)).toEqual(requests[0].messages);
  });

  it("rolls back the turn on refusal", async () => {
    const { client } = fakeClient([{ stop_reason: "refusal", content: [] }]);
    const r = await runTurn(client, session, [{ type: "text", text: "hi" }]);
    expect(r.reply).toMatch(/Sorry/);
    expect(session.messages).toHaveLength(0);
  });

  it("rolls back on API errors", async () => {
    const { client } = fakeClient([]);
    await expect(runTurn(client, session, [{ type: "text", text: "hi" }])).rejects.toThrow();
    expect(session.messages).toHaveLength(0);
  });
});

describe("server", () => {
  it("invite -> chat -> complete -> brief", async () => {
    const { client } = fakeClient([
      text("Bula! Let's get your project started."),
      toolUse("t1", "save_answers", { answers: allRequiredAnswers() }),
      toolUse("t2", "complete_onboarding", { recap: "- all set" }),
      text("All done, the team will be in touch."),
    ]);
    const app = createApp({ store, client, adminPassword: "pw", publicUrl: "http://x" });
    const server = app.listen(0);
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const auth = { Authorization: "Basic " + Buffer.from("staff:pw").toString("base64") };
    try {
      expect((await fetch(`${base}/api/admin/sessions`)).status).toBe(401);
      const created = await (await fetch(`${base}/api/admin/sessions`, {
        method: "POST",
        headers: { ...auth, "Content-Type": "application/json" },
        body: JSON.stringify({ clientName: "Coral Cafe" }),
      })).json();
      expect(created.link).toBe(`http://x/onboard/${created.id}`);

      const start = await (await fetch(`${base}/api/s/${created.id}/start`, { method: "POST" })).json();
      expect(start.reply).toMatch(/Bula/);

      const msg = await (await fetch(`${base}/api/s/${created.id}/message`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: "here is everything" }),
      })).json();
      expect(msg.status).toBe("complete");

      const view = await (await fetch(`${base}/api/s/${created.id}`)).json();
      expect(view.history.map((h: any) => h.role)).toEqual(["assistant", "client", "assistant"]); // opener hidden

      await new Promise((r) => setTimeout(r, 50));
      const detail = await (await fetch(`${base}/api/admin/sessions/${created.id}`, { headers: auth })).json();
      expect(detail.briefStatus).toBe("ready");
      expect(detail.brief).toContain("# Brief");

      expect((await fetch(`${base}/api/s/not-a-real-id`)).status).toBe(404);
    } finally {
      server.close();
    }
  });
});

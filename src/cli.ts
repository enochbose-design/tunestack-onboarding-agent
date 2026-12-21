// Try the onboarding conversation in your terminal: npm run chat -- "Business name"
import readline from "node:readline/promises";
import Anthropic from "@anthropic-ai/sdk";
import { generateBrief, runTurn } from "./agent.js";
import { Store } from "./store.js";
import { OPENED_MARKER } from "./server.js";

try {
  process.loadEnvFile();
} catch {}

const store = new Store(process.env.DATA_DIR ?? "./data");
const client = new Anthropic();
const session = store.create(process.argv[2] ?? "Test Client", process.argv[3]);
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });

console.log(`Session ${session.id}. Type /brief to write the brief now, /quit to stop.\n`);
let r = await runTurn(client, session, [{ type: "text", text: OPENED_MARKER }]);
store.save(session);
console.log(`Assistant: ${r.reply}\n`);

while (true) {
  const line = (await rl.question("You: ")).trim();
  if (!line) continue;
  if (line === "/quit") break;
  if (line === "/brief" || (r.justCompleted && line === "/done")) {
    console.log("\nWriting brief...\n");
    session.brief = await generateBrief(client, session);
    session.briefStatus = "ready";
    store.save(session);
    console.log(session.brief);
    continue;
  }
  r = await runTurn(client, session, [{ type: "text", text: line }]);
  store.save(session);
  console.log(`\nAssistant: ${r.reply}\n[${r.progress.done}/${r.progress.total} required fields]\n`);
  if (r.justCompleted) console.log("Onboarding complete. Type /brief to generate the project brief.\n");
}
rl.close();

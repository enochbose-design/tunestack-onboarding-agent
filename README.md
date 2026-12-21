# TuneStack client onboarding agent

A chat assistant, powered by Claude (`claude-opus-5-5`), that onboards each new TuneStack website client. You send the client a private link; the assistant chats with them (phone-friendly) and collects:

- **Business basics** and **contacts**, including the one person who approves changes
- **Goals**: where enquiries come from, what customers ask, who replies, the call to action, deadline
- **Package and scope**: Essential / Professional / Premium, pages, features, monthly support, extras that need a custom quote
- **Brand assets**: logo, colours, fonts, tone, sites they like (clients upload files with the 📎 button; Claude looks at images and PDFs)
- **Content**: services and prices, photos, hours, address, socials, who supplies copy
- **Current site and domain**
- **Account access**: who owns the domain, hosting, email, Google Business Profile and social pages, and how TuneStack will be invited. **It never collects passwords**: the prompt forbids it and the server refuses to store anything that looks like a password, code or key.

When every required item is answered, the assistant recaps, hands over, and Claude writes a **project brief** for the team: client snapshot, goals, recommended package with price, sitemap and features, brand direction, a content checklist, an access table, the 40/30/30 payment schedule, open questions and next steps. Anything the assistant can't settle (custom quotes, budget or deadline worries) is flagged for staff.

## Staff dashboard

`/admin` (password = `ADMIN_PASSWORD`, any username):
1. Enter the client's business name (and optionally the package quoted and private notes for the assistant).
2. Send the generated link to the client by WhatsApp or email. They can stop and return to it any time.
3. Watch progress, read flags, download uploads, and read or download the brief. You can regenerate a brief at any time.

## Run it locally

Requires Node 20.12+ and an Anthropic API key from https://console.anthropic.com.

```bash
npm install
cp .env.example .env      # then fill in ANTHROPIC_API_KEY and ADMIN_PASSWORD in .env (never commit it)
npm run dev               # http://localhost:3000/admin
npm run chat -- "Coral Cafe" "Professional"   # or try a conversation in the terminal
npm test                  # offline tests, no API key needed
```

## Deploy

The repo includes `render.yaml` for [Render](https://render.com): New > Blueprint > this repo, then enter `ANTHROPIC_API_KEY`, `ADMIN_PASSWORD` and `PUBLIC_URL` (e.g. `https://onboard.tunestack.com`) when prompted. Data (conversations, uploads, briefs) lives on the attached disk at `/var/data`. Any Node host with a persistent disk works the same way.

## Changing things

| What | Where |
|---|---|
| Packages, prices, support plans, terms | `src/config.ts` |
| Questions the assistant must cover | `src/schema.ts` (`required: false` makes one optional) |
| Assistant tone and rules, brief layout | `src/prompt.ts` |
| Model, effort, tool loop | `src/agent.ts` |

## How it works

- `src/agent.ts` runs each chat turn on the Claude Messages API with three tools: `save_answers` (records checklist fields), `flag_for_staff`, and `complete_onboarding` (refuses until required fields are filled). Adaptive thinking at `medium` effort for chat, `high` for the brief.
- Refusals are retried server-side on Anthropic's recommended fallback model (`fallbacks: "default"`). The conversation history is append-only and the stable system prompt is prompt-cached to keep costs down.
- Data is stored as JSON files under `DATA_DIR` (one per client). For many clients or several servers, swap `src/store.ts` for a database.
- The client link contains a random, unguessable ID; treat it like a password and only send it to the client.

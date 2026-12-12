# EarnScout — an AI agent that finishes a real task

**Edvinci AI Hackathon 2026 · PS-04 Open Innovation** — "Build an AI agent that
finishes a real task for a real person."

EarnScout's task: *find free ($0 capital) earning opportunities for a real
person and finish with a concrete, checkable action plan* — not just chat text.

## What it does

1. You give the agent a task, your skills, and your free hours per day.
   Capital is fixed at **$0**.
2. The agent shows its plan as **visible steps**, then executes them:
   - **Hunt** — live web signals via the Hacker News Algolia search API. If a
     query is too specific and returns almost nothing, the agent broadens it
     step by step and reports which query actually worked (retry/recovery).
   - **Score & rank** — a deterministic engine ranks curated free opportunities
     (hackathons, bounties, bug bounties, content contests, testnets) by skill
     match, prize density, time fit and verification level. Candidates matching
     scam patterns (seed-phrase requests, entry fees, presales, "deposit to
     unlock earnings") are rejected with the reason shown.
   - **Convert** — live USD→IDR/INR rates from the Frankfurter FX API, with the
     rate date displayed.
   - **Verify on-chain** — read-only `eth_getCode` + ERC-20 `symbol()` /
     `decimals()` checks against a BSC public RPC verify 2 live example
     contracts (WBNB and BSC USDT); you can also paste your own address and
     it is checked next to a known-good reference. An address with no
     bytecode is reported honestly as unverified.
   - **Summarize** — a free LLM (Pollinations) writes a grounded summary using
     only the verified list. If the model is unavailable, the deterministic
     plan still ships and the run log says so honestly.
3. **Approval gate** — nothing is created until you approve. You can also edit
   a step's input (search query, contract address) and re-run just that step.
4. **Artifact** — a downloadable `earnscout-action-plan.md` with ranked
   opportunities, scores with reasons, deadlines, evidence, a **day-by-day
   schedule** at your pace, the on-chain verification results, the safety
   rules applied, and the full run log with per-step latency. Past runs are
   remembered on-device (memory across runs), and every run shows its total
   tool time and cost: **$0**, because every API used is free and keyless.

The ranked list can be filtered by type and by verification level
("curated only"). Independent tool steps run in parallel, each reporting
its own status and latency.

Every step reports its own status and latency; failures are reported honestly
instead of being hidden, and no single tool failure blocks the whole task.

## How AI is used

- **In the product:** an LLM plans the summary of the verified opportunity list
  (grounded — it is instructed to use only the verified entries and not invent
  others), while real external tools do the hunting, currency conversion and
  on-chain verification. A deterministic scoring engine is the fallback and
  the source of truth for rankings, so the agent still finishes if the model
  is down.
- **AI coding assistant:** this project was built with an AI coding assistant
  (Muse) during the hackathon hacking window, as allowed by the rules. The
  commit history shows the build step by step.

## Tech stack

- Next.js 15 (App Router) + React 19 + TypeScript
- External APIs (all free, no keys, no paid services):
  Hacker News Algolia search, Frankfurter FX, BSC public RPC, Pollinations LLM.
  Optional server-side LLM keys (Groq / OpenRouter / Gemini free tiers) are
  picked up from environment variables when present; none are required, and
  the static build calls the same free tools directly from the browser.
- No database; run history is stored in the browser (`localStorage`)

## Run locally

```bash
npm install
npm run dev
# open http://localhost:3000
```

Production build:

```bash
npm run build
npm start
```

No environment variables or API keys are required.

Static export (what the live demo uses):

```bash
NEXT_OUTPUT=export npm run build   # outputs ./out, host anywhere static
```

Live demo: https://lively-cobbler-f2ec85.netlify.app/
Repo: https://github.com/kocredaka/earnscout

## Safety rules

EarnScout never asks for a seed phrase, a deposit, or an entry fee, and never
presents an unverified opportunity as safe — verification level and evidence
are shown on every card. Always confirm deadlines and eligibility on the
official page before starting.

## Author

xuner (GitHub: kocredaka) — solo entry, built 11–13 Dec 2026 during the
Edvinci AI Hackathon 2026 hacking window.

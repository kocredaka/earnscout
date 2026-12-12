# EarnScout — demo video script (≤ 3 minutes)

Record screen + voice. Open the live site before recording:
https://lively-cobbler-f2ec85.netlify.app/

## 0:00–0:25 — The problem
"I'm xuner. I have skills and a few free hours a day, but zero capital.
Finding legitimate free ways to earn online means digging through scams —
entry fees, deposit-to-unlock, seed-phrase traps. So I built an agent that
does the digging, verifies what it finds with real tools, and finishes with
a plan I can actually check."

## 0:25–0:45 — Give the agent a task
Show the task box. Type a fresh task (judges will do the same), pick skills
(coding, AI, writing), set 2 hours/day. Point out: "Capital is fixed at
zero dollars — anything asking for money is rejected before ranking."
Click **Run the agent**.

## 0:45–1:40 — Watch the visible steps work
Narrate each step as it completes:
- Plan shown before any tool runs.
- Live web search (Hacker News API) — show the signals card, including
  anything rejected by the scam-pattern filter.
- Scoring engine ranks 14 curated free opportunities for my profile,
  with reasons for every score.
- Live FX conversion (Frankfurter) — prizes in rupiah and rupees.
- On-chain verification: two real BSC contracts checked read-only —
  bytecode size, symbol(), decimals(). "No signing, no wallet, ever."
- Free LLM writes a summary using only the verified list. If it were
  down, the deterministic plan would still ship and the log would say so.

## 1:40–2:10 — Approval gate + artifact
"Nothing is created until I approve." Click **Approve — create my action
plan**. Show the day-by-day schedule, then download
`earnscout-action-plan.md` and open it: ranked list, deadlines, evidence,
daily schedule, on-chain results, full run log with latencies. Total cost:
zero dollars.

## 2:10–2:40 — Edit & re-run (agent control)
Edit the on-chain step's address to a dead address
(`0x000000000000000000000000000000000000dEaD`), re-run just that step:
it honestly reports "no bytecode — unverified" next to the known-good
reference. "The agent reports failures instead of hiding them."

## 2:40–3:00 — Close
"EarnScout: an AI agent that finishes a real task — hunt, verify, rank,
approve, artifact. Built solo in the Edvinci hacking window with an AI
coding assistant, free tools only. Links are in the submission."

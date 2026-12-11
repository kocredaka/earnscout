"use client";

import { useEffect, useRef, useState } from "react";
import { buildPlanMarkdown, type Profile, type ScoredOpportunity } from "@/lib/agent";
import { directTool } from "@/lib/direct-tools";

const SKILL_OPTIONS = ["coding", "ai", "writing", "design", "content", "video", "crypto", "security", "data", "languages"];

type StepStatus = "pending" | "running" | "done" | "failed" | "waiting-approval";
type Step = {
  id: string;
  title: string;
  tool: string;
  status: StepStatus;
  detail: string;
  ms?: number;
  editableInput?: string;
};

type Fx = { idr: number; inr: number; date: string } | null;

const INITIAL_STEPS: Step[] = [
  { id: "plan", title: "Plan the task", tool: "planner", status: "pending", detail: "Break the task into visible steps before touching any tool." },
  { id: "search", title: "Hunt live signals (web search tool)", tool: "search", status: "pending", detail: "Query Hacker News Algolia for fresh hackathon / bounty signals.", editableInput: "free hackathon bounty prize" },
  { id: "score", title: "Score & rank curated opportunities", tool: "score", status: "pending", detail: "Deterministic engine: skill match, prize density, time fit, verification level, scam-pattern rejection." },
  { id: "fx", title: "Convert prizes to your currency (FX tool)", tool: "fx", status: "pending", detail: "Live USD→IDR/INR from Frankfurter (ECB rates), with rate date shown." },
  { id: "onchain", title: "Verify an on-chain contract (BSC RPC tool)", tool: "onchain", status: "pending", detail: "Read-only eth_getCode check: does the contract behind an opportunity actually exist on-chain?", editableInput: "0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c" },
  { id: "llm", title: "Write the agent summary (LLM tool)", tool: "llm", status: "pending", detail: "Free LLM writes a grounded summary of the verified list. If it fails, the deterministic plan still ships — and says so." },
  { id: "approve", title: "Your approval before creating the artifact", tool: "approval", status: "pending", detail: "Nothing public or irreversible happens without you. Review the ranked list, then approve to generate your action-plan file." },
  { id: "artifact", title: "Create the checkable artifact", tool: "artifact", status: "pending", detail: "Generate the downloadable action plan + run log. This file is the proof the task finished." },
];

export default function Home() {
  const [task, setTask] = useState("Find free ways for me to earn money online with $0 capital and give me a concrete plan for this week.");
  const [skills, setSkills] = useState<string[]>(["coding", "ai", "writing"]);
  const [hoursPerDay, setHoursPerDay] = useState(2);
  const [interests, setInterests] = useState("hackathons, bounties, AI tools");
  const [steps, setSteps] = useState<Step[]>(INITIAL_STEPS);
  const [running, setRunning] = useState(false);
  const [ranked, setRanked] = useState<ScoredOpportunity[]>([]);
  const [fx, setFx] = useState<Fx>(null);
  const [llmSummary, setLlmSummary] = useState<string | null>(null);
  const [planMd, setPlanMd] = useState<string>("");
  const [history, setHistory] = useState<{ at: string; task: string; top: string }[]>([]);
  const stateRef = useRef({ ranked: [] as ScoredOpportunity[], fx: null as Fx, llmSummary: null as string | null });
  const approvalRef = useRef<((ok: boolean) => void) | null>(null);

  useEffect(() => {
    try {
      const raw = localStorage.getItem("earnscout-history");
      if (raw) setHistory(JSON.parse(raw));
    } catch {}
  }, []);

  function patchStep(id: string, patch: Partial<Step>) {
    setSteps((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  }

  async function callTool(tool: string, input: Record<string, unknown>) {
    // Prefer the server route (keeps any LLM keys server-side); fall back to
    // calling the same free external tools directly from the browser so the
    // agent still finishes on static hosting.
    try {
      const res = await fetch("/api/tool", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tool, input }),
      });
      const data = (await res.json()) as { ok: boolean; ms: number; result?: any; error?: string };
      if (data.ok || tool === "llm") {
        if (data.ok) return data;
        const direct = await directTool(tool, input);
        return direct.ok ? direct : data;
      }
      return directTool(tool, input);
    } catch {
      return directTool(tool, input);
    }
  }

  async function runStep(id: string, profile: Profile): Promise<boolean> {
    const step = steps.find((s) => s.id === id);
    patchStep(id, { status: "running" });
    const t0 = Date.now();
    try {
      if (id === "plan") {
        patchStep(id, {
          status: "done",
          ms: Date.now() - t0,
          detail: `Task understood. Plan: hunt live signals → score curated free opportunities for skills [${profile.skills.join(", ")}] at ${profile.hoursPerDay}h/day, $0 capital → convert currency → verify on-chain → summarize → your approval → artifact.`,
        });
        return true;
      }
      if (id === "search") {
        const q = step?.editableInput || "free hackathon bounty prize";
        const r = await callTool("search", { query: q });
        if (!r.ok) throw new Error(r.error || "search failed");
        const hits = r.result.hits as { title: string; points: number; date: string; scam: { rejected: boolean } }[];
        const clean = hits.filter((h) => !h.scam.rejected);
        patchStep(id, {
          status: "done",
          ms: r.ms,
          detail: `${r.result.source}: ${hits.length} live signals for "${q}", ${clean.length} passed the scam-pattern filter. Latest: ${clean.slice(0, 3).map((h) => `"${h.title}" (${h.date})`).join(" · ") || "none"}`,
        });
        return true;
      }
      if (id === "score") {
        const r = await callTool("score", { profile });
        if (!r.ok) throw new Error(r.error || "scoring failed");
        const list = r.result.ranked as ScoredOpportunity[];
        stateRef.current.ranked = list;
        setRanked(list);
        patchStep(id, {
          status: "done",
          ms: r.ms,
          detail: `Ranked ${list.length} free opportunities. Top match: ${list[0]?.name} (${list[0]?.score}/100). Every candidate passed the $0-capital + scam-pattern gate.`,
        });
        return true;
      }
      if (id === "fx") {
        const r = await callTool("fx", {});
        if (!r.ok) throw new Error(r.error || "FX failed");
        const f = { idr: r.result.idr, inr: r.result.inr, date: r.result.date };
        stateRef.current.fx = f;
        setFx(f);
        patchStep(id, {
          status: "done",
          ms: r.ms,
          detail: `${r.result.source}: 1 USD = Rp${f.idr.toLocaleString()} / ₹${f.inr} (rate date ${f.date}).`,
        });
        return true;
      }
      if (id === "onchain") {
        const addr = step?.editableInput || "0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c";
        const r = await callTool("onchain", { address: addr });
        if (!r.ok) throw new Error(r.error || "on-chain check failed");
        patchStep(id, {
          status: "done",
          ms: r.ms,
          detail: `${r.result.source}: ${addr} → ${r.result.hasCode ? `deployed bytecode present (${r.result.codeBytes} bytes)` : "NO bytecode"}. ${r.result.verdict}`,
        });
        return true;
      }
      if (id === "llm") {
        const top = stateRef.current.ranked.slice(0, 5);
        const prompt =
          `You are EarnScout, an agent that finds free ($0 capital) earning opportunities. ` +
          `User task: "${profile.task}". Skills: ${profile.skills.join(", ")}. Time: ${profile.hoursPerDay} hours/day. ` +
          `Verified ranked opportunities (use ONLY these, do not invent others): ` +
          top.map((o, i) => `${i + 1}. ${o.name} — ${o.prizeNote}, score ${o.score}/100, ~${o.hoursNeeded}h`).join("; ") +
          `. Write a short, honest summary (max 150 words): what to do first this week and why, and one risk warning. Plain text only.`;
        const r = await callTool("llm", { prompt });
        if (!r.ok) throw new Error(r.error || "LLM unavailable");
        stateRef.current.llmSummary = r.result.text;
        setLlmSummary(r.result.text);
        patchStep(id, { status: "done", ms: r.ms, detail: `${r.result.source}: summary written from the verified list only.` });
        return true;
      }
      return true;
    } catch (err) {
      patchStep(id, {
        status: "failed",
        ms: Date.now() - t0,
        detail: `Failed honestly: ${err instanceof Error ? err.message : String(err)}. You can edit the input and re-run this step; the rest of the plan does not depend on it.`,
      });
      return false;
    }
  }

  async function runAgent() {
    if (running) return;
    setRunning(true);
    setPlanMd("");
    setLlmSummary(null);
    stateRef.current = { ranked: [], fx: null, llmSummary: null };
    setSteps((prev) => prev.map((s) => ({ ...s, status: "pending", ms: undefined })));
    const profile: Profile = { task, skills, hoursPerDay, capitalUsd: 0, interests };

    for (const id of ["plan", "search", "score", "fx", "onchain", "llm"]) {
      await runStep(id, profile);
    }

    // Approval gate — the artifact is only created after the user approves.
    patchStep("approve", { status: "waiting-approval", detail: "Review the ranked opportunities below. Approve to generate your downloadable action plan, or stop here — nothing has been created or shared yet." });
    const approved = await new Promise<boolean>((resolve) => {
      approvalRef.current = resolve;
    });
    if (!approved) {
      patchStep("approve", { status: "failed", detail: "You declined. No artifact was created. Edit the task/profile and run again any time." });
      setRunning(false);
      return;
    }
    patchStep("approve", { status: "done", detail: "Approved by you. Generating the artifact now." });

    patchStep("artifact", { status: "running" });
    const t0 = Date.now();
    const runLog = steps
      .filter((s) => s.id !== "artifact")
      .map((s) => ({ step: s.title, status: s.status, detail: s.detail, ms: s.ms ?? 0 }));
    const md = buildPlanMarkdown({
      profile,
      ranked: stateRef.current.ranked,
      fx: stateRef.current.fx,
      llmSummary: stateRef.current.llmSummary,
      runLog,
    });
    setPlanMd(md);
    patchStep("artifact", {
      status: "done",
      ms: Date.now() - t0,
      detail: "Action plan generated below — download it, check every link and deadline yourself, and start with #1 today. Run saved to your history on this device.",
    });
    const entry = {
      at: new Date().toLocaleString(),
      task,
      top: stateRef.current.ranked[0]?.name ?? "-",
    };
    setHistory((prev) => {
      const next = [entry, ...prev].slice(0, 10);
      try { localStorage.setItem("earnscout-history", JSON.stringify(next)); } catch {}
      return next;
    });
    setRunning(false);
  }

  function downloadPlan() {
    const blob = new Blob([planMd], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "earnscout-action-plan.md";
    a.click();
    URL.revokeObjectURL(url);
  }

  const waitingApproval = steps.some((s) => s.status === "waiting-approval");

  return (
    <main>
      <div className="small">EDVINCI AI HACKATHON 2026 · OPEN INNOVATION (PS-04)</div>
      <h1>EarnScout</h1>
      <p className="sub">
        An AI agent that finishes a real task for a real person: it hunts free ($0 capital) earning
        opportunities, verifies them with real external tools, ranks them for your profile, asks your
        approval, and finishes with a checkable action-plan artifact — not just chat text.
      </p>

      <div className="card">
        <label>Your task for the agent</label>
        <textarea rows={2} value={task} onChange={(e) => setTask(e.target.value)} />
        <label>Your skills</label>
        <div className="chips">
          {SKILL_OPTIONS.map((s) => (
            <button
              key={s}
              className={`chip ${skills.includes(s) ? "on" : ""}`}
              onClick={() => setSkills((prev) => (prev.includes(s) ? prev.filter((x) => x !== s) : [...prev, s]))}
            >
              {s}
            </button>
          ))}
        </div>
        <div className="row">
          <div>
            <label>Free hours per day</label>
            <input type="number" min={0.5} max={12} step={0.5} value={hoursPerDay} onChange={(e) => setHoursPerDay(Number(e.target.value))} />
          </div>
          <div>
            <label>Interests</label>
            <input value={interests} onChange={(e) => setInterests(e.target.value)} />
          </div>
        </div>
        <p className="small">Capital constraint is fixed at <b>$0</b>: EarnScout rejects anything asking for a deposit, entry fee, presale, or seed phrase.</p>
        <button className="primary" onClick={runAgent} disabled={running}>
          {running ? "Agent working…" : "Run the agent"}
        </button>
      </div>

      <h2>Agent run — visible steps, real tools</h2>
      <div className="card">
        {steps.map((s, i) => (
          <div className="step" key={s.id}>
            <div className={`dot ${s.status}`}>{s.status === "done" ? "✓" : s.status === "failed" ? "!" : i + 1}</div>
            <div className="step-body">
              <div className="step-title">
                {s.title}
                <span className="badge">{s.tool}</span>
                {s.ms !== undefined && <span className="badge">{s.ms} ms</span>}
                <span className="badge">{s.status}</span>
              </div>
              <div className="step-detail">{s.detail}</div>
              {s.editableInput !== undefined && (
                <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                  <input
                    value={s.editableInput}
                    onChange={(e) => patchStep(s.id, { editableInput: e.target.value })}
                    aria-label={`${s.title} input`}
                  />
                  <button
                    className="ghost"
                    disabled={running}
                    onClick={() => runStep(s.id, { task, skills, hoursPerDay, capitalUsd: 0, interests })}
                  >
                    Edit &amp; re-run step
                  </button>
                </div>
              )}
              {s.id === "approve" && waitingApproval && (
                <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
                  <button className="primary" style={{ marginTop: 0 }} onClick={() => approvalRef.current?.(true)}>
                    Approve — create my action plan
                  </button>
                  <button className="ghost" onClick={() => approvalRef.current?.(false)}>
                    Stop, don&apos;t create anything
                  </button>
                </div>
              )}
            </div>
          </div>
        ))}
      </div>

      {llmSummary && (
        <>
          <h2>Agent summary</h2>
          <div className="card"><p style={{ lineHeight: 1.65, margin: 0 }}>{llmSummary}</p></div>
        </>
      )}

      {ranked.length > 0 && (
        <>
          <h2>Ranked free opportunities {fx && <span className="small">(1 USD = Rp{fx.idr.toLocaleString()} / ₹{fx.inr}, {fx.date})</span>}</h2>
          {ranked.slice(0, 6).map((o) => (
            <div className="card" key={o.id}>
              <div className="opp-head">
                <div>
                  <div style={{ fontWeight: 700, fontSize: 17 }}>{o.name}</div>
                  <div className="small">{o.prizeNote} · {o.deadlineNote} · ~{o.hoursNeeded}h (~{o.daysNeeded} day(s) for you)</div>
                </div>
                <div className="score">{o.score}<span className="small">/100</span></div>
              </div>
              <p className="small" style={{ marginBottom: 4 }}>
                Verification: <b className={o.verified === "curated" ? "good" : "warn"}>{o.verified}</b> — {o.evidence}
              </p>
              <p className="small" style={{ marginBottom: 4 }}>Why this rank: {o.scoreReasons.join("; ")}</p>
              <p className="small" style={{ margin: 0 }}>
                Payout: {o.payout}
                {fx && <> · ~Rp{Math.round(o.prizeUsd * fx.idr).toLocaleString()}</>} ·{" "}
                <a href={o.url} target="_blank" rel="noreferrer">Official link</a>
              </p>
            </div>
          ))}
        </>
      )}

      {planMd && (
        <>
          <h2>Your artifact — action plan</h2>
          <div className="card">
            <button className="primary" style={{ marginTop: 0 }} onClick={downloadPlan}>
              Download earnscout-action-plan.md
            </button>
            <pre className="plan" style={{ marginTop: 14 }}>{planMd}</pre>
          </div>
        </>
      )}

      {history.length > 0 && (
        <>
          <h2>Past runs (remembered on this device)</h2>
          <div className="card">
            {history.map((h, i) => (
              <p className="small" key={i} style={{ margin: "4px 0" }}>
                {h.at} — “{h.task}” → top match: <b>{h.top}</b>
              </p>
            ))}
          </div>
        </>
      )}

      <footer>
        EarnScout never asks for a seed phrase, a deposit, or an entry fee, and never presents an
        unverified opportunity as safe. Always confirm deadlines and eligibility on the official page
        before starting. Built during the Edvinci AI Hackathon 2026 hacking window (11–13 Dec 2026).
      </footer>
    </main>
  );
}

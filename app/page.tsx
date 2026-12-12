"use client";

import { useEffect, useRef, useState } from "react";
import { buildDailyPlan, buildPlanMarkdown, type Profile, type ScoredOpportunity } from "@/lib/agent";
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
  { id: "search", title: "Hunt live signals (web search tool)", tool: "search", status: "pending", detail: "Query Hacker News Algolia for fresh hackathon / bounty signals.", editableInput: "hackathon prize" },
  { id: "score", title: "Score & rank curated opportunities", tool: "score", status: "pending", detail: "Deterministic engine: skill match, prize density, time fit, verification level, scam-pattern rejection." },
  { id: "fx", title: "Convert prizes to your currency (FX tool)", tool: "fx", status: "pending", detail: "Live USD→IDR/INR from Frankfurter (ECB rates), with rate date shown." },
  { id: "onchain", title: "Verify an on-chain contract (BSC RPC tool)", tool: "onchain", status: "pending", detail: "Read-only eth_getCode + symbol()/decimals() checks on 2 live example contracts (WBNB + BSC USDT), or edit in your own address.", editableInput: "0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c" },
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
  const [signals, setSignals] = useState<{ title: string; url: string; points: number; date: string; scam: { rejected: boolean; hits: string[] } }[]>([]);
  const [onchainChecks, setOnchainChecks] = useState<{ label: string; address: string; hasCode: boolean; codeBytes: number; symbol?: string | null; decimals?: number | null; verdict: string }[]>([]);
  const [kindFilter, setKindFilter] = useState("all");
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [runSummary, setRunSummary] = useState<{ totalMs: number; toolsOk: number; toolsTotal: number } | null>(null);
  const stepRef = useRef<Map<string, Step>>(new Map());
  const stateRef = useRef({ ranked: [] as ScoredOpportunity[], fx: null as Fx, llmSummary: null as string | null });
  const approvalRef = useRef<((ok: boolean) => void) | null>(null);
  const onchainChecksRef = useRef<typeof onchainChecks>([]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem("earnscout-history");
      if (raw) setHistory(JSON.parse(raw));
    } catch {}
  }, []);

  function patchStep(id: string, patch: Partial<Step>) {
    // Keep a ref mirror so the artifact run log reads final step states,
    // not the stale closure captured when the run started.
    const cur = stepRef.current.get(id) ?? INITIAL_STEPS.find((x) => x.id === id)!;
    stepRef.current.set(id, { ...cur, ...patch });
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
        const q = step?.editableInput || "hackathon prize";
        const r = await callTool("search", { query: q });
        if (!r.ok) throw new Error(r.error || "search failed");
        const hits = r.result.hits as typeof signals;
        setSignals(hits);
        const clean = hits.filter((h) => !h.scam.rejected);
        const broadened = r.result.queryUsed && r.result.queryUsed !== q
          ? ` Query "${q}" returned too few signals, so the agent broadened to "${r.result.queryUsed}" (tried: ${(r.result.tried ?? []).join(" → ")}).`
          : "";
        patchStep(id, {
          status: "done",
          ms: r.ms,
          detail: `${r.result.source}: ${hits.length} live signals, ${clean.length} passed the scam-pattern filter.${broadened} Latest: ${clean.slice(0, 3).map((h) => `"${h.title}" (${h.date})`).join(" · ") || "none"}`,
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
        const checks = r.result.checks as typeof onchainChecks;
        onchainChecksRef.current = checks;
        setOnchainChecks(checks);
        patchStep(id, {
          status: "done",
          ms: r.ms,
          detail: `${r.result.source}: ` + checks.map((c) => `${c.label.split(" — ")[0]} ${c.address.slice(0, 10)}… → ${c.hasCode ? `${c.codeBytes} bytes bytecode, symbol()=${c.symbol ?? "?"}, decimals=${c.decimals ?? "?"}` : "NO bytecode — unverified"}`).join(" · "),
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
    setSignals([]);
    setOnchainChecks([]);
    setRunSummary(null);
    stepRef.current = new Map(INITIAL_STEPS.map((s) => [s.id, { ...s }]));
    stateRef.current = { ranked: [], fx: null, llmSummary: null };
    setSteps((prev) => prev.map((s) => ({ ...s, status: "pending", ms: undefined })));
    const profile: Profile = { task, skills, hoursPerDay, capitalUsd: 0, interests };

    await runStep("plan", profile);
    // Independent tools run in parallel; each step still reports its own
    // status/latency, and one failure never blocks the others.
    await Promise.all(["search", "score", "fx", "onchain"].map((id) => runStep(id, profile)));
    await runStep("llm", profile);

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
    const finalSteps = INITIAL_STEPS.map((s) => stepRef.current.get(s.id) ?? s);
    const runLog = finalSteps
      .filter((s) => s.id !== "artifact")
      .map((s) => ({ step: s.title, status: s.status, detail: s.detail, ms: s.ms ?? 0 }));
    const md = buildPlanMarkdown({
      profile,
      ranked: stateRef.current.ranked,
      fx: stateRef.current.fx,
      llmSummary: stateRef.current.llmSummary,
      onchain: onchainChecksRef.current,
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
    const toolSteps = finalSteps.filter((s) => ["search", "score", "fx", "onchain", "llm"].includes(s.id));
    setRunSummary({
      totalMs: finalSteps.reduce((a, s) => a + (s.ms ?? 0), 0),
      toolsOk: toolSteps.filter((s) => s.status === "done").length,
      toolsTotal: toolSteps.length,
    });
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

      {runSummary && (
        <div className="card">
          <b>Run finished.</b> <span className="small">
            {runSummary.toolsOk}/{runSummary.toolsTotal} tools succeeded · total tool time {(runSummary.totalMs / 1000).toFixed(1)}s ·
            cost to you: <b>$0</b> (every API used is free and keyless) · artifact below is your checkable proof.
          </span>
        </div>
      )}

      {signals.length > 0 && (
        <>
          <h2>Live signals the agent found (web search tool)</h2>
          <div className="card">
            {signals.slice(0, 6).map((h, i) => (
              <p className="small" key={i} style={{ margin: "5px 0" }}>
                {h.scam.rejected ? <span className="bad">✗ rejected (scam pattern)</span> : <span className="good">✓ passed filter</span>}{" "}
                {h.url ? <a href={h.url} target="_blank" rel="noreferrer">{h.title}</a> : h.title} · {h.date} · {h.points} pts
              </p>
            ))}
            <p className="small">Signals are leads, not endorsements — EarnScout ranks only its curated, free-entry list below and labels everything else unverified.</p>
          </div>
        </>
      )}

      {onchainChecks.length > 0 && (
        <>
          <h2>On-chain verification (read-only, BSC)</h2>
          {onchainChecks.map((c) => (
            <div className="card" key={c.address}>
              <div style={{ fontWeight: 700 }}>{c.label}</div>
              <p className="small" style={{ margin: "4px 0" }}>
                <code>{c.address}</code><br />
                {c.hasCode
                  ? <span className="good">✓ deployed bytecode ({c.codeBytes} bytes) · symbol() = {c.symbol ?? "?"} · decimals = {c.decimals ?? "?"}</span>
                  : <span className="bad">✗ no bytecode — treat as unverified</span>}
              </p>
              <p className="small" style={{ margin: 0 }}>{c.verdict} Read-only: EarnScout never asks you to sign or send anything.</p>
            </div>
          ))}
        </>
      )}

      {ranked.length > 0 && (
        <>
          <h2>Your day-by-day plan ({hoursPerDay} h/day)</h2>
          <div className="card">
            {buildDailyPlan({ task, skills, hoursPerDay, capitalUsd: 0, interests }, ranked).map((d) => (
              <p className="small" key={d.day} style={{ margin: "5px 0" }}>
                <b>Day {d.day}:</b> {d.blocks.map((b) => `${b.hours}h on ${b.opportunity} — ${b.focus}`).join(" · ")}
              </p>
            ))}
          </div>
        </>
      )}

      {ranked.length > 0 && (
        <>
          <h2>Ranked free opportunities {fx && <span className="small">(1 USD = Rp{fx.idr.toLocaleString()} / ₹{fx.inr}, {fx.date})</span>}</h2>
          <div className="card">
            <div className="row">
              <div>
                <label>Filter by type</label>
                <select value={kindFilter} onChange={(e) => setKindFilter(e.target.value)}>
                  <option value="all">All types</option>
                  {[...new Set(ranked.map((o) => o.kind))].map((k) => (
                    <option key={k} value={k}>{k}</option>
                  ))}
                </select>
              </div>
              <div>
                <label>Verification</label>
                <button className={`chip ${verifiedOnly ? "on" : ""}`} onClick={() => setVerifiedOnly((v) => !v)}>
                  Curated only {verifiedOnly ? "✓" : ""}
                </button>
                <p className="small" style={{ margin: "6px 0 0" }}>Every entry is free ($0 capital) by construction — anything asking for a deposit or fee is rejected before ranking.</p>
              </div>
            </div>
          </div>
          {ranked
            .filter((o) => (kindFilter === "all" || o.kind === kindFilter) && (!verifiedOnly || o.verified === "curated"))
            .slice(0, 6)
            .map((o) => (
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

      <h2>How EarnScout works</h2>
      <div className="card">
        <p className="small" style={{ margin: "4px 0" }}><b>1. Plan first.</b> The agent shows its steps before touching any tool; you can edit a step&apos;s input and re-run just that step.</p>
        <p className="small" style={{ margin: "4px 0" }}><b>2. Real tools, not vibes.</b> Live web search (Hacker News Algolia, with query broadening if a search comes back empty), live FX (Frankfurter/ECB), read-only on-chain checks (BSC RPC), and a free LLM that may only summarize the verified list.</p>
        <p className="small" style={{ margin: "4px 0" }}><b>3. Honest fallback.</b> If the LLM or any tool fails, the deterministic scoring engine still finishes the task and the run log says exactly what failed.</p>
        <p className="small" style={{ margin: "4px 0" }}><b>4. Your approval, then an artifact.</b> Nothing is created until you approve; the result is a downloadable action plan with a day-by-day schedule and the full run log — checkable, not just chat.</p>
      </div>

      <footer>
        EarnScout never asks for a seed phrase, a deposit, or an entry fee, and never presents an
        unverified opportunity as safe. Always confirm deadlines and eligibility on the official page
        before starting. Built during the Edvinci AI Hackathon 2026 hacking window (11–13 Dec 2026).
      </footer>
    </main>
  );
}

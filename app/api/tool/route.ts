import { NextRequest, NextResponse } from "next/server";
import { scoreOpportunities, scamCheck, type Profile } from "@/lib/agent";

// EarnScout agent tools. Each tool is a real external call (or the local
// deterministic engine) and reports its own latency + failure honestly.
// The client orchestrates the steps so the user sees the plan, can edit a
// step's input, re-run it, and must approve before the artifact is created.

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

async function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    p,
    new Promise<T>((_, reject) => setTimeout(() => reject(new Error(`timeout after ${ms}ms`)), ms)),
  ]);
}

async function hnSearch(query: string) {
  const cutoff = Math.floor(Date.now() / 1000) - 2 * 365 * 86400;
  const url = `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(
    query,
  )}&tags=story&hitsPerPage=8&numericFilters=created_at_i>${cutoff}`;
  const res = await withTimeout(fetch(url, { headers: { "User-Agent": UA } }), 12000);
  if (!res.ok) throw new Error(`HN Algolia HTTP ${res.status}`);
  const data = (await res.json()) as {
    hits: { title: string; url: string | null; points: number; created_at: string }[];
  };
  return data.hits
    .filter((h) => h.title)
    .map((h) => ({
      title: h.title,
      url: h.url ?? "",
      points: h.points,
      date: h.created_at?.slice(0, 10),
      scam: scamCheck(`${h.title} ${h.url ?? ""}`),
    }));
}

async function toolSearch(query: string) {
  // Tool 1: live web signal — Hacker News Algolia search API (free, no key).
  // Retry/recovery: an over-specific query can return zero signals, so
  // broaden step by step and report honestly which query actually worked.
  const attempts = [...new Set([query, "hackathon prize", "bug bounty", "hackathon"])];
  let hits: Awaited<ReturnType<typeof hnSearch>> = [];
  let queryUsed = query;
  const tried: string[] = [];
  for (const q of attempts) {
    tried.push(q);
    hits = await hnSearch(q);
    queryUsed = q;
    if (hits.length >= 3) break;
  }
  return { source: "Hacker News Algolia API", query, queryUsed, tried, hits };
}

async function toolFx() {
  // Tool 2: live FX — Frankfurter (ECB rates, free, no key).
  const res = await withTimeout(
    fetch("https://api.frankfurter.dev/v1/latest?base=USD&symbols=IDR,INR", {
      headers: { "User-Agent": UA },
    }),
    12000,
  );
  if (!res.ok) throw new Error(`Frankfurter HTTP ${res.status}`);
  const data = (await res.json()) as { date: string; rates: { IDR: number; INR: number } };
  return { source: "Frankfurter (ECB reference rates)", date: data.date, idr: data.rates.IDR, inr: data.rates.INR };
}

const DEFAULT_ONCHAIN_TARGETS = [
  { label: "Wrapped BNB (WBNB) — example payout token on BSC", address: "0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c" },
  { label: "BSC USDT — example payout token on BSC", address: "0x55d398326f99059fF775485246999027B3197955" },
];

async function bscRpc(method: string, params: unknown[]): Promise<string> {
  const res = await withTimeout(
    fetch("https://bsc-dataseed.binance.org", {
      method: "POST",
      headers: { "Content-Type": "application/json", "User-Agent": UA },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    }),
    12000,
  );
  if (!res.ok) throw new Error(`BSC RPC HTTP ${res.status}`);
  const data = (await res.json()) as { result?: string; error?: { message: string } };
  if (data.error) throw new Error(`BSC RPC: ${data.error.message}`);
  return data.result ?? "0x";
}

function decodeAbiString(hex: string): string | null {
  try {
    if (!hex || hex === "0x" || hex.length < 130) return null;
    const raw = hex.slice(2);
    const len = parseInt(raw.slice(64, 128), 16);
    const bytes = raw.slice(128, 128 + len * 2);
    return Buffer.from(bytes, "hex").toString("utf8");
  } catch {
    return null;
  }
}

async function toolOnchain(input: Record<string, unknown>) {
  // Tool 3: on-chain verification — BSC public RPC, read-only eth_getCode
  // plus ERC-20 symbol()/decimals() identity checks, for 2 example contracts
  // (or the user's own address + one known-good reference).
  const targets =
    (input.targets as { label: string; address: string }[] | undefined) ??
    (input.address
      ? [{ label: "Contract you entered", address: String(input.address) }, DEFAULT_ONCHAIN_TARGETS[1]]
      : DEFAULT_ONCHAIN_TARGETS);
  const checks = [];
  for (const t of targets.slice(0, 3)) {
    if (!/^0x[0-9a-fA-F]{40}$/.test(t.address)) throw new Error(`invalid contract address: ${t.address}`);
    const code = await bscRpc("eth_getCode", [t.address, "latest"]);
    const codeBytes = Math.max(0, (code.length - 2) / 2);
    let symbol: string | null = null;
    let decimals: number | null = null;
    if (codeBytes > 0) {
      symbol = decodeAbiString(await bscRpc("eth_call", [{ to: t.address, data: "0x95d89b41" }, "latest"]));
      const dec = await bscRpc("eth_call", [{ to: t.address, data: "0x313ce567" }, "latest"]);
      decimals = dec !== "0x" ? parseInt(dec, 16) : null;
    }
    checks.push({
      label: t.label,
      address: t.address,
      hasCode: codeBytes > 0,
      codeBytes,
      symbol,
      decimals,
      verdict:
        codeBytes > 0
          ? `Contract exists on-chain with deployed bytecode${symbol ? ` and answers symbol() = ${symbol}` : ""}.`
          : "No bytecode at this address — treat any opportunity pointing here as unverified.",
    });
  }
  return { source: "BSC public RPC (eth_getCode + symbol/decimals)", checks };
}

async function toolLlm(prompt: string) {
  // Tool 4: language model. Free-tier providers in order; keys come from
  // server env vars only (never committed). If every provider fails, the
  // caller falls back to the deterministic engine and says so honestly.
  const errors: string[] = [];

  const groqKey = process.env.GROQ_API_KEY;
  if (groqKey) {
    try {
      const res = await withTimeout(
        fetch("https://api.groq.com/openai/v1/chat/completions", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${groqKey}` },
          body: JSON.stringify({
            model: process.env.GROQ_MODEL || "llama-3.3-70b-versatile",
            messages: [{ role: "user", content: prompt }],
            max_tokens: 500,
          }),
        }),
        30000,
      );
      if (!res.ok) throw new Error(`Groq HTTP ${res.status}`);
      const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
      const text = data.choices?.[0]?.message?.content?.trim();
      if (!text) throw new Error("Groq returned empty text");
      return { source: "Groq free-tier LLM", text: text.slice(0, 4000) };
    } catch (e) {
      errors.push(e instanceof Error ? e.message : String(e));
    }
  }

  const openRouterKey = process.env.OPENROUTER_API_KEY;
  if (openRouterKey) {
    try {
      const res = await withTimeout(
        fetch("https://openrouter.ai/api/v1/chat/completions", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${openRouterKey}` },
          body: JSON.stringify({
            model: process.env.OPENROUTER_MODEL || "meta-llama/llama-3.3-70b-instruct:free",
            messages: [{ role: "user", content: prompt }],
            max_tokens: 500,
          }),
        }),
        30000,
      );
      if (!res.ok) throw new Error(`OpenRouter HTTP ${res.status}`);
      const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
      const text = data.choices?.[0]?.message?.content?.trim();
      if (!text) throw new Error("OpenRouter returned empty text");
      return { source: "OpenRouter free-model LLM", text: text.slice(0, 4000) };
    } catch (e) {
      errors.push(e instanceof Error ? e.message : String(e));
    }
  }

  const geminiKey = process.env.GEMINI_API_KEY;
  if (geminiKey) {
    try {
      const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";
      const res = await withTimeout(
        fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": geminiKey },
          body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
        }),
        30000,
      );
      if (!res.ok) throw new Error(`Gemini HTTP ${res.status}`);
      const data = (await res.json()) as {
        candidates?: { content?: { parts?: { text?: string }[] } }[];
      };
      const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("").trim();
      if (!text) throw new Error("Gemini returned empty text");
      return { source: `Google Gemini (${model})`, text: text.slice(0, 4000) };
    } catch (e) {
      errors.push(e instanceof Error ? e.message : String(e));
    }
  }

  try {
    const url = `https://text.pollinations.ai/${encodeURIComponent(prompt)}?model=openai`;
    const res = await withTimeout(fetch(url, { headers: { "User-Agent": UA } }), 45000);
    if (!res.ok) throw new Error(`Pollinations HTTP ${res.status}`);
    const text = (await res.text()).trim();
    if (!text) throw new Error("Pollinations returned empty text");
    return { source: "Pollinations free LLM (model=openai)", text: text.slice(0, 4000) };
  } catch (e) {
    errors.push(e instanceof Error ? e.message : String(e));
  }

  throw new Error(`all LLM providers unavailable (${errors.join("; ")})`);
}

export async function POST(req: NextRequest) {
  const started = Date.now();
  let body: { tool?: string; input?: Record<string, unknown> };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "invalid JSON" }, { status: 400 });
  }
  const tool = body.tool ?? "";
  const input = body.input ?? {};
  try {
    let result: unknown;
    if (tool === "search") result = await toolSearch(String(input.query ?? "hackathon prize"));
    else if (tool === "fx") result = await toolFx();
    else if (tool === "onchain") result = await toolOnchain(input);
    else if (tool === "llm") result = await toolLlm(String(input.prompt ?? "").slice(0, 3000));
    else if (tool === "score") {
      const profile = input.profile as Profile;
      result = { source: "EarnScout deterministic scoring engine", ranked: scoreOpportunities(profile) };
    } else {
      return NextResponse.json({ ok: false, error: `unknown tool: ${tool}` }, { status: 400 });
    }
    return NextResponse.json({ ok: true, tool, ms: Date.now() - started, result });
  } catch (err) {
    return NextResponse.json({
      ok: false,
      tool,
      ms: Date.now() - started,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

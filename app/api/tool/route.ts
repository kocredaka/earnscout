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

async function toolSearch(query: string) {
  // Tool 1: live web signal — Hacker News Algolia search API (free, no key).
  const url = `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(
    query,
  )}&tags=story&hitsPerPage=8`;
  const res = await withTimeout(fetch(url, { headers: { "User-Agent": UA } }), 12000);
  if (!res.ok) throw new Error(`HN Algolia HTTP ${res.status}`);
  const data = (await res.json()) as {
    hits: { title: string; url: string | null; points: number; created_at: string }[];
  };
  const hits = data.hits
    .filter((h) => h.title)
    .map((h) => ({
      title: h.title,
      url: h.url ?? "",
      points: h.points,
      date: h.created_at?.slice(0, 10),
      scam: scamCheck(`${h.title} ${h.url ?? ""}`),
    }));
  return { source: "Hacker News Algolia API", query, hits };
}

async function toolFx() {
  // Tool 2: live FX — Frankfurter (ECB rates, free, no key).
  const res = await withTimeout(
    fetch("https://api.frankfurter.app/latest?from=USD&to=IDR,INR", {
      headers: { "User-Agent": UA },
    }),
    12000,
  );
  if (!res.ok) throw new Error(`Frankfurter HTTP ${res.status}`);
  const data = (await res.json()) as { date: string; rates: { IDR: number; INR: number } };
  return { source: "Frankfurter (ECB reference rates)", date: data.date, idr: data.rates.IDR, inr: data.rates.INR };
}

async function toolOnchain(address: string) {
  // Tool 3: on-chain verification — BSC public RPC, read-only eth_getCode.
  if (!/^0x[0-9a-fA-F]{40}$/.test(address)) throw new Error("invalid contract address");
  const res = await withTimeout(
    fetch("https://bsc-dataseed.binance.org", {
      method: "POST",
      headers: { "Content-Type": "application/json", "User-Agent": UA },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "eth_getCode",
        params: [address, "latest"],
      }),
    }),
    12000,
  );
  if (!res.ok) throw new Error(`BSC RPC HTTP ${res.status}`);
  const data = (await res.json()) as { result?: string; error?: { message: string } };
  if (data.error) throw new Error(`BSC RPC: ${data.error.message}`);
  const code = data.result ?? "0x";
  const bytes = Math.max(0, (code.length - 2) / 2);
  return {
    source: "BSC public RPC (eth_getCode)",
    address,
    hasCode: bytes > 0,
    codeBytes: bytes,
    verdict:
      bytes > 0
        ? "Contract exists on-chain with deployed bytecode."
        : "No bytecode at this address — treat any opportunity pointing here as unverified.",
  };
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
    if (tool === "search") result = await toolSearch(String(input.query ?? "free hackathon bounty"));
    else if (tool === "fx") result = await toolFx();
    else if (tool === "onchain")
      result = await toolOnchain(String(input.address ?? "0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c"));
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

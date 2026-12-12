import { scoreOpportunities, scamCheck, type Profile } from "./agent";

// Client-side direct tool calls. Used automatically when the /api/tool server
// route is unavailable (e.g. static hosting), so the agent still finishes the
// task with the same real external tools. All endpoints are free, keyless
// (except optional LLM keys, which only exist server-side) and CORS-open.

export type OnchainTarget = { label: string; address: string };

export const DEFAULT_ONCHAIN_TARGETS: OnchainTarget[] = [
  { label: "Wrapped BNB (WBNB) — example payout token on BSC", address: "0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c" },
  { label: "BSC USDT — example payout token on BSC", address: "0x55d398326f99059fF775485246999027B3197955" },
];

async function hnSearch(q: string) {
  // Freshness filter: only signals from the last 2 years count as "live".
  const cutoff = Math.floor(Date.now() / 1000) - 2 * 365 * 86400;
  const res = await fetch(
    `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(q)}&tags=story&hitsPerPage=8&numericFilters=created_at_i>${cutoff}`,
  );
  if (!res.ok) throw new Error(`HN Algolia HTTP ${res.status}`);
  const data = await res.json();
  return (data.hits ?? [])
    .filter((h: any) => h.title)
    .map((h: any) => ({
      title: h.title,
      url: h.url ?? "",
      points: h.points,
      date: h.created_at?.slice(0, 10),
      scam: scamCheck(`${h.title} ${h.url ?? ""}`),
    }));
}

async function bscRpc(method: string, params: unknown[]) {
  const res = await fetch("https://bsc-dataseed.binance.org", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  if (!res.ok) throw new Error(`BSC RPC HTTP ${res.status}`);
  const data = await res.json();
  if (data.error) throw new Error(`BSC RPC: ${data.error.message}`);
  return data.result as string;
}

function decodeAbiString(hex: string): string | null {
  try {
    if (!hex || hex === "0x" || hex.length < 130) return null;
    const raw = hex.slice(2);
    const len = parseInt(raw.slice(64, 128), 16);
    const bytes = raw.slice(128, 128 + len * 2);
    return new TextDecoder().decode(Uint8Array.from(bytes.match(/../g)!.map((b) => parseInt(b, 16))));
  } catch {
    return null;
  }
}

export async function verifyOnchain(targets: OnchainTarget[]) {
  const checks = [];
  for (const t of targets) {
    if (!/^0x[0-9a-fA-F]{40}$/.test(t.address)) throw new Error(`invalid contract address: ${t.address}`);
    const code = await bscRpc("eth_getCode", [t.address, "latest"]);
    const codeBytes = Math.max(0, ((code ?? "0x").length - 2) / 2);
    let symbol: string | null = null;
    let decimals: number | null = null;
    if (codeBytes > 0) {
      // Read-only ERC-20 identity checks: symbol() = 0x95d89b41, decimals() = 0x313ce567
      symbol = decodeAbiString(await bscRpc("eth_call", [{ to: t.address, data: "0x95d89b41" }, "latest"]));
      const dec = await bscRpc("eth_call", [{ to: t.address, data: "0x313ce567" }, "latest"]);
      decimals = dec && dec !== "0x" ? parseInt(dec, 16) : null;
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
  return checks;
}

export async function directTool(
  tool: string,
  input: Record<string, unknown>,
): Promise<{ ok: boolean; ms: number; result?: any; error?: string }> {
  const t0 = Date.now();
  try {
    let result: any;
    if (tool === "search") {
      // Retry/recovery: an over-specific query can return zero signals, so
      // broaden step by step and report honestly which query actually worked.
      const first = String(input.query ?? "hackathon prize");
      const attempts = [...new Set([first, "hackathon prize", "bug bounty", "hackathon"])];
      let hits: any[] = [];
      let queryUsed = first;
      const tried: string[] = [];
      for (const q of attempts) {
        tried.push(q);
        hits = await hnSearch(q);
        queryUsed = q;
        if (hits.length >= 3) break;
      }
      result = {
        source: "Hacker News Algolia API (direct)",
        query: first,
        queryUsed,
        tried,
        hits,
      };
    } else if (tool === "fx") {
      const res = await fetch("https://api.frankfurter.dev/v1/latest?base=USD&symbols=IDR,INR");
      if (!res.ok) throw new Error(`Frankfurter HTTP ${res.status}`);
      const data = await res.json();
      result = {
        source: "Frankfurter (ECB reference rates, direct)",
        date: data.date,
        idr: data.rates.IDR,
        inr: data.rates.INR,
      };
    } else if (tool === "onchain") {
      const targets =
        (input.targets as OnchainTarget[] | undefined) ??
        (input.address
          ? [{ label: "Contract you entered", address: String(input.address) }, DEFAULT_ONCHAIN_TARGETS[1]]
          : DEFAULT_ONCHAIN_TARGETS);
      const checks = await verifyOnchain(targets.slice(0, 3));
      result = { source: "BSC public RPC (eth_getCode + symbol/decimals, direct)", checks };
    } else if (tool === "llm") {
      const prompt = String(input.prompt ?? "").slice(0, 3000);
      const res = await fetch(`https://text.pollinations.ai/${encodeURIComponent(prompt)}?model=openai`);
      if (!res.ok) throw new Error(`Pollinations HTTP ${res.status}`);
      const text = (await res.text()).trim();
      if (!text) throw new Error("Pollinations returned empty text");
      result = { source: "Pollinations free LLM (direct)", text: text.slice(0, 4000) };
    } else if (tool === "score") {
      result = {
        source: "EarnScout deterministic scoring engine",
        ranked: scoreOpportunities(input.profile as Profile),
      };
    } else {
      throw new Error(`unknown tool: ${tool}`);
    }
    return { ok: true, ms: Date.now() - t0, result };
  } catch (err) {
    return { ok: false, ms: Date.now() - t0, error: err instanceof Error ? err.message : String(err) };
  }
}

import { scoreOpportunities, scamCheck, type Profile } from "./agent";

// Client-side direct tool calls. Used automatically when the /api/tool server
// route is unavailable (e.g. static hosting), so the agent still finishes the
// task with the same real external tools. All endpoints are free, keyless
// (except optional LLM keys, which only exist server-side) and CORS-open.

export async function directTool(
  tool: string,
  input: Record<string, unknown>,
): Promise<{ ok: boolean; ms: number; result?: any; error?: string }> {
  const t0 = Date.now();
  try {
    let result: any;
    if (tool === "search") {
      const q = String(input.query ?? "free hackathon bounty");
      const res = await fetch(
        `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(q)}&tags=story&hitsPerPage=8`,
      );
      if (!res.ok) throw new Error(`HN Algolia HTTP ${res.status}`);
      const data = await res.json();
      result = {
        source: "Hacker News Algolia API (direct)",
        query: q,
        hits: (data.hits ?? [])
          .filter((h: any) => h.title)
          .map((h: any) => ({
            title: h.title,
            url: h.url ?? "",
            points: h.points,
            date: h.created_at?.slice(0, 10),
            scam: scamCheck(`${h.title} ${h.url ?? ""}`),
          })),
      };
    } else if (tool === "fx") {
      const res = await fetch("https://api.frankfurter.app/latest?from=USD&to=IDR,INR");
      if (!res.ok) throw new Error(`Frankfurter HTTP ${res.status}`);
      const data = await res.json();
      result = {
        source: "Frankfurter (ECB reference rates, direct)",
        date: data.date,
        idr: data.rates.IDR,
        inr: data.rates.INR,
      };
    } else if (tool === "onchain") {
      const address = String(input.address ?? "0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c");
      if (!/^0x[0-9a-fA-F]{40}$/.test(address)) throw new Error("invalid contract address");
      const res = await fetch("https://bsc-dataseed.binance.org", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_getCode", params: [address, "latest"] }),
      });
      if (!res.ok) throw new Error(`BSC RPC HTTP ${res.status}`);
      const data = await res.json();
      if (data.error) throw new Error(`BSC RPC: ${data.error.message}`);
      const bytes = Math.max(0, ((data.result ?? "0x").length - 2) / 2);
      result = {
        source: "BSC public RPC (eth_getCode, direct)",
        address,
        hasCode: bytes > 0,
        codeBytes: bytes,
        verdict:
          bytes > 0
            ? "Contract exists on-chain with deployed bytecode."
            : "No bytecode at this address — treat any opportunity pointing here as unverified.",
      };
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

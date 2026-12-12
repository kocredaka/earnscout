import { SEED_OPPORTUNITIES, SCAM_PATTERNS, type Opportunity } from "./seed";

export type Profile = {
  task: string;
  skills: string[];
  hoursPerDay: number;
  capitalUsd: number;
  interests: string;
};

export type ScoredOpportunity = Opportunity & {
  score: number;
  scoreReasons: string[];
  daysNeeded: number;
};

const RISK_PENALTY: Record<Opportunity["verified"], number> = {
  curated: 0,
  "live-signal": 8,
  unverified: 18,
};

/** Deterministic scoring engine. This is also the fallback when the LLM is down:
 *  the agent must still finish the task and say honestly which path it took. */
export function scoreOpportunities(profile: Profile): ScoredOpportunity[] {
  const wanted = new Set(profile.skills.map((s) => s.toLowerCase()));
  return SEED_OPPORTUNITIES.map((opp) => {
    const reasons: string[] = [];
    let score = 40;

    const matched = opp.skills.filter((s) => wanted.has(s));
    if (matched.length > 0) {
      score += matched.length * 9;
      reasons.push(`Matches your skills: ${matched.join(", ")} (+${matched.length * 9})`);
    } else {
      score -= 10;
      reasons.push("No direct skill match (-10)");
    }

    const evPerHour = opp.prizeUsd / Math.max(opp.hoursNeeded, 1);
    const evPoints = Math.min(25, Math.round(evPerHour / 4));
    score += evPoints;
    reasons.push(`Prize density ~$${evPerHour.toFixed(0)}/h of effort (+${evPoints})`);

    const daysNeeded = Math.max(1, Math.ceil(opp.hoursNeeded / Math.max(profile.hoursPerDay, 0.5)));
    if (daysNeeded <= 3) {
      score += 8;
      reasons.push(`Finishable in ~${daysNeeded} day(s) at your pace (+8)`);
    } else if (daysNeeded > 14) {
      score -= 8;
      reasons.push(`Needs ~${daysNeeded} days at your pace (-8)`);
    }

    const interestWords = `${profile.interests} ${profile.task}`
      .toLowerCase()
      .split(/[^a-z]+/)
      .filter((w) => w.length > 3);
    const haystack = `${opp.name} ${opp.kind} ${opp.skills.join(" ")} ${opp.prizeNote}`.toLowerCase();
    const interestHits = [...new Set(interestWords.filter((w) => haystack.includes(w)))];
    if (interestHits.length > 0) {
      const pts = Math.min(9, interestHits.length * 3);
      score += pts;
      reasons.push(`Matches your stated interests: ${interestHits.slice(0, 3).join(", ")} (+${pts})`);
    }

    const risk = RISK_PENALTY[opp.verified];
    if (risk > 0) {
      score -= risk;
      reasons.push(`Verification level "${opp.verified}" (-${risk})`);
    } else {
      reasons.push("Curated source, free entry confirmed");
    }

    if (profile.capitalUsd <= 0) reasons.push("Requires $0 capital — fits your constraint");

    return {
      ...opp,
      score: Math.max(0, Math.min(100, score)),
      scoreReasons: reasons,
      daysNeeded,
    };
  }).sort((a, b) => b.score - a.score);
}

export function scamCheck(text: string): { rejected: boolean; hits: string[] } {
  const lower = text.toLowerCase();
  const hits = SCAM_PATTERNS.filter((p) =>
    p.pattern.split("/").some((frag) => lower.includes(frag.trim().split(" ")[0])),
  ).map((p) => `${p.pattern} — ${p.reason}`);
  return { rejected: hits.length > 0, hits };
}

export type DayPlan = { day: number; blocks: { opportunity: string; hours: number; focus: string }[] };

const PHASES = [
  "Verify it is still free and open on the official page, read the rules/eligibility, set up your account and workspace",
  "Core work block: build / write / research the actual entry",
  "Core work block: continue, then review against the judging criteria or listing requirements",
  "Finish, polish, and submit before the deadline; save proof of submission",
];

/** Turn the ranked list into a concrete day-by-day schedule at the user's pace.
 *  Deterministic on purpose: the schedule must exist even if the LLM is down. */
export function buildDailyPlan(profile: Profile, ranked: ScoredOpportunity[], maxDays = 7): DayPlan[] {
  const perDay = Math.max(0.5, profile.hoursPerDay);
  const queue = ranked.slice(0, 5).map((o) => ({ name: o.name, remaining: o.hoursNeeded, total: o.hoursNeeded }));
  const days: DayPlan[] = [];
  let qi = 0;
  for (let day = 1; day <= maxDays && qi < queue.length; day++) {
    let budget = perDay;
    const blocks: DayPlan["blocks"] = [];
    while (budget > 0 && qi < queue.length) {
      const item = queue[qi];
      const hours = Math.min(budget, item.remaining);
      const doneBefore = item.total - item.remaining;
      const phaseIdx =
        doneBefore === 0 ? 0 : item.remaining - hours <= 0 ? 3 : doneBefore / item.total < 0.6 ? 1 : 2;
      blocks.push({ opportunity: item.name, hours: Math.round(hours * 10) / 10, focus: PHASES[phaseIdx] });
      item.remaining -= hours;
      budget -= hours;
      if (item.remaining <= 0) qi++;
    }
    if (blocks.length > 0) days.push({ day, blocks });
  }
  return days;
}

export function buildPlanMarkdown(args: {
  profile: Profile;
  ranked: ScoredOpportunity[];
  fx: { idr: number; inr: number; date: string } | null;
  llmSummary: string | null;
  onchain?: { label: string; address: string; hasCode: boolean; codeBytes: number; symbol?: string | null }[];
  runLog: { step: string; status: string; detail: string; ms: number }[];
}): string {
  const { profile, ranked, fx, llmSummary, onchain, runLog } = args;
  const top = ranked.slice(0, 5);
  const lines: string[] = [];
  lines.push(`# EarnScout action plan`);
  lines.push(``);
  lines.push(`Task: ${profile.task}`);
  lines.push(
    `Profile: skills [${profile.skills.join(", ")}], ${profile.hoursPerDay} h/day, capital $${profile.capitalUsd}`,
  );
  lines.push(`Generated: ${new Date().toISOString()}`);
  if (fx) lines.push(`FX used: 1 USD = Rp${fx.idr.toLocaleString()} / ₹${fx.inr} (Frankfurter, ${fx.date})`);
  lines.push(``);
  if (llmSummary) {
    lines.push(`## Agent summary (AI-generated, grounded in the verified list below)`);
    lines.push(llmSummary);
    lines.push(``);
  } else {
    lines.push(`## Agent summary`);
    lines.push(
      `The language model was unavailable during this run, so this plan was produced by EarnScout's deterministic scoring engine. Rankings and evidence below are unaffected.`,
    );
    lines.push(``);
  }
  lines.push(`## Your ranked opportunities (free entry, $0 capital)`);
  top.forEach((o, i) => {
    lines.push(``);
    lines.push(`### ${i + 1}. ${o.name} — score ${o.score}/100`);
    lines.push(`- Prize: ${o.prizeNote} (~$${o.prizeUsd})`);
    if (fx) lines.push(`- In rupiah: ~Rp${Math.round(o.prizeUsd * fx.idr).toLocaleString()}`);
    lines.push(`- Deadline: ${o.deadlineNote}`);
    lines.push(`- Effort: ~${o.hoursNeeded}h (~${o.daysNeeded} day(s) at your pace)`);
    lines.push(`- Payout: ${o.payout}`);
    lines.push(`- Verification: ${o.verified} — ${o.evidence}`);
    lines.push(`- Why this rank: ${o.scoreReasons.join("; ")}`);
    lines.push(`- Official link: ${o.url}`);
    lines.push(`- Next action today: open the official link, confirm it is still free and open, then block ${Math.min(profile.hoursPerDay, o.hoursNeeded)}h to start.`);
  });
  lines.push(``);
  lines.push(`## Your day-by-day plan (${profile.hoursPerDay} h/day, next 7 days)`);
  buildDailyPlan(profile, ranked).forEach((d) => {
    lines.push(`- **Day ${d.day}:** ` + d.blocks.map((b) => `${b.hours}h on ${b.opportunity} — ${b.focus}`).join(" · "));
  });
  if (onchain && onchain.length > 0) {
    lines.push(``);
    lines.push(`## On-chain verification (read-only, BSC public RPC)`);
    onchain.forEach((c) =>
      lines.push(
        `- ${c.label}: \`${c.address}\` — ${c.hasCode ? `deployed bytecode present (${c.codeBytes} bytes)${c.symbol ? `, symbol() = ${c.symbol}` : ""}` : "NO bytecode at this address — treat as unverified"}`,
      ),
    );
  }
  lines.push(``);
  lines.push(`## Safety rules applied to every candidate`);
  SCAM_PATTERNS.forEach((p) => lines.push(`- Reject if: ${p.pattern}. ${p.reason}`));
  lines.push(``);
  lines.push(`## Run log (what the agent actually did)`);
  runLog.forEach((r) => lines.push(`- [${r.status}] ${r.step} (${r.ms} ms) — ${r.detail}`));
  lines.push(``);
  lines.push(`EarnScout never asks for a seed phrase, a deposit, or an entry fee. Verify every deadline on the official page before starting.`);
  return lines.join("\n");
}

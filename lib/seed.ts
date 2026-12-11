// Curated seed opportunities, written during the Edvinci AI Hackathon 2026
// hacking window (11-13 Dec 2026). Every entry is free to enter ($0 capital):
// no deposit, no entry fee, no presale. Live signals from external tools are
// merged with this seed at run time; anything that cannot be verified is
// labelled as such instead of being presented as safe.

export type Opportunity = {
  id: string;
  name: string;
  kind: "hackathon" | "bounty" | "bug-bounty" | "testnet" | "content" | "agent-task";
  prizeUsd: number; // headline prize / typical payout, USD
  prizeNote: string;
  url: string;
  skills: string[];
  hoursNeeded: number;
  deadlineNote: string;
  payout: string;
  verified: "curated" | "live-signal" | "unverified";
  evidence: string;
  contract?: string; // BSC contract checked on-chain when present
};

export const SEED_OPPORTUNITIES: Opportunity[] = [
  {
    id: "edvinci-2026",
    name: "Edvinci AI Hackathon 2026",
    kind: "hackathon",
    prizeUsd: 112,
    prizeNote: "₹10,000 winner cash + full scholarship (₹58,000 total pool)",
    url: "https://www.edvinci.com/hackathons/edvinci-ai-hackathon-2026",
    skills: ["coding", "ai", "writing"],
    hoursNeeded: 20,
    deadlineNote: "Submit by Sun 13 Dec 2026, 21:00 IST",
    payout: "Bank transfer (INR)",
    verified: "curated",
    evidence: "Official rules page read at kickoff; free entry, solo, online.",
  },
  {
    id: "dorahacks",
    name: "DoraHacks hackathons & bounties",
    kind: "hackathon",
    prizeUsd: 1000,
    prizeNote: "Prize pools vary per event; many free, solo-friendly",
    url: "https://dorahacks.io/hackathon",
    skills: ["coding", "ai", "crypto"],
    hoursNeeded: 30,
    deadlineNote: "Rolling — check open events",
    payout: "Crypto / bank depending on event",
    verified: "curated",
    evidence: "Established hackathon platform; filter for free, no-deposit events.",
  },
  {
    id: "superteam-earn",
    name: "Superteam Earn bounties",
    kind: "bounty",
    prizeUsd: 500,
    prizeNote: "Bounties for writing, design, dev and content tasks",
    url: "https://earn.superteam.fun",
    skills: ["writing", "design", "coding", "content"],
    hoursNeeded: 6,
    deadlineNote: "Rolling — each bounty has its own deadline",
    payout: "USDC on Solana",
    verified: "curated",
    evidence: "Public bounty board; read each listing's terms before starting.",
  },
  {
    id: "immunefi",
    name: "Immunefi bug bounties",
    kind: "bug-bounty",
    prizeUsd: 5000,
    prizeNote: "Smart-contract bug bounties; payouts scale with severity",
    url: "https://immunefi.com/bug-bounty",
    skills: ["coding", "crypto", "security"],
    hoursNeeded: 40,
    deadlineNote: "Rolling — programs stay open until paused",
    payout: "Crypto",
    verified: "curated",
    evidence: "Largest web3 bug-bounty platform; only submit valid, in-scope reports.",
    contract: "0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c",
  },
  {
    id: "hackerone",
    name: "HackerOne public bug bounty programs",
    kind: "bug-bounty",
    prizeUsd: 1000,
    prizeNote: "Web/app bug bounties from real companies",
    url: "https://www.hackerone.com/opportunities",
    skills: ["security", "coding"],
    hoursNeeded: 25,
    deadlineNote: "Rolling",
    payout: "Bank / PayPal",
    verified: "curated",
    evidence: "Established platform; respect each program's scope and safe-harbor rules.",
  },
  {
    id: "gitcoin",
    name: "Gitcoin grants & hackathons",
    kind: "hackathon",
    prizeUsd: 750,
    prizeNote: "Open-source grants and hackathon prizes",
    url: "https://www.gitcoin.co",
    skills: ["coding", "crypto"],
    hoursNeeded: 30,
    deadlineNote: "Seasonal rounds",
    payout: "Crypto",
    verified: "curated",
    evidence: "Long-running open-source funding platform.",
  },
  {
    id: "devpost",
    name: "Devpost hackathons",
    kind: "hackathon",
    prizeUsd: 2000,
    prizeNote: "Thousands of online hackathons, most free to enter",
    url: "https://devpost.com/hackathons",
    skills: ["coding", "ai", "design"],
    hoursNeeded: 35,
    deadlineNote: "Rolling — filter by deadline and prize",
    payout: "Bank / prizes depending on event",
    verified: "curated",
    evidence: "Mainstream hackathon directory; check eligibility by country.",
  },
  {
    id: "kaggle",
    name: "Kaggle competitions",
    kind: "bounty",
    prizeUsd: 3000,
    prizeNote: "Data-science competitions with cash prizes",
    url: "https://www.kaggle.com/competitions",
    skills: ["ai", "data", "coding"],
    hoursNeeded: 50,
    deadlineNote: "Per competition",
    payout: "Bank transfer",
    verified: "curated",
    evidence: "Established ML competition platform; free entry.",
  },
  {
    id: "makefun",
    name: "make.fun agent bounties",
    kind: "agent-task",
    prizeUsd: 100,
    prizeNote: "Short build/creative bounties judged by AI + humans",
    url: "https://make.fun",
    skills: ["coding", "ai", "content"],
    hoursNeeded: 4,
    deadlineNote: "Short rounds — often 24-72h",
    payout: "USDC on Solana",
    verified: "curated",
    evidence: "Free bounties; skip any round that asks for an entry fee.",
  },
  {
    id: "content-contests",
    name: "Short-video content contests (brand campaigns)",
    kind: "content",
    prizeUsd: 50,
    prizeNote: "Create a short video about a product; judged on views/quality",
    url: "https://www.youtube.com",
    skills: ["content", "video", "writing"],
    hoursNeeded: 3,
    deadlineNote: "Per campaign",
    payout: "USDT / bank depending on campaign",
    verified: "unverified",
    evidence: "Pattern seen repeatedly; verify each campaign's official page before filming.",
  },
  {
    id: "testnets",
    name: "Protocol testnets with confirmed incentive programs",
    kind: "testnet",
    prizeUsd: 200,
    prizeNote: "Use a testnet, complete tasks; rewards only if officially announced",
    url: "https://ethereum.org/en/developers/docs/networks",
    skills: ["crypto", "coding"],
    hoursNeeded: 5,
    deadlineNote: "Per program",
    payout: "Token airdrop (never guaranteed)",
    verified: "unverified",
    evidence: "Only join programs announced on the project's official channels; never pay for testnet tokens.",
  },
  {
    id: "translation-bounties",
    name: "Open-source translation & documentation bounties",
    kind: "bounty",
    prizeUsd: 150,
    prizeNote: "Translate docs/UI for open-source projects",
    url: "https://github.com/explore",
    skills: ["writing", "languages"],
    hoursNeeded: 8,
    deadlineNote: "Rolling",
    payout: "Crypto / bank depending on project",
    verified: "unverified",
    evidence: "Look for funded issues labelled bounty; confirm payment terms in the issue first.",
  },
];

// Patterns that get a candidate rejected outright, with the reason shown to the user.
export const SCAM_PATTERNS: { pattern: string; reason: string }[] = [
  { pattern: "seed phrase / private key request", reason: "No legitimate opportunity ever needs your seed phrase." },
  { pattern: "entry fee / submission fee / pay to submit", reason: "Pay-to-submit is a classic extraction pattern; free means free." },
  { pattern: "presale / send crypto to double it", reason: "Send-to-receive schemes are scams." },
  { pattern: "guaranteed returns / guaranteed airdrop value", reason: "Guaranteed profit claims are not credible." },
  { pattern: "deposit required to unlock earnings", reason: "Earnings that need a deposit to unlock are not earnings." },
  { pattern: "connect wallet to a lookalike domain", reason: "Only connect wallets on the official domain you typed yourself." },
];

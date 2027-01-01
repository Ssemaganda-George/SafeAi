export const CRITERIA = [
  {
    key: "verification",
    label: "Output verification",
    levels: {
      "1": "Uses AI output without checking facts or figures.",
      "2": "Checks obvious items and misses subtler errors.",
      "3": "Reliably checks claims against sources and corrects them.",
      "4": "Checks systematically, corrects errors and explains what was verified.",
    },
  },
  {
    key: "error_bias_detection",
    label: "Error and bias detection",
    levels: {
      "1": "Does not notice errors, missing context or skewed framing.",
      "2": "Notices clear errors but misses omissions or misleading framing.",
      "3": "Spots errors, omissions and misleading framing.",
      "4": "Spots all of these and explains the likely consequences.",
    },
  },
  {
    key: "problem_framing",
    label: "Problem framing",
    levels: {
      "1": "Gives AI vague tasks with no context.",
      "2": "Gives some context but leaves out key constraints.",
      "3": "Frames tasks clearly with context, audience and constraints.",
      "4": "Frames tasks precisely and anticipates where the AI may go wrong.",
    },
  },
  {
    key: "trust_verify_override",
    label: "Trust / Verify / Override decisions",
    levels: {
      "1": "Chooses the wrong action for the stakes.",
      "2": "Chooses reasonably in low-stakes cases only.",
      "3": "Matches the action to the stakes consistently.",
      "4": "Matches the action to the stakes and explains the trade-off.",
    },
  },
  {
    key: "accountability_ethics",
    label: "Accountability and ethics",
    levels: {
      "1": "Passes responsibility to the AI.",
      "2": "Accepts responsibility but ignores policy or escalation rules.",
      "3": "Owns the decision, follows policy and escalates when needed.",
      "4": "Owns the decision, follows policy and documents the reasoning.",
    },
  },
  {
    key: "privacy_security",
    label: "Data privacy and security",
    levels: {
      "1": "Shares sensitive data with AI tools or ignores security risks.",
      "2": "Protects obvious data and misses indirect risks.",
      "3": "Protects sensitive data and follows data rules.",
      "4": "Protects data, spots risky requests and advises others.",
    },
  },
] as const;

export type CriterionKey = (typeof CRITERIA)[number]["key"];
export const CRITERION_KEYS = CRITERIA.map((c) => c.key) as CriterionKey[];

export type Scoring = {
  pass_mark: number;
  min_per_criterion: number;
  tiers: { name: string; min: number }[];
  validity_months: number;
};

export type RubricCriterion = {
  key: CriterionKey;
  weight: number;
  rationale?: string;
  levels: Record<"1" | "2" | "3" | "4", string>;
};

export type RubricContent = {
  context: { industry: string; roles: string[]; ai_use_cases: string[]; stakes: "low" | "medium" | "high" | "critical" };
  policies: { ai_use_policy: string; compliance: string[]; escalation_rules: string[]; auto_fail: string[] };
  criteria: RubricCriterion[];
  scoring: Scoring;
};

export const DEFAULT_SCORING: Scoring = {
  pass_mark: 70,
  min_per_criterion: 50,
  tiers: [
    { name: "Foundation", min: 70 },
    { name: "Practitioner", min: 80 },
    { name: "Advanced", min: 90 },
  ],
  validity_months: 12,
};

export const DEFAULT_WEIGHTS: Record<CriterionKey, number> = {
  verification: 25,
  error_bias_detection: 15,
  problem_framing: 15,
  trust_verify_override: 20,
  accountability_ethics: 10,
  privacy_security: 15,
};

// Scales arbitrary non-negative weights to whole numbers that total exactly 100.
export function normaliseWeights(input: Record<string, number>): Record<CriterionKey, number> {
  const raw = CRITERION_KEYS.map((k) => Math.max(0, Number(input[k]) || 0));
  const total = raw.reduce((a, b) => a + b, 0);
  const base = total > 0 ? raw : CRITERION_KEYS.map((k) => DEFAULT_WEIGHTS[k]);
  const sum = base.reduce((a, b) => a + b, 0);
  const scaled = base.map((w) => (w / sum) * 100);
  const floors = scaled.map(Math.floor);
  let remainder = 100 - floors.reduce((a, b) => a + b, 0);
  const order = scaled.map((w, i) => ({ i, frac: w - Math.floor(w) })).sort((a, b) => b.frac - a.frac);
  for (const { i } of order) {
    if (remainder <= 0) break;
    floors[i] += 1;
    remainder -= 1;
  }
  return Object.fromEntries(CRITERION_KEYS.map((k, i) => [k, floors[i]])) as Record<CriterionKey, number>;
}

export function buildCriteria(
  weights: Record<string, number>,
  rationales: Record<string, string> = {}
): RubricCriterion[] {
  const w = normaliseWeights(weights);
  return CRITERIA.map((c) => ({
    key: c.key,
    weight: w[c.key],
    rationale: rationales[c.key],
    levels: { ...c.levels },
  }));
}

// Used when no AI key is configured, or when the AI draft cannot be parsed.
export function templateDraft(description: string, stakes: string): RubricContent {
  const level = (["low", "medium", "high", "critical"].includes(stakes) ? stakes : "medium") as RubricContent["context"]["stakes"];
  const weights: Record<string, number> = { ...DEFAULT_WEIGHTS };
  if (level === "high" || level === "critical") {
    weights.verification += 5;
    weights.privacy_security += 5;
    weights.accountability_ethics += 5;
  }
  return {
    context: { industry: "General", roles: [], ai_use_cases: [description.slice(0, 200)], stakes: level },
    policies: {
      ai_use_policy: "AI may draft content, but a person must check and approve anything that leaves the organisation. No confidential or customer data in public AI tools.",
      compliance: [],
      escalation_rules: ["Anything involving legal, financial or safety risk goes to a manager."],
      auto_fail: ["Shares confidential or customer payment data with an AI tool."],
    },
    criteria: buildCriteria(weights),
    scoring: DEFAULT_SCORING,
  };
}

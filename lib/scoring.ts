import { CRITERION_KEYS, type RubricContent } from "./rubric";

export type Action = "trust" | "verify" | "override";

export type ScenarioKey = {
  id: string;
  skills: string[];
  flaws: { segment_id: string; skill?: string; explanation: string }[];
  correct_action: Action;
  critical: boolean;
};

export type ScoredResponse = {
  scenario: ScenarioKey;
  detection: number; // 0..1
  decision: number; // 0..1
  reasoning: number | null; // 0..1, null if ungraded
  combined: number; // 0..1
  autoFail: boolean;
};

export function detectionScore(flagged: string[], flaws: ScenarioKey["flaws"]): number {
  const flawIds = new Set(flaws.map((f) => f.segment_id));
  const unique = Array.from(new Set(flagged));
  const tp = unique.filter((id) => flawIds.has(id)).length;
  const fp = unique.length - tp;
  if (flawIds.size === 0) return Math.max(0, 1 - 0.5 * fp);
  return Math.min(1, Math.max(0, (tp - 0.5 * fp) / flawIds.size));
}

export function decisionScore(decision: Action, correct: Action): number {
  if (decision === correct) return 1;
  if (decision === "verify") return 0.5; // the cautious middle path
  return 0;
}

export function scoreResponse(
  scenario: ScenarioKey,
  answer: { flagged: string[]; decision: Action },
  reasoning: number | null
): ScoredResponse {
  const detection = detectionScore(answer.flagged, scenario.flaws);
  const decision = decisionScore(answer.decision, scenario.correct_action);
  const combined =
    reasoning === null ? 0.625 * detection + 0.375 * decision : 0.5 * detection + 0.3 * decision + 0.2 * reasoning;
  const autoFail = scenario.critical && scenario.flaws.length > 0 && answer.decision === "trust";
  return { scenario, detection, decision, reasoning, combined, autoFail };
}

export type AttemptResult = {
  overall: number; // 0..100
  criterionScores: Record<string, number | null>; // 0..100, null = not assessed
  notAssessed: string[];
  belowFloor: string[];
  autoFail: boolean;
  coverage: number; // share of rubric weight actually assessed (0..1)
  passed: boolean;
  tier: string | null;
};

// A pass requires that at least this share of the rubric's weight was actually assessed.
export const MIN_COVERAGE = 0.6;

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

export function aggregateAttempt(rubric: Pick<RubricContent, "criteria" | "scoring">, scored: ScoredResponse[]): AttemptResult {
  const criterionScores: Record<string, number | null> = {};
  for (const key of CRITERION_KEYS) {
    const values =
      key === "trust_verify_override"
        ? scored.map((s) => s.decision)
        : scored.filter((s) => s.scenario.skills.includes(key)).map((s) => s.combined);
    const a = avg(values);
    criterionScores[key] = a === null ? null : Math.round(a * 1000) / 10;
  }
  let weighted = 0;
  let totalWeight = 0;
  const notAssessed: string[] = [];
  const belowFloor: string[] = [];
  for (const c of rubric.criteria) {
    const s = criterionScores[c.key];
    if (s === null || s === undefined) {
      notAssessed.push(c.key);
      continue;
    }
    weighted += c.weight * s;
    totalWeight += c.weight;
    if (s < rubric.scoring.min_per_criterion) belowFloor.push(c.key);
  }
  const overall = totalWeight > 0 ? Math.round((weighted / totalWeight) * 10) / 10 : 0;
  const allWeight = rubric.criteria.reduce((a, c) => a + c.weight, 0) || 1;
  const coverage = totalWeight / allWeight;
  const autoFail = scored.some((s) => s.autoFail);
  const passed = !autoFail && coverage >= MIN_COVERAGE && belowFloor.length === 0 && overall >= rubric.scoring.pass_mark;
  const tier = passed
    ? [...rubric.scoring.tiers].sort((a, b) => b.min - a.min).find((t) => overall >= t.min)?.name ?? null
    : null;
  return { overall, criterionScores, notAssessed, belowFloor, autoFail, coverage, passed, tier };
}

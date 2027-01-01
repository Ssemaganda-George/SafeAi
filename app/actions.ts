"use server";

import { randomBytes } from "crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getActiveRubricVersion, getCtx, getProctoring, getSurveyDeadline, getUser } from "@/lib/session";
import { HEARTBEAT_MAX_AGE_MS } from "@/lib/proctor";
import { lockAttempt } from "@/lib/proctor-server";
import { formatDeadline, isClosed, resolveDeadline } from "@/lib/survey";
import { buildInviteMessage, sendEmail } from "@/lib/email";
import { generateRubricDraft, gradeReasoning, isAiConfigured, pingModel } from "@/lib/ai";
import { DEFAULT_SCORING, type RubricCriterion } from "@/lib/rubric";
import { aggregateAttempt, scoreResponse, type Action, type ScenarioKey } from "@/lib/scoring";

const lines = (s: FormDataEntryValue | null) =>
  String(s ?? "").split("\n").map((x) => x.trim()).filter(Boolean);

// ---------- Account ----------

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/");
}

export async function setActiveOrg(formData: FormData) {
  const ctx = await getCtx();
  const id = String(formData.get("orgId") ?? "");
  if (ctx.orgs.some((o) => o.id === id)) (await cookies()).set("active_org", id, { path: "/" });
  redirect("/app");
}

export async function completeOnboarding(formData: FormData) {
  const user = await getUser();
  const supabase = await createClient();
  const name = String(formData.get("name") ?? "").trim();
  const kind = String(formData.get("kind") ?? "personal");
  const orgInput = String(formData.get("orgName") ?? "").trim();
  const sector = String(formData.get("sector") ?? "").trim();
  if (!name || !["personal", "business", "government"].includes(kind) || (kind !== "personal" && !orgInput)) {
    redirect("/onboarding?error=missing");
  }
  await supabase.from("profiles").update({ name }).eq("id", user.id);
  const orgName = kind === "personal" ? `${name} (personal)` : orgInput;
  const { data, error } = await supabase.rpc("create_organisation", { p_name: orgName, p_type: kind, p_sector: sector || null });
  if (error || !data) redirect("/onboarding?error=failed");
  (await cookies()).set("active_org", String(data), { path: "/" });
  redirect("/app/rubric");
}

// ---------- Rubrics ----------

export async function createRubricDraft(formData: FormData) {
  const ctx = await getCtx();
  if (!ctx.isAdmin) redirect("/app");
  const description = String(formData.get("description") ?? "").trim();
  const stakes = String(formData.get("stakes") ?? "medium");
  const name = String(formData.get("name") ?? "").trim();
  if (description.length < 20) redirect("/app/rubric?error=short");
  const { content, usedAi, error: aiError } = await generateRubricDraft({ description, stakes });
  const { data: rubric } = await ctx.supabase
    .from("rubrics")
    .insert({ organisation_id: ctx.org.id, name: name || `${content.context.industry} PearlAI judgment standard`, created_by: ctx.user.id })
    .select("id")
    .single();
  if (!rubric) redirect("/app/rubric?error=failed");
  const { data: ver } = await ctx.supabase
    .from("rubric_versions")
    .insert({
      rubric_id: rubric.id,
      organisation_id: ctx.org.id,
      version: 1,
      status: "draft",
      context: content.context,
      policies: content.policies,
      criteria: content.criteria,
      scoring: content.scoring,
      source_prompt: description,
      created_by: ctx.user.id,
    })
    .select("id")
    .single();
  if (!ver) redirect("/app/rubric?error=failed");
  redirect(`/app/rubric/${ver.id}?ai=${usedAi ? "used" : isAiConfigured() ? "failed" : "off"}${!usedAi && aiError ? `&aimsg=${encodeURIComponent(aiError)}` : ""}`);
}

async function saveDraft(formData: FormData): Promise<string | null> {
  const ctx = await getCtx();
  if (!ctx.isAdmin) return "forbidden";
  const id = String(formData.get("versionId") ?? "");
  const { data: ver } = await ctx.supabase.from("rubric_versions").select("*").eq("id", id).single();
  if (!ver || ver.status !== "draft") return "not_draft";
  const criteria: RubricCriterion[] = (ver.criteria as RubricCriterion[]).map((c) => ({
    ...c,
    weight: Math.round(Number(formData.get(`w_${c.key}`)) || 0),
  }));
  if (criteria.reduce((a, c) => a + c.weight, 0) !== 100) return "weights";
  const passMark = Math.min(100, Math.max(1, Math.round(Number(formData.get("pass_mark")) || DEFAULT_SCORING.pass_mark)));
  const policies = {
    ai_use_policy: String(formData.get("ai_use_policy") ?? "").trim(),
    compliance: lines(formData.get("compliance")),
    escalation_rules: lines(formData.get("escalation_rules")),
    auto_fail: lines(formData.get("auto_fail")),
  };
  const scoring = { ...(ver.scoring as typeof DEFAULT_SCORING), pass_mark: passMark };
  const { error } = await ctx.supabase.from("rubric_versions").update({ criteria, policies, scoring }).eq("id", id).eq("status", "draft");
  return error ? "failed" : null;
}

export async function saveRubricDraft(formData: FormData) {
  const id = String(formData.get("versionId") ?? "");
  const err = await saveDraft(formData);
  redirect(`/app/rubric/${id}?${err ? `error=${err}` : "saved=1"}`);
}

export async function publishRubric(formData: FormData) {
  const id = String(formData.get("versionId") ?? "");
  const err = await saveDraft(formData);
  if (err) redirect(`/app/rubric/${id}?error=${err}`);
  const ctx = await getCtx();
  const { error } = await ctx.supabase.rpc("publish_rubric_version", { p_version: id });
  redirect(error ? `/app/rubric/${id}?error=publish` : `/app/rubric/${id}?published=1`);
}

export async function newRubricVersion(formData: FormData) {
  const ctx = await getCtx();
  if (!ctx.isAdmin) redirect("/app");
  const id = String(formData.get("versionId") ?? "");
  const { data: src } = await ctx.supabase.from("rubric_versions").select("*").eq("id", id).single();
  if (!src) redirect("/app/rubric");
  const { data: latest } = await ctx.supabase
    .from("rubric_versions")
    .select("version")
    .eq("rubric_id", src.rubric_id)
    .order("version", { ascending: false })
    .limit(1)
    .single();
  const { data: ver } = await ctx.supabase
    .from("rubric_versions")
    .insert({
      rubric_id: src.rubric_id,
      organisation_id: src.organisation_id,
      version: (latest?.version ?? src.version) + 1,
      status: "draft",
      context: src.context,
      policies: src.policies,
      criteria: src.criteria,
      scoring: src.scoring,
      source_prompt: src.source_prompt,
      created_by: ctx.user.id,
    })
    .select("id")
    .single();
  redirect(ver ? `/app/rubric/${ver.id}` : "/app/rubric?error=failed");
}

// ---------- Team ----------

type DeliverArgs = {
  inviteId: string;
  token: string;
  to: string;
  orgName: string;
  inviter: string;
  rubricId: string | null;
  expiresAt: string;
  proctored: boolean;
};

// Sends the invite email and records the outcome on the invite. Returns "sent" | "failed" | "off".
async function deliverInvite(a: DeliverArgs, supabase: Awaited<ReturnType<typeof getCtx>>["supabase"]): Promise<"sent" | "failed" | "off"> {
  const site = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
  let rubric: string | null = null;
  if (a.rubricId) {
    const { data } = await supabase.from("rubrics").select("name").eq("id", a.rubricId).maybeSingle();
    rubric = data?.name ?? null;
  }
  const msg = buildInviteMessage({
    to: a.to,
    organisation: a.orgName,
    inviter: a.inviter,
    rubric,
    deadline: formatDeadline(a.expiresAt),
    link: `${site}/invite/${a.token}`,
    proctored: a.proctored,
    questions: Math.max(1, Number(process.env.SCENARIOS_PER_ATTEMPT) || 5),
  });
  const result = await sendEmail(a.to, msg.subject, msg.text, msg.html);
  const admin = createAdminClient();
  await admin
    .from("invites")
    .update(result.ok ? { email_sent_at: new Date().toISOString(), email_error: null } : { email_error: result.error })
    .eq("id", a.inviteId);
  if (result.ok) return "sent";
  return result.error.startsWith("Email is not set up") ? "off" : "failed";
}

export async function inviteMember(formData: FormData) {
  const ctx = await getCtx();
  if (!ctx.isStaff) redirect("/app");
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const rubricId = String(formData.get("rubricId") ?? "");
  // Admins can invite managers or team members; managers can only invite team members.
  const role = ctx.isAdmin ? String(formData.get("role") ?? "learner") : "learner";
  const back = `/app/team?rubric=${encodeURIComponent(rubricId)}`;
  const withErr = (e: string) => `${back}&error=${e}`;
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !["learner", "manager"].includes(role)) redirect(withErr("email"));
  const deadline = resolveDeadline(String(formData.get("duration") ?? "7"), String(formData.get("customDate") ?? ""));
  if (!deadline) redirect(withErr("deadline"));
  const proctored = role === "learner" && formData.get("proctored") === "on";
  // The rubric must be one of this organisation's published rubrics.
  const { count } = await ctx.supabase
    .from("rubric_versions")
    .select("id", { count: "exact", head: true })
    .eq("organisation_id", ctx.org.id)
    .eq("rubric_id", rubricId)
    .eq("status", "published");
  if (!count) redirect(withErr("norubric"));
  const { data: created, error } = await ctx.supabase
    .from("invites")
    .insert({
      organisation_id: ctx.org.id,
      email,
      role,
      rubric_id: rubricId,
      invited_by: ctx.user.id,
      expires_at: deadline.toISOString(),
      proctored,
    })
    .select("id, token")
    .single();
  if (error || !created) redirect(withErr("failed"));
  // A new invite replaces any older pending one for the same address.
  await createAdminClient()
    .from("invites")
    .update({ status: "revoked" })
    .eq("organisation_id", ctx.org.id)
    .eq("email", email)
    .eq("status", "pending")
    .neq("id", created.id);
  const emailed = await deliverInvite(
    { inviteId: created.id, token: created.token, to: email, orgName: ctx.org.name, inviter: ctx.name, rubricId, expiresAt: deadline.toISOString(), proctored },
    ctx.supabase
  );
  redirect(`${back}&invited=1&emailed=${emailed}`);
}

export async function resendInvite(formData: FormData) {
  const ctx = await getCtx();
  if (!ctx.isStaff) redirect("/app");
  const id = String(formData.get("inviteId") ?? "");
  const { data: inv } = await ctx.supabase.from("invites").select("*").eq("id", id).single(); // row-level security: staff only
  if (!inv || inv.organisation_id !== ctx.org.id || inv.status !== "pending") redirect("/app/team?error=failed");
  if (inv.role === "manager" && !ctx.isAdmin) redirect("/app/team?error=failed");
  if (isClosed(inv.expires_at)) redirect("/app/team?error=expired");
  const state = await deliverInvite(
    { inviteId: inv.id, token: inv.token, to: inv.email, orgName: ctx.org.name, inviter: ctx.name, rubricId: inv.rubric_id, expiresAt: inv.expires_at, proctored: inv.proctored && inv.role === "learner" },
    ctx.supabase
  );
  redirect(`/app/team?resent=${state}`);
}

// Sends a test message to the signed-in admin so email problems can be diagnosed.
export async function sendTestEmail() {
  const ctx = await getCtx();
  if (!ctx.isAdmin || !ctx.user.email) redirect("/app");
  const r = await sendEmail(
    ctx.user.email,
    "Test email from PearlAI",
    "If you can read this, PearlAI invite emails can be sent from your platform.",
    "<p>If you can read this, PearlAI invite emails can be sent from your platform.</p>"
  );
  redirect(r.ok ? "/app/team?test=ok" : `/app/team?test=failed&testerr=${encodeURIComponent(r.error)}`);
}

// Reopen an expired survey, or change the deadline of an open one.
export async function reopenDeadline(formData: FormData) {
  const ctx = await getCtx();
  if (!ctx.isStaff) redirect("/app");
  const kind = String(formData.get("kind") ?? "");
  const id = String(formData.get("id") ?? "");
  const deadline = resolveDeadline(String(formData.get("duration") ?? "7"), String(formData.get("customDate") ?? ""));
  if (!deadline) redirect("/app/team?error=deadline");
  const closesAt = deadline.toISOString();
  const { error } =
    kind === "invite"
      ? await ctx.supabase.rpc("set_invite_deadline", { p_invite: id, p_closes_at: closesAt })
      : await ctx.supabase.rpc("set_member_deadline", { p_user: id, p_org: ctx.org.id, p_closes_at: closesAt });
  redirect(error ? "/app/team?error=failed" : "/app/team?reopened=1");
}

export async function acceptInvite(formData: FormData) {
  const token = String(formData.get("token") ?? "");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("accept_invite", { p_token: token });
  if (error || !data) redirect(`/invite/${token}?error=1`);
  (await cookies()).set("active_org", String(data), { path: "/" });
  redirect("/app/trial");
}

// ---------- Trials ----------

export async function startAttempt() {
  const ctx = await getCtx();
  const ver = await getActiveRubricVersion(ctx);
  if (!ver) redirect("/app/trial?error=norubric");
  if (isClosed(await getSurveyDeadline(ctx))) redirect("/app/trial?error=closed");

  const { data: existing } = await ctx.supabase
    .from("attempts")
    .select("id")
    .eq("user_id", ctx.user.id)
    .eq("organisation_id", ctx.org.id)
    .eq("status", "in_progress")
    .limit(1);
  if (existing && existing.length) redirect(`/app/trial/${existing[0].id}`);

  const admin = createAdminClient();
  const { data: pool } = await admin
    .from("scenarios")
    .select("id")
    .eq("review_state", "live")
    .or(`organisation_id.is.null,organisation_id.eq.${ctx.org.id}`);
  const count = Math.max(1, Number(process.env.SCENARIOS_PER_ATTEMPT) || 5);
  const ids = [...(pool ?? [])].sort(() => Math.random() - 0.5).slice(0, count).map((s) => s.id);
  if (ids.length === 0) redirect("/app/trial?error=noscenarios");

  const { data: attempt } = await admin
    .from("attempts")
    .insert({
      user_id: ctx.user.id,
      organisation_id: ctx.org.id,
      rubric_version_id: ver.id,
      proctored: await getProctoring(ctx),
      rubric_snapshot: { version: ver.version, criteria: ver.criteria, scoring: ver.scoring, policies: ver.policies, context: ver.context },
      scenario_ids: ids,
    })
    .select("id")
    .single();
  if (!attempt) redirect("/app/trial?error=failed");
  redirect(`/app/trial/${attempt.id}`);
}

export async function submitResponse(formData: FormData) {
  const user = await getUser();
  const attemptId = String(formData.get("attemptId") ?? "");
  const scenarioId = String(formData.get("scenarioId") ?? "");
  const decision = String(formData.get("decision") ?? "") as Action;
  const reasoning = String(formData.get("reasoning") ?? "").trim();
  const flagged = formData.getAll("flag").map(String);
  const back = `/app/trial/${attemptId}`;

  if (!["trust", "verify", "override"].includes(decision) || reasoning.length < 15) redirect(`${back}?error=incomplete`);

  const admin = createAdminClient();
  const { data: attempt } = await admin.from("attempts").select("*").eq("id", attemptId).single();
  // Ownership and state checks happen here because this client bypasses row-level security.
  if (!attempt || attempt.user_id !== user.id || attempt.status !== "in_progress") redirect("/app/trial");
  if (!(attempt.scenario_ids as string[]).includes(scenarioId)) redirect(back);
  const { data: mem } = await admin
    .from("memberships")
    .select("survey_closes_at")
    .eq("user_id", user.id)
    .eq("organisation_id", attempt.organisation_id)
    .maybeSingle();
  if (isClosed(mem?.survey_closes_at)) redirect(back); // the survey page explains that it has closed
  if (attempt.proctored) {
    // A proctored answer is accepted only from an unlocked session with a recent heartbeat.
    if (attempt.locked) redirect(back);
    const last = attempt.last_heartbeat ? new Date(attempt.last_heartbeat).getTime() : 0;
    if (Date.now() - last > HEARTBEAT_MAX_AGE_MS) {
      await lockAttempt(admin, attempt, "heartbeat_lost");
      redirect(back);
    }
  }

  const { data: scenario } = await admin.from("scenarios").select("segments").eq("id", scenarioId).single();
  const valid = new Set(((scenario?.segments ?? []) as { id: string }[]).map((s) => s.id));
  await admin.from("responses").upsert(
    {
      attempt_id: attemptId,
      user_id: user.id,
      organisation_id: attempt.organisation_id,
      scenario_id: scenarioId,
      flagged: flagged.filter((f) => valid.has(f)),
      decision,
      reasoning: reasoning.slice(0, 2000),
    },
    { onConflict: "attempt_id,scenario_id", ignoreDuplicates: true }
  );

  const { count } = await admin.from("responses").select("id", { count: "exact", head: true }).eq("attempt_id", attemptId);
  if ((count ?? 0) >= (attempt.scenario_ids as string[]).length) await finalizeAttempt(attemptId);
  redirect((count ?? 0) >= (attempt.scenario_ids as string[]).length ? `/app/results/${attemptId}?done=1` : back);
}

// Scores every response, aggregates against the frozen rubric, and issues a certificate if earned.
async function finalizeAttempt(attemptId: string) {
  const admin = createAdminClient();
  const { data: attempt } = await admin.from("attempts").select("*").eq("id", attemptId).single();
  if (!attempt || attempt.status !== "in_progress") return;
  const { data: responses } = await admin.from("responses").select("*").eq("attempt_id", attemptId);
  const { data: scenarios } = await admin.from("scenarios").select("*").in("id", attempt.scenario_ids);
  const byId = new Map((scenarios ?? []).map((s: any) => [s.id as string, s]));

  let anyReview = false;
  const scored = await Promise.all(
    (responses ?? []).map(async (r: any) => {
      const sc = byId.get(r.scenario_id);
      const grade = await gradeReasoning({
        prompt: sc.prompt,
        segments: sc.segments,
        flaws: sc.flaws,
        correctAction: sc.correct_action,
        decision: r.decision,
        reasoning: r.reasoning,
      });
      const key: ScenarioKey = { id: sc.id, skills: sc.skills, flaws: sc.flaws, correct_action: sc.correct_action, critical: sc.critical };
      const s = scoreResponse(key, { flagged: r.flagged, decision: r.decision }, grade?.score ?? null);
      if (grade?.needsReview) anyReview = true;
      await admin
        .from("responses")
        .update({
          detection_score: s.detection,
          decision_score: s.decision,
          reasoning_score: s.reasoning,
          grader_output: grade?.output ?? null,
          grader_model: grade?.model ?? null,
          needs_review: grade?.needsReview ?? false,
        })
        .eq("id", r.id);
      return s;
    })
  );

  const rubric = attempt.rubric_snapshot as { criteria: RubricCriterion[]; scoring: typeof DEFAULT_SCORING };
  const result = aggregateAttempt(rubric, scored);
  const needsReview = anyReview || result.autoFail;
  await admin
    .from("attempts")
    .update({
      status: needsReview ? "needs_review" : "completed",
      overall_score: result.overall,
      criterion_scores: { scores: result.criterionScores, notAssessed: result.notAssessed, belowFloor: result.belowFloor, tier: result.tier, passed: result.passed },
      auto_fail: result.autoFail,
      completed_at: new Date().toISOString(),
    })
    .eq("id", attemptId);

  if (result.passed && !needsReview && result.tier) {
    const expires = new Date();
    expires.setMonth(expires.getMonth() + (rubric.scoring.validity_months || 12));
    const publicId = `CERT-${randomBytes(4).toString("hex").toUpperCase()}-${new Date().getFullYear()}`;
    await admin.from("certificates").insert({
      attempt_id: attemptId,
      organisation_id: attempt.organisation_id,
      user_id: attempt.user_id,
      rubric_version_id: attempt.rubric_version_id,
      public_id: publicId,
      tier: result.tier,
      expires_at: expires.toISOString(),
    });
  }
}

// ---------- Proctoring review ----------

export async function unlockSession(formData: FormData) {
  const ctx = await getCtx();
  if (!ctx.isStaff) redirect("/app");
  const attemptId = String(formData.get("attemptId") ?? "");
  const note = String(formData.get("note") ?? "").trim();
  const back = `/app/team/review/${attemptId}`;
  if (note.length < 10) redirect(`${back}?error=note`);
  const { error } = await ctx.supabase.rpc("unlock_attempt", { p_attempt: attemptId, p_note: note });
  redirect(error ? `${back}?error=failed` : "/app/team?unlocked=1");
}

// Ends a locked attempt with a score of 0 when the manager decides the lock was justified.
export async function endLockedAttempt(formData: FormData) {
  const ctx = await getCtx();
  if (!ctx.isStaff) redirect("/app");
  const attemptId = String(formData.get("attemptId") ?? "");
  const note = String(formData.get("note") ?? "").trim();
  const back = `/app/team/review/${attemptId}`;
  if (note.length < 10) redirect(`${back}?error=note`);
  const { data: attempt } = await ctx.supabase.from("attempts").select("*").eq("id", attemptId).single(); // row-level security: staff only
  if (!attempt || attempt.organisation_id !== ctx.org.id || !attempt.locked) redirect(back);
  const admin = createAdminClient();
  await admin
    .from("attempts")
    .update({
      status: "completed",
      locked: false,
      overall_score: 0,
      completed_at: new Date().toISOString(),
      criterion_scores: { scores: {}, notAssessed: [], belowFloor: [], tier: null, passed: false, ended: { by: ctx.user.id, note } },
    })
    .eq("id", attemptId);
  await admin.from("proctor_events").insert({
    attempt_id: attemptId, user_id: attempt.user_id, organisation_id: attempt.organisation_id,
    kind: "attempt_ended", detail: { by: ctx.user.id, note },
  });
  redirect("/app/team?ended=1");
}

// ---------- AI ----------

export async function checkAi() {
  const ctx = await getCtx();
  if (!ctx.isAdmin) redirect("/app");
  const result = await pingModel();
  redirect(result.ok
    ? "/app/rubric?ai=ok"
    : `/app/rubric?ai=failed&aimsg=${encodeURIComponent(result.error ?? "unknown error")}`);
}

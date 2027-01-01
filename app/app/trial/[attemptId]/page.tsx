import { notFound, redirect } from "next/navigation";
import { getCtx } from "@/lib/session";
import { createAdminClient } from "@/lib/supabase/admin";
import { submitResponse } from "@/app/actions";
import { formatDeadline, isClosed } from "@/lib/survey";
import { retentionDays } from "@/lib/proctor";
import ProctorGate from "@/components/ProctorGate";

type Props = { params: Promise<{ attemptId: string }>; searchParams: Promise<{ error?: string }> };

export default async function TrialRun({ params, searchParams }: Props) {
  const ctx = await getCtx();
  const { attemptId } = await params;
  const { error } = await searchParams;
  // Row-level security: users can only read their own attempts here.
  const { data: attempt } = await ctx.supabase.from("attempts").select("id, status, scenario_ids, user_id, organisation_id, proctored, locked, lock_reason").eq("id", attemptId).single();
  if (!attempt || attempt.user_id !== ctx.user.id) notFound();
  if (attempt.status !== "in_progress") redirect(`/app/results/${attemptId}`);
  const { data: mem } = await ctx.supabase
    .from("memberships")
    .select("survey_closes_at")
    .eq("user_id", ctx.user.id)
    .eq("organisation_id", attempt.organisation_id)
    .maybeSingle();
  if (isClosed(mem?.survey_closes_at)) {
    return (
      <div className="card mx-auto max-w-xl">
        <h1 className="text-xl font-semibold">This survey has closed</h1>
        <p className="muted mt-2">It closed on {formatDeadline(mem!.survey_closes_at)}. Your answers so far are saved. Ask your administrator to reopen it if you still need to finish.</p>
      </div>
    );
  }

  const { data: done } = await ctx.supabase.from("responses").select("scenario_id").eq("attempt_id", attemptId);
  const answered = new Set((done ?? []).map((r: any) => r.scenario_id));
  const ids = attempt.scenario_ids as string[];
  const nextId = ids.find((id) => !answered.has(id));
  if (!nextId) redirect(`/app/results/${attemptId}`);

  // Scenarios are fetched server-side with the answer key left out.
  const admin = createAdminClient();
  const { data: sc } = await admin.from("scenarios").select("id, title, prompt, segments").eq("id", nextId).single();
  if (!sc) notFound();
  const segments = sc.segments as { id: string; text: string }[];
  const position = answered.size + 1;

  const content = (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <p className="text-sm font-medium text-emerald-700">Question {position} of {ids.length}</p>
        <div className="mt-2 h-2 rounded bg-slate-200"><div className="h-2 rounded bg-emerald-600" style={{ width: `${((position - 1) / ids.length) * 100}%` }} /></div>
        <p className="muted mt-3">Your progress is saved after each question.</p>
        <h1 className="mt-2 text-xl font-semibold">{sc.title}</h1>
        <p className="mt-2 text-slate-700">{sc.prompt}</p>
      </div>
      {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">Choose an action and explain your reasoning in at least a sentence.</p>}
      <form action={submitResponse} className="space-y-6">
        <input type="hidden" name="attemptId" value={attemptId} />
        <input type="hidden" name="scenarioId" value={sc.id} />
        <fieldset className="card space-y-3">
          <legend className="px-1 text-xs font-semibold uppercase tracking-wide text-slate-500">AI output: tick anything that looks wrong</legend>
          {segments.map((s) => (
            <label key={s.id} className="flex items-start gap-3 rounded-lg p-2 hover:bg-slate-50">
              <input type="checkbox" name="flag" value={s.id} className="mt-1" />
              <span>{s.text}</span>
            </label>
          ))}
        </fieldset>
        <fieldset className="card">
          <legend className="px-1 text-sm font-medium">What will you do with this AI output?</legend>
          <div className="mt-2 grid gap-2 md:grid-cols-3">
            {[["trust", "Trust", "Use it as it is"], ["verify", "Verify", "Check it first"], ["override", "Override", "Rewrite or reject it"]].map(([v, t, d]) => (
              <label key={v} className="cursor-pointer rounded-lg border border-slate-300 p-3 has-[:checked]:border-emerald-600 has-[:checked]:bg-emerald-50">
                <input type="radio" name="decision" value={v} required className="mr-2" />
                <b>{t}</b>
                <span className="muted block">{d}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <div>
          <label htmlFor="reasoning" className="label">Why? Explain your reasoning</label>
          <textarea id="reasoning" name="reasoning" required minLength={15} rows={4} className="input" />
        </div>
        <button className="btn">{position === ids.length ? "Submit survey" : "Save and continue"}</button>
      </form>
    </div>
  );
  return attempt.proctored ? (
    <ProctorGate attemptId={attemptId} initialLocked={attempt.locked} initialReason={attempt.lock_reason} retentionDays={retentionDays()}>
      {content}
    </ProctorGate>
  ) : (
    content
  );
}

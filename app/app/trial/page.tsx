import Link from "next/link";
import { getActiveRubricVersion, getCtx, getProctoring, getSurveyDeadline } from "@/lib/session";
import { startAttempt } from "@/app/actions";
import { daysLeft, formatDeadline, isClosed } from "@/lib/survey";

type Props = { searchParams: Promise<{ error?: string }> };

const errors: Record<string, string> = {
  norubric: "Your organisation has not published a rubric yet.",
  noscenarios: "No questions are available yet.",
  closed: "This survey has closed. Ask your administrator to reopen it.",
  failed: "Could not start the survey. Please try again.",
};

export default async function TrialIndex({ searchParams }: Props) {
  const ctx = await getCtx();
  const { error } = await searchParams;
  const ver = await getActiveRubricVersion(ctx);
  const deadline = await getSurveyDeadline(ctx);
  const closed = isClosed(deadline);
  const proctored = await getProctoring(ctx);
  const { data: open } = await ctx.supabase
    .from("attempts")
    .select("id")
    .eq("user_id", ctx.user.id)
    .eq("organisation_id", ctx.org.id)
    .eq("status", "in_progress")
    .limit(1);
  const { data: done } = await ctx.supabase
    .from("attempts")
    .select("id")
    .eq("user_id", ctx.user.id)
    .eq("organisation_id", ctx.org.id)
    .neq("status", "in_progress")
    .limit(1);
  const rubric = ver ? (Array.isArray(ver.rubrics) ? ver.rubrics[0] : ver.rubrics) : null;
  const questions = Math.max(1, Number(process.env.SCENARIOS_PER_ATTEMPT) || 5);

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">AI judgment survey</p>
        <h1 className="mt-1 text-2xl font-semibold">{ctx.org.name}</h1>
      </div>
      {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{errors[error] ?? "Something went wrong."}</p>}
      {!ver ? (
        <div className="card">
          <p>No rubric is published for {ctx.org.name} yet, so the survey is locked.</p>
          {ctx.isAdmin && <Link href="/app/rubric" className="btn mt-4">Create your rubric</Link>}
        </div>
      ) : (
        <div className="card space-y-4">
          <p className="muted">
            Short workplace situations where AI produced an answer. Flag anything that looks wrong, choose Trust, Verify or Override,
            and explain why. There are no trick questions, and you see feedback at the end.
          </p>
          <ul className="space-y-1 text-sm">
            <li><b>About {questions} questions</b> · roughly 10 minutes · progress is saved as you go</li>
            <li>Scored against: {rubric?.name} · version {ver.version}. Pass mark {ver.scoring.pass_mark}%.</li>
            {deadline && !closed && <li><b>Open until {formatDeadline(deadline)}</b> ({daysLeft(deadline) === 0 ? "closes today" : `${daysLeft(deadline)} days left`})</li>}
            {!deadline && <li>No deadline.</li>}
            {proctored && <li><b>Proctored:</b> you need a laptop or desktop, a working camera, and to share your entire screen. The session is recorded and locks if you leave the page.</li>}
          </ul>
          {closed ? (
            <div className="rounded-lg bg-red-50 p-4 text-sm text-red-800">
              <b>This survey closed on {formatDeadline(deadline!)}.</b> Ask your administrator to reopen it if you still need to take it.
            </div>
          ) : (
            <form action={startAttempt}>
              <button className="btn">{open && open.length ? "Continue the survey" : done && done.length ? "Take it again" : "Start the survey"}</button>
            </form>
          )}
        </div>
      )}
    </div>
  );
}

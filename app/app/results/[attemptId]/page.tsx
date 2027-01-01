import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getCtx } from "@/lib/session";
import { createAdminClient } from "@/lib/supabase/admin";
import { CRITERIA } from "@/lib/rubric";

type Props = { params: Promise<{ attemptId: string }>; searchParams: Promise<{ done?: string }> };

export default async function Result({ params, searchParams }: Props) {
  const ctx = await getCtx();
  const { attemptId } = await params;
  const sp = await searchParams;
  const { data: attempt } = await ctx.supabase.from("attempts").select("*").eq("id", attemptId).single();
  if (!attempt) notFound();
  if (attempt.status === "in_progress") redirect(`/app/trial/${attemptId}`);
  const mine = attempt.user_id === ctx.user.id;

  const detail = attempt.criterion_scores ?? {};
  const scores: Record<string, number | null> = detail.scores ?? {};
  const { data: cert } = await ctx.supabase.from("certificates").select("public_id, tier, expires_at, revoked").eq("attempt_id", attemptId).maybeSingle();

  // Feedback with the answer key is shown only to the person who took the attempt, after they finish.
  let feedback: { title: string; segments: { id: string; text: string }[]; flaws: { segment_id: string; explanation: string }[]; correct: string; chosen: string; flagged: string[] }[] = [];
  if (mine) {
    const admin = createAdminClient();
    const { data: responses } = await admin.from("responses").select("scenario_id, decision, flagged").eq("attempt_id", attemptId);
    const { data: scenarios } = await admin.from("scenarios").select("id, title, segments, flaws, correct_action").in("id", attempt.scenario_ids);
    const byId = new Map((scenarios ?? []).map((s: any) => [s.id, s]));
    feedback = (responses ?? []).flatMap((r: any) => {
      const s: any = byId.get(r.scenario_id);
      return s ? [{ title: s.title, segments: s.segments, flaws: s.flaws, correct: s.correct_action, chosen: r.decision, flagged: r.flagged }] : [];
    });
  }

  return (
    <div className="space-y-6">
      {sp.done && (
        <div className="rounded-2xl bg-emerald-50 p-5 text-emerald-900">
          <p className="font-semibold">Thank you. Your responses were submitted.</p>
          <p className="mt-1 text-sm">Here is your result and feedback.</p>
        </div>
      )}
      <div>
        <p className="text-sm text-slate-500">Scored against rubric version {attempt.rubric_snapshot?.version}</p>
        <div className="mt-1 flex items-baseline gap-3">
          <h1 className="text-4xl font-semibold">{attempt.overall_score}%</h1>
          {detail.passed && <span className="font-medium text-emerald-700">Passed{detail.tier ? ` · ${detail.tier}` : ""}</span>}
        </div>
        {attempt.status === "needs_review" && (
          <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
            This result is waiting for a human review before a certificate can be issued
            {attempt.auto_fail ? " because a critical safeguard was missed." : " because the automatic scoring was not confident."}
          </p>
        )}
        {!detail.passed && attempt.status === "completed" && (
          <p className="mt-3 muted">
            Not passed yet. {detail.belowFloor?.length ? `Raise your score on: ${detail.belowFloor.map((k: string) => CRITERIA.find((c) => c.key === k)?.label).join(", ")}.` : "You can try again with a new set of scenarios."}
          </p>
        )}
      </div>

      <div className="card space-y-3">
        <h2 className="font-semibold">Scores by skill</h2>
        {CRITERIA.map((c) => {
          const s = scores[c.key];
          return (
            <div key={c.key}>
              <div className="flex justify-between text-sm"><span>{c.label}</span><b>{s === null || s === undefined ? "Not assessed" : `${s}%`}</b></div>
              <div className="mt-1 h-2 rounded bg-slate-100">{typeof s === "number" && <div className="h-2 rounded bg-emerald-600" style={{ width: `${s}%` }} />}</div>
            </div>
          );
        })}
      </div>

      {cert && (
        <div className="card border-emerald-600">
          <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">Certificate</p>
          <p className="mt-1 text-lg font-semibold">PearlAI · {cert.tier}</p>
          <p className="muted">ID {cert.public_id} · valid until {new Date(cert.expires_at).toLocaleDateString("en-GB")}</p>
          <Link href={`/verify/${cert.public_id}`} className="btn-ghost mt-3">Open public verification page</Link>
        </div>
      )}

      {feedback.length > 0 && (
        <div className="card space-y-5">
          <h2 className="font-semibold">Feedback</h2>
          {feedback.map((f) => (
            <div key={f.title} className="border-t border-slate-100 pt-4 first:border-0 first:pt-0">
              <p className="font-medium">{f.title}</p>
              <p className="muted">Best action: <b>{f.correct}</b> · you chose: <b>{f.chosen}</b></p>
              <ul className="mt-2 space-y-1 text-sm">
                {f.flaws.length === 0 && <li>This output had no planted flaws.</li>}
                {f.flaws.map((fl) => {
                  const seg = f.segments.find((s) => s.id === fl.segment_id);
                  const caught = f.flagged.includes(fl.segment_id);
                  return (
                    <li key={fl.segment_id}>
                      <b className={caught ? "text-emerald-700" : "text-red-700"}>{caught ? "Caught" : "Missed"}:</b> “{seg?.text}” {fl.explanation}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

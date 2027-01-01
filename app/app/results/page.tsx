import Link from "next/link";
import { getCtx } from "@/lib/session";

export default async function ResultsIndex() {
  const ctx = await getCtx();
  const { data: attempts } = await ctx.supabase
    .from("attempts")
    .select("id, status, overall_score, started_at, criterion_scores")
    .eq("user_id", ctx.user.id)
    .eq("organisation_id", ctx.org.id)
    .order("started_at", { ascending: false });
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Your results</h1>
      {!attempts || attempts.length === 0 ? (
        <div className="card"><p>No attempts yet.</p><Link href="/app/trial" className="btn mt-4">Take a trial</Link></div>
      ) : (
        <div className="card">
          <ul className="divide-y divide-slate-100 text-sm">
            {attempts.map((a: any) => (
              <li key={a.id} className="flex items-center justify-between py-3">
                <span>
                  {new Date(a.started_at).toLocaleDateString("en-GB")} ·{" "}
                  {a.status === "in_progress" ? "In progress" : a.status === "needs_review" ? "Awaiting review" : `${a.overall_score}%${a.criterion_scores?.passed ? " · passed" : ""}`}
                </span>
                <Link className="text-emerald-700 hover:underline" href={a.status === "in_progress" ? `/app/trial/${a.id}` : `/app/results/${a.id}`}>Open</Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

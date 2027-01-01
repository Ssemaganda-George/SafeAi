import Link from "next/link";
import { getCtx } from "@/lib/session";

export default async function Dashboard() {
  const ctx = await getCtx();
  const { data: published } = await ctx.supabase
    .from("rubric_versions")
    .select("id, version")
    .eq("organisation_id", ctx.org.id)
    .eq("status", "published")
    .limit(1);
  const hasRubric = Boolean(published && published.length);
  const { count: members } = await ctx.supabase
    .from("memberships")
    .select("id", { count: "exact", head: true })
    .eq("organisation_id", ctx.org.id);
  const { data: mine } = await ctx.supabase
    .from("attempts")
    .select("id, status, overall_score, completed_at")
    .eq("user_id", ctx.user.id)
    .eq("organisation_id", ctx.org.id)
    .order("started_at", { ascending: false })
    .limit(3);

  const steps: { done: boolean; title: string; body: string; href: string; show: boolean }[] = [
    { show: ctx.isAdmin, done: hasRubric, title: "Create and publish your rubric", body: "Describe your work, review the AI draft, and publish it.", href: "/app/rubric" },
    { show: ctx.isAdmin && ctx.org.type !== "personal", done: (members ?? 0) > 1, title: "Invite your team", body: "Staff can be invited once a rubric is published.", href: "/app/team" },
    { show: true, done: Boolean(mine && mine.some((a: any) => a.status !== "in_progress")), title: "Take your first trial", body: "Judge realistic AI outputs and get feedback.", href: "/app/trial" },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Welcome, {ctx.name}</h1>
        <p className="muted mt-1">{ctx.org.name} · {ctx.role.replace("_", " ")}</p>
      </div>
      <div className="grid gap-4 md:grid-cols-3">
        {steps.filter((s) => s.show).map((s) => (
          <Link key={s.title} href={s.href} className="card hover:border-emerald-600">
            <p className={`text-xs font-semibold uppercase tracking-wide ${s.done ? "text-emerald-700" : "text-slate-500"}`}>{s.done ? "Done" : "To do"}</p>
            <p className="mt-2 font-medium">{s.title}</p>
            <p className="muted mt-1">{s.body}</p>
          </Link>
        ))}
      </div>
      {mine && mine.length > 0 && (
        <div className="card">
          <h2 className="font-semibold">Your recent attempts</h2>
          <ul className="mt-3 divide-y divide-slate-100 text-sm">
            {mine.map((a: any) => (
              <li key={a.id} className="flex items-center justify-between py-2">
                <span>{a.status === "in_progress" ? "In progress" : a.status === "needs_review" ? "Awaiting review" : `Score ${a.overall_score}%`}</span>
                <Link className="text-emerald-700 hover:underline" href={a.status === "in_progress" ? `/app/trial/${a.id}` : `/app/results/${a.id}`}>Open</Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

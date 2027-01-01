import Link from "next/link";
import { redirect } from "next/navigation";
import { getCtx } from "@/lib/session";
import { checkAi, createRubricDraft } from "@/app/actions";
import { aiLabel } from "@/lib/ai";

type Props = { searchParams: Promise<{ error?: string; ai?: string; aimsg?: string }> };

export default async function RubricIndex({ searchParams }: Props) {
  const ctx = await getCtx();
  if (!ctx.isAdmin) redirect("/app");
  const { error, ai, aimsg } = await searchParams;
  const label = aiLabel();
  const { data: versions } = await ctx.supabase
    .from("rubric_versions")
    .select("id, version, status, rubric_id, rubrics(name)")
    .eq("organisation_id", ctx.org.id)
    .order("created_at", { ascending: false });

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Rubric</h1>
      <p className="muted">The rubric is the standard your people are scored against. It is required before any trial.</p>

      <div className="card">
        <h2 className="font-semibold">AI connection</h2>
        <p className="muted mt-1">
          {label
            ? <>Using <b>{label}</b> for rubric drafting and written-reasoning grading.</>
            : "AI is not set up. Rubrics use the built-in template and reasoning is not graded. Configure GEMINI_API_KEY or ANTHROPIC_API_KEY and AI_MODEL."}
        </p>
        {ai === "used" && <p className="mt-3 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">The rubric was drafted with the configured AI provider.</p>}
        {ai === "ok" && <p className="mt-3 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">The AI connection works.</p>}
        {ai === "failed" && <p className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">The AI connection failed: {aimsg ?? "Unknown error"}</p>}
        {ai === "off" && <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">AI is not configured, so the built-in fallback rubric was created.</p>}
        {label && <form action={checkAi} className="mt-3"><button className="btn-ghost">Check AI connection</button></form>}
      </div>

      <div className="card">
        <h2 className="font-semibold">Describe your work and we will draft a rubric</h2>
        {error && <p className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error === "short" ? "Please write a little more (at least a couple of sentences)." : "Something went wrong. Please try again."}</p>}
        <form action={createRubricDraft} className="mt-4 space-y-4">
          <div>
            <label htmlFor="name" className="label">Rubric name (optional)</label>
            <input id="name" name="name" className="input" />
          </div>
          <div>
            <label htmlFor="description" className="label">Your business and how your team uses AI</label>
            <textarea id="description" name="description" required rows={5} className="input" placeholder="We sell clothes online. Staff use AI to write product descriptions and reply to customers. We take mobile money." />
          </div>
          <div>
            <label htmlFor="stakes" className="label">What does a wrong AI answer cost you?</label>
            <select id="stakes" name="stakes" defaultValue="medium" className="input">
              <option value="low">Low: minor inconvenience</option>
              <option value="medium">Medium: money or reputation</option>
              <option value="high">High: serious financial, legal or customer harm</option>
              <option value="critical">Critical: safety or major public impact</option>
            </select>
          </div>
          <button className="btn">Draft my rubric</button>
        </form>
      </div>

      {versions && versions.length > 0 && (
        <div className="card">
          <h2 className="font-semibold">Your rubrics</h2>
          <ul className="mt-3 divide-y divide-slate-100 text-sm">
            {versions.map((v: any) => {
              const r = Array.isArray(v.rubrics) ? v.rubrics[0] : v.rubrics;
              return (
                <li key={v.id} className="flex items-center justify-between py-2">
                  <span>{r?.name} · version {v.version} · <b>{v.status}</b></span>
                  <span className="flex items-center gap-4">
                    {v.status === "published" && (
                      <Link className="text-emerald-700 hover:underline" href={`/app/team?rubric=${v.rubric_id}`}>Invite team</Link>
                    )}
                    <Link className="text-emerald-700 hover:underline" href={`/app/rubric/${v.id}`}>Open</Link>
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}

import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getCtx } from "@/lib/session";
import { CRITERIA, type RubricCriterion } from "@/lib/rubric";
import { newRubricVersion, publishRubric, saveRubricDraft } from "@/app/actions";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; saved?: string; published?: string }> };

const errors: Record<string, string> = {
  weights: "Weights must add up to exactly 100.",
  publish: "Could not publish. Check the weights and try again.",
  not_draft: "Only drafts can be edited. Create a new version to make changes.",
  forbidden: "Only organisation admins can edit rubrics.",
  failed: "Could not save. Please try again.",
};

export default async function RubricVersionPage({ params, searchParams }: Props) {
  const ctx = await getCtx();
  if (!ctx.isAdmin) redirect("/app");
  const { id } = await params;
  const sp = await searchParams;
  const { data: v } = await ctx.supabase.from("rubric_versions").select("*, rubrics(name)").eq("id", id).single();
  if (!v) notFound();
  const rubric = Array.isArray(v.rubrics) ? v.rubrics[0] : v.rubrics;
  const draft = v.status === "draft";
  const criteria = v.criteria as RubricCriterion[];
  const labels = Object.fromEntries(CRITERIA.map((c) => [c.key, c.label]));
  const ro = !draft;

  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm text-slate-500">{rubric?.name} · version {v.version}</p>
        <h1 className="text-2xl font-semibold">{draft ? "Review your rubric" : `Rubric (${v.status})`}</h1>
        <p className="muted mt-1">
          {draft ? "Your team will be scored against this. Edit anything, then publish. Invites unlock after publishing." : "Published versions cannot be edited. Create a new version to change it."}
        </p>
      </div>
      {sp.error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{errors[sp.error] ?? "Something went wrong."}</p>}
      {sp.saved && <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">Draft saved.</p>}
      {sp.published && <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">Published. You can now invite your team and take trials.</p>}

      <form className="space-y-6">
        <input type="hidden" name="versionId" value={v.id} />
        <div className="card space-y-4">
          <h2 className="font-semibold">Skill weights (must total 100)</h2>
          {criteria.map((c) => (
            <div key={c.key} className="grid items-start gap-2 md:grid-cols-[1fr_100px]">
              <div>
                <label htmlFor={`w_${c.key}`} className="label mb-0">{labels[c.key]}</label>
                {c.rationale && <p className="muted">{c.rationale}</p>}
              </div>
              <input id={`w_${c.key}`} name={`w_${c.key}`} type="number" min={0} max={100} defaultValue={c.weight} readOnly={ro} className="input" />
            </div>
          ))}
        </div>

        <div className="card space-y-4">
          <h2 className="font-semibold">Policies</h2>
          <div>
            <label htmlFor="ai_use_policy" className="label">AI-use policy</label>
            <textarea id="ai_use_policy" name="ai_use_policy" rows={3} defaultValue={v.policies.ai_use_policy} readOnly={ro} className="input" />
          </div>
          <div>
            <label htmlFor="escalation_rules" className="label">Must-escalate situations (one per line)</label>
            <textarea id="escalation_rules" name="escalation_rules" rows={3} defaultValue={(v.policies.escalation_rules ?? []).join("\n")} readOnly={ro} className="input" />
          </div>
          <div>
            <label htmlFor="compliance" className="label">Compliance requirements (one per line)</label>
            <textarea id="compliance" name="compliance" rows={2} defaultValue={(v.policies.compliance ?? []).join("\n")} readOnly={ro} className="input" />
          </div>
          <div>
            <label htmlFor="auto_fail" className="label">Behaviours that should never happen (one per line)</label>
            <textarea id="auto_fail" name="auto_fail" rows={2} defaultValue={(v.policies.auto_fail ?? []).join("\n")} readOnly={ro} className="input" />
          </div>
        </div>

        <div className="card">
          <label htmlFor="pass_mark" className="label">Pass mark (%)</label>
          <input id="pass_mark" name="pass_mark" type="number" min={1} max={100} defaultValue={v.scoring.pass_mark} readOnly={ro} className="input max-w-[140px]" />
          <p className="muted mt-2">Levels: {v.scoring.tiers.map((t: { name: string; min: number }) => `${t.name} ${t.min}+`).join(" · ")}. Certificates last {v.scoring.validity_months} months.</p>
        </div>

        {draft ? (
          <div className="flex gap-3">
            <button formAction={saveRubricDraft} className="btn-ghost">Save draft</button>
            <button formAction={publishRubric} className="btn">Publish rubric</button>
          </div>
        ) : (
          <div className="flex gap-3">
            {v.status === "published" && <Link href={`/app/team?rubric=${v.rubric_id}`} className="btn">Invite team</Link>}
            <button formAction={newRubricVersion} className="btn-ghost">Create new version</button>
          </div>
        )}
      </form>
    </div>
  );
}

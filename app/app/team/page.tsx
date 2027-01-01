import Link from "next/link";
import { redirect } from "next/navigation";
import { getCtx } from "@/lib/session";
import { CRITERIA } from "@/lib/rubric";
import { DURATIONS, formatDeadline, isClosed } from "@/lib/survey";
import { inviteMember, reopenDeadline, resendInvite, sendTestEmail } from "@/app/actions";
import { isEmailConfigured } from "@/lib/email";

type Props = { searchParams: Promise<{ error?: string; invited?: string; reopened?: string; rubric?: string; unlocked?: string; ended?: string; emailed?: string; resent?: string; test?: string; testerr?: string }> };

const errors: Record<string, string> = {
  email: "Enter a valid email address.",
  deadline: "Choose how long the survey stays open, or a custom date in the future.",
  norubric: "Choose one of your published rubrics.",
  failed: "Could not save that change. Please try again.",
  expired: "That survey has expired. Reopen it first, then resend the email.",
};

type Row = { user_id: string; role: string; rubric_id: string | null; survey_closes_at: string | null; proctored: boolean; name: string };

const durationOptions = DURATIONS.map((d) => (
  <option key={d.value} value={d.value}>{d.label}</option>
));

export default async function Team({ searchParams }: Props) {
  const ctx = await getCtx();
  if (!ctx.isStaff) redirect("/app");
  const sp = await searchParams;
  const site = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
  const localhostSite = /localhost|127\.0\.0\.1/.test(site);
  const emailOn = isEmailConfigured();

  const { data: pubs } = await ctx.supabase
    .from("rubric_versions")
    .select("version, rubric_id, rubrics(name)")
    .eq("organisation_id", ctx.org.id)
    .eq("status", "published");
  const options = (pubs ?? []).map((p: any) => {
    const r = Array.isArray(p.rubrics) ? p.rubrics[0] : p.rubrics;
    return { id: p.rubric_id as string, label: `${r?.name ?? "Rubric"} · version ${p.version}` };
  });
  const rubricLabel = new Map(options.map((o) => [o.id, o.label]));
  const selected = options.some((o) => o.id === sp.rubric) ? sp.rubric : options[0]?.id;

  const { data: memberRows } = await ctx.supabase
    .from("memberships")
    .select("user_id, role, rubric_id, survey_closes_at, proctored")
    .eq("organisation_id", ctx.org.id);
  const ids = (memberRows ?? []).map((m: any) => m.user_id);
  const { data: profiles } = ids.length
    ? await ctx.supabase.from("profiles").select("id, name, email").in("id", ids)
    : { data: [] as any[] };
  const nameOf = new Map((profiles ?? []).map((p: any) => [p.id, p.name || p.email || "Member"]));
  const rows: Row[] = (memberRows ?? []).map((m: any) => ({ ...m, name: nameOf.get(m.user_id) ?? "Member" }));
  const managers = rows.filter((r) => r.role === "org_admin" || r.role === "manager");
  const learners = rows.filter((r) => r.role === "learner");

  const { data: attempts } = await ctx.supabase
    .from("attempts")
    .select("user_id, status, overall_score, criterion_scores, completed_at")
    .eq("organisation_id", ctx.org.id)
    .neq("status", "in_progress")
    .order("completed_at", { ascending: false });
  const { data: invites } = await ctx.supabase
    .from("invites")
    .select("id, email, role, token, rubric_id, expires_at, proctored, email_sent_at, email_error")
    .eq("organisation_id", ctx.org.id)
    .eq("status", "pending")
    .order("created_at", { ascending: false });

  const { data: lockedRows } = await ctx.supabase
    .from("attempts")
    .select("id, user_id, lock_reason, locked_at, lock_count")
    .eq("organisation_id", ctx.org.id)
    .eq("locked", true)
    .eq("status", "in_progress")
    .order("locked_at", { ascending: false });

  const latest = new Map<string, any>();
  (attempts ?? []).forEach((a: any) => { if (!latest.has(a.user_id)) latest.set(a.user_id, a); });
  const sums: Record<string, { total: number; n: number }> = {};
  latest.forEach((a) => {
    Object.entries(a.criterion_scores?.scores ?? {}).forEach(([k, v]) => {
      if (typeof v === "number") { sums[k] ??= { total: 0, n: 0 }; sums[k].total += v; sums[k].n += 1; }
    });
  });

  const deadlineForm = (kind: "invite" | "member", id: string, label: string) => (
    <details className="mt-1">
      <summary className="cursor-pointer text-emerald-700 hover:underline">{label}</summary>
      <form action={reopenDeadline} className="mt-2 flex flex-wrap items-center gap-2">
        <input type="hidden" name="kind" value={kind} />
        <input type="hidden" name="id" value={id} />
        <select name="duration" defaultValue="7" className="input w-auto py-1.5" aria-label="Keep open for">{durationOptions}</select>
        <input type="date" name="customDate" className="input w-auto py-1.5" aria-label="Custom date" />
        <button className="btn py-1.5">Set deadline</button>
      </form>
      <p className="muted mt-1 text-xs">Choose &ldquo;Custom date&rdquo; to use the date field. Deadlines end at 23:59 EAT.</p>
    </details>
  );

  const surveyCell = (m: Row) => {
    const a = latest.get(m.user_id);
    if (a) return <span>Completed</span>;
    const tag = m.proctored ? <span className="ml-1 rounded bg-slate-100 px-1.5 py-0.5 text-xs">proctored</span> : null;
    const canChange = m.role === "learner" || ctx.isAdmin;
    if (!m.survey_closes_at) return <span className="text-slate-500">No deadline{tag}</span>;
    const closed = isClosed(m.survey_closes_at);
    return (
      <div>
        {closed ? <b className="text-red-700">Closed {formatDeadline(m.survey_closes_at)}</b> : <span>Open until {formatDeadline(m.survey_closes_at)}</span>}{tag}
        {canChange && m.role !== "org_admin" && deadlineForm("member", m.user_id, closed ? "Reopen" : "Change deadline")}
      </div>
    );
  };

  const table = (list: Row[], empty: string) =>
    list.length === 0 ? (
      <p className="muted mt-3">{empty}</p>
    ) : (
      <table className="mt-3 w-full text-left text-sm">
        <thead className="text-slate-500"><tr><th className="py-2">Name</th><th>Role</th><th>Rubric</th><th>Survey</th><th>Latest score</th></tr></thead>
        <tbody className="divide-y divide-slate-100">
          {list.map((m) => {
            const a = latest.get(m.user_id);
            return (
              <tr key={m.user_id} className="align-top">
                <td className="py-2">{m.name}</td>
                <td>{m.role === "org_admin" ? "admin" : m.role === "manager" ? "manager" : "team member"}</td>
                <td>{m.rubric_id ? rubricLabel.get(m.rubric_id) ?? "Rubric" : "Default"}</td>
                <td>{surveyCell(m)}</td>
                <td>{a ? (a.status === "needs_review" ? "Awaiting review" : `${a.overall_score}%`) : "Not started"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    );

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Team</h1>
      {sp.unlocked && <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">Session unlocked. The learner can continue once they share their camera and screen again.</p>}
      {sp.ended && <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">Attempt ended with a score of 0.</p>}
      {lockedRows && lockedRows.length > 0 && (
        <div className="card border-red-300">
          <h2 className="font-semibold text-red-700">Locked sessions need your review</h2>
          <ul className="mt-3 divide-y divide-slate-100 text-sm">
            {lockedRows.map((l: any) => (
              <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span><b>{nameOf.get(l.user_id) ?? "Member"}</b>: {l.lock_reason} <span className="muted">({formatDeadline(l.locked_at)}{l.lock_count > 1 ? `, locked ${l.lock_count} times` : ""})</span></span>
                <Link className="btn py-1.5" href={`/app/team/review/${l.id}`}>Review</Link>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="card">
        <h2 className="font-semibold">Send a survey invite</h2>
        {localhostSite && (
          <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
            Invite links point to <b>{site}</b>, which only opens on this computer. Set <code>NEXT_PUBLIC_SITE_URL</code> to your deployed address (or a tunnel address) before inviting real people.
          </p>
        )}
        <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
          <span className={emailOn ? "text-emerald-700" : "text-amber-800"}>
            {emailOn ? "Email sending is set up." : "Email sending is NOT set up, so invites are created but not emailed. Add the SMTP settings (see README) or copy the links below."}
          </span>
          {emailOn && ctx.isAdmin && (
            <form action={sendTestEmail}><button className="text-emerald-700 hover:underline">Send a test email to me</button></form>
          )}
        </div>
        {sp.test === "ok" && <p className="mt-3 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">Test email sent. Check your inbox and spam folder.</p>}
        {sp.test === "failed" && <p className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">Test email failed: {sp.testerr}</p>}
        {sp.resent === "sent" && <p className="mt-3 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">Email sent again.</p>}
        {sp.resent === "failed" && <p className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">The email could not be sent. See the message under the invite.</p>}
        {sp.resent === "off" && <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Email is not set up. Copy the link and send it yourself.</p>}
        {sp.error && <p className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">{errors[sp.error] ?? "Something went wrong."}</p>}
        {sp.invited && sp.emailed === "sent" && <p className="mt-3 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">Invite created and emailed. If it does not arrive, ask them to check spam, or copy the link below.</p>}
        {sp.invited && sp.emailed === "failed" && <p className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">Invite created, but the email could not be sent. The reason is shown under the invite. You can copy the link below and send it yourself.</p>}
        {sp.invited && sp.emailed === "off" && <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Invite created, but no email was sent because email is not set up. Copy the link below and send it yourself.</p>}
        {sp.reopened && <p className="mt-3 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">Deadline updated.</p>}
        {options.length === 0 ? (
          <p className="muted mt-3">
            Publish a rubric before inviting people. {ctx.isAdmin && <Link href="/app/rubric" className="text-emerald-700 hover:underline">Go to rubrics</Link>}
          </p>
        ) : (
          <form action={inviteMember} className="mt-4 space-y-3">
            <div>
              <label htmlFor="rubricId" className="label">They will be scored against</label>
              <select id="rubricId" name="rubricId" defaultValue={selected} className="input">
                {options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
              </select>
            </div>
            <div className="grid gap-3 md:grid-cols-[1fr_180px]">
              <div>
                <label htmlFor="email" className="label">Email</label>
                <input id="email" name="email" type="email" required placeholder="colleague@company.com" className="input" />
              </div>
              <div>
                <label htmlFor="role" className="label">Role</label>
                {ctx.isAdmin ? (
                  <select id="role" name="role" className="input" defaultValue="learner">
                    <option value="learner">Team member</option>
                    <option value="manager">Manager</option>
                  </select>
                ) : (
                  <input id="role" value="Team member" readOnly className="input bg-slate-50" />
                )}
              </div>
            </div>
            <div className="grid gap-3 md:grid-cols-[180px_180px_1fr]">
              <div>
                <label htmlFor="duration" className="label">Survey stays open for</label>
                <select id="duration" name="duration" defaultValue="7" className="input">{durationOptions}</select>
              </div>
              <div>
                <label htmlFor="customDate" className="label">Custom date</label>
                <input id="customDate" name="customDate" type="date" className="input" />
              </div>
              <p className="muted self-end pb-2">Pick &ldquo;Custom date&rdquo; to use the date. Deadlines end at 23:59 EAT. You can reopen an expired survey later.</p>
            </div>
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" name="proctored" defaultChecked className="mt-1" />
              <span><b>Require camera and screen recording</b> (team members only). They need a laptop or desktop. The session locks if they switch tabs, turn off the camera, or a phone appears, and you review the reason before unlocking.</span>
            </label>
            <button className="btn">Create invite</button>
          </form>
        )}
        {invites && invites.length > 0 && (
          <ul className="mt-5 space-y-2 text-sm">
            {invites.map((i: any) => {
              const closed = isClosed(i.expires_at);
              return (
                <li key={i.id} className="rounded-lg bg-slate-50 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span>
                      <b>{i.email}</b> ({i.role === "manager" ? "manager" : "team member"}
                      {i.rubric_id && rubricLabel.get(i.rubric_id) ? ` · ${rubricLabel.get(i.rubric_id)}` : ""}{i.proctored && i.role === "learner" ? " · proctored" : ""})
                    </span>
                    {closed ? <b className="text-red-700">Expired {formatDeadline(i.expires_at)}</b> : <span>Open until {formatDeadline(i.expires_at)}</span>}
                  </div>
                  {!(i.role === "manager" && !ctx.isAdmin) && deadlineForm("invite", i.id, closed ? "Reopen this survey" : "Change deadline")}
                  <div className="mt-2 flex flex-wrap items-center gap-3 text-xs">
                    {i.email_sent_at ? <span className="text-emerald-700">Email sent {formatDeadline(i.email_sent_at)}</span> : <span className="text-slate-500">Not emailed yet</span>}
                    {i.email_error && <span className="text-red-700">Last error: {i.email_error}</span>}
                    {!closed && !(i.role === "manager" && !ctx.isAdmin) && (
                      <form action={resendInvite}><input type="hidden" name="inviteId" value={i.id} /><button className="text-emerald-700 hover:underline">{i.email_sent_at ? "Resend email" : "Send email"}</button></form>
                    )}
                  </div>
                  {!closed && <div className="mt-2 break-all font-mono text-xs">{site}/invite/{i.token}</div>}
                  {closed && <p className="muted mt-1 text-xs">The link works again as soon as you reopen it.</p>}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="card">
        <h2 className="font-semibold">Managers</h2>
        {table(managers, "No managers yet.")}
      </div>
      <div className="card">
        <h2 className="font-semibold">Team members</h2>
        {table(learners, "No team members yet. Invite someone above.")}
      </div>

      {Object.keys(sums).length > 0 && (
        <div className="card">
          <h2 className="font-semibold">Team average by skill</h2>
          <div className="mt-4 space-y-3">
            {CRITERIA.filter((c) => sums[c.key]).map((c) => {
              const avg = Math.round(sums[c.key].total / sums[c.key].n);
              return (
                <div key={c.key}>
                  <div className="flex justify-between text-sm"><span>{c.label}</span><b>{avg}%</b></div>
                  <div className="mt-1 h-2 rounded bg-slate-100"><div className="h-2 rounded bg-emerald-600" style={{ width: `${avg}%` }} /></div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

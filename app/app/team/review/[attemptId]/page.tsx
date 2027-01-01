import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getCtx } from "@/lib/session";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatDeadline } from "@/lib/survey";
import { endLockedAttempt, unlockSession } from "@/app/actions";
import RecordingPlayer from "@/components/RecordingPlayer";

type Props = { params: Promise<{ attemptId: string }>; searchParams: Promise<{ error?: string }> };

const eventLabel = (kind: string, d: any): string => {
  switch (kind) {
    case "consent": return "Agreed to be recorded";
    case "session_start": return "Session started (camera on, screen shared)";
    case "locked": return `Locked: ${d?.reason ?? "no reason recorded"}`;
    case "unlocked": return `Unlocked by a manager. Note: ${d?.note ?? ""}`;
    case "attempt_ended": return `Attempt ended with a score of 0. Note: ${d?.note ?? ""}`;
    case "detector_unavailable": return "Phone and extra-person detection could not load on the learner's device";
    case "upload_failed": return `A recording upload failed (${d?.kind ?? "unknown"})`;
    default: return kind;
  }
};

export default async function ReviewSession({ params, searchParams }: Props) {
  const ctx = await getCtx();
  if (!ctx.isStaff) redirect("/app");
  const { attemptId } = await params;
  const { error } = await searchParams;

  // Row-level security limits these reads to staff of the organisation.
  const { data: attempt } = await ctx.supabase.from("attempts").select("*").eq("id", attemptId).single();
  if (!attempt || attempt.organisation_id !== ctx.org.id) notFound();
  const { data: person } = await ctx.supabase.from("profiles").select("name, email").eq("id", attempt.user_id).single();
  const { data: events } = await ctx.supabase.from("proctor_events").select("kind, detail, created_at").eq("attempt_id", attemptId).order("created_at");
  const { data: recs } = await ctx.supabase.from("proctor_recordings").select("kind, seq, path").eq("attempt_id", attemptId).order("seq");

  const admin = createAdminClient();
  const sign = async (paths: string[]) => {
    if (!paths.length) return [] as string[];
    const { data } = await admin.storage.from("proctoring").createSignedUrls(paths, 3600);
    return (data ?? []).map((d) => d.signedUrl ?? "").filter(Boolean);
  };
  const by = (k: string) => (recs ?? []).filter((r: any) => r.kind === k).map((r: any) => r.path as string);
  const [screen, camera, evidence] = await Promise.all([sign(by("screen")), sign(by("camera")), sign(by("evidence"))]);

  const errors: Record<string, string> = { note: "Write a note of at least 10 characters.", failed: "Could not complete that action. Please try again." };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Link href="/app/team" className="text-sm text-emerald-700 hover:underline">Back to team</Link>
      <div>
        <h1 className="text-2xl font-semibold">Session review: {person?.name || person?.email}</h1>
        {attempt.locked ? (
          <p className="mt-2 rounded-lg bg-red-50 p-3 text-sm text-red-800">
            <b>Locked{attempt.locked_at ? ` on ${formatDeadline(attempt.locked_at)}` : ""}.</b> Reason: {attempt.lock_reason}
            {attempt.lock_count > 1 ? ` (locked ${attempt.lock_count} times in this attempt)` : ""}
          </p>
        ) : (
          <p className="muted mt-2">This session is not locked.{attempt.unlock_note ? ` Last unlock note: ${attempt.unlock_note}` : ""}</p>
        )}
      </div>
      {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{errors[error] ?? "Something went wrong."}</p>}

      {evidence.length > 0 && (
        <div className="card">
          <h2 className="font-semibold">Camera stills taken at the moment of a lock</h2>
          <div className="mt-3 flex flex-wrap gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {evidence.map((u) => <img key={u} src={u} alt="Camera still captured when the session locked" className="h-40 rounded-lg border border-slate-200" />)}
          </div>
        </div>
      )}

      <div className="card space-y-5">
        <h2 className="font-semibold">Recordings</h2>
        <RecordingPlayer label="Camera" urls={camera} />
        <RecordingPlayer label="Screen" urls={screen} />
        <p className="muted text-xs">Recordings can be incomplete if the learner lost connection. Automatic detection can be wrong, so review before deciding.</p>
      </div>

      <div className="card">
        <h2 className="font-semibold">Timeline</h2>
        <ul className="mt-3 space-y-2 text-sm">
          {(events ?? []).map((e: any, i: number) => (
            <li key={i}><span className="muted">{formatDeadline(e.created_at)}</span> · {eventLabel(e.kind, e.detail)}</li>
          ))}
          {(events ?? []).length === 0 && <li className="muted">No events recorded.</li>}
        </ul>
      </div>

      {attempt.locked && (
        <div className="card space-y-5">
          <h2 className="font-semibold">Your decision</h2>
          <form action={unlockSession} className="space-y-3">
            <input type="hidden" name="attemptId" value={attemptId} />
            <div>
              <label htmlFor="note-unlock" className="label">Note for the record (required)</label>
              <textarea id="note-unlock" name="note" rows={2} required minLength={10} className="input" placeholder="Why you are unlocking, e.g. spoke to the learner, accidental tab switch." />
            </div>
            <button className="btn">Unlock session</button>
          </form>
          <form action={endLockedAttempt} className="space-y-3 border-t border-slate-100 pt-5">
            <input type="hidden" name="attemptId" value={attemptId} />
            <div>
              <label htmlFor="note-end" className="label">End the attempt with a score of 0 (required note)</label>
              <textarea id="note-end" name="note" rows={2} required minLength={10} className="input" placeholder="Why the lock was justified." />
            </div>
            <button className="btn-ghost">End attempt</button>
          </form>
        </div>
      )}
    </div>
  );
}

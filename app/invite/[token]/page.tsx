import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { acceptInvite } from "@/app/actions";
import { daysLeft, formatDeadline } from "@/lib/survey";

type Props = { params: Promise<{ token: string }>; searchParams: Promise<{ error?: string }> };

export default async function InvitePage({ params, searchParams }: Props) {
  const { token } = await params;
  const { error } = await searchParams;
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect(`/login?next=${encodeURIComponent(`/invite/${token}`)}`);

  const { data } = await supabase.rpc("invite_preview", { p_token: token });
  const inv = Array.isArray(data) ? data[0] : null;
  const questions = Math.max(1, Number(process.env.SCENARIOS_PER_ATTEMPT) || 5);

  const shell = (children: React.ReactNode) => (
    <main className="mx-auto flex min-h-screen max-w-lg flex-col justify-center px-6 py-10">
      <p className="mb-6 text-lg font-semibold">PearlAI</p>
      <div className="card">{children}</div>
    </main>
  );

  if (!inv || inv.status === "revoked") {
    return shell(
      <>
        <h1 className="text-xl font-semibold">This survey link is not valid</h1>
        <p className="muted mt-2">Check the link you were sent, or ask the person who invited you for a new one.</p>
      </>
    );
  }
  if (inv.status === "accepted") {
    return shell(
      <>
        <h1 className="text-xl font-semibold">You have already joined</h1>
        <Link href="/app/trial" className="btn mt-5">Go to your survey</Link>
      </>
    );
  }
  if (new Date(inv.expires_at).getTime() < Date.now()) {
    return shell(
      <>
        <h1 className="text-xl font-semibold">This survey has closed</h1>
        <p className="muted mt-2">It closed on {formatDeadline(inv.expires_at)}. Ask an administrator at {inv.organisation_name} to reopen it for you.</p>
      </>
    );
  }

  const wrongEmail = (auth.user.email ?? "").toLowerCase() !== String(inv.invited_email).toLowerCase();
  const left = daysLeft(inv.expires_at);
  return shell(
    <>
      <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">AI judgment survey</p>
      <h1 className="mt-1 text-xl font-semibold">{inv.organisation_name} has invited you</h1>
      <p className="muted mt-2">
        A short survey on how you judge AI outputs at work. There are no trick questions, and you can see your feedback at the end.
      </p>
      <ul className="mt-5 space-y-2 text-sm">
        <li><b>About {questions} questions</b> · roughly 10 minutes</li>
        <li><b>Open until {formatDeadline(inv.expires_at)}</b> ({left === 0 ? "closes today" : `${left} day${left === 1 ? "" : "s"} left`})</li>
        {inv.rubric_name && <li>Scored against: {inv.rubric_name}</li>}
        {inv.proctored && <li><b>Proctored:</b> use a laptop or desktop with a camera. You will be asked to share your entire screen, and the session is recorded. It locks if you leave the page.</li>}
        <li>Your administrators and managers at {inv.organisation_name} can see your score.</li>
      </ul>
      {wrongEmail && (
        <p className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          You are signed in as {auth.user.email}, but this invite was sent to {inv.invited_email}. Sign in with that address to continue.
        </p>
      )}
      {error && <p className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">We could not accept this invite. It may have closed, or it was sent to a different email address.</p>}
      <form action={acceptInvite} className="mt-6">
        <input type="hidden" name="token" value={token} />
        <button className="btn w-full" disabled={wrongEmail}>Continue to the survey</button>
      </form>
    </>
  );
}

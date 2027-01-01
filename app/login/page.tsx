import Link from "next/link";
import { sendCode, verifyCode } from "./actions";

type Props = { searchParams: Promise<{ sent?: string; error?: string; next?: string }> };

export default async function Login({ searchParams }: Props) {
  const { sent, error, next = "/app" } = await searchParams;
  const messages: Record<string, string> = {
    email: "Enter a valid email address.",
    send: "We could not send the email. Please try again shortly.",
    code: "That code did not work. Check it and try again, or request a new one.",
    "email-provider": "Supabase could not deliver the sign-in email. Configure custom SMTP in Supabase or test with a non-production email provider.",
    "redirect-url": "The callback URL is not allowed. Add this app's /auth/callback URL to Supabase Authentication redirects.",
    "rate-limit": "Too many sign-in emails were requested. Wait a few minutes before trying again.",
  };
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6">
      <Link href="/" className="mb-8 text-lg font-semibold">PearlAI</Link>
      <div className="card">
        <h1 className="text-xl font-semibold">{sent ? "Check your email" : "Sign in or create an account"}</h1>
        {error && <p className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">{messages[error] ?? "Something went wrong."}</p>}
        {!sent ? (
          <form action={sendCode} className="mt-5 space-y-4">
            <input type="hidden" name="next" value={next} />
            <div>
              <label htmlFor="email" className="label">Email</label>
              <input id="email" name="email" type="email" required autoComplete="email" className="input" />
            </div>
            <button className="btn w-full">Email me a sign-in link</button>
            <p className="muted">No password needed. New here? This creates your account.</p>
          </form>
        ) : (
          <div className="mt-5 space-y-4">
            <p className="muted">We sent a link and code to <b>{sent}</b>. Open the link on this device, or enter the code below.</p>
            <form action={verifyCode} className="space-y-4">
              <input type="hidden" name="email" value={sent} />
              <input type="hidden" name="next" value={next} />
              <div>
                <label htmlFor="token" className="label">Code from the email</label>
                <input id="token" name="token" inputMode="numeric" autoComplete="one-time-code" required className="input" />
              </div>
              <button className="btn w-full">Verify code</button>
            </form>
            <Link href={`/login?next=${encodeURIComponent(next)}`} className="text-sm text-emerald-700 hover:underline">Use a different email</Link>
          </div>
        )}
      </div>
    </main>
  );
}

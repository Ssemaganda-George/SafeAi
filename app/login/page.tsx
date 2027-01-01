import Link from "next/link";

type Props = { searchParams: Promise<{ mode?: string; confirmed?: string; email?: string; reset?: string; error?: string; next?: string }> };

export default async function Login({ searchParams }: Props) {
  const { mode = "signin", confirmed, reset, email = "", error, next = "/app" } = await searchParams;
  const isSignup = mode === "signup";
  const isForgot = mode === "forgot";
  const messages: Record<string, string> = {
    signup: "Enter your name, a valid email, and a password of at least 8 characters.",
    "account-exists": "An account already exists for this email. Sign in instead.",
    "rate-limit": "Too many confirmation emails were requested. Wait a few minutes, check spam, or configure custom SMTP.",
    signin: "Enter your email and password.",
    "invalid-credentials": "Email or password is incorrect.",
    "confirm-email": "Confirm your email address before signing in. Open the confirmation link in your inbox.",
    "reset-sent": "If an account exists for that email, a password-reset link has been sent.",
    "reset-invalid": "Enter a valid email address.",
  };
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6">
      <Link href="/" className="mb-8 text-lg font-semibold">PearlAI</Link>
      <div className="card">
        <h1 className="text-xl font-semibold">{isSignup ? "Create an account" : isForgot ? "Reset your password" : "Sign in"}</h1>
        <div className="mt-4 grid grid-cols-2 rounded-lg bg-slate-100 p-1 text-sm">
          <Link href={`/login?mode=signin&next=${encodeURIComponent(next)}`} className={`rounded-md px-3 py-2 text-center ${!isSignup && !isForgot ? "bg-white font-medium shadow-sm" : "text-slate-600"}`}>Sign in</Link>
          <Link href={`/login?mode=signup&next=${encodeURIComponent(next)}`} className={`rounded-md px-3 py-2 text-center ${isSignup ? "bg-white font-medium shadow-sm" : "text-slate-600"}`}>Create account</Link>
        </div>
        {confirmed === "pending" && (
          <p className="mt-4 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">
            Check <b>{email}</b> for a confirmation link. Confirm your email before signing in.
          </p>
        )}
        {reset === "pending" && (
          <p className="mt-4 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">
            If an account exists for <b>{email}</b>, a password-reset link has been sent.
          </p>
        )}
        {reset === "complete" && (
          <p className="mt-4 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">
            Your password was updated. Sign in with your new password.
          </p>
        )}
        {error && <p className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{messages[error] ?? "Something went wrong. Please try again."}</p>}

        {isSignup ? (
          <form action="/api/auth/signup" method="post" className="mt-5 space-y-4">
            <input type="hidden" name="next" value={next} />
            <div>
              <label htmlFor="signup-name" className="label">Name</label>
              <input id="signup-name" name="name" required autoComplete="name" className="input" />
            </div>
            <div>
              <label htmlFor="signup-email" className="label">Email</label>
              <input id="signup-email" name="email" type="email" required defaultValue={email} autoComplete="email" className="input" />
            </div>
            <div>
              <label htmlFor="signup-password" className="label">Password</label>
              <input id="signup-password" name="password" type="password" required minLength={8} autoComplete="new-password" className="input" />
              <p className="muted mt-1 text-xs">Use at least 8 characters.</p>
            </div>
            <button className="btn w-full">Create account</button>
          </form>
        ) : isForgot ? (
          <form action="/api/auth/forgot" method="post" className="mt-5 space-y-4">
            <input type="hidden" name="next" value={next} />
            <div>
              <label htmlFor="forgot-email" className="label">Email</label>
              <input id="forgot-email" name="email" type="email" required defaultValue={email} autoComplete="email" className="input" />
            </div>
            <button className="btn w-full">Send reset link</button>
          </form>
        ) : (
          <form action="/api/auth/signin" method="post" className="mt-5 space-y-4">
            <input type="hidden" name="next" value={next} />
            <div>
              <label htmlFor="signin-email" className="label">Email</label>
              <input id="signin-email" name="email" type="email" required defaultValue={email} autoComplete="email" className="input" />
            </div>
            <div>
              <label htmlFor="signin-password" className="label">Password</label>
              <input id="signin-password" name="password" type="password" required autoComplete="current-password" className="input" />
            </div>
            <div className="text-right">
              <Link href="/login?mode=forgot" className="text-sm font-medium text-slate-600 hover:text-slate-500">Forgot password?</Link>
            </div>
            <button className="btn w-full">Sign in</button>
          </form>
        )}
      </div>
    </main>
  );
}

import Link from "next/link";

const steps = [
  ["1. Describe your work", "Tell us your sector and how your team uses AI. AI drafts your rubric in minutes."],
  ["2. Review and publish", "Adjust the weights and policies. Nothing is scored until you publish."],
  ["3. Staff take trials", "Short, realistic scenarios with flawed AI outputs. About 10 minutes."],
  ["4. Certify and track", "Pass and get a verifiable certificate. Admins see team results and weak spots."],
];
const who = [
  ["SMEs", "Stop one bad AI answer from costing you a customer. Self-serve and quick to start."],
  ["Corporates", "Reduce AI-related risk and show your staff are competent, with manager dashboards."],
  ["Government", "Accountable, auditable AI use in public decisions, with an audit trail."],
];

export default function Landing() {
  return (
    <main className="bg-white">
      <nav className="mx-auto flex max-w-6xl items-center justify-between px-6 py-5">
        <span className="text-lg font-semibold tracking-tight">PearlAI</span>
        <div className="flex items-center gap-6 text-sm">
          <Link href="#how" className="hover:text-emerald-700">How it works</Link>
          <Link href="#who" className="hover:text-emerald-700">Who it&apos;s for</Link>
          <Link href="/login" className="hover:text-emerald-700">Sign in</Link>
          <Link href="/login" className="btn">Get started</Link>
        </div>
      </nav>

      <section className="mx-auto grid max-w-6xl gap-12 px-6 py-20 md:grid-cols-2 md:items-center">
        <div>
          <p className="mb-3 text-sm font-medium uppercase tracking-wider text-emerald-700">AI judgment certification</p>
          <h1 className="text-4xl font-semibold leading-tight md:text-5xl">
            Don&apos;t just train your staff on AI.
            <br />
            <span className="text-emerald-700">Prove they can be trusted with it.</span>
          </h1>
          <p className="mt-5 max-w-md text-lg text-slate-600">
            Organisations define what good AI use means for their work. We test every employee against that standard
            and certify the ones who pass.
          </p>
          <div className="mt-8 flex gap-3">
            <Link href="/login" className="btn px-6 py-3">Start now</Link>
            <Link href="#how" className="btn-ghost px-6 py-3">See how it works</Link>
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-slate-50 p-8">
          <p className="text-sm font-medium text-slate-500">Verify a certificate</p>
          <p className="mt-1 text-sm text-slate-600">Every certificate has a public ID. Confirm it is genuine.</p>
          <form action="/verify" className="mt-4 flex gap-2">
            <input name="id" placeholder="e.g. CERT-8F3A21BC-2026" className="input" aria-label="Certificate ID" />
            <button className="rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800">Verify</button>
          </form>
          <p className="mt-4 text-xs text-slate-500">Scored against the issuing organisation&apos;s own rubric. Version and date included.</p>
        </div>
      </section>

      <section id="how" className="border-t border-slate-100 bg-slate-50">
        <div className="mx-auto max-w-6xl px-6 py-20">
          <h2 className="text-2xl font-semibold">How it works</h2>
          <div className="mt-10 grid gap-8 md:grid-cols-4">
            {steps.map(([t, b]) => (
              <div key={t}>
                <p className="font-medium text-emerald-700">{t}</p>
                <p className="mt-2 text-sm text-slate-600">{b}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="who" className="mx-auto max-w-6xl px-6 py-20">
        <h2 className="text-2xl font-semibold">Built for three kinds of organisations</h2>
        <div className="mt-10 grid gap-6 md:grid-cols-3">
          {who.map(([t, b]) => (
            <div key={t} className="card">
              <p className="font-semibold">{t}</p>
              <p className="mt-2 text-sm text-slate-600">{b}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="bg-slate-900 text-white">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-6 px-6 py-16 md:flex-row md:items-center">
          <div>
            <h2 className="text-2xl font-semibold">Your first scenario is minutes away.</h2>
            <p className="mt-2 text-slate-300">Sign in with your email. Start Instantly.</p>
          </div>
          <Link href="/login" className="rounded-lg bg-emerald-600 px-6 py-3 font-medium hover:bg-emerald-500">Get started</Link>
        </div>
      </section>
    </main>
  );
}

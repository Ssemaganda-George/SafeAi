import Link from "next/link";
import { getCtx } from "@/lib/session";
import { setActiveOrg, signOut } from "@/app/actions";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const ctx = await getCtx();
  const link = "rounded-lg px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100";
  return (
    <div className="min-h-screen">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-6 py-3">
          <div className="flex flex-wrap items-center gap-1">
            <Link href="/app" className="mr-3 font-semibold">PearlAI</Link>
            <Link href="/app" className={link}>Dashboard</Link>
            {ctx.isAdmin && <Link href="/app/rubric" className={link}>Rubric</Link>}
            {ctx.isStaff && <Link href="/app/team" className={link}>Team</Link>}
            <Link href="/app/trial" className={link}>Trials</Link>
            <Link href="/app/results" className={link}>Results</Link>
          </div>
          <div className="flex items-center gap-3 text-sm">
            {ctx.orgs.length > 1 ? (
              <form action={setActiveOrg} className="flex gap-1">
                <select name="orgId" defaultValue={ctx.org.id} className="input py-1.5" aria-label="Organisation">
                  {ctx.orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                </select>
                <button className="btn-ghost py-1.5">Switch</button>
              </form>
            ) : (
              <span className="text-slate-600">{ctx.org.name}</span>
            )}
            <form action={signOut}><button className="text-slate-500 hover:text-slate-800">Sign out</button></form>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-6 py-8">{children}</main>
    </div>
  );
}

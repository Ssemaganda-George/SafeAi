import { redirect } from "next/navigation";
import { getUser } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";

type Props = { searchParams: Promise<{ error?: string }> };

export default async function Onboarding({ searchParams }: Props) {
  const user = await getUser();
  const supabase = await createClient();
  const { count } = await supabase.from("memberships").select("id", { count: "exact", head: true }).eq("user_id", user.id);
  if (count) redirect("/app");
  const { error } = await searchParams;

  return (
    <main className="mx-auto flex min-h-screen max-w-lg flex-col justify-center px-6 py-10">
      <div className="card">
        <h1 className="text-xl font-semibold">Set up your account</h1>
        <p className="muted mt-1">You will define your rubric next. Nothing is scored until you do.</p>
        {error && <p className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">
          {error === "profile" ? "Your profile could not be saved. Please try again." : error === "failed" ? "The organisation could not be created. Check that the Supabase migrations have been applied." : "Please fill in all required fields and try again."}
        </p>}
        <form action="/api/onboarding" method="post" className="mt-5 space-y-4">
          <div>
            <label htmlFor="name" className="label">Your name</label>
            <input id="name" name="name" required className="input" />
          </div>
          <fieldset>
            <legend className="label">This account is for</legend>
            <div className="space-y-2 text-sm">
              <label className="flex items-center gap-2"><input type="radio" name="kind" value="personal" defaultChecked /> Myself (individual)</label>
              <label className="flex items-center gap-2"><input type="radio" name="kind" value="business" /> A business</label>
              <label className="flex items-center gap-2"><input type="radio" name="kind" value="government" /> A government body</label>
            </div>
          </fieldset>
          <div>
            <label htmlFor="orgName" className="label">Organisation name (businesses and government)</label>
            <input id="orgName" name="orgName" className="input" />
          </div>
          <div>
            <label htmlFor="sector" className="label">Sector (optional)</label>
            <input id="sector" name="sector" placeholder="e.g. retail, banking, logistics" className="input" />
          </div>
          <button className="btn w-full">Continue</button>
        </form>
      </div>
    </main>
  );
}

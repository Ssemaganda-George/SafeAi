import Link from "next/link";
import { redirect } from "next/navigation";
import { getUser } from "@/lib/session";

type Props = { searchParams: Promise<{ error?: string }> };

export default async function ResetPassword({ searchParams }: Props) {
  const user = await getUser();
  const { error } = await searchParams;
  if (!user) redirect("/login");

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6">
      <Link href="/" className="mb-8 text-lg font-semibold">PearlAI</Link>
      <div className="card">
        <h1 className="text-xl font-semibold">Choose a new password</h1>
        {error && <p className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">Your password could not be updated. Use at least 8 characters and try again.</p>}
        <form action="/api/auth/reset-password" method="post" className="mt-5 space-y-4">
          <div>
            <label htmlFor="password" className="label">New password</label>
            <input id="password" name="password" type="password" required minLength={8} autoComplete="new-password" className="input" />
          </div>
          <div>
            <label htmlFor="confirm-password" className="label">Confirm new password</label>
            <input id="confirm-password" name="confirmPassword" type="password" required minLength={8} autoComplete="new-password" className="input" />
          </div>
          <button className="btn w-full">Update password</button>
        </form>
      </div>
    </main>
  );
}

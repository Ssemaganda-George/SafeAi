import { redirect } from "next/navigation";
import Link from "next/link";

type Props = { searchParams: Promise<{ id?: string }> };

export default async function VerifyIndex({ searchParams }: Props) {
  const { id } = await searchParams;
  if (id && id.trim()) redirect(`/verify/${encodeURIComponent(id.trim())}`);
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6">
      <Link href="/" className="mb-8 text-lg font-semibold">PearlAI</Link>
      <div className="card">
        <h1 className="text-xl font-semibold">Verify a certificate</h1>
        <form className="mt-5 flex gap-2">
          <input name="id" placeholder="CERT-XXXXXXXX-2026" className="input" aria-label="Certificate ID" />
          <button className="btn">Verify</button>
        </form>
      </div>
    </main>
  );
}

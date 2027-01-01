import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6">
      <div className="card">
        <h1 className="text-xl font-semibold">Page not found</h1>
        <p className="muted mt-2">The page may have moved or the link may be incorrect.</p>
        <Link href="/" className="btn mt-5">Go home</Link>
      </div>
    </main>
  );
}

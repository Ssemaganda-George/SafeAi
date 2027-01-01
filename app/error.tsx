"use client";

export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6">
      <div className="card">
        <h1 className="text-xl font-semibold text-red-700">Something went wrong</h1>
        <p className="muted mt-2">The page could not be loaded. Please try again.</p>
        <button className="btn mt-5" onClick={() => reset()}>Try again</button>
      </div>
    </main>
  );
}

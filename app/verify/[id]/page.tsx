import Link from "next/link";
import { createClient } from "@/lib/supabase/server";

type Props = { params: Promise<{ id: string }> };

export default async function VerifyCertificate({ params }: Props) {
  const { id } = await params;
  const supabase = await createClient();
  const { data } = await supabase.rpc("verify_certificate", { p_public_id: decodeURIComponent(id) });
  const cert = Array.isArray(data) ? data[0] : null;
  const expired = cert ? new Date(cert.expires_at) < new Date() : false;
  const valid = cert && !cert.revoked && !expired;
  const fmt = (d: string) => new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6">
      <Link href="/" className="mb-8 text-lg font-semibold">PearlAI</Link>
      <div className="card">
        {!cert ? (
          <>
            <h1 className="text-xl font-semibold text-red-700">Certificate not found</h1>
            <p className="muted mt-2">No certificate matches that ID. Check it and try again.</p>
          </>
        ) : (
          <>
            <h1 className={`text-xl font-semibold ${valid ? "text-emerald-700" : "text-red-700"}`}>
              {cert.revoked ? "Certificate revoked" : expired ? "Certificate expired" : "Certificate is valid"}
            </h1>
            <dl className="mt-5 space-y-3 text-sm">
              <div><dt className="text-slate-500">Holder</dt><dd className="font-medium">{cert.holder_name}</dd></div>
              <div><dt className="text-slate-500">Level</dt><dd className="font-medium">{cert.tier}</dd></div>
              <div><dt className="text-slate-500">Scored against</dt><dd className="font-medium">{cert.organisation_name} rubric, version {cert.rubric_version}</dd></div>
              <div><dt className="text-slate-500">Issued</dt><dd className="font-medium">{fmt(cert.issued_at)}</dd></div>
              <div><dt className="text-slate-500">Valid until</dt><dd className="font-medium">{fmt(cert.expires_at)}</dd></div>
            </dl>
            <p className="muted mt-5">Scored against the issuing organisation&apos;s own rubric, not a shared standard.</p>
          </>
        )}
      </div>
    </main>
  );
}

"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { headers } from "next/headers";

const safeNext = (n: string) => (n.startsWith("/") && !n.startsWith("//") ? n : "/app");

export async function sendCode(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const next = safeNext(String(formData.get("next") ?? "/app"));
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) redirect(`/login?error=email&next=${encodeURIComponent(next)}`);
  const supabase = await createClient();
  const headerStore = await headers();
  const host = headerStore.get("x-forwarded-host") ?? headerStore.get("host");
  const protocol = headerStore.get("x-forwarded-proto") ?? (host?.includes("localhost") ? "http" : "https");
  const requestOrigin = host ? `${protocol}://${host}` : null;
  const site = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "")
    ?? (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : null)
    ?? requestOrigin
    ?? "http://localhost:3000";
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: { emailRedirectTo: `${site}/auth/callback?next=${encodeURIComponent(next)}` },
  });
  if (error) {
    console.error("Supabase sign-in email failed", { status: error.status, code: error.code, message: error.message });
    const message = /smtp|email|mailer/i.test(error.message)
      ? "email-provider"
      : /redirect|url/i.test(error.message)
        ? "redirect-url"
        : /rate|limit/i.test(error.message)
          ? "rate-limit"
          : "send";
    redirect(`/login?error=${message}&next=${encodeURIComponent(next)}`);
  }
  redirect(`/login?sent=${encodeURIComponent(email)}&next=${encodeURIComponent(next)}`);
}

export async function verifyCode(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const token = String(formData.get("token") ?? "").trim();
  const next = safeNext(String(formData.get("next") ?? "/app"));
  const supabase = await createClient();
  const { error } = await supabase.auth.verifyOtp({ email, token, type: "email" });
  if (error) redirect(`/login?sent=${encodeURIComponent(email)}&error=code&next=${encodeURIComponent(next)}`);
  redirect(next);
}

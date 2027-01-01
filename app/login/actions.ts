"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { headers } from "next/headers";

const safeNext = (n: string) => (n.startsWith("/") && !n.startsWith("//") ? n : "/app");

const deployedOrigin = (origin: string | null, configured: string | undefined, vercelUrl: string | undefined) => {
  if (origin && !origin.includes("localhost") && !origin.includes("127.0.0.1") && !origin.includes("0.0.0.0")) {
    return origin.replace(/\/$/, "");
  }
  const configuredOrigin = configured?.trim().replace(/\/$/, "") ?? "";
  if (configuredOrigin && !configuredOrigin.includes("localhost") && !configuredOrigin.includes("127.0.0.1")) {
    return configuredOrigin;
  }
  if (vercelUrl) return `https://${vercelUrl.replace(/^https?:\/\//, "")}`;
  return configuredOrigin || "http://localhost:3000";
};

export async function sendCode(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const next = safeNext(String(formData.get("next") ?? "/app"));
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) redirect(`/login?error=email&next=${encodeURIComponent(next)}`);
  const supabase = await createClient();
  const headerStore = await headers();
  const host = headerStore.get("x-forwarded-host") ?? headerStore.get("host");
  const protocol = headerStore.get("x-forwarded-proto") ?? (host?.includes("localhost") ? "http" : "https");
  const requestOrigin = host ? `${protocol}://${host}` : null;
  const site = deployedOrigin(requestOrigin, process.env.NEXT_PUBLIC_SITE_URL, process.env.VERCEL_URL);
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

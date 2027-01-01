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

export async function signUp(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const name = String(formData.get("name") ?? "").trim();
  const next = safeNext(String(formData.get("next") ?? "/app"));
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || password.length < 8 || !name) {
    redirect(`/login?mode=signup&error=signup&next=${encodeURIComponent(next)}`);
  }

  const supabase = await createClient();
  const headerStore = await headers();
  const host = headerStore.get("x-forwarded-host") ?? headerStore.get("host");
  const protocol = headerStore.get("x-forwarded-proto") ?? (host?.includes("localhost") ? "http" : "https");
  const requestOrigin = host ? `${protocol}://${host}` : null;
  const site = deployedOrigin(requestOrigin, process.env.NEXT_PUBLIC_SITE_URL, process.env.VERCEL_URL);
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      emailRedirectTo: `${site}/auth/callback?next=${encodeURIComponent(next)}`,
      data: { name },
    },
  });
  if (error) {
    console.error("Supabase signup failed", { status: error.status, code: error.code, message: error.message });
    const message = /already|registered|exists/i.test(error.message) ? "account-exists" : "signup";
    redirect(`/login?mode=signup&error=${message}&next=${encodeURIComponent(next)}`);
  }
  if (data.user) {
    await supabase.from("profiles").update({ name }).eq("id", data.user.id);
  }
  if (data.session) await supabase.auth.signOut();
  redirect(`/login?mode=signin&confirmed=pending&email=${encodeURIComponent(email)}&next=${encodeURIComponent(next)}`);
}

export async function signIn(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const next = safeNext(String(formData.get("next") ?? "/app"));
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !password) {
    redirect(`/login?mode=signin&error=signin&next=${encodeURIComponent(next)}`);
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    console.error("Supabase sign-in failed", { status: error.status, code: error.code, message: error.message });
    const message = /email.*confirm|confirm.*email/i.test(error.message)
      ? "confirm-email"
      : /invalid login|credentials/i.test(error.message)
        ? "invalid-credentials"
        : "signin";
    redirect(`/login?mode=signin&error=${message}&email=${encodeURIComponent(email)}&next=${encodeURIComponent(next)}`);
  }
  if (!data.user.email_confirmed_at) {
    await supabase.auth.signOut();
    redirect(`/login?mode=signin&error=confirm-email&email=${encodeURIComponent(email)}&next=${encodeURIComponent(next)}`);
  }
  redirect(next);
}

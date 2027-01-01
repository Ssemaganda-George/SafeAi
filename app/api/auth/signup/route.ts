import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

const safeNext = (value: string | null) => value?.startsWith("/") && !value.startsWith("//") ? value : "/app";

export async function POST(request: NextRequest) {
  const form = await request.formData();
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const password = String(form.get("password") ?? "");
  const name = String(form.get("name") ?? "").trim();
  const next = safeNext(String(form.get("next") ?? "/app"));

  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || password.length < 8 || !name) {
    console.warn("Signup validation failed", { emailValid: /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email), passwordLengthValid: password.length >= 8, nameValid: Boolean(name) });
    return NextResponse.redirect(new URL(`/login?mode=signup&error=signup&next=${encodeURIComponent(next)}`, request.url));
  }

  const supabase = await createClient();
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  const protocol = request.headers.get("x-forwarded-proto") ?? (host?.includes("localhost") ? "http" : "https");
  const origin = host ? `${protocol}://${host}` : new URL(request.url).origin;
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "");
  const site = configured && !configured.includes("localhost") ? configured : origin;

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
    const message = /rate|limit/i.test(error.message)
      ? "rate-limit"
      : /already|registered|exists/i.test(error.message)
        ? "account-exists"
        : "signup";
    return NextResponse.redirect(new URL(`/login?mode=signup&error=${message}&next=${encodeURIComponent(next)}`, request.url));
  }

  if (data.user) {
    await supabase.from("profiles").update({ name }).eq("id", data.user.id);
  }
  if (data.session) await supabase.auth.signOut();

  return NextResponse.redirect(new URL(`/login?mode=signin&confirmed=pending&email=${encodeURIComponent(email)}&next=${encodeURIComponent(next)}`, request.url));
}

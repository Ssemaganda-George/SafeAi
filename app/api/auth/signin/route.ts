import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

const safeNext = (value: string | null) => value?.startsWith("/") && !value.startsWith("//") ? value : "/app";

export async function POST(request: NextRequest) {
  const form = await request.formData();
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const password = String(form.get("password") ?? "");
  const next = safeNext(String(form.get("next") ?? "/app"));

  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !password) {
    return NextResponse.redirect(new URL(`/login?mode=signin&error=signin&next=${encodeURIComponent(next)}`, request.url));
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });

  if (error) {
    const message = /email.*confirm|confirm.*email/i.test(error.message)
      ? "confirm-email"
      : /invalid login|credentials/i.test(error.message)
        ? "invalid-credentials"
        : "signin";
    return NextResponse.redirect(new URL(`/login?mode=signin&error=${message}&email=${encodeURIComponent(email)}&next=${encodeURIComponent(next)}`, request.url));
  }

  if (!data.user.email_confirmed_at) {
    await supabase.auth.signOut();
    return NextResponse.redirect(new URL(`/login?mode=signin&error=confirm-email&email=${encodeURIComponent(email)}&next=${encodeURIComponent(next)}`, request.url));
  }

  return NextResponse.redirect(new URL(next, request.url));
}

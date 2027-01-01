import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function POST(request: NextRequest) {
  const form = await request.formData();
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const next = String(form.get("next") ?? "/app");

  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    return NextResponse.redirect(new URL(`/login?mode=forgot&error=reset-invalid&next=${encodeURIComponent(next)}`, request.url));
  }

  const supabase = await createClient();
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  const protocol = request.headers.get("x-forwarded-proto") ?? (host?.includes("localhost") ? "http" : "https");
  const origin = host ? `${protocol}://${host}` : new URL(request.url).origin;
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "");
  const site = configured && !configured.includes("localhost") ? configured : origin;

  await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${site}/auth/callback?next=${encodeURIComponent("/reset-password")}`,
  });

  return NextResponse.redirect(new URL(`/login?mode=signin&reset=pending&email=${encodeURIComponent(email)}&next=${encodeURIComponent(next)}`, request.url));
}

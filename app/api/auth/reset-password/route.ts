import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function POST(request: NextRequest) {
  const form = await request.formData();
  const password = String(form.get("password") ?? "");
  const confirmPassword = String(form.get("confirmPassword") ?? "");

  if (password.length < 8 || password !== confirmPassword) {
    return NextResponse.redirect(new URL("/reset-password?error=password", request.url));
  }

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) {
    return NextResponse.redirect(new URL("/login?mode=signin&error=confirm-email", request.url));
  }

  const { error } = await supabase.auth.updateUser({ password });
  if (error) {
    return NextResponse.redirect(new URL("/reset-password?error=password", request.url));
  }

  await supabase.auth.signOut();
  return NextResponse.redirect(new URL("/login?mode=signin&reset=complete", request.url));
}

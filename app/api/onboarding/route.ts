import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function POST(request: NextRequest) {
  const form = await request.formData();
  const name = String(form.get("name") ?? "").trim();
  const kind = String(form.get("kind") ?? "personal");
  const organisationName = String(form.get("orgName") ?? "").trim();
  const sector = String(form.get("sector") ?? "").trim();

  if (!name || !["personal", "business", "government"].includes(kind) || (kind !== "personal" && !organisationName)) {
    return NextResponse.redirect(new URL("/onboarding?error=missing", request.url));
  }

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) {
    return NextResponse.redirect(new URL("/login?next=/onboarding", request.url));
  }

  const profileUpdate = await supabase.from("profiles").update({ name }).eq("id", auth.user.id);
  if (profileUpdate.error) {
    console.error("Profile update failed", profileUpdate.error.message);
    return NextResponse.redirect(new URL("/onboarding?error=profile", request.url));
  }

  const displayName = kind === "personal" ? `${name} (personal)` : organisationName;
  const { data: organisationId, error } = await supabase.rpc("create_organisation", {
    p_name: displayName,
    p_type: kind,
    p_sector: sector || null,
  });

  if (error || !organisationId) {
    console.error("Create organisation failed", { code: error?.code, message: error?.message });
    return NextResponse.redirect(new URL("/onboarding?error=failed", request.url));
  }

  const response = NextResponse.redirect(new URL("/app/rubric", request.url));
  response.cookies.set("active_org", String(organisationId), { path: "/", httpOnly: true, sameSite: "lax" });
  return response;
}

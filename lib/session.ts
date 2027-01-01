import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { createClient } from "./supabase/server";
import { proctoringEnabled } from "./proctor";

export type Role = "org_admin" | "manager" | "learner";
export type OrgInfo = { id: string; name: string; type: string; role: Role };
export type Ctx = {
  supabase: SupabaseClient;
  user: User;
  name: string;
  orgs: OrgInfo[];
  org: OrgInfo;
  role: Role;
  isAdmin: boolean;
  isStaff: boolean;
};

export const getUser = cache(async (): Promise<User> => {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect("/login");
  return data.user;
});

// Signed-in user plus the organisation they are currently acting in.
// The active organisation comes from a cookie but is only honoured if the user is a member.
export const getCtx = cache(async (): Promise<Ctx> => {
  const supabase = await createClient();
  const user = await getUser();
  const { data: rows } = await supabase
    .from("memberships")
    .select("role, organisations(id, name, type)")
    .eq("user_id", user.id);
  const orgs: OrgInfo[] = (rows ?? []).flatMap((m: any) => {
    const o = Array.isArray(m.organisations) ? m.organisations[0] : m.organisations;
    return o ? [{ id: o.id, name: o.name, type: o.type, role: m.role as Role }] : [];
  });
  if (orgs.length === 0) redirect("/onboarding");
  const active = (await cookies()).get("active_org")?.value;
  const org = orgs.find((o) => o.id === active) ?? orgs[0];
  const { data: profile } = await supabase.from("profiles").select("name").eq("id", user.id).single();
  return {
    supabase,
    user,
    name: profile?.name || user.email || "",
    orgs,
    org,
    role: org.role,
    isAdmin: org.role === "org_admin",
    isStaff: org.role === "org_admin" || org.role === "manager",
  };
});

// The published rubric version this person is scored against: the one they were invited to,
// or otherwise the organisation's most recently published rubric.
export async function getActiveRubricVersion(ctx: Ctx) {
  const { data: m } = await ctx.supabase
    .from("memberships")
    .select("rubric_id")
    .eq("user_id", ctx.user.id)
    .eq("organisation_id", ctx.org.id)
    .maybeSingle();
  const published = () =>
    ctx.supabase
      .from("rubric_versions")
      .select("*, rubrics(name)")
      .eq("organisation_id", ctx.org.id)
      .eq("status", "published")
      .order("published_at", { ascending: false })
      .limit(1);
  if (m?.rubric_id) {
    const { data } = await published().eq("rubric_id", m.rubric_id).maybeSingle();
    if (data) return data;
  }
  const { data } = await published().maybeSingle();
  return data;
}

// When this person's survey closes (null = no deadline).
export async function getSurveyDeadline(ctx: Ctx): Promise<string | null> {
  const { data } = await ctx.supabase
    .from("memberships")
    .select("survey_closes_at")
    .eq("user_id", ctx.user.id)
    .eq("organisation_id", ctx.org.id)
    .maybeSingle();
  return (data?.survey_closes_at as string | null) ?? null;
}

// Whether this person must take the survey proctored (camera + screen recording).
export async function getProctoring(ctx: Ctx): Promise<boolean> {
  if (!proctoringEnabled() || ctx.role !== "learner") return false;
  const { data } = await ctx.supabase
    .from("memberships")
    .select("proctored")
    .eq("user_id", ctx.user.id)
    .eq("organisation_id", ctx.org.id)
    .maybeSingle();
  return Boolean(data?.proctored);
}

import { createAdminClient } from "@/lib/supabase/admin";
import { retentionDays } from "@/lib/proctor";

// Deletes recordings older than the retention period. Schedule daily (see vercel.json).
// Protected by CRON_SECRET: Vercel Cron sends it as "Authorization: Bearer <secret>".
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return new Response("Unauthorized", { status: 401 });
  const cutoff = new Date(Date.now() - retentionDays() * 86400000).toISOString();
  const admin = createAdminClient();
  const { data } = await admin.from("proctor_recordings").select("id, path").lt("created_at", cutoff).limit(500);
  const rows = data ?? [];
  if (rows.length) {
    await admin.storage.from("proctoring").remove(rows.map((r) => r.path));
    await admin.from("proctor_recordings").delete().in("id", rows.map((r) => r.id));
  }
  return Response.json({ deleted: rows.length, olderThanDays: retentionDays() });
}

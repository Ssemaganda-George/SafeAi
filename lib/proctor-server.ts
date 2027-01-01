import type { SupabaseClient } from "@supabase/supabase-js";
import { LOCK_REASONS, type LockCode } from "./proctor";

// Locks an attempt and records why. Uses the service-role client: callers must have verified ownership.
export async function lockAttempt(
  admin: SupabaseClient,
  attempt: { id: string; user_id: string; organisation_id: string; locked: boolean; lock_count: number | null },
  code: LockCode,
  detail: Record<string, unknown> = {}
) {
  if (attempt.locked) return;
  const reason = LOCK_REASONS[code];
  await admin
    .from("attempts")
    .update({ locked: true, lock_code: code, lock_reason: reason, locked_at: new Date().toISOString(), lock_count: (attempt.lock_count ?? 0) + 1 })
    .eq("id", attempt.id)
    .eq("locked", false);
  await admin.from("proctor_events").insert({
    attempt_id: attempt.id,
    user_id: attempt.user_id,
    organisation_id: attempt.organisation_id,
    kind: "locked",
    detail: { code, reason, ...detail },
  });
}

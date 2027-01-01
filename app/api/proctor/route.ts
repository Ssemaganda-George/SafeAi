import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { CONSENT_VERSION, HEARTBEAT_MAX_AGE_MS, LOCK_REASONS, isLockCode } from "@/lib/proctor";
import { lockAttempt } from "@/lib/proctor-server";

const json = (body: Record<string, unknown>, status = 200) => NextResponse.json(body, { status });

// Keep client-supplied detail small and JSON-safe.
const cleanDetail = (d: unknown): Record<string, unknown> => {
  try {
    const s = JSON.stringify(d ?? {});
    return s.length <= 1500 && d && typeof d === "object" ? (d as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};

export async function POST(req: Request) {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return json({ ok: false }, 401);
  const body = await req.json().catch(() => null);
  if (!body || typeof body.attemptId !== "string" || typeof body.action !== "string") return json({ ok: false }, 400);

  // Ownership is verified here because this route uses the service-role client.
  const admin = createAdminClient();
  const { data: attempt } = await admin.from("attempts").select("*").eq("id", body.attemptId).single();
  if (!attempt || attempt.user_id !== auth.user.id || !attempt.proctored || attempt.status !== "in_progress") return json({ ok: false }, 403);

  const log = (kind: string, detail: Record<string, unknown> = {}) =>
    admin.from("proctor_events").insert({ attempt_id: attempt.id, user_id: attempt.user_id, organisation_id: attempt.organisation_id, kind, detail });
  const locked = () => json({ ok: true, locked: true, reason: attempt.lock_reason });

  switch (body.action) {
    case "status":
      return json({ ok: true, locked: attempt.locked, reason: attempt.lock_reason });

    case "consent":
      await log("consent", { version: CONSENT_VERSION });
      return json({ ok: true });

    case "start": {
      if (attempt.locked) return locked();
      const last = attempt.last_heartbeat ? new Date(attempt.last_heartbeat).getTime() : null;
      // Returning after the page was closed or the connection dropped for too long counts as an interruption.
      if (attempt.session_started_at && last !== null && Date.now() - last > HEARTBEAT_MAX_AGE_MS) {
        await lockAttempt(admin, attempt, "session_interrupted", { gapSeconds: Math.round((Date.now() - last) / 1000) });
        return json({ ok: false, locked: true, reason: LOCK_REASONS.session_interrupted });
      }
      await admin
        .from("attempts")
        .update({ last_heartbeat: new Date().toISOString(), session_started_at: attempt.session_started_at ?? new Date().toISOString() })
        .eq("id", attempt.id);
      await log("session_start");
      return json({ ok: true });
    }

    case "heartbeat": {
      if (attempt.locked) return locked();
      if (body.camera === false) { await lockAttempt(admin, attempt, "camera_off"); return json({ ok: true, locked: true, reason: LOCK_REASONS.camera_off }); }
      if (body.screen === false) { await lockAttempt(admin, attempt, "screen_share_stopped"); return json({ ok: true, locked: true, reason: LOCK_REASONS.screen_share_stopped }); }
      if (body.visible === false) { await lockAttempt(admin, attempt, "tab_hidden"); return json({ ok: true, locked: true, reason: LOCK_REASONS.tab_hidden }); }
      await admin.from("attempts").update({ last_heartbeat: new Date().toISOString() }).eq("id", attempt.id);
      return json({ ok: true, locked: false });
    }

    case "incident": {
      if (!isLockCode(body.code)) return json({ ok: false }, 400);
      await lockAttempt(admin, attempt, body.code, cleanDetail(body.detail));
      return json({ ok: true });
    }

    case "log": {
      if (!["detector_unavailable", "upload_failed"].includes(body.kind)) return json({ ok: false }, 400);
      await log(body.kind, cleanDetail(body.detail));
      return json({ ok: true });
    }

    case "upload": {
      const kind = body.kind as string;
      const seq = Number(body.seq);
      if (!["screen", "camera", "evidence"].includes(kind) || !Number.isInteger(seq) || seq < 0 || seq > 20000) return json({ ok: false }, 400);
      if (!attempt.session_started_at) return json({ ok: false }, 403);
      const ext = kind === "evidence" ? "jpg" : "webm";
      const path = `${attempt.organisation_id}/${attempt.id}/${kind}-${String(seq).padStart(5, "0")}.${ext}`;
      const { data, error } = await admin.storage.from("proctoring").createSignedUploadUrl(path, { upsert: true });
      if (error || !data) return json({ ok: false }, 500);
      await admin
        .from("proctor_recordings")
        .upsert({ attempt_id: attempt.id, user_id: attempt.user_id, organisation_id: attempt.organisation_id, kind, seq, path }, { onConflict: "attempt_id,path", ignoreDuplicates: true });
      return json({ ok: true, path: data.path, token: data.token });
    }

    default:
      return json({ ok: false }, 400);
  }
}

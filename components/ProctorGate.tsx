"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ObjectDetector } from "@mediapipe/tasks-vision";
import { createClient } from "@/lib/supabase/client";
import { CHUNK_MS, HEARTBEAT_INTERVAL_MS, LOCK_REASONS, MODEL_URL, isScreenshotShortcut, type LockCode } from "@/lib/proctor";

type Phase = "unsupported" | "consent" | "setup" | "running" | "locked";
type Api = { ok?: boolean; locked?: boolean; reason?: string | null; path?: string; token?: string };
type Kind = "screen" | "camera" | "evidence";
type Props = { attemptId: string; initialLocked: boolean; initialReason: string | null; retentionDays: number; children: React.ReactNode };

const MIME_TYPES = ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"];
const pickMime = () => (typeof MediaRecorder === "undefined" ? undefined : MIME_TYPES.find((t) => MediaRecorder.isTypeSupported(t)));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export default function ProctorGate({ attemptId, initialLocked, initialReason, retentionDays, children }: Props) {
  const [phase, setPhase] = useState<Phase>(initialLocked ? "locked" : "consent");
  const [reason, setReason] = useState<string | null>(initialReason);
  const [agreed, setAgreed] = useState(false);
  const [camReady, setCamReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);
  const [detectorOk, setDetectorOk] = useState(true);
  const [supabase] = useState(() => createClient());

  const cam = useRef<MediaStream | null>(null);
  const scr = useRef<MediaStream | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const recorders = useRef<MediaRecorder[]>([]);
  const detector = useRef<ObjectDetector | null>(null);
  const armed = useRef(false);
  const locking = useRef(false);
  const observedLocked = useRef(initialLocked);
  const seqs = useRef<Record<Kind, number>>({ screen: 0, camera: 0, evidence: 0 });

  const call = useCallback(
    async (body: Record<string, unknown>): Promise<Api | null> => {
      try {
        const res = await fetch("/api/proctor", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ attemptId, ...body }) });
        return (await res.json()) as Api;
      } catch {
        return null;
      }
    },
    [attemptId]
  );

  const upload = useCallback(
    async (kind: Kind, blob: Blob): Promise<string | null> => {
      const seq = seqs.current[kind]++;
      for (let i = 0; i < 3; i++) {
        const r = await call({ action: "upload", kind, seq });
        if (r?.ok && r.path && r.token) {
          const { error: upErr } = await supabase.storage.from("proctoring").uploadToSignedUrl(r.path, r.token, blob, { contentType: blob.type || "application/octet-stream" });
          if (!upErr) return r.path;
        }
        await sleep(1500 * (i + 1));
      }
      void call({ action: "log", kind: "upload_failed", detail: { kind, seq } });
      return null;
    },
    [call, supabase]
  );

  const stopAll = useCallback(() => {
    armed.current = false;
    recorders.current.forEach((r) => {
      try { if (r.state !== "inactive") r.stop(); } catch { /* already stopped */ }
    });
    recorders.current = [];
    [cam.current, scr.current].forEach((s) => s?.getTracks().forEach((t) => t.stop()));
    cam.current = null;
    scr.current = null;
  }, []);

  const captureEvidence = useCallback(async (): Promise<string | null> => {
    const v = videoRef.current;
    if (!v || v.readyState < 2 || !v.videoWidth) return null;
    const canvas = document.createElement("canvas");
    canvas.width = 320;
    canvas.height = Math.round(320 * (v.videoHeight / v.videoWidth));
    canvas.getContext("2d")?.drawImage(v, 0, 0, canvas.width, canvas.height);
    const blob: Blob | null = await new Promise((r) => canvas.toBlob(r, "image/jpeg", 0.6));
    return blob ? upload("evidence", blob) : null;
  }, [upload]);

  // Locks the session locally at once, then reports it to the server (with retries).
  const lock = useCallback(
    async (code: LockCode, detail: Record<string, unknown> = {}, withEvidence = false) => {
      if (!armed.current || locking.current) return;
      locking.current = true;
      let evidencePath: string | null = null;
      if (withEvidence) evidencePath = await Promise.race([captureEvidence(), sleep(3000).then(() => null)]);
      stopAll();
      setReason(LOCK_REASONS[code]);
      setPhase("locked");
      let sent = false;
      for (let i = 0; i < 3 && !sent; i++) {
        const r = await call({ action: "incident", code, detail: { ...detail, evidencePath } });
        sent = Boolean(r?.ok);
        if (!sent) await sleep(1000 * (i + 1));
      }
      observedLocked.current = sent;
      setOffline(!sent);
      locking.current = false;
    },
    [call, captureEvidence, stopAll]
  );
  const lockRef = useRef(lock);
  lockRef.current = lock;

  // Browser support check.
  useEffect(() => {
    const ok = Boolean(navigator.mediaDevices?.getDisplayMedia) && Boolean(navigator.mediaDevices?.getUserMedia) && Boolean(pickMime());
    if (!ok && !initialLocked) setPhase("unsupported");
  }, [initialLocked]);

  useEffect(() => () => stopAll(), [stopAll]);

  function attachCamera(stream: MediaStream) {
    cam.current = stream;
    if (videoRef.current) {
      videoRef.current.srcObject = stream;
      void videoRef.current.play().catch(() => undefined);
    }
  }

  async function agree() {
    setError(null);
    await call({ action: "consent" });
    setPhase("setup");
  }

  async function turnOnCamera() {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } }, audio: false });
      attachCamera(stream);
      setCamReady(true);
    } catch {
      setError("We could not access your camera. Allow camera access in your browser, then try again. The survey cannot continue without it.");
    }
  }

  async function shareScreen() {
    setError(null);
    let screen: MediaStream | null = null;
    try {
      const opts: any = { video: { displaySurface: "monitor" }, audio: false, selfBrowserSurface: "exclude", surfaceSwitching: "exclude", monitorTypeSurfaces: "include" };
      screen = await navigator.mediaDevices.getDisplayMedia(opts);
    } catch {
      setError("Screen sharing is required. Choose \"Entire screen\" and press Share.");
      return;
    }
    const surface = (screen.getVideoTracks()[0].getSettings() as MediaTrackSettings & { displaySurface?: string }).displaySurface;
    if (surface && surface !== "monitor") {
      screen.getTracks().forEach((t) => t.stop());
      setError("Please share your ENTIRE screen, not a single window or tab.");
      return;
    }
    const started = await call({ action: "start" });
    if (!started?.ok) {
      screen.getTracks().forEach((t) => t.stop());
      if (started?.locked) {
        observedLocked.current = true;
        setReason(started.reason ?? null);
        stopAll();
        setPhase("locked");
      } else {
        setError("We could not start the session. Check your connection and try again.");
      }
      return;
    }
    scr.current = screen;
    startRecorders();
    try {
      const { FilesetResolver, ObjectDetector: OD } = await import("@mediapipe/tasks-vision");
      const fileset = await FilesetResolver.forVisionTasks("/mediapipe/wasm");
      detector.current = await OD.createFromOptions(fileset, { baseOptions: { modelAssetPath: MODEL_URL }, scoreThreshold: 0.45, runningMode: "VIDEO", maxResults: 6 });
      setDetectorOk(true);
    } catch {
      detector.current = null;
      setDetectorOk(false);
      void call({ action: "log", kind: "detector_unavailable" });
    }
    locking.current = false;
    setPhase("running");
    window.setTimeout(() => { armed.current = true; }, 1500); // ignore the focus changes caused by the share dialog
  }

  function startRecorders() {
    const mimeType = pickMime();
    const pairs: [Kind, MediaStream | null, number][] = [["camera", cam.current, 250_000], ["screen", scr.current, 500_000]];
    for (const [kind, stream, bps] of pairs) {
      if (!stream || !mimeType) continue;
      const rec = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: bps });
      rec.ondataavailable = (e) => { if (e.data.size > 0) void upload(kind, e.data); };
      rec.start(CHUNK_MS);
      recorders.current.push(rec);
    }
  }

  // Watchers while the survey is running.
  useEffect(() => {
    if (phase !== "running") return;
    const camTrack = cam.current?.getVideoTracks()[0];
    const scrTrack = scr.current?.getVideoTracks()[0];
    const L = (code: LockCode, detail?: Record<string, unknown>, ev?: boolean) => void lockRef.current(code, detail, ev);

    const onVis = () => { if (document.hidden) L("tab_hidden"); };
    const onBlur = () => {
      window.setTimeout(() => { if (armed.current && !document.hasFocus()) L(document.hidden ? "tab_hidden" : "window_blur"); }, 400);
    };
    const onKey = (e: KeyboardEvent) => { if (armed.current && isScreenshotShortcut(e)) L("screenshot_attempt", { key: e.key, code: e.code }); };
    const onPrint = () => L("print_attempt");
    const onCamEnd = () => L("camera_off");
    const onScrEnd = () => L("screen_share_stopped");

    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("blur", onBlur);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("keyup", onKey, true);
    window.addEventListener("beforeprint", onPrint);
    camTrack?.addEventListener("ended", onCamEnd);
    scrTrack?.addEventListener("ended", onScrEnd);

    const beat = async () => {
      if (!armed.current) return;
      const camOk = !!camTrack && camTrack.readyState === "live" && camTrack.enabled && !camTrack.muted;
      const scrOk = !!scrTrack && scrTrack.readyState === "live";
      if (!camOk) return L("camera_off");
      if (!scrOk) return L("screen_share_stopped");
      const r = await call({ action: "heartbeat", visible: !document.hidden, camera: camOk, screen: scrOk });
      if (r?.locked) {
        stopAll();
        observedLocked.current = true;
        setReason(r.reason ?? null);
        setPhase("locked");
      }
    };
    const hb = window.setInterval(beat, HEARTBEAT_INTERVAL_MS);

    // Phone and extra-person checks, about every 1.5 seconds, on the learner's own device.
    let phoneHits = 0, manyHits = 0, noneHits = 0;
    const det = window.setInterval(() => {
      const d = detector.current, v = videoRef.current;
      if (!armed.current || !d || !v || v.readyState < 2) return;
      let labels: string[] = [];
      try {
        labels = d.detectForVideo(v, performance.now()).detections.map((x) => x.categories[0]?.categoryName ?? "");
      } catch { return; }
      const phones = labels.filter((l) => l === "cell phone").length;
      const people = labels.filter((l) => l === "person").length;
      phoneHits = phones > 0 ? phoneHits + 1 : 0;
      manyHits = people > 1 ? manyHits + 1 : 0;
      noneHits = people === 0 ? noneHits + 1 : 0;
      if (phoneHits >= 2) L("phone_detected", { checks: phoneHits }, true);
      else if (manyHits >= 3) L("multiple_people", { count: people }, true);
      else if (noneHits >= 6) L("no_person", { approxSeconds: Math.round(noneHits * 1.5) }, true);
    }, 1500);

    return () => {
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("keyup", onKey, true);
      window.removeEventListener("beforeprint", onPrint);
      camTrack?.removeEventListener("ended", onCamEnd);
      scrTrack?.removeEventListener("ended", onScrEnd);
      window.clearInterval(hb);
      window.clearInterval(det);
    };
  }, [phase, call, stopAll]);

  // While locked, wait for a manager to unlock. Only trust "unlocked" after the server confirmed the lock.
  useEffect(() => {
    if (phase !== "locked") return;
    const t = window.setInterval(async () => {
      const r = await call({ action: "status" });
      if (r?.locked) observedLocked.current = true;
      if (r && r.locked === false && observedLocked.current) {
        observedLocked.current = false;
        locking.current = false;
        setCamReady(false);
        setNotice("A manager unlocked your session. Turn your camera on and share your screen again to continue.");
        setPhase("setup");
      }
    }, 8000);
    return () => window.clearInterval(t);
  }, [phase, call]);

  const panel = (inner: React.ReactNode) => (
    <div className="mx-auto max-w-xl card space-y-4">{inner}</div>
  );

  return (
    <>
      <video
        ref={videoRef}
        muted
        playsInline
        autoPlay
        aria-label="Your camera preview"
        className={phase === "setup" || phase === "running" ? "fixed bottom-4 right-4 z-50 h-28 w-40 rounded-xl border-2 border-emerald-600 bg-black object-cover shadow-lg" : "hidden"}
      />
      {phase === "running" && (
        <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl bg-slate-900 px-4 py-2 text-sm text-white" role="status">
          <span><span className="mr-1 inline-block h-2 w-2 rounded-full bg-red-500" />Recording</span>
          <span>Camera on</span>
          <span>Screen shared</span>
          {!detectorOk && <span className="text-amber-300">Phone detection unavailable</span>}
          <span className="text-slate-300">Stay on this page. Leaving it locks the survey.</span>
        </div>
      )}

      {phase === "running" && children}

      {phase === "unsupported" && panel(
        <>
          <h2 className="text-lg font-semibold">Use a laptop or desktop computer</h2>
          <p className="muted">This survey needs camera access and screen sharing, which phones and some browsers do not support. Open this link on a laptop or desktop using the latest Chrome, Edge or Firefox.</p>
        </>
      )}

      {phase === "consent" && panel(
        <>
          <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">Before you start</p>
          <h2 className="text-lg font-semibold">This survey is recorded</h2>
          <ul className="list-disc space-y-1 pl-5 text-sm">
            <li>Your <b>camera and your entire screen</b> are recorded while you answer. Close personal windows and mute notifications first.</li>
            <li>Only your organisation&apos;s administrators and managers can view the recordings. They are deleted after {retentionDays} days.</li>
            <li>Your session <b>locks automatically</b> if you switch tab or window, turn off the camera or screen sharing, press a screenshot shortcut, or a phone or another person appears on camera.</li>
            <li>A manager reads the reason before unlocking you.</li>
            <li>Phone and extra-person detection runs on your own device. Only the recordings and one still image at the moment of a lock are uploaded.</li>
          </ul>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-1" />
            <span>I understand and agree to be recorded for this survey.</span>
          </label>
          <button className="btn" disabled={!agreed} onClick={agree}>Continue</button>
        </>
      )}

      {phase === "setup" && panel(
        <>
          <h2 className="text-lg font-semibold">Set up your session</h2>
          {notice && <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900">{notice}</p>}
          {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
          <ol className="space-y-4 text-sm">
            <li>
              <b>1. Turn on your camera.</b> {camReady ? <span className="text-emerald-700">Camera is on (preview at the bottom right).</span> : null}
              {!camReady && <div className="mt-2"><button className="btn" onClick={turnOnCamera}>Turn on camera</button></div>}
            </li>
            <li className={camReady ? "" : "opacity-50"}>
              <b>2. Share your entire screen.</b> Choose &quot;Entire screen&quot; and press Share.
              <div className="mt-2"><button className="btn" disabled={!camReady} onClick={shareScreen}>Share entire screen</button></div>
            </li>
          </ol>
        </>
      )}

      {phase === "locked" && panel(
        <>
          <h2 className="text-lg font-semibold text-red-700">Your session is locked</h2>
          <p className="text-sm"><b>Reason recorded:</b> {reason ?? "Session locked."}</p>
          {offline ? (
            <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">We could not reach the server to report this. Check your connection and tell your manager what happened.</p>
          ) : (
            <p className="muted">Your manager has been notified and will review the reason before unlocking you. Keep this page open. It updates by itself.</p>
          )}
        </>
      )}
    </>
  );
}

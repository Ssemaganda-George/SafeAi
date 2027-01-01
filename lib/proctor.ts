// Shared proctoring constants and rules (safe to import in the browser and on the server).

export const CONSENT_VERSION = "v1";
export const HEARTBEAT_INTERVAL_MS = 10_000;
export const HEARTBEAT_MAX_AGE_MS = 60_000; // a submission needs a heartbeat newer than this
export const CHUNK_MS = 20_000; // recording is uploaded in chunks of this length

// Object-detection model (runs locally in the browser; only the model file is downloaded).
export const MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite";

export const LOCK_REASONS = {
  tab_hidden: "Switched to another tab or minimised the browser window.",
  window_blur: "Moved focus away from the survey window.",
  camera_off: "The camera was turned off or stopped.",
  screen_share_stopped: "Screen sharing was stopped.",
  screenshot_attempt: "A screenshot shortcut was pressed.",
  print_attempt: "A print or save-as-PDF attempt was detected.",
  phone_detected: "A phone appeared in the camera view.",
  multiple_people: "More than one person appeared in the camera view.",
  no_person: "No one was visible in the camera view for several seconds.",
  heartbeat_lost: "The proctoring connection was lost or stopped reporting.",
  session_interrupted: "The session was interrupted (page closed, refreshed for too long, or connection lost).",
} as const;

export type LockCode = keyof typeof LOCK_REASONS;
export const isLockCode = (x: unknown): x is LockCode => typeof x === "string" && x in LOCK_REASONS;

export const proctoringEnabled = () => process.env.PROCTORING_ENABLED !== "false";
export const retentionDays = () => Number(process.env.PROCTOR_RETENTION_DAYS) || 30;

// Best-effort only: browsers cannot see OS-level screenshots. This catches the common shortcuts.
export function isScreenshotShortcut(e: { key: string; code?: string; metaKey: boolean; shiftKey: boolean; ctrlKey: boolean }): boolean {
  if (e.key === "PrintScreen" || e.code === "PrintScreen") return true;
  const codes = ["Digit3", "Digit4", "Digit5", "KeyS"];
  const keys = ["3", "4", "5", "#", "$", "%", "s"];
  // macOS Cmd+Shift+3/4/5 and Windows Win+Shift+S
  if (e.metaKey && e.shiftKey && ((e.code && codes.includes(e.code)) || keys.includes(e.key.toLowerCase()))) return true;
  // Firefox's built-in screenshot tool
  if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "s") return true;
  return false;
}

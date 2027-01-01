"use client";

import { useState } from "react";

// Downloads the uploaded chunks in order and plays them as one recording.
export default function RecordingPlayer({ label, urls }: { label: string; urls: string[] }) {
  const [src, setSrc] = useState<string | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "error">("idle");

  async function load() {
    setState("loading");
    try {
      const parts: Blob[] = [];
      for (const u of urls) {
        const res = await fetch(u);
        if (!res.ok) throw new Error("chunk");
        parts.push(await res.blob());
      }
      setSrc(URL.createObjectURL(new Blob(parts, { type: "video/webm" })));
      setState("idle");
    } catch {
      setState("error");
    }
  }

  return (
    <div>
      <p className="text-sm font-medium">{label} ({urls.length} part{urls.length === 1 ? "" : "s"})</p>
      {urls.length === 0 ? (
        <p className="muted mt-1">No recording uploaded.</p>
      ) : src ? (
        <video src={src} controls className="mt-2 w-full rounded-lg bg-black" />
      ) : (
        <button className="btn-ghost mt-2" onClick={load} disabled={state === "loading"}>
          {state === "loading" ? "Loading…" : state === "error" ? "Failed. Try again" : "Load recording"}
        </button>
      )}
    </div>
  );
}

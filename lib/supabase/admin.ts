import { createClient } from "@supabase/supabase-js";

// Service-role client: BYPASSES row-level security. Server-side only, and only for
// the few operations that must not be user-writable (scoring, certificates, answer keys).
// Always verify the caller's identity and ownership in code before using it.
export function createAdminClient() {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.");
  }
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

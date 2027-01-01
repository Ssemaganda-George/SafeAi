import { createClient } from "@supabase/supabase-js";

// Service-role client: BYPASSES row-level security. Server-side only, and only for
// the few operations that must not be user-writable (scoring, certificates, answer keys).
// Always verify the caller's identity and ownership in code before using it.
export function createAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL;
  const secretKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SECRET_KEY;
  if (!url || !secretKey) {
    throw new Error("Missing Supabase URL or server secret key. Set NEXT_PUBLIC_SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY or SUPABASE_URL/SUPABASE_SECRET_KEY.");
  }
  return createClient(url, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

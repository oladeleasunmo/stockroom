import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const rawUrl = import.meta.env.VITE_SUPABASE_URL;
const rawKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

function isValidSupabaseUrl(url: unknown): url is string {
  if (typeof url !== "string" || !url.trim()) return false;
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

function isValidSupabaseKey(key: unknown): key is string {
  return typeof key === "string" && key.trim().length > 0;
}

const configured = isValidSupabaseUrl(rawUrl) && isValidSupabaseKey(rawKey);

export const PASSWORD_RECOVERY_STORAGE_KEY = "stockroom-password-recovery-user";

let client: SupabaseClient | null = null;

if (configured) {
  try {
    client = createClient(rawUrl.trim(), rawKey.trim(), {
      auth: {
        flowType: "pkce",
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });

    // Capture PASSWORD_RECOVERY synchronously in case GoTrue emits it before React mounts.
    client.auth.onAuthStateChange((event, session) => {
      if (typeof globalThis.sessionStorage === "undefined") return;
      try {
        if (event === "PASSWORD_RECOVERY" && session?.user?.id) {
          globalThis.sessionStorage.setItem(PASSWORD_RECOVERY_STORAGE_KEY, session.user.id);
        } else if (event === "SIGNED_OUT") {
          globalThis.sessionStorage.removeItem(PASSWORD_RECOVERY_STORAGE_KEY);
        }
      } catch {
        // Ignore restricted browser storage errors.
      }
    });
  } catch {
    client = null;
  }
}

export const isSupabaseConfigured: boolean = configured && client !== null;

export const supabase: SupabaseClient | null = client;

export function getSupabaseClient(): SupabaseClient | null {
  return supabase;
}

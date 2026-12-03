import { useCallback, useEffect, useState } from "react";
import { getPageFromHash } from "@/lib/routes";
import type { Page } from "@/types/ui";

const AUTH_CALLBACK_PARAM_KEYS = [
  "access_token",
  "refresh_token",
  "expires_in",
  "token_type",
  "error",
  "error_code",
  "error_description",
  "accept-invite",
] as const;

const AUTH_CALLBACK_TYPES = new Set(["recovery", "signup", "magiclink", "invite", "email_change"]);

export function hasAuthCallbackHash(
  hash: string = typeof location !== "undefined" ? location.hash : "",
): boolean {
  if (!hash || hash.length <= 1) return false;
  const fragment = hash.startsWith("#") ? hash.slice(1) : hash;
  if (!fragment.includes("=")) return false;
  if (fragment.startsWith("accept-invite=")) {
    return true;
  }
  const params = new URLSearchParams(fragment);
  if (AUTH_CALLBACK_PARAM_KEYS.some((key) => params.has(key))) {
    return true;
  }
  const callbackType = params.get("type");
  return callbackType !== null && AUTH_CALLBACK_TYPES.has(callbackType);
}

export function useHashRoute(enabled = true) {
  const [page, setPageState] = useState<Page>(getPageFromHash);

  useEffect(() => {
    if (!enabled) return;
    const onHashChange = () => {
      if (hasAuthCallbackHash(location.hash)) return;
      setPageState(getPageFromHash());
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;
    if (hasAuthCallbackHash(location.hash)) return;
    const targetHash = `#${page}`;
    if (location.hash !== targetHash) {
      location.hash = targetHash;
    }
    window.scrollTo(0, 0);
  }, [enabled, page]);

  const setPage = useCallback((nextPage: Page) => {
    setPageState(nextPage);
    if (typeof location !== "undefined") {
      const targetHash = `#${nextPage}`;
      if (location.hash !== targetHash) {
        location.hash = targetHash;
      }
    }
  }, []);

  return [page, setPage] as const;
}

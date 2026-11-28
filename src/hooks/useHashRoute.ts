import { useEffect, useState } from "react";
import { getPageFromHash } from "@/lib/routes";
import type { Page } from "@/types/ui";

export function useHashRoute() {
  const [page, setPage] = useState<Page>(getPageFromHash);

  useEffect(() => {
    const onHashChange = () => {
      setPage(getPageFromHash());
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  useEffect(() => {
    const targetHash = `#${page}`;
    if (location.hash !== targetHash) {
      location.hash = targetHash;
    }
    window.scrollTo(0, 0);
  }, [page]);

  return [page, setPage] as const;
}

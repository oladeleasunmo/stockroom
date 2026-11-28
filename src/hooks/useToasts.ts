import { useCallback, useEffect, useRef, useState } from "react";
import type { NotifyFn, Toast, ToastTone } from "@/types/ui";

const TOAST_DURATION_MS = 3500;

export function useToasts() {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastSeqRef = useRef(0);
  const timersRef = useRef<Map<number, number>>(new Map());

  const dismissToast = useCallback((id: number) => {
    const timer = timersRef.current.get(id);
    if (timer !== undefined && typeof window !== "undefined") {
      window.clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const notify: NotifyFn = useCallback((message: string, tone: ToastTone = "success") => {
    toastSeqRef.current += 1;
    const id = Date.now() + toastSeqRef.current;
    setToasts((current) => [...current, { id, message, tone }]);
    if (typeof window !== "undefined") {
      const timer = window.setTimeout(() => {
        timersRef.current.delete(id);
        setToasts((current) => current.filter((toast) => toast.id !== id));
      }, TOAST_DURATION_MS);
      timersRef.current.set(id, timer);
    }
  }, []);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      if (typeof window !== "undefined") {
        timers.forEach((timer) => window.clearTimeout(timer));
      }
      timers.clear();
    };
  }, []);

  return { toasts, notify, dismissToast };
}

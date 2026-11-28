import { useCallback, useEffect, useRef, useState } from "react";

export function useDismissibleMenu<
  TTrigger extends HTMLElement = HTMLButtonElement,
  TContainer extends HTMLElement = HTMLDivElement,
>() {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<TContainer | null>(null);
  const triggerRef = useRef<TTrigger | null>(null);

  useEffect(() => {
    if (!open) return;

    const onMouseDown = (event: MouseEvent) => {
      if (
        containerRef.current &&
        event.target instanceof Node &&
        !containerRef.current.contains(event.target)
      ) {
        setOpen(false);
      }
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    window.addEventListener("mousedown", onMouseDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const toggle = useCallback(() => setOpen((current) => !current), []);
  const close = useCallback(() => setOpen(false), []);

  return {
    open,
    setOpen,
    toggle,
    close,
    containerRef,
    triggerRef,
  };
}

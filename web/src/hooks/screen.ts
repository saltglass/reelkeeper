import { useSyncExternalStore } from "react";

// Keep in step with --dock in index.css (Tailwind's lg breakpoint).
const query = "(max-width: 1023px)";
const media = () => (typeof window.matchMedia === "function" ? window.matchMedia(query) : null);

function subscribe(listener: () => void) {
  const mq = media();
  mq?.addEventListener("change", listener);
  return () => mq?.removeEventListener("change", listener);
}

/** Whether the window is too narrow for the side menu (phones, small tablets). */
export function useSmallScreen() {
  return useSyncExternalStore(
    subscribe,
    () => media()?.matches ?? false,
    () => false,
  );
}

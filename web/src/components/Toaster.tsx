import { Check, TriangleAlert } from "lucide-react";
import { useToasts } from "@/hooks/toast";
import { cn } from "@/lib/utils";

/** Shows the pop-up notices (hooks/toast.ts). The live region is always there so screen readers hear new ones. */
export function Toaster() {
  const toasts = useToasts();
  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed right-4 bottom-[calc(1rem+var(--dock))] left-4 z-[60] flex flex-col items-end gap-2 sm:right-6 sm:left-auto"
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          className={cn(
            "pointer-events-auto glass-pop flex max-w-[380px] items-center gap-2.5 rounded-xl py-3 pr-4 pl-3 text-sm",
            t.leaving ? "animate-toast-out" : "animate-toast-in",
          )}
        >
          <span
            className={cn(
              "grid size-7 flex-none place-items-center",
              t.kind === "problem" ? "text-warning" : "text-success",
            )}
          >
            {t.kind === "problem" ? (
              <TriangleAlert className="size-[15px]" aria-hidden="true" />
            ) : (
              <Check className="size-[15px]" strokeWidth={3} aria-hidden="true" />
            )}
          </span>
          <span className="min-w-0 break-words">{t.text}</span>
        </div>
      ))}
    </div>
  );
}

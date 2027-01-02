import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

/**
 * A row of exactly-one-of choices; the chosen one is raised out of
 * the well. Four or more wrap into two columns on a phone. Each choice
 * is a button with aria-pressed, in a labelled group. A choice may carry a
 * small badge ("Experimental").
 */
export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
  className,
}: {
  /** What the group chooses; read out by screen readers. */
  label: string;
  options: { value: T; label: string; badge?: string }[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
}) {
  // More than three choices don't fit one row on a phone: they wrap into
  // two columns there, and sit in one row from the sm breakpoint up.
  const wrap = options.length > 3;
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset's legend and border don't suit a row of buttons
    <div
      role="group"
      aria-label={label}
      className={cn(
        "inline-grid max-w-full gap-1 self-start rounded-lg border border-input bg-field p-1",
        wrap
          ? "grid-cols-2 sm:auto-cols-fr sm:grid-flow-col sm:grid-cols-none"
          : "auto-cols-fr grid-flow-col",
        className,
      )}
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
          className={cn(
            "inline-flex min-h-9 cursor-pointer flex-wrap items-center justify-center gap-x-2 rounded-md px-2 py-1 text-sm font-medium transition-colors duration-[calc(160ms*var(--m))] sm:px-4",
            o.value === value
              ? "bg-accent text-foreground ring-1 ring-input"
              : "text-foreground/80 hover:bg-muted hover:text-foreground",
          )}
        >
          {o.label}
          {o.badge && (
            <Badge variant="warning" className="px-1.5 py-0 text-xs">
              {o.badge}
            </Badge>
          )}
        </button>
      ))}
    </div>
  );
}

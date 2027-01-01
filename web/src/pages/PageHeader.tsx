import type { ReactNode } from "react";

/**
 * A page's title and one-line description, with optional buttons on the
 * right. The title shares its line with the shell's Jump to and account menu.
 */
export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-5">
      <h1 className="flex min-h-11 items-center text-[28px]/8 font-semibold tracking-[-0.02em] lg:text-[34px]/10">
        {title}
      </h1>
      {(description || actions) && (
        <div className="mt-1 flex flex-wrap items-center justify-between gap-4">
          <p className="max-w-[44rem] min-w-0 flex-[1_1_320px] text-[15px] text-foreground/90">
            {description}
          </p>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
      )}
    </div>
  );
}

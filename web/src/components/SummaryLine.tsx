import { Link } from "@tanstack/react-router";
import { Fragment } from "react";

/**
 * A page's few numbers as one line ("412 Movies · 10 On disk · 2
 * Downloading"), in place of a row of stat cards. An item with
 * `to` links to the page it counts. A number that isn't known yet shows as
 * a dash.
 */
export function SummaryLine({
  items,
}: {
  items: { label: string; n: number | undefined; to?: string }[];
}) {
  return (
    <dl className="mb-4 flex flex-wrap items-baseline gap-x-2.5 text-sm text-foreground/90">
      {items.map((x, i) => {
        const pair = (
          <>
            {/* The label comes first for screen readers; the number shows first. */}
            <dt className="order-2">{x.label}</dt>
            <dd className="order-1 text-lg font-semibold text-foreground">{x.n ?? "—"}</dd>
          </>
        );
        return (
          <Fragment key={x.label}>
            {i > 0 && (
              <span aria-hidden="true" className="select-none">
                ·
              </span>
            )}
            {x.to ? (
              <div>
                <Link
                  to={x.to}
                  className="flex min-h-11 items-baseline gap-1.5 pt-3 hover:text-foreground"
                >
                  {pair}
                </Link>
              </div>
            ) : (
              <div className="flex min-h-11 items-baseline gap-1.5 pt-3">{pair}</div>
            )}
          </Fragment>
        );
      })}
    </dl>
  );
}

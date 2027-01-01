import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { CircleAlert, Film, LayoutGrid, List, Plus, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { DevelopImg } from "@/components/DevelopImg";
import { PosterCaption, PosterName, usePosterTitles } from "@/components/PosterTitle";
import { QualityLabel } from "@/components/QualityLabel";
import { SummaryLine } from "@/components/SummaryLine";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useInBatches } from "@/hooks/batches";
import { queueQuery } from "@/hooks/downloads";
import {
  type MovieSummary,
  moviesQuery,
  profilesQuery,
  reviewQuery,
  rootsQuery,
} from "@/hooks/library";
import { NearItem, NearScreen } from "@/hooks/nearScreen";
import { labelSettingsQuery } from "@/hooks/settings";
import { defaultLabelParts, formatBytes, versionLabel } from "@/lib/format";
import { tmdbImage } from "@/lib/images";
import { cn } from "@/lib/utils";
import { PosterCheck, type Selection, SelectionBar, useSelection } from "../library/BulkEdit";
import { PageHeader } from "../PageHeader";
import { AddMovieDialog } from "./AddMovieDialog";

type Sort = "title" | "year" | "added" | "size";
type Filter =
  "all" | "downloading" | "missing" | "nofile" | "monitored" | "dupes" | `profile:${number}`;

const sortLabels: Record<Sort, string> = {
  title: "Title",
  year: "Year (newest first)",
  added: "Date added (newest first)",
  size: "Size (largest first)",
};

function read<T extends string>(key: string, fallback: T): T {
  try {
    return (localStorage.getItem(key) as T | null) ?? fallback;
  } catch {
    return fallback;
  }
}
function save(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Not remembered; harmless.
  }
}

const totalSize = (m: MovieSummary) => m.versions.reduce((n, v) => n + v.size, 0);

export function MoviesPage() {
  const movies = useQuery(moviesQuery);
  const roots = useQuery(rootsQuery);
  const profiles = useQuery(profilesQuery);
  const review = useQuery(reviewQuery);
  const queue = useQuery(queueQuery);
  const [q, setQ] = useState("");
  const [sort, setSortState] = useState<Sort>(() => read("reelkeeper-movies-sort", "title"));
  const [filter, setFilterState] = useState<Filter>(() => read("reelkeeper-movies-filter", "all"));
  const [view, setViewState] = useState<"posters" | "table">(() =>
    read("reelkeeper-movies-view", "posters"),
  );
  const [adding, setAdding] = useState(false);
  const sel = useSelection();
  const { deleted, kept } = useSearch({ from: "/app/movies" });
  const navigate = useNavigate();

  const setSort = (s: Sort) => {
    setSortState(s);
    save("reelkeeper-movies-sort", s);
  };
  const setFilter = (f: Filter) => {
    setFilterState(f);
    save("reelkeeper-movies-filter", f);
  };
  const setView = (v: "posters" | "table") => {
    setViewState(v);
    save("reelkeeper-movies-view", v);
  };

  // Movie id -> download progress (0 to 1) for movies the queue says are downloading.
  const downloading = useMemo(() => {
    const map = new Map<number, number>();
    for (const item of queue.data?.items ?? []) {
      if (item.status !== "downloading" || !item.movie) continue;
      const p = item.torrent?.progress ?? 0;
      map.set(item.movie.id, Math.max(map.get(item.movie.id) ?? 0, p));
    }
    return map;
  }, [queue.data]);

  const shown = useMemo(() => {
    const list = movies.data ?? [];
    const needle = q.trim().toLowerCase();
    const filtered = list.filter((m) => {
      if (needle && !`${m.title} ${m.year}`.toLowerCase().includes(needle)) return false;
      switch (filter) {
        case "all":
          return true;
        case "missing":
          return m.versions.some((v) => v.missing > 0);
        case "nofile":
          return m.versions.some((v) => v.files === 0);
        case "downloading":
          return downloading.has(m.id);
        case "monitored":
          return m.versions.some((v) => v.monitored);
        case "dupes":
          return m.versions.some((v) => v.files > 1);
        default: {
          const id = Number(filter.split(":")[1]);
          return m.versions.some((v) => v.profileId === id);
        }
      }
    });
    const sorted = [...filtered];
    switch (sort) {
      case "title":
        sorted.sort((a, b) => a.sortTitle.localeCompare(b.sortTitle) || a.year - b.year);
        break;
      case "year":
        sorted.sort((a, b) => b.year - a.year || a.sortTitle.localeCompare(b.sortTitle));
        break;
      case "added":
        sorted.sort((a, b) => b.addedAt.localeCompare(a.addedAt));
        break;
      case "size":
        sorted.sort((a, b) => totalSize(b) - totalSize(a));
        break;
    }
    return sorted;
  }, [movies.data, q, sort, filter, downloading]);
  const batches = useInBatches(shown, `${q}|${sort}|${filter}|${view}`);

  if (movies.error)
    return <Alert variant="error">Couldn't load movies: {movies.error.message}</Alert>;

  const noRoots = roots.data && roots.data.length === 0;
  // Series folders to review are counted on the Series page. Items without a type are movies.
  const reviewCount = review.data?.filter((r) => r.mediaType !== "series").length ?? 0;
  const all = movies.data ?? [];
  const onDisk = all.filter((m) => m.versions.some((v) => v.files > 0)).length;
  const wanted = all.filter((m) => m.versions.some((v) => v.monitored && v.files === 0)).length;
  const counts = {
    all: all.length,
    downloading: all.filter((m) => downloading.has(m.id)).length,
    monitored: all.filter((m) => m.versions.some((v) => v.monitored)).length,
    missing: all.filter((m) => m.versions.some((v) => v.missing > 0)).length,
    nofile: all.filter((m) => m.versions.some((v) => v.files === 0)).length,
  };
  const chips: { value: Filter; label: string; n: number }[] = [
    { value: "all", label: "All", n: counts.all },
    { value: "downloading", label: "Downloading", n: counts.downloading },
    { value: "monitored", label: "Monitored", n: counts.monitored },
    { value: "missing", label: "Files missing", n: counts.missing },
    { value: "nofile", label: "Not on disk yet", n: counts.nofile },
  ];
  const isChip = chips.some((c) => c.value === filter);
  const stats: [string, number][] = [
    ["Movies", all.length],
    ["On disk", onDisk],
    ["Downloading", counts.downloading],
    ["Wanted", wanted],
  ];

  return (
    <div>
      <PageHeader
        title="Movies"
        description="Everything Reelkeeper keeps and watches for."
        actions={
          <Button onClick={() => setAdding(true)}>
            <Plus /> Add movie
          </Button>
        }
      />

      <div className="space-y-4">
        {deleted && (
          <Alert variant="success" role="status">
            <p className="flex-1">
              Deleted {deleted}.{" "}
              {kept
                ? "Its files were left where they are, and scans will skip its folder. You can undo that under Settings → Media Folders."
                : "Its files were deleted too."}
            </p>
            <button
              type="button"
              className="underline"
              onClick={() => navigate({ to: "/movies", search: {}, replace: true })}
            >
              Dismiss
            </button>
          </Alert>
        )}
        {noRoots && (
          <Alert variant="info">
            <p>
              Reelkeeper doesn't know where your movies are yet.{" "}
              <Link to="/settings/media" className="font-medium text-link underline">
                Add a media folder
              </Link>{" "}
              and it will find and identify them.
            </p>
          </Alert>
        )}
        {reviewCount > 0 && (
          <Alert variant="warning">
            <p>
              {reviewCount === 1 ? "1 folder needs" : `${reviewCount} folders need`} your help:
              Reelkeeper isn't sure which movie {reviewCount === 1 ? "it is" : "they are"}.{" "}
              <Link to="/review" className="font-medium text-link underline">
                Review now
              </Link>
            </p>
          </Alert>
        )}
      </div>

      <SummaryLine items={stats.map(([label, n]) => ({ label, n: movies.data ? n : undefined }))} />

      <div className="mb-5 flex flex-wrap items-center gap-2.5">
        <div className="relative min-w-60 flex-[1_1_260px]">
          <Search className="pointer-events-none absolute top-3 left-3 size-4 text-muted-foreground" />
          <Input
            type="search"
            aria-label="Search movies"
            placeholder="Search title or year"
            className="pl-9"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <select
          aria-label="Sort by"
          className={selectClass}
          value={sort}
          onChange={(e) => setSort(e.target.value as Sort)}
        >
          {Object.entries(sortLabels).map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </select>
        <div className="flex gap-1.5">
          <Button
            variant="tile"
            size="icon"
            aria-label="Poster view"
            aria-pressed={view === "posters"}
            onClick={() => setView("posters")}
          >
            <LayoutGrid />
          </Button>
          <Button
            variant="tile"
            size="icon"
            aria-label="Table view"
            aria-pressed={view === "table"}
            onClick={() => setView("table")}
          >
            <List />
          </Button>
        </div>
        <Button
          variant="outline"
          aria-pressed={sel.selecting}
          onClick={sel.selecting ? sel.stop : sel.start}
        >
          {sel.selecting ? "Done" : "Select"}
        </Button>
      </div>
      <div className="mb-6 flex flex-wrap items-center gap-2">
        {/* biome-ignore lint/a11y/useSemanticElements: a fieldset would add a border and legend */}
        <div role="group" aria-label="Filter movies" className="flex flex-wrap gap-2">
          {chips.map((c) => (
            <button
              key={c.value}
              type="button"
              aria-pressed={filter === c.value}
              onClick={() => setFilter(c.value)}
              className={cn(
                "inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border px-3.5 text-sm font-semibold transition-colors duration-[calc(160ms*var(--m))]",
                filter === c.value
                  ? "border-ring/60 bg-accent text-accent-foreground"
                  : "border-input bg-muted hover:bg-accent",
              )}
            >
              {c.label}
              <span
                className={cn(
                  "text-xs tabular-nums",
                  filter === c.value ? "text-accent-foreground" : "text-muted-foreground",
                )}
              >
                {c.n}
              </span>
            </button>
          ))}
        </div>
        <select
          aria-label="More filters"
          className={selectClass}
          value={isChip ? "" : filter}
          onChange={(e) => setFilter((e.target.value || "all") as Filter)}
        >
          <option value="">More filters…</option>
          <option value="dupes">More than one copy</option>
          {profiles.data
            ?.filter((p) => p.appliesTo !== "series")
            .map((p) => (
              <option key={p.id} value={`profile:${p.id}`}>
                {p.name} versions
              </option>
            ))}
        </select>
      </div>

      {movies.isLoading ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : shown.length === 0 ? (
        <div className="flex flex-col items-center gap-2 px-6 py-14 text-center text-muted-foreground">
          <Film className="size-10" />
          <p>{all.length === 0 ? "No movies yet." : "No movies match."}</p>
        </div>
      ) : view === "posters" ? (
        <PosterGrid movies={batches.visible} downloading={downloading} sel={sel} />
      ) : (
        <MovieTable movies={batches.visible} downloading={downloading} sel={sel} />
      )}
      {batches.more}
      <SelectionBar kind="movie" sel={sel} shown={shown} />
      <p className="mt-6 text-sm text-muted-foreground">
        {shown.length} of {all.length} movies
      </p>

      <AddMovieDialog open={adding} onOpenChange={setAdding} />
    </div>
  );
}

const posterTile = "poster";

const selectClass =
  "min-h-11 rounded-lg border border-input bg-field px-3 text-sm focus:border-ring";

/** Each version's label. In the poster grid the ones with files sit on the
 * poster ("onDisk") and the others under it ("absent"). */
function VersionBadges({ m, only }: { m: MovieSummary; only?: "onDisk" | "absent" }) {
  // What labels show is chosen in Settings → General. Until that loads,
  // nothing is shown (rather than briefly the wrong thing); if it can't
  // load, the defaults are used.
  const labels = useQuery(labelSettingsQuery);
  const parts = labels.data?.parts ?? (labels.isError ? defaultLabelParts : undefined);
  if (!parts) return null;
  const versions = m.versions.filter(
    (v) => !only || (only === "absent") === (v.files === 0 && v.missing === 0),
  );
  if (versions.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      {versions.map((v) => {
        const pieces =
          v.files === 0
            ? [parts.includes("profile") ? v.profileName : "", "not on disk"].filter(Boolean)
            : versionLabel(v, parts);
        // Nothing chosen and nothing wrong: no label at all.
        if (pieces.length === 0 && v.missing === 0) return null;
        return (
          <QualityLabel
            key={v.id}
            variant={v.missing > 0 ? "warning" : "neutral"}
            title={v.missing > 0 ? `${v.missing} file(s) missing` : undefined}
          >
            {v.missing > 0 && <CircleAlert className="size-3" />}
            {pieces.length > 0 ? (
              pieces.join(" · ")
            ) : (
              <span className="sr-only">Files missing</span>
            )}
          </QualityLabel>
        );
      })}
    </div>
  );
}

type Status = { label: string; tone: "ok" | "warn" | "live" | "idle" };

/** The one-word state shown on a poster. */
function statusOf(m: MovieSummary, progress: number | undefined): Status {
  if (progress !== undefined)
    return { label: `Downloading ${Math.round(progress * 100)}%`, tone: "live" };
  if (m.versions.some((v) => v.missing > 0)) return { label: "Files missing", tone: "warn" };
  if (m.versions.length > 0 && m.versions.every((v) => v.files > 0))
    return { label: "On disk", tone: "ok" };
  if (m.versions.some((v) => v.files > 0)) return { label: "Partly on disk", tone: "ok" };
  return m.versions.some((v) => v.monitored)
    ? { label: "Wanted", tone: "idle" }
    : { label: "Not on disk", tone: "idle" };
}

const toneColor: Record<Status["tone"], string> = {
  ok: "text-success",
  warn: "text-warning",
  live: "text-downloading",
  idle: "text-muted-foreground",
};

function PosterGrid({
  movies,
  downloading,
  sel,
}: {
  movies: MovieSummary[];
  downloading: Map<number, number>;
  sel: Selection;
}) {
  const titles = usePosterTitles();
  return (
    <NearScreen>
      <ul className="glass glass-long grid grid-cols-[repeat(auto-fill,minmax(130px,1fr))] gap-x-3.5 gap-y-5 p-4 sm:grid-cols-[repeat(auto-fill,minmax(168px,1fr))] sm:gap-x-[18px] sm:gap-y-6 sm:p-[22px]">
        {movies.map((m) => {
          const progress = downloading.get(m.id);
          const status = statusOf(m, progress);
          // Wanted titles are not on disk yet: their artwork is greyed out.
          const unexposed = status.tone === "idle";
          return (
            <NearItem key={m.id} className="poster-item animate-rise flex flex-col gap-2.5">
              {(near) => {
                const body = (
                  <>
                    {m.posterPath
                      ? near && (
                          <DevelopImg
                            src={tmdbImage(m.posterPath, "w342")}
                            alt=""
                            className="absolute inset-0 size-full object-cover"
                          />
                        )
                      : null}
                    <PosterName title={m.title} year={m.year} onTile={!titles && !m.posterPath} />
                    {progress !== undefined && (
                      <span
                        role="progressbar"
                        aria-label={`${m.title} download`}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={Math.round(progress * 100)}
                        className="absolute inset-x-3 bottom-3 h-2 overflow-hidden rounded-full bg-black/70"
                      >
                        <i
                          className="block h-full rounded-full bg-linear-to-r from-[#4f8fd2] to-[#9ac8fa]"
                          style={{ width: `${Math.round(progress * 100)}%` }}
                        />
                      </span>
                    )}
                  </>
                );
                return (
                  <>
                    <div className="relative">
                      {sel.selecting ? (
                        <button
                          type="button"
                          aria-pressed={sel.selected.has(m.id)}
                          aria-label={`${m.title} (${m.year})`}
                          onClick={() => sel.toggle(m.id)}
                          data-selected={sel.selected.has(m.id)}
                          className={cn(
                            posterTile,
                            "w-full cursor-pointer text-left",
                            unexposed && "unexposed",
                          )}
                        >
                          {body}
                          <PosterCheck checked={sel.selected.has(m.id)} />
                        </button>
                      ) : (
                        <Link
                          to="/movies/$id"
                          params={{ id: String(m.id) }}
                          className={cn(posterTile, unexposed && "unexposed")}
                        >
                          {body}
                        </Link>
                      )}
                      <div className={cn("poster-tags", progress !== undefined && "bottom-7")}>
                        <VersionBadges m={m} only="onDisk" />
                      </div>
                    </div>
                    <div>
                      {titles && <PosterCaption to="/movies/$id" id={m.id} title={m.title} />}
                      <p className={cn("truncate text-[13px] font-medium", toneColor[status.tone])}>
                        <span className="text-muted-foreground">{m.year || "—"} ·</span>{" "}
                        {progress !== undefined ? `${Math.round(progress * 100)}%` : status.label}
                      </p>
                    </div>
                    <VersionBadges m={m} only="absent" />
                  </>
                );
              }}
            </NearItem>
          );
        })}
      </ul>
    </NearScreen>
  );
}

function MovieTable({
  movies,
  downloading,
  sel,
}: {
  movies: MovieSummary[];
  downloading: Map<number, number>;
  sel: Selection;
}) {
  return (
    <div className="glass glass-long overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="border-b text-left text-[13px] text-muted-foreground">
          <tr>
            {sel.selecting && (
              <th className="w-10 px-3 py-2">
                <span className="sr-only">Selected</span>
              </th>
            )}
            <th className="px-4 py-3 font-medium">Title</th>
            <th className="px-4 py-3 font-medium">Year</th>
            <th className="px-4 py-3 font-medium">Versions</th>
            <th className="hidden px-4 py-3 text-right font-medium sm:table-cell">Size</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {movies.map((m) => (
            <tr
              key={m.id}
              className={cn(
                "hover:bg-muted/50",
                sel.selecting && sel.selected.has(m.id) && "row-selected",
              )}
            >
              {sel.selecting && (
                <td className="px-4 py-3">
                  <input
                    type="checkbox"
                    className="size-4"
                    aria-label={`${m.title} (${m.year})`}
                    checked={sel.selected.has(m.id)}
                    onChange={() => sel.toggle(m.id)}
                  />
                </td>
              )}
              <td className="px-4 py-3">
                <Link
                  to="/movies/$id"
                  params={{ id: String(m.id) }}
                  className="text-[15px] font-semibold hover:underline"
                >
                  {m.title}
                </Link>
                {downloading.has(m.id) && (
                  <Badge variant="info" className="ml-2">
                    Downloading {Math.round((downloading.get(m.id) ?? 0) * 100)}%
                  </Badge>
                )}
              </td>
              <td className="px-4 py-3 text-muted-foreground">{m.year || "—"}</td>
              <td className="px-4 py-3">
                <VersionBadges m={m} />
              </td>
              <td className="hidden px-4 py-3 text-right whitespace-nowrap text-muted-foreground sm:table-cell">
                {totalSize(m) > 0 ? formatBytes(totalSize(m)) : "—"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

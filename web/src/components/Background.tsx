import { useQuery } from "@tanstack/react-query";
import { useRouterState } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useAuthState } from "@/hooks/auth";
import { movieQuery, moviesQuery, seriesListQuery, seriesQuery } from "@/hooks/library";
import { type BackgroundId, useAppearance } from "@/hooks/theme";
import { tmdbImage } from "@/lib/images";

/**
 * The still picture behind every page (Settings → General → Appearance).
 * Nothing here moves: animation behind the whole window kept the processor
 * busy and was distracting. High contrast has no picture.
 */
export function Background() {
  const { appearance, resolved } = useAppearance();
  if (resolved === "contrast") return null;
  return (
    <div
      aria-hidden="true"
      className="scene pointer-events-none fixed inset-0 -z-10 overflow-hidden"
    >
      <Scene id={appearance.background} />
    </div>
  );
}

function Scene({ id }: { id: BackgroundId }): ReactNode {
  switch (id) {
    case "amber":
      return <Glow colours={["#c9761f", "#7d2f16", "#2b4a66"]} />;
    case "violet":
      return <Glow colours={["#7440e8", "#0f93ab", "#3a3aa8"]} />;
    case "artwork":
      return <ArtworkGlow />;
    case "wall":
      return <PosterWall />;
    case "still":
      return <FilmStill />;
    case "lights":
      return <Lights />;
    case "reel":
      return <Reel />;
    default:
      return <Beam />;
  }
}

/** A fixed "random" number from 0 to 1, the same on every visit. */
function rnd(n: number) {
  const x = Math.sin(n * 127.1) * 43758.5453;
  return x - Math.floor(x);
}

const dust = Array.from({ length: 90 }, (_, i) => {
  const d = 0.12 + rnd(i + 1) * 0.85;
  const u = rnd(i + 200);
  return {
    x: 1620 - d * 1820 * (0.72 + 0.28 * u),
    y: d * (300 + u * 800),
    r: 0.7 + rnd(i + 400) * 2,
    o: 0.25 + rnd(i + 600) * 0.55,
  };
});

/** A projector's beam from the top right corner, with dust in it. */
function Beam() {
  return (
    <svg
      viewBox="0 0 1600 1000"
      preserveAspectRatio="xMaxYMin slice"
      className="scene-beam"
      aria-hidden="true"
    >
      <defs>
        <radialGradient
          id="beam-light"
          gradientUnits="userSpaceOnUse"
          cx="1620"
          cy="-30"
          r="1750"
          className="beam-light"
        >
          <stop />
          <stop offset=".25" />
          <stop offset="1" />
        </radialGradient>
        <filter id="beam-soft">
          <feGaussianBlur stdDeviation="16" />
        </filter>
      </defs>
      <g fill="url(#beam-light)" filter="url(#beam-soft)">
        <path opacity=".6" d="M1620-40L-200 260L-200 1150L500 1150Z" />
        <path opacity=".5" d="M1620-40L-200 470L-200 800Z" />
        <path opacity=".45" d="M1620-40L-100 1010L230 1150Z" />
      </g>
      <g className="beam-dust">
        {dust.map((s) => (
          <circle key={`${s.x}-${s.y}`} cx={s.x} cy={s.y} r={s.r} opacity={s.o} />
        ))}
      </g>
    </svg>
  );
}

const lightColours = ["#f0a04b", "#ffd08a", "#e2603c", "#4fb3c8", "#86a8ff"];
const lights = Array.from({ length: 46 }, (_, i) => ({
  x: rnd(i + 1) * 1600,
  y: 180 + rnd(i + 150) * 820,
  r: 22 + rnd(i + 70) * 62,
  o: 0.16 + rnd(i + 300) * 0.36,
  c: lightColours[Math.floor(rnd(i + 9) * lightColours.length)],
}));

/** City lights, out of focus. */
function Lights() {
  return (
    <svg viewBox="0 0 1600 1000" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      {lights.map((l) => (
        <circle
          key={`${l.x}-${l.y}`}
          cx={l.x}
          cy={l.y}
          r={l.r}
          fill={l.c}
          fillOpacity={l.o}
          stroke={l.c}
          strokeOpacity={l.o + 0.2}
          strokeWidth="2"
        />
      ))}
    </svg>
  );
}

const spokes = [0, 1, 2, 3, 4].map((i) => i * Math.PI * 0.4 - 0.5);

/** A film reel drawn in thin lines, its film running off to the left. */
function Reel() {
  const ring = (r: number, width = 2) => (
    <circle key={r} cx="1230" cy="560" r={r} strokeWidth={width} />
  );
  return (
    <svg
      viewBox="0 0 1600 1000"
      preserveAspectRatio="xMaxYMid slice"
      className="scene-reel"
      aria-hidden="true"
    >
      <defs>
        <radialGradient
          id="reel-glow"
          gradientUnits="userSpaceOnUse"
          cx="1230"
          cy="560"
          r="900"
          className="reel-glow"
        >
          <stop stopOpacity=".34" />
          <stop offset="1" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="1600" height="1000" fill="url(#reel-glow)" />
      <g fill="none" className="reel-lines">
        {ring(620, 4)}
        {ring(590)}
        {ring(150, 3)}
        {ring(46, 4)}
        {spokes.map((t) => (
          <circle
            key={t}
            cx={1230 + Math.cos(t) * 365}
            cy={560 + Math.sin(t) * 365}
            r="158"
            strokeWidth="3"
          />
        ))}
        {[660, 676, 692, 708, 724, 740].map((r) => ring(r, 1))}
        <path strokeWidth="4" d="M1230 1300H-50M1230 1180H-50" />
      </g>
    </svg>
  );
}

// Where the three soft patches of a glow sit.
const spots = [
  "-top-[26vh] -right-[8vw] h-[82vh] w-[64vw]",
  "-bottom-[28vh] -left-[14vw] h-[84vh] w-[60vw]",
  "top-[38vh] left-[30vw] h-[60vh] w-[44vw]",
];

function Glow({ colours, pictures }: { colours?: string[]; pictures?: string[] }) {
  return spots.map((spot, i) => (
    <i
      key={spot}
      className={`scene-glow absolute ${spot}`}
      style={
        pictures
          ? { backgroundImage: `url("${pictures[i % pictures.length]}")` }
          : { background: colours?.[i], opacity: 0.72 }
      }
    />
  ));
}

/**
 * The titles whose artwork to use here: a movie's or show's own page uses that
 * one, every other page a fixed few from the library.
 */
function useTitles() {
  const { data: auth } = useAuthState();
  const on = Boolean(auth?.authenticated);
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const movies = useQuery({ ...moviesQuery, staleTime: 60_000, enabled: on });
  const series = useQuery({ ...seriesListQuery, staleTime: 60_000, enabled: on });
  const all = [
    ...(movies.data ?? []).map((m) => ({ kind: "movies", id: m.id, poster: m.posterPath })),
    ...(series.data ?? []).map((s) => ({ kind: "series", id: s.id, poster: s.posterPath })),
  ].filter((t) => t.poster);
  const [, kind, id] = /^\/(movies|series)\/(\d+)/.exec(pathname) ?? [];
  const here = all.find((t) => t.kind === kind && String(t.id) === id);
  if (here) return { loading: false, here, titles: [here] };
  // Spread over the library, and different from one page to the next.
  const seed = [...pathname].reduce((n, c) => n + c.charCodeAt(0), 0);
  const titles = Array.from(
    { length: Math.min(all.length, 15) },
    (_, i) => all[(seed + Math.floor((i * all.length) / Math.min(all.length, 15))) % all.length],
  ).filter((t) => t !== undefined);
  return { loading: on && (movies.isPending || series.isPending), here: undefined, titles };
}

const url = (path: string, size: Parameters<typeof tmdbImage>[1]) => tmdbImage(path, size) ?? "";

// Each of these shows the beam when there's no artwork: signed out, or an
// empty library.

function ArtworkGlow() {
  const { titles, loading } = useTitles();
  if (titles.length === 0) return loading ? null : <Beam />;
  return <Glow pictures={titles.slice(0, 3).map((t) => url(t.poster, "w185"))} />;
}

function PosterWall() {
  const { titles, loading } = useTitles();
  if (titles.length === 0) return loading ? null : <Beam />;
  return (
    <>
      <div className="scene-wall">
        {Array.from({ length: 45 }, (_, i) => {
          const t = titles[(i * 2 + Math.floor(i / 9)) % titles.length];
          return (
            <b
              // biome-ignore lint/suspicious/noArrayIndexKey: a fixed pattern that never reorders
              key={i}
              style={{ backgroundImage: t && `url("${url(t.poster, "w185")}")` }}
            />
          );
        })}
      </div>
      <div className="scene-shade" />
    </>
  );
}

function FilmStill() {
  const { titles, loading } = useTitles();
  const title = titles[0];
  // The lists don't carry the wide pictures, so look up the one title's own.
  const movie = useQuery({
    ...movieQuery(title?.id ?? 0),
    enabled: title?.kind === "movies",
    staleTime: 600_000,
  });
  const show = useQuery({
    ...seriesQuery(title?.id ?? 0),
    enabled: title?.kind === "series",
    staleTime: 600_000,
  });
  if (!title) return loading ? null : <Beam />;
  const detail = title.kind === "movies" ? movie : show;
  if (detail.isPending) return null;
  const picture = detail.data?.backdropPath || title.poster;
  return (
    <>
      <div className="scene-still" style={{ backgroundImage: `url("${url(picture, "w1280")}")` }} />
      <div className="scene-shade scene-shade-still" />
    </>
  );
}

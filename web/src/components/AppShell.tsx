import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, Outlet, useNavigate, useRouterState } from "@tanstack/react-router";
import {
  Activity,
  Ban,
  Bell,
  DatabaseBackup,
  Download,
  Eraser,
  Film,
  FolderOpen,
  History,
  House,
  KeyRound,
  Layers,
  Link2,
  ListChecks,
  ListOrdered,
  ListTodo,
  LogOut,
  Menu,
  MonitorPlay,
  Moon,
  Palette,
  Radar,
  Search,
  Settings2,
  ShieldCheck,
  Sprout,
  Sun,
  Tv,
} from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { api, unwrap } from "@/api/client";
import { ChangePasswordDialog } from "@/components/ChangePasswordDialog";
import { JumpTo } from "@/components/JumpTo";
import { Logo } from "@/components/Logo";
import { Toaster } from "@/components/Toaster";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { VpnIndicator } from "@/components/VpnIndicator";
import { useAuthState } from "@/hooks/auth";
import { queueQuery } from "@/hooks/downloads";
import { useLiveEvents } from "@/hooks/events";
import { moviesQuery, seriesListQuery } from "@/hooks/library";
import { useSmallScreen } from "@/hooks/screen";
import { generalSettingsQuery } from "@/hooks/settings";
import { themes, useAppearance } from "@/hooks/theme";
import { missingTotal, wantedCountsQuery } from "@/hooks/wanted";
import { cn, urlBase } from "@/lib/utils";

type NavItem = {
  to: string;
  label: string;
  icon: ReactNode;
  count?: "movies" | "series" | "wanted" | "queue";
};
// A section with no title (Home) has no heading in the sidebar.
type NavSection = { title: string; items: NavItem[] };

/** Every page, by section. Jump to uses this list too. */
export const nav: NavSection[] = [
  { title: "", items: [{ to: "/", label: "Home", icon: <House /> }] },
  {
    title: "Library",
    items: [
      { to: "/movies", label: "Movies", icon: <Film />, count: "movies" },
      { to: "/series", label: "Series", icon: <Tv />, count: "series" },
      { to: "/wanted", label: "Wanted", icon: <ListTodo />, count: "wanted" },
    ],
  },
  {
    title: "Activity",
    items: [
      { to: "/activity/queue", label: "Queue", icon: <ListOrdered />, count: "queue" },
      { to: "/activity/history", label: "History", icon: <History /> },
      { to: "/activity/cleanup", label: "Seeding & cleanup", icon: <Sprout /> },
    ],
  },
  {
    title: "Settings",
    items: [
      { to: "/settings/media", label: "Media folders", icon: <FolderOpen /> },
      { to: "/settings/profiles", label: "Quality profiles", icon: <Layers /> },
      { to: "/settings/indexers", label: "Indexers", icon: <Radar /> },
      { to: "/settings/download-client", label: "Download client", icon: <Download /> },
      { to: "/settings/cleanup", label: "Cleanup", icon: <Eraser /> },
      { to: "/settings/media-servers", label: "Media servers", icon: <MonitorPlay /> },
      { to: "/settings/notifications", label: "Notifications", icon: <Bell /> },
      { to: "/settings/general", label: "General", icon: <Settings2 /> },
      { to: "/settings/security", label: "Security", icon: <ShieldCheck /> },
    ],
  },
  {
    title: "System",
    items: [
      { to: "/system/status", label: "Status", icon: <Activity /> },
      { to: "/system/tasks", label: "Tasks", icon: <ListChecks /> },
      { to: "/system/backups", label: "Backups", icon: <DatabaseBackup /> },
      { to: "/system/blocklist", label: "Blocklist", icon: <Ban /> },
    ],
  },
];

// Settings, System and the sign-in details are forms and short lists: they keep
// a readable width. The library and Activity use the whole window.
const narrow = (pathname: string) => /^\/(settings|system|review)(\/|$)/.test(pathname);

/** Asks the Jump to box to open (it listens for this event). */
export function openJumpTo() {
  window.dispatchEvent(new Event("reelkeeper:jump-to"));
}

export function AppShell() {
  const { data: auth } = useAuthState();
  const { data: general } = useQuery(generalSettingsQuery);
  const [menuOpen, setMenuOpen] = useState(false);
  const small = useSmallScreen();
  const pathname = useRouterState({ select: (s) => s.location.pathname });

  useLiveEvents(Boolean(auth?.authenticated));

  const name = general?.instanceName ?? "Reelkeeper";
  useEffect(() => {
    document.title = name;
  }, [name]);

  // Close the phone menu after navigating.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs on route change by design
  useEffect(() => setMenuOpen(false), [pathname]);

  return (
    <div className="min-h-full">
      {small ? (
        <>
          <Dock onMore={() => setMenuOpen(true)} moreOpen={menuOpen} />
          <Dialog open={menuOpen} onOpenChange={setMenuOpen}>
            <DialogContent className="top-4 bottom-4 left-4 w-auto max-w-72 translate-x-0 translate-y-0 overflow-y-auto p-0">
              <DialogTitle className="sr-only">Menu</DialogTitle>
              <Sidebar name={name} />
            </DialogContent>
          </Dialog>
        </>
      ) : (
        // The menu floats in place while the page scrolls.
        <aside className="glass fixed top-[18px] bottom-[18px] left-[18px] z-20 w-[238px] overflow-y-auto [scrollbar-width:none]">
          <Sidebar name={name} />
        </aside>
      )}

      <div className="max-w-[1900px] px-4 pt-5 pb-[calc(1.5rem+var(--dock))] lg:pt-[26px] lg:pr-6 lg:pl-[274px]">
        <Tools />
        <main
          // A new key per page replays the entrance animation.
          key={pathname}
          className={cn("animate-page-in", narrow(pathname) && "max-w-5xl")}
        >
          <Outlet />
        </main>
      </div>
      <JumpTo />
      <Toaster />
    </div>
  );
}

/** The floating menu at the bottom of a small screen. */
function Dock({ onMore, moreOpen }: { onMore: () => void; moreOpen: boolean }) {
  const item =
    "grid min-h-14 content-center justify-items-center gap-0.5 rounded-xl text-[13px] font-medium text-foreground/90 [&_svg]:size-5";
  const pages = nav.flatMap((s) => s.items).filter((i) => dockPages.has(i.to));
  return (
    <nav
      aria-label="Main"
      className="glass-pop fixed right-4 bottom-3.5 left-4 z-40 mx-auto grid max-w-lg grid-cols-5 p-1.5"
    >
      {pages.map((i) => (
        <Link
          key={i.to}
          to={i.to}
          activeOptions={{ exact: i.to === "/" }}
          className={item}
          activeProps={{
            className: "bg-accent [&_svg]:text-accent-foreground",
            "aria-current": "page",
          }}
        >
          {i.icon}
          {i.label}
        </Link>
      ))}
      <button
        type="button"
        className={cn(item, "cursor-pointer")}
        aria-expanded={moreOpen}
        onClick={onMore}
      >
        <Menu />
        More
      </button>
    </nav>
  );
}
const dockPages = new Set(["/", "/movies", "/wanted", "/activity/queue"]);

function Sidebar({ name }: { name: string }) {
  const counts = useNavCounts();
  const pathname = useRouterState({ select: (st) => st.location.pathname });
  const { data: status } = useQuery({
    queryKey: ["system", "status"],
    queryFn: () => unwrap(api.GET("/system/status")),
    staleTime: 60_000,
  });
  // Settings and System are long; each shows as one row, and its pages
  // fold out only while you are on one of them.
  const folded = (section: NavSection) =>
    folding.has(section.title) && !section.items.some((i) => pathname.startsWith(i.to));
  return (
    <nav className="flex min-h-full flex-col p-2.5 pt-4" aria-label="Main">
      <div className="mb-2 px-3">
        <Link to="/" className="flex min-h-11 items-center gap-2.5">
          <Logo className="size-7" />
          <span className="flex min-w-0 flex-col">
            <span className="truncate text-xl leading-tight font-semibold tracking-tight">
              {name}
            </span>
            {status?.version && (
              <span className="truncate text-xs text-muted-foreground">{status.version}</span>
            )}
          </span>
        </Link>
      </div>
      {nav.map((section, si) => {
        // Settings and System, folded, sit together under one heading.
        const heading = folding.has(section.title)
          ? section.title === "Settings" && folded(section)
            ? "Setup"
            : ""
          : section.title;
        return (
          <div key={section.title || si} className="flex flex-col">
            {heading && (
              <p className="px-3.5 pt-3.5 pb-1 text-[13px] text-muted-foreground">{heading}</p>
            )}
            {folded(section) ? (
              <NavRow
                to={section.items[0]?.to ?? "/"}
                label={section.title}
                icon={foldIcons[section.title]}
              />
            ) : (
              <>
                {folding.has(section.title) && (
                  <p className="px-3.5 pt-3.5 pb-1 text-[13px] text-muted-foreground">
                    {section.title}
                  </p>
                )}
                {section.items.map((item) => {
                  const n = item.count ? counts[item.count] : undefined;
                  const full = item.count === "queue" && counts.queueFull;
                  return (
                    <NavRow
                      key={item.to}
                      to={item.to}
                      label={item.label}
                      icon={item.icon}
                      count={full ? undefined : n}
                      full={full}
                    />
                  );
                })}
              </>
            )}
          </div>
        );
      })}
      <div className="mt-auto pt-3">
        <div className="flex flex-col rounded-lg bg-field px-3.5 py-2 empty:hidden">
          <LiveCard />
          <VpnIndicator />
        </div>
      </div>
    </nav>
  );
}

/** The sections that fold up to one row unless you are inside them. */
const folding = new Set(["Settings", "System"]);
const foldIcons: Record<string, ReactNode> = { Settings: <Settings2 />, System: <Activity /> };

/** One menu row: an icon, the page name and, on the right, a number. The
 * current page is a lighter pane with its icon in the accent colour. */
function NavRow({
  to,
  label,
  count,
  full,
  icon,
}: {
  to: string;
  label: string;
  count?: number;
  full?: boolean;
  icon?: ReactNode;
}) {
  return (
    <Link
      to={to}
      // Home ("/") is active only on itself, not under every page.
      activeOptions={{ exact: to === "/" }}
      className="flex min-h-[42px] items-center gap-3 rounded-[13px] border border-transparent px-3.5 text-[15px] font-medium text-foreground/90 hover:bg-muted hover:text-foreground [&_svg]:size-[19px] [&_svg]:shrink-0 [&_svg]:stroke-[1.8]"
      activeProps={{
        className: "border-input! bg-accent! text-foreground! [&_svg]:text-accent-foreground",
        "aria-current": "page",
      }}
    >
      {icon}
      <span className="truncate">{label}</span>
      {((count !== undefined && count > 0) || full) && (
        <span
          className={cn("ml-auto text-[13px]", full ? "text-warning" : "text-muted-foreground")}
          title={full ? "The queue is full: no new grabs until downloads finish" : undefined}
        >
          {full ? "Full" : count}
        </span>
      )}
    </Link>
  );
}

/** Numbers beside Movies, Series (shows, not episodes), Wanted (missing
 * movies and episodes) and Queue; missing while unknown. */
function useNavCounts() {
  const { data: movies } = useQuery({ ...moviesQuery, staleTime: 60_000 });
  const { data: series } = useQuery({ ...seriesListQuery, staleTime: 60_000 });
  const { data: wanted } = useQuery({ ...wantedCountsQuery, staleTime: 30_000 });
  const { data: queue } = useQuery({ ...queueQuery, refetchInterval: 15_000 });
  return {
    movies: movies?.length,
    series: series?.length,
    wanted: wanted && missingTotal(wanted.counts),
    queue: queue?.items.filter((i) => i.status !== "import-failed").length,
    // The queue is at its limit, so nothing new is grabbed (QueuePage says so).
    queueFull: queue?.full ?? false,
  };
}

/** At the foot of the sidebar: what's downloading right now. */
function LiveCard() {
  const { data: queue } = useQuery({ ...queueQuery, refetchInterval: 15_000 });
  if (!queue) return null;
  const items = queue.items;
  const speed = items.reduce((sum, i) => sum + (i.torrent?.speed ?? 0), 0);
  const downloading = items.filter((i) => i.torrent && i.torrent.progress < 1).length;
  const attention = items.filter((i) => i.status === "import-failed").length;
  let text = downloading === 0 ? "Nothing downloading" : `${downloading} downloading`;
  if (attention > 0) text += ` · ${attention} need${attention === 1 ? "s" : ""} attention`;
  return (
    <Link
      to="/activity/queue"
      className="flex min-h-11 flex-col justify-center text-[13px] text-muted-foreground hover:text-foreground"
    >
      <span className="text-lg/6 font-semibold text-foreground">{formatSpeed(speed)}</span>
      <span>{text}</span>
    </Link>
  );
}

function formatSpeed(bytesPerSecond: number): string {
  if (bytesPerSecond < 1024) return "0 KB/s";
  if (bytesPerSecond < 1024 * 1024) return `${Math.round(bytesPerSecond / 1024)} KB/s`;
  return `${(bytesPerSecond / 1024 / 1024).toFixed(1)} MB/s`;
}

/**
 * Jump to and the account menu, at the right of the page's title. It floats
 * (in the CSS sense), so a title sits beside it on the same line and whatever
 * comes lower has the full width, with no room to reserve on each page.
 */
function Tools() {
  return (
    <header className="relative z-10 float-right ml-3 flex gap-2.5">
      <button
        type="button"
        onClick={openJumpTo}
        className="flex size-11 items-center justify-center gap-2.5 rounded-lg border border-input bg-field text-sm text-muted-foreground hover:text-foreground xl:w-72 xl:justify-start xl:px-3.5"
      >
        <Search className="size-[18px] shrink-0" aria-hidden="true" />
        <span className="sr-only xl:not-sr-only xl:truncate">Jump to a page or movie</span>
        <kbd className="ml-auto hidden font-sans text-xs xl:inline">
          {isMac() ? "⌘K" : "Ctrl K"}
        </kbd>
      </button>
      <AccountMenu />
    </header>
  );
}

const isMac = () => typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

function AccountMenu() {
  const { data: auth } = useAuthState();
  const { resolved, update } = useAppearance();
  const dark = themes.find((t) => t.id === resolved)?.dark ?? true;
  const [pwOpen, setPwOpen] = useState(false);
  const qc = useQueryClient();
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });

  const user = auth?.user;
  const who =
    user?.username ??
    (auth?.via === "bypass" ? "Trusted network" : auth?.via === "apiKey" ? "API key" : "");

  async function signOut() {
    await api.POST("/auth/logout");
    qc.clear();
    navigate({
      to: "/login",
      search: { redirect: undefined, error: undefined, detail: undefined },
    });
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label="Account menu"
            className="flex min-h-11 items-center gap-2 rounded-lg border border-input bg-muted p-1 text-sm font-semibold hover:bg-accent sm:pr-3"
          >
            <span className="grid size-[34px] place-items-center rounded-[10px] bg-accent text-accent-foreground uppercase">
              {who.slice(0, 1) || "?"}
            </span>
            <span className="hidden sm:inline">{who}</span>
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {auth?.via === "bypass" && (
            <DropdownMenuLabel>Signed in automatically from a trusted network</DropdownMenuLabel>
          )}
          <DropdownMenuItem onSelect={() => navigate({ to: "/settings/general" })}>
            <Palette />
            Appearance
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => update({ theme: dark ? "light" : "dark" })}>
            {dark ? <Sun /> : <Moon />}
            {dark ? "Use the light theme" : "Use the dark theme"}
          </DropdownMenuItem>
          {user && (
            <>
              <DropdownMenuSeparator />
              {user.hasPassword && (
                <DropdownMenuItem onSelect={() => setPwOpen(true)}>
                  <KeyRound />
                  Change password
                </DropdownMenuItem>
              )}
              {auth?.oidcEnabled && user.hasPassword && !user.ssoLinked && (
                <DropdownMenuItem
                  onSelect={() => {
                    // A full page navigation: the server redirects to the
                    // identity provider and back.
                    window.location.href = `${urlBase()}/api/v1/auth/oidc/link?returnTo=${encodeURIComponent(pathname)}`;
                  }}
                >
                  <Link2 />
                  Link single sign-on
                </DropdownMenuItem>
              )}
              {user.ssoLinked && <DropdownMenuLabel>Single sign-on linked</DropdownMenuLabel>}
              <DropdownMenuItem onSelect={signOut}>
                <LogOut />
                Sign out
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <ChangePasswordDialog open={pwOpen} onOpenChange={setPwOpen} />
    </>
  );
}

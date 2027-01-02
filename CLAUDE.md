# Reelkeeper

One self-hosted web app that replaces **Radarr, Sonarr and Prowlarr**. It finds,
downloads, imports and organizes movies and TV, manages indexers itself, and
cleans up after itself in the download client. To Seerr and other tools it looks
exactly like Radarr and Sonarr.

- Owner: Dan. GPL-3.0 (`LICENSE`). Public at github.com/saltglass/reelkeeper.
- Dan is not a developer. Claude writes nearly all of the code, so the code,
  tests and docs must explain themselves.
- Named **Aerie** until 2026-10-10. The encryption label `"aerie secrets v1"`
  deliberately keeps the old name: changing it would make stored credentials
  and older backups unreadable (pinned by tests).
- Dan's own instance (deployment, hosts, releases, history of decisions) is
  described in private notes, loaded through the git-ignored
  `CLAUDE.local.md` when present. Nothing private goes in this file.

## Product principles

This is not a "do one thing" app, but it must never become a "lots of things,
all mediocre" app.

- **Depth over breadth.** A feature ships complete, with backend, UI, API,
  tests, error states, sensible defaults and help text, or it doesn't ship.
  Cut scope rather than merge something half-done.
- **Fewer, better settings.** Every setting needs a reason to exist and a good
  default. Rarely needed ones go behind "Show advanced".
- **Logical navigation.** Someone who has never used Radarr/Sonarr should
  reach any page in two clicks.
- **One app, not three glued together.** Use the fact that indexers, downloads
  and the library live together. For example, cleanup knows each tracker's
  seeding rules.
- **Never lose or corrupt media.** Destructive actions default to safe, are
  logged with a reason, and support dry-run.

## Scope

**v1**, built in the order given in the Roadmap section:
- Movies and TV (standard and daily series) in one app
- Multiple versions of a title (for example 1080p and remux), driven by quality
  profiles, so there's no need for separate instances
- Built-in indexer management (replaces Prowlarr)
- Cloudflare solver integration through a FlareSolverr-compatible API
  such as TRAWL.
- Release parsing; simple quality profiles, with custom formats under Advanced
  (TRaSH Guides compatible)
- qBittorrent as the download client (Transmission and Deluge followed in 1.x,
  and a built-in client, with no separate app, in 1.2: experimental until
  2.0)
- Import pipeline, renaming, scanning of existing libraries
- Download cleanup engine (**must-have**)
- Radarr/Sonarr-compatible API, so Seerr and the Dashboard work unchanged
- Auth: local login, IP/subnet bypass, OIDC, API key
- Notifications: Emby library refresh, email, webhook
- Migration from existing Radarr, Sonarr and Prowlarr instances. Reelkeeper must
  first build a correct library on its own (scan and identify, no import);
  importing from Radarr/Sonarr comes later, next to each cutover. Prowlarr
  indexers are imported with the indexers milestone.

**Later**: design for these now, but don't build them yet:
- Usenet: SABnzbd (Part A) and NZBGet (Part B) shipped in 2.0, marked
  **experimental** (Dan, 2026-11-28: a badge and a sentence on its card, and
  the docs say so) until it has been used with a real Usenet provider.
- Anime (absolute numbering, XEM scene mapping)
- Other torrent clients beyond Transmission and Deluge (both shipped,
  as 1.2/1.4, see Roadmap). Only clients users ask for, e.g.
  rTorrent (seedboxes), Flood, Aria2, Download Station; each has its own
  API. qBittorrent Enhanced Edition speaks qBittorrent's API and should
  already work (test once before going public). Dan, 2026-10-15: no
  exhaustive list, only near-free drop-ins beyond the big ones.
- Import lists (Trakt/IMDb)
- Multiple users with roles
- Telegram notifications (Dan, 2026-10-09).
- Choosing a release by hand **for series**. Movies have it ("Choose a
  release" on each version, `grab/pick.go`; Dan, 2026-11-02, after Downfall,
  a German film, was turned down by an English-only profile): every release
  found, the profile's accepted ones first, then the closest misses with
  why; one outside the profile asks first and turns the version's Upgrades
  off so the next search keeps it. Series would pick episode or season pack,
  and one pick mustn't stop the rest of the show upgrading. Backfill's "Show
  options" already covers a show's missing episodes.
- A Calendar page (tabled by Dan, 2026-10-11: he never used Radarr's or
  Sonarr's, and Seerr already shows what's coming). The data exists: the
  compat calendar endpoints and the summary's upcoming lists.

**Non-goals**:
- Subtitles (Bazarr's job)
- Music and books
- Playback or acting as a media server
- Request management (Seerr's job), including adding a movie or series by
  hand: no button and no API for it. New titles come from Seerr, a library
  scan or a migration
- Solving Cloudflare challenges itself
- Auto-updating
- Kubernetes manifests

## Stack (and why)

- **Backend: Go** (latest stable, pinned in `go.mod`).
  - Builds a single static binary with low RAM use. The target Proxmox host is
    almost fully committed, and the .NET-based arr apps use hundreds of MB
    each.
  - Strong concurrency for schedulers and polling.
  - Easy cross-platform builds for future open-source users.
  - .NET (what the arr apps use) was the runner-up; it lost on footprint.
- **HTTP:** chi router. Logging: `log/slog`, structured.
- **Database:** SQLite by default (zero config; pure-Go `modernc.org/sqlite`, no
  CGO) or PostgreSQL (`pgx`). MariaDB is deliberately unsupported: the arr apps
  also stopped at these two, and every extra engine doubles DB testing.
  - Query layer: Bun.
  - Migrations: goose, one folder per engine.
- **Frontend:** React + TypeScript (Vite), TanStack Query and Router, Tailwind
  with shadcn/ui. The built assets are embedded in the Go binary.
- **API contract:** `api/openapi.yaml` is the source of truth for the native
  API.
  - Go types are generated with oapi-codegen and TS types with
    openapi-typescript.
  - Never hand-edit generated code.
- **Live UI updates:** Server-Sent Events.
- **Tooling:**
  - Lint: golangci-lint (Go) and Biome (TS).
  - Format: gofmt/goimports and Biome.
  - Tests: `go test` and Vitest.
  - Task runner: `just`.

## Commands

Created in M0. If one is missing or wrong, fix the Justfile and this list
together.

- `just dev`: Vite dev server at http://localhost:7676 plus the Go server
  with live reload (air) on :7677
- `just test`: all Go and frontend tests, using SQLite
- `just test-pg`: all Go tests on SQLite and Postgres (starts the dev stack)
- `just lint`: must be clean before every commit (golangci-lint on the Linux
  build, as CI runs it; Biome; tsc)
- `just fmt`: format all code
- `just gen`: regenerate Go and TS code from `api/openapi.yaml`
- `just build`: production binary with the UI embedded, in `bin/reelkeeper`
- `just image`: build the container image for amd64 and arm64
- `just image-local`: build the image for this machine and load it
- `just dev-stack` / `just dev-stack-down`: local docker compose (Docker, or Colima on a Mac)
  with Postgres, qBittorrent, Transmission, Deluge, SABnzbd, NZBGet, fakenews
  (a made-up Usenet) and Seerr for integration testing (peer discovery
  permanently off; never on the internet)
- `just test-clients`: the real-client tests against the dev stack (~40 min),
  including moves between a real Transmission and the built-in client (that
  one runs a throwaway Transmission with no network, in the repo's git-ignored
  `tmp/` folder), and Usenet downloads end to end through the dev SABnzbd and
  NZBGet and fakenews
- `docker exec reelkeeper-dev-fakenews fakenews make [-missing N] NAME`: a
  made-up Usenet release in the dev stack's fake Usenet (`dev/fakenews`, its
  own Go module: a news server, a release maker with par2, and a Newznab
  indexer at http://localhost:8086). Nobody needs a Usenet subscription to
  build or test Usenet.
- `just load-builtin`: the built-in client's memory with up to 5,000 made-up
  seeding torrents (~1 hour, loopback only; `LOAD_REAL=1` for real-sized
  ones); results in `tmp/load-builtin/`
- Single Go test: `go test ./internal/parser -run TestName`
- Single frontend test: `cd web && npx vitest run src/pages/LoginPage.test.tsx`

## Layout

- `cmd/reelkeeper/`: entry point, with subcommands `serve`, `healthcheck`, `probe`,
  `migrate`, `reset-auth`
- `internal/api/`: native REST API (`/api/v1`). Handlers only, no business
  logic.
- `internal/compat/`: Radarr/Sonarr-compatible API. Translation only.
- `internal/library/`: titles, versions, root folders, files, scanning,
  renaming
- `internal/naming/`: folder and file name templates (Radarr syntax). Pure
  functions.
- `internal/metadata/`: TMDB client and cache
- `internal/indexer/`: Torznab/Newznab, the Cardigann definition engine, rate
  limits, health
- `internal/parser/`: release-name parsing. Pure functions, heavily tested.
- `internal/mediainfo/`: reads MKV/MP4 headers for resolution, codecs, HDR,
  audio and runtime
- `internal/decision/`: quality profiles and custom formats; accepts or rejects
  releases with plain-English reasons. Pure functions. Bundles TRaSH
  Guides custom formats (MIT) in `trash/`.
- `internal/grab/`: automatic search, RSS sync and the scheduled pass;
  History
- `internal/download/`: the qBittorrent, Transmission and Deluge clients,
  SABnzbd (`sabnzbd.go`), NZBGet (`nzbget.go`) and what Usenet downloads do
  differently (`usenet.go`),
  the adapter for the built-in client (`builtin.go`, with the host that runs
  its engine), moving torrents between them, Reelkeeper's downloads table and
  queue, blocklist, and the "Check downloads" task that triggers imports
- `internal/download/builtin/`: the built-in torrent client's engine, on
  anacrolix/torrent (MPL-2.0): lifecycle, queueing, limits, its records in
  `<data folder>/builtin/` and the `Network` every socket comes from, including
  the WireGuard VPN (`vpn.go`, `vpnconf.go`; wireguard-go, MIT, userspace only)
  and its kill switch. Knows nothing about Reelkeeper's database, downloads or
  categories beyond a label. `vpntest/` is a WireGuard server for tests.
- Importing itself is `library.ImportMovie` (`internal/library/import.go`),
  next to the scanner whose file handling it shares; there's no separate
  importer package.
- `internal/cleanup/`: queue janitor and seeding policy
- `internal/auth/`: sessions, local users, OIDC, API keys, bypass rules
- `internal/jobs/`: persisted command queue and scheduler (survives restarts;
  visible under System → Tasks)
- `internal/notify/`: Emby and Jellyfin (one sender, `mediaServer`), Plex
  (`plex.go`), email, webhook
- `internal/store/`: DB access; `migrations/sqlite/` and `migrations/postgres/`
- `web/`: React app
- `testdata/`: release names, recorded indexer responses, and golden
  Radarr/Sonarr API responses

## Core design

### Titles and versions
A title (movie or series) has one or more **versions**. Each version is a
quality profile plus a root folder, a monitored flag, and its own files,
upgrades, queue and history. A regular copy and a remux copy of the same movie
are two versions of one title, not two instances. Metadata is shared.

- A profile can set a default root folder (for example, Remux → `/media/remux`).
- Versions can live in separate root folders or share a
  folder using Emby/Jellyfin multi-version naming
  (`Movie (2020) - Remux.mkv`).
- Each version is searched, upgraded and cleaned up independently.
- **Upgrades are opt-in for movies already on disk** (Dan, 2026-10-16).
  `Version.Upgrades` (movies only; series versions keep true): false means
  Reelkeeper keeps the file it has and never looks for a better copy, though a
  version with no file is still searched. The root folder's `upgrade_found`
  decides it for movies found from files on disk (scans, review accept, Radarr
  import); movies added by Seerr are always true. New folders
  default to off; folders from before migration 22 are on. Switching a movie
  folder rewrites every movie version in it. Every `Version` insert must set
  `Upgrades` (Bun writes false for a zero bool).

### Quality profiles (easier than Radarr/Sonarr)
Same power as Radarr/Sonarr, but configured in plain choices instead of score
math.

- **Presets** ship ready to use (for example HD, Remux, 4K and Compact).
  Most users only pick one.
- **Simple editor:**
  - Resolutions to accept
  - A source ladder (Remux > Blu-ray encode > WEB-DL > WEBRip > HDTV): the
    lowest acceptable tier and "upgrade until"
  - Size limits per movie or per episode-hour
  - Languages
  - Season-pack preference (TV)
  - Release groups to prefer or block
  - HDR/Dolby Vision, codec and audio features, each set to
    **require / prefer / avoid / block** rather than numbers
- **Upgrades stop at the quality** (Dan, 2026-10-18: no movie upgraded over
  and over). A simple profile's `UpgradeUntilScore` is `BlockScore + 1`, so a
  file at "upgrade until" is finished whatever its score; prefer/avoid only
  pick between the releases one search finds. Only a file with a blocked
  format, or a PROPER/REPACK (when "prefer propers" is on), still replaces it.
  Advanced profiles can set a real score target to chase, as in Radarr.
- **Under the hood**, the simple settings compile to qualities plus
  custom-format scores. "Advanced" shows and edits the raw custom formats and
  scores, and imports or exports TRaSH Guides JSON. Switching to Advanced must
  never silently change what the profile does.
- **Explain every decision.**
  - Every automatic grab or rejection is recorded with why, in plain words,
    and shown in History. A movie's "Choose a release" shows the same
    verdict for every release found.
  - Each profile page has a "test a release name" box.
- Each profile applies to movies, TV or both.

### Radarr/Sonarr compatibility (drop-in for Seerr)
- Each quality profile can be exposed as its own compat endpoint:
  - `/compat/radarr/<profile-slug>/api/v3/...` (Radarr-shaped)
  - `/compat/sonarr/<profile-slug>/api/v3/...` (Sonarr-shaped)
- In Seerr, Reelkeeper is added once per profile wanted, as a normal
  Radarr/Sonarr server: host, port, API key, and that URL base. Nothing else
  is needed. For example:
  - Radarr default server → `/compat/radarr/hd`
  - Radarr 4K server → `/compat/radarr/remux`
  - Sonarr → `/compat/sonarr/hd`
- **Why one endpoint per profile:** Seerr tracks regular and 4K status per
  server entry. It also skips the add when the server reports the movie as
  already having a file. With a single shared endpoint, a remux request for a
  movie that has a 1080p copy would look finished and never download.
- **So each endpoint shows only its own version of a title.** hasFile,
  monitored, size, queue and history all describe that version. An add creates
  or re-monitors that version only.
- An endpoint's qualityprofile list contains just its own profile, so Seerr's
  choice is unambiguous.
- It must cover everything Seerr and the Dashboard call: system/status,
  qualityprofile, rootfolder, tag, movie/series list, lookup and add, command,
  queue, episode, and so on.
  - The authoritative list comes from **recorded traffic**: capture real
    requests and responses from the live Radarr/Sonarr into
    `testdata/compat/` and test against them.
- Match JSON field names, casing, types and status codes exactly. Extra fields
  are fine; missing ones are not.
- Report the versions of the instances being replaced (Radarr 6.x, Sonarr 4.x),
  because Seerr changes behavior based on version.
- Auth: `X-Api-Key` header or `apikey` query parameter.
- No business logic in `compat/`. It only calls the services.

### Indexers (replaces Prowlarr)
- Supports generic Torznab and Newznab, plus a runtime for **Cardigann YAML
  definitions** (the format Prowlarr and Jackett use). That way hundreds of
  trackers work without writing code for each one.
  - Definitions are fetched from the upstream community repo
    (Prowlarr/Indexers) while Reelkeeper runs and updated on a schedule, never
    vendored or committed. That repo has no license file and syncs its
    definitions from Jackett (GPL-2.0), so they stay out of Reelkeeper's code
    (decided 2026-10-08). Tests use made-up
    definitions.
- Each indexer has:
  - Categories and capabilities
  - Rate limit and query/grab limits
  - Backoff when failing, plus health status and stats
  - **Seed requirements** (minimum ratio and seed time); cleanup reads these
- Existing indexers can be imported from Prowlarr's API. Secrets the API
  hides (passwords, cookies) are never printed or logged.
- **Cloudflare-protected trackers** work through an external
  FlareSolverr-compatible solver such as TRAWL (decided 2026-10-07). Reelkeeper
  never solves challenges itself.
  - The solver is configured once (URL, timeout) and enabled per indexer,
    like Prowlarr's FlareSolverr proxy tag.
  - Send the whole request through the solver; don't just borrow its
    cookies. Clearance cookies are bound to the solver's IP and browser
    fingerprint, so reusing them from another client is fragile (and in
    other setups the solver may sit on another host or network).
- **Tests never hit real trackers.** Use recorded responses; trackers ban
  clients that hammer them.

### Download cleanup (must-have)
Cleanup only ever touches torrents in Reelkeeper's own categories (labels in
Transmission and Deluge).

- **Rules.** Each has thresholds and a strike count, so a torrent must fail N
  checks in a row before anything happens:
  - stalled (no progress for X)
  - slow (below X KB/s for Y)
  - stuck downloading metadata
  - tracker reports the torrent as unregistered or removed
  - import failed or was blocked
  - files missing
- **Actions:** remove from the client (with its data), blocklist the release,
  search for a replacement.
- **Seeding policy after import:** remove once the ratio or seed time target is
  reached, but never before the indexer's own minimums. This avoids
  hit-and-runs on private trackers.
- **Orphans:** report torrents in its categories that it doesn't track, and
  stray files in the download folder. Report only, never auto-delete.
- **Dry-run** is on by default when cleanup is first enabled. Every action is
  logged with its reason under Activity → Cleanup.
- Reelkeeper sets "no limit" share limits on its own torrents, so the
  client's global limits don't stop seeding early.
- **The download disk:** finished torrents waiting in the client's queue
  never gain seeding time, so the user's seeding goal counts hours since the download
  finished (a tracker's minimum still counts real seeding time); "Keep at
  least N GB free" skips grabs that wouldn't fit and makes
  cleanup remove imported torrents early (tracker minimum met, longest
  finished first, rule "space"). Reelkeeper never changes the client's
  own queue settings.
- **Bad files are refused before downloading** (Dan, 2026-11-19; always on,
  no setting; `download/badfiles.go`, rules in `library.UnfitRelease` so they
  match the import's idea of a video). A release holding a program or
  script, or no movie/episode file, is blocklisted for good (rule
  `bad-files`): a .torrent is read in `Grab` before the client sees it
  (`grab.ErrBadFiles`; the search then tries the next acceptable release, up
  to 3 refusals, and TV re-picks the refused release's episodes); a magnet is
  checked by "Check downloads" once the client lists its files, then removed
  and searched for again, without cleanup's strikes or dry run. An .nzb
  (2.0) is read in `Grab` for programs only (`library.ProgramsIn`, names
  from the quoted part of each post's subject): Usenet releases are
  archives with often scrambled names, so "no video" can't be judged there.

### Library and imports
- **Scanning and identification** (no help from Radarr/Sonarr):
  - IDs in folder names win: `{tmdb-…}`, `{imdb-…}`, `{tvdb-…}`.
  - Otherwise title and year from the folder name (or the file name), then
    a scored TMDB search. Clear matches are accepted; uncertain ones go to a
    review screen. Never accept an uncertain match silently.
  - Quality: the release name gives source, group and edition; the file's
    own headers (MKV/MP4, read in Go, no ffprobe) give resolution, codecs,
    HDR/Dolby Vision, audio tracks, languages and runtime. Headers win when
    they disagree.
  - A file's version follows its root folder's default profile (e.g.
    `/media/remux` → Remux).
  - Real names are messy: junk prefixes (`www.UIndex.org    -    `),
    episodes inside or outside `Season N` folders, samples and extras.
- **Metadata:** TMDB for both movies and TV (one API key; attribution
  required). Store TMDB, TVDB and IMDb IDs.
  - Seerr sends a tmdbId for movies but a **tvdbId for series**, so resolve it
    through TMDB's external-ID lookup.
- **Episode ordering** can differ between TMDB and TVDB, and Emby and Sonarr
  assume TVDB order. Support a per-series ordering (TMDB episode groups) and
  flag mismatches instead of guessing.
- **Parser:** table-driven tests with thousands of real release names plus a
  fuzz test. Every parser bug fix adds a test case. Library-style names
  (made up, in real naming styles) and hand-written cases, plus cases adapted from
  Radarr's and Sonarr's GPL-3.0 parser tests (allowed now Reelkeeper is GPL-3.0).
  Files with adapted cases say where they came from.
- **Import steps:**
  1. Copy the file, or hardlink it when it's on the same filesystem.
  2. Verify the size.
  3. Rename it into place atomically.
  4. Never delete the source while the torrent is still seeding; cleanup
     handles that later.
- **Moving a movie to another media folder** (Dan, 2026-11-22; "Move…" on
  a version, `library/move.go`, task `library.move`): the folder keeps its
  name; a version with its folder to itself takes everything in it, one
  sharing a folder takes only its videos and their same-named files. Same
  disk: renamed; otherwise copied into `<destination>/.reelkeeper-moving/`,
  size-checked, renamed into place, recorded, and only then the old copy
  deleted (Dan chose delete over `.reelkeeper-replaced`). Never overwrites;
  a failure before recording puts everything back; a retry after a restart
  finishes what's left. While it runs, `Moving(versionID)` keeps imports
  waiting and renames, deletes and scans off the folder. Movies only.
- **Naming:** templates with a live preview, in Radarr's syntax so TRaSH
  Guides schemes paste in unchanged. "Rename files" on a movie shows old and
  new names first, and only renames in media folders Reelkeeper manages: in
  place, never overwriting, subtitles with the same name included.

### Authentication
These mirror Radarr's options, but cleaner:
- **Local login:** forms, argon2id password hashes, server-side sessions.
- **Bypass list:** no login needed from listed IPs/CIDRs.
- **OIDC:** tested against Authentik; uses PKCE; can require a group claim.
  Includes a toggle to **disable local login**.
- **API key:** for `/api` and `/compat`.
- **Reverse proxy support:** configurable URL base and a trusted-proxy list.
  `X-Forwarded-For` is only believed when it comes from a trusted proxy;
  otherwise anyone could spoof a bypass IP.
- **Recovery:** `reelkeeper reset-auth`, or an env var, re-enables local login
  when OIDC is broken.
- Every mode needs tests, including spoofed headers. Never weaken auth to make
  something work.

### Config
- Env vars are for bootstrap only:
  - `REELKEEPER_DB`: SQLite path or Postgres URL
  - `REELKEEPER_PORT`
  - `REELKEEPER_URL_BASE`
  - `REELKEEPER_DATA_DIR`
  - `REELKEEPER_SECRET_KEY`: encrypts stored credentials
- Recovery only: `REELKEEPER_RESET_AUTH=true` turns password sign-in back on at
  startup (same as part of `reelkeeper reset-auth`, without changing passwords).
- Everything else lives in the DB and is edited in the UI.
- `GET /ping` is unauthenticated and makes no external calls: is the web
  server up. `GET /health` is the same, but 503 once the built-in client is
  stuck. Container images have no curl, so their healthcheck is
  `reelkeeper healthcheck`, which asks `/health`.

### UI
- **Navigation:**
  - Home (where the app opens, Dan 2026-10-27): what needs attention
    (each line links to its fix), a few numbers, downloads in progress,
    recent grabs and imports, and what's due this week. Read-only: no
    charts, no widgets, no start-page setting.
  - Movies
  - Series
  - Wanted
  - Activity: Queue, History, Seeding & cleanup
  - Settings: Media Folders, Quality Profiles, Indexers, Download Client, Cleanup,
    Media servers, Notifications, General, Security
  - Media servers (Emby, Jellyfin, Plex) and Notifications (email, webhook)
    are two pages over one setting: the API, storage and backups still call
    all five "notifications" (`/settings/notifications`). Each page sends its
    own cards as edited and the other page's as saved
    (`NotificationParts.tsx`). Split 2026-10-20 (Dan).
  - System: Status, Tasks, Logs, Backups, Blocklist
- **Branding:** glass (Dan 2027-01-01; see docs/redesign-glass.md): rounded,
  outlined, see-through panels floating over a still background picture, with
  an orange accent; Hanken Grotesk, sentence case. The projector beam is the
  default background and seven others are a choice in Appearance. Nothing in
  the background moves. Colours come from theme tokens, so a public release
  can be rebranded. Dark, Light and High contrast (solid, no picture).
- Usable on a phone.
- Every list supports sorting, filtering and search. The library has poster
  and table views.

## Working rules for Claude

- **Explain in plain English.** Dan won't review code line by line.
  - Before each milestone or large feature, write a short plain-English plan
    and get his OK.
  - Afterwards, summarize what changed and how he can see it working.
- **Tests are the safety net.** The parser, decision engine, cleanup rules,
  auth and compat layer get tests before or alongside the code.
- `just lint` and `just test` must pass before calling anything done. A
  pre-commit hook (`.githooks/pre-commit`) blocks commits that fail lint or
  tests;
  enable it in a fresh clone with `git config core.hooksPath .githooks`.
- **Schema changes** need a migration for both SQLite and Postgres, tested on
  both.
- **Dependencies:** prefer the standard library. Add a dependency only with a
  stated reason in the commit message.
- **Commits:** small, with conventional-commit messages (`feat:`, `fix:`, ...).
- **Never touch real services from tests or development:** no real
  trackers, no one's production download client. Use the dev stack.
- **No bloat:** no settings, choosers or switches a feature doesn't need.
- **Plans state their size** (small / medium / large, and why), so the
  release a feature lands in is chosen knowing the cost.
- **Check visual changes at device scale 1** (headless Chrome
  `--force-device-scale-factor=1`), in dark and light.

## Branches and versions (from 1.0.0)

Planned with Dan on 2026-10-13 and 2026-10-15; `release/1.x` retired on
2026-11-28.

- **Everything is on `main` again** (Dan, 2026-11-28). 2.0.0 shipped as an
  annotated tag on `main`, and `release/1.x` was retired after its last
  release, 1.5.2 (a lightweight tag on the branch's final commit, which is
  merged into `main`; the branch itself is deleted). Fixes and features go
  on `main` and are released from there as 2.x tags.
- History: `release/1.x` was cut on 2026-10-18 at 1.2.0 for 1.x fixes and
  small features while 2.0 was built on `main`; 1.2.1–1.5.2 are tagged
  there. Should a maintenance branch ever be needed again, cut it from the
  last tag of that line, land fixes there first and merge it into `main`,
  never the other way, and make its releases leave `latest` alone (as
  1.5.2's workflow did).
- Images are built only for a tag (`.github/workflows/release.yml`, to
  ghcr.io/saltglass/reelkeeper, with release notes from git-cliff), so
  nothing on a branch reaches an install until it is tagged. A tag with no
  "-" also moves `latest`. For a major release, git-cliff's notes only go
  back to the previous tag (often a beta), so write them by hand from the
  last release of the previous line.
- **Schema changes** need a migration for both engines (see Working rules).
  A backup restores into a newer release, never an older one: a 1.x backup
  restores into 2.0, a 2.0 backup does not restore into 1.x.
- **Trying a new version next to a live install:** never share production's database,
  qBittorrent categories or media folders with a second instance (they
  would fight over the same downloads and files). Use the local dev
  stack, or a preview instance with its own database, its own categories,
  a test media folder and grabbing in dry run.

## Gotchas

- **Imports copy across filesystems.** When downloads and the library are on
  different filesystems (e.g. two NFS shares), hardlinks are impossible.
  Files replaced by upgrades go to `<media folder>/.reelkeeper-replaced/`
  (hidden from media servers), never deleted.
- **qBittorrent 5.2's login** answers 204/401 instead of 200 "Ok."/"Fails.";
  the client handles both.
- **Packs of several seasons** (`S01-S05`, `Season 1-5`, `Complete
  Series`; Dan, 2026-11-28, after a show's only well-seeded copy
  was all five seasons): the parser gives `Episode.LastSeason` or
  `Complete`, and a search for one season turns them down. With two or more
  seasons wanted as packs, the show is searched for once as a whole
  (`seriesFirst` in `grab/tv.go`, query with no season) before the first
  season pack; what it grabs, the season searches skip. A running show's
  "complete series" is never taken for every season. RSS sync ignores
  them; importing takes the season from each file's name or folders, never
  from the pack's name.
- **NFS ownership can be fixed by the server** (all-squash), so chown and
  chmod may fail or be ignored. Treat that as non-fatal and don't retry.
- **Bypass list behind a reverse proxy.** Every request through the proxy
  comes from the proxy's IP. Never put the proxy's IP or a whole server
  subnet in the bypass list.
- **x86-64-v2.** Images must run on CPUs without AVX2 (common in VMs). Go's
  default build is fine.
- **RAM.** Aim for under 250 MB steady-state for a library of a few thousand
  titles. The built-in client adds about 1 MB per torrent it holds, parked
  or seeding (anacrolix's per-piece records; `just load-builtin`,
  2026-10-18), so about 100 torrents puts a ~176 MB instance a little over.
  Dan accepted that and chose to document it rather than cap parked
  torrents: 100 is the realistic top end, and an external client suits more.
- **The built-in client's sockets only come from its `Network`**
  (`internal/download/builtin/network.go`, or `vpn.go` in VPN mode), so nothing
  in the engine may dial, listen or look up a name any other way (no
  `net.Dial`, `http.DefaultClient`, `net.DefaultResolver`; a test reads the
  source for them, and for the WireGuard calls that make a real socket or a TUN
  device). anacrolix's own sockets, UPnP/NAT-PMP port mapping, WebTorrent, web
  seeds and its automatic DHT announcing are switched off in `clientConfig`,
  and a test pins each. Never add port mapping: nobody's router may be asked
  to open a port.
- **VPN mode: the only operating system socket is WireGuard's own UDP socket
  to the VPN server** (`conn.NewDefaultBind` in `vpn.go`; the endpoint's name,
  if it is one, is looked up once with the OS resolver, and again while the
  VPN is down). **Never add a fallback to the normal network**: with a VPN
  config the host (`download/builtin_vpn.go`) gives the engine the VPN and
  nothing else, and if the VPN can't be built there is no engine; a config
  that can't be read or used makes the engine start *held* (no sockets), never
  unprotected. Kill-switch states: `connecting` (no handshake yet, nothing
  runs), `connected` (handshake in the last 180 s, observed by the poller every
  5 s), `down` (had been connected and the handshake went stale, the tunnel
  failed, or the IP check found the VPN shows the real address), and `held`
  (VPN removed: stays stopped until "Start without VPN", persisted in
  settings as `VPNHeld`). While not connected `VPNNetwork` refuses every call,
  closes open connections, and the engine (`reconcile`) stops every torrent
  and **closes its anacrolix client and all sockets**, making new ones when
  allowed; paused flags are never touched. The client is rebuilt on purpose
  for the kill switch (and see below).
- **Pause in place, never drop-and-re-add.** anacrolix 1.61–1.63 kept its tracker
  bookkeeping per (tracker, info hash) for the life of a client and handed every
  later announce result to the *first* torrent added, which is gone once it is
  dropped: a torrent dropped and added again to the same client never got
  tracker peers again (tracker-only/private torrents never finished). Fixed
  upstream in 1.65 (on 1.66.2 since 2026-12-16), and
  `TestAnacrolixTorrentReAddedAfterDropIsTrackerBlind` now skips itself; if it
  ever fails again, the bug is back. The workaround stays as a safety margin
  until 1.66 has run in production for a while (removing it touches pause and
  queue logic, so it's its own change). So pausing,
  queueing and seed rotation `parkRunning` the torrent (no connections, no data;
  its trackers keep being announced to), and anything that has to `stopRunning`
  (drop) a torrent (recheck, move, removal, storage trouble) marks its hash
  stale, so the client is made anew before that torrent runs again.
- **anacrolix can forget to ask a tracker** (1.66.2): `mytimer.Timer` drops an
  update made between its callback returning and the timer being set again,
  so a torrent added right after its client was made may never be announced.
  `wakeTrackers` calls `Reannounce` when no announce has started in 5 s
  (seen as `TestHoldAndReleaseStillGetsTrackerPeers` stuck, 1 run in 20 to 60
  under load). Not reported upstream yet.
- **The stall safeguard** (`builtin/stall.go`, ported from Umbra): anacrolix
  now and then loses a request, and with one seeder the download hangs for
  good. A running download that gets nothing for 2 minutes from peers that
  have pieces has its connections closed and the same peers dialed again:
  once more after a minute, then every 5 minutes while nothing comes.
- **A VPN port is listened on once per tunnel** (`portListener` in `vpn.go`).
  gVisor keeps a port in use for about a minute after its listener closes if
  a peer was connected, so a client made anew couldn't listen and every
  torrent waited.
- **`/health`** answers 503 once the built-in client hasn't answered for a
  minute (`BuiltinHost.Stuck`); `reelkeeper healthcheck` asks it. `/ping`
  only says the web server is up.
- **anacrolix forgets a peer once its connection closes, and asks a tracker
  again only after the tracker's interval** (never sooner than a minute
  from 1.63, whatever the tracker says). So a parked torrent keeps the peers
  it was connected to and gets them back when it runs again
  (`dialablePeers`), and each beat `nudge`s a running torrent that knows
  peers but has none connected: anacrolix up to 1.65 skipped dialling while
  the download speed limiter was in debt and never tried again (1.66 retries
  once it refills; the nudge stays as a free safety margin). Tests that wait
  for a tracker's next announce must allow over a minute.
- **The VPN config is a secret** (it holds the private key): stored sealed
  (`downloadClient.vpnConfig`), never in an API answer, a log line or an error
  message (the parser's tests check this); the API shows `VpnSummary`, which
  has only the derived public key. A stored config that can't be decrypted
  counts as "VPN set up but unreadable", not as "no VPN".
- **anacrolix/torrent ignores the private flag.** The engine itself keeps
  private torrents off the DHT and peer exchange (`private.go`); a version bump
  must keep `TestPrivateTorrentsNeverUseTheDHTOrPeerExchange` passing. Tracker
  failure messages for cleanup's "unregistered" rule come from anacrolix's
  log line "announced" (`trackers.go`), pinned by `TestTrackerMessages`.
- **The built-in client's torrent list is not in backups.** It lives in
  `<data folder>/builtin/` (see docs/backups.md).
- **Usenet downloads share the torrent code through an adapter**
  (`usenetAdapter` in `download/usenet.go`): a Usenet job is read as a
  `Torrent` whose Hash is the job's ID, so the Queue, imports and Pause/Remove
  work for both. A download's `Protocol` says which client holds it
  (`clientFor`); every torrent-only query (moves, Seeding, `ClientChanged`)
  says `protocol <> 'usenet'`, and a record written without a protocol is a
  torrent (the model hook fills it in). Changing the torrent client must
  never touch Usenet downloads (`TestTorrentClientChangeLeavesUsenetAlone`).
- **SABnzbd never deletes a completed job's folder**, even asked to with
  `del_files=1`, so Reelkeeper does after a verified import: only the job's
  own folder inside the category folder (`removeCompletedFolder`). SABnzbd
  also says yes to IDs it doesn't have (pause, delete), so every change is
  checked by listing again, and it files a job with an unknown category
  under its default one, so categories are created and checked first.
- **A Usenet job is finished only at "Completed" in SABnzbd's history**: it
  leaves the queue as soon as it is downloaded and is checked, repaired and
  unpacked in the history first.
- **NZBGet differs from SABnzbd** (`nzbget.go`, checked against 26.3, 24.0 and
  21.1; recorded answers in `testdata/nzbget`):
  - A job stays in NZBGet's *queue* while it is repaired and unpacked, and is
    finished only when it is in its *history* (`SUCCESS/*`; `FAILURE/*`,
    `DELETED/*` and most `WARNING/*` count as failed).
  - Reelkeeper never creates categories there: NZBGet files an unknown
    category under `DestDir/<category>/<job>`. Its `saveconfig` replaces the
    whole config file (and `config`/`loadconfig` list read-only options that
    must be dropped, or NZBGet pauses itself), and a change needs a
    `reload`, so `nzbget.go` only reads settings. The dev-stack test setup is
    the one place that saves them (`isolateNZBGet`).
  - Jobs are added with `DupeMode` FORCE. Otherwise NZBGet's default duplicate
    check takes a release it has seen into its history as `DELETED/COPY`
    without downloading it.
  - Neither `HistoryDelete` nor `HistoryFinalDelete` removes a completed job's
    folder, so Reelkeeper does (`removeCompletedFolder`), then removes the
    history entry with `HistoryFinalDelete` (`HistoryDelete` only hides it).
    A job in the queue goes with `GroupFinalDelete`.
  - KeepHistory 0 (finished jobs vanish) and AppendCategoryDir off (no
    category folder to clean inside) make the connection test refuse.

## Open decisions

Ask Dan, then update this file once each is settled.

- **Anime:** not in 2.0; a later release, from a plan Dan approves.

## Roadmap

Each milestone ends usable and tested. Don't start the next one while the
previous one is half-done.

- **Before going public** (private, 2026-10): milestones M0–M8 (foundation,
  movies and TV libraries, indexers, grab and import, cleanup, Radarr and
  Sonarr compatibility with imports from both, TV downloads, Wanted,
  backups and restore, the backfill queue, TV repacks, Seerr requests
  first, a queue limit), then Queue controls, Transmission, moving
  torrents between clients and Deluge. Version numbers started again at
  the public release; the private ones aren't used publicly.
- **1.0.0** (2026-10-16): the first public release. 1.x continues on
  `main`.
- **2.0.0** (2026-11-28): Usenet (experimental), Jellyfin and Plex next to
  Emby, the contact-sheet redesign and packs of several seasons. Anime
  didn't make it and stays under Later. Other torrent clients only if users
  ask for them. What went into it:
  - **Jellyfin: done** (2026-10-19, on `main`). Its own card next to
    Emby's in Settings → Media servers (both can be on), sharing Emby's
    sender: the same "media updated" call without the `/emby` prefix, and
    the key in `Authorization: MediaBrowser Token="…"`, because Jellyfin
    10.11 can refuse Emby's legacy `X-Emby-Token` and newer versions do by
    default. Never switch it back to the legacy header.
  - **Plex: done** (2026-10-20, on `main`). Its own card (address, token,
    the two paths). Plex's scan needs the library ("section") number, so
    `notify/plex.go` lists `/library/sections` (JSON) and asks the library
    whose folder holds the changed folder (the longest match) to scan just
    that folder (`/library/sections/{key}/refresh?path=`). The token goes
    in the `X-Plex-Token` header, never the address. Test lists the
    libraries and any media folder no library holds (an error when none
    is held). The token is pasted by hand; **"Sign in with Plex" (plex.tv's
    PIN flow) is shelved**: Dan doesn't want a dependency on plex.tv
    (2026-10-20). Naming and scanning already follow Plex's conventions
    (Plex edition tags, "Plex Versions" folders skipped).
  - **Usenet, Part A (SABnzbd): done** (2026-10-22, on `main`). A Usenet
    client next to the torrent client (its own settings group,
    `usenetClient`), migration 23 (`downloads.protocol`), Usenet releases
    win only ties, cleanup removes imported jobs at once and replaces
    failed ones. Tested end to end against the dev stack's fakenews.
  - **Usenet, Part B (NZBGet): done** (2026-10-22, on `main`). A second
    Usenet client on the shared parts: type `nzbget` with a username and
    sealed password in the same `usenetClient` setting (no migration), the
    client in `download/nzbget.go`, a SABnzbd / NZBGet choice on the Usenet
    card, and end-to-end tests against the dev NZBGet.
- **2.1.0** (2027-01): the glass look (docs/redesign-glass.md), adding titles
  by hand removed, and the built-in client's stall safeguard, VPN port fix
  and `/health`. Adding was removed in a minor version on purpose (Dan,
  2027-01-02); the release notes say so at the top.

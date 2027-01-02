# Installing Reelkeeper

Reelkeeper runs as one container. It needs somewhere to keep its own data, a
way to reach your downloads and your media folders, and (optionally) a
PostgreSQL database. This page shows two ways to set it up with Docker
Compose:

- [SQLite](#option-1-sqlite) is the simplest. There is nothing else to run.
- [PostgreSQL](#option-2-postgresql) is for people who already run a
  PostgreSQL server or want the database in a separate container.

Either way, finish with [First-time setup](first-run.md).

Before you start you need:

- Docker with Compose v2.
- A download client: qBittorrent (with its Web UI turned on), Transmission
  4.0 or newer, or Deluge 2.1 or newer (with its web UI running and the Label
  plugin turned on), running somewhere Reelkeeper can reach.
  qBittorrent Enhanced Edition works too (tested with 5.2.4.10). Or none of
  those: Reelkeeper has a [built-in client](#the-built-in-download-client)
  that downloads torrents itself.
- A free [TMDB](https://www.themoviedb.org) account and API key. Reelkeeper
  uses it to identify movies and shows.

## Folders and paths: read this first

Reelkeeper and your download client (qBittorrent, Transmission or Deluge;
"qBittorrent" below stands for any of them) must see your files at **the same paths**.

When Reelkeeper grabs a release, qBittorrent downloads it and tells Reelkeeper
where it saved the files, as a path like `/data/downloads/Some.Movie.2020`.
Reelkeeper then opens that exact path to copy the file into your library.
Reelkeeper has no "remote path mapping" setting, so if qBittorrent says
`/data/downloads/...` then `/data/downloads/...` must also exist inside the
Reelkeeper container and hold the same files.

So mount your folders into the Reelkeeper container at the same paths
qBittorrent uses:

| What | Inside qBittorrent | Inside Reelkeeper |
| --- | --- | --- |
| Downloads | `/data/downloads` | `/data/downloads` (the same) |
| Movies and TV | not needed | `/data/media/movies`, `/data/media/tv` (your choice) |

The paths in this guide (`/data/downloads`, `/data/media`) are only examples.
Use your own, as long as the downloads path matches on both sides. If
qBittorrent runs in a container too, give both containers the same
`/data/downloads:/data/downloads` mount.

Imports always **copy** the file and leave the original alone, so the torrent
keeps seeding. Your download folder and your media folder do not need to be on
the same disk.

Reelkeeper also watches how much room is left on the download disk (Settings
→ Cleanup, *Keep at least (GB) free*), and it measures that at the download
folder inside its own container. So mount the real download disk there, as
above. A folder that only exists inside the container would report the
container's disk, not the one your downloads fill.

With the [built-in client](#the-built-in-download-client) there is no other
program to agree with: its downloads are inside the Reelkeeper container, so
Reelkeeper can always open them. You still mount the download folder from your
server, so the files survive the container.

## Option 1: SQLite

Create a folder for the stack and put two files in it.

`compose.yaml`:

```yaml
services:
  reelkeeper:
    image: ghcr.io/saltglass/reelkeeper:X.Y.Z
    container_name: reelkeeper
    restart: unless-stopped
    user: "1000:1000"
    environment:
      TZ: America/New_York
      REELKEEPER_SECRET_KEY: ${REELKEEPER_SECRET_KEY:?REELKEEPER_SECRET_KEY must be set}
    ports:
      - "7676:7676"
    volumes:
      - ./config:/config
      - /data/downloads:/data/downloads
      - /data/media:/data/media
```

`.env` (next to `compose.yaml`; Compose reads it automatically):

```
REELKEEPER_SECRET_KEY=paste-a-long-random-value-here
```

Make up the key with `openssl rand -hex 32`, and read
[The secret key](#the-secret-key) before you start.

Then:

```sh
mkdir config
sudo chown 1000:1000 config      # the same numbers as "user:" above
docker compose up -d
```

Open `http://<your-server>:7676`. The first visit asks you to create the
administrator account. Reelkeeper then opens on its Home page, which lists
what is left to set up until it is done; [First-time setup](first-run.md)
goes through it.

The folder mounted at `/config` must be writable by the `user:` above, on
Postgres installs too (the secret key, backups and indexer definitions live
there). A bind mount like `./config` gets that from the `chown`. A Docker
*named* volume is created owned by root, so either `chown 1000:1000` its
folder or use a bind mount instead; otherwise Reelkeeper stops at startup
and says it can't write to its data folder.

Replace `X.Y.Z` with a version from the
[releases page](https://github.com/saltglass/reelkeeper/releases). Use an
exact version tag, not `latest`, so you decide when Reelkeeper changes.

Notes on the example:

- `restart: unless-stopped` matters. Reelkeeper stops itself after you ask
  for a [restore](backups.md), and relies on Docker starting it again.
- `TZ` sets the time zone used for the daily backup time and for "today" in
  the grab counts. Without it the container uses UTC.
- The `./config` folder holds the database, so keep it somewhere you back up.

## Option 2: PostgreSQL

This example starts PostgreSQL next to Reelkeeper. If you already have a
PostgreSQL server, leave out the `postgres` service, create an empty database
and a user that owns it, and point `REELKEEPER_DB` at it.

`compose.yaml`:

```yaml
services:
  reelkeeper:
    image: ghcr.io/saltglass/reelkeeper:X.Y.Z
    container_name: reelkeeper
    restart: unless-stopped
    user: "1000:1000"
    depends_on:
      postgres:
        condition: service_healthy
    environment:
      TZ: America/New_York
      REELKEEPER_SECRET_KEY: ${REELKEEPER_SECRET_KEY:?REELKEEPER_SECRET_KEY must be set}
      REELKEEPER_DB: postgres://reelkeeper:${POSTGRES_PASSWORD:?POSTGRES_PASSWORD must be set}@postgres:5432/reelkeeper?sslmode=disable
    ports:
      - "7676:7676"
    volumes:
      - ./config:/config
      - /data/downloads:/data/downloads
      - /data/media:/data/media

  postgres:
    image: postgres:18-alpine
    container_name: reelkeeper-postgres
    restart: unless-stopped
    environment:
      POSTGRES_USER: reelkeeper
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD:?POSTGRES_PASSWORD must be set}
      POSTGRES_DB: reelkeeper
    volumes:
      - postgres:/var/lib/postgresql
    healthcheck:
      test: ["CMD", "pg_isready", "-U", "reelkeeper", "-d", "reelkeeper"]
      interval: 5s
      timeout: 3s
      retries: 20

volumes:
  postgres:
```

`.env`:

```
REELKEEPER_SECRET_KEY=paste-a-long-random-value-here
POSTGRES_PASSWORD=choose-a-password-with-only-letters-and-numbers
```

Use only letters and numbers in the password. It sits inside a web address
(`postgres://user:password@host/...`), and characters like `@` or `/` would
break it.

The database address looks like this:

```
postgres://USER:PASSWORD@HOST:5432/DATABASE?sslmode=disable
```

`postgresql://` works too. Reelkeeper creates and upgrades its own tables on
every start; it only needs a database it may create tables in. Remove
`?sslmode=disable` if your server uses TLS. Reelkeeper is tested against
PostgreSQL 18.

You still mount `/config` with PostgreSQL. It holds the generated or
downloaded files Reelkeeper keeps outside the database (see
[The data folder](#the-data-folder)), and it is the default place for
[backups](backups.md).

## The built-in download client

Instead of running qBittorrent, Transmission or Deluge, you can let Reelkeeper
download torrents itself. In
Settings → Download Client, choose **Built-in** and give it a download folder.
You can switch between it and the other clients at any time; Reelkeeper moves
the torrents it is working on and nothing is downloaded again.

What to set up in Compose:

```yaml
    ports:
      - "7676:7676"
      - "6881:6881/tcp"
      - "6881:6881/udp"
    volumes:
      - ./config:/config
      - /data/downloads:/data/downloads
      - /data/media:/data/media
```

- **The port.** Peers connect to the built-in client on its *listen port*
  (6881 unless you change it in the settings). Publish it, TCP **and** UDP, as
  above. Without that Reelkeeper can still download, but it finds fewer peers
  and can upload less. It never asks your router to open a port for you (no
  UPnP or NAT-PMP): if you want the port reachable from outside your home, you
  forward it on the router yourself. (With a [VPN](#a-vpn-for-the-built-in-client-wireguard)
  this port is not used; see *Forwarded ports* there.)
- **The download folder** is a path inside the container, such as
  `/data/downloads/reelkeeper`. It must exist and be writable by the `user:`
  you run Reelkeeper as; Reelkeeper checks when you save and when you press
  Test. Imports read the files from there, so they must be mounted (see the
  top of this page) and not a folder only the container can see.
- **The data folder** gets a `builtin/` folder of its own: the list of
  torrents (`state.db`), which pieces are good, and a copy of each `.torrent`
  file. [Backups](backups.md) do not include it, just as they do not include
  an external client's torrent list. If you lose it, the files are still in
  your download folder, but the torrents are gone from the client.
- **How many at once.** Max active downloads (3) is how many unfinished
  torrents download together; the rest wait in the Queue in order, and *Move
  to top* puts one first. Max active seeding torrents (25, 0 for no limit)
  does the same for finished ones. Speed limits are under *Show advanced*.
- **Memory.** Each torrent the built-in client holds takes about **1 MB** of
  memory (a typical movie or season torrent of 1,000–2,000 pieces), whether
  it is seeding or waiting for a seeding slot, so the seeding limit hardly
  changes it: how many torrents the client holds does. On top of what
  Reelkeeper itself uses, 50 torrents add about 50 MB and 100 about 100 MB,
  with short peaks about a quarter higher. Cleanup removing torrents once
  their seeding goals are met keeps the number down, and a restart frees the
  memory of torrents waiting for a slot until they get one. If you keep more
  than about 100 torrents seeding, an external client such as qBittorrent
  is the better fit. (Measured with `just load-builtin`.)
- **Private trackers.** The built-in client uses the DHT and peer exchange
  only for public torrents; a private torrent only talks to the peers its
  tracker gives it. It identifies itself as anacrolix/torrent, which some
  private trackers do not allow: check yours before using it for private
  torrents.
- **Cleanup works the same.** Reelkeeper's cleanup and seeding goals use the
  built-in client like any other. There are no ratio limits inside it: a
  torrent stops seeding when cleanup says so, or when it is beyond the
  seeding cap. Torrents waiting for a seeding slot are not uploading and do
  not gain seeding time.
- **A VPN is optional**, and is described next. Without one, the built-in
  client's traffic leaves from your server directly and peers see its real IP
  address; Settings → Download Client says so in red.

### A VPN for the built-in client (WireGuard)

The built-in client can send everything it does through a WireGuard VPN, with
a **kill switch**: if the VPN drops, every download stops, so nothing leaks.

**What you need.** A WireGuard config file from your VPN provider (Mullvad,
Proton VPN, AirVPN and most others offer one: look for "WireGuard
configuration" or "Generate config", and pick the WireGuard file, not
OpenVPN). It is a small text file, usually called something like `wg0.conf`,
that starts with `[Interface]`. It holds a private key, so keep it to yourself.
In Settings → Download Client → *VPN (WireGuard)*, drop the file on the box,
press **Upload file**, or press **Paste config** and paste its text. Reelkeeper
checks it as soon as you give it, shows what it holds (the server, your
tunnel address, the DNS servers, your *public* key, and any warnings), and
keeps it when you press Save. The private key is stored encrypted, never shown
again, and never sent back to your browser.

**What the kill switch does.**

- With a VPN, the built-in client has no other road to the internet: its
  connections, name lookups and UDP traffic are all made inside the VPN. If
  the VPN can't start, the built-in client doesn't start either; it never falls
  back to your normal connection.
- The VPN is *connecting* until the server answers, *connected* while the
  server has answered in the last three minutes, and *down* after that (or if
  the VPN fails). While it is connecting or down, every torrent is stopped and
  every connection is closed. Nothing starts at launch until the VPN is
  connected, and nothing is lost: when the VPN is back, exactly the torrents
  that were running start again (the ones you paused stay paused). While they
  are held, torrents show as *Queued*, and Activity → Queue says "VPN down:
  the built-in client's downloads are stopped until it reconnects."
- A small indicator under the app's name in the sidebar shows the VPN's state
  on every page (*VPN connected*, *VPN connecting*, *VPN down* or *Downloads
  held*) and links to Settings → Download Client. The Home page lists the
  VPN as a problem while it is down, still connecting or held.
- If the VPN has been down for ten minutes, Reelkeeper sends one notice (the
  same channels as its other problems: the pop-up, email if you set it up, the
  webhook), and one when it is back.
- Removing the VPN asks first, because peers will then see your real IP. Its
  downloads then stay stopped until you press **Start without VPN**, so a slip
  of the mouse doesn't start downloading in the open. That hold survives a
  restart.
- If the stored VPN config can't be read any more (you changed
  `REELKEEPER_SECRET_KEY`), the built-in client stays stopped; upload the file
  again.

**The addresses.** The status card shows the address peers see and, in muted
text, your real one. To find them, Reelkeeper asks Cloudflare's
`https://1.1.1.1/cdn-cgi/trace` page (a page that only says which address you
visited from), once over your normal connection and once through the VPN.
This happens **only while the Settings → Download Client page is open**; the
answers are kept for five minutes, and **Check again** asks again (at most once
in 30 seconds). Nothing else in Reelkeeper contacts Cloudflare for this. If both
addresses are the same, the VPN isn't hiding anything: the card turns red,
reads "Peers would see your real IP: the VPN isn't hiding it", and the client
stops, the same as when the VPN is down (it starts again once a later check
shows two different addresses). Because the check runs only while the page is
open, that safeguard needs the page open; the kill switch for a dropped VPN
does not.

**Forwarded ports.** Without help, other peers can't connect *to* you through
a VPN; Reelkeeper can still download and upload over the connections it
makes. If your provider gives you a forwarded port (Proton VPN and AirVPN do),
enter it as **Forwarded port**: peers can then connect to it, TCP and UDP. The
*Listen port* above is not used while a VPN is set up, and you don't publish
anything from the container for it.

**No extra privileges.** The VPN runs entirely inside Reelkeeper (WireGuard in
userspace, with its own small network stack). It needs no `NET_ADMIN`, no
`/dev/net/tun`, no host networking and no changes to your container's network.
The only thing that leaves the container is WireGuard's own encrypted UDP
traffic to the VPN server. If the config names the server by name rather than
by address, that name is looked up once through your normal DNS when the VPN
starts (and again if the VPN drops and the server may have moved), because
there is no tunnel yet to ask through; nothing else is ever looked up outside
the VPN.

A few things in a provider's file are ignored on purpose: `PostUp`, `PreUp`,
`Table` and the like (Reelkeeper changes no routes and runs no commands), and
if `AllowedIPs` doesn't cover everything it warns you, because Reelkeeper
sends all of the built-in client's traffic through the VPN regardless. The
`PersistentKeepalive` is set to 25 seconds when the file has none, which is
what keeps the connection status current. One peer only, which is what VPN
providers give you.

## The settings (environment variables)

These are the only settings that live outside the app. They are needed before
Reelkeeper can open its database. Everything else is edited in the web UI.

| Variable | Default | What it does |
| --- | --- | --- |
| `REELKEEPER_DB` | `reelkeeper.db` inside the data folder | Where the database is. Either a SQLite file path or a `postgres://` address. |
| `REELKEEPER_PORT` | `7676` | The port Reelkeeper listens on inside the container. A number from 1 to 65535. |
| `REELKEEPER_URL_BASE` | empty | A path prefix, such as `/reelkeeper`, if you serve Reelkeeper below a sub-path of a web address instead of on its own name. Leave empty if you use a hostname like `reelkeeper.example.com`. |
| `REELKEEPER_DATA_DIR` | `/config` in the image (`./data` when run outside Docker) | The data folder. See below. |
| `REELKEEPER_SECRET_KEY` | none; a key is generated and saved in the data folder | Scrambles the passwords and keys Reelkeeper stores. At least 16 characters. See below. |
| `REELKEEPER_RESET_AUTH` | unset | Set to `true` to turn password sign-in back on when you are locked out. See [Signing in](sign-in.md#getting-back-in). Remove it afterwards. |

The image also reads the usual `TZ` time zone variable.

A bad value (for example a port of `abc`) stops Reelkeeper at startup with a
message saying which variable is wrong.

## The secret key

Reelkeeper stores logins for your trackers, qBittorrent, email, Emby,
Jellyfin and Plex, plus your single sign-on secret and API key. They are
stored scrambled ("sealed") with `REELKEEPER_SECRET_KEY`.

- **Set it yourself.** If you leave it out, Reelkeeper makes a random key and
  saves it as `secret.key` in the data folder, and writes a warning in the log.
  That works, but then the key and the database sit in the same folder.
- **Keep a copy somewhere else**, such as a password manager. The key is not
  part of a [backup](backups.md). If you lose it, everything else (your
  library, profiles, history) survives, but you have to type in every stored
  password again.
- **Do not change it** once Reelkeeper is in use. With a different key, the
  stored passwords can no longer be read. Settings → Security shows a warning
  if that happens; putting the old key back fixes it.
- A restore only accepts a backup made with the same key.

## The data folder

The image keeps its data in `/config` (that is what `REELKEEPER_DATA_DIR` is
set to). It contains:

- `reelkeeper.db`: the database, when you use SQLite.
- `secret.key`: only if you did not set `REELKEEPER_SECRET_KEY`.
- `definitions/`: the tracker definitions Reelkeeper downloads for the
  Indexers page. It can be rebuilt, so it does not need backing up.
- `backups/`: where [backups](backups.md) go, unless you choose another folder.
- `builtin/`: only if you use the [built-in download client](#the-built-in-download-client).
  Its torrent list and piece records. Not part of a backup; keep it if you
  want the client to remember its torrents.

Always mount `/config` from your server (`./config:/config` above). Without a
mount, everything is lost when the container is replaced.

## Running as a particular user

The image has no shell and runs as an unprivileged user by default. Use
`user: "UID:GID"` in Compose to run as the user that should own your files.
That user needs:

- **write** access to the `/config` folder,
- **write** access to your media folders (so Reelkeeper can add and rename
  files there), and
- **read** access to the download folder.

If a folder is on a NAS that forces its own owner on every file, use that
owner's numbers. Reelkeeper never changes file owners or permissions itself.

If you see "permission denied" in the log, the numbers in `user:` and the
folder's owner do not match.

## The image has no shell

The container image holds only the Reelkeeper program. There is no `sh`, no
`curl`, and no package manager, so `docker exec -it reelkeeper sh` will not
work. Everything you need is a Reelkeeper command, run like this:

```sh
docker exec reelkeeper /reelkeeper version
docker exec reelkeeper /reelkeeper reset-auth
```

The commands are `serve` (the default), `migrate`, `reset-auth`,
`healthcheck`, `probe` and `version`.

The health check is built into the image. It runs
`/reelkeeper healthcheck`, which asks Reelkeeper's own `/health` page whether
it is alive and exits with a failure if not. It also fails when the built-in
download client has stopped answering for a minute, which restarting
Reelkeeper fixes. If you want to write it yourself in
Compose:

```yaml
    healthcheck:
      test: ["CMD", "/reelkeeper", "healthcheck"]
      interval: 30s
      timeout: 5s
      retries: 3
      start_period: 20s
```

`/ping` only says the web server is up. Neither page needs a sign-in or
contacts any other service.

## Reverse proxy and HTTPS

Reelkeeper speaks plain HTTP. To reach it over HTTPS from outside your home,
put a reverse proxy in front (Traefik, Caddy, nginx and so on) that forwards
`reelkeeper.example.com` to port 7676. Then tell Reelkeeper about the proxy
under Settings → Security → Reverse proxies. This is required for single
sign-on and for the bypass list to work safely. See
[Signing in](sign-in.md#reverse-proxies-and-the-url-base).

## Updating

1. In Reelkeeper, open System → Backups and choose Back up now. (If you have
   not read about backups yet, see [Backups](backups.md).)
2. Read the notes for the new version on the
   [releases page](https://github.com/saltglass/reelkeeper/releases). They
   list what changed and anything you need to do.
3. Change the version tag on the `image:` line of `compose.yaml`.
4. Run `docker compose pull && docker compose up -d`.

Updates within 1.x (for example 1.2.5 to 1.3.0) need no changes to
`compose.yaml` other than the tag, and keep your database as it is.

Reelkeeper upgrades its database on startup. On SQLite it first saves a copy
of the old database file into the backups folder (a file named like
`reelkeeper-pre-migrate-v12-20260101-120000.db`; the newest three are kept).

Going back to an older version is not supported. If an update goes wrong,
put the old image tag back and restore the backup you made in step 1.

Once it is running, System → Status shows the version, and so does
`docker exec reelkeeper /reelkeeper version`.

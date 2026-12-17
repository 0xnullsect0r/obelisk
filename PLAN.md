# Obelisk: PLAN (APPROVED by Ari, 2026-12-14)

**Obelisk** is a self-hostable, single-owner media system. One docker compose stack runs Jellyfin, the
*arr family, a VPN'd download client, Soulseek, a disc ripper and **Obelisk itself**. Obelisk is the only
thing exposed, and it gives a **native** UI in the shared nullsector style (dark, square, one accent):
library, playback, requests/search, downloads, disc ripping and settings, all driven through the backend
services' APIs. There are no iframes and no embedded copies of other UIs, and Ari never sees a backend
UI or an API key.

- **Instance:** `https://obelisk.nullsect0r.dev` on Ari's home Proxmox (`proxmox-host`), reached via the Tailscale hop from NPM on `proxy`. The passkey sign-in is here.
- **Android app:** Obelisk for Android (Kotlin + Compose + Media3, same pattern as Lapboard's `apps/android`). It does full playback, offline downloads and full stack management, pairs with an instance URL, and ships through a Google Play closed test via the shared tester system.
- **Product site:** `https://obelisk.aricummings.com`, a tenant **fully integrated** into the unified aricummings.com system (shared api/admin/compose on Web LXC 60635, shared brand components, CrossNav, tester system), not a standalone site (§12).
- **Repo:** `0xnullsect0r/obelisk` (local working dir: `~/Projects/media-stack`, rename to `~/Projects/obelisk` at M1). Licence: **Anti-Capitalist Software License (ACSL v1.4)** (Ari, 2026-12-14). Note: source-available, not OSI open source. README says so.
- Scope from day one: **movies, TV and music in one library set**, plus CD/DVD ingest.

> Status: **APPROVED 2026-12-14.** Ari's final answers: wipe sde, sdg, sdf, sdd **and sdc (old ESXi/VMFS, not needed)**. VPN **off by default**, only used when switched on in Settings, and then with Ari's **ProtonVPN** (Proton account). Licence ACSL. Magenta accent and the other defaults in §18 accepted. Usenet skipped for now.

---

## 1. Facts found (read-only, 2026-12-14)

**proxmox-host**: Dell PowerEdge R420, PVE 9.2.24, tailscale `proxmox` 100.115.168.13
- 2× Xeon E5-2430 (Sandy Bridge), 24 threads, 125 GiB RAM (~60 GiB free).
- **No GPU and no iGPU** (Matrox BMC VGA only; Xeon E5 has no QSV). All transcoding is CPU.
- Disks:

| dev | size | now |
|---|---|---|
| sdh 1 TB MX500 SSD | boot | `local` root **97% full**: the cause is `/opt/minerig` (72 GB) on the host root, *not* media. Flag to Ari, don't touch. `local-lvm` thin ≈570 GB free |
| sda 447 GB SSD | dir `sda` | 16% used (HA VM 114, Windows VM 610 2nd disk, NextCloud empty disk) |
| sdb 447 GB SSD | dir `sdb` | 86% used, almost all **VM 610 slate-rain-winbuild** (378 GB, running; not ours) |
| sdc 447 GB SSD | – | old **VMFS** partition (ESXi leftover) |
| sdd 447 GB SSD | – | empty GPT |
| sde, sdg 2 TB 5400rpm HDD | – | look empty |
| sdf 2 TB 5400rpm HDD | dir `sdf` | 6.5 GB of ISOs/templates (incl. ISOs VM 610 mounts) |

- **NAS / NextCloud = VM 117** (stopped): 32 GB OS disk on local-lvm + 440 GB qcow2 on sda + 445 GB qcow2 on sdb, but **only ~300 MB allocated on each data disk**, so they are effectively empty. Deleting it frees ~1 GB of real space (and 32 GB thin), not terabytes. The "lots of storage" is really the 3× 2 TB HDDs, which are already free. NPM has a `nextcloud.nullsect0r.dev` host that will go too.
- Optical: **sr1 = Apple SuperDrive** (USB 05ac:1500, on a root-hub port, so full port power). **sr0 = TSSTcorp SU-208BB**, the R420's internal slim SATA DVD writer.

**proxy** (Grace VM 60604, tailscale 100.82.162.109): NPM `jc21/nginx-proxy-manager:latest` (`proxy-app-1`), state in `/root/Proxy/{data,letsencrypt}` (sqlite). Both `*.aricummings.com` and `*.nullsect0r.dev` have **wildcard DNS** to 23.161.184.9, so new hostnames need only an NPM proxy host and cert. Neither `obelisk.*` host exists yet.

**Name check:** no media or self-hosting software is named Obelisk (GitHub hits: an isometric JS lib, a Haskell framework, a workflow runtime, a Mac game launcher). OK.

## 2. Architecture

```
 Internet ──443──> NPM (proxy, Grace) ──tailnet──> VM 120 "obelisk" (home R420)
                   obelisk.nullsect0r.dev           │
                                                    ▼  :8443 on tailscale0 only
                                       ┌──── obelisk-web (Next.js) ── gateway + UI + passkey auth
                                       │       │ internal docker network "backend" (no published ports)
                                       │       ├── jellyfin    (internal, API only)       
                                       │       ├── sonarr  radarr  lidarr(+Tubifarry)  prowlarr  bazarr
                                       │       ├── gluetun ── qbittorrent  (and slskd)
                                       │       ├── arm (disc ripper, /dev/sr*, /dev/sg*)
                                       │       ├── beets (music tagging worker)
                                       │       └── recyclarr (cron)
                                       └── obelisk-worker (provisioner, job runner, disc-agent, SSE events)
```

- **Only `obelisk-web` publishes a port**, bound to the VM's tailscale IP. Every backend is reachable only on the internal docker network. Break-glass admin access is `ssh` + `docker compose exec`/an SSH tunnel, never a public route.
- Requests are **native**: Obelisk searches via Radarr/Sonarr/Lidarr *lookup* APIs (TMDB/TVDB/MusicBrainz-backed) and adds items directly. **Seerr is dropped**: single user, no approval workflow needed, one fewer service.

## 3. Decisions

| Topic | Decision | Why |
|---|---|---|
| Guest | One **Debian 13 VM** (VMID 120, `obelisk`), docker compose | USB passthrough gives the guest its own udev (disc insert, SuperDrive unlock, eject), which ARM needs. No GPU, so nothing gained from LXC |
| VM size | 12 vCPU (`host`), 24 GB RAM, 64 GB OS + 200 GB `appdata` on local-lvm | Leaves headroom for HA + Windows build VM |
| Media pool | sde+sdg data (mergerfs, ≈3.6 TB) + sdf **SnapRAID** parity | One disk can fail. Grows by adding a disk |
| Scratch | sdd SSD → `/scratch` (incomplete downloads, raw rips, offline-transcode cache). sdc SSD (wiped, ESXi gone) → `/fast` for Jellyfin metadata/images + transcode temp | Keeps random I/O off laptop HDDs |
| Tree | TRaSH layout `/data/{torrents,soulseek,usenet,import,media/{movies,tv,music}}` | Hardlink imports |
| Transcode | CPU only. Profiles favour **direct play** (Recyclarr TRaSH 1080p WEB, no 4K/remux). Web player asks Jellyfin for direct play/remux first | Sandy Bridge manages ~1–2 1080p software transcodes. Optional later: low-profile **Intel Arc A310** in the R420 riser for QSV (H.264/HEVC/AV1) |
| Clients | **Obelisk web + Obelisk Android app** (Ari, 2026-12-14). Stock Jellyfin apps are **not** proxied in v1 (§5.3) | One UI everywhere, one auth model, smallest public surface |
| Auth | Single owner, **passkey** on web (WebAuthn, `@simplewebauthn/server` like Lapboard), RP ID `obelisk.nullsect0r.dev`. Android pairs once with a **scoped, revocable device token** issued from web Settings | Matches the Aetheris/Lapboard single-user model |
| Discs | **Wrap ARM** (official image 2.23.x), don't fork. Obelisk owns the udev hook, the auto/manual mode, post-processing and the UI | ARM already does abcde+MusicBrainz and MakeMKV+HandBrake |
| Music | Lidarr (plugins branch) + **Tubifarry** (slskd as indexer/client, metadata fallback) → **beets** (MusicBrainz tags, ReplayGain, art). FLAC is master, no lossy re-encode. Jellyfin transcodes audio on the fly for clients | "One grabs, one normalises" pattern. Soularr is the fallback if Tubifarry breaks |
| App stack | Next.js 16 / React 19 / TypeScript + SQLite (better-sqlite3), worker in Node. Brand vendored via a `sync-brand.sh` like Lapboard's | Same as Lapboard |
| VPN | **Off by default.** Settings → Sources → "Route downloads through VPN" toggle. When on, the worker writes the ProtonVPN creds from `.env` into gluetun and recreates qbittorrent+slskd with `compose --profile vpn -f compose.vpn.yaml up -d`. The kill-switch applies while on. The UI shows the current egress IP/state | Ari's choice |
| Secrets | Generated by tooling, **stored in Proton Pass via `pass-cli`**, materialised on the node with `pass-cli inject` (§7) | Ari's standing rule |

## 4. Services (single `compose.yaml`)

| Service | Image (pin tags) | Notes |
|---|---|---|
| obelisk-web | built (`ghcr.io/0xnullsect0r/obelisk-web`) | UI + gateway + auth. Publishes `${TS_IP}:8443` (HTTP; TLS ends at NPM) |
| obelisk-worker | built | provisioner, job queue, disc-agent receiver, health poller, backups trigger. Has the docker socket **read-only via a socket proxy** (tecnativa/docker-socket-proxy, exec allowed only for `arm`) |
| jellyfin | `jellyfin/jellyfin:10.11.x` | Internal only. Libraries Movies/TV/Music. Admin user + non-admin `owner` user (Obelisk plays as `owner`) |
| sonarr / radarr | lscr.io linuxserver | API key pre-seeded in `config.xml` before first start. AuthenticationMethod `External`, reachable only internally |
| lidarr | linuxserver `nightly` (plugins) | + Tubifarry plugin |
| prowlarr | linuxserver | Synced to the three arrs. **No indexers configured** (Ari adds them in Obelisk Settings → Sources) |
| bazarr | linuxserver | Subtitles for Sonarr/Radarr, auto |
| recyclarr | ghcr.io/recyclarr/recyclarr | TRaSH profiles, nightly |
| gluetun | qmcgaw/gluetun | **Only when VPN is ON in Settings.** ProtonVPN WireGuard (`VPN_SERVICE_PROVIDER=protonvpn`, port forwarding on), creds from Ari's Proton account via Pass. Compose profile `vpn` |
| qbittorrent | linuxserver | VPN off: normal backend network. VPN on: `network_mode: service:gluetun` (override file). Password hash pre-seeded |
| slskd | slskd/slskd | Soulseek creds from Pass. Routed through gluetun when VPN is on |
| sabnzbd | *not in v1* (Usenet skipped). Can be added later | |
| beets | linuxserver/beets | Driven by worker (`docker exec`-free: small HTTP shim or worker runs `beet` in its own image) |
| arm | automaticrippingmachine/automatic-ripping-machine:2.23.x | devices `/dev/sr1` (+`/dev/sr0` stretch), matching `/dev/sg*`. Web UI not exposed |
| socket-proxy | tecnativa/docker-socket-proxy | Least-privilege docker API for worker |

**Sourcing (stated plainly):** the stack ships with **no indexers, trackers or Usenet servers**. Prowlarr, qBittorrent and slskd are general-purpose tools. Ari adds sources himself in Obelisk Settings → Sources (Obelisk wraps Prowlarr's indexer schema API). The builder must not pre-load any tracker definitions. Legal sources the UI supports first-class: own discs (ARM), **Import** drop folder (Bandcamp purchases, Internet Archive / public domain, his existing library) watched by the worker, Usenet provider, Soulseek.

## 5. Gateway, auth and clients

### 5.1 Owner auth (web UI)
- First run: worker prints nothing secret. A one-time **setup token** is generated, stored in Pass (`Obelisk / setup-token`), and is valid for 30 min. `/setup?token=` registers the first passkey. Afterwards setup is closed. More passkeys can be added from Settings; **recovery codes** (10) go to Pass.
- Sessions: opaque ID in SQLite, cookie `__Host-obelisk` (Secure, HttpOnly, SameSite=Lax), 30-day sliding, revocable list in Settings. CSRF via SameSite + Origin check on mutations. Rate-limit auth endpoints.
- Self-hosters get the same flow (setup token printed to `docker logs` when no Pass integration is configured).

### 5.2 Backend API access
- The Obelisk server holds every backend API key (Jellyfin admin key, arr keys, qBit, slskd, ARM). The browser **never** sees one. All UI calls go to `/api/*` on Obelisk, which proxies typed calls server-side.
- Media streams: `/api/stream/*` proxies Jellyfin HLS/progressive streams (`/Videos/{id}/master.m3u8`, `/Audio/{id}/universal`) using the owner session. Jellyfin is called with the owner user's token, which the server keeps. Range and HLS segments pass through unbuffered.

### 5.3 Devices (Android app) and third-party clients
- **Pairing** (same pattern as Ari's other apps): the app asks for the instance URL (default `https://obelisk.nullsect0r.dev`). Web Settings → Devices → "Pair a device" shows a QR + short code (valid 5 min). The app scans or types it and gets a **device token** (random 256-bit, stored hashed server-side, kept in Android Keystore-backed storage). The token is scoped to `/api/*` + `/api/stream/*`. Settings → Devices lists each device (name, last seen) with **Revoke**. Device tokens can never add passkeys, create pairing codes or read secrets.
- The Android app is a client of the **same `/api/*`** as the web UI. No Jellyfin/arr URL or key ever reaches the phone.
- **Stock Jellyfin/Subsonic apps: not in v1.** A filtered `/jellyfin` passthrough is not nearly free: it needs an admin-endpoint denylist, a Quick Connect flow and more public attack surface. Revisit only if a real need appears (e.g. a TV with no Obelisk app). The design note stays in `docs/` as an option.

## 6. Obelisk UI (native, shared design)

Pages (desktop + phone, shared brand, `data-project="obelisk"`):
1. **Home**: continue watching, recently added (movies/TV/music), active downloads strip, disc status chip.
2. **Library**: Movies / Shows / Music (artists, albums, playlists). Grid + detail pages from Jellyfin items API (images via proxied `/Items/{id}/Images`). Search across the library.
3. **Player**: video via **hls.js** + Jellyfin PlaybackInfo (direct play → remux → transcode), subtitles (Bazarr/embedded), audio-track pick, resume position reported back (`/Sessions/Playing*`). Persistent **music player** bar with queue, gapless where direct-playable, Media Session API for lock-screen controls.
4. **Discover / Request**: one search box covering movies (Radarr lookup), shows (Sonarr lookup), artists/albums (Lidarr lookup). "Get" adds with default quality profile + root folder. Status badges: In library / Wanted / Downloading.
5. **Downloads**: merged queue from Radarr/Sonarr/Lidarr queue + qBittorrent + slskd (progress, ETA, speed), pause/resume/remove, VPN state (gluetun control API: public IP, forwarded port), history and failed imports with retry/"pick release" (manual search via arr `release` API).
6. **Discs**: per-drive state (empty / disc: type + label / ripping % / done), **Import this disc**, **Eject**, **Auto-archive** toggle, current ARM job log tail, history, **Review** queue (unidentified rips → name/year/type form → moved and refreshed).
7. **Settings**: Sources (indexers via Prowlarr, Soulseek, Usenet, VPN status), Quality defaults, Libraries & storage (pool/scratch free space, SnapRAID last sync/scrub, disk SMART), Devices (pair, revoke), Passkeys & sessions, Backups (last run, run now), Services health (each container, versions).

API contract: `/api/*` is versioned (`/api/v1`), documented as OpenAPI in `docs/api.yaml`, and used by both web and Android. Stream endpoints accept either the web session cookie or a device bearer token. Downloads for offline use go through `/api/v1/offline/{itemId}` (original file if direct-playable on Android, else a server-side transcode to a target profile, H.264/AAC 720p/1080p or Opus/AAC for music, cached on `/scratch` and rate-limited, since the CPU is the constraint).

Live updates: SSE `/api/events` fed by the worker (polls the arrs/qBit every 2–5 s while a page is open, plus ARM webhooks, Jellyfin websocket).

## 7. Provisioning & secrets (Proton Pass)

- **STANDING RULE:** every credential Obelisk's build creates (Jellyfin admin + owner user, arr API keys, qBittorrent, slskd, ARM, Prowlarr, VPN, MakeMKV key, Soulseek login, setup token, recovery codes, NPM-side nothing new) is **saved in Ari's Proton Pass with `pass-cli`** (vault `Obelisk`, one item per service). It is never pasted in chat, never committed, and never shown in the Obelisk UI.
- Mechanism: `deploy/secrets.sh` (run on Ari's workstation where `pass-cli` is logged in) generates random values → `pass-cli item create …` into vault `Obelisk` → `pass-cli inject -i deploy/env.tmpl -o -` (template holds only Pass references) → streamed over ssh to `/opt/obelisk/.env` (0600 root). The repo holds `env.tmpl` + `.env.example` only.
- Values the user brings (VPN account, Soulseek account, MakeMKV key, Usenet): Ari puts them into Pass himself (or `ask_human` at build), and `secrets.sh` only references them.
- **First-run provisioner** (obelisk-worker, idempotent, re-runnable): writes arr `config.xml` API keys + `AuthenticationMethod=External` before first start. Completes the Jellyfin startup wizard via `/Startup/*`, creates the admin + `owner` user and API key, creates libraries, sets known proxies. Sets the qBittorrent password hash, save paths and categories. Links Prowlarr → arrs, arrs → qBit/slskd (download clients), root folders, quality profiles (Recyclarr), Bazarr → Sonarr/Radarr, Lidarr metadata profile + Tubifarry install, ARM config. Each step checks state first, so reruns are safe. The results land in the Settings → Services page.

## 8. Music pipeline
- Lidarr monitors artists/albums requested in Obelisk. Sources: Prowlarr indexers + Tubifarry (slskd). Downloads land in `/data/soulseek` or `/data/torrents/music`. Lidarr imports to `/data/media/music`.
- beets (worker-triggered on Lidarr "on import" webhook and for `/data/import/music` and CD rips): MusicBrainz match, `replaygain` (rsgain), `fetchart`/`embedart`. **Never** lossy → lossy. Unmatched → Review.
- Optional (off): `beets convert` Opus 128k mirror for devices that need files.
- Lidarr metadata outages (as in 2025): Tubifarry's extra metadata sources as a fallback. Document a switch to a community metadata server if it recurs.

## 9. Disc ingest (ARM + Obelisk)
- **Host:** `qm set 120 -usb0 host=05ac:1500`. Internal SATA drive sr0 is a **stretch goal** (try SCSI-generic passthrough. Drop it if CDDA/MakeMKV raw reads fail).
- **SuperDrive unlock** in VM, `/etc/udev/rules.d/90-superdrive.rules` (sources agree on sg3_utils `sg_raw … EA 00 00 00 00 00 01`, and newer sg3_utils need `--cmdset=1`):
  `ACTION=="add", KERNEL=="sr[0-9]*", SUBSYSTEMS=="usb", ATTRS{idVendor}=="05ac", ATTRS{idProduct}=="1500", RUN+="/usr/bin/sg_raw --cmdset=1 /dev/%k EA 00 00 00 00 00 01"`
  Build: run it by hand first and expect `SCSI Status: Good`, then insert a disc and check `blkid`/`cd-info`, then install the rule, reboot the VM and re-test.
- **Insert event:** a VM udev rule on `sr*` `change` events runs `obelisk-disc notify <dev>` (curl to the worker on the backend net via a localhost-published port 127.0.0.1:8099). ARM's stock udev rule is **not** installed.
- **Auto-archive ON:** the worker triggers ARM's docker wrapper for that drive via socket-proxy exec (check the exact script path in 2.23). ARM `AUTO_EJECT=true`. **OFF:** the Discs page shows the disc with **Import this disc**, which triggers the same thing.
- ARM: CD → abcde FLAC + MusicBrainz → `/data/import/cd` → beets → `/data/media/music`. DVD → MakeMKV (main feature, or titles > N min for series discs) → HandBrake x264 (CPU, ~realtime+ on 24 threads) → named `Title (Year)` into `/data/media/movies` (or TV with season/episode form in Review). Raw MKVs go on `/scratch` and are deleted on success. ARM's JSON/Apprise webhook → worker → post-process → Jellyfin `POST /Library/Refresh` → UI event.
- Considered: whipper (better CD accuracy, CD only, slower upkeep) or bare abcde/MakeMKV scripts. ARM wins on DVD+CD+job tracking. Whipper can replace abcde later.

## 10. Storage sizing
- Pool ≈ 3.6 TB usable. Rough split: ~1.5 TB TV, ~1.2 TB movies (1080p WEB 4–8 GB, ~200 films), ~0.5 TB music (~1,600 FLAC albums), headroom. **This fills fast.** Growth: larger disks (parity must be ≥ largest data disk) or a DAS. Check whether the R420 has 3.5" bays.
- appdata 200 GB (Jellyfin metadata/images are the bulk). `/scratch` 447 GB.

## 11. Network, NPM, TLS
1. **Back up NPM first:** on `proxy`, `tar czf /root/npm-backup-<date>.tgz -C /root/Proxy data letsencrypt`, copy to aetheris. Don't restart NPM, don't touch other hosts.
2. Tailscale on VM 120 (`obelisk`, `tag:obelisk`). ACL: `tag:proxy → tag:obelisk:8443` only. Ari's devices get `tag:obelisk:22`.
3. NPM proxy host `obelisk.nullsect0r.dev` → `http://<obelisk tailscale IP>:8443`. Websockets ON, Block Common Exploits ON, Let's Encrypt (same method as existing hosts), Force SSL, HTTP/2, HSTS. Advanced: `proxy_buffering off; proxy_request_buffering off; client_max_body_size 50M; proxy_read_timeout 3600s;` (HLS, socket, long requests).
4. Obelisk trusts `X-Forwarded-*` only from the proxy's tailscale IP. Jellyfin is internal only (no BaseUrl/published URL needed). Its known proxy = obelisk-web's container IP.
5. Remote bitrate cap in Obelisk/Jellyfin to fit the home uplink (measure at M2).
6. Cleanup: remove NPM host `nextcloud.nullsect0r.dev` after VM 117 is gone (backup first).

## 12. Brand: site, logo, accent
- **Accent (proposal): magenta**: `--accent-obelisk #D9469A` (ink on fill ≈5.0:1) / `--accent-obelisk-bright #F07AB8` (≈7.8:1 on ground). Clearly distinct from orange, yellow, royal/sky blue, teal, red-orange, INIS violet and Blindspot green. Re-measure in MASTER.md.
- **Logo:** in `0xnullsect0r/nullsector-brand` per its STYLE.md (Lapboard's slanted, flat, three-tone family). Mark: a dark square-shouldered monolith (obelisk) whose pyramidion is a **play triangle**, a quiet nod to Jellyfin's triangle mark, in three tones of the accent. The same mark is the favicon, PWA icon and later Android launcher icon.
- **Web app and Android app** both vendor `packages/brand` (web via `scripts/sync-brand.sh` pinned like Lapboard. Android maps the same tokens into a Compose theme: dark only, 0 radius, Plex Mono/Sans, one accent).

### 12.1 obelisk.aricummings.com: integration into the unified site (not standalone)
Work happens in `~/aricummings.com` (repo `0xnullsect0r/aricummings.com`), following `docs/unification.md` and its "Standing rule: new projects". `git pull` first. Coordinate through Aetheris if another agent is mid-change in that repo.
1. **Brand:** add `--accent-obelisk` / `--accent-obelisk-bright` + `[data-project="obelisk"]` to `packages/brand/tokens.css`. Add the row with measured ratios to `design-system/shared/MASTER.md`. Add Obelisk to the **CrossNav** list (its name in its own accent-bright). Run the CI style guard.
2. **Logo:** add the mark to `0xnullsect0r/nullsector-brand` per STYLE.md. Run `deploy/tools/brand-icons.sh` to copy favicon/site icons in. The same mark becomes the Obelisk web favicon/PWA icon and the Android launcher + Play store icon.
3. **Tenant:** add `obelisk` to `apps/projects-web` as a tenant (Host allowlist `obelisk.aricummings.com` on the projects surface, port 8183), with pages built only from shared components (LabelRule, NumberedRow, ActionBox, FactsLine, SpecTable, Button): Home (what it is, screenshots), Features, Self-host (quickstart + GitHub link), `/test` (**TesterForm**), Privacy (required for Play). Ari's own instance URL is *not* linked publicly.
4. **CMS/content:** add `site.projects[]` entry (slug `obelisk`, name, url, one-liner, status `closed test`) so it appears on the home page Work list and CrossNav. Main-site Work entry gets "Visit site ↗".
5. **Testers:** shared closed-test system (`apps/api/Features/Testers`): project `obelisk`, Android platform, Google Group + Play opt-in links, direct-APK fallback via `/downloads/obelisk/…`, and the 12-testers/14-days counter shown for Obelisk too.
6. **Releases:** Obelisk Android releases registered in the shared release list (`/api/projects/obelisk/releases`), APKs served from `/downloads/obelisk/`.
7. **Admin:** Obelisk shows up in admin.aricummings.com through the shared project model (dashboard card: visits, testers pending, latest release, health). There is no separate admin. Health ping comes from the public status endpoint `https://obelisk.nullsect0r.dev/api/v1/health` (no secrets).
8. **Deploy:** through the existing aricummings.com compose on **Web LXC 60635** (no new container, since projects-web already serves tenants). NPM proxy host `obelisk.aricummings.com` → the projects surface like `enclave.aricummings.com`, LE cert. Playwright (phone + desktop) for the new tenant joins the existing suite.

### 12.2 Android app (phase)
- **Codebase pattern:** `apps/android` in the obelisk repo, cloned from Lapboard's structure (`app/` + `core/`, Gradle KTS, Compose BOM, Material3 themed to the shared brand, `store/` for Play listing assets). Kotlin, **Media3** (ExoPlayer + MediaSessionService), Room for the local DB, WorkManager for downloads.
- **Pairing:** instance URL + QR/code (§5.3). Token in EncryptedSharedPreferences/Keystore.
- **Features:** library browse, search, movie/TV/music playback (HLS + direct), subtitles and audio-track pick, resume sync, music queue. **Background playback** with lock-screen/notification controls via MediaSessionService. **Offline:** per-item/album/season/playlist "Download" with a quality choice (original or server transcode profile), WorkManager queue (Wi-Fi-only option, storage cap), offline library view, play-position sync when back online. **Management:** requests/search, downloads queue (pause/remove/pick release), Discs page (status, Import, Eject, Auto-archive toggle), Settings subset (sources status, devices, storage, backups). Push-style updates via SSE while open. Optional FCM-free notifications for "rip done"/"download imported" via periodic WorkManager poll.
- **Cheap extras:** **Android Auto** for music comes almost free from Media3's MediaLibraryService (browse tree: Recent, Artists, Albums, Playlists, Downloads). **Cast**: Google Cast needs a Cast receiver and public stream URLs with short-lived signed tokens. It is moderate effort, so it is a stretch after v1.
- **Release:** Play Console app `dev.nullsect0r.obelisk` (to confirm package name), internal → **closed test** via the shared tester system, privacy page on obelisk.aricummings.com, signed APK also attached to GitHub releases. Play data-safety: no data leaves the user's own server.

## 13. Backup
- vzdump VM 120 weekly to `sda` (data disks `backup=0`), keep 4. **Never to `local`.**
- Nightly: SQLite `.backup` of Obelisk/Jellyfin/arr DBs + restic of `/opt/obelisk/appdata` → `sda` + off-box (aetheris, to confirm).
- Irreplaceable: disc rips + purchases + Ari's own library get a weekly restic off-box. Downloaded media relies on SnapRAID only.
- Before destroying VM 117: list its OS-disk contents (mount read-only), and if anything personal shows up, stop and ask Ari once. Otherwise vzdump it to `sda`, keep 30 days, then destroy.

## 14. Security
- One public origin. All backends internal. Gateway denylist + non-admin client tokens. Passkey-only owner login. No home-router port forwards.
- VPN is optional (off by default). When on, qBittorrent/slskd egress only via gluetun with ProtonVPN (kill-switch tested). When off, the Downloads page shows a clear "VPN off" badge. Secrets only in Pass + `/opt/obelisk/.env` (0600). Pinned image tags, updated deliberately (Settings shows available updates via a registry check). Unattended-upgrades in the VM.
- Security review (`/security-review`) + a short threat model in `docs/SECURITY.md` before go-live.

## 15. Rollback
- NPM: delete the obelisk proxy host(s) or restore the tarball. Existing hosts are untouched.
- Node: `qm stop 120 && qm destroy 120`, remove the USB mapping. Host changes are limited to: moving sdf ISOs/templates to sda (and re-pointing VM 610's ISO drives), removing the `sdf` storage entry, wiping sde/sdg/sdf/sdd/sdc, and destroying VM 117 (backed up). The disk wipes are the irreversible part, which is why §16 Q1 asks first.
- aricummings.com: revert the tenant commit and redeploy.

## 16. Milestones & acceptance checks

| # | Milestone | Done when |
|---|---|---|
| M0 | Prep | NPM backup off-box. VM 117 contents listed (+ ask if personal), vzdump'd, destroyed. sdf ISOs moved and VM 610 still boots its config. Disk wipes confirmed by Ari (sde, sdg, sdf, sdd, sdc). Root 97% (`/opt/minerig`) reported to Ari. |
| M1 | VM + storage | VM 120 Debian 13 up, tailscale `obelisk` tagged. mergerfs `/data`, SnapRAID sync OK, `/scratch` mounted. Repo `0xnullsect0r/obelisk` created (license confirmed). `secrets.sh` populated Pass vault `Obelisk`, `.env` injected. |
| M2 | Backends + provisioner | `docker compose up` → provisioner completes idempotently (second run = no changes). `curl` from the VM to any backend port on the tailscale IP fails, while internal health checks pass. With the VPN toggle **off**, qBit runs on the normal network. Switching it **on** in Settings → qBit public IP = a ProtonVPN IP, the forwarded port is applied to qBit, and stopping gluetun leaves qBit with no egress. Switching it off again restores normal networking. Prowlarr synced (zero indexers). Recyclarr synced. |
| M3 | Gateway + auth live | `https://obelisk.nullsect0r.dev` valid cert. Setup token (from Pass) → passkey registered on phone + desktop. Unauthenticated `/api/*` gets 401. No backend UI or port reachable from outside (external scan of the hostname shows only Obelisk). A pairing code issues a device token, and revoking it gets 401 on the next call. |
| M4 | Library + player | Browse movies/TV/music, play a direct-play H.264 file and a forced transcode (HLS), subtitles, resume sync with Jellyfin. Music bar with queue + lock-screen controls. Playwright desktop + phone. |
| M5 | Requests + downloads | Search → Get for a movie, show and album creates arr entries. A legal test item (Internet Archive public-domain film/album dropped via Import) flows to the library via hardlink (same inode). Downloads page shows live progress + VPN state. Manual "pick release" works. |
| M6 | Music | Tubifarry + slskd connected (creds from Pass). beets tags + ReplayGain an import. Plays in Obelisk web with queue + lock-screen controls. |
| M7 | Discs | SuperDrive auto-unlocks after a VM reboot. CD in auto mode → FLAC tagged in library, refreshed, ejected. DVD in manual mode → Import → plays. Unidentified disc → Review → named → in library. Auto-archive toggle survives restart. |
| M8 | Brand + integrated site | Accent pair in tokens.css + MASTER.md with measured ratios, CI style guard green. Logo in nullsector-brand, icons synced. `obelisk.aricummings.com` served by projects-web on LXC 60635 (no new container), in CrossNav + home Work list, TesterForm posts to the shared tester system, Obelisk card in admin.aricummings.com. The existing Playwright suite plus the new tenant are green. |
| M9 | Ops + web release | vzdump + restic ran, and a Jellyfin DB restore test passed. SnapRAID timers. `docs/RUNBOOK.md` (add source, add disk, replace failed disk, rotate MakeMKV key, pair device). README self-host quickstart. Security review clean. Tag v0.1.0. |
| M10 | Android app | Pairs by QR. Browses and plays movie/TV/music with background playback and lock-screen controls. Downloads an album and an episode, which play in airplane mode, and positions sync after reconnect. Requests, downloads, Discs (Import/Eject/Auto-archive) and settings work. Android Auto shows the music tree (emulator DHU). Revoked token → app returns to pairing. Signed AAB in Play **closed test**, testers enrolled through obelisk.aricummings.com/test. Cast = stretch. |

## 17. Repo layout (`0xnullsect0r/obelisk`)

```
apps/web/            Next.js UI + gateway (/api/v1, streams, auth, pairing)
apps/android/        Kotlin/Compose/Media3 app (Lapboard structure: app/, core/, store/)
apps/worker/         provisioner, jobs, disc-agent receiver, SSE feed
apps/web/vendor/brand  vendored packages/brand (scripts/sync-brand.sh, pinned like Lapboard)
deploy/compose.yaml  the one stack; env.tmpl (Pass refs only); .env.example; secrets.sh
deploy/vm/           mergerfs, snapraid, tailscale, udev (superdrive, obelisk-disc) setup scripts
deploy/host/         proxmox notes: qm create, USB + disk passthrough (by-id)
deploy/npm/          proxy-host settings (documentation) + backup script
config/              arm.yaml, abcde.conf, beets config, recyclarr.yml templates
docs/                RUNBOOK.md, SECURITY.md, design.md (→ MASTER.md)
PLAN.md
```

## 18. Decisions log (all answered 2026-12-14)
- Disks: wipe sde, sdg, sdf (after moving ISOs), sdd and sdc (ESXi not needed). Start with ≈3.6 TB pool.
- VPN: off by default. When enabled in Settings, use Ari's ProtonVPN (Proton account, WireGuard + port forwarding), with creds stored in Pass (vault `Obelisk`, item `protonvpn`). If they are missing at build time, ask Ari via Aetheris.
- Usenet: skipped for v1.
- Accent: magenta `#D9469A` / `#F07AB8` (re-measure). Licence: ACSL v1.4. Android package `dev.nullsect0r.obelisk`.
- Defaults accepted: Seerr dropped, stock Jellyfin apps not proxied, Navidrome/Subsonic later, internal SATA DVD and Cast are stretch goals, NextCloud VM 117 deleted after a content check (ask once if anything personal turns up), `/opt/minerig` only reported.
- Standing: every credential goes into Proton Pass via `pass-cli`, never into chat or the repo. Back up NPM before touching it.

## 19. Wear OS watch app: music player (added 2026-12-17, Ari)

Built the same way as the Aetheris watch app (`~/Projects/aetheris-app`: `apps/android/wear`, `docs/wear.md`):
a separate **`wear` module** in `apps/android` (same applicationId `dev.nullsect0r.obelisk`, same upload key,
`uses-feature android.hardware.type.watch`, standalone), native **Compose for Wear OS** (Horologist where it
helps), same accent (#D9469A / #F07AB8), dark, IBM Plex, the Obelisk mark as the icon. Wear OS 3+.

- **Pairing:** (a) phone app → Settings → **Set up watch**: the phone asks the server for a new device token
  for "<phone> watch" (its own revocable device, scoped like a phone) and hands it to the watch over the Wear
  Data Layer (same signing key required); (b) on the watch, **Pair with a code**: instance URL + the pairing
  code from web Settings → Devices (works for GitHub/sideloaded builds). A revoked token returns the watch to
  pairing.
- **Browse:** Artists → albums → tracks, Albums, Playlists, Downloads, plus Recently played; rotary-scroll lists.
- **Offline:** "Download to watch" on an album or playlist, fetched from the server's `/api/v1/offline`
  (`music-aac` or `music-opus` profile, or the original if small), WorkManager queue (Wi-Fi/charging-preferred,
  storage cap in watch Settings), Downloads list with remove. Plays with no phone and no network.
- **Playback:** Media3 ExoPlayer in a `MediaSessionService` (background playback, ongoing activity), output to
  Bluetooth headphones; the watch speaker is the fallback only when no Bluetooth headset is connected (Wear's
  `audio output switcher` prompt when none is). Streams from the server when online (HLS/progressive through
  `/api/v1/stream`), local files when downloaded. Now Playing with play/pause, next/previous, seek, volume
  (crown), queue (reorder/skip), shuffle/repeat. Positions report back like the phone app.
- **Surfaces:** a **tile** (now playing + play/pause/next, or "Play a download" when idle) and a
  **complication** (now playing title / short text; tap opens the app).
- **Release:** a Wear OS form factor in the **closed test** (Play's watch track), alongside the phone build.
  No production, no tester recruiting (Ari, 2026-12-17). Signed AAB uploaded with `apps/android/store/play.mjs`.
- **Acceptance (M11):** on a Wear OS emulator (API 33+) paired to a phone emulator: Set up watch works, Pair with
  a code works, browse artists/albums/playlists, stream a track, download an album and a playlist, play them in
  airplane mode through a (virtual) Bluetooth headset or the speaker fallback, background playback with the
  ongoing-activity chip, tile + complication show the current track, revoking the watch device returns it to
  pairing. `docs/wear.md` written. Watch AAB in the closed test (Wear track).

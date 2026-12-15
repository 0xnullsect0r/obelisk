# Obelisk architecture (implementation contract)

Read with `PLAN.md` (§2–§9). This file pins the interfaces between the parts.

## Processes

| Process | Code | Talks to |
|---|---|---|
| obelisk-web (Next.js, port 3000 in container, published `${TS_IP}:8443`) | `apps/web` | browser/Android (`/api/v1/*`), Jellyfin + arrs + Prowlarr + Bazarr directly (keys from env), worker (internal HTTP) |
| obelisk-worker (Node 22+, runs `.ts` directly with type stripping) | `apps/worker` | every backend, `obelisk-hostd` (unix socket), udev hook (`127.0.0.1:8099`) |
| obelisk-hostd (Python, on the VM, root) | `deploy/vm/hostd` | docker compose, devices. Fixed verbs only |

Both Node processes import `@obelisk/backends` (`packages/backends/src`): env config, thin clients
(`jf`, `arr`, `qbit`, `slskd`, `gluetun`, `bazarr`, `worker`, `hostd`) and the shared SQLite (`openDb`,
`getSetting`, `setSetting`, schema in `db.ts`). Node's built-in `node:sqlite`, no native modules.

## Environment (`/opt/obelisk/.env`, see `deploy/env.tmpl`)

`OBELISK_PUBLIC_URL`, `OBELISK_RP_ID`, `OBELISK_TRUSTED_PROXIES` (comma list; only these may set
`X-Forwarded-*`), `OBELISK_SECRET` (HMAC/sealing), `OBELISK_INTERNAL_TOKEN` (web↔worker bearer),
`OBELISK_SETUP_TOKEN` + `OBELISK_SETUP_TOKEN_ISSUED` (unix seconds; valid 30 min, only while no passkey
exists), `OBELISK_RECOVERY_HASHES` (comma list of sha256 hex of lower-case recovery codes; each single
use, tracked in `recovery_used`), backend keys (`JELLYFIN_*`, `SONARR_API_KEY`, ...). Self-hosters
without Pass: if `OBELISK_SETUP_TOKEN` is empty, web generates one at boot and prints it to the log.

## Worker internal API (`http://obelisk-worker:8090`, `Authorization: Bearer $OBELISK_INTERNAL_TOKEN`)

| Method + path | Body / result |
|---|---|
| `GET /events` | SSE. `event: downloads` `{items: DownloadItem[], vpn: VpnState}` every 3 s while ≥1 client; `event: discs` `{drives: Drive[]}` on change; `event: job` `{id, kind, status, result?}`; `event: library` `{reason}` after imports/refresh; `event: health` `{services}` every 30 s |
| `GET /status` | `{provision: Step[], services: Container[], vpn: VpnState, disks, snapraid, version}` |
| `GET /downloads` | `{items: DownloadItem[], vpn: VpnState}` |
| `POST /downloads/:source/:id/:action` | source `qbit`/`slskd`/`sonarr`/`radarr`/`lidarr`, action `pause`/`resume`/`remove`/`retry` |
| `POST /vpn` | `{on: boolean}` → `VpnState` (409 if ProtonVPN key missing) |
| `GET /discs` | `{drives: Drive[], autoArchive: boolean}` |
| `PUT /discs/auto-archive` | `{on: boolean}` |
| `POST /discs/:drive/import` / `POST /discs/:drive/eject` | start ARM job / eject |
| `GET /discs/:drive/log?lines=200` | `{lines: string[]}` (current ARM job log tail) |
| `GET /discs/history` | `{items: DiscHistory[]}` |
| `GET /review` / `POST /review/:id` | pending unidentified rips; resolve with `{type: "movie"\|"tv"\|"music", title, year?, season?, episode?}` |
| `GET /smart` | per-disk SMART summary |
| `GET /backups` / `POST /backups/run` | last runs / run now `{kind}` |
| `POST /provision/run` | re-run provisioner, returns steps |
| `POST /offline` | `{itemId, profile: "original"\|"720p"\|"1080p"\|"music-opus"\|"music-aac"}` → `{jobId}` |
| `GET /offline/:jobId` | `{status, progress, file?, size?}`; finished files live in `/scratch/offline/<jobId>.<ext>` (web mounts it read-only and streams it) |

Types (JSON):
- `DownloadItem {id, source, title, kind: "movie"|"tv"|"music"|"other", status: "downloading"|"paused"|"queued"|"importing"|"failed"|"completed"|"stalled", progress (0..1), sizeBytes, speedBps, etaSec|null, arr?: {name, queueId, itemId}, error?}`
- `VpnState {on: boolean, configured: boolean, healthy: boolean|null, publicIp?: string, country?: string, forwardedPort?: number}`
- `Drive {id, name, state: "empty"|"loaded"|"ripping"|"transcoding"|"done"|"error"|"unavailable", media?: "cd"|"dvd"|"bd"|"data", label?, title?, progress?, armJobId?, updatedAt}`

## Public API (`/api/v1`, web) — summary
Auth: owner session cookie `__Host-obelisk` (web) or `Authorization: Bearer <device token>` (Android).
Device tokens never reach `/api/v1/auth/*`, `/api/v1/devices*` mutations, `/api/v1/settings/sources*`.
Full OpenAPI: `docs/api.yaml` (kept in sync with the route handlers).

- `GET /api/v1/health` (public, no secrets: `{ok, version}`)
- auth: `/auth/setup/options|verify` (setup token), `/auth/login/options|verify`, `/auth/recovery`, `/auth/logout`, `/auth/passkeys` (list/add/rename/delete), `/auth/sessions` (list/revoke)
- devices: `POST /devices/pair` (owner → `{code, qr, expiresAt}`), `POST /devices/claim` (public, rate-limited: `{code, name, platform}` → `{token, deviceId}`), `GET /devices`, `DELETE /devices/:id`
- library: `/library/home`, `/library/items?type=&parentId=&sort=&q=&start=&limit=`, `/library/items/:id`, `/library/items/:id/children`, `/library/search?q=`, `/library/images/:id/:type?w=`
- playback: `POST /playback/:id/info` (PlaybackInfo with device profile; returns stream URL under `/api/v1/stream/...`), `POST /playback/progress` (start/progress/stopped → Jellyfin `/Sessions/Playing*`), `/stream/*` (proxied Jellyfin HLS/progressive, Range passthrough, unbuffered), `/subtitles/:id/:mediaSourceId/:index.vtt`
- requests: `GET /discover/search?q=&kind=movie|tv|music` (Radarr/Sonarr/Lidarr lookup with in-library/wanted/downloading badges), `POST /discover/get` `{kind, foreignId}`
- downloads: `GET /downloads`, `POST /downloads/:source/:id/:action`, `GET /downloads/:arr/:itemId/releases`, `POST /downloads/:arr/releases/grab` (manual "pick release"), `GET /downloads/history`
- discs: proxy of worker disc routes
- settings: `/settings/sources` (Prowlarr indexer schema list/add/test/delete, Soulseek status), `/settings/vpn`, `/settings/quality`, `/settings/storage`, `/settings/services`, `/settings/backups`
- offline: `POST /offline/:itemId`, `GET /offline/jobs/:id`, `GET /offline/jobs/:id/file`
- events: `GET /events` (SSE, proxies worker `/events`, adds nothing secret)

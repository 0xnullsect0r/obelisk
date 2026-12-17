# Obelisk

A self-hostable, single-owner media system. One `docker compose` stack runs Jellyfin, the *arr
family, an optional VPN'd download client, Soulseek, a disc ripper and **Obelisk itself**, the only
thing exposed. Obelisk gives you one native UI (web + Android) over all of it: library, playback,
requests, downloads, disc ripping and settings. No iframes, no backend UIs, no API keys in the browser.

> **Status:** v0.1 — web app and server stack. Android app in progress. Design notes: [PLAN.md](PLAN.md), [docs/architecture.md](docs/architecture.md).

## What's inside

| Part | Path |
|---|---|
| Web UI + API gateway (Next.js) | `apps/web` |
| Worker: provisioner, jobs, disc agent, live events | `apps/worker` |
| Android app (Kotlin, Compose, Media3) | `apps/android` |
| The stack | `deploy/compose.yaml` |
| VM setup (mergerfs, SnapRAID, udev) | `deploy/vm` |

Obelisk ships with **no indexers, trackers or Usenet servers**. You add your own sources. First-class
legal sources: your own CDs/DVDs, an Import folder (purchases, public-domain works, your existing
library) and Soulseek.

## Self-host quickstart

You need: a Linux box or VM (Debian 13 tested) with Docker + the compose plugin, a reverse proxy with
TLS in front of it (Nginx Proxy Manager, Caddy, Traefik…), and disks for media. A GPU is optional;
everything works CPU-only (prefer direct-play-friendly 1080p sources).

1. **Disks and tree.** Copy `deploy/vm/disks.env`, list your disks by serial, and run
   `sudo OBELISK_DISKS=./disks.env bash deploy/vm/setup.sh`. It installs Docker, mergerfs, SnapRAID,
   restic and the host agent, formats **only blank** disks, and creates
   `/data/{torrents,soulseek,import,media/{movies,tv,music}}` (one filesystem, so imports are hardlinks).
   Skip it if you prefer your own layout; the stack only needs `/data`, `/scratch`, `/fast` and
   `/opt/obelisk/appdata`.
2. **Config.** `sudo mkdir -p /opt/obelisk && sudo cp deploy/.env.example /opt/obelisk/.env &&
   sudo chmod 600 /opt/obelisk/.env`, then fill every `change-me` with a long random value
   (`openssl rand -hex 24`) and set `OBELISK_PUBLIC_URL`, `OBELISK_RP_ID`, `TS_IP` (the address the
   reverse proxy reaches) and `OBELISK_TRUSTED_PROXIES`. (Proton Pass users: `deploy/secrets.sh`.)
3. **Run.** `sudo ln -s $PWD/deploy/compose.yaml /opt/obelisk/compose.yaml && cd /opt/obelisk &&
   sudo docker compose --env-file .env up -d`. The worker provisions Jellyfin, the *arrs, Prowlarr,
   Bazarr, Recyclarr profiles, qBittorrent and Soulseek on first start (re-runnable, idempotent).
4. **Proxy.** Point your reverse proxy at `http://<TS_IP>:8443` with websockets on and buffering off
   (see `deploy/npm/README.md`).
5. **Sign in.** `docker compose logs obelisk-web | grep -i setup` shows a one-time setup link (30 min).
   Register a passkey. Then add your own sources in Settings → Sources, and pair the Android app in
   Settings → Devices.

Day-to-day operations (add a disk, replace a failed disk, backups, VPN, discs): [docs/RUNBOOK.md](docs/RUNBOOK.md).
Security model: [docs/SECURITY.md](docs/SECURITY.md).

## Android app

`apps/android` (Kotlin, Compose, Media3; `app/` + `core/`, Lapboard's structure). Pair it from the web:
Settings → Devices → Pair a device, then scan the QR (or open the `obelisk://pair?...` link) or type the code
and the instance URL in the app. A revoked device goes back to the pairing screen.

```sh
cd apps/android
./gradlew :core:test :app:testDebugUnitTest   # unit tests
./gradlew :app:assembleDebug                  # app/build/outputs/apk/debug/app-debug.apk
```

Signed release (Play upload key): put the keystore path and passwords in `apps/android/keystore.properties`
(git-ignored: `storeFile`, `storePassword`, `keyAlias`, `keyPassword`) or export `ANDROID_KEYSTORE_FILE`,
`ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`; `OBELISK_VERSION` and
`OBELISK_VERSION_CODE` set the version. Then `./gradlew :app:bundleRelease :app:assembleRelease`. Ari's upload key
is in Proton Pass ("Obelisk: android upload key"; `keystore_base64` decodes to the `.jks`). Without a key, release
builds are signed with the debug key.

## Wear OS app

`apps/android/wear`: a standalone Wear OS 3+ music player (Compose for Wear, Media3), same app id and
upload key as the phone app. Browse artists, albums and playlists, stream, or download albums and
playlists to the watch and play them with no phone or network; Bluetooth headphones first, the watch
speaker as the fallback; a tile and a complication. Pair it from the phone (Settings → Set up watch,
which makes the watch its own device, revoked with the phone) or on the watch with a pairing code.
Install, pairing and use: [docs/wear.md](docs/wear.md).

```sh
cd apps/android
./gradlew :wear:testDebugUnitTest :wear:assembleDebug   # unit tests + wear/build/outputs/apk/debug/wear-debug.apk
./gradlew :app:bundleRelease :wear:bundleRelease       # signed phone + watch bundles (watch versionCode = 100000000 + phone's)
```

## Licence

[Anti-Capitalist Software License v1.4](LICENSE). This is **source-available, not OSI open source**:
individuals, non-profits, educational institutions and worker-owned co-ops may use it; see the
licence for the exact terms.

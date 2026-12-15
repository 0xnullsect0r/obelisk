# Obelisk

A self-hostable, single-owner media system. One `docker compose` stack runs Jellyfin, the *arr
family, an optional VPN'd download client, Soulseek, a disc ripper and **Obelisk itself**, the only
thing exposed. Obelisk gives you one native UI (web + Android) over all of it: library, playback,
requests, downloads, disc ripping and settings. No iframes, no backend UIs, no API keys in the browser.

> **Status:** under construction (v0.1 in progress). See [PLAN.md](PLAN.md).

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

## Licence

[Anti-Capitalist Software License v1.4](LICENSE). This is **source-available, not OSI open source**:
individuals, non-profits, educational institutions and worker-owned co-ops may use it; see the
licence for the exact terms.

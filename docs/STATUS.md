# Obelisk status (2026-12-15, v0.1.0)

Milestones from PLAN.md §16, what was verified, and what is still open.

| # | State | Verified |
|---|---|---|
| M0 | done | NPM backed up off-box; VM 117 contents checked (NextCloud sample files only, data disks empty), OS disk vzdump'd to `sda` (auto-deleted 2027-01-14), VM destroyed; ISOs moved to `sda`, VM 610 re-pointed live (boot order unchanged); sde/sdg/sdf/sdd/sdc wiped by id + serial; `/opt/minerig` reported. |
| M1 | done | VM 120 (Debian 13) on the tailnet as `obelisk`; mergerfs `/data` 3.6 TB, SnapRAID sync OK, `/scratch`, `/fast`, appdata disk; repo public (ACSL v1.4); secrets in Pass, `.env` injected. Tailscale: VM tagged `tag:obelisk`; policy (`deploy/tailscale/policy.hujson`) lets only `proxy` reach :8443 and your devices reach :22; the VM can't open tailnet connections. Verified: public site 200, proxy→8443 200, AriPC→8443 blocked, VM→AriPC blocked, SSH OK. |
| M2 | done | Provisioner idempotent (second run: 30 steps, 0 changes); only :8443 on the tailnet IP; VPN off by default; on → ProtonVPN egress + forwarded port applied to qBittorrent; gluetun stopped → no egress; off → home egress; Prowlarr synced with 0 indexers; Recyclarr TRaSH profiles. (`deploy/tools/check-stack.sh`, `check-vpn.sh`) |
| M3 | done* | Valid cert; Ari's passkey registered via the setup token (token retired); unauthenticated `/api/v1/*` → 401; no backend reachable from outside; pairing → device token → revoke → 401 (`apps/web/e2e/live/m3-live.mjs`). *Second passkey (phone) still to add.* |
| M4 | done | Browse films/TV/music, direct play with Range, forced HLS transcode, WebVTT subtitles, resume sync, music bar + Media Session, desktop + phone (`m4-live.mjs`, 18/18). |
| M5 | done | Discover → Get adds Radarr/Sonarr/Lidarr entries; public-domain film + episode imported by hardlink (same inode); live downloads + VPN state over SSE; pick release grabbed a release (`m5-live.mjs`). |
| M6 | done | Tubifarry + slskd (Soulseek account from Pass) in Lidarr; a CC-BY FLAC album via Soulseek → Lidarr → beets (MusicBrainz tags + ReplayGain); album queue + lock-screen metadata in web (`m6-live.mjs`). |
| M7 | **open** | SuperDrive unlock after VM reboot verified (`SCSI Status: Good`); auto-archive setting survives restart; ARM runs unprivileged with the drive. **CD (auto), DVD (manual Import), unidentified → Review need physical discs.** |
| M8 | done | Accent in tokens.css + MASTER.md (5.04 / 7.78 / 7.46:1), logo in nullsector-brand, `obelisk.aricummings.com` on projects-web (LXC 60635), CrossNav + home + Work list, tester sign-up accepted, admin card with health; public Playwright 50/50. |
| M9 | done* | Weekly vzdump job, nightly/weekly restic (repo on the R420's `sda`), Jellyfin restore drill passed, SnapRAID timers, RUNBOOK, SECURITY, README quickstart, security review fixed, CI green, v0.1.0 tagged (images on GHCR). Off-box: daily rsync of the encrypted restic repo to the aetheris VM (verified identical: 22 files, 186 MB), capped at 100 GB. |
| M10 | done* | Android app: pairing (QR/code), browse + play (HLS/direct), background playback + notification, offline album + episode in airplane mode, offline position sync, management screens, Android Auto (DHU), revoke → pairing; signed AAB/APK (key in Pass); APK on the v0.1.0 GitHub release; Play app `dev.nullsect0r.obelisk` created, listing + declarations done, closed-test release 0.1.0 **sent for Google review**. *Testers: list "Obelisk testers" (Ari); the 12-testers/14-days run starts when review passes.* Cast: stretch, not built. |

- M7 prep (2026-12-16): ARM now reads the VM's udev database (inside its container the disc type/label lookup returned nothing, so no rip could have identified a disc); the cloud-init drive is gone, so the SuperDrive is `/dev/sr0` on the VM and in ARM alike; ARM's missing transcode dir is created; the MakeMKV beta key is installed; the udev → worker disc event path was exercised. Running the test is one command per disc: `deploy/tools/disc-test.sh` (see RUNBOOK → Discs).
- Backups page shows the scheduled runs (nightly, weekly, restore test), not only manual ones.

Open items: M7 disc runs; phone passkey; Pass vault `Obelisk` (items live in vault Aetheris as "Obelisk: …"); Play review outcome.

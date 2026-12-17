# Obelisk runbook

Node: VM 120 `obelisk` on the R420 (tailnet `obelisk`). Stack in `/opt/obelisk` (root-only):
`compose.yaml` and `compose.vpn.yaml` link to `src/deploy/`, `.env` is rendered from Pass, app state in
`/opt/obelisk/appdata`, media pool `/data` (mergerfs over `/mnt/disk1`, `/mnt/disk2`; SnapRAID parity on
`/mnt/parity1`), `/scratch` (incomplete downloads, raw rips, offline copies), `/fast` (Jellyfin cache,
transcodes). Ari never needs a backend UI; for break-glass use `ssh obelisk` and
`sudo docker compose -f /opt/obelisk/compose.yaml exec <service> …`, or an SSH tunnel to a container IP.

## Everyday

| Task | How |
|---|---|
| Release + deploy (normal) | `git tag vX.Y.Z && git push origin vX.Y.Z` (CI publishes `ghcr.io/0xnullsect0r/obelisk-{web,worker}:vX.Y.Z`), then `WEB_IMAGE=ghcr.io/0xnullsect0r/obelisk-web:vX.Y.Z WORKER_IMAGE=ghcr.io/0xnullsect0r/obelisk-worker:vX.Y.Z deploy/secrets.sh push obelisk` and `ssh obelisk 'sudo bash -s' < deploy/tools/update-node.sh` (switches the node's checkout to the same tag and pulls the images) |
| Try main before a release | push the images as `…:dev` in `.env` (same `secrets.sh push` with `:dev`), then `update-node.sh` builds both images on the node from main |
| Roll back | push the previous tag's images and run `update-node.sh` again |
| Health + acceptance checks | `ssh obelisk 'sudo bash -s' < deploy/tools/check-stack.sh` (provisioner idempotent, only :8443 on the tailnet IP, egress) |
| VPN test | `ssh obelisk 'sudo bash -s' < deploy/tools/check-vpn.sh` (on → ProtonVPN IP + forwarded port, kill switch, off) |
| Re-run provisioning | Settings → Services → Re-run, or `docker compose exec obelisk-worker node src/main.ts provision` |
| Logs | `sudo docker compose -f /opt/obelisk/compose.yaml logs -f obelisk-worker` (`journalctl -u obelisk-hostd` for the host agent) |

## Secrets (Proton Pass)
All values live in Pass, vault **Aetheris**, items titled `Obelisk: <service>` (final home; there is no
separate Obelisk vault). Ari's own sign-in passkey is a different thing: it lives in his Personal vault
(item "Obelisk") and syncs to his phone through Proton Pass, so no second passkey is needed.

```sh
PASS_CLI=pass-cli VAULT=Aetheris PREFIX="Obelisk: " deploy/secrets.sh init          # create missing items only
PASS_CLI=pass-cli VAULT=Aetheris PREFIX="Obelisk: " deploy/secrets.sh push obelisk  # render .env onto the node
ssh obelisk 'sudo docker compose -f /opt/obelisk/compose.yaml --env-file /opt/obelisk/.env up -d'
```
A new first-run/recovery passkey: `deploy/secrets.sh setup-token`, push, recreate `obelisk-web`, open
`/setup`, paste the token from Pass (valid 30 min, only while no passkey exists). Recovery codes:
`deploy/secrets.sh recovery-codes` (Pass keeps the codes; the node only gets hashes).

## Add a source
Settings → Sources → Add: pick the indexer from Prowlarr's list, fill its fields, Test, Save. Prowlarr
syncs it to Radarr/Sonarr/Lidarr. Obelisk ships with none. Soulseek is pre-wired through slskd +
Tubifarry (Lidarr). Usenet: not in v1 (add SABnzbd to compose and a download client when needed).
Slow public indexers (e.g. Internet Archive) can fail Radarr's save-time test; add them again later.

Cloudflare-protected sites (1337x; any site whose test says "blocked by CloudFlare Protection") go through
the `flaresolverr` container: the provisioner registers it in Prowlarr as indexer proxy "FlareSolverr" with
tag `flaresolverr`, and Obelisk puts that tag on those indexers only (known ones up front, others when the
direct test hits Cloudflare). It has no ports. 1337x stays flaky even so (Cloudflare changes its check);
if FlareSolverr itself misbehaves: `docker compose restart flaresolverr`, logs with `logs flaresolverr`.

## Import your own files
Drop into `/data/import/movies/<Title (Year)>/`, `/data/import/tv/<Show (Year)>/…SxxEyy…`, or
`/data/import/music/<Artist - Album>/`. The worker adds unknown titles to Radarr/Sonarr and imports by
hardlink (no extra space). Music goes through beets (MusicBrainz, ReplayGain, art); anything unmatched
appears under Discs → Review, where you name it.

## Discs
Auto-archive on: insert, it rips (CD → FLAC, DVD → MKV → x264), ejects, lands in the library. Off: Discs →
Import this disc. Unidentified rips → Review. ARM's log tail is on the Discs page. The SuperDrive needs a
vendor unlock on every attach: udev runs `obelisk-superdrive-unlock` (`journalctl -t obelisk-superdrive`
should show `SCSI Status: Good` after each boot).

**Disc acceptance test** (one command per disc; it says when to insert): `ssh obelisk 'sudo bash -s cd' <
deploy/tools/disc-test.sh` for an audio CD (auto mode), `… -s dvd` for a DVD (manual Import), and
`TITLE='…' YEAR=… … -s review` to name an unidentified rip from Review. It prints PASS/FAIL per check and
restores the auto-archive setting.

**Rotate the MakeMKV key**: ARM fetches the public beta key itself. For a purchased key: put it in Pass
(`Obelisk: makemkv`, field `key`), `secrets.sh push obelisk`, recreate `arm`.

## Pair a device (Android)
Settings → Devices → Pair a device: scan the QR (or type the code) in the app within 5 minutes. Revoke a
lost phone in the same list; its token stops working on the next request.

## Storage
| Task | How |
|---|---|
| SnapRAID status | Settings → Libraries & storage, or `sudo obelisk-snapraid status`. Sync nightly 04:30, scrub Sundays. A sync refuses more than 200 deletions: check, then `sudo MAX_DELETES=N obelisk-snapraid sync`. |
| **Add a data disk** | Proxmox: `qm set 120 --scsiN /dev/disk/by-id/<id>,backup=0,serial=<serial>`. VM: add `diskN=<serial>` to `DATA_DISKS` in `deploy/vm/disks.env`, run `deploy/vm/setup.sh` (formats only blank disks), add `/mnt/diskN` to the mergerfs line in `/etc/fstab` and remount (`sudo umount /data && sudo mount /data` with the stack stopped), `sudo obelisk-snapraid sync`. Parity must be at least as large as the largest data disk. |
| **Replace a failed data disk** | Stop the stack. Pass the new disk through with the failed disk's label slot, format it with the same label (`mkfs.ext4 -L diskN -m 0`), mount, then `sudo snapraid -d diskN -l /var/log/snapraid-fix.log fix` and `sudo snapraid -d diskN -a check`; `sudo obelisk-snapraid sync`; start the stack. Update the serial in `disks.env`. |
| Replace the parity disk | Format with label `parity1` (`-m 0 -T largefile4`), mount, `sudo snapraid sync` (full rebuild). |

## Backups and restore
- Weekly vzdump of VM 120 to `sda` (Proxmox job `obelisk-weekly`, keep 4; media disks excluded).
- Nightly 03:15: SQLite `.backup` copies of every app DB into `appdata/_dumps`, then restic of
  `appdata` (repository on the R420's `sda`, password in Pass `Obelisk: restic`). Weekly Sat 04:00:
  restic of `/data/media/music` + a 5% data check. Status: Settings → Backups.
- Restore drill: `ssh obelisk 'sudo bash -s' < deploy/tools/jellyfin-restore-drill.sh`.
- Restore one app: stop it, `restic restore latest --tag nightly --include /appdata/<app> --target /`,
  replace its DB with `appdata/_dumps/<app>_….bak`, start it.
- Off-box: the R420 copies the encrypted restic repository to the aetheris VM daily at 06:00 (`journalctl -t obelisk-offbox` on the host; stops at 100 GB).
- Downloaded media is protected by SnapRAID only.

## Rollback
NPM: delete the `obelisk.nullsect0r.dev` host or restore its tarball (`deploy/npm`). Node: `qm stop 120
&& qm destroy 120` (see `deploy/host`). Website: revert the tenant commit in aricummings.com and redeploy.

## Android releases
Bump `OBELISK_VERSION_CODE` (and the version name), build the signed bundle (`apps/android/README` or the
Android section of the README: the upload key is in Pass as "Obelisk: android upload key"), then
`PLAY_SA_JSON="$(…the Play service-account JSON from Pass…)" node apps/android/store/play.mjs upload app-release.aab internal "notes"`
(internal testers get it at once; `alpha` is the closed test and goes through Google's review). Attach the
signed APK to the matching GitHub release.

## Music metadata
Lidarr's metadata server has had outages (2025). Tubifarry adds Deezer/Last.fm metadata providers (Lidarr →
Settings → Metadata, reachable through an SSH tunnel) as a fallback; if outages recur, switch Lidarr to a
community metadata mirror the same way. Soularr is the fallback if Tubifarry itself breaks.

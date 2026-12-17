#!/usr/bin/env bash
# Obelisk VM bootstrap (Debian 13). Idempotent: safe to re-run.
#
# Prepares a fresh Debian 13 VM for the Obelisk stack:
#   packages (docker, mergerfs, snapraid, sg3-utils, tailscale, ...),
#   storage (data disks + parity under mergerfs /data, SSD /scratch and /fast, appdata disk),
#   the TRaSH directory tree, snapraid config + timers, unattended upgrades.
#
# Disks are picked by serial (Proxmox passes them with serial=<real serial>), never by sdX.
# Formatting only ever happens on a disk with NO filesystem signature; a disk that already
# carries the expected label is mounted as is. Anything else aborts.
#
# Usage: sudo OBELISK_DISKS=deploy/vm/disks.env bash deploy/vm/setup.sh
set -euo pipefail

DISKS_ENV="${OBELISK_DISKS:-$(dirname "$0")/disks.env}"
# shellcheck disable=SC1090
. "$DISKS_ENV"   # DATA_DISKS="label=serial ...", PARITY_DISKS, SCRATCH_DISK, FAST_DISK, APPDATA_DISK

log() { printf '\033[35m[obelisk]\033[0m %s\n' "$*"; }

# --- packages ---------------------------------------------------------------------------------
export DEBIAN_FRONTEND=noninteractive
if ! command -v docker >/dev/null || ! docker compose version >/dev/null 2>&1; then
  log "installing docker (official repo)"
  apt-get update -qq
  apt-get install -y -qq ca-certificates curl gnupg
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/debian/gpg -o /etc/apt/keyrings/docker.asc
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/debian $(. /etc/os-release; echo "$VERSION_CODENAME") stable" \
    > /etc/apt/sources.list.d/docker.list
fi
if ! command -v tailscale >/dev/null; then
  log "adding tailscale repo"
  curl -fsSL "https://pkgs.tailscale.com/stable/debian/$(. /etc/os-release; echo "$VERSION_CODENAME").noarmor.gpg" -o /usr/share/keyrings/tailscale-archive-keyring.gpg
  curl -fsSL "https://pkgs.tailscale.com/stable/debian/$(. /etc/os-release; echo "$VERSION_CODENAME").tailscale-keyring.list" -o /etc/apt/sources.list.d/tailscale.list
fi
apt-get update -qq
apt-get install -y -qq docker-ce docker-ce-cli containerd.io docker-compose-plugin tailscale \
  mergerfs snapraid sg3-utils eject smartmontools hdparm qemu-guest-agent unattended-upgrades \
  restic sqlite3 jq curl rsync e2fsprogs gdisk >/dev/null
systemctl enable --now qemu-guest-agent docker tailscaled >/dev/null 2>&1 || true
echo 'Unattended-Upgrade::Automatic-Reboot "false";' > /etc/apt/apt.conf.d/52obelisk-unattended
dpkg-reconfigure -f noninteractive unattended-upgrades >/dev/null

# --- disks ------------------------------------------------------------------------------------
dev_for_serial() {
  local serial="$1" p name
  for p in /dev/disk/by-id/scsi-0QEMU_QEMU_HARDDISK_"$serial" /dev/disk/by-id/*"$serial"; do
    [ -e "$p" ] && { readlink -f "$p"; return 0; }
  done
  # Proxmox serial= shows up as the VPD 0x80 serial (lsblk SERIAL), not in by-id.
  name="$(lsblk -dnro NAME,SERIAL | awk -v s="$serial" '$2==s{print $1}')"
  [ -n "$name" ] && [ "$(echo "$name" | wc -l)" = 1 ] && { echo "/dev/$name"; return 0; }
  echo "no disk with serial $serial" >&2; return 1
}

# prepare <label> <serial> <mountpoint> <mkfs extra opts...>
prepare() {
  local label="$1" serial="$2" mnt="$3"; shift 3
  local dev; dev="$(dev_for_serial "$serial")"
  local cur; cur="$(blkid -s LABEL -o value "$dev" 2>/dev/null || true)"
  if [ "$cur" = "$label" ]; then
    log "$label: $dev ($serial) already formatted"
  elif [ -z "$(wipefs -n "$dev" 2>/dev/null | tail -n +2)" ] && [ -z "$(lsblk -nro NAME "$dev" | tail -n +2)" ]; then
    grep -q "^$dev" /proc/mounts && { echo "$dev is mounted, refusing" >&2; exit 1; }
    log "$label: formatting blank $dev ($serial)"
    mkfs.ext4 -q -L "$label" "$@" "$dev"
  else
    echo "$dev ($serial) carries an unexpected signature/label '$cur'; refusing to touch it" >&2
    exit 1
  fi
  mkdir -p "$mnt"
  local opts="defaults,noatime"
  [ "$(cat /sys/block/"$(basename "$dev")"/queue/rotational)" = 0 ] && opts="$opts,discard"
  grep -q "^LABEL=$label " /etc/fstab || echo "LABEL=$label $mnt ext4 $opts,nofail,x-systemd.device-timeout=30s 0 2" >> /etc/fstab
}

for pair in $DATA_DISKS; do prepare "${pair%%=*}" "${pair#*=}" "/mnt/${pair%%=*}" -m 0; done
for pair in $PARITY_DISKS; do prepare "${pair%%=*}" "${pair#*=}" "/mnt/${pair%%=*}" -m 0 -T largefile4; done
prepare scratch "$SCRATCH_DISK" /scratch -m 1
prepare fast "$FAST_DISK" /fast -m 1
prepare appdata "$APPDATA_DISK" /opt/obelisk/appdata -m 1
systemctl daemon-reload
mount -a

# mergerfs pool over the data disks. A non-path-preserving create policy (mfs) lets mergerfs clone a
# missing parent dir onto the source branch, so hardlink imports (downloads/import -> media) always work.
branches="$(for pair in $DATA_DISKS; do printf '/mnt/%s:' "${pair%%=*}"; done)"; branches="${branches%:}"
mkdir -p /data
grep -q ' /data fuse.mergerfs ' /etc/fstab || \
  echo "$branches /data fuse.mergerfs cache.files=partial,dropcacheonclose=true,category.create=mfs,moveonenospc=true,minfreespace=50G,func.getattr=newest,fsname=mergerfs,nofail 0 0" >> /etc/fstab
systemctl daemon-reload
mountpoint -q /data || mount /data

# TRaSH tree. Created on every data branch so epmfs can place new files on any disk.
for pair in $DATA_DISKS; do
  b="/mnt/${pair%%=*}"
  mkdir -p "$b"/{torrents/{movies,tv,music,incomplete-done},soulseek/{complete,incomplete},usenet,import/{cd,dvd,music,movies,tv},media/{movies,tv,music},review}
done
mkdir -p /scratch/{torrents-incomplete,slskd-incomplete,rips/transcode,transcode,offline} /fast/{jellyfin-cache,transcode}
mkdir -p /opt/obelisk/appdata
# One unprivileged owner for all media + app data (linuxserver PUID/PGID).
getent group obelisk >/dev/null || groupadd -g 1500 obelisk
id obelisk >/dev/null 2>&1 || useradd -u 1500 -g 1500 -M -s /usr/sbin/nologin -d /opt/obelisk obelisk
chown obelisk:obelisk /data /scratch /fast /opt/obelisk/appdata
for pair in $DATA_DISKS; do chown -R obelisk:obelisk "/mnt/${pair%%=*}"/{torrents,soulseek,usenet,import,media,review}; done
chown -R obelisk:obelisk /scratch/* /fast/*
chmod 2775 /data /scratch /fast

# --- snapraid ---------------------------------------------------------------------------------
{
  echo "# managed by deploy/vm/setup.sh"
  i=1; for pair in $PARITY_DISKS; do
    [ $i = 1 ] && echo "parity /mnt/${pair%%=*}/snapraid.parity" || echo "$i-parity /mnt/${pair%%=*}/snapraid.$i-parity"; i=$((i+1)); done
  echo "content /var/snapraid/snapraid.content"
  for pair in $DATA_DISKS; do echo "content /mnt/${pair%%=*}/.snapraid.content"; done
  for pair in $DATA_DISKS; do echo "data ${pair%%=*} /mnt/${pair%%=*}/"; done
  cat <<'EOS'
exclude *.unrecoverable
exclude /lost+found/
exclude /torrents/incomplete-done/
exclude /soulseek/incomplete/
exclude *.!qB
exclude *.part
exclude .snapraid.content.tmp
autosave 500
EOS
} > /etc/snapraid.conf
mkdir -p /var/snapraid
install -m 0755 "$(dirname "$0")/snapraid-run.sh" /usr/local/sbin/obelisk-snapraid
install -m 0644 "$(dirname "$0")"/systemd/obelisk-snapraid-*.{service,timer} /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now obelisk-snapraid-sync.timer obelisk-snapraid-scrub.timer >/dev/null

# --- optical: SuperDrive unlock + disc notify (udev) -----------------------------------------
install -m 0644 "$(dirname "$0")"/udev/90-superdrive.rules /etc/udev/rules.d/
install -m 0644 "$(dirname "$0")"/udev/91-obelisk-disc.rules /etc/udev/rules.d/
install -m 0755 "$(dirname "$0")"/obelisk-disc /usr/local/bin/obelisk-disc
install -m 0755 "$(dirname "$0")"/obelisk-superdrive-unlock /usr/local/bin/obelisk-superdrive-unlock
udevadm control --reload

log "done: $(df -h --output=target,size,avail /data /scratch /fast /opt/obelisk/appdata | tail -n +2 | tr -s ' ' | tr '\n' ';')"

# --- host agent (worker's only path to docker/devices) ---------------------------------------
install -d -m 0755 /opt/obelisk/bin
install -m 0755 "$(dirname "$0")"/hostd/obelisk-hostd.py /opt/obelisk/bin/obelisk-hostd.py
install -m 0644 "$(dirname "$0")"/hostd/obelisk-hostd.service /etc/systemd/system/
systemctl daemon-reload
systemctl enable obelisk-hostd >/dev/null
systemctl restart obelisk-hostd
log "hostd: $(systemctl is-active obelisk-hostd)"

# --- backups (restic over sftp to the Proxmox host's sda; key /root/.ssh/obelisk-backup) ----------
apt-get install -y -qq restic sqlite3 >/dev/null
install -m 0755 "$(dirname "$0")"/obelisk-backup /opt/obelisk/bin/obelisk-backup
install -m 0644 "$(dirname "$0")"/systemd/obelisk-backup-*.{service,timer} /etc/systemd/system/
[ -f /root/.ssh/obelisk-backup ] || ssh-keygen -q -t ed25519 -N "" -C obelisk-backup@$(hostname) -f /root/.ssh/obelisk-backup
systemctl daemon-reload
systemctl enable --now obelisk-backup-nightly.timer obelisk-backup-weekly.timer >/dev/null

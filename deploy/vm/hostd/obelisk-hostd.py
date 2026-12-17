#!/usr/bin/env python3
"""obelisk-hostd: the least-privilege bridge between the Obelisk worker and the VM.

The worker container never gets the docker socket. Instead it talks HTTP over a unix socket
(/run/obelisk/hostd.sock, root:obelisk 0660) to this daemon, which only knows a fixed set of verbs.
Every argument is validated against an allowlist; nothing is passed to a shell.

  GET  /status            containers (name, state, health, image), VPN state, disks, snapraid
  GET  /smart             SMART health per disk
  POST /vpn               {"on": bool}  apply compose with or without compose.vpn.yaml
  POST /arm/rip           {"drive": "drive0"}  start an ARM job for that drive
  POST /eject             {"drive": "drive0"}
  POST /beets/import      {"path": "/data/import/..."}  beet import (quiet, MusicBrainz) on a path
  POST /beets/import-asis {"path", "artist", "album", "year"}  Review → music: as-is import with owner's names
  POST /recyclarr/sync    TRaSH quality profiles/formats into Sonarr + Radarr
  POST /jellyfin/restart  restart jellyfin (after config changes)
  POST /backup            {"kind": "nightly"|"weekly"}  run the backup script
"""
import json
import os
import re
import shutil
import socket
import socketserver
import subprocess
import threading
from http.server import BaseHTTPRequestHandler

ROOT = os.environ.get("OBELISK_ROOT", "/opt/obelisk")
SOCK = os.environ.get("HOSTD_SOCKET", "/run/obelisk/hostd.sock")
GID = int(os.environ.get("OBELISK_GID", "1500"))
VPN_STATE = os.path.join(ROOT, "vpn.state")
DRIVES = {"drive0": "/dev/obelisk-drive0"}           # stable udev names (deploy/vm/udev)
ARM_DEVICE = {"drive0": "sr0"}                      # name inside the ARM container
lock = threading.Lock()


def run(args, timeout=600):
    p = subprocess.run(args, capture_output=True, text=True, timeout=timeout, cwd=ROOT)
    return p.returncode, (p.stdout + p.stderr)[-4000:]


def run_stdout(args, timeout=600):
    p = subprocess.run(args, capture_output=True, text=True, timeout=timeout, cwd=ROOT)
    return p.returncode, p.stdout


def compose(*extra, vpn=None):
    if vpn is None:
        vpn = vpn_on()
    files = ["-f", "compose.yaml"] + (["-f", "compose.vpn.yaml"] if vpn else [])
    return ["docker", "compose", "--env-file", ".env", *files, *extra]


def vpn_on():
    try:
        return open(VPN_STATE).read().strip() == "on"
    except FileNotFoundError:
        return False


def status():
    code, out = run_stdout(compose("ps", "--all", "--format", "json"), 60)   # full output: run() keeps only the tail
    containers = []
    for line in out.splitlines():
        line = line.strip()
        if line.startswith("["):
            rows = json.loads(line)
        elif line.startswith("{"):
            rows = [json.loads(line)]
        else:
            continue
        for c in rows:
            containers.append({k: c.get(k) for k in ("Service", "State", "Health", "Image", "Status")})
    disks = {}
    for m in ("/data", "/scratch", "/fast", "/opt/obelisk/appdata", "/"):
        try:
            u = shutil.disk_usage(m)
            disks[m] = {"total": u.total, "used": u.used, "free": u.free}
        except OSError:
            pass
    try:
        snap = json.load(open("/var/snapraid/obelisk-status.json"))
    except (OSError, ValueError):
        snap = {}
    backups = {}
    for k in ("nightly", "weekly", "restore-test"):
        try:
            backups[k] = json.load(open(f"/var/lib/obelisk-backup/{k}.json"))
        except (OSError, ValueError):
            pass
    return {"containers": containers, "vpn": vpn_on(), "disks": disks, "snapraid": snap, "backups": backups}


def host_smart():
    """The Proxmox host's SMART summary for the passed-through disks (QEMU fakes "PASSED" inside the VM).
    Written hourly by obelisk-smart on the host; fetched with the backup key's sftp access."""
    env = {}
    try:
        for line in open(os.path.join(ROOT, ".env")):
            k, _, v = line.strip().partition("=")
            env[k] = v
    except OSError:
        return {}
    m = re.match(r"^sftp:([^@]+@[^:]+):", env.get("RESTIC_REPOSITORY", ""))
    if not m:
        return {}
    try:
        p = subprocess.run(["sftp", "-q", "-b", "-", "-i", "/root/.ssh/obelisk-backup", "-o", "BatchMode=yes",
                            "-o", "ConnectTimeout=10", "-o", "StrictHostKeyChecking=yes", "-o", "UserKnownHostsFile=/root/.ssh/known_hosts", m.group(1)],
                           input="get /var/lib/obelisk-backup/smart.json /run/obelisk/host-smart.json\n",
                           capture_output=True, text=True, timeout=30)
        if p.returncode != 0:
            return {}
        return json.load(open("/run/obelisk/host-smart.json"))
    except (OSError, ValueError, subprocess.TimeoutExpired):
        return {}


def smart():
    res = {}
    host = host_smart()
    code, out = run(["lsblk", "-dnJo", "NAME,SERIAL,SIZE,ROTA,TYPE,LABEL"], 30)
    for d in json.loads(out).get("blockdevices", []):
        if d["type"] != "disk":
            continue
        label = d.get("label") or ("system" if d["name"] == "sda" else None)
        key = d["serial"] or d["name"]
        h = host.get(key)
        if h is not None:
            res[key] = {"size": d["size"], "rotational": d["rota"], "label": label, "source": "host", **h}
            continue
        # Virtual disks (OS, appdata on the host's LVM): the guest can't see real SMART; don't pretend.
        res[key] = {"size": d["size"], "rotational": d["rota"], "label": label, "source": "virtual", "passed": None,
                    "temperature": None, "power_on_hours": None}
    if host.get("checkedAt"):
        res["_checkedAt"] = host["checkedAt"]
    return res


def set_vpn(on):
    with lock:
        if on and not os.path.exists(os.path.join(ROOT, "compose.vpn.yaml")):
            return 500, {"error": "compose.vpn.yaml missing"}
        if on:
            env = open(os.path.join(ROOT, ".env")).read()
            if not re.search(r"^PROTONVPN_WIREGUARD_PRIVATE_KEY=\S+", env, re.M):
                return 409, {"error": "ProtonVPN key not configured"}
        code, out = run(compose("up", "-d", "--remove-orphans", vpn=on), 900)
        if code == 0:
            with open(VPN_STATE, "w") as f:
                f.write("on" if on else "off")
        return (200 if code == 0 else 500), {"vpn": on if code == 0 else vpn_on(), "log": out}


def arm_rip(drive):
    if drive not in DRIVES:
        return 400, {"error": "unknown drive"}
    # ARM's container entry for a udev event, as its own udev rule runs it: as the arm user (uid 1500), so the
    # rips it writes under /data/import are owned by obelisk and the worker can move them into the library.
    code, out = run(["docker", "exec", "-d", "-u", "arm", "obelisk-arm-1", "/opt/arm/scripts/docker/docker_arm_wrapper.sh",
                     ARM_DEVICE[drive]], 60)
    return (200 if code == 0 else 500), {"started": code == 0, "log": out}


def eject(drive):
    if drive not in DRIVES:
        return 400, {"error": "unknown drive"}
    code, out = run(["eject", DRIVES[drive]], 60)
    return (200 if code == 0 else 500), {"ejected": code == 0, "log": out}


def beets_import(path, in_place=False):
    real = os.path.realpath(path)
    if not re.match(r"^/data/(import|media/music|soulseek/complete|torrents/music)(/|$)", real) or ".." in path:
        return 400, {"error": "path not allowed"}
    code, out = run(["docker", "exec", "-u", "1500:1500", "obelisk-beets-1", "beet", "-c", "/config/config.yaml",
                     "import", "-q", *(["-C", "-M"] if in_place else []), real], 3600)
    return (200 if code == 0 else 500), {"ok": code == 0, "log": out}


def beets_asis(path, artist, album, year):
    """Review → music: import an unidentified folder as-is with the owner's artist/album/year, then take
    track titles from the file names (rips and old downloads often carry junk titles)."""
    real = os.path.realpath(path)
    if not re.match(r"^/data/(import|review|soulseek/complete|torrents/music)(/|$)", real):
        return 400, {"error": "path not allowed"}
    for v in (artist, album):
        if not isinstance(v, str) or not v.strip() or len(v) > 200:
            return 400, {"error": "artist and album required"}
    sets = ["--set", f"artist={artist}", "--set", f"albumartist={artist}", "--set", f"album={album}"]
    if isinstance(year, int) and 1000 < year < 3000:
        sets += ["--set", f"year={year}"]
    beet = ["docker", "exec", "-u", "1500:1500", "obelisk-beets-1", "beet", "-c", "/config/config.yaml"]
    # In place first (-C) so the original file names are still there to take titles from; then move.
    code, out = run(beet + ["import", "-q", "-A", "-C", "-M", *sets, real], 3600)
    if code != 0:
        return 500, {"ok": False, "log": out}
    c, listing = run_stdout(beet + ["ls", "-f", "$id\t$path", f"path:{real}"], 300)
    for line in listing.splitlines():
        if "\t" not in line:
            continue
        item_id, p = line.split("\t", 1)
        stem = os.path.splitext(os.path.basename(p))[0]
        title = re.sub(r"^\s*\d{1,3}\s*[-._ ]\s*", "", stem).strip() or stem
        run(beet + ["modify", "-y", "-M", f"id:{item_id}", f"title={title}"], 300)
    run(beet + ["move", f"album:{album}", f"albumartist:{artist}"], 1800)
    return 200, {"ok": True, "log": out}


def backup(kind):
    if kind not in ("nightly", "weekly"):
        return 400, {"error": "bad kind"}
    script = os.path.join(ROOT, "bin", "obelisk-backup")
    code, out = run([script, kind], 7200)
    return (200 if code == 0 else 500), {"ok": code == 0, "log": out}


class Handler(BaseHTTPRequestHandler):
    def _send(self, code, body):
        b = json.dumps(body).encode()
        self.send_response(code)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def _body(self):
        n = int(self.headers.get("content-length") or 0)
        if n > 65536:
            return None
        try:
            return json.loads(self.rfile.read(n) or b"{}")
        except ValueError:
            return None

    def do_GET(self):
        try:
            if self.path == "/status":
                return self._send(200, status())
            if self.path == "/smart":
                return self._send(200, smart())
            self._send(404, {"error": "not found"})
        except Exception as e:  # noqa: BLE001 - report, don't die
            self._send(500, {"error": str(e)})

    def do_POST(self):
        b = self._body()
        if not isinstance(b, dict):
            return self._send(400, {"error": "bad json"})
        try:
            if self.path == "/vpn" and isinstance(b.get("on"), bool):
                return self._send(*set_vpn(b["on"]))
            if self.path == "/arm/rip":
                return self._send(*arm_rip(str(b.get("drive"))))
            if self.path == "/eject":
                return self._send(*eject(str(b.get("drive"))))
            if self.path == "/beets/import" and isinstance(b.get("path"), str):
                return self._send(*beets_import(b["path"], b.get("inPlace") is True))
            if self.path == "/beets/import-asis":
                return self._send(*beets_asis(b.get("path", ""), b.get("artist"), b.get("album"), b.get("year")))
            if self.path == "/recyclarr/sync":
                c, o = run(compose("exec", "-T", "recyclarr", "recyclarr", "sync"), 900)
                return self._send(200 if c == 0 else 500, {"ok": c == 0, "log": o})
            if self.path == "/jellyfin/restart":
                c, o = run(compose("restart", "jellyfin"), 300)
                return self._send(200 if c == 0 else 500, {"ok": c == 0})
            if self.path == "/backup":
                return self._send(*backup(str(b.get("kind"))))
            self._send(404, {"error": "not found"})
        except subprocess.TimeoutExpired:
            self._send(504, {"error": "timeout"})
        except Exception as e:  # noqa: BLE001
            self._send(500, {"error": str(e)})

    def log_message(self, fmt, *args):
        print("hostd:", self.command, self.path, args[1] if len(args) > 1 else "", flush=True)


class Server(socketserver.ThreadingMixIn, socketserver.UnixStreamServer):
    daemon_threads = True

    def get_request(self):
        req, _ = super().get_request()
        return req, ("hostd", 0)


def main():
    os.makedirs(os.path.dirname(SOCK), exist_ok=True)
    if os.path.exists(SOCK):
        os.unlink(SOCK)
    srv = Server(SOCK, Handler)
    os.chown(SOCK, 0, GID)
    os.chmod(SOCK, 0o660)
    os.chown(os.path.dirname(SOCK), 0, GID)
    os.chmod(os.path.dirname(SOCK), 0o750)
    srv.serve_forever()


if __name__ == "__main__":
    main()

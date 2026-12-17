#!/usr/bin/env bash
# Run ON the node as root: M2 acceptance checks (idempotent provisioning, no backend ports on the
# tailscale IP, health, VPN state + egress, Prowlarr/Recyclarr sync).   ssh obelisk 'sudo bash -s' < deploy/tools/check-stack.sh
cd /opt/obelisk
x() { docker compose exec -T "$@" </dev/null; }
echo "== provision re-run"
x obelisk-worker node --disable-warning=ExperimentalWarning src/main.ts provision 2>/dev/null > /tmp/prov.json
python3 -c '
import json; d=json.load(open("/tmp/prov.json"))
bad=[s for s in d if s["status"] not in ("ok","skipped") or s["changed"]]
print("steps", len(d), "changed/err:", bad or "none")'
TS=$(tailscale ip -4)
echo "== ports on $TS (only 8443 may be open)"
for p in 8096 8989 7878 8686 9696 6767 8080 5030 7982 8000 8090 8099 8191 8443; do timeout 2 bash -c "</dev/tcp/$TS/$p" 2>/dev/null && echo -n "$p:OPEN " || echo -n "$p:closed "; done; echo
echo "== web"; curl -s "http://$TS:8443/api/v1/health"; echo; curl -s -o /dev/null -w "unauthenticated /api/v1/library/home -> %{http_code}\n" "http://$TS:8443/api/v1/library/home"
echo "== containers"; docker compose ps --format '{{.Service}}={{.State}}/{{.Health}}' | tr '\n' ' '; echo
echo "== vpn: $(cat vpn.state 2>/dev/null || echo off)"
echo "qbittorrent egress: $(x qbittorrent curl -s -4 -m 10 https://ifconfig.me) | host egress: $(curl -s -4 -m 10 https://ifconfig.me)"
cat > /tmp/chk.mjs <<'JS'
const b = await import("@obelisk/backends");
console.log("prowlarr apps:", (await b.arr("prowlarr","GET","applications")).map(a=>a.name).join(","), "| indexers:", (await b.arr("prowlarr","GET","indexer")).length);
for (const a of ["sonarr","radarr"]) console.log(a, "profiles:", (await b.arr(a,"GET","qualityprofile")).map(p=>p.name).join(" | "), "| custom formats:", (await b.arr(a,"GET","customformat")).length);
JS
docker compose exec -T obelisk-worker node --input-type=module < /tmp/chk.mjs 2>&1 | tail -4

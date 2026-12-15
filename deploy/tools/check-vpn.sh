#!/usr/bin/env bash
# Run ON the node as root: M2 VPN toggle test through the worker API (the same call Settings makes).
cd /opt/obelisk
w() { docker compose exec -T obelisk-web node -e "fetch('http://obelisk-worker:8090'+process.argv[1],{method:process.argv[2],headers:{authorization:'Bearer '+process.env.OBELISK_INTERNAL_TOKEN,'content-type':'application/json'},body:process.argv[3]||undefined}).then(async r=>console.log(r.status, (await r.text()).slice(0,400)))" "$@" </dev/null; }
egress() { docker compose exec -T qbittorrent curl -s -4 -m 10 https://ifconfig.me </dev/null || echo "NO EGRESS"; }
home=$(curl -s -4 -m 10 https://ifconfig.me)
echo "home egress: $home"
echo "== VPN on"; w /vpn POST '{"on":true}'
for i in $(seq 1 24); do docker compose -f compose.yaml -f compose.vpn.yaml exec -T gluetun wget -qO- --header "X-API-Key: $(grep ^GLUETUN_API_KEY= .env | cut -d= -f2)" http://127.0.0.1:8000/v1/portforward </dev/null | grep -q "\"port\":[1-9]" && break; sleep 5; done
sleep 65   # the worker applies the forwarded port on its 30 s tick
echo "qbit egress: $(egress)"
echo "gluetun pf: $(docker compose exec -T gluetun wget -qO- --header "X-API-Key: $(grep ^GLUETUN_API_KEY= .env | cut -d= -f2)" http://127.0.0.1:8000/v1/portforward </dev/null)"
docker compose exec -T obelisk-worker node -e "
const b=process.env;fetch('http://qbittorrent:8080/api/v2/auth/login',{method:'POST',headers:{referer:'http://qbittorrent:8080','content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({username:b.QBIT_USER,password:b.QBIT_PASSWORD})}).then(r=>fetch('http://qbittorrent:8080/api/v2/app/preferences',{headers:{cookie:r.headers.get('set-cookie').split(';')[0]}})).then(r=>r.json()).then(p=>console.log('qbit listen_port', p.listen_port))" </dev/null
echo "worker vpn state:"; w /downloads GET | grep -o '"vpn":{[^}]*}'
echo "== kill switch: stop gluetun"; V="docker compose --env-file .env -f compose.yaml -f compose.vpn.yaml"; $V stop gluetun >/dev/null 2>&1; echo "gluetun: $($V ps -a --format "{{.State}}" gluetun)"; echo "qbit egress: $($V exec -T qbittorrent curl -s -4 -m 10 https://ifconfig.me </dev/null || echo NO EGRESS)"; $V up -d >/dev/null 2>&1
echo "== VPN off"; w /vpn POST '{"on":false}'
sleep 10
echo "qbit egress: $(egress)  (home $home)"; docker compose ps --format '{{.Service}}' | grep -c gluetun | sed 's/^/gluetun containers: /'

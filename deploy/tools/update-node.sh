#!/usr/bin/env bash
# Run ON the node as root: pull the repo, refresh the host agent, rebuild local images, apply compose.
#   ssh obelisk 'sudo bash -s' < deploy/tools/update-node.sh
set -euo pipefail
cd /opt/obelisk
git -C src pull -q
install -m 0755 src/deploy/vm/hostd/obelisk-hostd.py bin/obelisk-hostd.py && systemctl restart obelisk-hostd
v=$(git -C src describe --tags --always)
docker build -q -f src/infra/Dockerfile.worker -t ghcr.io/0xnullsect0r/obelisk-worker:dev --build-arg OBELISK_VERSION="$v" src >/dev/null
docker build -q -f src/infra/Dockerfile.web -t ghcr.io/0xnullsect0r/obelisk-web:dev --build-arg OBELISK_VERSION="$v" src >/dev/null
vpn=$(cat vpn.state 2>/dev/null || echo off)
files=(-f compose.yaml); [ "$vpn" = on ] && files+=(-f compose.vpn.yaml)
docker compose --env-file .env "${files[@]}" up -d --remove-orphans 2>&1 | grep -v -E "Running|Waiting|Healthy" | tail -4 || true
echo "deployed $v (vpn $vpn)"

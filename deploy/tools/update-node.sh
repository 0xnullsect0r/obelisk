#!/usr/bin/env bash
# Run ON the node as root: bring the node to the release named in .env (or to main for :dev images).
#   ssh obelisk 'sudo bash -s' < deploy/tools/update-node.sh
#
# Pinned (normal): OBELISK_WEB_IMAGE/OBELISK_WORKER_IMAGE in .env end in :vX.Y.Z → the repo checkout
#   (compose files, host agent, VM scripts) is switched to that same tag and the images are pulled from GHCR.
#   To upgrade: tag a release (CI publishes the images), then `deploy/secrets.sh push` with
#   WEB_IMAGE/WORKER_IMAGE set to the new tag, then run this.
# Development: images end in :dev → main is checked out and both images are built here.
set -euo pipefail
cd /opt/obelisk
img=$(sed -n 's/^OBELISK_WEB_IMAGE=//p' .env)
tag=${img##*:}
git -C src fetch -q --tags origin
if [[ "$tag" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  git -C src -c advice.detachedHead=false checkout -q "$tag"
  mode=pinned
else
  git -C src checkout -q main && git -C src pull -q --ff-only
  mode=dev
fi
install -m 0755 src/deploy/vm/hostd/obelisk-hostd.py bin/obelisk-hostd.py && systemctl restart obelisk-hostd
v=$(git -C src describe --tags --always)
vpn=$(cat vpn.state 2>/dev/null || echo off)
files=(-f compose.yaml); [ "$vpn" = on ] && files+=(-f compose.vpn.yaml)
if [ "$mode" = dev ]; then
  docker build -q -f src/infra/Dockerfile.worker -t ghcr.io/0xnullsect0r/obelisk-worker:dev --build-arg OBELISK_VERSION="$v" src >/dev/null
  docker build -q -f src/infra/Dockerfile.web -t ghcr.io/0xnullsect0r/obelisk-web:dev --build-arg OBELISK_VERSION="$v" src >/dev/null
else
  docker compose --env-file .env "${files[@]}" pull -q init obelisk-web obelisk-worker
fi
docker compose --env-file .env "${files[@]}" up -d --remove-orphans 2>&1 | grep -v -E "Running|Waiting|Healthy" | tail -4 || true
echo "deployed $v ($mode, vpn $vpn)"

#!/bin/sh
# On host `proxy` as root: snapshot NPM state before any change.
set -e
f=/root/npm-backup-$(date +%Y%m%d-%H%M).tgz
tar czf "$f" -C /root/Proxy data letsencrypt
sha256sum "$f"

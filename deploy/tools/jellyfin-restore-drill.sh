#!/usr/bin/env bash
# Run ON the node as root: real restore drill. Restores jellyfin.db from the latest nightly restic snapshot,
# swaps it in with Jellyfin stopped, checks Jellyfin serves the same library, then puts the original back.
set -euo pipefail
cd /opt/obelisk; set -a; . ./.env; set +a
q() { docker compose exec -T obelisk-worker node --input-type=module </dev/stdin; }
count() { echo 'const b=await import("@obelisk/backends");for(let i=0;i<60;i++){try{const r=await b.jf("GET","/Items",{query:{Recursive:true,IncludeItemTypes:"Movie,Episode,Audio",Limit:0}},"admin");console.log(r.TotalRecordCount);break}catch{await new Promise(r=>setTimeout(r,3000))}}' | q; }
before=$(count)
t=$(mktemp -d); trap 'rm -rf "$t"' EXIT
SSH_CMD="ssh -i /root/.ssh/obelisk-backup -o BatchMode=yes"
restic -o sftp.command="$SSH_CMD $(echo "$RESTIC_REPOSITORY" | sed -E 's|^sftp:([^:]+):.*|\1|') -s sftp" restore latest --tag nightly --target "$t" --include /opt/obelisk/appdata/_dumps/jellyfin_data_jellyfin.db >/dev/null
f="$t/opt/obelisk/appdata/_dumps/jellyfin_data_jellyfin.db"
[ "$(sqlite3 "$f" "PRAGMA integrity_check;")" = ok ] || { echo "restored file not ok"; exit 1; }
docker compose stop jellyfin >/dev/null 2>&1
d=appdata/jellyfin/data
cp -a $d/jellyfin.db $d/jellyfin.db.drill-orig; rm -f $d/jellyfin.db-wal $d/jellyfin.db-shm
install -o 1500 -g 1500 -m 644 "$t/opt/obelisk/appdata/_dumps/jellyfin_data_jellyfin.db" $d/jellyfin.db
docker compose start jellyfin >/dev/null 2>&1
after=$(count)
docker compose stop jellyfin >/dev/null 2>&1
mv -f $d/jellyfin.db.drill-orig $d/jellyfin.db; rm -f $d/jellyfin.db-wal $d/jellyfin.db-shm
docker compose start jellyfin >/dev/null 2>&1
echo "media items before=$before from-restored-db=$after back-on-original=$(count)"
[ "$before" = "$after" ] && echo "RESTORE DRILL PASSED" || { echo "RESTORE DRILL FAILED"; exit 1; }

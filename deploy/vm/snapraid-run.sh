#!/usr/bin/env bash
# obelisk-snapraid sync|scrub|status — wraps snapraid with a delete guard and writes a JSON status
# file the Obelisk worker shows in Settings → Libraries & storage.
set -uo pipefail
STATE=/var/snapraid/obelisk-status.json
MAX_DELETES="${MAX_DELETES:-200}"
cmd="${1:-status}"
write() { jq -n --arg op "$1" --arg result "$2" --arg detail "$3" --arg at "$(date -Is)" \
  '{op:$op,result:$result,detail:$detail,at:$at}' > "$STATE.$1"; cat "$STATE".* 2>/dev/null | jq -s 'map({(.op):.})|add' > "$STATE"; }
case "$cmd" in
  sync)
    diff="$(snapraid diff 2>&1)"; rc=$?
    if [ $rc -ne 0 ] && [ $rc -ne 2 ]; then write sync error "diff failed rc=$rc"; exit 1; fi
    removed="$(printf '%s\n' "$diff" | awk '/ removed$/{print $1}' | tail -1)"; removed="${removed:-0}"
    if [ "$removed" -gt "$MAX_DELETES" ]; then write sync blocked "$removed deletions > $MAX_DELETES; run 'MAX_DELETES=N obelisk-snapraid sync' after checking"; exit 1; fi
    if out="$(snapraid --force-zero sync 2>&1)"; then write sync ok "$(printf '%s' "$out" | tail -1)"; else write sync error "$(printf '%s' "$out" | tail -3)"; exit 1; fi ;;
  scrub)
    if out="$(snapraid scrub -p 8 -o 10 2>&1)"; then write scrub ok "$(printf '%s' "$out" | tail -1)"; else write scrub error "$(printf '%s' "$out" | tail -3)"; exit 1; fi ;;
  status) cat "$STATE" 2>/dev/null || echo '{}' ;;
  *) echo "usage: obelisk-snapraid sync|scrub|status" >&2; exit 2 ;;
esac

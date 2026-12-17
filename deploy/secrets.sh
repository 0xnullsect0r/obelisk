#!/usr/bin/env bash
# Obelisk secrets, kept in Proton Pass (vault "Obelisk", one item per service). Run on a workstation
# where pass-cli is logged in. Values never touch the repo, the terminal or logs.
#
#   deploy/secrets.sh init                  create any missing items with fresh random values (never overwrites)
#   deploy/secrets.sh push <ssh-host>       render env.tmpl via `pass-cli inject` and stream it to
#                                           <ssh-host>:/opt/obelisk/.env (root, 0600)
#   deploy/secrets.sh setup-token           issue a new 30-minute first-run setup token (then push again)
#   deploy/secrets.sh recovery-codes        issue 10 new recovery codes (Pass keeps codes, .env keeps hashes)
#
# Env: PASS_CLI (default pass-cli), VAULT (default Obelisk), PREFIX (item title prefix), TS_IP/TZ for the node (push looks them up),
#      WEB_IMAGE / WORKER_IMAGE (default ghcr.io/0xnullsect0r/obelisk-{web,worker}:latest).
set -euo pipefail
cd "$(dirname "$0")"
PASS="${PASS_CLI:-pass-cli}"
VAULT="${VAULT:-Obelisk}"
PREFIX="${PREFIX:-}"          # item title prefix, e.g. "Obelisk: " when sharing a vault
export PROTON_PASS_AGENT_REASON="${PROTON_PASS_AGENT_REASON:-Obelisk deploy secrets}"

rand() { head -c "${1:-32}" /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c "${2:-40}"; }
hex() { head -c "${1:-16}" /dev/urandom | od -An -tx1 | tr -d ' \n'; }

# Agent sessions may not view whole items, so look the title up in the item list instead.
exists() {
  "$PASS" item list "$VAULT" --filter-state active --output json 2>/dev/null | T="$PREFIX$1" python3 -c '
import json, os, sys
d = json.load(sys.stdin); items = d if isinstance(d, list) else d.get("items", [])
t = os.environ["T"]
sys.exit(0 if any((i.get("title") or (i.get("content") or {}).get("title")) == t for i in items) else 1)'
}

# create_item <title> <note> <field=value>... ; fields named *password*, *key*, *secret*, *token* are hidden
create_item() {
  local name="$1" title="$PREFIX$1" note="$2"; shift 2
  if exists "$name"; then echo "  = $title (exists, kept)"; return 0; fi
  python3 -c '
import json, re, sys
title, note, *kvs = sys.argv[1:]
fields = []
for kv in kvs:
    k, v = kv.split("=", 1)
    hidden = re.search(r"password|key|secret|token|hashes|codes", k)
    fields.append({"field_name": k, "field_type": "hidden" if hidden else "text", "value": v})
print(json.dumps({"title": title, "note": note, "sections": [{"section_name": "Obelisk", "fields": fields}]}))
' "$title" "$note" "$@" | "$PASS" item create custom --vault-name "$VAULT" --from-template - >/dev/null
  echo "  + $title"
}

# Replace one field of an existing item (used for rotations).
set_field() { "$PASS" item update --vault-name "$VAULT" --item-title "$PREFIX$1" --field "$2=$3" >/dev/null; }

recovery_pair() {  # prints "codes<TAB>hashes": 10 codes, sha256 hashes comma-joined
  local codes=() hashes=() c i
  for i in $(seq 1 10); do c="$(rand 16 5)-$(rand 16 5)-$(rand 16 5)"; codes+=("${c,,}"); hashes+=("$(printf '%s' "${c,,}" | sha256sum | cut -d' ' -f1)"); done
  printf '%s\t%s\n' "$(IFS=' '; echo "${codes[*]}")" "$(IFS=,; echo "${hashes[*]}")"
}

case "${1:-}" in
  init)
    echo "Pass vault $VAULT:"
    IFS=$'\t' read -r codes hashes < <(recovery_pair)
    create_item obelisk "Obelisk instance secrets. Setup token valid 30 min after issue; recovery codes are single-use." \
      "secret=$(rand 48 64)" "internal_token=$(rand 48 64)" "setup_token=$(rand 32 32)" "setup_token_issued=$(date +%s)" \
      "recovery_codes=$codes" "recovery_hashes=$hashes"
    create_item jellyfin "Jellyfin (internal only). Obelisk plays as the non-admin owner user." \
      "admin_user=obelisk-admin" "admin_password=$(rand 32 32)" "owner_user=owner" "owner_password=$(rand 32 32)"
    for s in sonarr radarr lidarr prowlarr bazarr; do create_item "$s" "$s API key (internal only)" "api_key=$(hex 16)"; done
    create_item qbittorrent "qBittorrent WebUI (internal only)" "username=obelisk" "password=$(rand 32 32)"
    create_item slskd "slskd API key + web password (internal only)" "api_key=$(rand 32 40)" "web_password=$(rand 32 32)"
    create_item soulseek "Soulseek network account (created on first login)" "username=obelisk-$(rand 8 6 | tr 'A-Z' 'a-z')" "password=$(rand 32 24)"
    create_item arm "Automatic Ripping Machine UI (internal only)" "username=admin" "password=$(rand 32 32)"
    create_item gluetun "gluetun control server API key (internal only)" "api_key=$(rand 32 40)"
    create_item recyclarr "Recyclarr server API key (internal only)" "api_key=$(rand 32 40)"
    create_item restic "restic repository password for Obelisk backups (appdata + irreplaceable music). Losing it loses the backups." "password=$(rand 48 48)" "repository=sftp:obelisk-backup@192.168.0.200:/mnt/pve/sda/obelisk-restic"
    ;;
  setup-token)
    set_field obelisk setup_token "$(rand 32 32)"; set_field obelisk setup_token_issued "$(date +%s)"
    echo "new setup token stored in Pass (Obelisk / obelisk / setup_token); run: deploy/secrets.sh push <host>" ;;
  recovery-codes)
    IFS=$'\t' read -r codes hashes < <(recovery_pair)
    set_field obelisk recovery_codes "$codes"; set_field obelisk recovery_hashes "$hashes"
    echo "new recovery codes stored in Pass (Obelisk / obelisk / recovery_codes); run: deploy/secrets.sh push <host>" ;;
  push)
    host="${2:?usage: secrets.sh push <ssh-host>}"
    ts_ip="${TS_IP:-$(ssh "$host" tailscale ip -4 | head -1)}"
    tz="${TZ:-$(ssh "$host" timedatectl show -p Timezone --value)}"
    tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT; chmod 700 "$tmp"
    sed -e "s|__TS_IP__|$ts_ip|" -e "s|__TZ__|$tz|" \
        -e "s|__WEB_IMAGE__|${WEB_IMAGE:-ghcr.io/0xnullsect0r/obelisk-web:latest}|" \
        -e "s|__WORKER_IMAGE__|${WORKER_IMAGE:-ghcr.io/0xnullsect0r/obelisk-worker:latest}|" env.tmpl > "$tmp/env.tmpl"
    # Optional user-supplied items: only referenced when they exist in Pass.
    exists protonvpn && echo 'PROTONVPN_WIREGUARD_PRIVATE_KEY={{ pass://Obelisk/protonvpn/wireguard_private_key }}' >> "$tmp/env.tmpl"
    exists makemkv && echo 'MAKEMKV_KEY={{ pass://Obelisk/makemkv/key }}' >> "$tmp/env.tmpl"
    sed -i "s|pass://Obelisk/|pass://$VAULT/$PREFIX|g" "$tmp/env.tmpl"
    "$PASS" inject -i "$tmp/env.tmpl" \
      | ssh "$host" 'sudo install -d -m 0750 /opt/obelisk && sudo sh -c "umask 077; cat > /opt/obelisk/.env.new && mv /opt/obelisk/.env.new /opt/obelisk/.env && chown root:root /opt/obelisk/.env && chmod 600 /opt/obelisk/.env"'
    ssh "$host" 'sudo grep -c "=" /opt/obelisk/.env | sed "s/^/.env lines: /"; sudo grep -c "{{" /opt/obelisk/.env | sed "s/^/unresolved refs: /" || true'
    ;;
  *) sed -n '2,15p' "$0"; exit 2 ;;
esac

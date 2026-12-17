#!/usr/bin/env bash
# M7 disc acceptance, one step per disc. Run ON the node as root, then put the disc in when it says so:
#   ssh obelisk 'sudo bash -s cd'      < deploy/tools/disc-test.sh   # audio CD, auto-archive ON: rip → FLAC → tagged → library → ejected
#   ssh obelisk 'sudo bash -s dvd'     < deploy/tools/disc-test.sh   # DVD, manual mode: "Import this disc" → MKV → x264 → library (or Review)
#   ssh obelisk 'sudo bash -s review'  < deploy/tools/disc-test.sh   # resolve the oldest Review item as a movie (TITLE/YEAR env), then check the library
# Prints PASS/FAIL lines. Leaves auto-archive as it found it.
set -uo pipefail
cd /opt/obelisk
MODE="${1:-cd}"
TIMEOUT_MIN="${TIMEOUT_MIN:-120}"
w() {  # worker internal API through obelisk-web (it holds the token); body via base64 to survive quoting
  local b; b=$(printf %s "${3:-}" | base64 -w0)
  docker compose exec -T obelisk-web node -e '
    const b = Buffer.from(process.argv[3] || "", "base64").toString();
    fetch("http://obelisk-worker:8090" + process.argv[2], { method: process.argv[1], headers: { authorization: "Bearer " + process.env.OBELISK_INTERNAL_TOKEN, "content-type": "application/json" }, body: b || undefined })
      .then(async (r) => { process.stdout.write(await r.text()); process.exit(r.ok ? 0 : 1); });' "$1" "$2" "$b" </dev/null
}
j() { python3 -c "import json,sys; d=json.load(sys.stdin); print(eval(sys.argv[1]))" "$1"; }
ok() { echo "PASS $*"; }
bad() { echo "FAIL $*"; FAILED=1; }
FAILED=0
state() { w GET /discs | j 'd["drives"][0]["state"]'; }
media() { w GET /discs | j 'd["drives"][0].get("media","")'; }
auto_before=$(w GET /discs | j 'd["autoArchive"]')
restore() { w PUT /discs/auto-archive "{\"on\":$( [ "$auto_before" = True ] && echo true || echo false )}" >/dev/null; }
trap restore EXIT
marker=$(mktemp); touch "$marker"
hist_before=$(w GET /discs/history | j 'len(d["items"])')
journalctl -t obelisk-superdrive -b --no-pager | tail -1 | grep -q "SCSI Status: Good" && ok "SuperDrive unlocked this boot" || bad "no SuperDrive unlock logged this boot"

wait_for() {  # wait_for <python expr on /discs json> <what>
  local i
  for i in $(seq 1 $((TIMEOUT_MIN * 12))); do
    [ "$(w GET /discs | j "$1")" = True ] && return 0
    sleep 5
  done
  bad "timed out waiting for $2"; return 1
}

case "$MODE" in
  cd)
    w PUT /discs/auto-archive '{"on":true}' >/dev/null
    echo ">>> Insert the audio CD now (auto-archive is ON)."
    wait_for 'd["drives"][0]["state"] in ("loaded","ripping","transcoding")' "the disc" && ok "disc seen: $(media)"
    wait_for 'd["drives"][0]["state"] in ("ripping","transcoding")' "the rip to start" && ok "ARM started by itself (auto mode)"
    echo "... ripping; ARM log tail follows when done"
    wait_for 'd["drives"][0]["state"] == "empty"' "the rip to finish"
    sleep 90   # post-processing: beets import + Jellyfin refresh
    w GET /discs/history | j 'd["items"][0]' ; echo
    [ "$(w GET /discs/history | j 'len(d["items"])')" -gt "$hist_before" ] && ok "history has the job" || bad "no history entry"
    [ "$(w GET /discs/history | j 'd["items"][0]["status"]')" = done ] && ok "ARM job succeeded" || bad "ARM job status: $(w GET /discs/history | j 'd["items"][0]["status"]')"
    new=$(find /data/media/music -name '*.flac' -newer "$marker" | wc -l)
    [ "$new" -gt 0 ] && ok "$new FLAC files in the library" || bad "no new FLAC in /data/media/music (check Review: $(w GET /review | j 'len(d["items"])') pending)"
    f=$(find /data/media/music -name '*.flac' -newer "$marker" | head -1)
    if [ -n "$f" ]; then
      tags=$(docker exec obelisk-jellyfin-1 /usr/lib/jellyfin-ffmpeg/ffprobe -v quiet -show_entries format_tags -of json "$f")
      echo "$tags" | grep -qi musicbrainz_albumid && ok "MusicBrainz-tagged: $(dirname "${f#/data/media/music/}")" || bad "no MusicBrainz tags on $f"
      echo "$tags" | grep -qi replaygain_track_gain && ok "ReplayGain written" || bad "no ReplayGain"
    fi
    [ "$(state)" = empty ] && ok "disc ejected / drive empty" || bad "drive state $(state)"
    ;;
  dvd)
    w PUT /discs/auto-archive '{"on":false}' >/dev/null
    echo ">>> Insert the DVD now (auto-archive is OFF: nothing should start by itself)."
    wait_for 'd["drives"][0]["state"] == "loaded"' "the disc" && ok "disc seen: $(media), waiting in manual mode"
    sleep 30
    [ "$(state)" = loaded ] && ok "manual mode: no rip started on its own" || bad "state changed to $(state) without Import"
    w POST /discs/drive0/import >/dev/null && ok "Import this disc accepted"
    wait_for 'd["drives"][0]["state"] in ("ripping","transcoding")' "the rip to start" && ok "ripping"
    wait_for 'd["drives"][0]["state"] == "empty"' "the rip + transcode to finish"
    sleep 120
    [ "$(w GET /discs/history | j 'd["items"][0]["status"]')" = done ] && ok "ARM job succeeded" || bad "ARM job status: $(w GET /discs/history | j 'd["items"][0]["status"]')"
    new=$(find /data/media/movies /data/media/tv -name '*.mkv' -newer "$marker" | head -1)
    rev=$(w GET /review | j 'len(d["items"])')
    if [ -n "$new" ]; then ok "in the library: ${new#/data/media/}"; elif [ "$rev" -gt 0 ]; then ok "unidentified → Review ($rev pending); run: TITLE='…' YEAR=… disc-test.sh review"; else bad "no MKV in the library and nothing in Review"; fi
    ;;
  review)
    id=$(w GET /review | j 'd["items"][0]["id"] if d["items"] else ""')
    [ -n "$id" ] || { bad "nothing in Review"; exit 1; }
    w POST "/review/$id" "{\"type\":\"movie\",\"title\":\"${TITLE:?set TITLE}\",\"year\":${YEAR:-null}}" >/dev/null && ok "Review item $id named ${TITLE} (${YEAR:-})" || bad "naming Review item $id failed (worker log has the reason)"
    sleep 60
    f=$(find "/data/media/movies/" -path "*${TITLE}*" -name '*.mkv' -newer "$marker" 2>/dev/null | head -1)
    [ -z "$f" ] && f=$(find "/data/media/movies/" -path "*${TITLE}*" -name '*.mkv' 2>/dev/null | head -1)
    [ -n "$f" ] && ok "moved into the library: ${f#/data/media/}" || bad "no ${TITLE} MKV under /data/media/movies"
    ;;
  *) echo "usage: disc-test.sh cd|dvd|review" >&2; exit 2 ;;
esac
echo "ARM log tail:"; w GET '/discs/drive0/log?lines=15' | j '"\n".join(d["lines"])' | sed 's/^/  /'
[ "$FAILED" = 0 ] && echo "RESULT: PASS ($MODE)" || echo "RESULT: FAIL ($MODE)"

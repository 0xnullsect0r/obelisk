#!/usr/bin/env bash
# Disc ripping test without a physical disc (Ari away from the SuperDrive). Run ON the node as root.
#
#   dvd: needs a DVD-Video ISO attached to VM 120 as a virtual drive on the Proxmox host, e.g.
#          qm set 120 --sata1 sda:iso/obelisk-test-notld-dvd.iso,media=cdrom   (then shutdown + start)
#        ARM is pointed at that virtual drive for the run, the disc event goes through the real path
#        (obelisk-disc → worker → host agent → ARM: MakeMKV rip → HandBrake → completed → library), then ARM
#        is put back on the SuperDrive.   ssh obelisk 'sudo bash -s dvd' < deploy/tools/disc-test-virtual.sh
#   cd:  simulates what abcde leaves after a CD rip (FLAC + basic tags in /data/import/cd/Artist/Album), for an
#        album MusicBrainz knows and for an unknown one, and checks beets → library and Review → library.
#        (A virtual drive can't play audio CDs, so the raw CD read itself still needs the SuperDrive.)
set -uo pipefail
cd /opt/obelisk
MODE="${1:-dvd}"
FAILED=0; ok() { echo "PASS $*"; }; bad() { echo "FAIL $*"; FAILED=1; }
w() { local b; b=$(printf %s "${3:-}" | base64 -w0)
  docker compose exec -T obelisk-web node -e '
    const b = Buffer.from(process.argv[3] || "", "base64").toString();
    fetch("http://obelisk-worker:8090" + process.argv[2], { method: process.argv[1], headers: { authorization: "Bearer " + process.env.OBELISK_INTERNAL_TOKEN, "content-type": "application/json" }, body: b || undefined })
      .then(async (r) => { process.stdout.write(await r.text()); process.exit(r.ok ? 0 : 1); });' "$1" "$2" "$b" </dev/null; }
j() { python3 -c "import json,sys; d=json.load(sys.stdin); print(eval(sys.argv[1]))" "$1"; }
files=(-f compose.yaml); [ "$(cat vpn.state 2>/dev/null)" = on ] && files+=(-f compose.vpn.yaml)

case "$MODE" in
  dvd)
    vdev=""; vsg=""
    for s in /sys/class/scsi_generic/sg*; do
      grep -q "QEMU DVD-ROM" "$s/device/model" 2>/dev/null || continue
      b=$(ls "$s/device/block" 2>/dev/null); [ -n "$b" ] || continue
      [ "$(udevadm info --query=property --name="/dev/$b" | sed -n 's/^ID_CDROM_MEDIA_DVD=//p')" = 1 ] && { vdev=$b; vsg=$(basename "$s"); }
    done
    [ -n "$vdev" ] || { bad "no virtual DVD with a disc (attach an ISO on the host first)"; exit 1; }
    ok "virtual DVD /dev/$vdev ($vsg) with media: $(udevadm info --query=property --name=/dev/$vdev | sed -n 's/^ID_FS_LABEL=//p')"
    marker=$(mktemp); touch "$marker"
    cat > /tmp/arm-virtual.yaml <<EOF
services:
  arm:
    devices: !override ["/dev/$vdev:/dev/sr0", "/dev/$vsg:/dev/sg0"]
EOF
    restore() { docker compose --env-file .env "${files[@]}" up -d arm >/dev/null 2>&1; rm -f /tmp/arm-virtual.yaml; echo "ARM back on the SuperDrive"; }
    trap restore EXIT
    docker compose --env-file .env "${files[@]}" -f /tmp/arm-virtual.yaml up -d arm >/dev/null 2>&1
    for i in $(seq 1 60); do curl -fs "http://$(docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' obelisk-arm-1):8080" >/dev/null 2>&1 && break; sleep 5; done
    ok "ARM pointed at the virtual drive"
    auto=$(w GET /discs | j 'd["autoArchive"]')
    w PUT /discs/auto-archive '{"on":true}' >/dev/null
    /usr/local/bin/obelisk-disc notify "$vdev"; sleep 8
    st=$(w GET /discs | j 'd["drives"][0]["state"]')
    case "$st" in ripping|transcoding) ok "disc event → worker → ARM started (state $st)";; *) bad "state after the disc event: $st";; esac
    for i in $(seq 1 $((6 * 60 * 12))); do   # up to 6 h: the CPU transcodes
      st=$(w GET /discs | j 'd["drives"][0]["state"]'); [ "$st" = empty ] && break; sleep 5
    done
    sleep 150   # postProcess runs every 5 minutes
    h=$(w GET /discs/history | j 'd["items"][0]')
    echo "history: $h"
    echo "$h" | grep -q "'status': 'done'" && ok "ARM job done" || bad "ARM job did not finish cleanly"
    new=$(find /data/media/movies -name '*.mkv' -newer "$marker" | head -1)
    rev=$(w GET /review | j 'len(d["items"])')
    if [ -n "$new" ]; then ok "in the library: ${new#/data/media/}"; elif [ "$rev" -gt 0 ]; then ok "unidentified → Review ($rev pending)"; else bad "no MKV in the library and nothing in Review"; fi
    w PUT /discs/auto-archive "{\"on\":$( [ "$auto" = True ] && echo true || echo false )}" >/dev/null
    ;;
  cd)
    marker=$(mktemp); touch "$marker"
    src=/scratch/rips/cdsim; rm -rf "$src"; install -d -o 1500 -g 1500 "$src"
    for f in 01_999999 02_1000000 03_Letting_You 04_Discipline 05_Echoplex 06_Head_Down 07_Lights_in_the_Sky 08_Corona_Radiata 09_The_Four_of_Us_are_Dying 10_Demon_Seed; do
      curl -sfL -o "$src/$f.m4a" "https://archive.org/download/NineInchNails-TheSlip/$f.m4a" || bad "download $f"; done   # CC BY-NC-SA, lossless
    chown -R 1500:1500 "$src"
    docker exec -u arm obelisk-arm-1 sh -c '
      out="/home/arm/music/Nine Inch Nails/The Slip"; mkdir -p "$out.tmp"; cd /home/arm/raw/cdsim
      for f in *.m4a; do n=${f%%_*}; t=$(echo "${f#*_}" | sed "s/\.m4a$//; s/_/ /g")
        ffmpeg -loglevel error -y -i "$f" -map_metadata -1 -map 0:a -c:a flac -metadata ARTIST="Nine Inch Nails" -metadata ALBUM="The Slip" -metadata TITLE="$t" -metadata TRACKNUMBER="$n" "$out.tmp/$n - $t.flac"; done
      mv "$out.tmp" "$out"
      u="/home/arm/music/Unknown Artist/Unknown Album"; mkdir -p "$u.tmp"
      for n in 01 02 03; do ffmpeg -loglevel error -y -f lavfi -i "sine=frequency=3${n}0:duration=20" -c:a flac -metadata ARTIST="Unknown Artist" -metadata ALBUM="Unknown Album" -metadata TITLE="Track $n" -metadata TRACKNUMBER=$n "$u.tmp/$n - Track $n.flac"; done
      mv "$u.tmp" "$u"'
    ok "simulated rips in /data/import/cd (a known album + an unknown one)"
    for i in $(seq 1 30); do find /data/media/music -newer "$marker" -name '*.flac' | grep -q "Nine Inch Nails" && [ "$(w GET /review | j 'len(d["items"])')" -gt 0 ] && break; sleep 20; done
    f=$(find "/data/media/music/Nine Inch Nails" -name '*.flac' -newer "$marker" | head -1)
    [ -n "$f" ] && ok "known album → library" || bad "known album not in the library"
    if [ -n "$f" ]; then t=$(docker exec obelisk-jellyfin-1 /usr/lib/jellyfin-ffmpeg/ffprobe -v quiet -show_entries format_tags -of json "$f")
      echo "$t" | grep -qi musicbrainz_albumid && ok "MusicBrainz tags" || bad "no MusicBrainz tags"
      echo "$t" | grep -qi replaygain_track_gain && ok "ReplayGain" || bad "no ReplayGain"; fi
    id=$(w GET /review | j '[i["id"] for i in d["items"] if "Unknown Album" in i["path"]][0] if d["items"] else ""')
    [ -n "$id" ] && ok "unknown album → Review" || bad "unknown album not in Review"
    [ -n "$id" ] && w POST "/review/$id" '{"type":"music","artist":"Obelisk Test","title":"Sine Test Tones","year":2026}' >/dev/null
    sleep 5; ls "/data/media/music/Obelisk Test/Sine Test Tones/" >/dev/null 2>&1 && ok "Review → named → library" || bad "named album not in the library"
    docker exec -u 1500:1500 obelisk-beets-1 beet -c /config/config.yaml rm -d -f album:"Sine Test Tones" >/dev/null 2>&1   # test tones out again
    ;;
  *) echo "usage: disc-test-virtual.sh dvd|cd" >&2; exit 2 ;;
esac
[ "$FAILED" = 0 ] && echo "RESULT: PASS ($MODE, virtual)" || echo "RESULT: FAIL ($MODE, virtual)"

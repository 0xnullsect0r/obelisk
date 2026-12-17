# Obelisk on a Wear OS watch

The watch app plays your Obelisk music: browse artists, albums and playlists, stream them, or
download albums and playlists to the watch and play them with no phone and no network. It has a
tile and a complication. It needs a watch with **Wear OS 3 or newer** (Pixel Watch, Galaxy Watch 4
and later, most current watches) and your own Obelisk instance. It talks to the instance over the
watch's own connection (Wi-Fi, LTE, or through the phone's Bluetooth link).

There are two ways to install it. They differ in how the watch gets its sign-in:

| Watch app from | Phone app from | Pair the watch with |
| --- | --- | --- |
| Google Play | Google Play | the phone: Obelisk → Manage → Settings → **Set up watch** |
| GitHub (adb) | anything, or no phone app | the watch itself: **Pair with a code** |

The phone hand-over only works between apps signed with the same key, so a watch app from
GitHub can't take it from a phone app from Google Play (and the other way round). Pair with a
code works in every case.

## A. From Google Play (closed test)

1. Make sure the Google account on the watch is in the test: open
   [play.google.com/apps/testing/dev.nullsect0r.obelisk](https://play.google.com/apps/testing/dev.nullsect0r.obelisk)
   with that account and press **Become a tester** (usually the same account as the phone; once is
   enough for both).
2. On the phone, update **Obelisk** in the Play Store to **0.2.0** or newer (Set up watch arrived in 0.2.0).
3. Install on the watch, one of:
   - on the watch: **Play Store** → search **Obelisk** → **Install**;
   - on the phone: Play Store → Obelisk → under *Available on more devices*, install on the watch;
   - on a computer: the app's Play page → **Install** → choose the watch.
4. Open Obelisk on the watch once, then on the phone: Obelisk → **Manage → Settings → Watch →
   Set up**. The phone asks your server for a device for the watch (you'll see "<phone> watch"
   under Settings → Devices on the website) and sends it over. The watch shows your library.

The watch is its own device, tied to the phone that set it up: running Set up watch again replaces
it, and revoking the phone on the website revokes its watch too. The watch can't add devices.

## B. Sideload the APK with adb

You need a computer with `adb` (Android platform tools) on the same Wi-Fi as the watch.

1. Download **Obelisk-<version>-wear.apk** from the
   [latest release](https://github.com/0xnullsect0r/obelisk/releases/latest).
2. On the watch, turn on developer options: **Settings → System → About → Versions**, tap
   **Build number** seven times (on some watches it's under Settings → About watch → Software).
3. **Settings → Developer options**: turn on **ADB debugging** and **Wireless debugging**, then
   open Wireless debugging → **Pair new device**. The watch shows an address with a port and a
   six-digit code.
4. On the computer:

   ```sh
   adb pair <ip>:<pairing-port> <six-digit-code>
   adb connect <ip>:<port>        # the port on the Wireless debugging screen (not the pairing one)
   adb devices                     # note the watch's serial, e.g. 192.168.1.40:41235
   adb -s <serial> install -r Obelisk-<version>-wear.apk
   ```

   If the watch already has the Play version, remove it first, or the install fails with a
   signature mismatch: `adb -s <serial> uninstall dev.nullsect0r.obelisk` (on the watch only).
5. Open Obelisk on the watch → **Pair with a code**:
   - address: `obelisk.nullsect0r.dev` (or your instance's; `https://` is added for you);
   - code: on the website, **Settings → Devices → Pair a device**. Codes last 5 minutes and work once.
6. Turn Wireless debugging off again when you're done.

## Using it

- **Home**: what's playing (tap for Now Playing), then **Artists**, **Albums**, **Playlists**,
  **Downloads**, **Recent** and **Settings**. Turn the crown to scroll lists.
- **Albums and playlists**: **Play**, **Shuffle**, or tap a track to start there.
  **Download to watch** fetches the whole album or playlist; the button then shows the progress
  and finally "On the watch".
- **Downloads**: everything on the watch, with the space used against your cap. Open one to play
  it, retry failed tracks, or **Remove from watch**. A track that is in both an album and a playlist
  is stored once and stays until the last of them is removed. Downloads play with no phone and no
  network (airplane mode is fine).
- **Now Playing**: previous / play-pause / next, −15 s and +15 s, shuffle, repeat (all, one, off)
  and the **queue** (tap a track to jump to it; touch and hold to move it up or down or remove it).
  **Turn the crown for the volume.** The pill at the top shows where the sound goes; tap it to pick
  headphones.
- **Where the sound goes**: Bluetooth headphones whenever they are connected. Without them the
  watch speaker plays (if your watch has one). Turn **Settings → Watch speaker** off and the watch
  opens Wear's output switcher instead, and starts playing once headphones connect. When headphones
  disconnect, playback pauses rather than jumping to the speaker.
- **In the background**: music keeps playing when you leave the app; the watch face shows the
  Obelisk chip (tap it to come back), and the watch's own media controls work too.
- **Tile**: swipe to the tiles and add *Obelisk*: the current track with previous / play-pause /
  next, or **Play a download** (all your downloads, shuffled) when nothing is playing.
- **Complication**: add *Obelisk now playing* to a watch face: the current track's title (short
  slot) or "Title · Artist" (long slot); tap to open Now Playing.
- **Recent**: albums and playlists you played on the watch, then your recently played tracks.
- **Progress**: where you stopped in a track is reported to your server like the phone app does;
  positions recorded offline are sent when the watch is back online.

### Settings

- **Storage cap**: 500 MB, 1, 2 (default), 4, 8 GB or no cap; a download that would go over it fails
  with "Over the storage cap".
- **Download quality**: Opus 128k (default: smallest, seekable), AAC 192k, or the original files.
  AAC copies from the server can't be seeked (the server sends them as fragmented MP4).
- **Download on Wi-Fi only** and **Download while charging**: off by default; downloads otherwise use
  any connection, also the phone's.
- **Watch speaker** (on by default) and **Data saver** (streams at most 256 kbit/s; the server
  transcodes bigger files).
- **Unpair this watch** forgets the token (revoke it on the website too). Downloads stay on the watch
  and play again after pairing.

## If something doesn't work

- *"Set up watch" isn't in the phone's Settings*: the phone app is older than 0.2.0. Update it, or
  use Pair with a code on the watch.
- *Set up watch says the phone has no watch set up*: pair the watch with the phone in its Wear OS
  app (Pixel Watch, Galaxy Wearable…) first.
- *Set up watch says to install Obelisk on the watch*: install it from the Play Store on the watch,
  open it once, keep the watch near the phone and try again.
- *Set up watch says the server is too old*: update the server (the watch setup endpoint arrived
  in v0.1.10), or use Pair with a code.
- *The watch says it's offline*: check the watch has internet (Settings → Connectivity); Downloads
  still play.
- *No sound*: connect Bluetooth headphones, or turn on Settings → Watch speaker (if the watch has
  one).
- *Remove a watch*: website → Settings → Devices → Revoke it (or revoke the phone that set it up).
  The watch returns to its pairing screen at its next request.

## For developers

`apps/android/wear` (Kotlin, Compose for Wear OS Material 3, Media3), built like the Aetheris watch
app: same applicationId `dev.nullsect0r.obelisk` and upload key as the phone, `minSdk 30`,
standalone. It reuses `:core` (the `/api/v1` client, models, pairing, offline position sync, and the
Set up watch payload `WatchHandover`). The version comes from `apps/android/gradle.properties`
(`obelisk.version`, `obelisk.versionCode`, or `OBELISK_VERSION` / `OBELISK_VERSION_CODE`); the watch's
versionCode is `100000000 +` the phone's, so both live in one Play listing.

```sh
cd apps/android
./gradlew :wear:testDebugUnitTest :wear:assembleDebug     # wear/build/outputs/apk/debug/wear-debug.apk
./gradlew :wear:bundleRelease :wear:assembleRelease      # signed with the upload key (keystore.properties)
```

The bundle goes to Play's Wear OS closed-testing track (`wear:<track name>`), separate from the phone's.

Set up watch: the phone calls `POST /api/v1/devices/watch` with its device token (a child device
"<phone> watch", one per phone; `docs/api.yaml`) and sends `{v, url, token, deviceId, name}` to the
watch as a Data Layer message on `/obelisk/pair`, to watches with the `obelisk_wear` capability; the
watch answers on `/obelisk/paired`. Debug builds take the same payload from adb, for emulators
without a paired phone:

```sh
adb shell am broadcast -n dev.nullsect0r.obelisk/dev.nullsect0r.obelisk.wear.DebugPairReceiver --es payload <base64 of the JSON>
```

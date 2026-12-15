# Device session — MetaMask Mobile on Android

How to run Part 2.2 of `docs/readme/release-readiness.md`: the targets live
there, this file says how to take each reading. Work in a scratch folder
outside the repository for scripts, recordings, frames, and profiles. When more
than one device is connected, add `-s <serial>` to every `adb` command.

## Contents

Steps 1 to 4 prepare the session, 5 to 14 take the readings, and 15 and 16
finish it.

1. [Set-up message](#1-set-up-message): what to send the person, with the flow list
2. [Preflight](#2-preflight): record the phone, check the build contains the feature, change settings
3. [Script the flows](#3-script-the-flows): coordinates, flow scripts, the warm-up run
4. [Switch the flag](#4-switch-the-flag): the override screen and the run order
5. [A timed run](#5-a-timed-run): recording the open, shared, and action flows, and frame runs
6. [Read a recording](#6-read-a-recording): masks, the tap frame, first change, content shown
7. [Frames](#7-frames): `gfxinfo`, and Perfetto when available
8. [Bytes and CPU](#8-bytes-and-cpu): `netstats` and `/proc/<pid>/stat`
9. [Memory loops](#9-memory-loops): growth across loops, and the background reading
10. [Polling, hidden screen, background, Basic functionality off](#10-polling-hidden-screen-background-basic-functionality-off)
11. [Bad network](#11-bad-network): offline, no internet behind Wi-Fi, and a slow connection
12. [Profiled runs](#12-profiled-runs): the release profiler, JS stalls, and heavy functions
13. [Cold starts](#13-cold-starts): launch to the unlock screen
14. [Errors](#14-errors): crash and ANR logs
15. [Finish](#15-finish): restore the phone
16. [Statistics](#16-statistics): medians and the regression rule

[Troubleshooting](#troubleshooting) is at the end.

## 1. Set-up message

Send this at the start of the check, filled in, before Part 1:

> While I audit the code, please get a phone ready for the build session
> (Part 2.2 of `docs/readme/release-readiness.md`):
>
> 1. **Build.** <One of:
>    - Merged behind its flag: last night's `exp` build, from the Runway link in
>      the nightly Slack message or the `android-apk-main-exp` artifact of the
>      `Nightly Build` run.
>    - Not merged: run `Build Mobile App` with your branch, `build_name`
>      `main-exp`, `platform` `android`.
>    - No flag: run `Build Mobile App` twice, from the commit before the feature
>      merged and from one with it.>
>
>    Also download `android-sourcemaps-main-exp` from the same run, and tell me
>    the run and where you saved the files.
>
> 2. **Phone.** A low- or mid-range Android phone with 4–6 GB of RAM and
>    Android 10 or later, with USB debugging on, plugged in. Install with
>    `adb install -r <apk>`. If it fails as a version downgrade, run
>    `adb uninstall io.metamask` first: that erases the wallet on the phone.
> 3. **Wallet.** Import a power-user wallet from the Power-user SRPs page
>    (about 30 accounts and 90 assets<; for this feature, load <axis>>), and
>    agree to share metrics.
> 4. **Settings.** Security and privacy → Auto-lock → Never, and turn on
>    fingerprint unlock.
> 5. Close other apps and turn battery saver off.
> 6. Tell me when it is ready. I think the feature's flag is `<flag>`: please
>    confirm.
> 7. **Flows.** These are the flows I plan to measure. Please confirm, or tell
>    me what to add, remove, or change:
>
>    | Flow | Kind | How to reach it from wallet home | Critical | Source |
>    | ---- | ---- | -------------------------------- | -------- | ------ |
>    | <…>  | <…>  | <…>                              | <…>      | <…>    |
>
>    <Anything you assumed, such as which button is the main action.>
>
> 8. **Slow network (optional).** If you can shape the phone's connection, for
>    example with Network Link Conditioner on a Mac that shares its connection
>    with the phone, tell me. Otherwise the slow-connection run is skipped.
>
> During the session I will ask you to unlock the app after restarts, to start
> and stop the profiler, and to switch Basic functionality off and on. I will
> turn airplane mode on for a minute at a time, and block the app's own network
> for a minute. Money flows stop at the confirmation screen: nothing is ever
> submitted.

Find the flag from the feature's selectors: the remote flag name passed to
`validatedVersionGatedFeatureFlag`, or the key read from `remoteFeatureFlags`.

## 2. Preflight

```bash
adb devices -l
adb shell getprop ro.product.model
adb shell getprop ro.build.version.release
adb shell grep MemTotal /proc/meminfo
adb shell dumpsys package io.metamask | grep -E 'versionName|versionCode|userId='
adb shell wm size
```

- Record the model, Android version, memory, version name and code, and the
  app's uid (`userId=`). More than 6 GB of memory is a **Warn**: the phone is
  not representative. Measure anyway.
- **Check the build contains the feature.**
  - The build's commit: for a nightly, `gh run download <run-id> -n nightly-build-metadata`
    and read the Android `exp` commit. For `Build Mobile App`, read
    `built_commit_sha` from the log of its **Emit build metadata** job
    (`gh run view <run-id> --log`). A run's `headSha` is the workflow's ref, not
    the branch it built. For a Runway download, find the `Nightly Build` run by
    date or version code.
  - The feature's commit: the newest commit on its paths,
    `git log -1 --format=%H origin/main -- <paths>`, or the branch tip when it
    is not merged.
  - `gh api repos/MetaMask/metamask-mobile/compare/<feature-commit>...<build-commit> --jq .status`
    must print `ahead` or `identical`.
- **Change these settings**, noting the old values so [step 15](#15-finish)
  restores them:

  ```bash
  adb shell settings get global stay_on_while_plugged_in   # note it
  adb logcat -g                                            # note the buffer sizes
  adb shell settings put system pointer_location 1
  adb shell svc power stayon true
  adb logcat -G 16M
  adb logcat -b all -c
  adb shell mkdir -p /sdcard/rr
  ```

  `pointer_location` draws a marker for taps sent with `adb shell input`, and a
  bar of numbers across the top of the screen. `show_touches` marks only
  physical touches, so it cannot time a scripted tap. `stayon true` keeps the
  screen on even after `dumpsys battery unplug`.

- **Before every run:** `adb shell input keyevent KEYCODE_WAKEUP`, and
  `adb shell dumpsys thermalservice | grep -m1 'Thermal Status'` must show `0`.
  Otherwise wait two minutes and check again.

## 3. Script the flows

1. Find coordinates with `adb shell uiautomator dump /sdcard/ui.xml` and
   `adb pull /sdcard/ui.xml`, matching elements by text, `content-desc`, or
   `resource-id`. When the dump fails ("could not get idle state", usually
   because of a running animation), take a screenshot with
   `adb exec-out screencap -p > screen.png`, open it, and read the coordinates
   from it. Ask the person when unsure.
2. Write each flow on the confirmed list as a shell script of
   `adb shell input tap <x> <y>`,
   `adb shell input swipe <x1> <y1> <x2> <y2> <ms>`, and
   `adb shell input keyevent KEYCODE_BACK`, with fixed `sleep`s, so every run
   is the same. Follow the list's path from wallet home. Before the tap that
   starts a timing, log the phone's clock with `adb shell date +%s.%N`: Sentry
   times use it.
   - **Open and shared:** from a settled wallet home, open the screen.
   - **Action:** from the feature's main screen, the main action. Stop at a
     confirmation screen, and back out of it.
   - **Interaction:** on the feature's screens, scroll the longest list from
     top to bottom, switch account, and switch network.
   - **Loop**, for the memory checks: open the feature, do the interaction,
     and go back to wallet home.
   - **Hide**, for the hidden-screen check: from the feature's main screen, go
     forward to a screen that covers it.

   A flow you cannot script (a gesture `input` cannot make, or a step that
   needs a secret) is **Not checked**. Say why.

3. Do one warm-up run per flag state. It does not count. Take the reference
   screenshots on it ([step 5](#5-a-timed-run)), and calibrate the thresholds
   in [step 6](#6-read-a-recording) on it.

## 4. Switch the flag

Open Settings → **Feature flag override**, find the flag, and set it. Then
restart: `adb shell am force-stop io.metamask` and
`adb shell am start -n io.metamask/.MainActivity`. Ask the person to unlock,
wait 10 s for wallet home to settle, and confirm with a screenshot that the
feature is there (flag on) or gone (flag off). When you cannot operate the
override screen, ask the person to switch it.

Timed runs and frame runs go off, on, on, off, off, on, on, off, off, on, so
the flag changes only between runs 1 and 2, 3 and 4, 5 and 6, 7 and 8, and 9
and 10. Do the timed run and the frame run of the same slot together.

## 5. A timed run

For the open, shared, and action flows:

1. Wake the phone, check the thermal status, and let the starting screen
   settle for 5 s.
2. Read bytes and CPU ([step 8](#8-bytes-and-cpu)).
3. Start recording in the background:
   `adb shell screenrecord --bit-rate 8000000 --time-limit 60 /sdcard/rr/<run>.mp4`
4. `sleep 1`, then run the flow script.
5. Wait for the screen to settle: 5 to 8 s after the last step.
6. Stop with `adb shell pkill -INT screenrecord`, `sleep 1`, then
   `adb pull /sdcard/rr/<run>.mp4`.
7. On the warm-up run of each flag state, take a reference screenshot of each
   loaded screen: `adb exec-out screencap -p > ref-<screen>-<flag>.png`.
8. Read bytes and CPU again.
9. Log the run: id, flag state, the phone's time at the tap, and anything
   unusual.

A frame run is the interaction flow, not recorded:
`adb shell dumpsys gfxinfo io.metamask reset`, run the flow, then read frames
([step 7](#7-frames)).

## 6. Read a recording

`screenrecord` writes a frame only when the screen changes, so frame times are
exact to the frame.

- **Frame times:** `ffprobe -v error -select_streams v:0 -show_entries frame=pts_time -of csv=p=0 <run>.mp4`. Line _n_ (from 1) is the time of frame _n_.
- **Video size:** `ffprobe -v error -select_streams v:0 -show_entries stream=width,height -of csv=p=0 <run>.mp4`. Scale tap coordinates from the device size (`adb shell wm size`) to the video size.
- **Masks:** black out the status bar and the `pointer_location` bar at the
  top, a square around the tap point about a tenth of the screen wide, the
  thin horizontal and vertical bands through the tap point (`pointer_location`
  draws crosshair lines there while the finger is down), and any region with
  live data such as prices, charts, or spinners that never stop:
  `drawbox=x=<x>:y=<y>:w=<w>:h=<h>:color=black:t=fill`. Use the same masks for
  both flag states, and list them in the session notes.
- **Tap frame:** the first frame where the tap marker appears. Crop to the
  square around the tap point and look for the first change:
  `ffmpeg -i <run>.mp4 -vf "crop=<w>:<h>:<x>:<y>,select='gt(scene,0.01)',showinfo" -f null - 2>&1 | grep -o 'pts_time:[0-9.]*'`.
  Prove it on the warm-up run. When no marker appears, times are
  **Not checked**.
- **First change:** the first frame after the tap frame where the masked
  screen changes:
  `ffmpeg -i <run>.mp4 -vf "<masks>,select='gt(scene,0.003)',showinfo" -f null - 2>&1 | grep -o 'pts_time:[0-9.]*'`
- **Content shown:** the first frame from which the masked screen matches the
  reference and keeps matching. Compare every frame with the reference by SSIM:
  `ffmpeg -i <run>.mp4 -loop 1 -i <ref>.png -lavfi "[1:v]scale=<w>:<h>,<masks>[r];[0:v]<masks>[v];[v][r]ssim=stats_file=ssim.txt:shortest=1" -f null -`.
  Each line of `ssim.txt` is one frame (`n:` counts from 1, and `All:` is the
  score). Pick the first frame whose `All` value reaches the threshold and
  stays there.
- **Thresholds:** calibrate the scene and SSIM thresholds on the warm-up run,
  then keep them fixed for every run.
- **Check the picks by eye.** Extract each picked frame and open it. `select`
  counts from 0, so frame _n_ of `ssim.txt` is
  `ffmpeg -i <run>.mp4 -vf "select=eq(n\,<n-1>)" -vframes 1 pick.png`.
  The marker is visible, the first change is real, and the content is fully
  there. When a pick is wrong, fix the threshold or the mask and read every
  run again.

Screen open time is content shown minus the tap frame. First response is the
first change minus the tap frame.

## 7. Frames

After a frame run, `adb shell dumpsys gfxinfo io.metamask` gives
`Total frames rendered`, `Janky frames` (count and percentage), and a
`HISTOGRAM` line of frame times. Frozen frames are the sum of the buckets from
`700ms` up. A run that renders no frames means the wrong package or a
backgrounded app: fix it before counting.

For the cause of janky frames, take a Perfetto trace when `trace_processor` is
available (`adb shell perfetto`, with the `android.surfaceflinger.frametimeline`
and `linux.ftrace` data sources). It is optional.

## 8. Bytes and CPU

- **Bytes:** run `adb shell dumpsys netstats --poll`, then
  `adb shell dumpsys netstats detail`. In the UID section, add up `rb`
  (received) and `tb` (sent) over every entry for the app's uid with
  `tag=0x0`. Other tags are subsets: do not add them. The difference between
  two readings is the traffic in between. Prove it first: the totals must move
  after opening a screen that fetches. When they do not, bytes are
  **Not checked**.
- **CPU:** `pid=$(adb shell pidof io.metamask)`, then
  `adb shell cat /proc/$pid/stat`. Fields 14 (`utime`) and 15 (`stime`) are in
  clock ticks (`adb shell getconf CLK_TCK`, usually 100). CPU time over a
  window is the change in `utime + stime`, divided by the tick rate. The pid
  changes after every restart. Fallback: `adb shell top -b -n 1 -p $pid`.

## 9. Memory loops

For each flag state:

1. From a settled wallet home, read TOTAL PSS from
   `adb shell dumpsys meminfo io.metamask` (older Android versions print it as
   `TOTAL:` in the App Summary). That is the start.
2. Run the loop flow 5 times, reading TOTAL PSS after each loop.
3. Wait 10 s and read it again: that is after leaving.
4. `adb shell input keyevent KEYCODE_HOME`, wait 30 s, and read resident
   memory: `TOTAL RSS` from `dumpsys meminfo`, or, when that line is missing,
   `VmRSS` from `adb shell grep VmRSS /proc/$pid/status`. That is the
   background reading.
5. Bring the app back with `adb shell am start -n io.metamask/.MainActivity`.

Growth is loop 5 against loop 2. After leaving is compared with the start.

## 10. Polling, hidden screen, background, Basic functionality off

Do each one with the flag off, then with it on. They run once each way, so
use the checklist's tolerance.

- **Polling:** open the feature's screen, wait 10 s, then read bytes every 5 s
  for 60 s. Report the gaps between bursts of traffic.
- **Hidden screen:** run the hide flow. Read bytes and CPU, wait 60 s, and read
  them again.
- **Background:**

  ```bash
  adb shell dumpsys battery unplug
  adb shell dumpsys batterystats --reset
  # read bytes and CPU
  adb shell input keyevent KEYCODE_HOME
  # wait 60 s, read bytes and CPU
  adb shell dumpsys batterystats io.metamask
  adb shell dumpsys battery reset
  ```

  `batterystats` counts only while the phone thinks it is on battery, hence
  `unplug`. From its output, report wake locks, wakeup alarms, jobs, and
  network packets.

- **Basic functionality off:** ask the person to turn off Settings → Security
  and privacy → Basic functionality. Open the feature from wallet home, or the
  screen where it would appear, while reading bytes, with the flag off and then
  on. With the Sentry connector, list the hosts of the `http.client` spans in
  each window. A host the flag-on run contacted and the flag-off run did not,
  other than the user's network RPC, is a **Fail**. Without Sentry, extra bytes
  beyond the tolerance are a **Warn**. Ask the person to turn it back on.

## 11. Bad network

Run each of the feature's screens with the flag on, and each shared screen
with the flag off and on. Start from a settled wallet home. Record every run
as in step 5, for 30 s, and read bytes before and after it. Times come from
the recording, as in step 6. `mms-network-requests` says which states each
screen must show. Its `references/simulating-bad-networks.md` covers the same
runs on an iPhone, an emulator and a simulator.

1. **Offline.** Airplane mode cuts the phone's calls too: tell the person
   before, and turn it off right after.

   ```bash
   adb shell cmd connectivity airplane-mode enable
   # wait 5 s, then open the screen while recording
   adb shell cmd connectivity airplane-mode disable
   # keep recording 30 s more
   ```

   Report what the screen shows (an offline state, cached data, an error, or a
   spinner), when it shows it, and whether the content comes back without a
   restart.

2. **No internet behind Wi-Fi** (Android 14 and later). The phone keeps its
   Wi-Fi, so the transport tier stays `WIFI` while every request from the app
   fails, like a VPN or a captive portal that drops traffic:

   ```bash
   adb shell cmd connectivity set-chain3-enabled true
   adb shell cmd connectivity set-package-networking-enabled false io.metamask
   # open the screen while recording
   adb shell cmd connectivity set-package-networking-enabled true io.metamask
   adb shell cmd connectivity set-chain3-enabled false
   ```

   Report when an error shows, whether it offers a retry, and whether the
   content comes back within 30 s of the block lifting without leaving the
   screen. A screen that still fails after that points to a data service whose
   circuit stayed open. Read bytes for 30 s after the block lifts: a burst far
   above a normal open of the screen is a retry storm. `get-package-networking-enabled io.metamask` must print
   `true` at the end.

3. **Slow connection.** Only when the person can shape the phone's connection:
   Network Link Conditioner on a Mac that shares its connection with the phone,
   or a router or hotspot that shapes traffic. Open each screen with the 3G
   profile, then with Very Bad Network, which behaves like a poor VPN. Report
   when the skeleton shows, when the content or a slow-connection message
   shows, and the bytes against a normal open. Without a shaper, this row is
   **Not checked**.

A screen that stays blank or spins for the whole 30 s is a **Fail**. Say which
of these signals the screen reacted to: offline (`useNetworkTier()` is
`'NONE'`), a failed request, or a slow connection (`useNetworkLatency()` is
`'SLOW'`).

## 12. Profiled runs

Two per flag state, after the timed runs, because profiling slows the app.

1. Ask the person: "Shake the phone and tap Start, then shake again to hide
   the panel." The panel sits in the top-right corner and would catch scripted
   taps.
2. Run the flow script.
3. Ask: "Shake the phone and tap Stop."
4. Pull the newest profile:
   `adb shell ls -t /sdcard/Download/ | grep cpuprofile | head -1`, then
   `adb pull /sdcard/Download/<file> <scratch>/`.
5. Convert it with symbols. The CLI reads the React Native config, so run it
   from the repository root with absolute paths:
   `yarn react-native-release-profiler --local <scratch>/<file> --sourcemap-path <map>`,
   where `<map>` is the `.map` file from `android-sourcemaps-main-exp`. It
   writes `<file name>-converted.json` in Chrome trace format into the
   repository root: move it to the scratch folder straight away.

Read the raw file for time and the converted one for names:

- The raw file has `samples`, each with a timestamp `ts` in microseconds and a
  stack frame id `sf`, and `stackFrames`, each with a `name` and a `parent`.
  Treat a sample as idle when its stack is only the root frame, or its leaf is
  an idle frame. Check the frame names in your file once, and say which you
  treated as idle.
- **JS stall:** the longest run of consecutive busy samples during the flow.
  Break a run where the gap between two samples is more than twice the median
  gap: Hermes may not sample an idle thread.
- **JS work:** total busy time during the flow.
- **Heaviest functions:** self time by function, from the converted file. Name
  the ones that appear with the flag on and are absent or much smaller with
  the flag off.

## 13. Cold starts

Last, because they need no unlock. Run them in blocks: 5 with the flag off, 10
with it on, then 5 with it off. That needs only two flag switches.

For each cold start:

1. `adb shell am force-stop io.metamask` and
   `adb shell input keyevent KEYCODE_HOME`. Wait 5 s, wake the phone, and
   check the thermal status.
2. Start recording, with `--time-limit 40`.
3. `sleep 1`, log `adb shell date +%s.%N`, then
   `adb shell am start -W -n io.metamask/.MainActivity`. Record `TotalTime`:
   the time to the first frame.
4. Wait for the unlock screen, then 15 s more, so the startup span is sent.
5. Stop and pull the recording.

The launch frame is the first frame where the home screen changes. The ready
frame is the first frame that matches a reference screenshot of the ready
unlock screen, taken on a warm-up cold start, and keeps matching. Cold start
is ready minus launch. Do not unlock during cold starts. When a fingerprint
prompt appears, leave it: it appears in every run.

With the Sentry connector, also read each run's `Cold Start To Unlock Ready`
span (`environment:main-exp`, the phone's `device.model`, and the logged
time). Its `startup.stage.*_ms` and `startup.engine.controller.*_ms`
attributes say which stage grew.

## 14. Errors

After each block of runs, and once at the end:

```bash
adb logcat -b crash -d | grep -i 'io.metamask'
adb logcat -b events -d | grep -E 'am_crash|am_anr' | grep -i 'io.metamask'
```

With the Sentry connector, also search for errors in `environment:main-exp`
from the phone's `device.model` during the session.

## 15. Finish

```bash
adb shell settings put system pointer_location 0
adb shell settings put global stay_on_while_plugged_in <old value>
adb shell dumpsys battery reset
adb logcat -G <old main buffer size>
adb shell rm -r /sdcard/rr
adb shell cmd connectivity airplane-mode disable
adb shell cmd connectivity set-package-networking-enabled true io.metamask
adb shell cmd connectivity set-chain3-enabled false
```

Keep the recordings and profiles in the scratch folder, and list their paths in
the report. Tell the person they can set Auto-lock back.

## 16. Statistics

- Report the median of each side, the number of runs, and the comparison
  value U.
- U counts the flag-off and flag-on pairs where flag on is faster, with ties
  as half. A small U means flag on is consistently slower.
- **5 runs each:** a regression when the medians differ by more than 10% or
  50 ms, whichever is larger, and U is 2 or less (Mann-Whitney, p < 0.05,
  two-sided).
- **10 cold starts each:** a regression when the flag-on median is more than 2%
  slower and U is 23 or less.

## Troubleshooting

| Problem                                     | Fix                                                                                                                 |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `adb devices` shows `unauthorized`          | Ask the person to accept the USB debugging prompt on the phone                                                      |
| `adb install -r` fails as a downgrade       | The phone has a higher version code. Ask the person to uninstall and set the wallet up again                        |
| `uiautomator dump` fails                    | Use a screenshot and read the coordinates from it                                                                   |
| `screenrecord` fails at full resolution     | Add `--size 1280x720`, keeping the phone's aspect ratio                                                             |
| No tap marker in the recording              | Check `pointer_location` is `1`. When it still does not show, times are **Not checked**                             |
| `gfxinfo` shows 0 frames                    | Check the package name and that the app was in the foreground                                                       |
| Bytes do not move                           | Check the uid and the `tag=0x0` entries. Otherwise bytes are **Not checked**                                        |
| `batterystats` is empty                     | Run `dumpsys battery unplug` before the reset                                                                       |
| The screen turned off or locked mid-run     | Check `stayon true` is set, wake the phone, and repeat the run                                                      |
| No profile in Downloads                     | The profiler was not started. List `/sdcard/Download/` and ask the person to run it again                           |
| The profile conversion crashes              | Run it from the repository root, with absolute paths                                                                |
| Nothing in Sentry                           | Check that sharing metrics is on, and the environment, release, and model filters. Wait two minutes and query again |
| The app crashed or was killed during a run  | Record it under errors, then repeat the run                                                                         |
| The phone heats up                          | Pause until the thermal status is `0`, and note the pause                                                           |
| `cmd connectivity airplane-mode` is refused | Ask the person to switch airplane mode from quick settings                                                          |
| `set-chain3-enabled` is unknown             | The phone is older than Android 14: the no-internet run is **Not checked**                                          |
| The app stays offline after a network run   | Check `airplane-mode` prints `disabled` and `get-package-networking-enabled io.metamask` prints `true`              |

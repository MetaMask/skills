# Simulating bad networks

How to open a feature offline, with no internet behind a working connection, and on a slow connection, on a phone, an emulator or a simulator. Use it to check the four states in rule 5 of the skill before a release, or while building them.

## Contents

- [The three runs](#the-three-runs)
- [What to record](#what-to-record)
- [Android phone](#android-phone)
- [Android emulator](#android-emulator)
- [iPhone](#iphone)
- [iOS simulator](#ios-simulator)
- [Restore](#restore)

## The three runs

| Run                                         | What it mimics                                              | What the app sees                                                              |
| ------------------------------------------- | ----------------------------------------------------------- | ------------------------------------------------------------------------------ |
| **Offline**                                 | No signal, airplane mode                                    | The transport tier is `NONE`, and requests fail at once                        |
| **No internet behind a working connection** | A captive portal, a dead VPN, a firewall that drops traffic | The transport still reads Wi-Fi or cellular while every request fails or hangs |
| **Slow connection**                         | A weak cellular signal, a congested network, a poor VPN     | Requests succeed late or time out, and measured latency can turn slow          |

Run each of the feature's screens in each run, both ways:

- **Broken before opening:** from a settled screen, cut the network, open the feature's screen, then restore the network while still on it.
- **Broken while open:** open the screen with a working network, cut it, then restore it.

Some faults show only one way. A list opened while requests were failing can stay frozen after they recover, while the same list cut after opening recovers at once.

Use a release build where you can. Debug builds are slower and may load JavaScript over the network themselves.

## What to record

Record the screen for each run (on Android, `adb shell screenrecord`), and note:

- **First state:** what the screen shows (skeleton, cached data, offline state, error, or nothing) and how long after opening it.
- **Failed state:** whether an error appears, how long it takes, and whether it offers a retry.
- **Recovery:** after the network returns, whether the content comes back without leaving the screen or restarting the app, and how long it takes. A screen that still fails minutes later points to retries that never resume or a circuit breaker that stays open. For live values (prices, balances), take two screenshots 10 s apart after the network returns: identical values mean the stream did not resume, even when the screen looks fine.
- **Retry burst:** the bytes the app receives in the 30 s after the network returns, against a normal open of the same screen. A burst far above it is stacked retries landing at once. On Android, run `adb shell dumpsys netstats --poll`, then add up `rb` over the app's `uid=<uid>` `tag=0x0` rows of `adb shell dumpsys netstats detail`. Get the uid with `adb shell dumpsys package <package> | grep userId=`.

A screen that stays blank, or spins, for the whole run is a failure of rule 5.

## Android phone

Find the package name with `adb shell pm list packages | grep -i metamask`.

**Offline.** Airplane mode also cuts the phone's calls. Tell the phone's owner before turning it on.

```bash
adb shell cmd connectivity airplane-mode enable
# open the screen and record
adb shell cmd connectivity airplane-mode disable
```

**No internet behind Wi-Fi** (Android 14 and later). This blocks one app's traffic while the phone keeps its Wi-Fi, so the system still sees a working network:

```bash
adb shell cmd connectivity set-chain3-enabled true
adb shell cmd connectivity set-package-networking-enabled false <package>
# open the screen and record
adb shell cmd connectivity set-package-networking-enabled true <package>
adb shell cmd connectivity set-chain3-enabled false
```

Check the commands exist first with `adb shell cmd connectivity help`. At the end, `adb shell cmd connectivity get-package-networking-enabled <package>` must print `true`.

**Slow connection.** Android has no built-in shaper for a phone. Share a Mac's connection with the phone and shape it with Network Link Conditioner (in Apple's Additional Tools for Xcode), or use a router or hotspot that shapes traffic. Open each screen with the 3G profile, then with Very Bad Network, which behaves like a poor VPN. Without a shaper, report the slow run as not checked.

## Android emulator

The emulator console shapes the emulator's own connection:

```bash
adb emu network speed edge     # bandwidth: gsm, gprs, edge, umts, hsdpa, lte, full
adb emu network delay umts     # latency: gprs, edge, umts, none
```

`adb emu network speed full` and `adb emu network delay none` restore it. For offline, turn off Wi-Fi and mobile data in the emulator's quick settings, or use airplane mode as on a phone. The per-app block above also works on an Android 14 or later system image.

## iPhone

Turn on Developer Mode, and connect the phone to Xcode once. Network Link Conditioner then appears in **Settings → Developer**.

- **Offline:** airplane mode from Control Center.
- **No internet behind Wi-Fi:** the **100% Loss** profile. Wi-Fi stays connected and every packet is dropped. It applies to the whole phone, not one app.
- **Slow connection:** the **3G** profile, then **Very Bad Network**.

Turn the conditioner off at the end. It stays on after you leave Settings.

## iOS simulator

The simulator uses the Mac's network. Network Link Conditioner on the Mac shapes it, with the same profiles as on the iPhone. It shapes the whole Mac, so turn it off right after the run. For offline, turn off the Mac's Wi-Fi and unplug Ethernet.

## Restore

After every run, and before leaving the session:

- airplane mode off, and Wi-Fi and data back on;
- the per-app block lifted and chain 3 disabled;
- Network Link Conditioner off on the Mac or the iPhone;
- `adb emu network speed full` and `adb emu network delay none` on an emulator.

Then open the feature once more and confirm it loads normally.

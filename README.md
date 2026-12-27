# Home Calendar

A wall calendar for the living-room TV, running on a Raspberry Pi. It pulls Google, Outlook, Yahoo and iCloud
calendars into one screen, puts the weather and local news across the top, and you set the whole thing up from
your phone. No subscriptions, no cloud account, no app store.

![Home Calendar on a 4K TV, sample data](screenshots/tv-sample.png)

*A test build at 3840×2160 with made-up calendars, weather and news.*

## Why I built it

I've been in IT for about 35 years and I still can't leave a gadget alone. I built this for my wife. Her
appointments were spread across four different calendars, and she wanted one place where she could see
everything at a glance. The ready-made wall displays wanted a monthly fee and an account in somebody else's
cloud. Meanwhile I had a Raspberry Pi and a spare TV sitting in the garage, so the answer was already in the
house.

The rules I set for myself:

- **It runs in the house.** The Pi talks to your calendar links, the weather service and your news feeds, and
  nothing else.
- **Nobody needs a password from anybody.** Each person shares a private calendar link once, and that's it.
- **It's set up from a phone.** Nobody in my house was going to SSH into anything.
- **It survives the real world:** power cuts, Wi-Fi hiccups, a bad upgrade. It comes back on its own, and an
  upgrade that fails puts the old version back by itself.

It's built on [MagicMirror²](https://magicmirror.builders), which does the heavy lifting on the display side.
I wrote four modules on top of it and packaged the lot in Docker.

## What it does

| Piece | What it does |
|---|---|
| **MMM-MultiCalendar** | Merges any number of iCal (ICS) links from Google, Outlook, Yahoo, iCloud or anything else, every 5 minutes. Recurring events, all-day events, a colour per calendar. Day, multi-day, month and list layouts. Includes the phone settings page. |
| **MMM-HomeInfo** | Weather from [Open-Meteo](https://open-meteo.com) (free, no key) and headlines from up to three RSS or Atom feeds. |
| **MMM-ScreenSize** | Fits everything to the TV automatically, or lets you pick a size from the phone. A 4K TV and a 1080p monitor need very different font sizes. |
| **MMM-HomeGate** | The front door. The TV shows the calendar without fuss; any other device has to enter the PIN first. |
| **`magic-calendar`** | One command on the Pi for status, logs, backups, upgrades and the odd PIN reset. |

<img src="screenshots/phone-settings-sample.png" alt="Phone settings page" width="260" align="right">

**Setting it up from a phone.** There's a QR code at the bottom right of the TV. Scan it, unlock with the PIN,
and you can:

- add calendars, test each link before saving, and pick colours;
- choose how many days to show and what the heading says;
- set the screen size;
- find your town for the weather and add a few local news feeds.

<br clear="right">

## Security

It's a box on your home network, and a calendar says a lot about a household, so I treat it accordingly.

- **The TV is the only thing that sees the calendar without a PIN.** Phones, tablets and laptops get a sign-in
  page first, and stay signed in for 30 days.
- **Three wrong PINs lock that device out for 15 minutes.** Ten wrong PINs from any mix of devices lock
  everyone out for 15 minutes, so hopping between devices doesn't help a guesser.
- **The PIN is never stored**, only a salted scrypt hash of it. Calendar passwords, if a feed needs one, never
  leave the Pi; the settings page only knows that one is saved.
- **The data folder is never served.** MagicMirror² serves its modules folder as plain files, and early
  versions of this project kept the data inside it. Version 2.2.0 closes that, and
  [`tools/security-test.py`](tools/security-test.py) checks it (41 checks against a built image).
- **Everything is plain HTTP on your LAN.** That's normal for a home appliance, but don't forward port 8080
  through your router. If you want it from outside the house, use a VPN.

Found a problem? Please read [SECURITY.md](SECURITY.md) before opening a public issue.

## Getting started

You need a Raspberry Pi 4 or 5 (2 GB is plenty), a 32 GB microSD card, the official power supply and a TV with
HDMI. Allow about an hour, most of it waiting on downloads.

The **[Setup Guide](SETUP-GUIDE.md)** takes you from a blank SD card to a working calendar, including where to
find the private calendar link for each provider. The short version, on a fresh 64-bit Raspberry Pi OS:

```bash
unzip home-calendar-2.2.1.zip && cd home-calendar-2.2.1
bash install.sh
sudo reboot
```

Already running 2.0, 2.1 or 2.2.0? Upgrade in place. It backs up first and rolls itself back if 2.2.1 doesn't start:

```bash
cd home-calendar-2.2.1 && bash upgrade.sh --reload-screen
```

## How it fits together

```
Raspberry Pi (Raspberry Pi OS, desktop) ── HDMI ──> TV
├─ Docker container "magic-calendar"
│    ├─ MagicMirror² v2.38.0 (server mode)    127.0.0.1:8081, the Pi only
│    ├─ MMM-HomeGate                           :8080 for other devices, checks the PIN
│    ├─ MMM-MultiCalendar, MMM-HomeInfo, MMM-ScreenSize
│    └─ settings page                          http://<pi>:8080/mmc
├─ ~/magic-calendar/data/                      your calendars and settings; upgrades never touch it
└─ Chromium in kiosk mode ──> http://localhost:8080
```

MagicMirror² is pinned to a tested release, so a rebuild can't drag in an upstream change I haven't run.

## Repository layout

```
README.md            you're reading it
SETUP-GUIDE.md       the full walk-through
release/             Home Calendar 2.2.1: installer, upgrader, Docker files and the four modules
tools/               security-test.py (checks a built image), build-guide-pdf.py (prints the guide)
screenshots/         sample data only; never a picture of a real calendar
```

## Tinkering

This is a hobby project and I'm happy for you to take it apart. A few pointers if you do:

- Test changes in Docker on a PC before they go near the TV. `tools/security-test.py <image>` should still pass.
- Keep secrets out of screenshots and issues. Calendar links work like passwords.
- Ideas and fixes are welcome; see [CONTRIBUTING.md](CONTRIBUTING.md).

## Licence

[MIT](LICENSE). MagicMirror² is MIT-licensed too, and is downloaded and used unchanged during the build.

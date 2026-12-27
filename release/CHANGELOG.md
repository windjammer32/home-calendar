# Changelog

## 2.2.1 – 2026-12-26
**Fixed**
- **A moved date of a repeating evening event now shows at its new time.** When one date of a repeating event
  from 6 PM on (7 PM in summer, US Central; the hour depends on your time zone) was moved, the calendar kept
  showing it at the old time and left out the new one. All-day and daytime events were not affected.

## 2.2.0 – 2026-12-01
**Security**
- **The calendar view now asks for the PIN on phones, tablets and laptops.** A sign-in page at `/mmc/login`
  keeps each device signed in for 30 days. The TV on the Pi itself never needs the PIN.
- **3 wrong PINs lock that device out for 15 minutes**; 10 wrong PINs from any mix of devices lock everyone
  out for 15 minutes. The page shows how many tries are left and counts down a lockout. Applies to the
  settings pages too. The TV is never locked out.
- **The data folder can no longer be downloaded.** MagicMirror² serves its `modules/` folder as plain files,
  and the calendar's `data/` folder (calendar links, saved passwords, the PIN hash) lives inside it. In
  2.1.0 and earlier any device on the network could fetch those files. They are now refused to everyone.
- **Saved calendar passwords stay on the Pi.** The settings page only learns that one is saved; leave the
  field empty to keep it.
- **Changing the PIN signs every other device out** of the calendar view.

**Changed**
- MagicMirror² now listens on `127.0.0.1:8081` only. The new MMM-HomeGate module answers on port 8080 for
  other devices and checks the PIN; the address, the QR code and the TV's kiosk URL stay the same.
- `tools/security-test.py` (in the project) checks all of the above against a built image (41 checks).

## 2.1.0 – 2026-11-30
**New**
- **Weather** top left: current temperature, conditions, high/low, feels-like and a 4-day forecast, from
  Open-Meteo (no account or key). °F or °C.
- **Local news** top right: headlines from up to three RSS/Atom links, newest first, with "2 hours ago"
  and the source; a new headline every 15 s – 2 min.
- Phone page card **Weather & news**: find the place by town or ZIP code, test news links before saving.
  Protected by the settings PIN.
- `upgrade.sh`: upgrades an existing install without sudo; backs up first and rolls back by itself if the
  new version doesn't start.
- `magic-calendar version`.

**Changed**
- Screen layout: weather · date and clock · news in one row above the calendar, one extra line of space
  before the calendar heading, the settings address and QR code at the bottom right (QR at the far right).
- MagicMirror² is pinned to **v2.38.0** (was `master`, which could change under a rebuild).
- All three modules are built into the image; no more single-file mounts over module files.
- The phone page loads the Screen size and Weather & news cards itself (MMM-ScreenSize no longer rewrites
  the settings page or reorders the web server's routes).
- One shared PIN check (`MMM-MultiCalendar/pin.js`) for all three modules.
- Installer: Raspberry Pi 4 or 5; keeps an existing `.env`; never touches `data/` or `*.bak*` copies.
- `magic-calendar` uses Docker without sudo when the user may; `backup` now includes `.env`.
- Name: Home Calendar (the `magic-calendar` command, folder and container names stay, so existing
  installs keep working).

## 2.0.x – 2026-11-18 to 2026-11-29 (Magic Calendar)
- 2.0.0 (2026-11-18): Docker bundle, MMM-MultiCalendar, phone settings page, kiosk, `magic-calendar` command.
- 2026-11-26: MMM-ScreenSize (auto fit), stacked layout.
- 2026-11-29: day layouts (1, 2, 3, 5, 7, 14 days, month, upcoming list) and upcoming days.

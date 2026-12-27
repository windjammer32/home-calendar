# Home Calendar 2.2.1

A wall calendar for a TV. A Raspberry Pi 4 or 5 runs MagicMirror² in Docker and shows your calendars, the
weather and local news full-screen. You set it all up from a phone.

```
 ┌──────────────────────────────────────────────────────────────────────────────┐
 │ ☀ 41°  Mostly clear        Monday, November 30, 2026          LOCAL NEWS     │
 │ Tue 42°/32°  Wed 59°/40° …        12:53pm            City approves plan for… │
 │                                                       Library extends hours… │
 │ Home Calendar                                                                │
 │ ┌ TODAY ───────────────────────────────────────────────────────────────────┐ │
 │ │ 8:00 AM School drop-off   10:30 AM Dentist        2:00 PM Book club      │ │
 │ └──────────────────────────────────────────────────────────────────────────┘ │
 │ Upcoming   TOMORROW …                        WEDNESDAY …                     │
 │ ● Family ● Work                                                              │
 │                                   Settings: http://<pi>:8080/mmc   [QR code] │
 └──────────────────────────────────────────────────────────────────────────────┘
```

## What's in the box

| Part | What it does |
|---|---|
| **MMM-MultiCalendar** | Merges Google, Outlook, Yahoo, iCloud and any iCal (ICS) link every 5 minutes. Day, multi-day, month and list layouts, a colour legend, and the phone settings page at `http://<pi>:8080/mmc`. |
| **MMM-HomeInfo** | Weather top left (Open-Meteo: free, no account or key) and local news top right (any RSS or Atom link). Set up on the phone, card **Weather & news**. |
| **MMM-ScreenSize** | Fits everything to the TV, or a fixed size you pick. Card **Screen size** on the phone. |
| **MMM-HomeGate** (new in 2.2.0) | The front door on port 8080. The TV gets straight in; every other device signs in with the PIN first. |
| **MagicMirror² v2.38.0** | The display framework, downloaded during the build, used unchanged and pinned to the tested release. |
| `magic-calendar` | `status`, `version`, `logs`, `restart`, `update`, `backup`, `restore`, `reset-pin`, `kiosk-on/off`, `url`, `uninstall`. |

## Fresh install (64-bit Raspberry Pi OS with desktop)

```bash
unzip home-calendar-2.2.1.zip && cd home-calendar-2.2.1
bash install.sh          # asks for your password for the system steps; 5–15 minutes on a Pi 4
sudo reboot              # the calendar opens full-screen after the reboot
```

Then scan the QR code on the TV (or open `http://<pi-ip>:8080/mmc`), **set a PIN first**, and add your
calendars, the weather location and a few news feeds. Installer options: `--no-kiosk` (no screen attached),
`--dir <path>`, `--mm-version <tag>`.

## Upgrading (from 2.0 or later)

If you're on 2.1.0 or earlier, upgrade. Those versions let any device on the network download the data folder.

```bash
unzip home-calendar-2.2.1.zip && cd home-calendar-2.2.1
bash upgrade.sh --reload-screen
```

- No sudo. Your calendars, PIN, screen size and `.env` are kept.
- It saves `~/magic-calendar-backup-<date>-pre-2.2.1.tar.gz` first and keeps the old image as
  `magic-calendar:pre-2.2.1`. If the new version doesn't come up, it puts the old one back by itself.
- Phones and laptops see the new sign-in page the first time; the TV carries on as before.

## Security, in short

- MagicMirror² listens on `127.0.0.1:8081`, the Pi only. MMM-HomeGate answers on port 8080 for everyone else.
- **The calendar view needs the PIN** on any device except the TV. A device stays signed in for 30 days, and
  changing the PIN signs everyone out.
- **3 wrong PINs lock a device out for 15 minutes; 10 from any devices lock everyone out for 15 minutes.** The
  same lockout covers the settings pages. The TV is never locked out.
- **The `data/` folder is never served,** whatever the path trickery, signed in or not.
- The PIN is stored only as a salted scrypt hash. Saved calendar passwords never leave the Pi.
- Plain HTTP on the LAN. Don't forward port 8080 through your router; use a VPN if you want it from outside.

## Files

```
home-calendar-2.2.1/
├─ install.sh  upgrade.sh  magic-calendar  VERSION  CHANGELOG.md  SHA256SUMS
├─ docker-compose.yml  docker/Dockerfile        MagicMirror² v2.38.0 + four modules, built on the Pi
├─ config/config.js  config/custom.css           layout (mounted read-only; edit, then: magic-calendar restart)
├─ kiosk/kiosk.sh                                full-screen Chromium on the Pi's desktop
└─ modules/  MMM-MultiCalendar/  MMM-HomeInfo/  MMM-ScreenSize/  MMM-HomeGate/
```

Your data lives in `~/magic-calendar/data` on the Pi: `calendars.json`, `settings.json`, `screen.json`,
`homeinfo.json` and `view-sessions.json`. Calendar links work like passwords, so keep that folder to yourself.

## Notes from the workbench

- **Editing `config.js` or `custom.css` on the Pi:** they're mounted as single files. Editors that save by
  replacing the file (`sed -i` included) leave the container on the old copy until `magic-calendar restart`.
  Module files live inside the image; change them in a new release and run `upgrade.sh`.
- **Privacy:** the Pi talks to your calendar links, Open-Meteo (with your chosen place's coordinates) and your
  news links. Nothing else.
- **How 2.2.1 was tested:** the image was built on a PC, passed the same 41 security checks, and put 36 made-up
  repeating series in the right place (2.2.0: 21 of 36). The changed file also runs on a Raspberry Pi 4. The
  2.2.1 upgrade itself has not been run on a Pi; `upgrade.sh` is the same as in 2.2.0.
- **How 2.2.0 was tested:** the image was built on a PC and checked with `tools/security-test.py` (41 checks:
  sign-in, lockouts, the data folder, saved passwords, PIN changes, the TV's access). A real browser signed in
  and drew the calendar with live updates. Then it went onto a Raspberry Pi 4 through `upgrade.sh`, with the
  existing calendars and settings kept.

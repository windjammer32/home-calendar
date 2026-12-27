# Home Calendar 2.2.1 – Setup Guide

This guide takes a blank Raspberry Pi to a wall calendar on your TV. The calendar shows your Gmail, Yahoo,
Outlook and iCloud calendars together, with the weather and local news across the top, and you manage it all
from your phone. Allow about an hour. Most of that is waiting for downloads and the first build.

![Home Calendar on a TV, with sample data](screenshots/tv-sample.png)

*What you'll end up with (sample data). Weather top left, date and time in the middle, local news top right,
your calendars below, and a QR code at the bottom right that opens the settings page on your phone.*

A word before we start: I've been in IT for a long time, and I wrote this guide for the person I built the
calendar for, not for other IT people. If a step looks obvious to you, skip ahead. If it doesn't, that's what
the detail is there for.

Once it's set up, the Pi does three things by itself every time it powers on:

- **Calendar service.** It runs in the background, downloads your calendars every few minutes, and fetches the
  weather and news every 15 minutes.
- **Settings page.** You open it on your phone at `http://<pi-address>:8080/mmc` to add calendars and change
  what's on screen.
- **Full-screen browser.** It shows the calendar on the TV.

**Contents**

1. [What you need](#what-you-need)
2. [Put Raspberry Pi OS on the SD card](#step-1--put-raspberry-pi-os-on-the-sd-card)
3. [First boot and updates](#step-2--first-boot-and-updates)
4. [Copy the Home Calendar file to the Pi](#step-3--copy-the-home-calendar-file-to-the-pi)
5. [Run the installer](#step-4--run-the-installer)
6. [Restart and check it's working](#step-5--restart-and-check-its-working)
7. [Get the calendar link from each account](#step-6--get-the-calendar-link-from-each-account)
8. [Set it up from your phone](#step-7--set-it-up-from-your-phone)
9. [Everyday use](#step-8--everyday-use)
10. [Upgrading from an earlier version](#upgrading-from-an-earlier-version)
11. [Troubleshooting](#troubleshooting)
12. [How Home Calendar came to be](#how-home-calendar-came-to-be)

---

## What you need

| Item | Notes |
|---|---|
| Raspberry Pi 4 or Pi 5 | A Pi 4 with 4 GB works well, and that is what the calendar was built and tested on. 2 GB works too. |
| The official Raspberry Pi power supply | Use the 15 W supply for a Pi 4 or the 27 W one for a Pi 5. Weaker supplies cause random restarts and "low voltage" warnings. |
| microSD card, 32 GB or larger | A fast "A2" card makes the first build quicker. |
| A TV or monitor, plus a micro-HDMI to HDMI cable | Both the Pi 4 and Pi 5 use micro-HDMI. Use the port next to the USB-C power port (HDMI0). A 4K TV is fine, because the calendar sizes itself to the screen. |
| USB keyboard and mouse | You only need them during setup. |
| Internet (Wi-Fi or Ethernet) | The installer downloads about 1 GB. |
| A computer with an SD card reader | To put Raspberry Pi OS on the card. |
| `home-calendar-2.2.1.zip` | The Home Calendar package. |

**How to run the commands in this guide.** Use the Pi's **Terminal** app: click the black icon on the top bar,
or press **Ctrl + Alt + T**. Type or paste each command, then press **Enter**. To paste in Terminal, press
**Ctrl + Shift + V**.

---

## Step 1 – Put Raspberry Pi OS on the SD card

You need **Raspberry Pi OS (64-bit) with desktop**. The "Lite" version has no screen output, so it can't show
the calendar.

1. On your computer, download and install **Raspberry Pi Imager** from raspberrypi.com/software.
2. Put the microSD card in your computer and open Raspberry Pi Imager.
3. Choose **Device** → your Pi model (Raspberry Pi 4 or 5).
4. Choose **OS** → **Raspberry Pi OS (64-bit)**. It's the top option, the one with the desktop.
5. Choose **Storage** → your microSD card. Double-check it's the card, because everything on it will be erased.
6. Click **Next**. When it asks "Would you like to apply OS customisation settings?", click **Edit Settings**
   and fill in:
   - **Hostname:** `calendar`. You'll be able to reach the Pi at `calendar.local`.
   - **Username and password:** pick your own and write them down.
   - **Wireless LAN:** your Wi-Fi name and password, and your country.
   - **Locale:** your time zone and keyboard layout.
   - **Services tab (optional):** turn on **Enable SSH**. This lets you run commands from your computer later
     without plugging a keyboard into the Pi.
7. Click **Save** → **Yes** → **Yes** to write the card. Wait for "Write Successful" (5–10 minutes), then take
   the card out.

> **Get the time zone right.** The calendar uses the Pi's time zone to put events at the right time.

---

## Step 2 – First boot and updates

1. Put the microSD card in the Pi; the slot is on the underside. Connect the TV to **HDMI0**, and plug in the
   keyboard, the mouse and the network cable if you're using one. **Plug in the power last.**
2. The first start takes 1–2 minutes and may restart once by itself. You'll end up at the desktop.
3. If a **Welcome to Raspberry Pi** window appears, follow it. It's fine to let it update software.
4. Open Terminal and bring everything up to date:

   ```bash
   sudo apt update
   sudo apt full-upgrade -y
   ```

   Enter your password when asked. Nothing appears on screen as you type it, and that's normal. The update takes
   5–15 minutes.

5. Restart:

   ```bash
   sudo reboot
   ```

6. Open Terminal again and check that you're on the 64-bit system:

   ```bash
   uname -m
   ```

   It should print `aarch64`. If it prints `armv7l`, you have the 32-bit system and need to redo Step 1.

7. Find the Pi's network address:

   ```bash
   hostname -I
   ```

   The first number, for example `192.168.1.42`, is the address. Write it down.

> **Tip:** give the Pi a fixed address. In your router's settings this is usually called a **DHCP
> reservation**. Without one, the Pi's address can change after a router restart, and the QR code and your phone
> bookmark stop working until the calendar restarts.

---

## Step 3 – Copy the Home Calendar file to the Pi

Use either option.

**Option A – USB stick**

1. Copy `home-calendar-2.2.1.zip` onto a USB stick.
2. Plug the stick into the Pi. When the file manager opens, drag the zip into the **Downloads** folder.

**Option B – Over the network (if you turned on SSH in Step 1)**

Open a terminal on a Mac or Linux computer, or PowerShell on Windows, in the folder with the zip. Then run this,
using your own username instead of `you`:

```bash
scp home-calendar-2.2.1.zip you@calendar.local:~/Downloads/
```

Type `yes` if it asks whether to trust the Pi, then enter your Pi password.

**Unzip it.** On the Pi, in Terminal:

```bash
cd ~/Downloads
unzip -o home-calendar-2.2.1.zip
cd home-calendar-2.2.1
ls
```

The last command lists the files: `install.sh`, `upgrade.sh`, `magic-calendar`, `README.md`, `CHANGELOG.md`,
`docker-compose.yml`, and the folders `config`, `docker`, `kiosk` and `modules`.

> **Optional check.** `sha256sum -c SHA256SUMS` confirms that every file arrived intact. Each line should end
> in `OK`.

---

## Step 4 – Run the installer

One command installs everything, starts the calendar and sets up the full-screen display. Run it as your normal
user, **without** `sudo` in front, because it asks for your password when it needs it:

```bash
bash install.sh
```

Keep the Pi plugged in and online until it finishes. The first run takes **15–25 minutes on a Pi 4** and less
on a Pi 5. Each stage starts with a coloured `==>` line:

| Stage | What happens | Typical time |
|---|---|---|
| Installing system packages | Small helper tools, including the QR code maker and `calendar.local` name support | 1–2 min |
| Installing Docker | The container system the calendar runs in. It's skipped if Docker is already installed. | 2–4 min |
| Copying Home Calendar 2.2.1 to ~/magic-calendar | Copies the package into your home folder. This copy is the one that runs. | seconds |
| Building the Docker image | Downloads MagicMirror² v2.38.0 and builds the calendar, weather and news modules | 5–15 min |
| Waiting for the calendar to start | Prints dots, then ✓ | under 1 min |
| Installing the 'magic-calendar' command | Adds the command you'll use in Step 8 | seconds |
| Setting up the full-screen display | Installs the Chromium browser, turns on automatic login and stops the screen from going blank | 1–3 min |
| All set! | Shows a QR code and the settings link | – |

You'll probably see yellow `[!]` notes and a lot of build text scroll past. That's normal. Only a **red** message
that stops the installer matters, and if you see one, go to [Troubleshooting](#troubleshooting).

**Installer options.** You only need these in special cases. Add them after `bash install.sh`:

```bash
bash install.sh --no-kiosk               # this Pi has no screen; use the calendar from other devices
bash install.sh --dir /home/you/calendar # install somewhere other than ~/magic-calendar
```

You can safely run `bash install.sh` again later. It keeps your calendars, PIN and settings.

---

## Step 5 – Restart and check it's working

Restart so that automatic login and the full-screen display take effect:

```bash
sudo reboot
```

About a minute after the desktop appears, the TV switches to the full-screen calendar. Because nothing has been
set up yet, you'll see:

- the date and time
- the heading "Home Calendar" with an empty day
- a small "set it up on the phone page" note in each top corner, where the weather and news will go
- the settings address and QR code at the bottom right

**To check each part:** press **Ctrl + Alt + T** to open Terminal over the calendar, then run:

```bash
magic-calendar status
```

You should see a `magic-calendar` row marked **Up**, followed by your settings link. To also print the version:

```bash
magic-calendar version
```

> To leave full-screen mode for desktop work, press **Alt + F4**. The calendar comes back at the next restart,
> or you can start it straight away with `~/magic-calendar/kiosk/kiosk.sh &`.

---

## Step 6 – Get the calendar link from each account

Every calendar service gives each calendar a private **iCal (ICS) link**. The Pi reads that link, so it never
needs your account password. Do these steps in a web browser on a computer, because most of these options don't
exist in the phone apps. Paste each link into a note you can open on your phone in Step 7.

> **Treat these links like passwords.** Anyone who has one can read that calendar. If a link ever leaks, use the
> provider's **Reset** option and put the new link into the settings page.

### Gmail / Google Calendar

1. Go to calendar.google.com and sign in.
2. In the left sidebar under **My calendars**, point at the calendar → **⋮** → **Settings and sharing**.
3. Scroll to **Integrate calendar** and copy **Secret address in iCal format**.
4. Repeat this for each calendar you want. Every calendar has its own link.

Don't use the **Public address** just above it. That one only works if the calendar is fully public. On a work or
school account, the secret address may be turned off by the administrator.

### Yahoo Calendar

1. Sign in to Yahoo Mail on the web and open the calendar.
2. Choose **Actions** → **Share**, and pick the calendar.
3. Turn on **Enable my public calendar**, then **Get shareable link**.
4. Copy the link under **To import into a Calendar app (ICS)**, not the HTML one, and click **Save**.

### Outlook.com / Hotmail / Microsoft 365

1. Go to outlook.com and open **Calendar**.
2. Click the **⚙ Settings** gear → **Calendar** → **Shared calendars**.
3. Under **Publish a calendar**, choose the calendar and **Can view all details**, then click **Publish**.
4. Click the **ICS** link → **Copy link**.

On a work Microsoft 365 account, your IT department may have turned publishing off.

### iCloud (Apple)

1. On your iPhone, open the **Calendar** app and tap **Calendars** at the bottom.
2. Tap the **ⓘ** next to the calendar.
3. Turn on **Public Calendar** → **Share Link** → **Copy**.

The link starts with `webcal://`. Paste it exactly as it is, because the calendar understands that format.

### Anything else

School calendars, sports schedules, Proton, Fastmail and holiday calendars usually offer a "Subscribe",
"Export" or "iCal" link, and these work the same way. For US holidays you can use:

```
https://calendar.google.com/calendar/ical/en.usa%23holiday%40group.v.calendar.google.com/public/basic.ics
```

---

## Step 7 – Set it up from your phone

Your phone must be on the **same Wi-Fi** as the Pi. Its "guest" network or mobile data won't work.

### Open the settings page

Use any one of these:

- Point your phone camera at the **QR code** at the bottom right of the TV and tap the link.
- Type `http://192.168.1.42:8080/mmc` into your phone's browser, using the address from Step 2.
- Type `http://calendar.local:8080/mmc`. This works on iPhones and most computers, but some Android phones don't
  support `.local` names.

When it opens, choose **Share → Add to Home Screen** (iPhone) or **⋮ → Add to Home screen** (Android), so it
opens like an app.

<img src="screenshots/phone-settings-sample.png" alt="The settings page on a phone" width="280" align="right">

### Set a PIN first

Do this before anything else. Until there's a PIN, anyone on your Wi-Fi can open the settings page and the
calendar itself.

1. Scroll to **Security**.
2. Enter a 4–10 digit PIN and tap **Set**. Longer is better; your phone remembers it anyway.

What the PIN protects from then on:

- **The settings page** asks for it when it opens, and remembers it until you close the tab.
- **The calendar view** on any device other than the TV. Open `http://<pi-address>:8080` on a phone or laptop
  and you get a **Home Calendar** sign-in page first. That device then stays signed in for 30 days.
- **The TV never asks.** It's the Pi showing its own screen.

<img src="screenshots/phone-sign-in.png" alt="The sign-in page on a phone" width="240" align="right">

**Wrong PINs:** after 3 wrong tries a device is locked out for 15 minutes, and the page counts down. If wrong
PINs pile up from several devices (10 within 15 minutes), every device is locked out for 15 minutes. The TV
keeps working either way. Changing the PIN signs every other device out, which is handy if a phone goes missing.

If you forget the PIN, see `magic-calendar reset-pin` in Step 8.

<br clear="right">

### Add your calendars

1. Tap **＋ Add calendar**.
2. **Name:** what shows in the colour legend, for example "Family" or "Work".
3. **Service:** Gmail, Yahoo, Outlook, iCloud or Other. The help text under it repeats the Step 6 instructions.
4. **Calendar link:** paste the link from Step 6.
5. **Colour:** tap the circle to pick a colour for this calendar's events.
6. Tap **Test link**. Green means it works, and it shows how many events it found. Red explains what's wrong (see
   [Troubleshooting](#troubleshooting)).
7. Repeat for every calendar, then tap **Save & update display** at the bottom. The TV updates within a few
   seconds.

Each calendar also has **More options**, where you can use an emoji instead of the colour dot or hide events
containing certain words (such as "Busy"). The switch on a calendar hides it without deleting it, and the ↑ ↓
buttons change the order.

### Choose what the screen shows (Display)

| Setting | What it does |
|---|---|
| Heading | The title above the calendar, for example "Home Calendar" or "The Smith Family" |
| Layout | Today only, 2, 3, 5, 7 or 14 days, a month, or just a list of upcoming events |
| Upcoming days | Extra days shown underneath the layout, for example Today plus the next 2 days |
| Events per day | How many events fit in one day before it shows "+N more" (month and 14-day layouts) |
| Refresh every (minutes) | How often the Pi downloads your calendars again (5 is a good choice) |
| Clock | 12-hour (3:30 PM) or 24-hour (15:30) |
| Hide events containing | Words to filter out on every calendar |
| Settings link on screen | QR code + address, address only, or hidden |

Tap **Save & update display** after any change.

### Screen size

The calendar fits itself to the TV on **Auto fit**, which is right for most screens. If you'd like everything
bigger or smaller, choose **Manual** and pick a size.

### Weather & news

**Weather (top left):**

1. Type your town or ZIP code and tap **Find**.
2. Tap the right place in the list.
3. Choose **°F** or **°C**.

The weather comes from Open-Meteo, a free service that needs no account.

**Local news (top right):**

1. Paste up to three news links, one per line. These must be **RSS** links, which most local TV stations and
   newspapers have. Look for "RSS" at the bottom of their website, or try adding `/rss` to the end of their web
   address.
2. Tap **Test links**. A ✓ shows how many headlines each link has. A ✗ means that link isn't a news feed.
3. Choose how often the next headline appears: every 15 seconds, 30 seconds, 1 minute or 2 minutes.

Tap **Save weather & news**. The TV shows them within a few seconds, and the Pi updates them every 15 minutes.
To turn either one off, use its switch.

<br clear="right">

---

## Step 8 – Everyday use

After setup the calendar looks after itself. It starts after power cuts and refreshes on its own. You only need
Terminal for the occasional check, backup or upgrade.

| Command | When to use it |
|---|---|
| `magic-calendar status` | Check that it's running, and show the settings link |
| `magic-calendar version` | Show which Home Calendar version is running |
| `magic-calendar url` | Show the settings link and a QR code in Terminal |
| `magic-calendar logs` | Watch what it's doing, including any errors (press Ctrl + C to stop) |
| `magic-calendar restart` | Restart the calendar |
| `magic-calendar stop` / `start` | Turn the calendar off or on |
| `magic-calendar update` | Rebuild the same version, for example after a problem (10–15 min). Your settings are kept. |
| `magic-calendar backup` | Save your calendars and settings to `~/magic-calendar-backup-<date>.tar.gz` |
| `magic-calendar restore <file>` | Put a backup back |
| `magic-calendar reset-pin` | Remove a forgotten settings PIN |
| `magic-calendar kiosk-off` / `kiosk-on` | Stop or bring back the full-screen display at login |
| `magic-calendar uninstall` | Remove the calendar. Your data folder is kept. |

### Good habits

- **Keep the Pi's system up to date** about once a month:

  ```bash
  sudo apt update && sudo apt full-upgrade -y
  sudo reboot
  ```

- **Back up after you've set everything up,** and copy the backup somewhere safe, such as a USB stick:

  ```bash
  magic-calendar backup
  ```

### Where things are kept

| On the Pi | What's in it |
|---|---|
| `~/magic-calendar/data/calendars.json` | Your calendars and their links |
| `~/magic-calendar/data/settings.json` | Display options and the PIN (stored scrambled, never as the digits) |
| `~/magic-calendar/data/screen.json` | Screen size |
| `~/magic-calendar/data/homeinfo.json` | Weather location and news links |
| `~/magic-calendar/.env` | Time zone and the Pi's name |

Upgrades and reinstalls never touch the `data` folder.

> **Privacy.** The Pi only contacts your calendar links, Open-Meteo (with the location you chose) and your news
> links. Nothing else leaves the house.

---

## Upgrading from an earlier version

If the Pi already runs Magic Calendar 2.0 or later, you don't need to start again. **If you're on 2.1.0 or
earlier, please do upgrade:** those versions let any device on your network download the data folder, which
holds your calendar links. Copy `home-calendar-2.2.1.zip`
to the Pi (Step 3), then run:

```bash
cd ~/Downloads
unzip -o home-calendar-2.2.1.zip
cd home-calendar-2.2.1
bash upgrade.sh --reload-screen
```

- **No password needed.** It takes 5–15 minutes on a Pi 4.
- **Everything is kept:** your calendars, PIN, screen size and settings.
- **It makes a backup before it changes anything,** called `~/magic-calendar-backup-<date>-pre-2.2.1.tar.gz`.
- **It undoes itself on failure.** If the new version doesn't start, it puts the old version back automatically.
- **At the end,** it may print one optional command, starting with `sudo`, that adds the new
  `magic-calendar version` command. Copy and run it if you'd like that.

After an upgrade from 2.1 or older, phones and laptops will see the new sign-in page the first time they open the calendar.
The TV carries on as before. If you came from 2.0, add the weather and news from your phone
([Step 7](#weather--news)).

---

## Troubleshooting

Start with `magic-calendar logs`, because most problems are explained there in plain words.

| What you see | Likely cause | What to do |
|---|---|---|
| `permission denied ... docker.sock` | Your user was only just given permission to use Docker | Restart the Pi (`sudo reboot`) |
| The installer stops at "Building the Docker image" with a network error | The internet dropped for a moment | Check the connection and run `bash install.sh` again. It continues where it stopped. |
| The TV shows the desktop, not the calendar | Automatic login or the full-screen start didn't take effect | Run `sudo raspi-config` → **System Options** → **Boot / Auto Login** → **Desktop Autologin**, then `magic-calendar kiosk-on` and restart |
| The TV says "This site can't be reached" | The calendar hasn't started yet | Wait a minute, then run `magic-calendar status`. If it isn't **Up**, run `magic-calendar logs`. |
| The phone can't open the settings page | The phone is on a different network, or the Pi's address changed | Join the same Wi-Fi, and run `magic-calendar url` on the Pi for the current link |
| `calendar.local` doesn't work | Some Android phones don't support `.local` names | Use the numbered address instead |
| "Unlock the page with your PIN first" | The settings page was opened without the PIN | Reload the page and enter the PIN |
| Test link: "access denied (HTTP 401/403)" | You copied a public or web-page link, not the private ICS one | Copy the secret iCal / ICS link again (Step 6) |
| Test link: "link not found (HTTP 404)" | The link was reset, or the calendar was unpublished | Get a fresh link from the provider |
| Test link: "not an iCal feed" | The link opens a web page, not a calendar | Use the ICS link, not the HTML or web-page one |
| Calendar changes take hours to appear | Some providers, Google especially, only update these links every few hours | Nothing to fix on the Pi. It checks every few minutes, but the provider decides when changes show up. |
| Times are off by an hour or more | The Pi's time zone is wrong | Run `sudo raspi-config` → **Localisation Options** → **Timezone**, then run `bash install.sh` again from the unzipped folder |
| Test link: "can't find that server" | A typo in the link, or the Pi is offline | Paste the link again, and check the Pi's internet |
| The phone page shows an error after "Weather:" | The Pi lost internet, or the weather service is briefly down | It tries again every 15 minutes. If it keeps happening, check the Pi's internet. |
| News test: "No headlines found – is this an RSS or Atom link?" | The link is a web page, not a news feed | Look for the site's RSS link, often at the bottom of its home page |
| The screen goes black after a while | Screen blanking is still on | Run `sudo raspi-config` → **Display Options** → **Screen Blanking** → **No**, then restart |
| Everything is too big or too small | The screen size setting | On the phone page, set **Screen size** to **Auto fit**, or choose a size under **Manual** |
| Forgot the settings PIN | – | Run `magic-calendar reset-pin` |
| "Too many wrong PINs. Try again in 14:32" | 3 wrong tries from this device, or 10 from all devices together | Wait it out; the countdown is exact. The TV isn't affected. |
| A phone shows the sign-in page again | 30 days have passed, or someone changed the PIN | Enter the current PIN |
| "Low voltage" warning or random restarts | The power supply is too weak | Use the official power supply for your Pi model |

If you're still stuck, save the end of the log and share it with whoever helps you:

```bash
cd ~/magic-calendar && docker compose logs --tail=50
```

---

## How Home Calendar came to be

I built this for my wife. Her appointments were spread across four calendars, and she wanted one place to see
everything at a glance, without logging into anything. The wall-display products I looked at all wanted a monthly
subscription and somebody else's cloud. I had a Raspberry Pi and a spare TV sitting in the garage, so I put them
to work. I built it in stages, and each one ran on a test setup before it went anywhere near the real TV.

| Date | Version | What changed |
|---|---|---|
| 2026-11-18 | **Magic Calendar 2.0.0** | The first complete build. MagicMirror² in Docker on the Pi, plus a calendar module that merges Google, Outlook, Yahoo, iCloud and any iCal link. A phone settings page with a PIN, the full-screen display, the `magic-calendar` command and a printed setup guide. |
| 2026-11-26 | Screen size | Everything looked tiny on a 4K TV. MMM-ScreenSize fits the display to the screen by itself, with a manual override on the phone. The first auto fit pushed the top off the screen, so the layout became clock above, calendar below. |
| 2026-11-29 | Day layouts | Today only, 2, 3, 5, 7 or 14 days, a month, or a list, plus "upcoming days" underneath. |
| 2026-11-30 | **Home Calendar 2.1.0** | Weather and local news across the top, a cleaner layout, and one tidy package: MagicMirror² pinned to a tested release, all modules built in, and an `upgrade.sh` that backs up first and rolls itself back if anything goes wrong. Renamed Home Calendar. |
| 2026-12-01 | **Home Calendar 2.2.0** | A security release. I found that MagicMirror² serves its modules folder as plain files, and the calendar's data folder lived inside it, so any device on the network could download the calendar links. 2.2.0 closes that, puts a PIN in front of the calendar view on every device except the TV, locks out PIN guessers, and keeps saved calendar passwords on the Pi. There's a 41-check test script to keep it that way. |
| 2026-12-26 | **Home Calendar 2.2.1** | One fix. If a single date of a repeating evening event was moved, the calendar kept showing it at the old time. It now shows at the new one. |

**Built on:** [MagicMirror²](https://magicmirror.builders) (the open-source display framework, used unchanged),
[Open-Meteo](https://open-meteo.com) (free weather data), Docker and Raspberry Pi OS.

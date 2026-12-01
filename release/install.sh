#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
#  Home Calendar 2.2.0 – one-step installer for Raspberry Pi 4 or 5 (64-bit Raspberry Pi OS / Debian)
#  Docker + MagicMirror² + multi-account calendar + weather + local news + phone settings page + kiosk
#
#  Usage:   bash install.sh [--no-kiosk] [--dir /path] [--mm-version v2.xx.x]
#    --no-kiosk     server only (no screen); view/configure from other devices
#    --dir          install location (default: ~/magic-calendar)
#    --mm-version   MagicMirror² git tag to build (default: v2.38.0, the tested release)
#
#  Already installed? Use  bash upgrade.sh  instead: no sudo, keeps everything, rolls back on failure.
# ─────────────────────────────────────────────────────────────────────────────
set -euo pipefail

KIOSK=1
MM_VERSION="v2.38.0"
MM_VERSION_SET=0
RUN_USER="${SUDO_USER:-$USER}"
RUN_HOME="$(getent passwd "$RUN_USER" | cut -d: -f6)"
INSTALL_DIR="$RUN_HOME/magic-calendar"
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

while [ $# -gt 0 ]; do
	case "$1" in
		--no-kiosk) KIOSK=0 ;;
		--dir) INSTALL_DIR="$2"; shift ;;
		--mm-version) MM_VERSION="$2"; MM_VERSION_SET=1; shift ;;
		-h|--help) sed -n '2,13p' "$0"; exit 0 ;;
		*) echo "Unknown option: $1"; exit 1 ;;
	esac
	shift
done

say()  { printf "\n\033[1;36m==> %s\033[0m\n" "$*"; }
warn() { printf "\033[1;33m[!] %s\033[0m\n" "$*"; }
as_user() { sudo -u "$RUN_USER" -H "$@"; }

if [ "$RUN_USER" = "root" ]; then
	echo "Please run as your normal user (e.g. 'pi'), not root:  bash install.sh"; exit 1
fi
ARCH="$(uname -m)"
[ "$ARCH" = "aarch64" ] || warn "Expected a 64-bit Pi (aarch64), found $ARCH – continuing anyway."
grep -qE "Raspberry Pi (4|5)" /proc/device-tree/model 2>/dev/null || warn "This doesn't look like a Raspberry Pi 4 or 5 – continuing anyway."

# ── 1. System packages ───────────────────────────────────────────────────────
say "Installing system packages"
sudo apt-get update
sudo apt-get install -y curl ca-certificates rsync qrencode avahi-daemon

# ── 2. Docker ────────────────────────────────────────────────────────────────
if ! command -v docker >/dev/null; then
	say "Installing Docker"
	curl -fsSL https://get.docker.com | sudo sh
fi
sudo systemctl enable --now docker
if ! sudo docker compose version >/dev/null 2>&1; then
	sudo apt-get install -y docker-compose-plugin
fi
sudo usermod -aG docker "$RUN_USER" || true

# ── 3. Copy the project ──────────────────────────────────────────────────────
say "Copying Home Calendar $(cat "$SRC/VERSION") to $INSTALL_DIR"
sudo mkdir -p "$INSTALL_DIR"
# data/ (calendars, PIN, weather & news), .env and earlier *.bak* copies are never touched
sudo rsync -a --delete --exclude data/ --exclude .env --exclude '*.bak*' "$SRC"/ "$INSTALL_DIR"/
sudo mkdir -p "$INSTALL_DIR/data"
[ -f "$INSTALL_DIR/data/calendars.json" ] || echo "[]" | sudo tee "$INSTALL_DIR/data/calendars.json" >/dev/null
sudo chown -R "$RUN_USER":"$RUN_USER" "$INSTALL_DIR"
sudo chown -R 1000:1000 "$INSTALL_DIR/data"   # the container runs as uid 1000 ("node")

if [ -f "$INSTALL_DIR/.env" ]; then
	# keep the existing time zone and host name; move "master" (or an older pin) to the tested release
	if [ "$MM_VERSION_SET" = 1 ] || ! grep -q "^MM_VERSION=$MM_VERSION$" "$INSTALL_DIR/.env"; then
		sudo sed -i '/^MM_VERSION=/d' "$INSTALL_DIR/.env"
		echo "MM_VERSION=$MM_VERSION" | sudo tee -a "$INSTALL_DIR/.env" >/dev/null
	fi
else
	TZ_NAME="$(timedatectl show -p Timezone --value 2>/dev/null || cat /etc/timezone 2>/dev/null || echo UTC)"
	cat <<EOF | sudo tee "$INSTALL_DIR/.env" >/dev/null
TZ=$TZ_NAME
MMC_HOSTNAME=$(hostname)
MM_VERSION=$MM_VERSION
EOF
fi
sudo chown "$RUN_USER":"$RUN_USER" "$INSTALL_DIR/.env"

# ── 4. Build & start the container ───────────────────────────────────────────
say "Building the Docker image (5–15 minutes on a Pi 4, less on a Pi 5)"
cd "$INSTALL_DIR"
sudo docker compose build --pull
sudo docker compose up -d

printf "Waiting for the calendar to start"
for _ in $(seq 1 90); do
	curl -fs -o /dev/null http://localhost:8080/mmc/ && { echo " ✓"; break; }
	printf "."; sleep 2
done
curl -fs -o /dev/null http://localhost:8080/mmc/ || warn "Not answering yet – check with:  magic-calendar logs"

# ── 5. Management command ────────────────────────────────────────────────────
say "Installing the 'magic-calendar' command"
sudo install -m 755 "$INSTALL_DIR/magic-calendar" /usr/local/bin/magic-calendar
sudo sed -i "s|^MC_DIR=.*|MC_DIR=\"$INSTALL_DIR\"|" /usr/local/bin/magic-calendar

# ── 6. Kiosk display ─────────────────────────────────────────────────────────
if [ "$KIOSK" = 1 ]; then
	say "Setting up the full-screen display"
	sudo apt-get install -y chromium 2>/dev/null || sudo apt-get install -y chromium-browser
	chmod +x "$INSTALL_DIR/kiosk/kiosk.sh"
	as_user mkdir -p "$RUN_HOME/.config/autostart"
	cat <<EOF | as_user tee "$RUN_HOME/.config/autostart/magic-calendar.desktop" >/dev/null
[Desktop Entry]
Type=Application
Name=Home Calendar
Exec=$INSTALL_DIR/kiosk/kiosk.sh
X-GNOME-Autostart-enabled=true
EOF
	if command -v raspi-config >/dev/null; then
		sudo raspi-config nonint do_boot_behaviour B4 || true   # boot to desktop, auto-login
		sudo raspi-config nonint do_blanking 1 || true          # never blank the screen
	fi
fi

# ── Done ─────────────────────────────────────────────────────────────────────
IP="$(hostname -I | awk '{print $1}')"
URL="http://$IP:8080/mmc"
say "All set!"
echo "Add your calendars, weather and local news from your phone – scan this or open the link:"
qrencode -t ansiutf8 "$URL" 2>/dev/null || true
echo
echo "   Settings page:  $URL"
echo "               or  http://$(hostname).local:8080/mmc"
echo "   Calendar view:  http://$IP:8080"
echo
echo "   Manage it with: magic-calendar status | logs | restart | update | backup"
[ "$KIOSK" = 1 ] && echo "   Reboot to start the full-screen display:  sudo reboot"

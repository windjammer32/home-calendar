#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
#  Home Calendar – upgrade an existing install to this version (no sudo needed)
#
#  Usage:   bash upgrade.sh [--dir ~/magic-calendar] [--reload-screen]
#    --dir            the existing install (default: ~/magic-calendar)
#    --reload-screen  restart the TV's kiosk browser afterwards (on the Pi's own desktop)
#
#  Keeps data/ (calendars, PIN, screen size, weather & news) and .env.
#  Before changing anything it saves ~/magic-calendar-backup-<date>-pre-<version>.tar.gz
#  and keeps the running image as magic-calendar:pre-<version>. If the new version
#  doesn't start, it puts the old files and image back by itself.
#  Needs: the user in the "docker" group (true after install.sh), rsync, curl.
# ─────────────────────────────────────────────────────────────────────────────
set -euo pipefail

SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
VERSION="$(cat "$SRC/VERSION")"
DIR="$HOME/magic-calendar"
RELOAD=0
MM_PIN="v2.38.0"

while [ $# -gt 0 ]; do
	case "$1" in
		--dir) DIR="$2"; shift ;;
		--reload-screen) RELOAD=1 ;;
		-h|--help) sed -n '2,15p' "$0"; exit 0 ;;
		*) echo "Unknown option: $1"; exit 1 ;;
	esac
	shift
done

say()  { printf "\n\033[1;36m==> %s\033[0m\n" "$*"; }
warn() { printf "\033[1;33m[!] %s\033[0m\n" "$*"; }
die()  { printf "\033[1;31m[x] %s\033[0m\n" "$*"; exit 1; }

if [ ! -f "$DIR/docker-compose.yml" ] || [ ! -d "$DIR/data" ]; then
	die "No Home Calendar install in $DIR (use --dir, or install.sh for a new install)"
fi
[ "$(cd "$DIR" && pwd)" != "$SRC" ] || die "Run upgrade.sh from the unpacked new version, not from inside $DIR"
docker info >/dev/null 2>&1 || die "This user can't use Docker. Log out and back in after install.sh, or run: sudo usermod -aG docker $USER"
command -v rsync >/dev/null || die "rsync is missing (sudo apt-get install rsync)"
cd "$DIR"
OLD="$(cat VERSION 2>/dev/null || echo "2.0")"
STAMP="$(date +%Y%m%d-%H%M%S)"
BACKUP="$HOME/magic-calendar-backup-$STAMP-pre-$VERSION.tar.gz"
ROLLBACK_TAG="magic-calendar:pre-$VERSION"

# ── 1. Backup ────────────────────────────────────────────────────────────────
say "Home Calendar $OLD → $VERSION in $DIR"
say "Saving a full backup to $BACKUP"
tar -czf "$BACKUP" --exclude='./data/*.tmp' -C "$DIR" .
had_image=0
if docker image inspect magic-calendar:latest >/dev/null 2>&1; then
	docker image tag magic-calendar:latest "$ROLLBACK_TAG"
	had_image=1
	echo "Current image kept as $ROLLBACK_TAG"
fi

rollback() {
	warn "The new version didn't start – putting $OLD back"
	docker compose down --remove-orphans >/dev/null 2>&1 || true
	# restore the program files; data/ is restored too, in case the new version changed it
	find "$DIR" -mindepth 1 -maxdepth 1 ! -name data -exec rm -rf {} +
	tar -xzf "$BACKUP" -C "$DIR"
	[ "$had_image" = 1 ] && docker image tag "$ROLLBACK_TAG" magic-calendar:latest
	if docker compose up -d --no-build; then warn "Back on $OLD."; else warn "Rollback could not start the container – see: docker compose logs"; fi
	exit 1
}

# ── 2. New files ─────────────────────────────────────────────────────────────
say "Copying the new files (data/, .env and *.bak* copies are kept)"
rsync -a --delete --exclude data/ --exclude .env --exclude '*.bak*' "$SRC"/ "$DIR"/
if [ -f .env ] && ! grep -q "^MM_VERSION=$MM_PIN$" .env; then
	sed -i '/^MM_VERSION=/d' .env
	echo "MM_VERSION=$MM_PIN" >> .env
	echo "MagicMirror² pinned to $MM_PIN in .env"
fi

# ── 3. Build and start ───────────────────────────────────────────────────────
say "Building the image (5–15 minutes on a Pi 4)"
docker compose build --pull || rollback
docker compose up -d --remove-orphans || rollback

printf "Waiting for the calendar"
ok=0
for _ in $(seq 1 90); do
	if curl -fs -o /dev/null http://localhost:8080/mmc/ && docker logs magic-calendar 2>&1 | grep -q "MMM-HomeInfo.*ready" && docker logs magic-calendar 2>&1 | grep -q "MMM-HomeGate.*ready"; then ok=1; echo " ✓"; break; fi
	# a container that keeps crashing won't come right by waiting longer
	if [ "$(docker inspect -f '{{.RestartCount}}' magic-calendar 2>/dev/null || echo 0)" -ge 2 ]; then echo " crashing"; break; fi
	printf "."; sleep 2
done
[ "$ok" = 1 ] || { echo; rollback; }
running="$(docker exec magic-calendar cat /opt/magic_mirror/HOME_CALENDAR_VERSION 2>/dev/null || true)"
[ "$running" = "$VERSION" ] || { warn "Running version is '$running', expected $VERSION"; rollback; }

# ── 4. Screen ────────────────────────────────────────────────────────────────
if [ "$RELOAD" = 1 ]; then
	say "Restarting the TV's kiosk browser"
	pkill -x chromium 2>/dev/null || pkill -x chromium-browser 2>/dev/null || true
	sleep 3
	XDG_RUNTIME_DIR="/run/user/$(id -u)" WAYLAND_DISPLAY=wayland-0 XDG_SESSION_TYPE=wayland DISPLAY=:0 \
		setsid "$DIR/kiosk/kiosk.sh" >/dev/null 2>&1 < /dev/null &
fi

say "Home Calendar $VERSION is running"
echo "   Backup:          $BACKUP"
echo "   Previous image:  $ROLLBACK_TAG   (remove later with: docker image rm $ROLLBACK_TAG)"
echo "   New: phones and laptops now sign in with the PIN to see the calendar; the TV is unchanged."
# the installed command has its MC_DIR line rewritten, so compare without it
if ! diff -q <(grep -v "^MC_DIR=" "$DIR/magic-calendar") <(grep -v "^MC_DIR=" /usr/local/bin/magic-calendar 2>/dev/null) >/dev/null; then
	echo
	echo "   One step needs sudo – update the 'magic-calendar' command:"
	echo "     sudo install -m 755 $DIR/magic-calendar /usr/local/bin/magic-calendar && sudo sed -i 's|^MC_DIR=.*|MC_DIR=\"$DIR\"|' /usr/local/bin/magic-calendar"
fi
[ "$RELOAD" = 1 ] || echo "   Reload the TV to see the new layout:  bash upgrade.sh --reload-screen  (or restart the Pi)"

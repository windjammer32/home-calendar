#!/usr/bin/env bash
# Opens the calendar full-screen on the Pi's display once the container is up.
URL="${MMC_URL:-http://localhost:8080}"

# only one kiosk at a time
if pgrep -f "magic-calendar-chromium" >/dev/null; then exit 0; fi

# wait (up to ~5 min) for the container to answer
for _ in $(seq 1 150); do
	curl -fs -o /dev/null "$URL" && break
	sleep 2
done

BROWSER="$(command -v chromium || command -v chromium-browser)"
[ -z "$BROWSER" ] && { echo "Chromium not found"; exit 1; }

# keep the screen awake on X11 (Wayland blanking is turned off by the installer)
command -v xset >/dev/null && [ -n "$DISPLAY" ] && { xset s off; xset -dpms; xset s noblank; } 2>/dev/null

PROFILE="$HOME/.config/magic-calendar-chromium"
mkdir -p "$PROFILE"
# stop the "Chromium didn't shut down correctly" bar after power cuts
sed -i 's/"exited_cleanly":false/"exited_cleanly":true/; s/"exit_type":"Crashed"/"exit_type":"Normal"/' \
	"$PROFILE/Default/Preferences" 2>/dev/null

exec "$BROWSER" \
	--user-data-dir="$PROFILE" \
	--kiosk "$URL" \
	--noerrdialogs --disable-infobars --no-first-run \
	--disable-session-crashed-bubble --disable-features=Translate \
	--check-for-update-interval=31536000 \
	--password-store=basic \
	--ozone-platform-hint=auto \
	--autoplay-policy=no-user-gesture-required

#!/usr/bin/env python3
"""Security test for a Home Calendar image, run on a PC with Docker (never on the Pi).

    tools/security-test.py <image>                 e.g. hc-test:2.2.0
    tools/security-test.py <image> --exposure-only check only that data/ can't be downloaded

The container runs with a throwaway data folder and is published on 127.0.0.1 only. Requests from
this PC arrive through Docker's bridge, so the calendar treats them as "another device". Requests
made inside the container (docker exec) play the part of the TV on the Pi.
"""

import http.client
import json
import shutil
import subprocess
import sys
import tempfile
import time

NAME = "hc-security-test"
PORT = 18080
RESULTS = []


def check(ok, what):
    RESULTS.append((bool(ok), what))
    print(f"  {'PASS' if ok else 'FAIL'}  {what}", flush=True)


def req(method, path, body=None, headers=None):
    c = http.client.HTTPConnection("127.0.0.1", PORT, timeout=15)
    h = dict(headers or {})
    data = None
    if body is not None:
        data = json.dumps(body).encode()
        h.setdefault("Content-Type", "application/json")
    c.request(method, path, body=data, headers=h)
    r = c.getresponse()
    raw = r.read()
    c.close()
    try:
        js = json.loads(raw)
    except ValueError:
        js = None
    return r.status, {k.lower(): v for k, v in r.getheaders()}, raw, js


def local(path, headers=None):
    """A request from inside the container, like the TV's browser on the Pi."""
    code = (f"fetch('http://127.0.0.1:8080{path}', {{headers: {json.dumps(headers or {})}, redirect: 'manual'}})"
            ".then(r => console.log(r.status)).catch(e => console.log('ERR ' + e.message))")
    return subprocess.run(["docker", "exec", NAME, "node", "-e", code], capture_output=True, text=True).stdout.strip()


def start(image, data):
    subprocess.run(["docker", "rm", "-f", NAME], capture_output=True)
    subprocess.run(["docker", "run", "-d", "--name", NAME, "-p", f"127.0.0.1:{PORT}:8080",
                    "-e", "MMC_PUBLIC_PORT=8080", "-e", "TZ=America/Chicago",
                    "-v", f"{data}:/opt/magic_mirror/modules/MMM-MultiCalendar/data", image],
                   check=True, capture_output=True)
    for _ in range(90):
        try:
            if req("GET", "/mmc/")[0] == 200:
                return True
        except OSError:
            pass
        time.sleep(2)
    return False


def main(argv):
    image = argv[0]
    data = tempfile.mkdtemp(prefix="hc-sec-")
    shutil.os.chmod(data, 0o777)   # the container runs as its own "node" user
    try:
        check(start(image, data), f"{image} starts and answers")
        # put something secret in data/, as a real install has
        cal = [{"id": "c1", "name": "Work", "url": "https://example.invalid/private-secret-link.ics",
                "color": "#4f8cff", "auth": {"user": "me", "pass": "s3cret-pass"}}]
        subprocess.run(["docker", "exec", NAME, "sh", "-c",
                        f"printf '%s' '{json.dumps(cal)}' > /opt/magic_mirror/modules/MMM-MultiCalendar/data/calendars.json"],
                       check=True)
        for path in ("/modules/MMM-MultiCalendar/data/calendars.json", "/modules/MMM-MultiCalendar/%64ata/calendars.json",
                     "/modules/MMM-MultiCalendar/data/../data/calendars.json", "/modules/MMM-MultiCalendar/DATA/calendars.json"):
            st, _, raw, _ = req("GET", path)
            check(b"private-secret-link" not in raw and b"s3cret" not in raw,
                  f"another device can't download {path} (HTTP {st})")
        if "--exposure-only" in argv:
            return

        # --- no PIN yet: open, as in first-time setup
        check(req("GET", "/")[0] == 200, "no PIN set: the calendar is open (first-time setup)")
        st, _, _, js = req("POST", "/mmc/api/pin", {"pin": "4321"})
        check(st == 200 and js.get("pinSet"), "a PIN can be set from the settings page")

        # --- the calendar needs the PIN on other devices
        st, h, _, _ = req("GET", "/")
        check(st == 302 and h.get("location") == "/mmc/login", "another device is sent to the sign-in page")
        check(req("GET", "/mmc/login")[0] == 200, "the sign-in page loads")
        for path in ("/js/main.js", "/config/config.js", "/socket.io/?EIO=4&transport=polling",
                     "/modules/MMM-MultiCalendar/MMM-MultiCalendar.js"):
            check(req("GET", path)[0] == 401, f"without signing in, {path} is refused")
        st, _, _, _ = req("GET", "/", headers={"X-HC-Client": "local"})
        check(st == 302, "a device can't pretend to be the TV with an X-HC-Client header")
        check(req("GET", "/mmc/api/state", headers={"X-HC-Client": "local"})[0] == 401,
              "...nor reach the settings without the PIN that way")

        # --- the TV on the Pi needs nothing
        check(local("/") == "200", "the TV on the Pi shows the calendar without a PIN")
        check(local("/socket.io/?EIO=4&transport=polling") == "200", "the TV's live updates work without a PIN")

        # --- 3 wrong PINs lock this device out for 15 minutes
        st1, _, _, j1 = req("POST", "/mmc/login", {"pin": "0000"})
        st2, _, _, j2 = req("POST", "/mmc/login", {"pin": "1111"})
        check(st1 == 401 and j1.get("left") == 2 and st2 == 401 and j2.get("left") == 1,
              "wrong PINs say how many tries are left (2, then 1)")
        st3, h3, _, j3 = req("POST", "/mmc/login", {"pin": "2222"})
        check(st3 == 429 and 890 <= int(h3.get("retry-after", 0)) <= 900, "the 3rd wrong PIN locks the device for 15 minutes")
        check(req("POST", "/mmc/login", {"pin": "4321"})[0] == 429, "while locked, even the right PIN is refused")
        check(req("GET", "/mmc/api/state", headers={"X-MMC-PIN": "4321"})[0] == 429,
              "the lockout covers the settings pages too")
        check(local("/") == "200", "a locked-out phone doesn't affect the TV")

        # --- lockout and global limit, exercised directly (many devices) inside the container
        out = subprocess.run(["docker", "exec", "-e", "MMC_DATA_DIR=/tmp/pintest", NAME, "node", "-e", """
            const fs=require('fs'); fs.mkdirSync('/tmp/pintest',{recursive:true});
            const P=require('/opt/magic_mirror/modules/MMM-MultiCalendar/pin.js');
            fs.writeFileSync('/tmp/pintest/settings.json', JSON.stringify({pin:P.hashPin('4321')}));
            const t0=Date.now(); const r=[];
            for (let i=0;i<9;i++) r.push(P.attempt('10.0.0.'+i,'0000',t0).ok);           // 9 devices, 1 wrong each
            const before=P.attempt('10.0.1.1','4321',t0).ok;                               // a 10th device, right PIN
            P.attempt('10.0.1.2','0000',t0);                                               // 10th wrong PIN overall
            const after=P.attempt('10.0.1.3','4321',t0);                                    // fresh device, right PIN
            const later=P.attempt('10.0.1.3','4321',t0+15*60*1000+1).ok;                   // 15 min later
            console.log(JSON.stringify({before, afterLocked: !!after.locked, later}));
        """], capture_output=True, text=True)
        try:
            g = json.loads(out.stdout.strip().splitlines()[-1])
        except (ValueError, IndexError):
            g = {}
        check(g.get("before") is True, "9 wrong PINs spread over 9 devices don't lock anyone yet")
        check(g.get("afterLocked") is True, "10 wrong PINs from any devices lock everyone for 15 minutes")
        check(g.get("later") is True, "after 15 minutes the right PIN works again")

        # --- sign in properly (restart clears the in-memory lockout, like waiting 15 minutes)
        subprocess.run(["docker", "restart", NAME], check=True, capture_output=True)
        check(wait_up(), "it restarts cleanly")
        st, h, _, _ = req("POST", "/mmc/login", {"pin": "4321"})
        cookie = (h.get("set-cookie") or "").split(";")[0]
        check(st == 200 and cookie.startswith("hc_view="), "the right PIN signs the device in")
        flags = h.get("set-cookie") or ""
        check("HttpOnly" in flags and "SameSite=Strict" in flags, "the sign-in cookie is HttpOnly and SameSite=Strict")
        check(req("GET", "/", headers={"Cookie": cookie})[0] == 200, "signed in, the calendar shows")
        check(req("GET", "/socket.io/?EIO=4&transport=polling", headers={"Cookie": cookie})[0] == 200,
              "signed in, live updates work")
        st, _, raw, _ = req("GET", "/modules/MMM-MultiCalendar/data/calendars.json", headers={"Cookie": cookie})
        check(b"private-secret-link" not in raw, "even signed in, data/ can't be downloaded")
        check(req("GET", "/", headers={"Cookie": "hc_view=forged-token"})[0] == 302, "a made-up cookie is refused")

        # --- saved calendar passwords stay on the Pi
        pinh = {"X-MMC-PIN": "4321"}
        st, _, _, js = req("GET", "/mmc/api/state", headers=pinh)
        c0 = (js or {}).get("calendars", [{}])[0]
        check(st == 200 and "pass" not in json.dumps(c0.get("auth", {})).replace("passSet", ""),
              "the settings page never receives a saved password")
        check(c0.get("auth", {}).get("passSet") is True, "...it only learns that one is saved")
        body = {"calendars": [{**{k: v for k, v in c0.items() if k != "auth"}, "auth": {"user": "me", "pass": "", "keepPass": True}}]}
        check(req("PUT", "/mmc/api/state", body, pinh)[0] == 200, "saving without retyping the password works")
        saved = subprocess.run(["docker", "exec", NAME, "cat", "/opt/magic_mirror/modules/MMM-MultiCalendar/data/calendars.json"],
                               capture_output=True, text=True).stdout
        check("s3cret-pass" in saved, "...and keeps the saved password")

        # --- a new PIN signs every device out
        check(req("POST", "/mmc/api/pin", {"pin": "98765"}, pinh)[0] == 200, "the PIN can be changed")
        check(req("GET", "/", headers={"Cookie": cookie})[0] == 302, "changing the PIN signs other devices out")
        for k, v in (("content-security-policy", "frame-ancestors 'none'"), ("x-frame-options", "DENY"),
                     ("x-content-type-options", "nosniff")):
            check(v in (req("GET", "/mmc/login")[1].get(k) or ""), f"the sign-in page sends {k}")
    finally:
        subprocess.run(["docker", "rm", "-f", NAME], capture_output=True)
        shutil.rmtree(data, ignore_errors=True)
        bad = [w for ok, w in RESULTS if not ok]
        print(f"\n{len(RESULTS) - len(bad)}/{len(RESULTS)} passed" + (f"; FAILED: {bad}" if bad else ""))
        sys.exit(1 if bad else 0)


def wait_up():
    for _ in range(90):
        try:
            if req("GET", "/mmc/")[0] == 200:
                return True
        except OSError:
            pass
        time.sleep(2)
    return False


if __name__ == "__main__":
    if not sys.argv[1:]:
        print(__doc__)
        sys.exit(2)
    main(sys.argv[1:])

#!/usr/bin/env python3
"""Build Home-Calendar-<version>-Setup-Guide.pdf from SETUP-GUIDE.md.

Usage (from anywhere):  python3 tools/build-guide-pdf.py
Needs: Python 3 with the "markdown" and "Pillow" packages (Debian/Ubuntu: sudo apt install python3-markdown
python3-pil), and Google Chrome or Chromium. Run it again whenever SETUP-GUIDE.md or the screenshots change,
then commit the new PDF.

The PDF is the guide with a cover page, one main step per page, a page-number footer and working contents
links. On paper the phone screenshot is cropped to its Weather & news card and sits beside that section.
"""
import base64, json, os, re, shutil, socket, struct, subprocess, sys, tempfile, time, urllib.request

import markdown
from PIL import Image

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# the newest release folder's VERSION, or the version given on the command line
_rel = sorted((d for d in os.listdir(os.path.join(REPO, "releases")) if d.startswith("home-calendar-")
               and os.path.isdir(os.path.join(REPO, "releases", d))), key=lambda d: [int(x) for x in d[14:].split(".")])
VERSION = sys.argv[1] if len(sys.argv) > 1 else open(os.path.join(REPO, "releases", _rel[-1], "VERSION")).read().strip()
OUT_PDF = os.path.join(REPO, f"Home-Calendar-{VERSION}-Setup-Guide.pdf")
TV_IMG = os.path.join(REPO, "screenshots", "tv-2.1.0-sample.png")
PHONE_IMG = os.path.join(REPO, "screenshots", "phone-weather-news-2.1.0-sample.png")
PHONE_CROP = (0, 515, None, 2400)   # the Weather & news card in the phone screenshot


# ── Minimal Chrome DevTools Protocol client (standard library only) ─────────────────────────────────────
class WS:
    """Tiny RFC 6455 client: text frames only, client-side masking."""

    def __init__(self, url):
        assert url.startswith("ws://")
        hostport, path = url[5:].split("/", 1)
        host, port = hostport.split(":")
        self.s = socket.create_connection((host, int(port)), timeout=30)
        key = base64.b64encode(os.urandom(16)).decode()
        self.s.sendall((f"GET /{path} HTTP/1.1\r\nHost: {hostport}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
                        f"Sec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n\r\n").encode())
        buf = b""
        while b"\r\n\r\n" not in buf:
            buf += self.s.recv(4096)
        if b" 101 " not in buf.split(b"\r\n", 1)[0]:
            raise RuntimeError("websocket handshake failed")
        self.rest = buf.split(b"\r\n\r\n", 1)[1]

    def _read(self, n):
        while len(self.rest) < n:
            chunk = self.s.recv(65536)
            if not chunk:
                raise ConnectionError("websocket closed")
            self.rest += chunk
        out, self.rest = self.rest[:n], self.rest[n:]
        return out

    def send(self, text):
        data = text.encode()
        hdr = bytearray([0x81])
        n = len(data)
        if n < 126:
            hdr.append(0x80 | n)
        elif n < 65536:
            hdr.append(0x80 | 126); hdr += struct.pack(">H", n)
        else:
            hdr.append(0x80 | 127); hdr += struct.pack(">Q", n)
        mask = os.urandom(4)
        self.s.sendall(bytes(hdr) + mask + bytes(b ^ mask[i % 4] for i, b in enumerate(data)))

    def recv(self):
        msg = b""
        while True:
            b1, b2 = self._read(2)
            n = b2 & 0x7F
            if n == 126:
                n = struct.unpack(">H", self._read(2))[0]
            elif n == 127:
                n = struct.unpack(">Q", self._read(8))[0]
            payload = self._read(n)
            op = b1 & 0x0F
            if op in (0x1, 0x0, 0x2):
                msg += payload
                if b1 & 0x80:
                    return msg.decode()
            elif op == 0x8:
                raise ConnectionError("websocket closed")


class Chrome:
    """Headless Chrome with a throwaway profile in a temporary directory, never the user's."""

    def __init__(self):
        exe = next((shutil.which(b) for b in ("google-chrome", "google-chrome-stable", "chromium", "chromium-browser")
                    if shutil.which(b)), None)
        if not exe:
            sys.exit("Google Chrome or Chromium is needed to print the PDF")
        self.tmp = tempfile.mkdtemp(prefix="hc-guide-chrome-")
        self.proc = subprocess.Popen(
            [exe, "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
             "--disable-extensions", "--disable-background-networking", "--allow-file-access-from-files",
             f"--user-data-dir={self.tmp}", "--remote-debugging-port=0", "about:blank"],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        port_file = os.path.join(self.tmp, "DevToolsActivePort")
        for _ in range(200):
            if os.path.exists(port_file) and open(port_file).read().strip():
                break
            time.sleep(0.05)
        port = int(open(port_file).read().split()[0])
        for _ in range(100):
            try:
                tabs = json.load(urllib.request.urlopen(f"http://127.0.0.1:{port}/json", timeout=2))
                page = next(t for t in tabs if t["type"] == "page")
                break
            except Exception:
                time.sleep(0.05)
        self.ws = WS(page["webSocketDebuggerUrl"])
        self.n = 0
        self.call("Page.enable")

    def call(self, method, **params):
        self.n += 1
        my = self.n
        self.ws.send(json.dumps({"id": my, "method": method, "params": params}))
        while True:
            m = json.loads(self.ws.recv())
            if m.get("id") == my:
                if "error" in m:
                    raise RuntimeError(f"{method}: {m['error']}")
                return m.get("result", {})

    def close(self):
        try:
            self.call("Browser.close")
        except Exception:
            pass
        try:
            self.proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            self.proc.kill()
        shutil.rmtree(self.tmp, ignore_errors=True)


# ── Markdown → HTML ──────────────────────────────────────────────────────────────────────────────────────
def gh_slug(value, sep="-"):
    v = value.strip().lower()
    v = re.sub(r"[^\w\- ]", "", v)
    return v.replace(" ", "-")


def list_fix(md):
    """Python-Markdown wants 4-space list continuation and no fences inside lists:
    re-indent 2/3-space continuations to 4 and turn indented fences into indented code."""
    out, top_fence, in_fence = [], False, None
    for line in md.split("\n"):
        if in_fence is None and line.startswith("```"):
            top_fence = not top_fence; out.append(line); continue
        if top_fence:
            out.append(line); continue
        m = re.match(r"^( {2,3})```", line)
        if in_fence is None and m:
            in_fence = m.group(1); continue
        if in_fence is not None:
            if line.strip() == "```":
                in_fence = None
            else:
                out.append("        " + line[len(in_fence):] if line.strip() else "")
            continue
        m = re.match(r"^( {2,3})(\S.*)$", line)
        out.append("    " + m.group(2) if m else line)
    return "\n".join(out)


css = """
@page { size: Letter; margin: 18mm 16mm 20mm 16mm; }
* { box-sizing: border-box; }
body { font-family: "Noto Sans", "DejaVu Sans", Arial, sans-serif; font-size: 10.5pt; line-height: 1.5; color: #1d2330; }
.cover { height: 235mm; display: flex; flex-direction: column; justify-content: center; page-break-after: always; }
.cover .kicker { color: #2f6fe4; font-weight: 700; letter-spacing: .14em; text-transform: uppercase; font-size: 10pt; }
.cover h1 { font-size: 36pt; line-height: 1.1; margin: 8px 0 10px; border: 0; }
.cover .sub { font-size: 14pt; color: #4a5468; max-width: 150mm; }
.cover img { width: 100%; margin-top: 14mm; border-radius: 6px; border: 1px solid #ccd3df; }
.cover .meta { margin-top: 8mm; color: #6b7487; font-size: 10pt; }
h2 { font-size: 17pt; color: #12305e; border-bottom: 2px solid #2f6fe4; padding-bottom: 4px; margin: 0 0 10px; page-break-before: always; page-break-after: avoid; }
h3 { font-size: 12.5pt; color: #12305e; margin: 16px 0 6px; page-break-after: avoid; }
p, li { orphans: 3; widows: 3; }
ol, ul { padding-left: 22px; } li { margin: 3px 0; }
table { width: 100%; border-collapse: collapse; margin: 8px 0 12px; font-size: 9.5pt; page-break-inside: auto; }
tr { page-break-inside: avoid; }
th { background: #eaf0fb; color: #12305e; text-align: left; }
th, td { border: 1px solid #cfd6e3; padding: 5px 7px; vertical-align: top; }
code { font-family: "DejaVu Sans Mono", monospace; font-size: 9pt; background: #f1f3f7; padding: 1px 4px; border-radius: 3px; }
pre { background: #10151f; color: #e8edf6; padding: 9px 12px; border-radius: 6px; page-break-inside: avoid; white-space: pre-wrap; word-break: break-all; }
pre code { background: none; color: inherit; padding: 0; font-size: 9pt; }
blockquote { margin: 10px 0; padding: 7px 12px; background: #fff7e0; border-left: 4px solid #e0a800; border-radius: 4px; page-break-inside: avoid; }
blockquote p { margin: 0; }
img { max-width: 100%; }
img[align=right] { float: right; margin: 0 0 10px 14px; border-radius: 10px; border: 1px solid #ccd3df; width: 52mm !important; }
p > img:only-child { border-radius: 6px; border: 1px solid #ccd3df; }
a { color: #2f6fe4; text-decoration: none; }
em { color: #4a5468; }
h3#weather--news { page-break-before: always; margin-top: 0; }
"""


def build_html(work):
    src = open(os.path.join(REPO, "SETUP-GUIDE.md"), encoding="utf-8").read()
    body = src.split("\n", 1)[1]          # the cover page replaces the H1
    html = markdown.markdown(list_fix(body), extensions=["tables", "fenced_code", "toc"],
                             extension_configs={"toc": {"slugify": gh_slug}})
    html = html.replace('src="screenshots/', f'src="file://{REPO}/screenshots/').replace("<hr />", "")
    # the TV screenshot goes on the cover instead
    html = re.sub(r'<p><img alt="Home Calendar on a TV[^>]*></p>\s*', "", html, count=1)
    # on paper the phone image is cropped to the Weather & news card and floats beside that section
    phone = Image.open(PHONE_IMG)
    l, t, r, b = PHONE_CROP
    card = os.path.join(work, "phone-card.png")
    phone.crop((l, t, r or phone.size[0], b)).save(card)
    m = re.search(r'<p><img [^>]*alt="The settings page on a phone"[^>]*></p>', html)
    if m:
        img = re.sub(r'src="[^"]+"', f'src="file://{card}"', m.group(0)[3:-4])
        html = html.replace(m.group(0), "", 1).replace('<h3 id="weather--news">', img + '<h3 id="weather--news">', 1)
    return f"""<!doctype html><html><head><meta charset="utf-8"><title>Home Calendar {VERSION} – Setup Guide</title>
<style>{css}</style></head><body>
<section class="cover">
 <div class="kicker">Setup guide · version {VERSION}</div>
 <h1>Home Calendar</h1>
 <div class="sub">A wall calendar for your TV: your family's calendars, the weather and local news on one screen,
 run by a Raspberry Pi and set up from your phone.</div>
 <img src="file://{TV_IMG}" alt="">
 <div class="meta">Sample data shown · {time.strftime("%B %-d, %Y")} · Raspberry Pi 4 or 5</div>
</section>
<section class="intro"><h2 style="page-break-before:avoid">Before you start</h2>{html}</section>
</body></html>"""


def main():
    work = tempfile.mkdtemp(prefix="hc-guide-")
    try:
        page = os.path.join(work, "guide.html")
        open(page, "w", encoding="utf-8").write(build_html(work))
        c = Chrome()
        try:
            c.call("Page.navigate", url="file://" + page)
            time.sleep(3)   # let the images load
            foot = ('<div style="font-size:8px;width:100%;padding:0 16mm;color:#6b7487;display:flex;'
                    f'justify-content:space-between"><span>Home Calendar {VERSION} – Setup Guide</span>'
                    '<span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span></div>')
            r = c.call("Page.printToPDF", printBackground=True, preferCSSPageSize=True, displayHeaderFooter=True,
                       headerTemplate="<div></div>", footerTemplate=foot)
        finally:
            c.close()
        open(OUT_PDF, "wb").write(base64.b64decode(r["data"]))
        print("Wrote", OUT_PDF)
    finally:
        shutil.rmtree(work, ignore_errors=True)


if __name__ == "__main__":
    main()

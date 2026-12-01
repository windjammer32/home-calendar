/* MMM-ScreenSize – server side
 * - stores the chosen size in the Home Calendar data folder (screen.json)
 * - serves the "Screen size" card that the phone settings page (/mmc) loads, and the
 *   same control on its own at /mmc/screen
 * Uses the same PIN as the settings page.
 */
const NodeHelper = require("node_helper");
const express = require("express"); // provided by MagicMirror²
const fs = require("fs");
const path = require("path");
const PIN = require("../MMM-MultiCalendar/pin");

const FILE = path.join(PIN.DATA_DIR, "screen.json");
const CARD_JS = path.join(__dirname, "public", "card.js");

const DEFAULT = { mode: "auto", scale: 1 };
const valid = (c) => c && (c.mode === "auto" || c.mode === "manual")
	&& typeof c.scale === "number" && c.scale >= 0.25 && c.scale <= 5;

module.exports = NodeHelper.create({
	start() {
		this.applied = null;
		this.setupRoutes();
		console.log("[MMM-ScreenSize] ready – size control on the settings page and at /mmc/screen");
	},

	read() {
		try {
			const c = JSON.parse(fs.readFileSync(FILE, "utf8"));
			return valid(c) ? { mode: c.mode, scale: c.scale } : { ...DEFAULT };
		} catch { return { ...DEFAULT }; }
	},

	write(c) {
		fs.mkdirSync(PIN.DATA_DIR, { recursive: true });
		const tmp = FILE + ".tmp";
		fs.writeFileSync(tmp, JSON.stringify(c, null, "\t"));
		fs.renameSync(tmp, FILE);
	},

	setupRoutes() {
		const app = this.expressApp;
		const noStore = (res) => res.setHeader("Cache-Control", "no-store");

		// stand-alone page
		app.get(["/mmc/screen", "/mmc/screen/"], (req, res) => {
			noStore(res);
			res.setHeader("Content-Type", "text/html; charset=utf-8");
			res.end(`<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Screen size</title>
<style>body{margin:0;padding:16px;font-family:system-ui,sans-serif;background:#111;color:#eee}</style>
</head><body><script src="/mmc/screen/card.js" defer></script></body></html>`);
		});

		app.get("/mmc/screen/card.js", (req, res) => {
			noStore(res);
			res.setHeader("Content-Type", "application/javascript; charset=utf-8");
			res.end(fs.readFileSync(CARD_JS));
		});

		app.get("/mmc/screen/api", (req, res) => {
			noStore(res);
			res.json({ ...this.read(), applied: this.applied, pinSet: !!PIN.pinRecord() });
		});

		app.put("/mmc/screen/api", PIN.guard, express.json({ limit: "4kb" }), (req, res) => {
			const b = req.body || {};
			const c = { mode: b.mode, scale: Math.round(Number(b.scale) * 100) / 100 };
			if (!valid(c)) return res.status(400).json({ error: "Size must be between 25% and 500%" });
			this.write(c);
			this.sendSocketNotification("SCREEN_SIZE", c);
			res.json({ ok: true, ...c });
		});
	},

	socketNotificationReceived(name, payload) {
		if (name === "SCREEN_SIZE_HELLO") this.sendSocketNotification("SCREEN_SIZE", this.read());
		if (name === "SCREEN_SIZE_APPLIED" && typeof payload === "number") this.applied = payload;
	}
});

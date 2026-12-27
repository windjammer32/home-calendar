/* MMM-MultiCalendar – node_helper
 * - Fetches ICS feeds (Google, Yahoo, Outlook, iCloud, …), expands recurring events,
 *   merges them and sends them to the mirror.
 * - Serves a phone-friendly settings page at  http://<pi>:8080/mmc
 *   Everything edited there is stored in ./data (a Docker volume).
 */
const NodeHelper = require("node_helper");
const express = require("express"); // provided by MagicMirror²
const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const ical = require("node-ical"); // provided by MagicMirror²
const PIN = require("./pin");     // shared with MMM-ScreenSize and MMM-HomeInfo

let QRCode = null;
try { QRCode = require("qrcode"); } catch { /* optional */ }

const DATA_DIR = PIN.DATA_DIR;
const CAL_FILE = path.join(DATA_DIR, "calendars.json");
const SET_FILE = PIN.SET_FILE;

// Display options that the settings page may change (with validation)
const DISPLAY_KEYS = {
	view: (v) => ["days1", "days2", "days3", "days5", "days7", "days14", "month", "agenda", "week", "both"].includes(v),
	listDays: (v) => [0, 2, 3, 5, 7].includes(v),   // upcoming list length in the combined layouts (2026-11-29)
	daysAhead: (v) => Number.isInteger(v) && v >= 0 && v <= 365,
	maxEvents: (v) => Number.isInteger(v) && v >= 1 && v <= 100,
	updateInterval: (v) => Number.isInteger(v) && v >= 60 && v <= 86400,
	timeFormat: (v) => v === 12 || v === 24,
	weekStartsOnMonday: (v) => typeof v === "boolean",
	showLegend: (v) => typeof v === "boolean",
	showLocation: (v) => typeof v === "boolean",
	showEndTime: (v) => typeof v === "boolean",
	maxEventsPerDayCell: (v) => Number.isInteger(v) && v >= 1 && v <= 10,
	excludeKeywords: (v) => Array.isArray(v) && v.every((s) => typeof s === "string"),
	showSettingsLink: (v) => ["qr", "text", "none"].includes(v),
	title: (v) => typeof v === "string" && v.length <= 60
};

module.exports = NodeHelper.create({
	start() {
		this.instances = {}; // id -> base config from config.js
		this.timers = {};
		this.status = {};    // calendar id -> {ok, count, error, at}
		this.qrSvg = null;
		fs.mkdirSync(DATA_DIR, { recursive: true });
		this.setupRoutes();
		this.buildQr();
		console.log(`[MMM-MultiCalendar] settings page at ${this.settingsUrls().join(" or ")}`);
	},

	/* ================= storage ================= */
	readJson(file, fallback) {
		try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return fallback; }
	},
	writeJson(file, data) {
		const tmp = file + ".tmp";
		fs.writeFileSync(tmp, JSON.stringify(data, null, "\t"));
		fs.renameSync(tmp, file);
	},
	getCalendars() {
		const list = this.readJson(CAL_FILE, []);
		return (Array.isArray(list) ? list : list.calendars || []).map((c, i) => ({ id: c.id || `cal${i}`, ...c }));
	},
	getSettings() {
		const s = this.readJson(SET_FILE, {});
		return { display: s.display || {}, pin: s.pin || null };
	},

	/* ================= mirror <-> helper ================= */
	socketNotificationReceived(notification, payload) {
		if (notification !== "MMC_START") return;
		this.instances[payload.id] = payload.config;
		this.schedule(payload.id);
	},

	merged(id) {
		return { ...this.instances[id], ...this.getSettings().display };
	},

	schedule(id) {
		const cfg = this.merged(id);
		clearInterval(this.timers[id]);
		this.fetchAll(id);
		this.timers[id] = setInterval(() => this.fetchAll(id), Math.max(60, cfg.updateInterval || 300) * 1000);
	},

	refreshAll() {
		this.buildQr();
		Object.keys(this.instances).forEach((id) => this.schedule(id));
	},

	async fetchAll(id) {
		const cfg = this.merged(id);
		const calendars = [...(cfg.calendars || []), ...this.getCalendars()].filter((c) => c && c.url && c.enabled !== false);
		const now = new Date();
		const rangeStart = new Date(now.getFullYear(), now.getMonth(), 1 - 7);
		const rangeEnd = new Date(now.getTime() + Math.max(cfg.daysAhead || 14, 45) * 86400000);

		const results = await Promise.all(
			calendars.map(async (cal) => {
				try {
					const events = await this.fetchOne(cal, rangeStart, rangeEnd, cfg);
					this.status[cal.id || cal.name] = { ok: true, count: events.length, at: Date.now() };
					return { events };
				} catch (err) {
					console.error(`[MMM-MultiCalendar] ${cal.name}: ${err.message}`);
					this.status[cal.id || cal.name] = { ok: false, error: err.message, at: Date.now() };
					return { error: `${cal.name}: ${err.message}`, events: [] };
				}
			})
		);

		this.sendSocketNotification("MMC_EVENTS", {
			id,
			display: cfg,
			events: results.flatMap((r) => r.events).sort((a, b) => a.start - b.start),
			errors: results.filter((r) => r.error).map((r) => r.error),
			legend: calendars.map((c) => ({ name: c.name, color: c.color, symbol: c.symbol })),
			settings: { urls: this.settingsUrls(), qr: this.qrSvg },
			updated: Date.now()
		});
	},

	async fetchOne(cal, rangeStart, rangeEnd, cfg) {
		const url = String(cal.url).trim().replace(/^webcal:\/\//i, "https://");
		if (!/^https?:\/\//i.test(url)) throw new Error("URL must start with https://, http:// or webcal://");
		const headers = { "User-Agent": "MagicMirror-MultiCalendar" };
		if (cal.auth && cal.auth.user) {
			headers.Authorization = "Basic " + Buffer.from(`${cal.auth.user}:${cal.auth.pass || ""}`).toString("base64");
		}
		let res;
		try {
			res = await fetch(url, { headers, redirect: "follow", signal: AbortSignal.timeout(30000) });
		} catch (e) {
			const code = (e.cause && e.cause.code) || e.name;
			const why = {
				ENOTFOUND: "can't find that server – check the link and the Pi's internet",
				ECONNREFUSED: "server refused the connection",
				TimeoutError: "timed out",
				CERT_HAS_EXPIRED: "server certificate expired",
				EPROTO: "secure connection failed"
			}[code];
			throw new Error(why || `couldn't connect (${code || e.message})`);
		}
		if (res.status === 401 || res.status === 403) throw new Error(`access denied (HTTP ${res.status}) – make sure you copied the private/secret iCal link`);
		if (res.status === 404) throw new Error("link not found (HTTP 404) – it may have been reset");
		if (!res.ok) throw new Error(`HTTP ${res.status}`);
		const text = await res.text();
		if (!text.includes("BEGIN:VCALENDAR")) throw new Error("not an iCal feed (check the link)");
		const data = ical.sync.parseICS(text);
		const val = (x) => (x && typeof x === "object" ? x.val : x) || "";

		const events = [];
		for (const key of Object.keys(data)) {
			const ev = data[key];
			if (!ev || ev.type !== "VEVENT" || !ev.start) continue;
			if (String(ev.status || "").toUpperCase() === "CANCELLED") continue;

			const allDay = ev.datetype === "date" || ev.start.dateOnly === true;
			const start = new Date(ev.start);
			const end = ev.end ? new Date(ev.end) : new Date(start.getTime() + (allDay ? 86400000 : 3600000));
			const duration = Math.max(end - start, allDay ? 86400000 : 0);

			const push = (s, e, src) => {
				if (e < rangeStart || s > rangeEnd) return;
				const title = val(src.summary);
				if (this.excluded(title, cal, cfg)) return;
				events.push({
					title: title || "(no title)",
					location: val(src.location),
					start: s.getTime(),
					end: allDay ? e.getTime() - 1 : e.getTime(),
					allDay,
					calendar: cal.name,
					color: cal.color || "#ffffff",
					symbol: cal.symbol || ""
				});
			};

			if (ev.rrule) {
				// match removed and moved dates by the local day: in UTC an evening event is already on the next day
				const localDay = (x) => new Date(x).toDateString();
				const exdates = new Set(Object.values(ev.exdate || {}).map(localDay));
				const overrides = new Map(Object.values(ev.recurrences || {}).map((o) => [localDay(o.recurrenceid), o]));
				for (let d of ev.rrule.between(new Date(rangeStart.getTime() - duration), rangeEnd, true)) {
					// rrule returns all-day items as UTC midnight; convert to local midnight
					if (allDay) d = new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
					const dayKey = localDay(d);
					if (exdates.has(dayKey)) continue;
					const ov = overrides.get(dayKey);
					if (ov) {
						if (String(ov.status || "").toUpperCase() === "CANCELLED") continue;
						const os = new Date(ov.start);
						push(os, ov.end ? new Date(ov.end) : new Date(os.getTime() + duration), ov);
					} else {
						push(d, new Date(d.getTime() + duration), ev);
					}
				}
			} else if (allDay) {
				const s = new Date(start.getFullYear(), start.getMonth(), start.getDate());
				push(s, new Date(s.getTime() + duration), ev);
			} else {
				push(start, end, ev);
			}
		}
		return events;
	},

	excluded(title, cal, cfg) {
		const words = [...(cfg.excludeKeywords || []), ...(cal.excludeKeywords || [])];
		const t = String(title || "").toLowerCase();
		return words.some((w) => w && t.includes(String(w).toLowerCase()));
	},

	/* ================= settings page ================= */
	settingsUrls() {
		// the address other devices use: MMM-HomeGate's public port (MagicMirror itself is local-only)
		const port = Number(process.env.MMC_PUBLIC_PORT) || 8080;
		const ips = Object.values(os.networkInterfaces()).flat()
			.filter((i) => i && i.family === "IPv4" && !i.internal && !/^172\.(1[6-9]|2\d|3[01])\./.test(i.address))
			.map((i) => `http://${i.address}:${port}/mmc`);
		const host = process.env.MMC_HOSTNAME || os.hostname();
		return [...ips.slice(0, 1), `http://${host}.local:${port}/mmc`];
	},

	async buildQr() {
		if (!QRCode) return;
		try {
			this.qrSvg = await QRCode.toString(this.settingsUrls()[0], { type: "svg", margin: 1, color: { dark: "#ffffff", light: "#00000000" } });
		} catch { this.qrSvg = null; }
	},

	setupRoutes() {
		const app = this.expressApp;
		const json = express.json({ limit: "256kb" });
		const guard = PIN.guard;

		app.use("/mmc", express.static(path.join(__dirname, "public"), { index: "settings.html" }));

		app.get("/mmc/api/state", guard, (req, res) => {
			const s = this.getSettings();
			const base = Object.values(this.instances)[0] || {};
			const display = {};
			Object.keys(DISPLAY_KEYS).forEach((k) => { if (k in base) display[k] = base[k]; });
			res.json({
				// saved calendar passwords never leave the Pi: the page only learns that one is set
				calendars: this.getCalendars().map(({ auth, ...c }) => (auth ? { ...c, auth: { user: auth.user, passSet: !!auth.pass } } : c)),
				display: { ...display, ...s.display },
				pinSet: !!s.pin,
				status: this.status,
				urls: this.settingsUrls()
			});
		});

		app.put("/mmc/api/state", guard, json, (req, res) => {
			const { calendars, display } = req.body || {};
			if (!Array.isArray(calendars)) return res.status(400).json({ error: "calendars must be a list" });
			const clean = [];
			const saved = new Map(this.getCalendars().map((c) => [c.id, c]));
			for (const c of calendars) {
				if (!c || typeof c.name !== "string" || !c.name.trim()) return res.status(400).json({ error: "Every calendar needs a name" });
				if (typeof c.url !== "string" || !/^(https?|webcal):\/\//i.test(c.url.trim())) return res.status(400).json({ error: `"${c.name}" needs a link starting with https:// or webcal://` });
				const item = {
					id: typeof c.id === "string" && c.id ? c.id : crypto.randomBytes(4).toString("hex"),
					name: c.name.trim().slice(0, 60),
					url: c.url.trim(),
					color: /^#[0-9a-f]{3,8}$/i.test(c.color || "") ? c.color : "#ffffff",
					enabled: c.enabled !== false
				};
				if (typeof c.symbol === "string" && c.symbol) item.symbol = c.symbol.slice(0, 4);
				if (Array.isArray(c.excludeKeywords)) item.excludeKeywords = c.excludeKeywords.filter((s) => typeof s === "string" && s.trim()).map((s) => s.trim());
				if (c.auth && c.auth.user) {
					// an empty password with keepPass means "unchanged": keep the one saved on the Pi
					const old = saved.get(item.id);
					const keep = c.auth.keepPass && !c.auth.pass && old && old.auth && old.auth.user === String(c.auth.user);
					item.auth = { user: String(c.auth.user), pass: keep ? old.auth.pass : String(c.auth.pass || "") };
				}
				clean.push(item);
			}
			const s = this.getSettings();
			const newDisplay = { ...s.display };
			for (const [k, v] of Object.entries(display || {})) {
				if (!DISPLAY_KEYS[k]) continue;
				if (!DISPLAY_KEYS[k](v)) return res.status(400).json({ error: `Invalid value for ${k}` });
				newDisplay[k] = v;
			}
			this.writeJson(CAL_FILE, clean);
			this.writeJson(SET_FILE, { ...s, display: newDisplay });
			this.refreshAll();
			res.json({ ok: true });
		});

		app.post("/mmc/api/pin", guard, json, (req, res) => {
			const pin = String((req.body || {}).pin || "");
			const s = this.getSettings();
			if (pin && !/^\d{4,10}$/.test(pin)) return res.status(400).json({ error: "PIN must be 4–10 digits" });
			this.writeJson(SET_FILE, { ...s, pin: pin ? PIN.hashPin(pin) : null });
			PIN.endAllSessions();   // a new PIN signs every other device out of the calendar view
			res.json({ ok: true, pinSet: !!pin });
		});

		app.post("/mmc/api/test", guard, json, async (req, res) => {
			const cal = req.body || {};
			const now = new Date();
			try {
				const events = await this.fetchOne(cal, now, new Date(now.getTime() + 60 * 86400000), {});
				res.json({ ok: true, count: events.length, sample: events.sort((a, b) => a.start - b.start).slice(0, 3).map((e) => ({ title: e.title, start: e.start, allDay: e.allDay })) });
			} catch (err) {
				res.json({ ok: false, error: err.message });
			}
		});

		app.post("/mmc/api/refresh", guard, (req, res) => {
			this.refreshAll();
			res.json({ ok: true });
		});
	}
});

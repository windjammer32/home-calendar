/* MMM-HomeInfo – server side (Home Calendar 2.1.0)
 * - weather from Open-Meteo (https://open-meteo.com: free, no account or key)
 * - local news from RSS/Atom feeds chosen on the phone page
 * - settings in data/homeinfo.json, edited on the phone page (/mmc, "Weather & news" card)
 * Everything is fetched here on the Pi; the TV only receives the results.
 */
const NodeHelper = require("node_helper");
const express = require("express"); // provided by MagicMirror²
const fs = require("fs");
const path = require("path");
const sax = require("sax");
const PIN = require("../MMM-MultiCalendar/pin");

const FILE = path.join(PIN.DATA_DIR, "homeinfo.json");
const CARD_JS = path.join(__dirname, "public", "card.js");
const UA = "HomeCalendar/2.1 (MagicMirror module MMM-HomeInfo)";
const WEATHER_EVERY = 15 * 60 * 1000;
const NEWS_EVERY = 15 * 60 * 1000;
const MAX_FEED_BYTES = 2 * 1024 * 1024;

const DEFAULTS = {
	weather: { enabled: false, name: "", lat: null, lon: null, units: "F" },
	news: { enabled: false, title: "Local news", feeds: [], rotate: 30 }
};

const isUrl = (u) => typeof u === "string" && u.length <= 500 && /^https?:\/\/[^\s]+$/i.test(u);
const num = (v, lo, hi) => typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi;

function clean(input) {
	const w = (input && input.weather) || {};
	const n = (input && input.news) || {};
	const out = {
		weather: {
			enabled: w.enabled === true,
			name: typeof w.name === "string" ? w.name.trim().slice(0, 80) : "",
			lat: num(w.lat, -90, 90) ? Math.round(w.lat * 1e4) / 1e4 : null,
			lon: num(w.lon, -180, 180) ? Math.round(w.lon * 1e4) / 1e4 : null,
			units: w.units === "C" ? "C" : "F"
		},
		news: {
			enabled: n.enabled === true,
			title: typeof n.title === "string" && n.title.trim() ? n.title.trim().slice(0, 40) : "Local news",
			feeds: Array.isArray(n.feeds) ? n.feeds.map((u) => String(u).trim()).filter(Boolean).slice(0, 3) : [],
			rotate: [15, 30, 60, 120].includes(n.rotate) ? n.rotate : 30
		}
	};
	const bad = out.news.feeds.find((u) => !isUrl(u));
	if (bad) throw new Error(`News link must start with https:// or http:// (${bad.slice(0, 60)})`);
	if (out.weather.enabled && (out.weather.lat === null || out.weather.lon === null)) throw new Error("Pick a location for the weather first");
	if (out.news.enabled && !out.news.feeds.length) throw new Error("Add at least one news link");
	return out;
}

async function get(url, { json = false, maxBytes = MAX_FEED_BYTES } = {}) {
	const res = await fetch(url, { headers: { "User-Agent": UA }, redirect: "follow", signal: AbortSignal.timeout(20000) });
	if (!res.ok) throw new Error(`HTTP ${res.status}`);
	const buf = Buffer.from(await res.arrayBuffer());
	if (buf.length > maxBytes) throw new Error("feed too large");
	if (json) return JSON.parse(buf.toString("utf8"));
	const m = /charset=([\w-]+)/i.exec(res.headers.get("content-type") || "")
		|| /<\?xml[^>]*encoding=["']([\w-]+)["']/i.exec(buf.subarray(0, 200).toString("latin1"));
	try { return new TextDecoder(m ? m[1] : "utf-8").decode(buf); } catch { return buf.toString("utf8"); }
}

// RSS 2.0, RSS 1.0 (RDF) and Atom: newest items with title + date
function parseFeed(xml) {
	const p = sax.parser(false, { lowercase: true, trim: true, normalize: true });
	const items = [];
	let channel = "", cur = null, text = "";
	p.onopentag = (t) => {
		if (t.name === "item" || t.name === "entry") cur = { title: "", date: "" };
		text = "";
	};
	p.ontext = p.oncdata = (s) => { text += s; };
	p.onclosetag = (name) => {
		if (name === "item" || name === "entry") {
			if (cur && cur.title) items.push(cur);
			cur = null;
		} else if (cur && name === "title") cur.title = text.replace(/\s+/g, " ").trim();
		else if (cur && ["pubdate", "published", "updated", "dc:date"].includes(name) && !cur.date) cur.date = text.trim();
		else if (!cur && name === "title" && !channel) channel = text.trim();
		text = "";
	};
	p.onerror = () => { p.error = null; p.resume(); };
	p.write(xml).close();
	return items.map((i) => {
		const t = Date.parse(i.date);
		return { title: i.title.slice(0, 200), date: Number.isFinite(t) ? t : null, source: channel.slice(0, 60) };
	});
}

module.exports = NodeHelper.create({
	start() {
		this.weather = null;
		this.news = null;
		this.status = { weather: null, news: null };
		this.timers = {};
		this.setupRoutes();
		this.restart();
		console.log("[MMM-HomeInfo] ready – weather and news are set up on the settings page");
	},

	read() {
		try {
			const raw = JSON.parse(fs.readFileSync(FILE, "utf8"));
			return {
				weather: { ...DEFAULTS.weather, ...(raw.weather || {}) },
				news: { ...DEFAULTS.news, ...(raw.news || {}) }
			};
		} catch {
			return JSON.parse(JSON.stringify(DEFAULTS));
		}
	},

	write(cfg) {
		fs.mkdirSync(PIN.DATA_DIR, { recursive: true });
		const tmp = FILE + ".tmp";
		fs.writeFileSync(tmp, JSON.stringify(cfg, null, "\t"));
		fs.renameSync(tmp, FILE);
	},

	restart() {
		Object.values(this.timers).forEach(clearInterval);
		const cfg = this.read();
		this.weather = null; this.news = null;
		this.status = { weather: null, news: null };
		if (cfg.weather.enabled) {
			this.fetchWeather();
			this.timers.weather = setInterval(() => this.fetchWeather(), WEATHER_EVERY);
		}
		if (cfg.news.enabled) {
			this.fetchNews();
			this.timers.news = setInterval(() => this.fetchNews(), NEWS_EVERY);
		}
		this.push();
	},

	push() {
		const cfg = this.read();
		this.sendSocketNotification("HOMEINFO", {
			weather: cfg.weather.enabled ? this.weather : null,
			news: cfg.news.enabled ? this.news : null,
			setup: { weather: cfg.weather.enabled, news: cfg.news.enabled },
			newsTitle: cfg.news.title,
			rotate: cfg.news.rotate
		});
	},

	async fetchWeather() {
		const { weather: w } = this.read();
		if (!w.enabled) return;
		const q = new URLSearchParams({
			latitude: w.lat, longitude: w.lon, timezone: "auto", forecast_days: "5",
			current: "temperature_2m,apparent_temperature,weather_code,is_day",
			daily: "weather_code,temperature_2m_max,temperature_2m_min",
			temperature_unit: w.units === "C" ? "celsius" : "fahrenheit"
		});
		try {
			const d = await get(`https://api.open-meteo.com/v1/forecast?${q}`, { json: true, maxBytes: 256 * 1024 });
			const days = (d.daily && d.daily.time) || [];
			this.weather = {
				place: w.name,
				units: w.units,
				now: {
					temp: Math.round(d.current.temperature_2m),
					feels: Math.round(d.current.apparent_temperature),
					code: d.current.weather_code,
					day: d.current.is_day === 1
				},
				days: days.map((t, i) => ({
					date: t,
					code: d.daily.weather_code[i],
					hi: Math.round(d.daily.temperature_2m_max[i]),
					lo: Math.round(d.daily.temperature_2m_min[i])
				}))
			};
			this.status.weather = { ok: true, at: Date.now() };
		} catch (err) {
			console.error(`[MMM-HomeInfo] weather: ${err.message}`);
			this.status.weather = { ok: false, error: err.message, at: Date.now() };
		}
		this.push();
	},

	async fetchNews() {
		const { news: n } = this.read();
		if (!n.enabled) return;
		const all = [], errors = [];
		await Promise.all(n.feeds.map(async (url) => {
			try { all.push(...parseFeed(await get(url))); } catch (err) { errors.push(`${new URL(url).hostname}: ${err.message}`); }
		}));
		const seen = new Set();
		const items = all
			.sort((a, b) => (b.date || 0) - (a.date || 0))
			.filter((i) => { const k = i.title.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; })
			.slice(0, 20);
		if (items.length || !this.news) this.news = { items };
		this.status.news = { ok: errors.length === 0, count: items.length, error: errors.join(" · ") || undefined, at: Date.now() };
		if (errors.length) console.error(`[MMM-HomeInfo] news: ${errors.join(" · ")}`);
		this.push();
	},

	setupRoutes() {
		const app = this.expressApp;
		const noStore = (res) => res.setHeader("Cache-Control", "no-store");

		app.get("/mmc/info/card.js", (req, res) => {
			noStore(res);
			res.setHeader("Content-Type", "application/javascript; charset=utf-8");
			res.end(fs.readFileSync(CARD_JS));
		});

		app.get("/mmc/info/api", PIN.guard, (req, res) => {
			noStore(res);
			res.json({ ...this.read(), status: this.status });
		});

		app.put("/mmc/info/api", PIN.guard, express.json({ limit: "16kb" }), (req, res) => {
			let cfg;
			try { cfg = clean(req.body); } catch (err) { return res.status(400).json({ error: err.message }); }
			this.write(cfg);
			this.restart();
			res.json({ ok: true, ...cfg });
		});

		// find a place by name or ZIP code (Open-Meteo geocoding)
		app.get("/mmc/info/geocode", PIN.guard, async (req, res) => {
			noStore(res);
			const q = String(req.query.q || "").trim().slice(0, 80);
			if (q.length < 2) return res.status(400).json({ error: "Type a town or ZIP code" });
			try {
				const d = await get(`https://geocoding-api.open-meteo.com/v1/search?${new URLSearchParams({ name: q, count: "6", language: "en", format: "json" })}`, { json: true, maxBytes: 256 * 1024 });
				res.json({
					results: (d.results || []).map((r) => ({
						name: [r.name, r.admin1, r.country_code].filter(Boolean).join(", "),
						lat: r.latitude,
						lon: r.longitude
					}))
				});
			} catch (err) {
				res.status(502).json({ error: `Location search failed (${err.message})` });
			}
		});

		// check a news link before saving it
		app.post("/mmc/info/test-feed", PIN.guard, express.json({ limit: "4kb" }), async (req, res) => {
			const url = String((req.body || {}).url || "").trim();
			if (!isUrl(url)) return res.status(400).json({ error: "The link must start with https:// or http://" });
			try {
				const items = parseFeed(await get(url));
				if (!items.length) return res.json({ ok: false, error: "No headlines found – is this an RSS or Atom link?" });
				res.json({ ok: true, count: items.length, sample: items.slice(0, 3).map((i) => i.title) });
			} catch (err) {
				res.json({ ok: false, error: err.message });
			}
		});
	},

	socketNotificationReceived(name) {
		if (name === "HOMEINFO_HELLO") this.push();
	}
});

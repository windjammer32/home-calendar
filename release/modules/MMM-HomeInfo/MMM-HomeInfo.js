/* MMM-HomeInfo – weather or local news on the Home Calendar screen (2.1.0)
 * Add it twice in config.js:  { module: "MMM-HomeInfo", position: "top_left",  config: { show: "weather" } }
 *                             { module: "MMM-HomeInfo", position: "top_right", config: { show: "news" } }
 * Location, units and news links are set on the phone page (/mmc → "Weather & news").
 */
Module.register("MMM-HomeInfo", {
	defaults: {
		show: "weather" // "weather" | "news"
	},

	start() {
		this.data_ = null;
		this.headline = 0;
		this.sendSocketNotification("HOMEINFO_HELLO");
		setInterval(() => this.redraw(), 60 * 1000); // keeps "2 hours ago" current
		this.rotateTimer = null;
	},

	getStyles() {
		return ["MMM-HomeInfo.css"];
	},

	socketNotificationReceived(name, payload) {
		if (name !== "HOMEINFO") return;
		const first = !this.data_;
		this.data_ = payload;
		if (this.config.show === "news") this.setRotation(payload.rotate);
		this.redraw(first ? 0 : 500);
	},

	setRotation(seconds) {
		const ms = Math.max(10, seconds || 30) * 1000;
		if (this.rotateMs === ms) return;
		this.rotateMs = ms;
		clearInterval(this.rotateTimer);
		this.rotateTimer = setInterval(() => {
			const n = (this.data_ && this.data_.news && this.data_.news.items.length) || 0;
			if (n > 2) { this.headline = (this.headline + 1) % n; this.redraw(1000); }
		}, ms);
	},

	// redraw, then let MMM-ScreenSize re-fit the page
	redraw(speed = 0) {
		Promise.resolve(this.updateDom(speed)).then(() => this.sendNotification("MODULE_DOM_UPDATED"));
	},

	el(tag, cls, text) {
		const e = document.createElement(tag);
		if (cls) e.className = cls;
		if (text !== undefined) e.textContent = text;
		return e;
	},

	getDom() {
		const wrap = this.el("div", "mhi mhi-" + this.config.show);
		const d = this.data_;
		if (!d) return wrap;
		if (this.config.show === "news") this.renderNews(wrap, d);
		else this.renderWeather(wrap, d);
		return wrap;
	},

	/* ---------- weather ---------- */
	// WMO weather codes (Open-Meteo) → [text, icon]
	describe(code, day = true) {
		const c = Number(code);
		if (c === 0) return ["Clear", day ? "sun" : "moon"];
		if (c === 1) return ["Mostly clear", day ? "sun" : "moon"];
		if (c === 2) return ["Partly cloudy", day ? "partly" : "partlyNight"];
		if (c === 3) return ["Cloudy", "cloud"];
		if (c === 45 || c === 48) return ["Fog", "fog"];
		if (c >= 51 && c <= 57) return ["Drizzle", "rain"];
		if (c >= 61 && c <= 67) return [c >= 66 ? "Freezing rain" : "Rain", "rain"];
		if (c >= 71 && c <= 77) return ["Snow", "snow"];
		if (c >= 80 && c <= 82) return ["Showers", "rain"];
		if (c === 85 || c === 86) return ["Snow showers", "snow"];
		if (c >= 95) return ["Thunderstorms", "storm"];
		return ["", "cloud"];
	},

	icon(name) {
		const sun = '<circle cx="32" cy="32" r="13" fill="#ffc83d"/><g stroke="#ffc83d" stroke-width="5" stroke-linecap="round"><path d="M32 4v8M32 52v8M4 32h8M52 32h8M12 12l6 6M46 46l6 6M12 52l6-6M46 18l6-6"/></g>';
		const moon = '<path d="M40 8a24 24 0 1 0 16 40A20 20 0 0 1 40 8z" fill="#e8e3c8"/>';
		const cloud = '<path d="M18 50h30a12 12 0 0 0 0-24 16 16 0 0 0-30-3 13 13 0 0 0 0 27z" fill="#d8dde3"/>';
		const small = (inner) => `<g transform="translate(-6 -8) scale(.8)">${inner}</g>`;
		const front = `<g transform="translate(6 8) scale(.85)">${cloud}</g>`;
		const up = `<g transform="translate(0 -6)">${cloud}</g>`;
		const shapes = {
			sun, moon, cloud,
			partly: small(sun) + front,
			partlyNight: small(moon) + front,
			fog: up + '<g stroke="#aab2bb" stroke-width="4" stroke-linecap="round"><path d="M10 54h44M16 61h32"/></g>',
			rain: up + '<g stroke="#4fb3ff" stroke-width="4" stroke-linecap="round"><path d="M22 50l-4 10M34 50l-4 10M46 50l-4 10"/></g>',
			snow: up + '<g fill="#ffffff"><circle cx="20" cy="54" r="3.5"/><circle cx="32" cy="58" r="3.5"/><circle cx="44" cy="54" r="3.5"/></g>',
			storm: up + '<path d="M34 44l-8 12h7l-4 10 12-15h-7l4-7z" fill="#ffc83d"/>'
		};
		return `<svg viewBox="0 0 64 64" aria-hidden="true">${shapes[name] || cloud}</svg>`;
	},

	renderWeather(wrap, d) {
		const w = d.weather;
		if (!w) {
			if (!d.setup.weather) wrap.appendChild(this.el("div", "mhi-hint dimmed", "Weather: set it up on the phone page"));
			return;
		}
		const [text, ic] = this.describe(w.now.code, w.now.day);
		const now = this.el("div", "mhi-now");
		const icon = this.el("div", "mhi-icon");
		icon.innerHTML = this.icon(ic);
		now.appendChild(icon);
		now.appendChild(this.el("div", "mhi-temp bright", `${w.now.temp}°`));
		const cond = this.el("div", "mhi-cond");
		cond.appendChild(this.el("div", "bright", text));
		const today = w.days[0];
		const extra = today ? `H ${today.hi}° · L ${today.lo}° · Feels like ${w.now.feels}°` : `Feels like ${w.now.feels}°`;
		cond.appendChild(this.el("div", "mhi-sub", extra));
		now.appendChild(cond);
		wrap.appendChild(now);

		const fc = this.el("div", "mhi-forecast");
		w.days.slice(1, 5).forEach((day) => {
			const item = this.el("span", "mhi-day");
			const name = new Date(day.date + "T12:00:00").toLocaleDateString(config.locale, { weekday: "short" });
			item.appendChild(this.el("b", "bright", name));
			const i = this.el("span", "mhi-dayicon");
			i.innerHTML = this.icon(this.describe(day.code)[1]);
			item.appendChild(i);
			item.appendChild(document.createTextNode(`${day.hi}° / ${day.lo}°`));
			fc.appendChild(item);
		});
		wrap.appendChild(fc);
	},

	/* ---------- news ---------- */
	ago(ms) {
		if (!ms) return "";
		const m = Math.max(0, Math.round((Date.now() - ms) / 60000));
		if (m < 1) return "just now";
		if (m < 60) return `${m} minute${m === 1 ? "" : "s"} ago`;
		const h = Math.round(m / 60);
		if (h < 24) return `${h} hour${h === 1 ? "" : "s"} ago`;
		const days = Math.round(h / 24);
		return `${days} day${days === 1 ? "" : "s"} ago`;
	},

	renderNews(wrap, d) {
		const items = (d.news && d.news.items) || [];
		if (!items.length) {
			if (!d.setup.news) wrap.appendChild(this.el("div", "mhi-hint dimmed", "News: set it up on the phone page"));
			return;
		}
		const i = this.headline % items.length;
		const main = items[i], next = items[(i + 1) % items.length];
		wrap.appendChild(this.el("div", "mhi-label", d.newsTitle || "Local news"));
		wrap.appendChild(this.el("div", "mhi-headline bright", main.title));
		const meta = [this.ago(main.date), main.source].filter(Boolean).join(" · ");
		if (meta) wrap.appendChild(this.el("div", "mhi-meta", meta));
		if (next !== main) wrap.appendChild(this.el("div", "mhi-next", next.title));
	}
});

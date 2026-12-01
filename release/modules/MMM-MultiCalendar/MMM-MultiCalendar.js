/* MMM-MultiCalendar – front end
 * Month grid + agenda list, colour-coded per account.
 */
Module.register("MMM-MultiCalendar", {
	defaults: {
		calendars: [],            // or put them in calendars.json next to this file
		view: "month",            // "days1" | "days2" | "days3" | "days5" | "days7" | "days14" | "month" | "agenda"
		                          // (old values: "both" = month + upcoming days, "week" = days7)
		daysAhead: 7,             // day layouts and month: upcoming days shown after the layout (0 = none; capped,
		                          // see upcomingMax); "agenda": how many days the list covers
		maxEvents: 15,            // agenda length
		updateInterval: 300,      // seconds between feed refreshes
		timeFormat: 12,           // 12 or 24
		weekStartsOnMonday: false,
		showLegend: true,
		showLocation: true,
		showEndTime: false,
		maxEventsPerDayCell: 3,   // month view
		excludeKeywords: [],      // hide events containing these words
		showSettingsLink: "qr",   // "qr" | "text" | "none" – how to reach the settings page
		title: "",                // optional heading above the calendar
		locale: undefined         // e.g. "en-US"; defaults to system
	},

	start() {
		this.events = [];
		this.legend = [];
		this.errors = [];
		this.loaded = false;
		this.sendSocketNotification("MMC_START", { id: this.identifier, config: this.config });
		// redraw every minute so "now" / today highlight stays current
		setInterval(() => this.updateDom(), 60 * 1000);
	},

	getStyles() {
		return ["MMM-MultiCalendar.css"];
	},

	socketNotificationReceived(notification, payload) {
		if (notification !== "MMC_EVENTS" || payload.id !== this.identifier) return;
		Object.assign(this.config, payload.display || {}); // live changes from the settings page
		this.settingsInfo = payload.settings || {};
		this.events = payload.events;
		this.legend = payload.legend;
		this.errors = payload.errors;
		this.loaded = true;
		// tell MMM-ScreenSize to re-fit once the events are drawn (otherwise it keeps the size it chose
		// for "Loading calendars…" until its 60-second check) (2026-11-29)
		Promise.resolve(this.updateDom(500)).then(() => this.sendNotification("MODULE_DOM_UPDATED"));
		this.sendNotification("CALENDAR_EVENTS", this.events); // lets other modules reuse the data
	},

	/* ---------- helpers ---------- */
	el(tag, cls, text) {
		const e = document.createElement(tag);
		if (cls) e.className = cls;
		if (text !== undefined) e.textContent = text;
		return e;
	},
	dayKey(d) {
		return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
	},
	fmtTime(ms) {
		return new Date(ms).toLocaleTimeString(this.config.locale, {
			hour: "numeric",
			minute: "2-digit",
			hour12: this.config.timeFormat === 12
		});
	},
	eventsOnDay(day) {
		const s = new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime();
		const e = s + 86400000;
		return this.events.filter((ev) => ev.start < e && ev.end > s);
	},

	/* ---------- render ---------- */
	getDom() {
		const wrap = this.el("div", "mmc");
		if (!this.loaded) {
			wrap.appendChild(this.el("div", "dimmed light small", "Loading calendars…"));
			return wrap;
		}
		if (this.config.title) wrap.appendChild(this.el("div", "mmc-heading bright large", this.config.title));
		const v = this.config.view;
		const view = { both: "month", week: "days7" }[v] || v;     // settings saved before 2026-11-29
		const N = { days1: 1, days2: 2, days3: 3, days5: 5, days7: 7, days14: 14 }[view];
		const ahead = Math.max(0, parseInt(this.config.daysAhead, 10) || 0);
		if (N) {
			// rolling days from today; after midnight they move on by themselves (getDom runs every minute)
			if (N === 1) wrap.appendChild(this.renderDays(1, 0, " mmc-days-wide"));
			else if (N === 14) {
				wrap.appendChild(this.renderDays(7, 0, " mmc-days-compact"));
				wrap.appendChild(this.renderDays(7, 7, " mmc-days-compact mmc-days-row2"));
			} else wrap.appendChild(this.renderDays(N, 0, N <= 3 ? " mmc-days-flow" : ""));
			const up = Math.min(ahead, this.upcomingMax(N));
			if (up) wrap.appendChild(this.renderUpcoming(up, N));
		}
		if (view === "month") {
			wrap.appendChild(this.renderMonth());
			const up = Math.min(ahead, 7);
			if (up) wrap.appendChild(this.renderUpcoming(up, 0));
		}
		if (view === "agenda") wrap.appendChild(this.renderAgenda());
		if (this.config.showLegend && this.legend.length) wrap.appendChild(this.renderLegend());
		if (this.config.showSettingsLink !== "none") wrap.appendChild(this.renderSettingsLink());
		if (this.errors.length) {
			const err = this.el("div", "mmc-errors xsmall");
			err.textContent = "⚠ " + this.errors.join(" · ");
			wrap.appendChild(err);
		}
		return wrap;
	},

	weekdayNames() {
		const base = new Date(2024, 0, this.config.weekStartsOnMonday ? 1 : 7); // Mon 1 Jan 2024 / Sun 7 Jan
		return [...Array(7)].map((_, i) =>
			new Date(base.getTime() + i * 86400000).toLocaleDateString(this.config.locale, { weekday: "short" })
		);
	},

	renderMonth() {
		const today = new Date();
		const first = new Date(today.getFullYear(), today.getMonth(), 1);
		const offset = (first.getDay() - (this.config.weekStartsOnMonday ? 1 : 0) + 7) % 7;
		const gridStart = new Date(first.getFullYear(), first.getMonth(), 1 - offset);

		const box = this.el("div", "mmc-month");
		box.appendChild(
			this.el("div", "mmc-title bright medium", today.toLocaleDateString(this.config.locale, { month: "long", year: "numeric" }))
		);
		const table = this.el("table", "mmc-grid");
		const head = this.el("tr");
		this.weekdayNames().forEach((n) => head.appendChild(this.el("th", "xsmall dimmed", n)));
		table.appendChild(head);

		for (let w = 0; w < 6; w++) {
			const row = this.el("tr");
			let anyInMonth = false;
			for (let d = 0; d < 7; d++) {
				const day = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + w * 7 + d);
				const inMonth = day.getMonth() === today.getMonth();
				anyInMonth = anyInMonth || inMonth;
				const cell = this.el("td", "mmc-cell" + (inMonth ? "" : " other") + (this.dayKey(day) === this.dayKey(today) ? " today" : ""));
				cell.appendChild(this.el("div", "mmc-daynum small", String(day.getDate())));
				const evs = this.eventsOnDay(day);
				evs.slice(0, this.config.maxEventsPerDayCell).forEach((ev) => {
					const chip = this.el("div", "mmc-chip xsmall", ev.title);
					chip.style.borderLeftColor = ev.color;
					cell.appendChild(chip);
				});
				if (evs.length > this.config.maxEventsPerDayCell) {
					cell.appendChild(this.el("div", "mmc-more xsmall dimmed", `+${evs.length - this.config.maxEventsPerDayCell} more`));
				}
				row.appendChild(cell);
			}
			if (!anyInMonth && w > 3) break;
			table.appendChild(row);
		}
		box.appendChild(table);
		return box;
	},

	renderWeek() {
		const today = new Date();
		const offset = (today.getDay() - (this.config.weekStartsOnMonday ? 1 : 0) + 7) % 7;
		const box = this.el("div", "mmc-week");
		const names = this.weekdayNames();
		for (let i = 0; i < 7; i++) {
			const day = new Date(today.getFullYear(), today.getMonth(), today.getDate() - offset + i);
			const col = this.el("div", "mmc-weekcol" + (this.dayKey(day) === this.dayKey(today) ? " today" : ""));
			col.appendChild(this.el("div", "mmc-weekhead small bright", `${names[i]} ${day.getDate()}`));
			this.eventsOnDay(day).forEach((ev) => {
				const chip = this.el("div", "mmc-chip xsmall");
				chip.style.borderLeftColor = ev.color;
				chip.textContent = (ev.allDay ? "" : this.fmtTime(ev.start) + " ") + ev.title;
				col.appendChild(chip);
			});
			box.appendChild(col);
		}
		return box;
	},

	/* Rolling days (2026-11-29): today and the next n-1 days, today always first. getDom runs every
	   minute, so after midnight the strip moves on by itself. */
	/* Upcoming days allowed after an N-day layout: up to one week in total for 1-5 days on screen
	   (1 -> 6, 2 -> 5, 3 -> 4, 5 -> 2), and 1-7 for one week, two weeks and the month. */
	upcomingMax(n) {
		return n < 7 ? 7 - n : 7;
	},

	// the upcoming days as columns side by side, starting `from` days after today
	renderUpcoming(days, from) {
		const box = this.el("div", "mmc-upcoming");
		box.appendChild(this.el("div", "mmc-title bright small", "Upcoming"));
		box.appendChild(this.renderDays(days, from, " mmc-days-next" + (days <= 3 ? " mmc-days-flow" : "")));
		return box;
	},

	renderDays(n, from = 0, extra = "") {
		const today = new Date();
		const box = this.el("div", "mmc-days" + extra);
		box.style.gridTemplateColumns = `repeat(${n}, 1fr)`;
		for (let i = from; i < from + n; i++) {
			const day = new Date(today.getFullYear(), today.getMonth(), today.getDate() + i);
			const col = this.el("div", "mmc-daycol" + (i === 0 ? " today" : ""));
			const label = i === 0 ? "Today" : i === 1 ? "Tomorrow" : day.toLocaleDateString(this.config.locale, { weekday: "long" });
			const head = this.el("div", "mmc-dayhead5");
			head.appendChild(this.el("div", "mmc-dayname small bright", label));
			head.appendChild(this.el("div", "mmc-daydate xsmall dimmed", day.toLocaleDateString(this.config.locale, { weekday: i < 2 ? "short" : undefined, month: "short", day: "numeric" })));
			col.appendChild(head);
			const items = this.el("div", "mmc-items");
			col.appendChild(items);
			const all = this.eventsOnDay(day).sort((a, b) => (b.allDay - a.allDay) || (a.start - b.start));
			const cap = extra.includes("compact") ? this.config.maxEventsPerDayCell : all.length;
			const evs = all.slice(0, cap);
			if (!evs.length) items.appendChild(this.el("div", "mmc-free xsmall dimmed", "Nothing scheduled"));
			const now = Date.now();
			evs.forEach((ev) => {
				const item = this.el("div", "mmc-item" + (ev.start <= now && ev.end > now ? " mmc-now" : ""));
				item.style.borderLeftColor = ev.color;
				let when = ev.allDay ? "All day" : this.fmtTime(ev.start);
				if (!ev.allDay && this.config.showEndTime) when += "–" + this.fmtTime(ev.end);
				item.appendChild(this.el("div", "mmc-itime xsmall dimmed", when));
				item.appendChild(this.el("div", "mmc-ititle small bright", ev.title));
				if (this.config.showLocation && ev.location) item.appendChild(this.el("div", "mmc-iloc xsmall dimmed", ev.location));
				items.appendChild(item);
			});
			if (all.length > cap) items.appendChild(this.el("div", "mmc-more xsmall dimmed", `+${all.length - cap} more`));
			box.appendChild(col);
		}
		return box;
	},

	/* No argument: the original list (from now, daysAhead days, at most maxEvents events).
	   { fromDay, days }: whole days fromDay .. fromDay+days-1 counted from today, every event (2026-11-29). */
	renderAgenda(range) {
		const now = Date.now();
		let list;
		if (range) {
			const t = new Date();
			const from = Math.max(now, new Date(t.getFullYear(), t.getMonth(), t.getDate() + range.fromDay).getTime());
			const to = new Date(t.getFullYear(), t.getMonth(), t.getDate() + range.fromDay + range.days).getTime();
			list = this.events.filter((e) => e.end > from && e.start < to);
		} else {
			const limit = now + this.config.daysAhead * 86400000;
			list = this.events.filter((e) => e.end > now && e.start < limit).slice(0, this.config.maxEvents);
		}
		const box = this.el("div", "mmc-agenda");
		box.appendChild(this.el("div", "mmc-title bright small", range ? `Upcoming · next ${range.days} days` : "Upcoming"));
		if (!list.length) {
			box.appendChild(this.el("div", "dimmed small", "Nothing scheduled"));
			return box;
		}
		const todayKey = this.dayKey(new Date());
		const tomorrowKey = this.dayKey(new Date(now + 86400000));
		let lastKey = null;
		list.forEach((ev) => {
			const start = new Date(Math.max(ev.start, range ? new Date(new Date().setHours(0, 0, 0, 0)).setDate(new Date().getDate() + range.fromDay) : new Date().setHours(0, 0, 0, 0)));
			const key = this.dayKey(start);
			if (key !== lastKey) {
				const label =
					key === todayKey ? "Today" : key === tomorrowKey ? "Tomorrow"
						: start.toLocaleDateString(this.config.locale, { weekday: "long", month: "short", day: "numeric" });
				box.appendChild(this.el("div", "mmc-dayhead xsmall dimmed", label));
				lastKey = key;
			}
			const row = this.el("div", "mmc-row small");
			const dot = this.el("span", "mmc-dot", ev.symbol || "");
			if (!ev.symbol) dot.style.backgroundColor = ev.color;
			else dot.style.color = ev.color;
			row.appendChild(dot);
			let when = ev.allDay ? "All day" : this.fmtTime(ev.start);
			if (!ev.allDay && this.config.showEndTime) when += "–" + this.fmtTime(ev.end);
			row.appendChild(this.el("span", "mmc-time dimmed", when));
			const t = this.el("span", "mmc-text bright", ev.title);
			if (ev.start <= now && ev.end > now) t.classList.add("mmc-now");
			row.appendChild(t);
			if (this.config.showLocation && ev.location) row.appendChild(this.el("span", "mmc-loc xsmall dimmed", ev.location));
			box.appendChild(row);
		});
		return box;
	},

	renderSettingsLink() {
		const info = this.settingsInfo || {};
		// bottom right (2.1.0): the address, then the QR code at the far right
		const box = this.el("div", "mmc-settings xsmall dimmed");
		const urls = info.urls || [];
		box.appendChild(this.el("div", "", urls.length ? "Settings: " + urls.join("  ·  ") : "Settings: http://<this-pi>:8080/mmc"));
		if (this.config.showSettingsLink === "qr" && info.qr) {
			const qr = this.el("div", "mmc-qr");
			qr.innerHTML = info.qr; // SVG generated server-side by the helper
			box.appendChild(qr);
		}
		return box;
	},

	renderLegend() {
		const box = this.el("div", "mmc-legend xsmall");
		this.legend.forEach((c) => {
			const item = this.el("span", "mmc-legend-item");
			const dot = this.el("span", "mmc-dot");
			dot.style.backgroundColor = c.color;
			item.appendChild(dot);
			item.appendChild(document.createTextNode(c.name));
			box.appendChild(item);
		});
		return box;
	}
});

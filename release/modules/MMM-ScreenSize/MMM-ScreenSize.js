/* MMM-ScreenSize – scales the whole Magic Calendar display.
 *  mode "auto":   finds the largest size where everything still fits on the screen
 *  mode "manual": uses a fixed size picked on the phone (Settings page → Screen size)
 * It has no position, so it draws nothing itself.
 */
Module.register("MMM-ScreenSize", {
	defaults: {
		min: 0.5, // smallest auto size (50%)
		max: 3,   // largest auto size (300%)
		step: 0.05
	},

	start() {
		this.cfg = { mode: "auto", scale: 1 };
		this.applied = 0;
		this.timer = null;
		this.sendSocketNotification("SCREEN_SIZE_HELLO");
		window.addEventListener("resize", () => this.schedule(300));
		setInterval(() => this.schedule(0), 60 * 1000);
	},

	socketNotificationReceived(name, payload) {
		if (name === "SCREEN_SIZE" && payload) {
			this.cfg = payload;
			this.schedule(0);
		}
	},

	notificationReceived(name) {
		if (name === "DOM_OBJECTS_CREATED" || name === "MODULE_DOM_UPDATED") this.schedule(1500);
	},

	schedule(ms) {
		if (this.timer) return;
		this.timer = setTimeout(() => { this.timer = null; this.apply(); }, ms);
	},

	clamp(z, lo = 0.25, hi = 5) {
		z = Number(z);
		return Number.isFinite(z) ? Math.min(hi, Math.max(lo, z)) : 1;
	},

	/* true if every visible module sits inside the page area at zoom z, on all four sides,
	 * and no two modules overlap. (MagicMirror's "upper_third" region moves up as it grows,
	 * so checking only the bottom and right edges let it run off the top and over the clock.) */
	fits(z) {
		document.documentElement.style.zoom = z;
		const area = document.body.getBoundingClientRect();
		const seen = [];
		for (const m of document.querySelectorAll(".module")) {
			const r = m.getBoundingClientRect();
			if (r.width === 0 && r.height === 0) continue; // hidden
			if (r.top < area.top - 1 || r.left < area.left - 1 || r.bottom > area.bottom + 1 || r.right > area.right + 1) return false;
			for (const o of seen) {
				if (r.left < o.right - 1 && o.left < r.right - 1 && r.top < o.bottom - 1 && o.top < r.bottom - 1) return false;
			}
			seen.push(r);
		}
		return true;
	},

	fit() {
		const { min, max, step } = this.config;
		if (this.fits(max)) return max;
		if (!this.fits(min)) return min;
		let lo = min, hi = max;
		for (let i = 0; i < 12; i++) {
			const mid = (lo + hi) / 2;
			if (this.fits(mid)) lo = mid; else hi = mid;
		}
		// round down to 5% steps so the size doesn't jitter
		return Math.max(min, Math.floor(lo / step + 1e-6) * step);
	},

	apply() {
		const z = this.cfg.mode === "manual" ? this.clamp(this.cfg.scale) : this.fit();
		const changed = Math.abs(z - this.applied) > 0.001;
		if (changed) this.applied = z;
		document.documentElement.style.zoom = this.applied; // also undoes the trial sizes from fit()
		if (changed) this.sendSocketNotification("SCREEN_SIZE_APPLIED", Math.round(this.applied * 100) / 100);
	}
});

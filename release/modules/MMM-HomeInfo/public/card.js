/* "Weather & news" card on the phone settings page (/mmc), Home Calendar 2.1.0.
 * Mounted in #extra-cards; uses the page's own styles and the PIN the page was unlocked with. */
(() => {
	const slot = document.getElementById("extra-cards");
	if (!slot || document.getElementById("mhi-card")) return;

	const box = document.createElement("div");
	box.id = "mhi-card";
	box.innerHTML = `
<h2>Weather &amp; news</h2>
<div class="card">
  <div class="toggle"><span>Show weather (top left)</span><label class="switch"><input id="mhiW" type="checkbox"><span></span></label></div>
  <label for="mhiQ">Town or ZIP code</label>
  <div class="row"><input id="mhiQ" type="text" maxlength="80" placeholder="e.g. Springfield or 62701"><button id="mhiFind" style="flex:0">Find</button></div>
  <div id="mhiResults"></div>
  <div class="help" id="mhiPlace"></div>
  <label for="mhiUnits">Temperature</label>
  <select id="mhiUnits"><option value="F">°F (Fahrenheit)</option><option value="C">°C (Celsius)</option></select>
</div>
<div class="card">
  <div class="toggle"><span>Show local news (top right)</span><label class="switch"><input id="mhiN" type="checkbox"><span></span></label></div>
  <label for="mhiTitle">Heading</label>
  <input id="mhiTitle" type="text" maxlength="40" placeholder="Local news">
  <label for="mhiFeeds">News links (RSS or Atom, one per line, up to 3)</label>
  <textarea id="mhiFeeds" rows="3" placeholder="https://… /rss"></textarea>
  <div class="row"><button id="mhiTest">Test links</button></div>
  <div id="mhiTestOut" class="help" hidden></div>
  <label for="mhiRotate">Next headline every</label>
  <select id="mhiRotate"><option value="15">15 seconds</option><option value="30">30 seconds</option><option value="60">1 minute</option><option value="120">2 minutes</option></select>
  <div class="help">Most local TV stations and newspapers have an RSS link, often at the bottom of their website or at /rss.</div>
</div>
<button class="primary" id="mhiSave" style="width:100%">Save weather &amp; news</button>
<div class="status" id="mhiStatus" style="margin:8px 4px 0"></div>`;
	slot.appendChild(box);

	const $ = (s) => box.querySelector(s);
	const text = (el, s) => { el.textContent = s; };
	let cfg = null;
	let loading = false;

	async function call(path, opts = {}) {
		const pin = sessionStorage.getItem("mmcPin") || "";
		const res = await fetch("/mmc/info/" + path, { cache: "no-store", ...opts, headers: { "Content-Type": "application/json", "X-MMC-PIN": pin, ...(opts.headers || {}) } });
		const data = await res.json().catch(() => ({}));
		if (res.status === 401) throw new Error("Unlock the page with your PIN first");
		if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
		return data;
	}

	function when(ms) {
		return ms ? new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "";
	}

	function showStatus(st) {
		const parts = [];
		if (cfg.weather.enabled) {
			const w = st && st.weather;
			parts.push(!w ? "Weather: loading…" : w.ok ? `Weather: updated ${when(w.at)}` : `Weather: ${w.error}`);
		}
		if (cfg.news.enabled) {
			const n = st && st.news;
			parts.push(!n ? "News: loading…" : `News: ${n.count} headlines${n.error ? " – " + n.error : ""}`);
		}
		text($("#mhiStatus"), parts.join(" · "));
	}

	function render() {
		$("#mhiW").checked = cfg.weather.enabled;
		$("#mhiUnits").value = cfg.weather.units;
		text($("#mhiPlace"), cfg.weather.lat !== null ? `📍 ${cfg.weather.name || `${cfg.weather.lat}, ${cfg.weather.lon}`}` : "No location chosen yet");
		$("#mhiN").checked = cfg.news.enabled;
		$("#mhiTitle").value = cfg.news.title;
		$("#mhiFeeds").value = cfg.news.feeds.join("\n");
		$("#mhiRotate").value = String(cfg.news.rotate);
	}

	async function load() {
		if (loading || cfg) return;
		if (document.getElementById("app") && document.getElementById("app").hidden) return; // page still locked
		loading = true;
		try {
			const d = await call("api");
			cfg = { weather: d.weather, news: d.news };
			render(); showStatus(d.status);
		} catch (err) {
			text($("#mhiStatus"), err.message);
		} finally { loading = false; }
	}

	$("#mhiFind").onclick = async () => {
		const out = $("#mhiResults");
		out.replaceChildren();
		try {
			const { results } = await call("geocode?q=" + encodeURIComponent($("#mhiQ").value));
			if (!results.length) { text(out, "Nothing found – try the nearest larger town."); return; }
			results.forEach((r) => {
				const b = document.createElement("button");
				b.type = "button"; b.style.cssText = "display:block;width:100%;text-align:left;margin-top:6px";
				text(b, r.name);
				b.onclick = () => {
					cfg.weather = { ...cfg.weather, name: r.name, lat: r.lat, lon: r.lon, enabled: true };
					out.replaceChildren(); render();
				};
				out.appendChild(b);
			});
		} catch (err) { text(out, err.message); }
	};

	$("#mhiTest").onclick = async () => {
		const out = $("#mhiTestOut");
		const urls = $("#mhiFeeds").value.split("\n").map((s) => s.trim()).filter(Boolean).slice(0, 3);
		out.hidden = false;
		if (!urls.length) { text(out, "Add a link first."); return; }
		text(out, "Checking…");
		const lines = [];
		for (const url of urls) {
			try {
				const r = await call("test-feed", { method: "POST", body: JSON.stringify({ url }) });
				lines.push(r.ok ? `✓ ${r.count} headlines – e.g. “${r.sample[0]}”` : `✗ ${r.error}`);
			} catch (err) { lines.push(`✗ ${err.message}`); }
		}
		text(out, lines.join("\n")); out.style.whiteSpace = "pre-line";
	};

	$("#mhiSave").onclick = async () => {
		if (!cfg) return;
		const body = {
			weather: { ...cfg.weather, enabled: $("#mhiW").checked, units: $("#mhiUnits").value },
			news: {
				enabled: $("#mhiN").checked,
				title: $("#mhiTitle").value,
				feeds: $("#mhiFeeds").value.split("\n").map((s) => s.trim()).filter(Boolean),
				rotate: Number($("#mhiRotate").value)
			}
		};
		try {
			const d = await call("api", { method: "PUT", body: JSON.stringify(body) });
			cfg = { weather: d.weather, news: d.news };
			render(); showStatus(null);
			setTimeout(async () => { try { showStatus((await call("api")).status); } catch { /* ignore */ } }, 4000);
		} catch (err) { text($("#mhiStatus"), err.message); }
	};

	load();
	setInterval(load, 2000); // loads once the page is unlocked
})();

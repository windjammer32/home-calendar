/* "Screen size" card – shown on the phone settings page (in #extra-cards when the page has it),
 * and on its own at /mmc/screen. Uses the PIN the settings page was unlocked with. */
(() => {
	if (document.getElementById("mmss-card")) return;
	const API = "/mmc/screen/api";
	const css = `
#mmss-card{font-family:system-ui,-apple-system,sans-serif;background:#1d1f24;color:#f2f2f2;border-radius:14px;
  padding:16px;margin:12px 0;box-shadow:0 2px 10px #0004}
body > #mmss-card{margin:12px max(12px, calc(50% - 280px))}
#mmss-card h2{font-size:17px;margin:0 0 4px}
#mmss-card p{margin:0 0 12px;color:#b8bcc6;font-size:14px}
#mmss-card .seg{display:flex;gap:6px;margin-bottom:14px}
#mmss-card .seg button{flex:1;padding:11px;border-radius:10px;border:1px solid #3a3e48;background:#262931;color:#ddd;font-size:15px}
#mmss-card .seg button.on{background:#3b82f6;border-color:#3b82f6;color:#fff;font-weight:600}
#mmss-card .row{display:flex;align-items:center;gap:10px}
#mmss-card .row button{width:44px;height:44px;border-radius:10px;border:1px solid #3a3e48;background:#262931;color:#fff;font-size:22px}
#mmss-card input[type=range]{flex:1;accent-color:#3b82f6;height:32px}
#mmss-card .val{min-width:56px;text-align:right;font-variant-numeric:tabular-nums;font-size:17px;font-weight:600}
#mmss-card .status{margin-top:10px;font-size:13px;color:#9aa0ab;min-height:1em}
#mmss-card .manual[hidden]{display:none}`;
	const card = document.createElement("section");
	card.id = "mmss-card";
	card.innerHTML = `<style>${css}</style>
<h2>Screen size</h2>
<p>Make the calendar bigger or smaller on the TV.</p>
<div class="seg"><button data-mode="auto">Auto fit</button><button data-mode="manual">Manual</button></div>
<div class="manual">
  <div class="row"><button data-d="-0.05" aria-label="Smaller">−</button>
  <input type="range" min="50" max="300" step="5" aria-label="Size">
  <button data-d="0.05" aria-label="Bigger">+</button><span class="val"></span></div>
</div>
<div class="status"></div>`;
	const slot = document.getElementById("extra-cards");
	if (slot) slot.appendChild(card); else document.body.prepend(card);

	const $ = (s) => card.querySelector(s);
	const range = $("input"), val = $(".val"), status = $(".status"), manual = $(".manual");
	let state = { mode: "auto", scale: 1, applied: null };
	let sendTimer = null, pollTimer = null, touched = 0;

	const pct = (z) => Math.round(z * 100) + "%";
	function render() {
		card.querySelectorAll(".seg button").forEach((b) => b.classList.toggle("on", b.dataset.mode === state.mode));
		manual.hidden = state.mode !== "manual";
		range.value = Math.round(state.scale * 100);
		val.textContent = pct(state.scale);
		status.textContent = state.mode === "auto"
			? (state.applied ? `Fits the screen at ${pct(state.applied)}` : "Fitting to the screen…")
			: (state.applied ? `Showing at ${pct(state.applied)}` : "");
	}

	async function load(force) {
		if (!force && Date.now() - touched < 3000) return; // don't fight the slider
		try {
			const r = await fetch(API, { cache: "no-store" });
			if (r.ok) { state = await r.json(); render(); }
		} catch { /* offline – try again later */ }
	}

	async function save(retry = true) {
		const headers = { "Content-Type": "application/json" };
		const pin = sessionStorage.getItem("mmcPin") || sessionStorage.getItem("mmss-pin");
		if (pin) headers["X-MMC-PIN"] = pin;
		const r = await fetch(API, { method: "PUT", headers, body: JSON.stringify({ mode: state.mode, scale: state.scale }) });
		if (r.status === 401 && retry) {
			const p = prompt("Enter the settings PIN");
			if (p === null) return load(true);
			sessionStorage.setItem("mmss-pin", p);
			return save(false);
		}
		if (!r.ok) { status.textContent = "Couldn't save – " + ((await r.json().catch(() => ({}))).error || r.status); return; }
		setTimeout(load, 1200); // let the TV redraw, then show the size it used
	}
	const saveSoon = () => { touched = Date.now(); clearTimeout(sendTimer); sendTimer = setTimeout(save, 250); };

	card.querySelectorAll(".seg button").forEach((b) => b.onclick = () => {
		state.mode = b.dataset.mode;
		if (state.mode === "manual" && state.applied) state.scale = state.applied; // start from what's showing
		state.applied = null; render(); save();
	});
	range.oninput = () => { state.scale = range.value / 100; val.textContent = pct(state.scale); saveSoon(); };
	card.querySelectorAll("[data-d]").forEach((b) => b.onclick = () => {
		state.scale = Math.min(3, Math.max(0.5, Math.round((state.scale + Number(b.dataset.d)) * 100) / 100));
		render(); saveSoon();
	});

	render(); load(true);
	pollTimer = setInterval(() => { if (!document.hidden) load(); }, 5000);
})();

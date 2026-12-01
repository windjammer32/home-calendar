/* MMM-HomeGate – server side: the front door for other devices.
 *
 * MagicMirror² listens on 127.0.0.1 only (config.js: address "127.0.0.1", port 8081). This helper
 * opens the public port (8080, or MMC_PUBLIC_PORT) on every network interface and passes requests
 * through to it:
 *   - the TV on the Pi itself (127.0.0.1 / ::1): straight through, no PIN, as before;
 *   - /mmc/... (the settings pages): straight through; their API checks the PIN itself;
 *   - everything else (the calendar page, its scripts and its live-update socket): only with a
 *     viewing session, which /mmc/login issues after the PIN is entered. No PIN set = open.
 * Every request it passes on carries X-HC-Client: <device address>, which the PIN lockout uses.
 * A header with that name from the outside is always replaced, so a device can't pretend to be the TV.
 */
const NodeHelper = require("node_helper");
const http = require("http");
const net = require("net");
const fs = require("fs");
const path = require("path");
const PIN = require("../MMM-MultiCalendar/pin");

const PUBLIC_PORT = Number(process.env.MMC_PUBLIC_PORT) || 8080;
const COOKIE = "hc_view";
const LOGIN_HTML = path.join(__dirname, "public", "login.html");
const SECURITY_HEADERS = {
	"Content-Security-Policy": "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; form-action 'self'",
	"X-Frame-Options": "DENY",
	"X-Content-Type-Options": "nosniff",
	"Referrer-Policy": "no-referrer",
	"Cache-Control": "no-store"
};

const LOOPBACK = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
const isLocal = (sock) => LOOPBACK.has(sock.remoteAddress);
const clientId = (sock) => String(sock.remoteAddress || "unknown").replace(/^::ffff:/, "");

function cookieValue(header, name) {
	for (const part of String(header || "").split(";")) {
		const i = part.indexOf("=");
		if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
	}
	return "";
}

/* MagicMirror² serves its modules/ folder as plain files, and the calendar's data/ folder (calendar
 * links, saved passwords, the PIN hash) lives inside it. Never hand that out, to anyone, PIN or not;
 * the same for hidden files. Checked on the decoded, normalised path so %2e%2e tricks don't help. */
function forbiddenPath(raw) {
	let p;
	try { p = path.posix.normalize(decodeURIComponent(raw)); } catch { return true; }
	return /^\/modules\/[^/]+\/data(\/|$)/i.test(p) || /(^|\/)\.[^/]/.test(p) || p.includes("\\") || p.includes("\0");
}

function send(res, status, body, type = "text/plain; charset=utf-8", extra = {}) {
	res.writeHead(status, { ...SECURITY_HEADERS, "Content-Type": type, "Content-Length": Buffer.byteLength(body), ...extra });
	res.end(body);
}

function readJson(req, limit = 2048) {
	return new Promise((resolve) => {
		let size = 0;
		const chunks = [];
		req.on("data", (c) => {
			size += c.length;
			if (size > limit) { req.destroy(); resolve(null); } else chunks.push(c);
		});
		req.on("end", () => {
			try { resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}")); } catch { resolve(null); }
		});
		req.on("error", () => resolve(null));
	});
}

module.exports = NodeHelper.create({
	start() {
		this.internalPort = (global.config && global.config.port) || 8081;
		if (this.internalPort === PUBLIC_PORT) {
			console.error(`[MMM-HomeGate] config.js still has port ${PUBLIC_PORT}: set address "127.0.0.1" and `
				+ "port 8081 (see the 2.2.0 config.js). The calendar is NOT protected by the PIN until then.");
			return;
		}
		this.server = http.createServer((req, res) => this.handle(req, res));
		this.server.on("upgrade", (req, sock, head) => this.upgrade(req, sock, head));
		this.server.headersTimeout = 20000;
		this.server.requestTimeout = 60000;
		this.server.listen(PUBLIC_PORT, "0.0.0.0", () =>
			console.log(`[MMM-HomeGate] ready – port ${PUBLIC_PORT} for other devices; the calendar needs the PIN there`));
		this.server.on("error", (e) => console.error(`[MMM-HomeGate] cannot open port ${PUBLIC_PORT}: ${e.message}`));
	},

	stop() {
		if (this.server) this.server.close();
	},

	allowedToView(req) {
		if (isLocal(req.socket) || !PIN.pinRecord()) return true;
		return PIN.sessionValid(cookieValue(req.headers.cookie, COOKIE));
	},

	async handle(req, res) {
		const url = new URL(req.url, "http://gate");
		const p = url.pathname;
		const client = isLocal(req.socket) ? "local" : clientId(req.socket);
		if (forbiddenPath(p)) return send(res, 404, "Not found");

		if (p === "/mmc/login" && (req.method === "GET" || req.method === "HEAD")) {
			return send(res, 200, fs.readFileSync(LOGIN_HTML, "utf8"), "text/html; charset=utf-8");
		}
		if (p === "/mmc/login" && req.method === "POST") return this.login(req, res, client);
		if (p === "/mmc/logout" && req.method === "POST") {
			PIN.endSession(cookieValue(req.headers.cookie, COOKIE));
			return send(res, 200, "{\"ok\":true}", "application/json",
				{ "Set-Cookie": `${COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0` });
		}
		if (p === "/mmc/view-status") {
			return send(res, 200, JSON.stringify({ pinSet: !!PIN.pinRecord(), viewing: this.allowedToView(req) }), "application/json");
		}

		const open = p === "/mmc" || p.startsWith("/mmc/");
		if (!open && !this.allowedToView(req)) {
			if ((req.method === "GET" || req.method === "HEAD") && (p === "/" || p === "/index.html")) {
				return send(res, 302, "", "text/plain", { Location: "/mmc/login" });
			}
			return send(res, 401, "Enter the PIN at /mmc/login to view the calendar.");
		}
		this.proxy(req, res, client);
	},

	async login(req, res, client) {
		const body = await readJson(req);
		if (!body || typeof body.pin !== "string") return send(res, 400, "{\"error\":\"Send the PIN as JSON\"}", "application/json");
		if (!PIN.pinRecord()) return send(res, 200, "{\"ok\":true,\"pinSet\":false}", "application/json");
		const r = PIN.attempt(client, body.pin.trim());
		if (r.ok) {
			const s = PIN.newSession();
			return send(res, 200, "{\"ok\":true}", "application/json",
				{ "Set-Cookie": `${COOKIE}=${s.token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${s.maxAge}` });
		}
		if (r.locked) {
			const secs = Math.ceil(r.locked / 1000);
			return send(res, 429, JSON.stringify({ error: PIN.lockedMessage(r.locked), retryAfter: secs }), "application/json",
				{ "Retry-After": String(secs) });
		}
		setTimeout(() => send(res, 401, JSON.stringify({ error: "Wrong PIN", left: r.left }), "application/json"), 800);
	},

	headersFor(req, client) {
		const h = { ...req.headers };
		delete h["x-hc-client"];
		if (client !== "local") h["x-hc-client"] = client;
		return h;
	},

	proxy(req, res, client) {
		const up = http.request({
			host: "127.0.0.1", port: this.internalPort, method: req.method, path: req.url,
			headers: this.headersFor(req, client)
		}, (r) => {
			res.writeHead(r.statusCode, r.statusMessage, r.headers);
			r.pipe(res);
		});
		up.on("error", () => {
			if (!res.headersSent) send(res, 502, "Home Calendar is starting up. Try again in a minute.");
			else res.destroy();
		});
		req.pipe(up);
	},

	upgrade(req, sock, head) {
		const client = isLocal(sock) ? "local" : clientId(sock);
		const p = new URL(req.url, "http://gate").pathname;
		if (forbiddenPath(p)) { sock.end("HTTP/1.1 404 Not Found\r\nConnection: close\r\nContent-Length: 0\r\n\r\n"); return; }
		const open = p === "/mmc" || p.startsWith("/mmc/");
		if (!open && !this.allowedToView(req)) {
			sock.end("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
			return;
		}
		const up = net.connect(this.internalPort, "127.0.0.1", () => {
			const h = this.headersFor(req, client);
			let raw = `${req.method} ${req.url} HTTP/${req.httpVersion}\r\n`;
			for (const [k, v] of Object.entries(h)) {
				for (const val of Array.isArray(v) ? v : [v]) raw += `${k}: ${val}\r\n`;
			}
			up.write(raw + "\r\n");
			if (head && head.length) up.write(head);
			sock.pipe(up).pipe(sock);
		});
		const close = () => { sock.destroy(); up.destroy(); };
		up.on("error", close);
		sock.on("error", close);
	}
});

/* Settings PIN, shared by the Home Calendar modules (MMM-MultiCalendar, MMM-ScreenSize, MMM-HomeInfo,
 * MMM-HomeGate). The PIN is stored only as a scrypt hash {salt, hash} in data/settings.json.
 *
 * - Settings requests send the PIN in the X-MMC-PIN header.
 * - Viewing the calendar from another device uses a session cookie issued after the PIN is entered
 *   (MMM-HomeGate). The TV on the Pi itself never needs the PIN.
 * - Wrong PINs: 3 from one device lock that device out for 15 minutes. 10 from all devices
 *   together within 15 minutes lock everyone out for 15 minutes, so changing address doesn't help.
 * - No PIN set = everything is allowed (first-time setup).
 */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const DATA_DIR = process.env.MMC_DATA_DIR || path.join(__dirname, "data");
const SET_FILE = path.join(DATA_DIR, "settings.json");
const SESSION_FILE = path.join(DATA_DIR, "view-sessions.json");

const DEVICE_LIMIT = 3;
const GLOBAL_LIMIT = 10;
const LOCK_MS = 15 * 60 * 1000;
const SESSION_MS = 30 * 24 * 3600 * 1000;
const MAX_SESSIONS = 50;

function hashPin(pin, salt = crypto.randomBytes(16).toString("hex")) {
	return { salt, hash: crypto.scryptSync(String(pin), salt, 32).toString("hex") };
}

function pinRecord() {
	try {
		const p = JSON.parse(fs.readFileSync(SET_FILE, "utf8")).pin;
		return p && p.salt && p.hash ? p : null;
	} catch {
		return null;
	}
}

function pinMatches(pin, rec = pinRecord()) {
	if (!rec) return true;
	const a = Buffer.from(hashPin(String(pin), rec.salt).hash, "hex");
	const b = Buffer.from(rec.hash, "hex");
	return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/* ---- who is asking -------------------------------------------------------------------------
 * MagicMirror listens on 127.0.0.1 only; other devices reach it through MMM-HomeGate, which
 * replaces any X-HC-Client header with the device's real address. No header = the Pi itself. */
function clientOf(req) {
	return req.get("X-HC-Client") || "local";
}

/* ---- lockout -------------------------------------------------------------------------------- */
const devices = new Map();   // client -> { fails, lockedUntil }
let globalFails = [];        // timestamps of wrong PINs from any device
let globalLockedUntil = 0;

function lockedFor(client, now = Date.now()) {
	const d = devices.get(client);
	const until = Math.max(d && d.lockedUntil > now ? d.lockedUntil : 0, globalLockedUntil > now ? globalLockedUntil : 0);
	return until ? until - now : 0;
}

function recordFailure(client, now = Date.now()) {
	const d = devices.get(client) || { fails: 0, lockedUntil: 0 };
	d.fails += 1;
	if (d.fails >= DEVICE_LIMIT) {
		d.fails = 0;
		d.lockedUntil = now + LOCK_MS;
	}
	devices.set(client, d);
	globalFails = globalFails.filter((t) => now - t < LOCK_MS);
	globalFails.push(now);
	if (globalFails.length >= GLOBAL_LIMIT) {
		globalLockedUntil = now + LOCK_MS;
		globalFails = [];
	}
	if (devices.size > 1000) devices.clear();   // never grows without bound
}

/** Check a PIN for a client. Returns {ok:true} | {ok:false, locked:ms} | {ok:false, wrong:true, left:n}. */
function attempt(client, pin, now = Date.now()) {
	const rec = pinRecord();
	if (!rec) return { ok: true };
	const wait = lockedFor(client, now);
	if (wait) return { ok: false, locked: wait };
	if (pinMatches(pin, rec)) {
		devices.delete(client);
		return { ok: true };
	}
	recordFailure(client, now);
	const after = lockedFor(client, now);
	if (after) return { ok: false, locked: after };
	return { ok: false, wrong: true, left: DEVICE_LIMIT - devices.get(client).fails };
}

function lockedMessage(ms) {
	const min = Math.max(1, Math.ceil(ms / 60000));
	return `Too many wrong PINs. Try again in ${min} minute${min === 1 ? "" : "s"}.`;
}

function locked(res, ms) {
	res.set("Retry-After", String(Math.ceil(ms / 1000)));
	return res.status(429).json({ error: lockedMessage(ms), retryAfter: Math.ceil(ms / 1000) });
}

// Express middleware for settings requests. A missing PIN is not counted as a wrong guess
// (the page asks without one first, to see whether a PIN is set).
function guard(req, res, next) {
	if (!pinRecord()) return next();
	const client = clientOf(req);
	const given = String(req.get("X-MMC-PIN") || "");
	if (!given) {
		const wait = lockedFor(client);
		if (wait) return locked(res, wait);
		return res.status(401).json({ error: "PIN required" });
	}
	const r = attempt(client, given);
	if (r.ok) return next();
	if (r.locked) return locked(res, r.locked);
	setTimeout(() => res.status(401).json({ error: "Wrong PIN", left: r.left }), 800);
}

/* ---- viewing sessions (cookie for other devices; MMM-HomeGate) ------------------------------ */
function readSessions() {
	try {
		const s = JSON.parse(fs.readFileSync(SESSION_FILE, "utf8"));
		return Array.isArray(s) ? s : [];
	} catch {
		return [];
	}
}

function writeSessions(list) {
	const tmp = `${SESSION_FILE}.${process.pid}.tmp`;
	fs.writeFileSync(tmp, JSON.stringify(list), { mode: 0o600 });
	fs.renameSync(tmp, SESSION_FILE);
}

const sha = (t) => crypto.createHash("sha256").update(String(t)).digest("hex");

function newSession(now = Date.now()) {
	const token = crypto.randomBytes(32).toString("base64url");
	const list = readSessions().filter((s) => s.expires > now);
	list.push({ id: sha(token), expires: now + SESSION_MS });
	writeSessions(list.slice(-MAX_SESSIONS));
	return { token, maxAge: Math.floor(SESSION_MS / 1000) };
}

function sessionValid(token, now = Date.now()) {
	if (!token) return false;
	const id = Buffer.from(sha(token), "hex");
	return readSessions().some((s) => {
		const b = Buffer.from(String(s.id), "hex");
		return s.expires > now && b.length === id.length && crypto.timingSafeEqual(b, id);
	});
}

function endSession(token) {
	if (!token) return;
	const id = sha(token);
	writeSessions(readSessions().filter((s) => s.id !== id));
}

function endAllSessions() {
	writeSessions([]);
}

// test hook: forget lockout state
function _resetLockout() {
	devices.clear();
	globalFails = [];
	globalLockedUntil = 0;
}

module.exports = {
	DATA_DIR, SET_FILE, DEVICE_LIMIT, GLOBAL_LIMIT, LOCK_MS,
	hashPin, pinRecord, pinMatches, clientOf, attempt, lockedFor, lockedMessage, guard,
	newSession, sessionValid, endSession, endAllSessions, _resetLockout,
	checkPin: (req) => pinMatches(String(req.get("X-MMC-PIN") || ""))   // kept for older callers
};

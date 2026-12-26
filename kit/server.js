// What every room server needs around its own rules: nothing a browser sends may stop the server, players whose wifi
// vanished are noticed, a flood is cut off, and /health says which kit is running. (CommonJS, zero dependencies.)
const { createHash } = require('crypto');
const fs = require('fs');
const path = require('path');

const TOO_FAST_CLOSE_CODE = 4008;
const MAX_WAITING_BYTES = 8 * 1024 * 1024;   // unsent data for one player; the machines have 256 MB for everybody

// The fingerprint of this folder, worked out from the files that are really here.
function kitVersion(dir = __dirname) {
  const h = createHash('sha256');
  for (const f of fs.readdirSync(dir).sort()) h.update(f + '\0').update(fs.readFileSync(path.join(dir, f))).update('\0');
  return h.digest('hex').slice(0, 12);
}
const KIT = kitVersion();

// The body of /health. `players` (people connected now) is how the deploy script knows whether somebody is playing.
const health = (players, more = {}) => ({ ok: true, players, kit: KIT, commit: process.env.COMMIT || null, ...more });

// The ?query of a request. An address that is not one (a scanner asking for "//") gives an empty query instead of an
// exception, which would stop the server.
function queryOf(req) {
  try { return new URL(req.url || '/', 'http://x').searchParams; } catch { return new URLSearchParams(); }
}

// Send an object (or ready-made JSON text). A player who stopped reading is cut off before they fill the memory.
function send(ws, msg) {
  if (!ws || ws.readyState !== 1) return;
  if (ws.bufferedAmount > MAX_WAITING_BYTES) return ws.terminate();
  ws.send(typeof msg === 'string' ? msg : JSON.stringify(msg));
}

// At most `max` people at once on one machine: the next one is refused (HTTP 400) before a socket exists.
function limitSockets(wss, max = 400) {
  const allowed = wss.shouldHandle.bind(wss);
  wss.shouldHandle = (req) => wss.clients.size < max && allowed(req);
}

// Call once per WebSocketServer, BEFORE its own 'connection' handler: a socket error without a listener (one message
// that is too big is enough) stops the whole server, also on a socket that is being refused.
function protect(wss, { beatMs = 15000, max } = {}) {
  limitSockets(wss, max);
  wss.on('connection', (ws) => {
    ws.isAlive = true;
    ws.on('pong', () => { ws.isAlive = true; });
    ws.on('error', () => {});   // 'close' follows
  });
  const beat = setInterval(() => {
    for (const ws of wss.clients) {
      if (ws.isAlive === false) { ws.terminate(); continue; }
      ws.isAlive = false;
      try { ws.ping(); } catch { /* closing */ }
    }
  }, beatMs);
  beat.unref();
  wss.on('close', () => clearInterval(beat));
}

// The messages of one player. onMessage gets objects only; what is not JSON is ignored and a mistake in a handler costs that
// message, not everybody's game. Over `perSec` messages in a second the player is closed with 4008: set it far above what
// the game sends, because a hiccup in the network delivers a few seconds' worth at once.
function listen(ws, { perSec = 1000 } = {}, onMessage) {
  let since = Date.now(), n = 0, cut = false;
  ws.on('message', (raw) => {
    if (cut) return;
    const now = Date.now();
    if (now - since >= 1000) { since = now; n = 0; }
    if (++n > perSec) { cut = true; return ws.close(TOO_FAST_CLOSE_CODE, 'too fast'); }
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m !== 'object') return;
    try { onMessage(m); } catch (e) { console.error('message ignored:', e.message); }
  });
}

module.exports = { health, queryOf, send, protect, limitSockets, listen, kitVersion, KIT, TOO_FAST_CLOSE_CODE };

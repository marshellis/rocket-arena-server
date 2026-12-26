// Pretend players, for a server's tests and for its live check. Needs the server's own `ws` package.
const { createHmac } = require('crypto');
const { spawn } = require('child_process');
const net = require('net');
const path = require('path');
const assert = require('assert/strict');

const SECRET = 'test-secret-not-real';
const ROOT = path.join(__dirname, '..');
const nowSec = () => Math.floor(Date.now() / 1000);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const WS = () => require(require.resolve('ws', { paths: [ROOT] }));

// A pass like the site's (site/src/lib/family/pass.ts signPass).
function pass(room, u, over = {}, secret = SECRET) {
  const body = Buffer.from(JSON.stringify({ u, a: '', c: '', room, exp: nowSec() + 60, lb: true, ...over })).toString('base64url');
  return `${body}.${createHmac('sha256', secret).update(body).digest('base64url')}`;
}
// Every pass that must NOT give the name in it.
const badPasses = (room, u = 'Mallory') => ({
  forged: pass(room, u, {}, 'another-secret'),
  tampered: pass(room, u).slice(0, -2) + 'xx',
  'for another room': pass('some-other-room', u),
  expired: pass(room, u, { exp: nowSec() - 5 }),
  garbage: 'not.a.pass',
});

// One player. got = every message so far; next(test) waits for (and takes) the first message that fits.
async function player(url, { query = {}, origin } = {}) {
  const u = new URL(url);
  for (const [k, v] of Object.entries(query)) if (v !== undefined) u.searchParams.set(k, v);
  const ws = new (WS())(u.href, { origin });
  const p = { ws, got: [], code: null, say: (m) => ws.send(typeof m === 'string' ? m : JSON.stringify(m)) };
  const inbox = [];
  ws.on('message', (raw) => { const m = JSON.parse(raw); p.got.push(m); inbox.push(m); });
  ws.on('close', (code) => { p.code = code; });
  p.next = async (test, ms = 8000) => {
    for (const end = Date.now() + ms; ;) {
      const i = inbox.findIndex(test);
      if (i >= 0) return inbox.splice(i, 1)[0];
      if (Date.now() > end) throw new Error(`no message for ${test} in ${ms} ms; got ${JSON.stringify(p.got.slice(-4)).slice(0, 400)}`);
      await sleep(10);
    }
  };
  p.closed = async (ms = 8000) => { for (const end = Date.now() + ms; p.code === null;) { if (Date.now() > end) throw new Error('still open'); await sleep(10); } return p.code; };
  await new Promise((ok, no) => { ws.on('open', ok); ws.on('error', no); });
  return p;
}

const freePort = () => new Promise((ok) => { const s = net.createServer().listen(0, () => { const { port } = s.address(); s.close(() => ok(port)); }); });

// Start the real server as its own process, the way Fly does, with the test secret. A crash shows up as `dead()`.
async function start(env = {}, cmd = ['node', 'server.js']) {
  const port = await freePort();
  const child = spawn(cmd[0], cmd.slice(1), { cwd: ROOT, env: { ...process.env, GAME_PASS_SECRET: SECRET, GAME_PASS_REQUIRED: '', ...env, PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'] });
  const s = { port, url: `ws://127.0.0.1:${port}/`, out: '', dead: () => child.exitCode !== null, stop: () => child.kill('SIGKILL') };
  for (const o of [child.stdout, child.stderr]) o.on('data', (d) => { s.out += d; });
  s.health = async () => (await fetch(`http://127.0.0.1:${port}/health`)).json();
  for (let i = 0; i < 200; i++) { if (s.dead()) throw new Error('the server stopped:\n' + s.out); try { await s.health(); return s; } catch { await sleep(50); } }
  throw new Error('the server did not start:\n' + s.out);
}

// What a broken page, a scanner or a nasty one sends. The server must still be up afterwards, with nobody left in it.
// opts.query makes the player one that is let in; opts.tooBig is a size over the server's limit.
async function abuse(server, { query, tooBig, flood = 3000, origin } = {}) {
  await new Promise((done) => {   // an address that is not one
    const s = net.connect(server.port, '127.0.0.1', () => s.write('GET // HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n'));
    s.on('error', () => {}); s.on('close', done); setTimeout(() => s.destroy(), 200);
  });
  const odd = await player(server.url, { query, origin });
  for (const m of ['null', '[]', '3', '"x"', '{', '{}', '{"type":null}', '{"t":{}}', '{"type":"join","hex":{},"shape":[]}']) odd.say(m);
  odd.ws.send(Buffer.from([0, 255, 1]));
  await sleep(150);
  assert.ok(!server.dead(), 'odd messages stopped the server:\n' + server.out);
  odd.ws.close();
  const big = await player(server.url, { query, origin });
  big.say(JSON.stringify({ type: 'x', t: 'x', d: 'x'.repeat(tooBig) }));
  assert.equal(await big.closed(), 1009, 'a message that is too big ends that player');
  const fast = await player(server.url, { query, origin });
  for (let i = 0; i < flood && fast.ws.readyState === 1; i++) fast.say('{"type":"flood","t":"flood"}');
  assert.equal(await fast.closed(), 4008, 'a flood ends that player');
  await sleep(150);
  assert.ok(!server.dead(), 'the server stopped:\n' + server.out);
  const h = await server.health();
  assert.equal(h.ok, true);
  assert.equal(h.players, 0, 'nobody is left behind');
}

// The tests every server must pass, whatever its game (node:test). In the server's own test file:
//   standardTests({ room, guest: /^Player \d+$/, flow, hello: async (p) => <the name the server gives this player>, tooBig })
// room: the name in the pass. flow(url): an old page's whole visit, see flow.js. cmd: how to start the server.
// A server that is not plain ws gives enter(url, pass) -> { name, saw(type), renew(pass), closed(), leave() } instead of hello.
function standardTests({ room, guest, flow, hello, enter, query = {}, origin, tooBig, env = {}, cmd }) {
  const { test, after } = require('node:test');
  const running = [];
  const up = async (more) => { const s = await start({ ...env, ...more }, cmd); running.push(s); return s; };
  after(() => running.forEach((s) => s.stop()));
  enter ??= async (url, token) => {
    const p = await player(url, { query: { ...query, pass: token }, origin });
    return { name: await hello(p), saw: (type) => p.next((m) => m.type === type), renew: (t) => p.say({ type: 'renew', pass: t }), closed: p.closed, leave: () => p.ws.close() };
  };
  test('a page that is out today still works: the whole visit of two players', async () => {
    const s = await up(); await flow(s.url); await sleep(300);
    assert.equal((await s.health()).players, 0, 'nobody is left behind');
  });
  test('a pass gives its name; a forged, tampered, expired or foreign one, or none, is a guest', async () => {
    const s = await up();
    assert.equal((await enter(s.url, pass(room, 'zoe'))).name.toLowerCase(), 'zoe');
    for (const [why, bad] of Object.entries({ ...badPasses(room), none: undefined })) {
      const p = await enter(s.url, bad); assert.match(p.name, guest, why); p.leave();
    }
  });
  test('time up: timeup, then 4003. A fresh pass of the same player goes on; another player\'s does not', async () => {
    const s = await up(), soon = () => ({ exp: nowSec() + 3 }), exp = nowSec() + 60;
    const [out, on, cheat] = await Promise.all(['cy', 'ann', 'bo'].map((u) => enter(s.url, pass(room, u, soon()))));
    on.renew(pass(room, 'ann', { exp })); cheat.renew(pass(room, 'eve', { exp })); cheat.renew(pass('some-other-room', 'bo', { exp }));
    await on.saw('renewed'); await out.saw('timeup');
    assert.equal(await out.closed(), 4003); assert.equal(await cheat.closed(), 4003);
    await sleep(500); assert.equal((await s.health()).players, 1); on.leave();
  });
  if (tooBig) test('nothing a browser sends stops the server', async () => abuse(await up(), { query, origin, tooBig }));
}

// `node flow.js wss://<app>.fly.dev/` plays a server's flow against the live server: the last step of every deploy.
async function live(flow) {
  const url = process.argv[2];
  if (!url) { console.error('usage: node flow.js wss://<app>.fly.dev/'); process.exit(2); }
  const late = setTimeout(() => { console.error('live check: no end after 90 s'); process.exit(1); }, 90000);
  try { await flow(url); console.log('live check passed:', url); } catch (e) { console.error('live check FAILED:', e.message); process.exit(1); }
  clearTimeout(late);
  process.exit(0);
}

module.exports = { standardTests, live, SECRET, pass, badPasses, player, start, abuse, sleep, nowSec, assert };

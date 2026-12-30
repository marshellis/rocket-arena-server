// Rooms for the arcade's games (rooms.js): who gets in, who is called what, and what may be said.
const { test, before, after } = require('node:test');
const { player, start, pass, assert, SECRET, sleep } = require('./kit/try');
const { createRooms, PASS_ROOM } = require('./rooms');
const origin = 'https://games.marshellis.com', GAME = { g: 'made-0123456789ab', v: 'abc1' };
let s; before(async () => { s = await start({ GAME_PASS_SECRET: SECRET }); }); after(() => s.stop());
const go = (query, o = origin) => player(s.url + 'room', { query, origin: o });
const make = async (more = {}) => { const p = await go({ ...GAME, max: 4, ...more }), i = await p.next((m) => m.k === 'in'); return { p, code: i.code, i }; };
const join = async (code, more = {}) => { const p = await go({ ...GAME, code, ...more }), i = await p.next((m) => m.k === 'in' || m.k === 'no'); return { p, i, why: i.why }; };
const started = async () => { const a = await make(), b = await join(a.code), c = await join(a.code); a.p.say({ k: 'go' }); for (const x of [a, b, c]) await x.p.next((m) => m.k === 'go'); return [a.p, b.p, c.p]; };

test('a name comes from the pass; a guest gets a number, whatever is asked for', async () => {
  const a = await make({ pass: pass(PASS_ROOM, 'brave-fox'), name: 'Typed' }), b = await join(a.code, { name: 'Typed' }), c = await join(a.code, { pass: pass('rocket-arena', 'thief') });
  assert.match(a.code, /^[A-Z2-9]{5}$/); assert.deepEqual([a.i.n, b.i.n, c.i.n, c.i.host], [1, 2, 3, 1]);
  assert.equal(c.i.players[0].name, 'brave-fox'); for (const p of c.i.players.slice(1)) assert.match(p.name, /^Player \d+$/);   // a pass for another room is no pass here
});
test('a wrong code, another game, another version, a full room and one that has started', async () => {
  const a = await make({ max: 2 }); assert.equal((await join('AAAAA')).why, 'no-room'); assert.equal((await join(a.code, { g: 'other' })).why, 'no-room'); assert.equal((await join(a.code, { v: 'abc2' })).why, 'other-version');
  await join(a.code); const full = await join(a.code); assert.equal(full.why, 'full'); assert.equal(await full.p.closed(), 4000);
  const b = await make(); await join(b.code); b.p.say({ k: 'go' }); await b.p.next((m) => m.k === 'go'); assert.equal((await join(b.code)).why, 'started');
  for (const bad of [{ max: 1 }, { max: 9 }, { max: 'x' }, { g: '../x' }, { v: '' }]) { const p = await go({ ...GAME, max: 2, ...bad }); assert.equal((await p.next((m) => m.k === 'no')).why, 'invalid'); }
});
test('only the host starts it, and not alone; nothing is passed on before that', async () => {
  const a = await make(); a.p.say({ k: 'go' }); const b = await join(a.code); b.p.say({ k: 'go' }); b.p.say({ k: 'm', d: 1 }); await sleep(150);
  assert.ok(![...a.p.got, ...b.p.got].some((m) => m.k === 'go' || m.k === 'm')); a.p.say({ k: 'go' }); await b.p.next((m) => m.k === 'go');
});
test('to everybody, or to one; no long text, nothing big', async () => {
  const [a, b, c] = await started(); a.say({ k: 'm', d: [1, 'jump'] }); for (const p of [b, c]) assert.deepEqual(await p.next((m) => m.k === 'm'), { k: 'm', from: 1, d: [1, 'jump'] });
  a.say({ k: 'm', d: { t: 'this is a whole sentence to somebody' } }); a.say({ k: 'm', d: { ['a key that is a whole sentence']: 1 } }); a.say({ k: 'm', d: Array(3000).fill(1) }); a.say({ k: 'm', d: 2, to: 3 }); a.say({ k: 'm', d: 3 });
  assert.equal((await b.next((m) => m.k === 'm')).d, 3); assert.deepEqual([(await c.next((m) => m.k === 'm')).d, (await c.next((m) => m.k === 'm')).d], [2, 3]);
});
test('when the host leaves, the next one is; the last one out closes it', async () => {
  const [a, b, c] = await started(); a.ws.close(); await b.next((m) => m.k === 'players' && m.host === 2); b.ws.close(); await c.next((m) => m.k === 'players' && m.players.length === 1 && m.host === 3);
});
test('too fast is dropped, much too fast is out; play time that is over ends it', async () => {
  const [a, b] = await started(); for (let i = 0; i < 200; i++) a.say({ k: 'm', d: i }); await sleep(200); const n = b.got.filter((m) => m.k === 'm').length; assert.ok(n >= 35 && n <= 80, String(n));
  for (let i = 0; i < 900; i++) if (a.ws.readyState === 1) a.say({ k: 'm', d: i }); assert.equal(await a.closed(), 4008);
  const t = await make({ pass: pass(PASS_ROOM, 'brave-fox', { exp: Math.floor(Date.now() / 1000) + 1 }) }); assert.equal(await t.p.closed(), 4003);
});
test('only the site\'s own page gets in, not the origin games are served from', async () => {
  for (const o of ['https://play.marshellis.com', 'null', 'https://example.com', '']) assert.equal(await (await go({ ...GAME, max: 2 }, o)).closed(), 4003, String(o));
});
test('a room nobody starts is closed', () => {
  let now = 1e12; const sent = [], r = createRooms({ now: () => now, env: {} }), ws = { readyState: 1, bufferedAmount: 0, on() {}, send: (t) => sent.push(JSON.parse(t)), close() {} };
  r.connection(ws, { url: '/room?g=x&v=1&max=2', headers: { origin } }); assert.equal(r.rooms(), 1); r.sweep(); assert.equal(r.rooms(), 1); now += 31 * 60e3; r.sweep(); assert.equal(r.rooms(), 0); assert.equal(sent.at(-1).why, 'too-long');
});

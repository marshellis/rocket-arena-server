// What the published pages do, played by pretend players: a Rocket Arena match, and two friends on the relay (/peer).
// Part of the tests, and played against the live server after every deploy: node flow.js wss://rocket-arena-server.fly.dev/
const { player, live, assert } = require('./kit/try');

async function flow(url) {
  // the relay first: ids of our own, so nobody else is in it
  const peer = new URL('/peer', url).href, origin = 'https://play.marshellis.com', id = 'netrally-v1-CHECK' + Math.random().toString(36).slice(2, 8);
  const h = await player(peer, { query: { id }, origin }), j = await player(peer, { origin });
  assert.equal((await h.next((m) => m.k === 'open')).id, id); await j.next((m) => m.k === 'open');
  j.say({ k: 'call', to: id, ref: 1 });
  const { c } = await h.next((m) => m.k === 'call'); assert.equal((await j.next((m) => m.k === 'link')).c, c);
  j.say({ k: 'd', c, p: { hi: 1 } }); assert.deepEqual((await h.next((m) => m.k === 'd')).p, { hi: 1 });
  h.say({ k: 'd', c, p: 'yo' }); assert.equal((await j.next((m) => m.k === 'd')).p, 'yo');
  j.ws.close(); await h.next((m) => m.k === 'bye'); h.ws.close();
  assert.equal(await (await player(peer, { origin: 'https://example.com' })).closed(), 4003, 'another website is refused');

  // mg.playTogether(): a room of our own, joined by its code
  const room = new URL('/room', url).href, page = 'https://games.marshellis.com', game = { g: 'check-flow', v: '1' };
  const one = await player(room, { query: { ...game, max: '3' }, origin: page }), { code } = await one.next((m) => m.k === 'in');
  const two = await player(room, { query: { ...game, code }, origin: page }); assert.equal((await two.next((m) => m.k === 'in')).n, 2); await one.next((m) => m.k === 'players');
  one.say({ k: 'go' }); assert.equal((await two.next((m) => m.k === 'go')).players.length, 2); await one.next((m) => m.k === 'go');
  two.say({ k: 'm', d: { x: 1, w: 'jump' } }); assert.deepEqual(await one.next((m) => m.k === 'm'), { k: 'm', from: 2, d: { x: 1, w: 'jump' } });
  two.ws.close(); assert.equal((await one.next((m) => m.k === 'players')).players.length, 1); one.ws.close();

  const a = await player(url), b = await player(url);
  for (const p of [a, b]) assert.equal((await p.next((m) => m.t === 'hello')).verified, false);
  a.say({ t: 'queue', name: 'Typed', car: 'neon' }); await a.next((m) => m.t === 'queued');
  b.say({ t: 'queue', name: 'Typed', car: 'tank', ver: 2 });
  const [ma, mb] = await Promise.all([a, b].map((p) => p.next((m) => m.t === 'matched')));
  assert.deepEqual([ma.role, ma.opp.car, mb.role], ['host', 'tank', 'guest']); assert.match(mb.opp.name, /^PLAYER \d+$/);
  a.say({ t: 'vote', map: 'frost' }); await b.next((m) => m.t === 'voted'); b.say({ t: 'vote', map: 'frost' });
  for (const p of [a, b]) { assert.equal((await p.next((m) => m.t === 'map')).id, 'frost'); await p.next((m) => m.t === 'start'); }
  a.say({ t: 'snap', s: { x: 1 } }); assert.equal((await b.next((m) => m.t === 'snap')).s.x, 1);
  b.say({ t: 'in', i: [1] }); assert.deepEqual((await a.next((m) => m.t === 'in')).i, [1]);
  b.ws.close(); await a.next((m) => m.t === 'opp_left'); a.ws.close(); await a.closed();
}

module.exports = { flow };
if (require.main === module) live(flow);

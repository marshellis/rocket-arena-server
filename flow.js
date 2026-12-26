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

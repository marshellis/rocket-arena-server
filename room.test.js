// The tests every room server has. The game's own rules are in test.js.
const { test } = require('node:test');
const { standardTests, abuse, start } = require('./kit/try');
const { flow } = require('./flow');

// The name this player's opponent is shown.
const hello = async (p) => {
  const { player } = require('./kit/try');
  const o = await player(p.ws.url.split('?')[0]);
  p.say({ t: 'queue', name: 'Typed' }); await p.next((m) => m.t === 'queued');
  o.say({ t: 'queue' }); const { opp } = await o.next((m) => m.t === 'matched');
  o.ws.close(); await p.next((m) => m.t === 'opp_left'); return opp.name;
};
const line = (() => { let last = Promise.resolve(); return (p) => (last = last.then(() => hello(p))); })();   // one at a time: they share the queue
standardTests({ room: 'rocket-arena', guest: /^PLAYER \d+$/, flow, tooBig: 300 * 1024, hello: line });

test('nothing sent to the relay stops the server', async () => {
  const s = await start();
  try { await abuse({ ...s, url: s.url + 'peer' }, { tooBig: 70 * 1024, origin: 'https://play.marshellis.com' }); } finally { s.stop(); }
});

test('nothing sent to a room stops the server', async () => {
  const s = await start();
  try { await abuse({ ...s, url: s.url + 'room?g=check&v=1&max=2' }, { tooBig: 20 * 1024, origin: 'https://games.marshellis.com' }); } finally { s.stop(); }
});

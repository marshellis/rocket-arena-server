// The same rules for a Colyseus room (0.15), where a player is a `client` and messages have a type of their own.
const { watchPass } = require('./pass');
const { TOO_FAST_CLOSE_CODE } = require('./server');

// watchPass() for a Colyseus client. In onJoin: this.watches.set(client.sessionId, watchClient(client, who, {...})),
// in onLeave: stop() it, and this.onMessage('renew', (client, m) => this.watches.get(client.sessionId)?.renew(m?.pass)).
// The player is sent 'timeup' and closed with 4003, or 'renewed' { exp }.
function watchClient(client, who, opts) {
  return watchPass({
    send(text) { const { type, ...rest } = JSON.parse(text); client.send(type, rest); },
    close(code) { client.leave(code); },
  }, who, opts);
}

// Close a client that sends more than perSec messages in a second (4008).
function limitClient(client, perSec = 1000) {
  let since = Date.now(), n = 0;
  client.ref.on('message', () => {
    const now = Date.now();
    if (now - since >= 1000) { since = now; n = 0; }
    if (++n === perSec + 1) client.leave(TOO_FAST_CLOSE_CODE);
  });
}

module.exports = { watchClient, limitClient };

/* Rooms for the arcade's games: mg.playTogether() in _sdk/marshellis.js, for a game from our repository and for one a family made in the
 * studio (marshellis/game-generator, docs/online-rooms.md). The PAGE around the game talks to this server, never the game, so what a stranger's
 * game can say is held in two places: the page lets through only numbers and words from the game's own list, and here no long text passes.
 * A name comes from a signed game pass; everybody else is "Player 12". Nothing is saved or logged.
 *   /room?g=<game>&v=<release>&max=4&pass=...            makes a room        /room?g=..&v=..&code=ABCDE&pass=...   joins it
 *   server -> {k:'in',code,n,max,host,players:[{n,name}]} | {k:'players',host,players} | {k:'go',host,players} | {k:'m',from,d} | {k:'no',why}
 *   client -> {k:'go'} (the host) | {k:'m',d,to?} | {k:'renew',pass}
 */
const {randomInt}=require('crypto');
const {queryOf,send}=require('./kit/server');
const {identify,watchPass}=require('./kit/pass');
const PASS_ROOM='play-together';                  // what the page asks the game pass for
const ORIGINS=/^https:\/\/games\.marshellis\.com$|^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;   // the page, never the origin games are served from
const GAME=/^[a-z0-9-]{1,60}$/,VERSION=/^[a-z0-9]{1,64}$/,LETTERS='ABCDEFGHJKLMNPQRSTUVWXYZ23456789',CODE=/^[A-HJ-NP-Z2-9]{5}$/;
const MOST=8,MAX_PEOPLE=300,PER_SEC=40,BYTES=4096,WAIT_MS=30*60e3,LONGEST_MS=3*3600e3;
const LONG_TEXT=/"(?:[^"\\]|\\.){25,}"/;         // the page's words have at most 24 letters

function createRooms({now=Date.now,env=process.env}={}){
  const rooms=new Map();let people=0,guests=0;
  const list=r=>({host:Math.min(...r.in.keys()),players:[...r.in].map(([n,p])=>({n,name:p.name}))});
  const all=(r,m)=>{const text=JSON.stringify(m);for(const p of r.in.values())send(p.ws,text);};
  const refuse=(ws,why)=>{send(ws,{k:'no',why});ws.close(4000,why);};
  function newCode(){for(let i=0;i<50;i++){const c=Array.from({length:5},()=>LETTERS[randomInt(LETTERS.length)]).join('');if(!rooms.has(c))return c;}return null;}
  function end(r,why){if(!rooms.delete(r.code))return;for(const p of r.in.values())refuse(p.ws,why);}
  // A room that waits for ever, or a tab left open for a day.
  const sweep=()=>{for(const r of [...rooms.values()])if(now()-r.at>(r.gone?LONGEST_MS:WAIT_MS))end(r,'too-long');};
  setInterval(sweep,60e3).unref();

  function connection(ws,req){
    if(!ORIGINS.test(req.headers.origin||''))return ws.close(4003,'origin');
    const q=queryOf(req),g=q.get('g')||'',v=q.get('v')||'',code=q.get('code'),max=Math.floor(Number(q.get('max')));
    if(!GAME.test(g)||!VERSION.test(v)||(code===null&&!(max>=2&&max<=MOST)))return refuse(ws,'invalid');
    if(people>=MAX_PEOPLE)return refuse(ws,'busy');
    const who=identify(q.get('pass'),env,now()/1000,{room:PASS_ROOM});
    if(!who)return refuse(ws,'pass');
    let r;
    if(code===null){const c=newCode();if(!c)return refuse(ws,'busy');r={code:c,g,v,max,at:now(),gone:false,next:1,in:new Map()};rooms.set(c,r);}
    else{
      r=CODE.test(code)?rooms.get(code):null;
      if(!r||r.g!==g)return refuse(ws,'no-room');       // another game's code says no more than a wrong one
      if(r.v!==v)return refuse(ws,'other-version');
      if(r.gone)return refuse(ws,'started');
      if(r.in.size>=r.max)return refuse(ws,'full');
    }
    const n=r.next++,me={ws,name:who.verified?who.name:'Player '+(guests=guests%999+1),n:0,t:0};
    people++;r.in.set(n,me);
    const watch=watchPass(ws,who,{room:PASS_ROOM,secret:env.GAME_PASS_SECRET});
    send(ws,{k:'in',code:r.code,n,max:r.max,...list(r)});
    for(const [i,p] of r.in)if(i!==n)send(p.ws,{k:'players',...list(r)});

    ws.on('message',raw=>{
      const s=Math.floor(now()/1000);if(s!==me.t){me.t=s;me.n=0;}
      if(++me.n>PER_SEC){if(me.n>PER_SEC*10)ws.close(4008,'too fast');return;}   // a flood is dropped, not passed on
      if(raw.length>BYTES)return;
      const text=String(raw);let m;try{m=JSON.parse(text);}catch{return;}
      if(!m||typeof m!=='object'||!r.in.has(n))return;
      if(m.k==='renew')return void watch.renew(m.pass);
      if(m.k==='go'){if(!r.gone&&r.in.size>1&&n===list(r).host){r.gone=true;all(r,{k:'go',...list(r)});}return;}
      if(m.k!=='m'||!r.gone||m.d===undefined||LONG_TEXT.test(text))return;
      const out=JSON.stringify({k:'m',from:n,d:m.d});
      if(m.to!==undefined){const p=r.in.get(m.to);if(p&&p!==me)send(p.ws,out);return;}
      for(const p of r.in.values())if(p!==me)send(p.ws,out);
    });
    ws.on('close',()=>{people--;if(!r.in.delete(n))return;if(!r.in.size)rooms.delete(r.code);else if(rooms.has(r.code))all(r,{k:'players',...list(r)});});
  }
  return {connection,sweep,size:()=>people,rooms:()=>rooms.size};
}
module.exports={createRooms,PASS_ROOM};

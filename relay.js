/* Relay for the arcade's small "play with a friend" games (Net Rally, Ragdoll Siege, Snowball Arena, Trollfight, Glass Bridge).
 * They used to connect browsers straight to each other. Here both sides talk only to this server, so no player's network address
 * reaches another player or anybody else's server, and it works on every network. Page side: site/public/arcade/_sdk/peer-relay.js
 * in marshellis/game-generator. Nothing is saved or logged. Messages, all JSON:
 *   server -> {k:'open',id} | {k:'err',type,ref} | {k:'call',c,from,meta} | {k:'link',c,ref} | {k:'d',c,p} | {k:'bye',c}
 *   client -> {k:'call',to,ref,meta} | {k:'d',c,p} | {k:'bye',c}
 */
const {randomBytes}=require('crypto');
const ID=/^(netrally-v1|ragdollsiege-v1|snowarena-v2|trollfight-v1|mg-glassbridge)-[A-Za-z0-9-]{1,30}$/;
const ORIGINS=/^https:\/\/(play|games)\.marshellis\.com$|^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
const MAX_PEERS=400,MAX_LINKS=16,PER_SEC=400;

function createRelay({now=Date.now}={}){
  const peers=new Map(),links=new Map();let next=1;
  const send=(ws,o)=>{if(ws.readyState===1){try{ws.send(JSON.stringify(o));}catch(e){}}};
  function drop(c,by){
    const l=links.get(c);if(!l)return;
    links.delete(c);l.a.links.delete(c);l.b.links.delete(c);
    for(const p of [l.a,l.b])if(p!==by)send(p.ws,{k:'bye',c});
  }
  function connection(ws,req){
    if(!ORIGINS.test(req.headers.origin||''))return ws.close(4003,'origin');
    if(peers.size>=MAX_PEERS)return ws.close(1013,'full');
    const want=new URL(req.url,'http://x').searchParams.get('id');
    if(want!==null&&(!ID.test(want)||peers.has(want))){send(ws,{k:'err',type:ID.test(want)?'unavailable-id':'invalid-id'});return ws.close(4000,'id');}
    const me={id:want||'p'+randomBytes(9).toString('hex'),ws,links:new Set(),n:0,t:0};
    peers.set(me.id,me);send(ws,{k:'open',id:me.id});
    ws.on('message',raw=>{
      const s=Math.floor(now()/1000);if(s!==me.t){me.t=s;me.n=0;}
      if(++me.n>PER_SEC)return;                         // a flood is dropped, not passed on
      let m;try{m=JSON.parse(raw);}catch(e){return;}
      if(!m||typeof m!=='object')return;
      if(m.k==='call'){
        const to=typeof m.to==='string'?peers.get(m.to):null;
        if(!to||to===me||to.links.size>=MAX_LINKS||me.links.size>=MAX_LINKS)return send(ws,{k:'err',type:'peer-unavailable',ref:m.ref});
        const c=next++;links.set(c,{a:me,b:to});me.links.add(c);to.links.add(c);
        send(to.ws,{k:'call',c,from:me.id});send(ws,{k:'link',c,ref:m.ref});
      }else if(m.k==='d'){
        const l=links.get(m.c);if(!l||(l.a!==me&&l.b!==me))return;
        send((l.a===me?l.b:l.a).ws,{k:'d',c:m.c,p:m.p});
      }else if(m.k==='bye'){const l=links.get(m.c);if(l&&(l.a===me||l.b===me))drop(m.c,me);}
    });
    ws.on('close',()=>{peers.delete(me.id);for(const c of [...me.links])drop(c,me);});
    ws.on('error',()=>{});
  }
  return {connection,size:()=>peers.size};
}
module.exports={createRelay};

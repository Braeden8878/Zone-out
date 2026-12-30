// Two real Chrome windows play an online match over a bad connection to a slow server, and log where
// everyone is drawn on every frame. Then judge.mjs looks for freezes, jumps and pull-backs.
//
//   node tests/lag/lag.mjs mytest . 8093                                     this folder's server, usual bad connection
//   node tests/lag/lag.mjs mytest . 8093 "ping=200-300,jitter=80,loss=4"     something worse (see server/badnet.js)
//   node tests/lag/lag.mjs live https://zone-out-dh0h.onrender.com/          the real server over the real internet
//
// The positions are saved as <name>.json and a screenshot as <name>.jpg in tests/lag/results.
import { launch } from './cdp.mjs'; import { spawn } from 'node:child_process'; import fs from 'node:fs'; import { fileURLToPath } from 'node:url';
const [title, where, port, sim = '1', secs = '25', tick = ''] = process.argv.slice(2);
const dir = new URL('./results/', import.meta.url); fs.mkdirSync(dir, { recursive: true }); const name = fileURLToPath(new URL(title, dir));
const remote = where.startsWith('http'); let srv, log = '';
if (!remote) { srv = spawn('node', ['server/server.js'], { cwd: where, env: { ...process.env, PORT: port, ZONE_OUT_SIM: sim, ...(tick ? { ZONE_OUT_TICK_RATE: tick } : {}) } }); srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d); await new Promise(r => setTimeout(r, 1200)); }
const url = remote ? where : `http://localhost:${port}/`;
const [A, B] = await Promise.all([launch({ url, width: 960, height: 540 }), launch({ url, width: 960, height: 540 })]);
const W = 'const wait=ms=>new Promise(r=>setTimeout(r,ms));const g=window.__game,on=g.online;';
const until = (b, c, ms = 30000) => b.evaluate(`${W}const T=performance.now();while(!(${c})){if(performance.now()-T>${ms})throw new Error('timeout '+${JSON.stringify(c)});await wait(100)}return performance.now()-T`);
const say = m => console.error(((performance.now()) / 1000).toFixed(1) + 's ' + m);
const out = { name: title, where, sim: remote ? 'real internet' : sim };
try {
  // Over a bad connection the page itself takes a while to load.
  await Promise.all([A, B].map(async b => { for (let i = 0; i < 100 && !(await b.evaluate('return !!(window.__game&&window.__game.online)').catch(() => false)); i++) await new Promise(r => setTimeout(r, 300)); }));
  await A.evaluate(`${W}g.settings.quality='low';g.resize();document.getElementById('mp-name').value='LagTestA';on.open()`); await until(A, 'on.connected', 60000);
  await A.evaluate(`document.querySelector('[data-action="mp-create"]').click()`); await until(A, 'on.lobby');
  const code = await A.evaluate(`window.__game.online.send({t:'settings',mode:'duos',map:'desert'});return window.__game.online.lobby.code`);
  await B.evaluate(`${W}g.settings.quality='low';g.resize();document.getElementById('mp-name').value='LagTestB';document.getElementById('mp-code').value='${code}';on.open()`); await until(B, 'on.connected', 60000);
  await B.evaluate(`document.querySelector('[data-action="mp-join"]').click()`); await until(B, 'on.lobby');
  await B.evaluate(`window.__game.online.send({t:'ready',ready:true})`); await new Promise(r => setTimeout(r, 1200));
  await until(A, 'on.lobby.players.length===2&&on.lobby.players.every(p=>p.ready||p.id===on.lobby.hostId)&&!document.getElementById("mp-start").disabled');
  say('ready');
  const t0 = Date.now(); await A.evaluate(`document.getElementById('mp-start').click()`);
  await Promise.all([A, B].map(b => until(b, 'on.match&&!on.match.waiting&&g.state==="playing"', 60000))); out.startMs = Date.now() - t0;
  say('match started');
  // Land together, then run around.
  await Promise.all([A, B].map(b => b.evaluate(`${W}
   const R=window.REC={frames:[],truth:{},fix:[],arr:[],me:g.player.netId,go:0};const now=()=>performance.timeOrigin+performance.now()-${Date.now()};
   const rc=on.reconcile;on.reconcile=function(...a){const x=on.match.pred.x,y=on.match.pred.y;rc.apply(this,a);const p=on.match.pred;const e=Math.hypot(p.x-x,p.y-y);if(R.go&&e>.05)R.fix.push([now(),e,(()=>{const me=g.player,c=g.characters.filter(c=>c!==me&&c.alive&&c.isGrounded()).reduce((b,c)=>Math.min(b,Math.hypot(c.x-me.x,c.y-me.y)),1e9);const M=a[1]||[];return {kb:Math.round(Math.hypot(M[4]||0,M[5]||0)),near:Math.round(c),down:!!me.downed,hp:Math.round(me.health+me.shield),heal:!!me.healing,ack:a[0],seq:on.match.seq,sent:on.match.sent.length,v:[M[2],M[3]],ob:(b=>b?b.kind+(b.dead?'dead':'')+(b.open?'open':''):0)(g.map.grid.query(me.x-22,me.y-22,me.x+22,me.y+22)[0]),slow:g.time<me.slowUntil}})()])};
   const au=on.afterUpdate;on.afterUpdate=function(m){if(m.t==='s'&&R.go)for(const c of g.characters){if(!c.alive||!c.isGrounded())continue;(R.truth[c.netId]||(R.truth[c.netId]=[])).push([m.time,c.x,c.y])}return au.call(this,m)};
   R.ping=[];const sent=new Map();let la=0;const sd=on.send;on.send=function(m){sd.call(this,m);if(m&&m.t==='i')sent.set(m.s,performance.now())};const om=on.ws.onmessage;on.ws.onmessage=e=>{if(e.data.startsWith('{"t":"sv"')&&R.go)(R.sv||(R.sv=[])).push(JSON.parse(e.data));if(R.go){R.arr.push([now(),e.data.length]);const a=/"ack":(\\d+)/.exec(e.data.slice(0,80));if(a&&+a[1]!==la){la=+a[1];if(sent.has(la))R.ping.push(performance.now()-sent.get(la))}}om.call(on.ws,e)};
   const up=on.update;on.update=function(dt){up.call(this,dt);if(R.go&&on.match&&!on.match.waiting)R.frames.push([now(),g.time,g.characters.filter(c=>c.alive&&c.isGrounded()).map(c=>[c.netId,c.x,c.y]),dt,on.match.clock])};
   while(g.flight&&!g.flight.done&&g.flight.t<.35)await wait(30);
   for(let i=0;i<200&&!g.player.isGrounded();i++){if(i%8===0)Input.pressed.add('Space');await wait(250)}
   return g.player.isGrounded()`)));
  say('landed');
  await Promise.all([[A, 7], [B, 3]].map(([b, seed]) => b.evaluate(`${W}
   let s=${seed};const rnd=()=>(s=s*16807%2147483647)/2147483647;REC.go=1;const T=performance.now();const D=['KeyW','KeyD','KeyS','KeyA'];
   while(performance.now()-T<${secs}*1000){Input.keys.clear();const d=Math.floor(rnd()*4);Input.keys.add(D[d]);if(rnd()<.4)Input.keys.add(D[(d+1)%4]);await wait(500+rnd()*900);}
   Input.keys.clear();REC.go=0;REC.alive=g.player.alive`)));
  say('recorded');
  const rec = []; for (const b of [A, B]) { const n = await b.evaluate(`window.J=JSON.stringify(REC);return J.length`); let t = ''; for (let i = 0; i < n; i += 4e6) t += await b.evaluate(`return J.slice(${i},${i + 4e6})`); rec.push(JSON.parse(t)); }
  await A.shot(`${name}.jpg`);
  fs.writeFileSync(`${name}.json`, JSON.stringify(rec));
  await A.evaluate(`window.__game.online.send({t:'abort'})`); out.errors = [...A.errors, ...B.errors].slice(0, 3);
} catch (e) { out.failed = e.message; await A.shot(`${name}-fail.jpg`).catch(()=>{}); } finally { srv && srv.kill(); await Promise.race([Promise.all([A.close(), B.close()]), new Promise(r => setTimeout(r, 4000))]); }
if (/rror/.test(log)) out.server = log.match(/.*rror[^]{0,400}/)[0];
const q = (l, k) => { const s = [...l].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * k))] : 0; };
if (!out.failed) {
  const rec = JSON.parse(fs.readFileSync(`${name}.json`)); const sum = (await import('./judge.mjs')).judge(rec);
  Object.assign(out, sum);
}
console.log(JSON.stringify(out, null, 1));
process.exit();

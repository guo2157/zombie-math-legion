// Screenshots + audio/armour evidence for the 7-level build. 390x844 @2x.
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const url = process.argv[2] || 'http://127.0.0.1:8901/index.html';
const outdir = process.argv[3] || '/home/ubuntu/zombie-math-legion/clips';
mkdirSync(outdir, { recursive: true });

const port = 9366;
const chrome = spawn('google-chrome', ['--headless=new', `--remote-debugging-port=${port}`,
  '--user-data-dir=/tmp/cdpshots2', '--no-first-run', '--hide-scrollbars',
  '--autoplay-policy=no-user-gesture-required',
  '--force-device-scale-factor=2', '--window-size=390,844', '--font-render-hinting=none', 'about:blank'], { stdio: 'ignore' });
let tgt;
for (let i = 0; i < 80; i++) {
  try { const l = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); tgt = l.find(x => x.type === 'page'); if (tgt) break; } catch {}
  await sleep(100);
}
const ws = new WebSocket(tgt.webSocketDebuggerUrl);
await new Promise(r => ws.onopen = r);
let id = 0; const pend = new Map();
ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); } };
const send = (m, p = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async (e) => { const r = await send('Runtime.evaluate', { expression: e, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails)); return r.result?.result?.value; };
await send('Page.enable'); await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await send('Page.navigate', { url });
await sleep(1800);
await ev('document.fonts.ready');

// count oscillators so "there is sound" is measured, not heard
await ev(`(()=>{window.__osc=0;window.__buf=0;
  const O=AudioContext.prototype.createOscillator, B=AudioContext.prototype.createBufferSource;
  AudioContext.prototype.createOscillator=function(){window.__osc++;return O.apply(this,arguments)};
  AudioContext.prototype.createBufferSource=function(){window.__buf++;return B.apply(this,arguments)};})()`);

const shot = async (name) => {
  await ev('__omGame.render()');
  const r = await send('Page.captureScreenshot', { format: 'png' });
  const buf = Buffer.from(r.result.data, 'base64');
  writeFileSync(`${outdir}/${name}.png`, buf);
  console.log(`${name}.png ${buf.length} bytes`);
};

await ev('window.requestAnimationFrame = () => 0;');   // freeze: one render == one frame
await sleep(120);
await shot('lv-ready');

// real touch -> unlock audio, start title music, chime
await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 195, y: 150 }] });
await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
await sleep(600);
const a1 = await ev('JSON.stringify({info:__omGame.audioInfo(), osc:window.__osc, buf:window.__buf})');
console.log('after tap:', a1);
await sleep(700);
const a2 = await ev('JSON.stringify({info:__omGame.audioInfo(), osc:window.__osc, buf:window.__buf})');
console.log('after 1.3s:', a2);
await shot('lv-ready-sound');

// start level 1 and let it march
await ev('__omGame.start(); for(let i=0;i<200;i++)__omGame.step(1/60);');
await shot('lv-march1');

// question sheet
await ev(`(()=>{for(let g=0;g<1200;g++){__omGame.step(1/60); if(__omGame.getState().phase==='question')break;}})()`);
await shot('lv-question');
await ev(`(()=>{const s=__omGame.getState(); __omGame.answer(s.question.answer);})()`);
await shot('lv-correct');

// level 1 clear card
await ev(`(()=>{for(let g=0;g<60000;g++){const s=__omGame.getState();
  if(s.phase==='clear')break;
  if(s.phase==='question')__omGame.answer(s.question.answer);
  else if(s.phase==='marching'){const g2=s.gates.filter(x=>!x.done&&x.y<s.lineY).sort((a,b)=>b.y-a.y)[0];
    if(g2){const v=g2.ops.map(o=>o[0]==='+'?+o.slice(1):-+o.slice(1)); __omGame.aim(v.indexOf(Math.max(...v))===0?70:290);}}
  else if(s.phase==='lost'||s.phase==='won')break;
  __omGame.step(1/60);}})()`);
console.log('after level 1:', JSON.stringify(await ev('(({phase,level,army,nextBonus,score})=>({phase,level,army,nextBonus,score}))(__omGame.getState())')));
await shot('lv-clear');

// level 2 field: walker / bucket (full armour) / bucket (shot off) / brute
await ev('__omGame.nextLevel(); for(let i=0;i<40;i++)__omGame.step(1/60);');
const armour = await ev(`(()=>{
  const spawn=(t,x,y,hp)=>{__omGame.spawn(t,x,y,hp);};
  spawn('walker',80,392); spawn('bucket',138,384); spawn('brute',196,388); spawn('shooter',262,390);
  const s=__omGame.getState();
  return s.zombieList.filter(z=>['walker','bucket','brute'].includes(z.type)).map(z=>({type:z.type,armor:z.armor,hp:z.hp}));
})()`);
console.log('field zombies:', JSON.stringify(armour));
await ev(`(()=>{for(let i=0;i<150;i++)__omGame.step(1/60);})()`);
await shot('lv-types');

// armour hit-pool test: bullets must chew the pail before the body loses HP
const pool = await ev(`(()=>{
  __omGame.restart(); for(let i=0;i<5;i++)__omGame.step(1/60);
  __omGame.spawn('bucket',180,200,1);
  const id=__omGame.getState().zombieList.find(z=>z.type==='bucket');
  const trace=[]; let last='';
  for(let i=0;i<1400;i++){
    __omGame.step(1/60);
    const z=__omGame.getState().zombieList.find(x=>x.type==='bucket');
    const cur = z ? z.armor+':'+z.hp : 'dead';
    if(cur!==last){ trace.push(cur); last=cur; }
    if(!z) break;
  }
  return {start:{armor:id.armor,hp:id.hp}, trace};
})()`);
console.log('bucket hit pool:', JSON.stringify(pool));

// shot-off pail, mid-fight look
await ev(`(()=>{__omGame.restart(); for(let i=0;i<5;i++)__omGame.step(1/60);
  __omGame.spawn('bucket',150,330,1); __omGame.spawn('bucket',220,300,1);
  for(let i=0;i<330;i++)__omGame.step(1/60);})()`);
await shot('lv-buckets');

// shooter proof: one aimed bullet, one soldier, nothing else on the road
const foeTest = await ev(`(()=>{
  __omGame.restart(); for(let i=0;i<3;i++)__omGame.step(1/60);
  __omGame.clearZombies(); __omGame.aim(180);
  // a very tough shooter so it survives long enough to actually fire (QA: hpMult 8)
  __omGame.spawn('shooter',180,200,8);
  const log=[]; let last=__omGame.getState().army, shots=0, prevFoes=0, bulletHits=0, zombieTrades=0;
  for(let i=0;i<1800;i++){
    const s0=__omGame.getState();
    if(s0.phase==='question') __omGame.answer(s0.question.answer);
    __omGame.aim(180);
    __omGame.step(1/60);
    const s=__omGame.getState();
    if(s.foeBullets>prevFoes) shots++;
    prevFoes=s.foeBullets;
    if(s.army===last-1){
      // a -1 with no zombie anywhere near the line can only be a bullet
      // a zombie trade needs a zombie at the line (y >= 500); anything else was a bullet
      if(s.nearestZombie >= 492) zombieTrades++; else bulletHits++;
      log.push({f:i, army:s.army, cause: s.nearestZombie >= 492 ? 'zombie' : 'bullet'});
    }
    last=s.army;
    if(s.phase==='lost') break;
  }
  const s=__omGame.getState();
  return {shots, bulletHits, zombieTrades, drops:log, army:s.army, phase:s.phase, foes:s.foeBullets, shooters:s.shooters};
})()`);
console.log('shooter bullets:', JSON.stringify(foeTest));

const selfTests = await ev('JSON.stringify(__omGame.runSelfTests())');
console.log('selfTests:', selfTests);
ws.close(); chrome.kill();

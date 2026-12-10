// Minimal CDP screenshot driver (Node 22 built-in WebSocket).
// usage: node tools/shoot.mjs <url> <outdir> [w] [h]
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const url = process.argv[2] || 'http://127.0.0.1:8901/index.html';
const outdir = process.argv[3] || '/tmp/shots';
const VW = Number(process.argv[4] || 390);
const VH = Number(process.argv[5] || 844);
mkdirSync(outdir, { recursive: true });

const port = 9333 + (process.pid % 100);
const chrome = spawn('google-chrome', [
  '--headless=new', `--remote-debugging-port=${port}`,
  '--user-data-dir=/tmp/cdp-profile-' + port, '--no-first-run', '--no-default-browser-check',
  '--hide-scrollbars', '--force-device-scale-factor=2', `--window-size=${VW},${VH}`,
  '--font-render-hinting=none', 'about:blank',
], { stdio: ['ignore', 'ignore', 'pipe'] });

async function targets() {
  for (let i = 0; i < 80; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/json/list`);
      const list = await r.json();
      const p = list.find(t => t.type === 'page');
      if (p) return p;
    } catch {}
    await sleep(100);
  }
  throw new Error('chrome did not start');
}

const target = await targets();
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });

let id = 0; const pending = new Map();
const events = [];
ws.onmessage = m => {
  const msg = JSON.parse(m.data);
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
  else if (msg.method === 'Runtime.consoleAPICalled' || msg.method === 'Runtime.exceptionThrown') events.push(msg);
};
const send = (method, params = {}) => new Promise((res, rej) => {
  const mid = ++id; pending.set(mid, m => m.error ? rej(new Error(method + ': ' + JSON.stringify(m.error))) : res(m.result));
  ws.send(JSON.stringify({ id: mid, method, params }));
});

await send('Page.enable'); await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: VW, height: VH, deviceScaleFactor: 2, mobile: true });
await send('Page.navigate', { url });
await sleep(1200);
await send('Runtime.evaluate', { expression: 'document.fonts.ready', awaitPromise: true });

const shot = async name => {
  const { data } = await send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  writeFileSync(`${outdir}/${name}.png`, Buffer.from(data, 'base64'));
  console.log('saved', `${outdir}/${name}.png`);
};
const ev = async (expr, awaitPromise = false) => {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise });
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails));
  return r.result.value;
};

// let the game settle into 'ready'
await ev(`new Promise(r=>setTimeout(r,600))`, true);
await shot('01-ready');

// start & advance ~6s of deterministic sim, then draw one frame
await ev(`__omGame.start(); for(let i=0;i<360;i++) __omGame.step(1/60); __omGame.render();`);
await sleep(150);
await shot('02-marching');

// run until the first gate question opens
const q = await ev(`(()=>{for(let i=0;i<1200;i++){__omGame.step(1/60); if(__omGame.getState().phase==='question') break; __omGame.render();}
  const s=__omGame.getState(); return {phase:s.phase, q:s.question, army:s.army, nearest:s.nearestZombie};})()`);
console.log('question state:', JSON.stringify(q));
await sleep(100); await shot('03-question');

// type a wrong answer twice to capture the hint
await ev(`__omGame.answer(99)`); await sleep(80); await shot('04-wrong1');
await ev(`__omGame.answer(98)`); await sleep(80); await shot('05-hint');

// now answer correctly, capture the success state
const right = await ev(`(()=>{const s=__omGame.getState(); __omGame.answer(s.question.answer); return __omGame.getState();})()`);
console.log('after correct:', JSON.stringify({army: right.army, state: right.question && right.question.state}));
await sleep(120); await shot('06-correct');

// push to the end: keep answering correctly, then let the finale run
const fin = await ev(`(()=>{
  for(let guard=0; guard<200000; guard++){
    const s=__omGame.getState();
    if(s.phase==='question'){ __omGame.answer(s.question.answer); }
    else if(s.phase==='won'||s.phase==='lost'){ break; }
    // prefer the additive gate to grow the army
    if(s.question === null && s.phase==='marching'){ const g=s.gates.find(g=>!g.done && g.y>-60); }
    __omGame.step(1/60); __omGame.render();
    if(guard%600===0) { /* still running */ }
  }
  const s=__omGame.getState(); return {phase:s.phase, army:s.army, kills:s.kills, right:s.right, asked:s.asked, score:s.score, elapsed:s.elapsed};
})()`);
console.log('final:', JSON.stringify(fin));
await sleep(150); await shot('07-result');

// desktop framing check
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
await sleep(400); await shot('08-desktop');

// layout probe
const probe = await ev(`(()=>{
  const cv=document.querySelector('canvas'); const r=cv.getBoundingClientRect();
  return {vw:innerWidth, vh:innerHeight, cssW:+r.width.toFixed(1), cssH:+r.height.toFixed(1),
    ratio:+(r.width/r.height).toFixed(4), bufW:cv.width, bufH:cv.height,
    dpr:devicePixelRatio, keys:__omGame.keys.length,
    keyMin:Math.min(...__omGame.keys.map(k=>k.w*rowScale())), font:document.fonts.check('800 20px "Baloo 2"')};
  function rowScale(){ return r.width/360; }
})()`);
console.log('probe:', JSON.stringify(probe));
const fontProbe = await ev(`(()=>{
  const cv=document.createElement('canvas'), x=cv.getContext('2d');
  x.font='800 40px "Baloo 2"'; const a=x.measureText('12345').width;
  x.font='800 40px serif'; const b=x.measureText('12345').width;
  return {baloo:+a.toFixed(1), serif:+b.toFixed(1), loaded:document.fonts.check('800 40px "Baloo 2"')};
})()`);
console.log('font:', JSON.stringify(fontProbe));
const errs = events.filter(e => e.method === 'Runtime.exceptionThrown').map(e => e.params.exceptionDetails.text + ' ' + (e.params.exceptionDetails.exception?.description || ''));
console.log('errors:', errs.length, errs.slice(0,3).join(' | '));
ws.close(); chrome.kill();

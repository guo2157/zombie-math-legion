// Phase 0 audit probe: does the current build run, is WebGL/3D baking alive, what is the frame cost?
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';

const url = process.argv[2] || 'http://127.0.0.1:8901/index.html';
const port = 9511;
const chrome = spawn('google-chrome', ['--headless=new', `--remote-debugging-port=${port}`,
  '--user-data-dir=/tmp/cdpaudit0', '--no-first-run', '--hide-scrollbars',
  '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader',
  '--force-device-scale-factor=2', '--window-size=390,844', 'about:blank'], { stdio: 'ignore' });
let tgt;
for (let i = 0; i < 100; i++) {
  try { const l = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); tgt = l.find(x => x.type === 'page'); if (tgt) break; } catch {}
  await sleep(100);
}
const ws = new WebSocket(tgt.webSocketDebuggerUrl);
await new Promise(r => ws.onopen = r);
let id = 0; const pend = new Map(); const errs = [];
ws.onmessage = m => {
  const d = JSON.parse(m.data);
  if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); }
  if (d.method === 'Runtime.exceptionThrown') errs.push(d.params.exceptionDetails.text + ' ' + (d.params.exceptionDetails.exception?.description || ''));
  if (d.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(d.params.type)) errs.push(d.params.type + ': ' + d.params.args.map(a => a.value ?? a.description).join(' ').slice(0, 300));
};
const send = (m, p = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async (e, aw = false) => {
  const r = await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: aw });
  if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 400));
  return r.result?.result?.value;
};
await send('Page.enable'); await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await send('Page.navigate', { url });
await sleep(3500);

const out = {};
out.webgl2 = await ev(`(()=>{const c=document.createElement('canvas');const g=c.getContext('webgl2');return g?{ok:true,renderer:g.getParameter(g.RENDERER),maxTex:g.getParameter(g.MAX_TEXTURE_SIZE)}:{ok:false}})()`);
out.canvas = await ev(`(()=>{const c=document.querySelector('canvas');return {w:c.width,h:c.height,cssW:Math.round(c.getBoundingClientRect().width)}})()`);
out.selfTests = await ev(`(()=>{const r=__omGame.runSelfTests();return {pass:Object.values(r).filter(v=>v.pass).length,total:Object.keys(r).length,detail:Object.entries(r).filter(([k,v])=>!v.pass).map(([k])=>k)}})()`);
out.z3d = await ev(`__omGame.z3d()`);
out.state0 = await ev(`(()=>{const s=__omGame.getState();return {phase:s.phase,level:s.level,army:s.army,gates:s.gates.length,zombies:s.zombies,bullets:s.bullets}})()`);

// frame cost of the pure-2D path
out.frameCost = await ev(`new Promise(res=>{
  const ts=[]; let n=0;
  function f(t){ ts.push(t); if(++n<70) requestAnimationFrame(f); else {
    const d=[]; for(let i=1;i<ts.length;i++) d.push(ts[i]-ts[i-1]);
    d.sort((a,b)=>a-b);
    res({frames:d.length, medianMs:+d[Math.floor(d.length/2)].toFixed(2), p95Ms:+d[Math.floor(d.length*0.95)].toFixed(2), maxMs:+d[d.length-1].toFixed(2)});
  }}
  requestAnimationFrame(f);
})`, true);

// drive a level to the first gate, then check the question flow
out.play = await ev(`(()=>{
  __omGame.restart();
  for(let i=0;i<900;i++){ const s=__omGame.getState(); if(s.phase==='question'){return {phase:s.phase,q:s.question,army:s.army,gatesPassed:s.gatesPassed};}
    __omGame.step(1/60); }
  const s=__omGame.getState(); return {phase:s.phase,army:s.army,gatesPassed:s.gatesPassed,elapsed:s.elapsed,zombies:s.zombies};
})()`);
out.afterAnswer = await ev(`(()=>{
  const s0=__omGame.getState();
  if(s0.phase==='question'){ __omGame.answer(s0.question.answer); }
  const s1=__omGame.getState();
  return {q:s0.question, newArmy:s1.army, state:s1.question && s1.question.state};
})()`);
out.z3d2 = await ev(`__omGame.z3d()`);
out.errors = errs.slice(0, 10);
console.log(JSON.stringify(out, null, 2));
ws.close();
chrome.kill();

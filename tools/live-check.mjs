// Live check against the public URL: console errors, real touch unlock, level transition.
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const url = process.argv[2] || 'http://212.64.16.68:8896/';
const outdir = process.argv[3] || '/home/ubuntu/zombie-math-legion/clips';
mkdirSync(outdir, { recursive: true });
const port = 9388;
const chrome = spawn('google-chrome', ['--headless=new', `--remote-debugging-port=${port}`,
  '--user-data-dir=/tmp/cdplive', '--no-first-run', '--hide-scrollbars', '--force-device-scale-factor=2',
  '--autoplay-policy=no-user-gesture-required', '--window-size=390,844', '--font-render-hinting=none', 'about:blank'], { stdio: 'ignore' });
let tgt; for (let i = 0; i < 80; i++) { try { const l = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); tgt = l.find(x => x.type === 'page'); if (tgt) break; } catch {} await sleep(100); }
const ws = new WebSocket(tgt.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
let id = 0; const pend = new Map(); const errs = [];
ws.onmessage = m => {
  const d = JSON.parse(m.data);
  if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); }
  if (d.method === 'Runtime.exceptionThrown') errs.push(d.params.exceptionDetails.text + ' ' + (d.params.exceptionDetails.exception?.description || ''));
  if (d.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(d.params.type)) errs.push(d.params.type + ': ' + d.params.args.map(a => a.value ?? a.description).join(' '));
};
const send = (m, p = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async e => { const r = await send('Runtime.evaluate', { expression: e, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails)); return r.result?.result?.value; };
await send('Page.enable'); await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await send('Page.navigate', { url }); await sleep(2200);
await ev('document.fonts.ready');
await ev(`(()=>{window.__osc=0;const O=AudioContext.prototype.createOscillator;AudioContext.prototype.createOscillator=function(){window.__osc++;return O.apply(this,arguments)};})()`);

const shot = async (name) => {
  const r = await send('Page.captureScreenshot', { format: 'png' });
  const buf = Buffer.from(r.result.data, 'base64');
  writeFileSync(`${outdir}/${name}.png`, buf);
  console.log(`${name}.png ${buf.length} bytes`);
};
await shot('live-ready');

// real tap on 开始游戏 (logical 180,440 -> CSS ~195,476)
await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 195, y: 476 }] });
await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
await sleep(900);
console.log('after start tap:', await ev('JSON.stringify({phase:__omGame.getState().phase, level:__omGame.getState().level, army:__omGame.getState().army, audio:__omGame.audioInfo(), osc:window.__osc})'));
await shot('live-march');

// greedy run to the level-1 clear card, then tap 下一关
await ev('window.requestAnimationFrame = () => 0;');
await ev(`(()=>{for(let g=0;g<60000;g++){const s=__omGame.getState();
  if(s.phase==='clear')break;
  if(s.phase==='question')__omGame.answer(s.question.answer);
  else if(s.phase==='marching'){const g2=s.gates.filter(x=>!x.done&&x.y<s.lineY).sort((a,b)=>b.y-a.y)[0];
    if(g2){const v=g2.ops.map(o=>o[0]==='+'?+o.slice(1):-+o.slice(1)); __omGame.aim(v.indexOf(Math.max(...v))===0?70:290);}}
  else if(s.phase==='lost'||s.phase==='won')break;
  __omGame.step(1/60);}})()`);
await ev('__omGame.render()');
console.log('level 1 end:', await ev('JSON.stringify((({phase,army,nextBonus,score})=>({phase,army,nextBonus,score}))(__omGame.getState()))'));
await shot('live-clear');
// 下一关 button on the clear card sits at logical y 452..504 -> CSS ~490..546
await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 195, y: 517 }] });
await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
await sleep(500);
await ev('__omGame.render()');
console.log('after 下一关 tap:', await ev('JSON.stringify((({phase,level,army,startArmy})=>({phase,level,army,startArmy}))(__omGame.getState()))'));
await shot('live-level2');
console.log('console errors:', errs.length ? JSON.stringify(errs) : '0');
ws.close(); chrome.kill();

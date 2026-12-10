// Full seven-level greedy run -> the final win sheet.
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
const port = 9399;
const chrome = spawn('google-chrome', ['--headless=new', `--remote-debugging-port=${port}`,
  '--user-data-dir=/tmp/cdpwon', '--no-first-run', '--hide-scrollbars', '--force-device-scale-factor=2',
  '--window-size=390,844', 'about:blank'], { stdio: 'ignore' });
let tgt; for (let i = 0; i < 80; i++) { try { const l = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); tgt = l.find(x => x.type === 'page'); if (tgt) break; } catch {} await sleep(100); }
const ws = new WebSocket(tgt.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
let id = 0; const pend = new Map();
ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); } };
const send = (m, p = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async e => { const r = await send('Runtime.evaluate', { expression: e, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails)); return r.result?.result?.value; };
await send('Page.enable'); await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await send('Page.navigate', { url: 'http://212.64.16.68:8896/' }); await sleep(2000);
await ev('window.requestAnimationFrame = () => 0;');
const out = await ev(`(()=>{
  __omGame.restart();
  const per = [];
  for (let g = 0; g < 900000; g++) {
    const s = __omGame.getState();
    if (s.phase === 'clear') { per.push({ lv: s.level + 1, army: s.army, bonus: s.nextBonus }); __omGame.nextLevel(); continue; }
    if (s.phase === 'won' || s.phase === 'lost') { per.push({ lv: s.level + 1, army: s.army, outcome: s.phase }); break; }
    if (s.phase === 'question') __omGame.answer(s.question.answer);
    else if (s.phase === 'marching') {
      const g2 = s.gates.filter(x => !x.done && x.y < s.lineY).sort((a, b) => b.y - a.y)[0];
      if (g2) { const v = g2.ops.map(o => o[0] === '+' ? +o.slice(1) : -+o.slice(1)); __omGame.aim(v.indexOf(Math.max(...v)) === 0 ? 70 : 290); }
    }
    __omGame.step(1/60);
  }
  const f = __omGame.getState();
  return { per, phase: f.phase, level: f.level + 1, score: f.score, army: f.army, kills: f.kills, asked: f.asked, right: f.right, elapsed: f.elapsed };
})()`);
console.log(JSON.stringify(out, null, 1));
await ev('__omGame.render()');
const r = await send('Page.captureScreenshot', { format: 'png' });
writeFileSync('/home/ubuntu/zombie-math-legion/clips/lv-won.png', Buffer.from(r.result.data, 'base64'));
console.log('lv-won.png written');
ws.close(); chrome.kill();

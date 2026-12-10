// Phase 0: logic-only cost + on-screen peaks, greedy run through level 1 (and beyond if cleared).
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
const url = 'http://127.0.0.1:8901/index.html';
const port = 9513;
const chrome = spawn('google-chrome', ['--headless=new', `--remote-debugging-port=${port}`,
  '--user-data-dir=/tmp/cdpaudit2', '--no-first-run', '--window-size=390,844', 'about:blank'], { stdio: 'ignore' });
let tgt;
for (let i = 0; i < 100; i++) { try { const l = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); tgt = l.find(x => x.type === 'page'); if (tgt) break; } catch {} await sleep(100); }
const ws = new WebSocket(tgt.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
let id = 0; const pend = new Map();
ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); } };
const send = (m, p = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async e => { const r = await send('Runtime.evaluate', { expression: e, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 300)); return r.result?.result?.value; };
await send('Page.enable'); await send('Runtime.enable');
await send('Page.navigate', { url }); await sleep(2500);

const res = await ev(`(()=>{
  window.requestAnimationFrame = () => 0;
  __omGame.restart();
  const log = []; let maxZ = 0, maxB = 0, maxFoe = 0, n = 0, answers = 0;
  const t0 = performance.now();
  for (let i = 0; i < 60 * 600 && log.length < 12; i++) {
    let s = __omGame.getState();
    if (s.phase === 'question' && s.question && s.question.state === 'ask') { __omGame.aim(192); __omGame.answer(s.question.answer); answers++; }
    if (s.phase === 'clear') { log.push({ lv: s.level + 1, outcome: 'clear', army: s.army, kills: s.levelKills, at: +s.elapsed.toFixed(1) }); __omGame.nextLevel(); continue; }
    if (s.phase === 'won' || s.phase === 'lost') { log.push({ lv: s.level + 1, outcome: s.phase, army: s.army, kills: s.kills, at: +s.elapsed.toFixed(1) }); break; }
    __omGame.step(1/60); n++;
    s = __omGame.getState();
    if (s.zombies > maxZ) maxZ = s.zombies;
    if (s.bullets > maxB) maxB = s.bullets;
    if (s.foeBullets > maxFoe) maxFoe = s.foeBullets;
  }
  const s = __omGame.getState();
  return { steps: n, logicMsPerStep: +((performance.now() - t0) / n).toFixed(3), maxZombies: maxZ, maxBullets: maxB, maxFoeBullets: maxFoe,
           answers, levels: log, finalPhase: s.phase, army: s.army, score: s.score };
})()`);
console.log(JSON.stringify(res, null, 2));
ws.close(); chrome.kill();

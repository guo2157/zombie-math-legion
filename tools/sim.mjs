// Deterministic 7-level balance check: three players, same production logic, 1/60s steps.
// usage: node tools/sim.mjs [url]
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';

const url = process.argv[2] || 'http://127.0.0.1:8901/index.html';
const MODES = (process.argv[3] || 'blind,greedy,timid,mid').split(',');
const REPEAT = Number(process.argv[4] || 1);
const port = 9444;
const chrome = spawn('google-chrome', ['--headless=new', `--remote-debugging-port=${port}`,
  '--user-data-dir=/tmp/cdbsim', '--no-first-run', '--window-size=390,844', 'about:blank'], { stdio: 'ignore' });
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
await send('Page.navigate', { url });
await sleep(1600);

const play = (mode) => ev(`(()=>{
  __omGame.restart();
  const levels = [];
  let cur = { level: 0, start: __omGame.getState().army, gates: 0, asked0: 0, kills0: 0, maxZ: 0, maxBucket: 0, bucketsSeen: 0, peakArmy: 0 };
  const seen = new Set();
  for (let g = 0; g < 900000; g++) {
    let s = __omGame.getState();
    if (s.phase === 'question') {
      const g2 = s.gates.filter(x => !x.done).sort((a,b)=>b.y-a.y)[0];
      if (g2 && '${mode}' !== 'blind') {
        const vals = g2.ops.map(o => o[0] === '+' ? +o.slice(1) : -+o.slice(1));
        const idx = '${mode}' === 'mid' ? Math.floor(Math.random() * 2)
          : vals.indexOf('${mode}' === 'greedy' ? Math.max(...vals) : Math.min(...vals));
        __omGame.aim(idx === 0 ? 168 : 192);
        __omGame.step(1/60);
      }
      const q = __omGame.getState().question;
      if (q) __omGame.answer(q.answer);
      s = __omGame.getState();
    } else if (s.phase === 'clear') {
      levels.push({ level: cur.level + 1, start: cur.start, army: s.army, gates: s.gatesPassed,
        asked: s.asked - cur.asked0, kills: s.levelKills, maxZ: cur.maxZ, maxBucket: cur.maxBucket,
        bucketsSeen: cur.bucketsSeen, peakArmy: cur.peakArmy, outcome: 'clear' });
      __omGame.nextLevel();
      const t = __omGame.getState();
      cur = { level: t.level, start: t.army, gates: 0, asked0: t.asked, kills0: t.kills, maxZ: 0, maxBucket: 0, bucketsSeen: 0, peakArmy: t.army };
      seen.clear();
      continue;
    } else if (s.phase === 'won' || s.phase === 'lost') {
      levels.push({ level: cur.level + 1, start: cur.start, army: s.army, gates: s.gatesPassed,
        asked: s.asked - cur.asked0, kills: s.levelKills, maxZ: cur.maxZ, maxBucket: cur.maxBucket,
        bucketsSeen: cur.bucketsSeen, peakArmy: cur.peakArmy, outcome: s.phase });
      return { mode: '${mode}', outcome: s.phase, level: s.level + 1, score: s.score, army: s.army,
        kills: s.kills, asked: s.asked, right: s.right, elapsed: +s.elapsed.toFixed(1), levels };
    }
    if (s.phase === 'marching' && '${mode}' !== 'blind') {
      const dodge = '${mode}' === 'dodge';
      const inc = dodge ? s.foeList.filter(b => b.y > 430) : [];
      if (inc.length) {
        const b = inc.sort((p, q) => q.y - p.y)[0];
        if (Math.abs(b.x - s.squadX) < 42) __omGame.aim(b.x < 180 ? Math.min(300, b.x + 76) : Math.max(60, b.x - 76));
      } else {
        const g2 = s.gates.filter(x => !x.done && x.y < s.lineY).sort((a, b) => b.y - a.y)[0];
        if (g2) {
          const vals = g2.ops.map(o => o[0] === '+' ? +o.slice(1) : -+o.slice(1));
          const want = '${mode}' === 'timid' ? Math.min(...vals) : Math.max(...vals);
          const idx = '${mode}' === 'mid' ? Math.floor(Math.random() * 2) : vals.indexOf(want);
          __omGame.aim(idx === 0 ? 168 : 192);
        }
      }
    }
    if (s.zombies > cur.maxZ) cur.maxZ = s.zombies;
    if (s.buckets > cur.maxBucket) cur.maxBucket = s.buckets;
    if (s.army > cur.peakArmy) cur.peakArmy = s.army;
    for (const z of s.zombieList) if (z.type === 'bucket' && !seen.has(z.id)) { seen.add(z.id); cur.bucketsSeen++; }
    __omGame.step(1/60);
  }
  return { mode: '${mode}', outcome: 'timeout', levels };
})()`);

for (const mode of MODES) for (let rep = 1; rep <= REPEAT; rep++) {
  const r = await play(mode);
  console.log('\n=== ' + mode + (REPEAT > 1 ? ' #' + rep : '') + ' -> ' + r.outcome + ' (level ' + (r.level || '?') + ', score ' + (r.score ?? '?') + ')');
  for (const L of r.levels) {
    console.log(`  L${L.level} start=${L.start} army=${L.army} gates=${L.gates}/8 asked=${L.asked} kills=${L.kills} peakArmy=${L.peakArmy} maxOnScreen=${L.maxZ} buckets(max/saw)=${L.maxBucket}/${L.bucketsSeen} -> ${L.outcome}`);
  }
}
ws.close(); chrome.kill();

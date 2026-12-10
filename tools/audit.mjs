// Layout audit: records every fillText call during a render and checks bounds/overlaps.
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const port = 9411;
const chrome = spawn('google-chrome', ['--headless=new', `--remote-debugging-port=${port}`,
  '--user-data-dir=/tmp/cdbaudit', '--no-first-run', '--window-size=390,844', 'about:blank'], { stdio: 'ignore' });
let tgt;
for (let i = 0; i < 80; i++) {
  try { const l = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); tgt = l.find(x => x.type === 'page'); if (tgt) break; } catch {}
  await sleep(100);
}
const ws = new WebSocket(tgt.webSocketDebuggerUrl);
await new Promise(r => ws.onopen = r);
let id = 0; const pend = new Map();
ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); } };
const send = (method, params = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr, aw = false) => {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: aw });
  if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails));
  return r.result?.result?.value;
};
await send('Page.enable'); await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await send('Page.navigate', { url: 'http://127.0.0.1:8901/index.html' });
await sleep(1500);
await ev('document.fonts.ready', true);

// instrument the 2d context to log text
await ev(`(()=>{
  window.__log = [];
  const proto = CanvasRenderingContext2D.prototype;
  const orig = proto.fillText;
  const origRR = proto.roundRect; window.__rounds = 0;
  proto.roundRect = function(...a){ window.__rounds++; return origRR.apply(this, a); };
  proto.fillText = function(s, x, y, ...rest){
    if (String(s).trim()) {
      const m = this.measureText(String(s));
      const M = this.getTransform();
      const k = M.a || 1;                       // uniform canvas scale (buffer px per logical px)
      const px = (M.a * x + M.c * y + M.e) / k, py = (M.b * x + M.d * y + M.f) / k;
      const fm = /([0-9.]+)px/.exec(this.font);
      window.__log.push({ s: String(s), x: +px.toFixed(1), y: +py.toFixed(1), w: +(m.width * Math.hypot(M.a, M.b) / k).toFixed(1),
        size: fm ? parseFloat(fm[1]) : 12, align: this.textAlign, font: this.font, color: String(this.fillStyle) });
    }
    return orig.call(this, s, x, y, ...rest);
  };
})()`);

// stop the rAF loop so one render is exactly one frame
await ev('window.requestAnimationFrame = () => 0;');
await new Promise(r => setTimeout(r, 120));

const grab = async (name, setup) => {
  if (setup) await ev(setup);
  const list = await ev(`(()=>{window.__log=[]; window.__rounds=0; __omGame.render(); return window.__log;})()`);
  const rounds = await ev('window.__rounds');
  const issues = [];
  for (const t of list) {
    const left = t.align === 'right' ? t.x - t.w : t.align === 'left' ? t.x : t.x - t.w / 2;
    const right = left + t.w;
    if (left < -1 || right > 361) issues.push(`OUT-OF-BOUNDS "${t.s}" ${left.toFixed(1)}..${right.toFixed(1)}`);
  }
  // vertical band collisions between texts drawn on the same pass
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const a = list[i], b = list[j];
    const aL = a.align === 'right' ? a.x - a.w : a.align === 'left' ? a.x : a.x - a.w / 2;
    const bL = b.align === 'right' ? b.x - b.w : b.align === 'left' ? b.x : b.x - b.w / 2;
    const ax2 = aL + a.w, bx2 = bL + b.w;
    const ay1 = a.y - a.size, ay2 = a.y + a.size * .25, by1 = b.y - b.size, by2 = b.y + b.size * .25;
    const ox = Math.min(ax2, bx2) - Math.max(aL, bL), oy = Math.min(ay2, by2) - Math.max(ay1, by1);
    if (ox > 2 && oy > 2) issues.push(`OVERLAP "${a.s}"@${a.y.toFixed(0)} x "${b.s}"@${b.y.toFixed(0)} (${ox.toFixed(0)}x${oy.toFixed(0)})`);
  }
  const colors = [...new Set(list.map(t => t.color))];
  console.log(`\n== ${name} == ${list.length} texts | ${colors.length} distinct text colors | ${rounds} rrects`);
  console.log('   sizes:', [...new Set(list.map(t => t.size))].sort((a, b) => a - b).join(', '));
  for (const t of list) console.log(`  ${String(t.y).padStart(5)} ${t.align.padEnd(6)} ${String(t.size).padStart(5)} "${t.s}"`);
  console.log(issues.length ? '  ISSUES:\n   ' + issues.join('\n   ') : '  no overflow / overlap');
  return { list, issues };
};

const ready = await grab('READY');
await ev(`__omGame.start(); for(let i=0;i<300;i++) __omGame.step(1/60);`);
const march = await grab('MARCHING');
await ev(`(()=>{for(let i=0;i<1200;i++){__omGame.step(1/60); if(__omGame.getState().phase==='question') break;}})()`);
const q = await grab('QUESTION');
await ev(`(()=>{const s=__omGame.getState(); __omGame.answer(s.question.answer);})()`);
const ok = await grab('CORRECT');
// level 1 cleared -> the between-levels card
await ev(`(()=>{for(let g=0;g<60000;g++){const s=__omGame.getState();
  if(s.phase==='clear')break;
  if(s.phase==='question'){__omGame.answer(s.question.answer);}
  else if(s.phase==='marching'){const g2=s.gates.filter(x=>!x.done&&x.y<s.lineY).sort((a,b)=>b.y-a.y)[0];
    if(g2){const v=g2.ops.map(o=>o[0]==='+'?+o.slice(1):-+o.slice(1)); __omGame.aim(v.indexOf(Math.max(...v))===0?70:290);}}
  else if(s.phase==='lost'||s.phase==='won')break;
  __omGame.step(1/60);}})()`);
const clear = await grab('CLEAR');
// level 2: the three archetypes side by side, incl. the bucket at full and broken armour
await ev(`__omGame.nextLevel()`);
await ev(`(()=>{for(let i=0;i<60;i++)__omGame.step(1/60);
  __omGame.spawn('walker',88,392); __omGame.spawn('bucket',146,384); __omGame.spawn('brute',206,388); __omGame.spawn('shooter',268,390);
  const b=__omGame.getState().zombieList.find(z=>z.type==='bucket'); return b;})()`);
const lv2 = await grab('LEVEL2');
// back to level 1 and let it run to a loss: the result sheet with five rows
await ev(`__omGame.restart()`);
await ev(`(()=>{for(let g=0;g<40000;g++){const s=__omGame.getState(); if(s.phase==='question'){__omGame.answer(s.question.answer);} else if(s.phase==='won'||s.phase==='lost'){break;} __omGame.step(1/60);}})()`);
const res = await grab('RESULT');

// touch targets in CSS px at 390x844
const targets = await ev(`(()=>{
  const cv=document.querySelector('canvas'), r=cv.getBoundingClientRect(), s=r.width/360;
  return {scale:+s.toFixed(3),
    keys:__omGame.keys.map(k=>({label:k.label, w:+(k.w*s).toFixed(1), h:+(k.h*s).toFixed(1)})),
    minKey:+(Math.min(...__omGame.keys.map(k=>Math.min(k.w,k.h)))*s).toFixed(1)};
})()`);
console.log('\n== TOUCH TARGETS ==', JSON.stringify(targets));

// contrast ratio table (WCAG)
const contrast = await ev(`(()=>{
  const lum=h=>{const [r,g,b]=[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)/255).map(v=>v<=.03928?v/12.92:Math.pow((v+.055)/1.055,2.4));return .2126*r+.7152*g+.0722*b;};
  const cr=(a,b)=>{const l1=lum(a),l2=lum(b);return +(((Math.max(l1,l2)+.05)/(Math.min(l1,l2)+.05))).toFixed(2)};
  const P={ink:'#1b1830',paper:'#fdf8ee',chalk:'#eef0ea',ink_bg:'#1b1830',ui:'#b9b2d0',uiDim:'#8b83a8',lantern:'#ffc25c',mint:'#3ec48b',tomato:'#ff6a5a',road:'#453d6e',slot:'#f4e9d6',clrhint:'#5f5546'};
  return {
    'ink on paper': cr(P.ink,P.paper),
    'answer slot ink on #f4e9d6': cr(P.ink,P.slot),
    'clear label on key': cr(P.clrhint,'#fffaf0'),
    'ui text on ink bg (night)': cr(P.ui,P.ink_bg),
    'uiDim on ink bg': cr(P.uiDim,P.ink_bg),
    'chalk on road': cr(P.chalk,P.road),
    'lantern on ink': cr(P.lantern,P.ink_bg),
    'mint on ink': cr(P.mint,P.ink_bg),
    'tomato on ink': cr(P.tomato,P.ink_bg),
    'mint button ink label': cr('#08301f',P.mint),
    'old modal hint #7f93a8 on #12203a': cr('#7f93a8','#12203a'),
    'old meta #d9f0ff on #152235': cr('#d9f0ff','#152235'),
    'old line label #ffe0a8 on #2a2018': cr('#ffe0a8','#2a2018'),
    'old tip #ffc9a0 on #13253a': cr('#ffc9a0','#13253a')
  };
})()`);
console.log('\n== CONTRAST ==');
for (const [k, v] of Object.entries(contrast || {})) console.log(`  ${v >= 4.5 ? 'AA ' : v >= 3 ? 'AA-' : 'low'} ${String(v).padStart(6)}  ${k}`);

writeFileSync('/tmp/audit.json', JSON.stringify({ ready, march, q, ok, clear, lv2, res, targets, contrast }, null, 1));
ws.close(); chrome.kill();

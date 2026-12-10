// List every non-2xx/3xx request the 3D build makes, plus console errors.
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';

const url = process.argv[2] || 'http://127.0.0.1:5175/game.html';
const port = 9533;
const chrome = spawn('google-chrome', ['--headless=new', `--remote-debugging-port=${port}`,
  '--user-data-dir=/tmp/cdp404', '--no-first-run', '--enable-unsafe-swiftshader',
  '--use-gl=angle', '--use-angle=swiftshader', '--window-size=390,844', 'about:blank'], { stdio: 'ignore' });
let tgt;
for (let i = 0; i < 100; i++) {
  try { const l = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); tgt = l.find(x => x.type === 'page'); if (tgt) break; } catch {}
  await sleep(100);
}
const ws = new WebSocket(tgt.webSocketDebuggerUrl);
await new Promise(r => (ws.onopen = r));
let id = 0; const pend = new Map(); const bad = []; const errors = [];
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); }
  if (d.method === 'Network.responseReceived') {
    const { status, url: u } = d.params.response;
    if (status >= 400) bad.push(`${status} ${u}`);
  }
  if (d.method === 'Network.loadingFailed') bad.push(`FAILED ${d.params.errorText} ${d.params.type}`);
  if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') {
    errors.push(d.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 200));
  }
  if (d.method === 'Runtime.exceptionThrown') errors.push('EXC ' + d.params.exceptionDetails.text);
};
const send = (m, p = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
await send('Page.navigate', { url });
await sleep(4000);
const state = await send('Runtime.evaluate', { expression: 'JSON.stringify({state: window.__game && window.__game.state(), stats: window.__game && window.__game.stats()})', returnByValue: true });
console.log('bad requests:', JSON.stringify(bad, null, 2));
console.log('console errors:', JSON.stringify(errors, null, 2));
console.log('app:', state.result?.result?.value);
ws.close(); chrome.kill();

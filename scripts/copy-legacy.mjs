// Post-build: the shipped 2D build keeps working from the built site.
// The new 3D app is `game.html`; the legacy game is `legacy/index.html`, byte-identical.
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';

const root = process.cwd();
const dist = join(root, 'dist');
const legacy = join(dist, 'legacy');

const files = ['index.html', 'logic.js', 'z3d.js', 'game.json', 'DESIGN.md'];
const dirs = ['assets', 'models', 'vendor'];

await mkdir(legacy, { recursive: true });

for (const file of files) {
  const from = join(root, file);
  if (!existsSync(from)) continue;
  await mkdir(dirname(join(legacy, file)), { recursive: true });
  await cp(from, join(legacy, file));
}

for (const dir of dirs) {
  const from = join(root, dir);
  if (!existsSync(from)) continue;
  await cp(from, join(legacy, dir), { recursive: true });
}

// A tiny landing page so opening the bare root shows both entries.
const landing = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>丧尸数学军团</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{margin:0;min-height:100dvh;display:grid;place-items:center;background:#0e0c1d;color:#eef0ea;font-family:system-ui,sans-serif}
main{text-align:center;padding:24px}a{display:inline-block;margin:8px;padding:12px 22px;border-radius:14px;background:#3ec48b;color:#08301f;text-decoration:none;font-weight:700}
a.alt{background:#241f3d;color:#ffc25c;border:1px solid #ffc25c}small{display:block;margin-top:14px;color:#8b83a8}</style></head>
<body><main><h1>丧尸数学军团</h1>
<a href="./game.html">3D 版（重构中）</a><a class="alt" href="./legacy/index.html">2D 版（线上版本）</a>
<small>七个关卡 · 加减法门 · 撞线同归于尽</small></main></body></html>`;

await writeFile(join(dist, 'index.html'), landing, 'utf8');
const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
console.warn(`[copy-legacy] legacy build copied to dist/legacy (v${pkg.version})`);

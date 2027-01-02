// รวมแบบฝึกหัดกับโปรแกรมซ้อมบอทเป็นไฟล์เดียวที่เปิดได้โดยไม่ต้องต่อเน็ต: node study/build.mjs <โฟลเดอร์ปลายทาง>
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('..', import.meta.url)), here = root + 'study/', out = process.argv[2] || here + 'dist', read = f => readFileSync(root + f, 'utf8');
const esbuild = (args, input) => execFileSync('npx', ['--yes', 'esbuild@0.28.2', ...args, '--charset=utf8', '--target=chrome109', '--log-level=error'], { maxBuffer: 1e8, input }).toString();
const pack = (f, format = 'iife') => esbuild([root + f, '--bundle', '--minify', '--format=' + format]), safe = s => s.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');
const tabs = '.tabs{display:flex;gap:6px;margin-bottom:8px}.tabs button{flex:1;text-align:center;min-height:46px;font-size:1rem;white-space:normal}.tabs [aria-current]{border-color:var(--gold);color:var(--gold);font-weight:700}#study .tabs{margin-bottom:22px}#study .tabs button{text-align:center}#study .tabs [aria-current]{border-color:var(--gold);color:var(--gold)}';
const css = read('practice/page.css') + esbuild(['--loader=css'], `#study {\n${read('study/page.css')}\n}`) + tabs;
const fill = (page, parts) => Object.entries(parts).reduce((html, [tag, text]) => html.replace(`/*${tag}*/`, () => text), read(page));
const html = fill('study/page.html', { CSS: css, WORKER: 'window.WORKER=' + safe(JSON.stringify(pack('practice/worker.js'))), APP: safe(pack('study/main.js')) });
mkdirSync(out, { recursive: true });
writeFileSync(out + '/poker-trainer.html', html);
mkdirSync(root + 'level', { recursive: true });
writeFileSync(root + 'level/index.html', fill('study/level.html', { CSS: css, APP: safe(pack('study/level.js', 'esm')) })); // หน้าแบบประเมินบนเว็บ ต้อง commit ทุกครั้งที่แก้
console.log(out + '/poker-trainer.html', Math.round(html.length / 1024) + ' KB');

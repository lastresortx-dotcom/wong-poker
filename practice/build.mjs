// รวมทุกอย่างเป็นไฟล์เดียวที่เปิดได้โดยไม่ต้องต่อเน็ต: node practice/build.mjs <โฟลเดอร์ปลายทาง>
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const here = fileURLToPath(new URL('.', import.meta.url)), out = process.argv[2] || here + 'dist';
const pack = file => execFileSync('npx', ['--yes', 'esbuild@0.28.2', here + file, '--bundle', '--minify', '--format=iife', '--charset=utf8', '--target=chrome109'], { maxBuffer: 1e8 }).toString();
const safe = s => s.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');
let html = readFileSync(here + 'page.html', 'utf8');
for (const [tag, text] of [['/*CSS*/', readFileSync(here + 'page.css', 'utf8')], ['/*WORKER*/', 'window.WORKER=' + safe(JSON.stringify(pack('worker.js')))], ['/*APP*/', safe(pack('app.js'))]]) html = html.replace(tag, () => text);
mkdirSync(out, { recursive: true });
writeFileSync(out + '/tournament-practice.html', html);
writeFileSync(here + 'index.html', html); // หน้าที่เปิดจากลิงก์บนเว็บ ต้อง commit ทุกครั้งที่แก้
console.log(out + '/tournament-practice.html', Math.round(html.length / 1024) + ' KB');

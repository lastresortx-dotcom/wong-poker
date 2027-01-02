// รวมเป็นไฟล์เดียวที่เปิดได้โดยไม่ต้องต่อเน็ต: node study/build.mjs <โฟลเดอร์ปลายทาง>
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const here = fileURLToPath(new URL('.', import.meta.url)), out = process.argv[2] || here + 'dist';
const js = execFileSync('npx', ['--yes', 'esbuild@0.28.2', here + 'app.js', '--bundle', '--minify', '--format=iife', '--charset=utf8', '--target=chrome109'], { maxBuffer: 1e8 }).toString();
let html = readFileSync(here + 'page.html', 'utf8');
for (const [tag, text] of [['/*CSS*/', readFileSync(here + 'page.css', 'utf8')], ['/*APP*/', js.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--')]]) html = html.replace(tag, () => text);
mkdirSync(out, { recursive: true });
writeFileSync(out + '/poker-level.html', html);
console.log(out + '/poker-level.html', Math.round(html.length / 1024) + ' KB');

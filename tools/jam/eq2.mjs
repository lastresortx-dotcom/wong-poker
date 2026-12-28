// โอกาสชนะตัวต่อตัวก่อน flop ของไพ่ 169 แบบ -> js/eq2.js (ใช้ตอนคิด all-in ตามเงินรางวัลใน js/icm.js)
// รันที่โฟลเดอร์หลัก: node tools/jam/eq2.mjs 40000   สุ่มไพ่กลางชุดเดียวกันให้ทุกคู่มือ ใช้ราว 2-3 นาที
import { writeFileSync } from 'node:fs';
import { fastScore } from '../../js/stats.js';
import { CA, CB, KIND, ALL } from '../../js/river.js';

const boards = +process.argv[2] || 40000, H = 169, won = new Float64Array(H * H), all = new Float64Array(H * H);
let seed = 7;
const rand = () => { seed = seed + 0x6d2b79f5 | 0; let x = Math.imul(seed ^ seed >>> 15, 1 | seed); x = x + Math.imul(x ^ x >>> 7, 61 | x) ^ x; return ((x ^ x >>> 14) >>> 0) / 2 ** 32; };
const a = new Uint8Array(ALL), b = new Uint8Array(ALL), k = new Uint8Array(ALL), v = new Float64Array(ALL);
for (let t = 0; t < boards; t++) {
  const used = new Set();
  while (used.size < 5) used.add(Math.floor(rand() * 52));
  const board = [...used];
  let n = 0;
  for (let i = 0; i < ALL; i++) if (!used.has(CA[i]) && !used.has(CB[i])) { a[n] = CA[i]; b[n] = CB[i]; k[n] = KIND[i]; v[n++] = fastScore([CA[i], CB[i], ...board]); }
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    if (a[i] === a[j] || a[i] === b[j] || b[i] === a[j] || b[i] === b[j]) continue;
    const x = v[i] > v[j] ? 1 : v[i] === v[j] ? .5 : 0, p = k[i] * H + k[j], q = k[j] * H + k[i];
    won[p] += x; all[p]++; won[q] += 1 - x; all[q]++;
  }
}
const ch = d => { const c = 35 + d; return String.fromCharCode(c + (c >= 92)); };
let out = '';
for (let i = 0; i < H; i++) for (let j = i + 1; j < H; j++) { const x = Math.round(won[i * H + j] / all[i * H + j] * 8000); out += ch(Math.floor(x / 90)) + ch(x % 90); }
writeFileSync('js/eq2.js', '// โอกาสชนะตัวต่อตัวก่อน flop ของไพ่ 169 แบบ สร้างจาก tools/jam/eq2.mjs หนึ่งค่า = สองตัวอักษร อ่านด้วย equityTable ใน icm.js\nexport default "' + out + '";\n');

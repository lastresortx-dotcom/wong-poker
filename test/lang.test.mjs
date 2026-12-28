// ทุกข้อความไทยในเว็บต้องมีคำแปลใน en.js ไฟล์ใหม่ที่ app.js import จะถูกตรวจเอง
import './env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { EN } from '../js/en.js';
import { setLang, tr, line, trLine } from '../js/lang.js';
import { GHOSTS, GHOSTS_EN } from '../js/ghosts.js';

const thai = /[\u0E01-\u0E5B]/, root = new URL('../', import.meta.url);
const read = async f => (await fetch(new URL(f, root))).text();

// ไล่อ่านโค้ดทีละตัวอักษร เก็บข้อความไทยในเครื่องหมายคำพูดและ template พร้อมบอกว่าผ่าน tr/line หรือยัง
function texts(src) {
  const out = [];
  let i = 0;
  const code = end => {
    for (let depth = 0; i < src.length; i++) {
      const c = src[i], two = src.slice(i, i + 2);
      if (two === '//') i = (src.indexOf('\n', i) + 1 || src.length + 1) - 1;
      else if (two === '/*') i = src.indexOf('*/', i) + 1;
      else if (c === "'" || c === '"') { const from = ++i; while (src[i] !== c) i += src[i] === '\\' ? 2 : 1; out.push({ key: plain(src.slice(from, i)), ok: true }); }
      else if (c === '`') template(/\b(tr|line)$/.test(src.slice(Math.max(0, i - 6), i)));
      else if (c === '/' && /(^|[(,=:[!&|?{};>]|return)\s*$/.test(src.slice(Math.max(0, i - 12), i))) { for (let set = false; src[++i] !== '/' || set;) { if (src[i] === '\\') i++; else if (src[i] === '[') set = true; else if (src[i] === ']') set = false; } }
      else if (c === '{') depth++;
      else if (c === '}') { if (end && !depth) return; depth--; }
    }
  };
  const template = ok => {
    let key = '', n = 0;
    for (i++; src[i] !== '`'; i++) {
      if (src[i] === '\\') key += src[i] + src[++i];
      else if (src.startsWith('${', i)) { i += 2; code(true); key += `{${n++}}`; }
      else key += src[i];
    }
    out.push({ key: plain(key), ok });
  };
  code(false);
  return out.filter(x => thai.test(x.key));
}
const plain = s => s.replace(/\\(.)/g, (_, c) => c === 'n' ? '\n' : c);

test('ภาษาอังกฤษ: ข้อความในโค้ดทุกไฟล์ผ่าน tr และมีคำแปล', async () => {
  const files = ['app.js'], untagged = [], missing = [];
  let seen = 0;
  for (const f of files) {
    const src = await read('js/' + f);
    for (const [, x] of src.matchAll(/from '\.\/(.+?)'/g)) if (!files.includes(x)) files.push(x);
    if (f === 'en.js' || f === 'ghosts.js') continue;
    for (const { key, ok } of texts(src)) { seen++; if (!ok) untagged.push(`${f}: ${key}`); else if (!(key in EN)) missing.push(`${f}: ${key}`); }
  }
  assert.ok(files.length > 10 && seen > 600);
  assert.deepEqual(untagged, []);
  assert.deepEqual(missing, []);
});

test('ภาษาอังกฤษ: ข้อความใน index.html มีคำแปลครบ', async () => {
  const page = new DOMParser().parseFromString(await read('index.html'), 'text/html'), missing = [];
  const walk = page.createTreeWalker(page.body, NodeFilter.SHOW_TEXT);
  const need = k => { if (thai.test(k) && !(k.trim() in EN)) missing.push(k.trim()); };
  while (walk.nextNode()) need(walk.currentNode.data);
  for (const e of page.body.querySelectorAll('*')) for (const a of e.attributes) need(a.value);
  assert.deepEqual(missing, []);
});

test('ภาษาอังกฤษ: ค่าที่แทรกครบทุกช่องและไม่มีภาษาไทยหลงเหลือ', () => {
  const bad = [];
  for (const [k, v] of Object.entries(EN)) {
    if (k === 'ไทย' || k === 'ภาษา / Language') continue;
    const slots = [...new Set(k.match(/\{\d\}/g))].sort().join(), mark = [...Array(5)].map((_, i) => `<${i}>`);
    if (typeof v === 'string') { if ([...new Set(v.match(/\{\d\}/g))].sort().join() !== slots || thai.test(v)) bad.push(k); continue; }
    for (const vals of [mark, ['1', '1', '1', '1', '1'], ['2', '3', '4', '5', '6']]) { const x = v(...vals); if (thai.test(x) || /undefined|NaN|\{/.test(x)) bad.push(k); }
    const x = v(...mark);
    for (const s of slots.split(',')) if (!x.includes(`<${s[1]}>`)) bad.push(`${k} ขาด ${s}`);
  }
  assert.deepEqual(bad, []);
  assert.equal(GHOSTS_EN.length, GHOSTS.length);
  assert.equal(new Set(GHOSTS_EN.map(g => g[0])).size, GHOSTS_EN.length);
});

test('ภาษาอังกฤษ: สลับภาษา พหูพจน์ และบันทึกจากเครื่องเจ้าห้อง', () => {
  const log = line`${'A'} ตกรอบ อันดับ ${3}`, hand = line`มือ #${7}: ${[line`${'A'} ได้ ${100}${''}`, line`${'B'} ได้ ${50}${''}`]}${line` (เปิดสองรอบ)`}`;
  try {
    setLang('en');
    assert.equal(tr`${1} คน`, '1 player');
    assert.equal(tr`${4} คน`, '4 players');
    assert.equal(tr`${2} คน|ถึงเงิน`, '2 KOs');
    assert.equal(trLine(log), 'A is out in 3rd place');
    assert.equal(trLine(hand), 'Hand #7: A wins 100, B wins 50 (run twice)');
    assert.equal(trLine('ข้อความเก่าที่เก็บไว้'), 'ข้อความเก่าที่เก็บไว้');
    assert.equal(tr('ไม่มีคำแปลนี้|หมายเหตุ'), 'ไม่มีคำแปลนี้');
  } finally { setLang('th'); }
  assert.equal(tr`${2} คน|ถึงเงิน`, '2 คน');
  assert.equal(trLine(log), 'A ตกรอบ อันดับ 3');
  assert.equal(trLine(hand), 'มือ #7: A ได้ 100, B ได้ 50 (เปิดสองรอบ)');
});

// ผลแบบประเมินที่ส่งให้ผู้ดูแล และสรุปในหน้าผู้ดูแล
import './env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { test as paper, grade, LEVELS } from '../study/questions.js';
import { sender, sheet } from '../study/send.js';
import { sumLevels } from '../js/levels.js';
import { byLevel } from '../js/levelrank.js';

test('ใบผล: ตรงกับกฎของฐานข้อมูล และหัวข้อที่พลาดครบ', () => {
  const qs = paper(), got = qs.map((q, i) => i % 3 ? q.right : -1), t = { ...grade(qs, got), qs, got }, s = sheet(t, 75.4);
  assert.equal(s.secs, 75); assert.equal(s.by.reduce((a, b) => a + b), 20 - s.miss.split(',').length);
  const all = sheet({ level: 0, by: [0, 0, 0, 0, 0], got: [], qs: LEVELS.flatMap(l => Object.keys(l)).map(type => ({ type, right: 0 })) }, 1e9);
  assert.match(all.miss, /^[a-zA-Z,]{1,200}$/); assert.equal(all.secs, 86400);
});
test('สรุปของผู้ดูแล', () => {
  const s = sumLevels([{ level: 0, miss: 'outs,akq' }, { level: 2, miss: 'akq' }, { level: 5, miss: '' }]);
  assert.deepEqual(s.at, [1, 0, 1, 0, 0, 1]); assert.deepEqual(s.miss, [['akq', 2], ['outs', 1]]);
});
test('ส่งซ้ำหลังเน็ตหลุด: ใบที่เซิร์ฟเวอร์รับไปแล้วถือว่าส่งแล้ว', async () => {
  const codes = ['offline', 'denied'], send = sender(async () => { throw Object.assign(new Error(), { code: codes.shift() }); });
  await assert.rejects(send()); await send();
  await assert.rejects(sender(async () => { throw Object.assign(new Error(), { code: 'denied' }); })());
});
test('อันดับ: ระดับ แล้วข้อที่ถูก แล้วเวลา', () => {
  const l = [{ n: 1, level: 1, ok: 15, secs: 10 }, { n: 2, level: 2, ok: 9, secs: 900 }, { n: 3, level: 1, ok: 15, secs: 9 }, { n: 4, level: 1, ok: 16, secs: 99 }];
  assert.deepEqual(l.sort(byLevel).map(x => x.n), [2, 4, 3, 1]);
});

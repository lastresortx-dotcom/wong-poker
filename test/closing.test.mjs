import './env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { closing, markAt } from '../js/closing.js';
import { Table } from '../js/engine.js';

const cfg = o => ({ mode: 'tournament', lateUntil: 0, rebuyMax: 0, rebuyUntil: 6, addonAt: 0, addonStack: 500, ...o });

test('เตือนก่อนปิด: เฉพาะ level สุดท้ายของสิ่งที่เปิดไว้', () => {
  const at = (level, o) => closing({ level, cfg: cfg(o) });
  assert.equal(at(5, {}), null); // ไม่ได้เปิด rebuy แม้มีเลข rebuyUntil ค้างอยู่
  assert.equal(at(2, { lateUntil: 4 }), null); assert.equal(at(4, { lateUntil: 4 }), null);
  assert.deepEqual(at(3, { lateUntil: 4 }), { level: 4, late: true, rebuy: false, addon: null });
  assert.deepEqual(at(3, { lateUntil: 4, rebuyMax: 1, rebuyUntil: 4, addonAt: 4 }), { level: 4, late: true, rebuy: true, addon: { chips: 500, at: 4 } });
  assert.equal(at(5, { rebuyMax: 1, addonAt: 4 }).addon, null); // add-on ผ่านไปแล้ว
  assert.equal(at(3, { mode: 'cash', lateUntil: 4 }), null);
});

test('เตือนก่อนปิด: เหลือ 3 นาที 1 นาที และ level สั้นไม่เตือนซ้อน', () => {
  assert.deepEqual([900, 181, 180, 61, 60, 1].map(s => markAt(s, 15)), [0, 0, 180, 180, 60, 60]);
  assert.deepEqual([180, 61, 60].map(s => markAt(s, 3)), [0, 0, 60]);
  assert.deepEqual([60, 1].map(s => markAt(s, 1)), [0, 0]);
});

test('เตือนก่อนปิด: ตรงกับช่วงที่ engine ปิดรับจริง', () => {
  const t = Table.create({ mode: 'tournament', sb: 10, stack: 1000, turnSec: 180, levelMin: 1, lateUntil: 2, rebuyMax: 1, rebuyUntil: 2 });
  t.join('a', 'A'); t.join('b', 'B'); t.start(0);
  let now = 0, told = 0;
  while (t.lateOpen || t.rebuyOpen) {
    now += 500; t.tick(now);
    const s = t.s, c = closing(t.viewFor('p1', now));
    if (c) { told++; assert.ok(t.lateOpen && t.rebuyOpen && s.level === 1); } // ตอนเตือนต้องยังซื้อได้อยู่
    if (s.turn) t.act(s.turn, t.options(t.byId(s.turn)).toCall ? 'fold' : 'check', 0, now);
    assert.ok(now < 1e6);
  }
  assert.ok(told > 0); assert.equal(t.s.level, 2);
});

import './env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { CHECK, PLAN, average, dailyAdd, dailyResult, dailySpot, dailyState, dayBefore, monthBefore, monthBoard, dayOf, dice, grid } from '../js/daily.js';
import { jamTable } from '../js/train.js';
import text from '../js/jam.js';

const table = jamTable(text), QUICK = PLAN.map((d, i) => i).filter(i => PLAN[i] !== 'river');
const cook = (day, i) => { const job = dailySpot(day, i); for (;;) { const r = job.next(); if (r.done) return r.value; } };
const days = n => Array.from({ length: n }, (_, i) => dayOf(Date.UTC(2027, 0, 1 + i)));

test('Daily Quiz: วันเปลี่ยนตอนเที่ยงคืนเวลาไทย', () => {
  assert.equal(dayOf(Date.UTC(2026, 11, 28, 16, 59)), '2026-12-28');
  assert.equal(dayOf(Date.UTC(2026, 11, 28, 17, 0)), '2026-12-29');
  assert.equal(dayBefore('2027-01-01'), '2026-12-31');
  assert.equal(dayBefore('2028-03-01'), '2028-02-29');
});

test('Daily Quiz: ลำดับสุ่มจากข้อความคงที่ทุกเครื่อง', () => {
  const r = dice('2026-12-28/0'), l = [r(), r(), r()], again = dice('2026-12-28/0');
  assert.deepEqual(l, [again(), again(), again()]);
  assert.ok(l.every(x => x >= 0 && x < 1));
  assert.ok(dice('2026-12-28/1')() !== l[0]);
  const many = dice('กระจาย'), n = [0, 0, 0, 0];
  for (let i = 0; i < 8000; i++) n[Math.floor(many() * 4)]++;
  assert.ok(n.every(x => x > 1800 && x < 2200), n.join(' '));
});

test('Daily Quiz: วันเดียวกันได้ชุดเดียวกัน คนละวันได้คนละชุด', () => {
  const set = day => JSON.stringify(QUICK.map(i => dailySpot(day, i, table)));
  const all = days(30).map(set);
  assert.equal(new Set(all).size, 30);
  assert.equal(set(days(1)[0]), all[0]);
});

test('Daily Quiz: ทุกข้อมีคำตอบถูกและผิดชัดเจน ไม่มีก้ำกึ่ง', () => {
  for (const day of days(60)) for (const i of QUICK) {
    const s = dailySpot(day, i, table), where = `${day} ข้อ ${i + 1}`;
    assert.equal(s.drill, PLAN[i], where);
    const got = (s.choices || [true, false]).map(a => CHECK[s.drill](s, a).result);
    assert.equal(got.filter(x => x === 'right').length, 1, where);
    assert.ok(!got.includes('edge'), where);
  }
});

test('Daily Quiz: ข้อ river คำนวณสองรอบได้โจทย์และคำตอบเดียวกัน', () => {
  const a = cook('2026-12-28', PLAN.length - 1), b = cook('2026-12-28', PLAN.length - 1);
  assert.equal(JSON.stringify(a), JSON.stringify(b));
  assert.ok(a.acts.some((_, i) => CHECK.river(a, i).result === 'right') && a.acts.some((_, i) => CHECK.river(a, i).result === 'wrong'));
});

test('Daily Quiz: ข้อ river ออกเหมือนกันทุกเบราว์เซอร์', () => { // ค่าที่จดไว้จาก Node เปิด /test/ ใน Safari หรือ Firefox แล้วต้องได้เท่ากัน ถ้าตั้งใจแก้ river.js ค่อยจดใหม่
  const s = cook('2027-01-01', PLAN.length - 1);
  assert.equal([...s.cards, ...s.board, s.pot, ...s.acts.map(a => `${a.name} ${a.ev.toFixed(6)}`)].join(' '), 'Ts 7s 7c Kh Td Ks Qd 23.1 check 0.205564 bet -4.108273 bet -7.973729 bet -10.340250');
});

const finish = s => { while (s.a.length < PLAN.length) s = dailyAdd(s, true, s.a.length % 5 > 0); return s; };

test('Daily Quiz: จำคำตอบ ทำต่อได้ และนับวันติดกัน', () => {
  let s = dailyState(null, '2026-12-28');
  assert.deepEqual([s.a.length, s.run], [0, 0]);
  s = dailyAdd(dailyAdd(s, false, true), 12, false);
  const back = dailyState(JSON.parse(JSON.stringify(s)), '2026-12-28'); // เปิดใหม่วันเดิม ทำต่อจากข้อเดิม
  assert.deepEqual([back.a, back.ok, back.run], [[false, 12], [1, 0], 0]);
  s = finish(back);
  assert.deepEqual([s.ok.length, s.run, s.last], [10, 1, '2026-12-28']);
  s = dailyState(s, '2026-12-29');
  assert.deepEqual([s.a.length, s.run], [0, 1]); // ยังไม่ทำของวันนี้ แต่ยังไม่ขาด
  s = finish(s);
  assert.equal(s.run, 2);
  assert.equal(dailyState(s, '2026-12-29').run, 2);
  assert.equal(dailyState(s, '2026-12-31').run, 0); // เว้นไปหนึ่งวัน เริ่มใหม่
  assert.equal(finish(dailyState(s, '2026-12-31')).run, 1);
});

test('Daily Quiz: ข้อมูลในเครื่องเสียก็เริ่มใหม่ได้', () => {
  for (const bad of [null, {}, 'x', 5, [], { day: '2026-12-28', a: [1, 2], ok: [1] }, { day: '2026-12-28', a: 'ab', ok: 'cd' }, { day: '2026-12-28', a: Array(11).fill(1), ok: Array(11).fill(1) }, { last: '2026-12-28', run: 'x' }]) {
    const s = dailyState(bad, '2026-12-28');
    assert.deepEqual([s.day, s.a, s.ok, s.run], ['2026-12-28', [], [], 0]);
  }
  assert.equal(grid([1, 0, 1]), '🟩🟥🟩');
});

const month = (...l) => Object.fromEntries(l.map((n, i) => [i + 1, n]));

test('ตารางคะแนน: เฉลี่ยทุกวันที่เล่น เกิน 10 วันคิดแค่ 10 วันที่ดีที่สุด', () => {
  assert.equal(average([8]), 8);
  assert.equal(average([8, 10]), 9);
  assert.equal(average([0, ...Array(9).fill(10)]), 9); // ครบ 10 พอดี วันที่พลาดยังนับ
  assert.equal(average([1, 2, ...Array(10).fill(9)]), 9);
  assert.equal(monthBefore('2027-01'), '2026-12');
});

test('ตารางคะแนน: ครบ 10 วันขึ้นก่อน แล้วเรียงตามเฉลี่ย จำนวนวัน และอันดับร่วม', () => {
  const l = monthBoard([{ pid: 'a', name: 'A', d: month(10) }, { pid: 'b', name: 'B', d: month(5, 5) }, { pid: 'd', name: 'D', d: month(4, 6) }, { pid: 'c', name: 'C', d: month(...Array(10).fill(4)) }, { pid: 'e', name: 'E', d: {} }, { pid: 'f', name: 'F', d: month(5) }]);
  assert.deepEqual(l.map(x => [x.pid, x.rank, x.full]), [['c', 1, true], ['a', 2, false], ['b', 3, false], ['d', 3, false], ['f', 5, false]]);
});

test('ตารางคะแนน: ส่งเฉพาะผลที่ครบของวันนี้หรือเมื่อวาน', () => {
  const s = finish(dailyState(null, '2026-12-31'));
  assert.deepEqual(dailyResult(s, '2026-12-31'), { day: '2026-12-31', n: 8 });
  assert.deepEqual(dailyResult(s, '2027-01-01'), { day: '2026-12-31', n: 8 });
  assert.equal(dailyResult(s, '2027-01-02'), null);
  assert.equal(dailyResult(dailyAdd(dailyState(null, '2026-12-31'), 1, true), '2026-12-31'), null);
  assert.equal(dailyResult({}, '2026-12-31'), null);
});

import './env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { FEW, readStyle, sumStyle, usualOf } from '../js/style.js';

const hands = (n, seats, bomb = false) => Array.from({ length: n }, () => ({ bomb, seats: Array(seats).fill({}) }));
const says = (h, v, r, seats = 6) => readStyle({ h, v: Math.round(h * v), r: Math.round(h * r) }, usualOf(hands(h, seats))).join(' ');

test('สถิติส่วนตัว: รวมหลายเกม ช่องที่ขาดนับเป็นศูนย์', () => {
  assert.deepEqual(sumStyle([{ id: 'a', h: 10, v: 3, r: 1, s: 2, sw: 1, name: 'x' }, { h: 5, v: 1 }]), { h: 15, v: 4, r: 1, s: 2, sw: 1 });
  assert.deepEqual(sumStyle([]), { h: 0, v: 0, r: 0, s: 0, sw: 0 });
});

test('สถิติส่วนตัว: ช่วงทั่วไปตามจำนวนคนบนโต๊ะ คนน้อยเล่นกว้างกว่า', () => {
  const at = n => usualOf(hands(3, n));
  for (let n = 3; n <= 10; n++) for (const k of ['v', 'r']) for (const i of [0, 1]) assert.ok(at(n)[k][i] < at(n - 1)[k][i], `${n} คน`);
  for (let n = 2; n <= 10; n++) assert.ok(at(n).v[0] < at(n).v[1] && at(n).r[0] < at(n).r[1] && at(n).r[1] < at(n).v[1]);
  const mix = usualOf([...hands(5, 9), ...hands(5, 2), ...hands(20, 3, true)]); // bomb pot ไม่นับ
  assert.ok(Math.abs(mix.v[0] - (at(9).v[0] + at(2).v[0]) / 2) < 1e-9);
  assert.equal(usualOf([]), null); assert.equal(usualOf(hands(4, 6, true)), null);
});

test('สถิติส่วนตัว: อ่านสไตล์ได้ตรง และไม่ตัดสินจากมือน้อยเกินไป', () => {
  assert.equal(says(FEW - 1, 1, 0), 'few');
  assert.equal(readStyle({ h: 100, v: 20, r: 15 }, null).join(), 'few');
  assert.equal(says(200, .25, .19), 'fine');
  assert.equal(says(200, .5, .1), 'loose passive');
  assert.equal(says(200, .5, .42), 'loose wild');
  assert.equal(says(200, .08, .07), 'tight');
  assert.equal(says(200, .25, .05), 'passive');
  assert.equal(says(200, 0, 0), 'tight');
  assert.equal(says(200, .5, .38, 2), 'fine'); // เล่นสองคนลงเงินครึ่งหนึ่งเป็นเรื่องปกติ
  assert.equal(says(30, .34, .2), 'fine'); // เกินช่วงนิดเดียวจากไม่กี่มือ ยังไม่นับว่าหลุด
});

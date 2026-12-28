import test from 'node:test';
import assert from 'node:assert/strict';
import { topOf, remember } from '../js/top.js';

const list = [...'abcdefgh'], base = [...'bdfgh'];

test('ปุ่มใช้บ่อย: ยังไม่เคยส่งได้ชุดเริ่มต้น ส่งแล้วขึ้นมาแทน และเรียงตามรายการเดิม', () => {
  assert.deepEqual(topOf(list, base, []), base);
  assert.deepEqual(topOf(list, base, ['a']), [...'abdfg']);
  assert.deepEqual(topOf(list, base, [...'hhcca']), [...'abcdh']);
  assert.deepEqual(topOf(list, base, ['ไม่มีแล้ว']), base);
});

test('ปุ่มใช้บ่อย: จำแค่ช่วงหลัง ของที่เลิกใช้หลุดไป', () => {
  let used = [];
  for (let i = 0; i < 30; i++) used = remember(used, 'a');
  for (let i = 0; i < 40; i++) used = remember(used, 'h');
  assert.equal(used.length, 40);
  assert.deepEqual(topOf(list, base, used), base);
});

import './env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { FEATURES, features, firstUse, gameCount, startOf, visits } from '../js/usage.js';

const now = Date.parse('2026-12-28T18:30:00Z'); // 01:30 ของวันที่ 29 เวลาไทย
const at = s => Date.parse(s + '+07:00');

test('ภาพรวมกลุ่ม: วันเริ่มเที่ยงคืนเวลาไทย และ 7 วันนับรวมวันนี้', () => {
  assert.equal(startOf(1, now), at('2026-12-29T00:00:00'));
  assert.equal(startOf(7, now), at('2026-12-23T00:00:00'));
});

test('ภาพรวมกลุ่ม: นับคนเข้าเว็บจากเวลาล่าสุด คนไม่มีข้อมูลอยู่ท้าย', () => {
  const players = ['a', 'b', 'c', 'd'].map(id => ({ id, name: id.toUpperCase() }));
  const seen = [{ id: 'b', at: new Date(at('2026-12-28T23:59:00')) }, { id: 'c', at: new Date(at('2026-12-29T00:00:00')) }, { id: 'd', at: new Date(at('2026-12-22T23:59:00')) }, { id: 'gone', at: new Date(now) }];
  const v = visits(players, seen, now);
  assert.deepEqual(v.list.map(p => p.id), ['c', 'b', 'd', 'a']);
  assert.equal(v.list[3].at, null);
  assert.deepEqual([v.today, v.week], [1, 2]);
  assert.deepEqual(gameCount([{ at: now }, { at: at('2026-12-28T20:00:00') }, { at: at('2026-12-01T20:00:00') }], now), { today: 1, week: 2 });
});

test('ภาพรวมกลุ่ม: รวมยอดฟีเจอร์ 7 วันกับ 30 วัน ใช้บ่อยสุดขึ้นก่อน', () => {
  const f = features([{ id: '2026-12-29', quiz: 2 }, { id: '2026-12-23', quiz: 1, coach: 4 }, { id: '2026-12-22', rank: 9 }], now);
  assert.deepEqual(f.slice(0, 3), [{ what: 'coach', week: 4, month: 4 }, { what: 'quiz', week: 3, month: 3 }, { what: 'rank', week: 0, month: 9 }]);
  assert.equal(f.length, FEATURES.length);
});

test('ภาพรวมกลุ่ม: หนึ่งคนนับวันละครั้งต่อฟีเจอร์', () => {
  const a = firstUse(null, 'p', '2026-12-28', 'quiz');
  assert.deepEqual(a, { pid: 'p', day: '2026-12-28', list: ['quiz'] });
  assert.equal(firstUse(a, 'p', '2026-12-28', 'quiz'), null);
  assert.deepEqual(firstUse(a, 'p', '2026-12-28', 'rank').list, ['quiz', 'rank']);
  assert.deepEqual(firstUse(a, 'p', '2026-12-29', 'quiz').list, ['quiz']);
  assert.deepEqual(firstUse(a, 'other', '2026-12-28', 'quiz').list, ['quiz']);
  assert.equal(firstUse(null, 'p', '2026-12-28', 'nope'), null);
});

test('ภาพรวมกลุ่ม: รายชื่อฟีเจอร์ในกฎของฐานข้อมูลตรงกับในโค้ด', async () => {
  const rules = await (await fetch(new URL('../firestore.rules', import.meta.url))).text(), part = rules.slice(rules.indexOf('match /usage/'), rules.indexOf('match /live/'));
  const lists = [...part.matchAll(/hasOnly\(\[(.+?)\]\)/g)].map(m => m[1].replaceAll("'", '').split(', '));
  assert.deepEqual(lists, [FEATURES, FEATURES]);
  assert.deepEqual([...part.matchAll(/d\.get\('(\w+)', 0\)/g)].map(m => m[1]), FEATURES);
});

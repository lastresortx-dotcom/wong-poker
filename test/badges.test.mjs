import './env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { badgesFor, badgeSpan, crownOf, okBadges } from '../js/badges.js';
import { room } from './line.mjs';

const NOW = +new Date(2027, 1, 10, 20), at = (m, d) => +new Date(2027, m, d, 20), days = n => Object.fromEntries(Array.from({ length: n }, (_, i) => [i + 1, 5]));
const tour = (when, kos = {}, more) => ({ at: when, mode: 'tournament', entries: 5, prizes: false, bounty: 'off', ...more,
  players: Object.fromEntries(['a', 'b', 'c', 'd', 'e'].map((pid, i) => [pid, { place: i + 1, pts: 5 - i, kos: kos[pid] || 0 }])) });

test('เหรียญตรา: มงกุฎเป็นของแชมป์ Grand Final ไม่ใช่คนคะแนนนำ', () => {
  assert.equal(badgesFor([tour(at(0, 5))], [], NOW).size, 0);
  assert.deepEqual([...badgesFor([tour(at(0, 5)), tour(at(1, 7), {}, { final: '2027-01', done: true })], [], NOW)], [['a', ['champ']], ['b', ['second']], ['c', ['third']]]);
  assert.deepEqual([...badgesFor([tour(+new Date(2026, 11, 5))], [], NOW)], [['a', ['champ']], ['b', ['second']], ['c', ['third']]]); // ยังไม่ได้ชิง แชมป์ธันวาคมครองต่อ
  assert.equal(badgesFor([tour(+new Date(2026, 11, 5), {}, { entries: 4 })], [], NOW).size, 0); // ทัวร์เล็กไม่นับคะแนนเดือน
});
test('เหรียญตรา: Daily Quiz ครบ 10 วัน และน็อก 3 ครั้งในทัวร์เดียว', () => {
  assert.deepEqual([...badgesFor([], [{ pid: 'x', d: days(10) }, { pid: 'y', d: days(9) }, { pid: 'z' }, { pid: 'y', d: days(1) }], NOW)], [['x', ['quiz']]]);
  const out = badgesFor([tour(at(1, 1), { c: 3, d: 2 }), tour(at(1, 2), { d: 2 }), { ...tour(at(1, 3), { e: 9 }), mode: 'cash' }], [], NOW);
  assert.deepEqual([...out], [['c', ['ko']]]);
});
test('เหรียญตรา: ช่วงที่ต้องอ่าน และรหัสที่ไม่รู้จักไม่โชว์', () => {
  assert.deepEqual(badgeSpan(NOW), { from: Date.UTC(2026, 11, 1) - 7 * 36e5, months: ['2027-01', '2027-02'] });
  assert.deepEqual(okBadges(['ko', 'x', 'champ']).map(b => b[0]), ['champ', 'ko']);
  assert.deepEqual([['ko', 'champ'], ['second'], ['quiz', 'third'], ['ko'], undefined].map(badges => crownOf({ badges })), [1, 2, 3, 0, 0]);
  assert.deepEqual([undefined, null, 'ko', {}].flatMap(okBadges), []);
});
test('เหรียญตรา: ทุกจอเห็นเหมือนกัน น็อกครบในทัวร์ได้ทันที และไม่ค้างในเกม cash', async () => {
  const r = await room({ mode: 'tournament' });
  try {
    const t = r.host.table, [a, b] = t.s.players;
    r.host.badges.set(t.s.accounts[b.token].pid, ['quiz']);
    a.kos = 2; b.kos = 3;
    const see = token => r.host.viewOf(token, Date.now()).players.map(p => p.badges);
    assert.deepEqual(see(a.token), [undefined, ['quiz', 'ko']]);
    assert.deepEqual(see(b.token), see(a.token));
    b.kos = 0; assert.deepEqual(see(a.token)[1], ['quiz', 'ko']); // ทัวร์ถัดไปยังอยู่
    t.s.cfg.mode = 'cash'; a.kos = 5; assert.equal(see(a.token)[0], undefined);
  } finally { r.stop(); }
});

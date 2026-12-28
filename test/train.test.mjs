import './env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HANDS, STACKS, OPENS, combosOf, handOf, dealHand, range, percent, order, verdict, jamTable, jamSpot, jamCheck, openSpot, openCheck, oddsSpot, oddsCheck, outsOf, shortcut, addScore, blankScore, whereOf, weak } from '../js/train.js';
import text from '../js/jam.js';

const at = n => HANDS.indexOf(n);
const seeded = (s = 7) => () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };
const table = jamTable(text);
const share = evs => percent(k => evs[k] > 0 ? 1 : 0);

test('ฝึก: ไพ่ 169 แบบครบ 1326 คู่ และจำแบบของไพ่จริงได้', () => {
  assert.equal(new Set(HANDS).size, 169);
  assert.equal(HANDS.reduce((t, _, k) => t + combosOf(k), 0), 1326);
  assert.equal(HANDS[handOf(['7d', 'Ad'])], 'A7s');
  assert.equal(HANDS[handOf(['Tc', 'Ts'])], 'TT');
  assert.equal(HANDS[handOf(['2h', 'Kd'])], 'K2o');
  const r = seeded();
  for (let k = 0; k < 169; k++) { const c = dealHand(k, r); assert.equal(handOf(c), k); assert.ok(c[0] !== c[1]); }
});

test('ฝึก: อ่านช่วงมือแบบย่อ', () => {
  const names = t => [...range(t)].map(k => HANDS[k]).sort().join(' ');
  assert.equal(names('QQ+'), 'AA KK QQ');
  assert.equal(names('ATs+'), 'AJs AKs AQs ATs');
  assert.equal(names('77-55 A5s-A4s KQo'), '55 66 77 A4s A5s KQo');
  let bad = 0; try { range('ZZ'); } catch { bad++; }
  assert.equal(bad, 1);
});

test('ฝึก: ชื่อตำแหน่งเรียงตามลำดับพูด', () => {
  assert.deepEqual(order(2), ['BTN', 'BB']);
  assert.deepEqual(order(3), ['BTN', 'SB', 'BB']);
  assert.deepEqual(order(9).slice(-4), ['CO', 'BTN', 'SB', 'BB']);
  assert.equal(order(9)[0], 'UTG'); assert.equal(order(9).length, 9);
});

test('ฝึก all-in: ตารางสมเหตุสมผลทุกช่อง', () => {
  for (const ante of [false, true]) for (const s of STACKS) for (let k = 1; k <= 8; k++) {
    const push = table.push(ante, s, k), where = `ante ${ante} ${s} BB คนหลัง ${k}`;
    assert.ok(push.every(Number.isFinite), where);
    for (const n of ['AA', 'KK', 'QQ', 'AKs']) assert.equal(verdict(push[at(n)]), 'play', `${where} ${n}`);
    if (k > 2) for (const n of ['72o', '32o', '83o']) assert.equal(verdict(push[at(n)]), 'fold', `${where} ${n}`);
    if (k > 1) assert.ok(share(push) < share(table.push(ante, s, k - 1)) + 1, where + ' คนหลังเยอะต้องแคบลง');
    for (let i = 0; i < k; i++) {
      const call = table.call(ante, s, k, i);
      for (const n of ['AA', 'KK', 'QQ']) assert.equal(verdict(call[at(n)]), 'play', `${where} call ${i} ${n}`);
      if (i < k - 2) assert.ok(share(call) < share(push) + 3, // blind ลงไปแล้วบางส่วนจึง call กว้างได้
        `${where} call ${i} ไม่ควรกว้างกว่าคนเปิด`);
    }
  }
  // stack ลึกขึ้นต้องเลือกมือขึ้น และ ante ทำให้เล่นกว้างขึ้น
  assert.ok(share(table.push(true, 12, 8)) < share(table.push(true, 6, 8)));
  for (const k of [1, 3, 8]) assert.ok(share(table.push(true, 10, k)) > share(table.push(false, 10, k)));
});

test('ฝึก all-in: ตัวต่อตัว 10 BB ใกล้กับตาราง Nash ที่เผยแพร่กัน (58% / 37%)', () => {
  assert.ok(Math.abs(share(table.push(false, 10, 1)) - 58) < 2.5);
  assert.ok(Math.abs(share(table.call(false, 10, 1, 0)) - 37.5) < 2.5);
});

test('ฝึก all-in: โจทย์กับการตรวจ', () => {
  const r = seeded(3);
  for (let i = 0; i < 600; i++) {
    const o = { seats: [2, 3, 6, 9][i % 4], stack: ['any', 'low', 'mid', 'high'][i % 3], ante: i % 2 === 0, kind: ['both', 'push', 'call'][i % 3] }, s = jamSpot(table, o, r), best = verdict(s.evs[s.hand]);
    assert.equal(s.seats.length, o.seats); assert.ok(s.me < o.seats);
    if (s.kind === 'call') assert.ok(s.shover < s.me); else { assert.equal(s.shover, null); assert.ok(s.me < o.seats - 1); }
    if (o.kind !== 'both') assert.equal(s.kind, o.kind);
    const yes = jamCheck(s, true), no = jamCheck(s, false);
    if (best === 'edge') { assert.equal(yes.result, 'edge'); assert.equal(no.result, 'edge'); assert.equal(yes.lost + no.lost, 0); }
    else { assert.ok(yes.result !== no.result); assert.equal(yes.result, best === 'play' ? 'right' : 'wrong'); assert.ok(yes.lost + no.lost === Math.abs(s.evs[s.hand])); }
  }
});

test('ฝึกเปิดไพ่: ยิ่งใกล้ปุ่มยิ่งเปิดกว้าง และมือที่เปิดได้จากต้นโต๊ะเปิดได้จากท้ายโต๊ะด้วย', () => {
  const v = { play: 1, edge: .5, fold: 0 };
  for (const [game, rows] of Object.entries(OPENS)) {
    for (let k = 8; k > 2; k--) {
      assert.ok(percent(h => v[rows[k][h]]) < percent(h => v[rows[k - 1][h]]), `${game} ${k}`);
      for (let h = 0; h < 169; h++) assert.ok(v[rows[k][h]] <= v[rows[k - 1][h]], `${game} ${k} ${HANDS[h]}`);
    }
    assert.equal(rows[8][at('AA')], 'play'); assert.equal(rows[2][at('72o')], 'fold');
  }
  for (let k = 2; k <= 8; k++) assert.ok(percent(h => v[OPENS.tour[k][h]]) > percent(h => v[OPENS.cash[k][h]]), 'มี ante ต้องกว้างกว่า ' + k);
  const r = seeded(5);
  for (let i = 0; i < 300; i++) {
    const s = openSpot({ seats: i % 2 ? 9 : 6, game: i % 3 ? 'tour' : 'cash' }, r), yes = openCheck(s, true).result, no = openCheck(s, false).result;
    assert.ok(s.seats[s.me] !== 'BB'); assert.ok(yes === 'edge' ? no === 'edge' : yes !== no);
  }
});

test('ฝึก odds: โจทย์ตอบได้จริง ตัวเลือกไม่ซ้ำ มีข้อถูกข้อเดียว', () => {
  const r = seeded(11);
  for (let i = 0; i < 60; i++) {
    const s = oddsSpot({ kind: ['chance', 'outs', 'price'][i % 3] }, r), used = [...s.cards, ...s.other, ...s.board];
    assert.equal(new Set(used).size, used.length);
    if (s.choices) {
      assert.equal(new Set(s.choices).size, 4); assert.equal(s.choices.filter(c => oddsCheck(s, c).result === 'right').length, 1);
      assert.ok(s.choices.every(c => c > 0 && c < 100));
    } else { assert.ok(oddsCheck(s, true).result !== oddsCheck(s, false).result); assert.equal(s.ev > 0, s.right); }
  }
});

test('ฝึก odds: นับ outs และสูตรลัด', () => {
  // flush draw กับ overcard สองใบ เจอคู่ 9: ดอกโพดำ 9 ใบ + A อีก 3 + K อีก 3
  const spot = { cards: ['As', 'Ks'], other: ['9h', '9d'], board: ['2s', '7s', 'Jd', '4c'] }, { win, tie } = outsOf(spot.cards, spot.other, spot.board);
  assert.equal(win.length, 15); assert.equal(tie.length, 0);
  assert.deepEqual(shortcut(spot), { outs: 15, times: 2, add: 0, guess: 30 });
  assert.equal(shortcut({ ...spot, cards: spot.other, other: spot.cards }), null); // นำอยู่แล้วไม่ต้องนับ
  // เหลือสองใบ: ไม่เกิน 9 คูณ 4 เกินนั้นคูณ 3 บวก 9
  assert.deepEqual(shortcut({ ...spot, board: ['2s', '7s', 'Jd'] }), { outs: 15, times: 3, add: 9, guess: 54 });
  assert.deepEqual(shortcut({ cards: ['As', '3s'], other: ['Kh', 'Kd'], board: ['2s', '7s', 'Jd'] }), { outs: 12, times: 3, add: 9, guess: 45 });
  assert.deepEqual(shortcut({ cards: ['5s', '3s'], other: ['Kh', 'Kd'], board: ['Qs', '8s', 'Jd'] }), { outs: 9, times: 4, add: 0, guess: 36 });
  assert.deepEqual(shortcut({ cards: ['9c', 'Th'], other: ['Ah', 'Ad'], board: ['8s', '7d', '2c'] }), { outs: 8, times: 4, add: 0, guess: 32 });
});

test('ฝึก: จดผล ติดกัน และจุดที่พลาดบ่อย', () => {
  let s = blankScore();
  for (const [w, result, lost] of [['push:UTG', 'right', 0], ['push:UTG', 'wrong', .4], ['push:UTG', 'wrong', .2], ['call:BB', 'edge', 0], ['call:BB', 'right', 0], ['call:BB', 'right', 0]]) s = addScore(s, w, { result, lost });
  assert.equal(s.n, 6); assert.equal(s.ok, 4); assert.equal(s.lost, .6); assert.equal(s.run, 3); assert.equal(s.best, 3);
  assert.deepEqual(weak(s), [{ k: 'push:UTG', n: 3, ok: 1 }]);
  assert.equal(addScore('พัง', 'x', { result: 'right', lost: 0 }).n, 1);
  assert.equal(whereOf({ drill: 'jam', kind: 'call', seats: ['BTN', 'BB'], me: 1 }), 'call:BB');
});

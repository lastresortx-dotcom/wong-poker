// เงินรางวัลในตัววิเคราะห์มือ: มูลค่าชิป ค่าหัว และคำตัดสินใกล้ได้เงิน
import './env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { Table, randomInt } from '../js/engine.js';
import { gameDoc, newGame, recordHand } from '../js/stats.js';
import { logHand, readHands } from '../js/hands.js';
import { replay, review } from '../js/coach.js';
import { why } from '../js/coachui.js';
import { equityTable, Money, prizesOf } from '../js/icm.js';
import { HANDS, jamTable, order } from '../js/train.js';
import jamText from '../js/jam.js';
import eqText from '../js/eq2.js';

const jam = jamTable(jamText), eq = equityTable(eqText), id = n => HANDS.indexOf(n), sum = l => l.reduce((a, b) => a + b, 0);
const near = (x, y, d = .005) => assert.ok(Math.abs(x - y) <= d, `${x} ควรใกล้ ${y}`);
const NAME = { f: 'Fold', x: 'Check', c: 'Call', r: 'Raise', j: 'All-in' };
// ชิปเป็น BB เรียงจาก button, name = มือแบบ 'AKo'
function hand({ stacks, me, name, line, prizes = [50, 30, 20], ko = 'off', heads, others = [], more = {} }) {
  const n = stacks.length, l = order(n), names = [...l.slice(-3), ...l.slice(0, -3)], cards = [name[0] + 's', name[1] + (name[2] === 's' ? 's' : 'd')];
  const acts = [[1, 'SB', 50], [2, 'BB', 100], [2, 'Ante', 100]].map(([who, name, to]) => ({ street: 0, who, name, to, auto: false }));
  for (const x of line.split(', ')) { const m = /^(\S+) (\w)([\d.]*)$/.exec(x); assert.ok(names.includes(m[1]), m[1]); acts.push({ street: 0, who: names.indexOf(m[1]), name: NAME[m[2]], to: (m[3] || 0) * 100, auto: false }); }
  return { no: 7, sb: 50, bb: 100, ante: 100, each: 0, left: n + others.length, bomb: false, board: [], board2: null, pot: 0, rake: 0, me: names.indexOf(me), acts,
    ...(prizes && { pay: { prizes, ko }, others: others.map(x => x * 100) }), ...(heads && { heads }), seats: names.map((pos, i) => ({ name: pos, pos, stack: stacks[i] * 100, net: 0, cards: pos === me ? cards : null })), ...more };
}
const judge = (h, info) => { const j = review(h, { jam, eq, mode: 'tournament', paid: 3, ...info }); let x; while (!(x = j.next()).done); return x.value; };
const spot = (o, info) => { const h = hand(o), s = judge(h, info).spots.at(-1); return { ...s, text: why(s, replay(h).find(a => a.at === s.at)).join(' ') }; };

test('เงินรางวัล: ตารางโอกาสชนะตรงกับค่าที่รู้กัน', () => {
  for (const [a, b, x] of [['AA', 'KK', .8195], ['AKs', 'QQ', .4605], ['AKo', 'QQ', .4324], ['AKo', '22', .4735], ['AA', '72o', .8822], ['AA', 'AA', .5]]) { near(eq.eq(id(a), id(b)), x, .01); near(eq.eq(id(a), id(b)) + eq.eq(id(b), id(a)), 1, 1e-9); }
  const w = Array(169).fill(1); near(eq.vs(id('AA'), w), .852, .01); near(eq.vs(id('72o'), w), .346, .01); assert.equal(eq.vs(0, Array(169).fill(0)), null);
});

test('เงินรางวัล: มูลค่าชิป คนตกรอบ กองข้าง และค่าหัว', () => {
  const start = [1000, 1000, 1000, 1000], m = new Money({ start, prizes: [50, 30, 20], bb: 100 });
  m.value(start).forEach(x => near(x, 25, 1e-6)); m.value([2000, 0, 1000, 1000]).forEach((x, i) => near(x, [38.3333, 0, 30.8333, 30.8333][i], 1e-3));
  near(m.tax(0, 1), 25 / 38.3333 - .5, 1e-4); near(m.unit, 2.5, 1e-9); // ชิปเพิ่มสองเท่า เงินไม่ได้เพิ่มสองเท่า
  const two = new Money({ start: [1500, 500], prizes: [70, 30], bb: 100 }); near(two.value([1500, 500])[0], 60, 1e-6); near(two.tax(0, 1), 0, 1e-6); // สองคนสุดท้าย เหมือนคิดเป็นชิป
  near(sum(m.value([4000, 0, 0, 0])), 100, 1e-6);
  // กองข้าง: คนชิปน้อยชนะกองหลัก คนที่สองได้กองข้าง
  const s = new Money({ start: [300, 1000, 1000], prizes: [100], bb: 100 }); s.settle([0, 0, 0], [300, 1000, 1000], 0, { 0: 3, 1: 2, 2: 1 }).forEach((x, i) => near(x, [900, 1400, 0][i] / 23, 1e-6));
  // ชนะแล้วได้หัวเขา และหัวตัวเองมีค่าตามโอกาสเป็นแชมป์
  const b = pko => new Money({ start: [1000, 1000], prizes: [100], heads: [20, 20], pko, bb: 100 }).settle([0, 0], [1000, 1000], 0, { 0: 2, 1: 1 });
  assert.deepEqual([b(false), b(true)].map(l => l.map(x => Math.round(x * 1e4) / 1e4)), [[140, 0], [140, 0]]);
  const three = pko => new Money({ start: [1000, 1000, 1000], prizes: [100], heads: [30, 30, 30], pko, bb: 100 }).settle([0, 0, 1000], [1000, 1000, 0], 0, { 0: 2, 1: 1 })[0];
  near(three(false), 200 / 3 + 30 + 20, 1e-6); near(three(true), 200 / 3 + 15 + 45 * 2 / 3, 1e-6);
});

test('เงินรางวัล: ถ้าคนชนะได้หมด คำตอบต้องตรงกับตาราง all-in ที่คิดเป็นชิป', () => {
  for (const [me, line, behind] of [['UTG', 'UTG j10', 5], ['CO', 'UTG f, HJ f, CO j10', 3], ['BTN', 'UTG f, HJ f, CO f, BTN j10', 2], ['SB', 'UTG f, HJ f, CO f, BTN f, SB j10', 1]]) {
    const row = jam.push(true, 10, behind), wrong = [];
    for (const [k, name] of HANDS.entries()) {
      const { ev } = judge(hand({ stacks: Array(6).fill(10), me, name, line, prizes: [100], heads: Array(6).fill(0) })).spots[0]; // 0 = สองแบบไม่เห็นตรงกัน
      if (ev && Math.abs(ev - row[k]) > .3 && Math.abs(row[k]) < .6 || ev * row[k] < 0 && Math.abs(row[k]) > .15) wrong.push(`${name} ${row[k]} ${ev}`);
    }
    assert.deepEqual(wrong, [], me);
  }
});

test('เงินรางวัล: ใกล้ได้เงินต้องตามแน่นขึ้น มีค่าหัวตามหลวมขึ้น', () => {
  const o = { stacks: [10, 10, 10, 10], me: 'BB', line: 'CO j10, BTN f, SB f, BB c10' }, chips = { ...o, prizes: [100], heads: [0, 0, 0, 0] };
  let a = spot({ ...o, name: 'QTs' }), b = spot({ ...chips, name: 'QTs' });
  near(b.need, b.chip, 1e-6); assert.ok(a.need > a.chip + .1); near(a.chip, b.chip, 1e-9); assert.equal(a.k, 'miss'); assert.equal(a.best, 'fold'); assert.notEqual(b.k, 'miss'); assert.match(a.text, /ถ้านับแค่ชิป/); // คิดเป็นชิปคุ้ม คิดเป็นเงินไม่คุ้ม
  a = spot({ ...o, name: 'AA', line: 'CO j10, BTN f, SB f, BB f' }); assert.equal(a.k, 'miss'); assert.equal(a.best, 'play'); assert.ok(a.lost > 2 && a.lost < 8, String(a.lost)); // ไพ่ใหญ่สุด ใกล้เงินแค่ไหนก็ต้องตาม
  a = spot({ ...o, name: 'KTs', line: 'CO j10, BTN f, SB f, BB f' }); assert.ok(['good', 'right'].includes(a.k)); assert.ok(!a.icm);
  const ko = { ...o, stacks: [20, 20, 20, 10], name: 'T9s', line: 'CO j10, BTN f, SB f, BB f' }, plain = spot(ko), pko = spot({ ...ko, ko: 'pko', heads: [15, 15, 15, 15] });
  assert.ok(pko.need < plain.need - .05, `${pko.need} ${plain.need}`); assert.notEqual(plain.k, 'miss');
  // คนชิปเยอะโดนคนชิปน้อย all-in เสี่ยงน้อยกว่าสองคนชิปเยอะชนกัน
  assert.ok(spot({ ...o, stacks: [10, 10, 40, 5], name: 'AJo', line: 'CO j5, BTN f, SB f, BB c5' }).need < spot({ ...o, stacks: [5, 5, 40, 40], name: 'AJo', line: 'CO j40, BTN f, SB f, BB c40' }).need - .1);
});

test('เงินรางวัล: all-in คนแรกใช้ชิปจริงของทุกคน รวมโต๊ะอื่น', () => {
  const o = { me: 'BTN', line: 'CO f, BTN f', name: 'K9o' }, boss = spot({ ...o, stacks: [40, 8, 8, 8] }), even = spot({ ...o, stacks: [8, 8, 8, 8] });
  assert.equal(boss.k, 'miss'); assert.ok(boss.money && /เงินรางวัล/.test(boss.text)); assert.ok(boss.ev > even.ev); // ชิปเยอะสุดกดดันคนอื่นได้
  assert.equal(spot({ ...o, stacks: [10, 10, 10, 10], name: 'AA' }).k, 'miss');
  const tiny = hand({ ...o, stacks: [8, 8, 8, 8], others: [1, 1, 30] }); assert.ok(judge(tiny).spots[0].money);
  assert.ok(!judge(hand({ ...o, stacks: [8, 8, 8, 8], others: Array(8).fill(8) })).spots[0].money); // เหลือเกิน 10 คน ใช้ตารางเดิม
});

test('เงินรางวัล: เกมเก่าอ่านรางวัลจากใบผล ไม่ครบก็ใช้วิธีเดิม', () => {
  const game = { prizes: true, done: true, dealt: '', pool: 1000, players: { a: { place: 1, prize: 500 }, b: { place: 3, prize: 200 }, c: { place: 4, prize: 0 } } };
  assert.deepEqual(prizesOf(game, 3), [500, 300, 200]); assert.equal(prizesOf({ ...game, dealt: 'icm' }, 3), null); assert.equal(prizesOf({ ...game, players: {} }, 3), null); assert.equal(prizesOf(null, 3), null);
  assert.equal(prizesOf({ ...game, pool: 5000 }, 3), null); assert.equal(prizesOf({ prizes: true, done: true, pool: 1000, players: { a: { place: 1, prize: 500 } } }, 1), null);
  const old = { stacks: [10, 10, 10, 10], me: 'BB', name: 'KTs', line: 'CO j10, BTN f, SB f, BB c10', prizes: null };
  assert.ok(spot(old, { prizes: [50, 30, 20] }).money); assert.ok(!spot(old).money); assert.ok(!spot({ ...old, more: { left: 6 } }, { prizes: [50, 30, 20], paid: 5 }).money); // มีคนอยู่อีกโต๊ะ ไม่รู้ชิป
  assert.equal(spot({ ...old, stacks: [10, 10, 15, 10], name: 'KTs' }, { prizes: [50, 30, 20], ko: true }).k, 'edge'); // ไม่รู้ยอดค่าหัว ผ่อนให้
});

test('เงินรางวัล: มือที่เก็บจากเกมจริงมีชิปครบทั้งทัวร์ ค่าหัว และรางวัล', () => {
  let full = 0, side = 0, open = 0, judged = 0;
  for (const bountyMode of ['off', 'fixed', 'pko', 'mystery', 'pko']) {
    const people = full ? 12 : 6, t = Table.create({ mode: 'tournament', sb: 50, stack: 4000, turnSec: 10, levelMin: 1, buyIn: 100, bountyMode, bounty: 20, split: people > 10, lateUntil: people > 10 ? 0 : 2, rebuyMax: people > 10 ? 0 : 1, rebuyUntil: 2 });
    for (let i = 0; i < people; i++) { t.join('t' + i, 'P' + i); t.s.accounts['t' + i] = { pid: 'u' + i, name: 'P' + i }; }
    const rec = newGame('g', 0), pidOf = id => t.s.accounts[t.byId(id).token]?.pid; let now = 0;
    t.onHand = x => { recordHand(rec, x, pidOf); logHand(rec, x, pidOf); if (!x.others) { open++; return; } assert.ok(t.closed); };
    t.start(now);
    for (let i = 0; i < 60000 && t.s.phase === 'playing'; i++) {
      let moved = false;
      for (const x of t.tables) if (x.s.turn) { const p = x.byId(x.s.turn), o = x.options(p), k = randomInt(10); moved = true; if (o.canRaise && k < 2) x.act(p.id, 'raise', k ? o.maxTo : o.minTo, now); else x.act(p.id, o.toCall ? k < 7 ? 'fold' : 'call' : 'check', 0, now); }
      now += moved ? 1500 : 4000; t.tick(now);
    }
    assert.equal(t.s.phase, 'finished', bountyMode);
    const { own } = gameDoc(rec, t, { done: true, now: 1 });
    for (const x of Object.values(own)) {
      assert.deepEqual(Object.keys(x).sort(), ['ko', 'list', 'mode', 'n', 'net', 'paid']); // กฎของ Firebase รับแค่ช่องพวกนี้
      const chips = sum(t.s.players.map(p => p.stack));
      for (const h of readHands(x.list)) {
        assert.equal(h.pay.ko, bountyMode); assert.equal(sum(h.pay.prizes), t.money().pool);
        if (!h.others) { assert.equal(h.heads, undefined); continue; }
        full++; side += h.others.length > 0; assert.ok(h.others.length + h.seats.length <= h.left); assert.equal(sum(h.seats.map(s => s.stack)) + sum(h.others), chips);
        if (bountyMode === 'off') assert.equal(h.heads, undefined); else { assert.equal(h.heads.length, h.others.length + h.seats.length); assert.ok(h.heads.every(v => v > 0), bountyMode + ' ' + h.no + ' ' + h.left + ' ' + h.heads); }
        if (full % 60 === 0) { const r = judge(h, { paid: x.paid, ko: x.ko }); judged++; for (const s of r.spots) for (const v of [s.lost, s.need, s.ev]) assert.ok(v == null || Number.isFinite(v)); }
      }
    }
  }
  assert.ok(full > 100 && side > 0 && open > 0 && judged > 1, `${full} ${side} ${open} ${judged}`);
});

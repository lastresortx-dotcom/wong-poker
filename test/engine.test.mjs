import './env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { Table, bestHand, score5, newDeck, randomInt, cleanConfig, levelsFor, SPEEDS, estimate, estimateLeft, prizeList, dealShares, payoutFor, cleanPay, PAY_TABLE, positions, halves, maxSeats, anteAt, antesFor, roundAnte, envelopes, CHAMP_FROM } from '../js/engine.js';
import { fastScore, equity, tableOdds, newGame, recordHand, tallyHand, gameDoc, addCards } from '../js/stats.js';
import { soundsFor, addonBuys, COIN_GAP } from '../js/prefs.js';
import { GHOSTS } from '../js/ghosts.js';
import { recapOf, nicknames } from '../js/recap.js';
import { rangeOf, totals, season, SEASON, points, ranked, rivals, AWARDS, LUCK, usual, readLuck, mood } from '../js/rank.js';

const chips = t => t.s.players.reduce((a, p) => a + p.stack + p.total, t.s.ante);

// โต๊ะที่กำหนดสแต็กเองได้ ที่นั่ง 0..n-1 และ BB มือแรกอยู่ที่นั่ง bb
function table(stacks, { mode = 'cash', bb = 2 % stacks.length, ...rules } = {}) {
  const t = Table.create({ ...rules, mode, sb: 50, stack: 10000, turnSec: 30, levelMin: 5 });
  stacks.forEach((x, i) => { const p = t.join('t' + i, 'P' + i); p.stack = p.bought = x; p.seat = i; });
  t.s.phase = 'playing';
  t.s.bbSeat = (bb - 1 + stacks.length) % stacks.length;
  if (mode === 'tournament') t.s.levelEnds = 300000;
  t.startHand(0);
  return t;
}
const P = (t, i) => t.s.players[i];
const turnSeat = t => t.byId(t.s.turn)?.seat;
const act = (t, type, amt) => assert.ok(t.act(t.s.turn, type, amt, 0), `${type} ${amt ?? ''}`);
const rig = (t, hands, board) => { hands.forEach((h, i) => P(t, i).cards = h.split(' ')); const [a, b, c, d, e] = board.split(' '); t.s.deck = ['burn', a, b, c, 'burn', d, 'burn', e].reverse(); };
const finish = t => { let n = 0; while (t.s.street !== 'end') { assert.ok(n++ < 10); assert.equal(t.s.turn, null); t.tick(t.s.nextAt); } };

test('ความถี่ของไพ่ 5 ใบทั้ง 2,598,960 แบบถูกต้อง', () => {
  const d = newDeck(), n = Array(10).fill(0);
  assert.equal(new Set(d).size, 52);
  for (let a = 0; a < 48; a++) for (let b = a + 1; b < 49; b++) for (let c = b + 1; c < 50; c++)
    for (let e = c + 1; e < 51; e++) for (let f = e + 1; f < 52; f++) n[score5([d[a], d[b], d[c], d[e], d[f]]).cat]++;
  assert.deepEqual(n, [1302540, 1098240, 123552, 54912, 10200, 5108, 3744, 624, 36, 4]);
});

test('เทียบมือ: kicker, wheel, เสมอด้วยไพ่กลาง', () => {
  const s = x => bestHand(x.split(' ')).score;
  assert.ok(s('As Kd Ah 7c 5d 3h 2c') > s('Ac Qd Ah 7c 5d 3h 2c'));
  assert.ok(s('6s 5d 4h 3c 2d') > s('As 2d 3h 4c 5d'));
  assert.equal(s('2s 3d Ah Kh Qh Jh Th'), s('4s 5d Ah Kh Qh Jh Th'));
});

test('ลำดับการเล่น 3 คน และ BB มีสิทธิ์ raise', () => {
  const t = table([10000, 10000, 10000]);
  assert.deepEqual([t.s.btn, t.s.sbSeat, t.s.bbSeat], [0, 1, 2]);
  assert.equal(turnSeat(t), 0); act(t, 'call');
  assert.equal(turnSeat(t), 1); act(t, 'call');
  assert.equal(turnSeat(t), 2);
  assert.ok(t.options(P(t, 2)).canRaise); act(t, 'check');
  t.tick(t.s.nextAt);
  assert.equal(t.s.street, 'flop'); assert.equal(turnSeat(t), 1);
});

test('heads-up: ปุ่มเป็น SB เล่นก่อน preflop และเล่นทีหลังหลัง flop', () => {
  const t = table([10000, 10000], { bb: 1 });
  assert.equal(t.s.btn, 0); assert.equal(t.s.sbSeat, 0); assert.equal(turnSeat(t), 0);
  act(t, 'call'); act(t, 'check'); t.tick(t.s.nextAt);
  assert.equal(turnSeat(t), 1);
});

test('min-raise และ all-in ไม่ถึงขั้นต่ำไม่เปิด raise ใหม่', () => {
  const t = table([10000, 450, 10000]);
  assert.equal(t.act(t.s.turn, 'raise', 150, 0), false);
  act(t, 'raise', 300);
  assert.equal(t.options(P(t, 1)).minTo, 450);
  act(t, 'raise', 450); // +150 < 200
  assert.equal(t.options(P(t, 2)).minTo, 650);
  act(t, 'call');
  assert.equal(turnSeat(t), 0);
  assert.equal(t.options(P(t, 0)).canRaise, false);
  assert.equal(t.act(t.s.turn, 'raise', 1000, 0), false);
  act(t, 'call');
});

test('กองข้าง 3 ชั้น และคืนส่วนเกิน', () => {
  const t = table([1000, 300, 600]);
  rig(t, ['2c 7d', 'As Ad', 'Ks Kd'], 'Qh Jc 8s 4d 3h');
  act(t, 'raise', 1000); act(t, 'call'); act(t, 'call');
  finish(t);
  assert.deepEqual(t.s.players.map(p => p.stack), [400, 900, 600]);
});

test('burn 1 ใบก่อน flop, turn และ river', () => {
  const t = table([1000, 1000]), d = [...t.s.deck].reverse();
  act(t, 'raise', 1000); act(t, 'call'); finish(t);
  assert.deepEqual(t.s.board, [d[1], d[2], d[3], d[5], d[7]]);
  assert.equal(t.s.deck.length, 52 - 4 - 5 - 3);
});

test('แบ่งกอง เศษชิปให้คนทางซ้ายของปุ่ม', () => {
  const t = table([1000, 1000, 75]);
  rig(t, ['2c 3d', '2d 3c', '4c 5s'], 'Ah Kh Qh Jh Th');
  act(t, 'call'); act(t, 'call'); finish2(t);
  assert.equal(chips(t), 2075);
  assert.ok(Math.abs(P(t, 0).stack - P(t, 1).stack) <= 1);
  function finish2(t) { while (t.s.street !== 'end') t.s.turn ? act(t, 'check') : t.tick(t.s.nextAt); }
});

test('BB สั้น all-in น้อยกว่า SB: ไม่ต้องถามใคร', () => {
  const t = table([10000, 30], { bb: 1 });
  assert.equal(t.s.turn, null);
  finish(t); assert.equal(chips(t), 10030);
});

test('มุมมองไม่หลุดไพ่คนอื่น สำรับ หรือ token', () => {
  const t = table([10000, 10000, 10000]);
  const v = t.viewFor(P(t, 0).id, 0), j = JSON.stringify(v);
  assert.deepEqual(v.players[1].cards, [null, null]);
  for (const c of [...P(t, 1).cards, ...P(t, 2).cards, ...t.s.deck]) assert.ok(!j.includes(`"${c}"`));
  assert.ok(!j.includes('token') && !j.includes('"t1"'));
});

test('ทัวร์: ตกรอบพร้อมกัน คนชิปเยอะกว่าได้อันดับดีกว่า', () => {
  const t = table([1000, 300, 600], { mode: 'tournament' });
  rig(t, ['As Ad', '2c 7d', 'Ks Kd'], 'Qh Jc 8s 4d 3h');
  act(t, 'raise', 1000); act(t, 'call'); act(t, 'call'); finish(t);
  assert.deepEqual(t.s.players.map(p => p.place), [1, 3, 2]);
  { // ชื่อผี: ได้ตอนตกรอบ ไม่ซ้ำกัน ทุกเครื่องเห็นชื่อเดียวกัน
    const [, b, c] = t.s.players, seen = t.viewFor(null, 0).players;
    assert.ok(GHOSTS[b.boo] && GHOSTS[c.boo] && b.boo !== c.boo); assert.deepEqual([seen[0].boo, seen[1].boo, seen[2].boo], [undefined, b.boo, c.boo]);
  }
  t.tick(t.s.nextAt); assert.equal(t.s.phase, 'finished');
});

test('พักเกมแล้วเวลาไม่เดิน', () => {
  const t = table([1000, 1000]);
  t.pause(true, 5000); assert.equal(t.tick(9e6), false);
  t.pause(false, 105000); assert.equal(t.s.deadline, 130000);
});

const stacks = t => t.s.players.map(p => p.stack);

test('7-2: ชนะตอนเปิดไพ่ ทุกคนในมือจ่ายตามจำนวน BB ที่ตั้ง', () => {
  const t = table([1000, 1000, 1000, 150], { sevenTwo: 3, bb: 2 });
  rig(t, ['7c 2d', 'As Kd', 'Qs Jd', '9s 8d'], '7h 2s Tc 9d 4h');
  act(t, 'fold'); act(t, 'raise', 400); act(t, 'call'); act(t, 'fold');
  act2(t); // เล่นต่อจนจบ
  // กอง 400+400+100 และโบนัส 300+300+150 (คนสุดท้ายมีแค่ 150)
  assert.deepEqual(stacks(t), [1000 + 400 + 100 + 750, 300, 600, 0]);
  assert.equal(t.s.result.bounty.total, 750);
  assert.equal(chips(t), 3150);
  function act2(t) { while (t.s.street !== 'end') t.s.turn ? act(t, 'check') : t.tick(t.s.nextAt); }
});

test('7-2: บลัฟชนะก็ได้และเปิดไพ่ให้เห็น แต่ดอกเดียวกันหรือเสมอไม่ได้', () => {
  const won = (hand, o = {}) => {
    const t = table([1000, 1000, 1000], { sevenTwo: 2, ...o });
    P(t, 0).cards = hand.split(' ');
    act(t, 'raise', 300); act(t, 'fold'); act(t, 'fold');
    return t;
  };
  let t = won('2h 7s');
  assert.deepEqual(t.s.result.bounty.paid, { p2: 200, p3: 200 }); assert.equal(P(t, 0).show, true);
  t = won('2h 7h'); assert.equal(t.s.result.bounty, null); assert.equal(P(t, 0).show, false);
  t = won('2h 7s', { sevenTwo: 0 }); assert.equal(t.s.result.bounty, null);
  t = table([1000, 1000], { sevenTwo: 2 });
  rig(t, ['7c 2d', '7d 2c'], 'Ah Kh Qs Js 9d');
  act(t, 'raise', 1000); act(t, 'call'); finish(t);
  assert.equal(t.s.result.bounty, null); assert.deepEqual(stacks(t), [1000, 1000]);
});

// ---------- ทัวร์ ----------

const T = (st, o) => table(st, { mode: 'tournament', ...o });
const bust = (t, win = 'As Ad', lose = '2c 7d') => { // heads-up all-in ที่นั่ง 0 ชนะ
  rig(t, [win, lose], 'Qh Jc 8s 4d 3h');
  while (t.s.turn) { const o = t.options(t.byId(t.s.turn)); act(t, o.canRaise ? 'raise' : 'call', o.maxTo); }
  finish(t);
};

test('ทัวร์ไม่มีโหมด 7-2', () => {
  const t = T([1000, 1000], { sevenTwo: 5 });
  assert.equal(t.s.cfg.sevenTwo, 0); t.setRules({ sevenTwo: 3 }); assert.equal(t.s.newRules.sevenTwo, 0);
});

test('Ante: BB จ่ายคนเดียวหลังลง blind ไม่นับเป็นยอดที่ต้องตาม และเข้ากองหลัก', () => {
  let t = T([1000, 1000, 1000], { anteFrom: 1 });
  assert.deepEqual([P(t, 2).stack, P(t, 2).bet, t.s.ante], [800, 100, 100]);
  assert.equal(t.options(P(t, 0)).toCall, 100); assert.equal(t.viewFor('p1', 0).pot, 250); assert.equal(chips(t), 3000);
  act(t, 'raise', 300); act(t, 'fold'); act(t, 'fold');
  assert.deepEqual(stacks(t), [1250, 950, 800]);
  // BB มีแค่พอ blind กับ ante บางส่วน: all-in แล้วชนะกองหลักที่รวม ante
  t = T([1000, 1000, 130], { anteFrom: 1 });
  assert.deepEqual([P(t, 2).allIn, t.s.ante], [true, 30]);
  rig(t, ['Ks Kd', '2c 7d', 'As Ad'], 'Qh Jc 8s 4d 3h');
  act(t, 'call'); act(t, 'fold'); finish(t);
  assert.deepEqual(stacks(t), [900, 950, 280]);
  t = T([1000, 1000, 1000], { anteFrom: 2 }); assert.equal(t.s.ante, 0); assert.equal(t.blindsAt(1).ante, 200);
});

test('Ante ทุกคนจ่าย: เข้ากองก่อน blind ไม่นับเป็นยอดที่ต้องตาม คนชิปไม่พอได้แค่ส่วนของตัวเอง', () => {
  const o = { anteFrom: 1, anteBy: 'all', antes: [20] };
  let t = T([1000, 1000, 1000], o);
  assert.deepEqual([stacks(t), P(t, 2).bet, t.s.ante], [[980, 930, 880], 100, 0]);
  assert.equal(t.options(P(t, 0)).toCall, 100); assert.deepEqual([t.viewFor('p1', 0).pot, t.viewFor('p1', 0).pots, t.viewFor('p1', 0).ante], [210, [60], 20]); assert.equal(chips(t), 3000);
  act(t, 'raise', 300); act(t, 'fold'); act(t, 'fold');
  assert.deepEqual(stacks(t), [1190, 930, 880]);
  const g = t.historyFor('p1')[0]; assert.equal(g.each, 20); assert.deepEqual(g.rows.map(r => r.put), [120, 70, 120]);
  // คนแรกมีไม่พอ ante: ชนะได้แค่ 15 จากแต่ละคน ที่เหลือเป็นกองข้าง
  t = T([15, 1000, 1000], o); assert.equal(P(t, 0).allIn, true); assert.equal(t.s.turn, 'p2');
  rig(t, ['As Ad', 'Ks Kd', '2c 7d'], 'Qh Jc 8s 4d 3h');
  act(t, 'call'); act(t, 'check'); while (t.s.street !== 'end') t.s.turn ? act(t, 'check') : t.tick(t.s.nextAt);
  assert.deepEqual(stacks(t), [45, 1090, 880]);
  // BB จ่าย ante หมดตัว ไม่เหลือลง blind: อีกคนไม่ต้องตามและได้ส่วนเกินคืน
  t = T([1000, 20], o); assert.deepEqual([P(t, 1).allIn, P(t, 1).bet, t.s.turn], [true, 0, null]);
  rig(t, ['As Ad', 'Ks Kd'], 'Qh Jc 8s 4d 3h'); finish(t); assert.deepEqual(stacks(t), [1020, 0]);
  // ยอดในตาราง: ไม่ใส่คิดให้ ไม่เกิน 1 BB ก่อนถึง level ที่ตั้งไม่จ่าย
  const c = Table.create({ mode: 'tournament', sb: 50, levels: [50, 100, 150], anteFrom: 2, anteBy: 'all', antes: [9, 0, 999] }).s.cfg;
  assert.deepEqual([0, 1, 2, 3].map(i => anteAt(c, i)), [0, 25, 300, 80]); assert.deepEqual([2, 20, 100, 200, 1000, 160000].map(roundAnte), [1, 2, 10, 25, 100, 20000]);
});

test('ตาราง MTT ตรงตามแบบ 50/100 ถึง 80,000/160,000', () => {
  const lv = levelsFor('mtt', 50), an = antesFor('mtt', 50);
  assert.deepEqual(lv, [50, 100, 150, 200, 300, 400, 500, 600, 800, 1000, 1500, 2000, 3000, 4000, 5000, 6000, 8000, 10000, 15000, 20000, 30000, 40000, 50000, 60000, 80000]);
  assert.deepEqual(an, [0, 0, 50, 50, 75, 100, 150, 200, 200, 300, 400, 500, 800, 1000, 1500, 1500, 2000, 3000, 4000, 5000, 8000, 10000, 15000, 15000, 20000]);
  const c = Table.create({ mode: 'tournament', sb: 50, speed: 'mtt', levels: lv, antes: an, anteBy: 'all', anteFrom: 3 }).s.cfg;
  assert.equal(c.speed, 'mtt'); assert.deepEqual(lv.map((_, i) => anteAt(c, i)), an);
});

test('ตาราง blind: ใช้ค่าที่ตั้ง ไม่ลดลง เกินตารางเพิ่มเท่าตัว และแก้กลางเกมได้', () => {
  const t = T([1000, 1000], { levels: [999, 70, 60, 100] });
  assert.deepEqual(t.s.cfg.levels, [50, 70, 70, 100]);
  assert.deepEqual([1, 3, 4, 5].map(i => t.blindsAt(i).bb), [140, 200, 400, 800]);
  t.setRules({ levels: [50, 80], levelMin: 3 }); act(t, 'fold'); t.tick(t.s.nextAt);
  assert.deepEqual(t.s.cfg.levels, [50, 80]); assert.equal(t.s.cfg.levelMin, 3);
  for (const k of ['turbo', 'normal', 'deep']) for (const sb of [1, 10, 25]) { const l = levelsFor(k, sb); assert.ok(l.every((x, i) => Number.isInteger(x) && (!i || x >= l[i - 1])), k + sb); }
});

test('เวลาจบโดยประมาณ: ใกล้ผลจำลอง ชิปมาก คนมาก เบรกมาก ยิ่งนาน และนับถอยหลังตามเวลาจริง', () => {
  const c = (k, o) => cleanConfig({ mode: 'tournament', sb: 10, stack: SPEEDS[k].bbs * 20, levelMin: SPEEDS[k].min, levels: levelsFor(k, 10), ...o }), min = (k, n, o) => estimate(c(k, o), n).min;
  // นาทีจากให้บอทเล่นจนจบแบบละ 60 ครั้ง (ค่ากลาง)
  for (const [k, n, real] of [['turbo', 6, 29], ['turbo', 10, 36], ['normal', 4, 59], ['normal', 6, 74], ['normal', 10, 91], ['deep', 6, 187], ['deep', 10, 223]]) assert.ok(Math.abs(min(k, n) / real - 1) < .25, `${k} ${n} คน ได้ ${min(k, n)}`);
  // โต๊ะ 9 คนชิป 75 BB ขึ้นทุก 10 นาทีของเว็บใหญ่ใช้ราว 70 นาที
  assert.ok(Math.abs(estimate(cleanConfig({ mode: 'tournament', sb: 10, stack: 1500, levelMin: 10, levels: [10, 15, 25, 50, 75, 100, 200, 300, 400, 600] }), 9).min - 70) < 5);
  for (let n = 2; n < 10; n++) assert.ok(min('normal', n) < min('normal', n + 1));
  for (const o of [{ stack: 4000 }, { levelMin: 15 }, { rebuyMax: 2 }, { addonAt: 3, addonStack: 2000 }, { earlyPct: 50 }, { breakEvery: 2, breakMin: 10 }]) assert.ok(min('normal', 6, o) > min('normal', 6), JSON.stringify(o));
  assert.equal(Math.round(min('normal', 6, { breakEvery: 4, breakMin: 10 }) - min('normal', 6)), 10); // จบ level 8 ผ่านเบรกหลัง level 4 ครั้งเดียว
  const x = c('normal'), all = estimate(x, 6), later = estimateLeft(x, 6, 12000, 2, 4 * 60000);
  assert.ok(all.min - later.min > 20 && all.min - later.min <= 26); // ผ่านไป 26 นาทีแต่คนยังครบ เวลาที่เหลือจึงลดไม่ถึง 26
  assert.ok(estimateLeft(x, 2, 12000, 7, 60000).min < estimateLeft(x, 5, 12000, 7, 60000).min); // เหลือน้อยคนใกล้จบกว่า
  const flat = cleanConfig({ mode: 'tournament', sb: 1, stack: 10000000, levelMin: 120, levels: [1] }); assert.ok(Number.isFinite(estimate(flat, 10).min)); // blind ไม่ขึ้นในตารางก็ต้องคิดจบ
});

test('พักเบรก: รอจบมือ นาฬิกา level หยุด ครบเวลาหรือเจ้าห้องสั่งก็เล่นต่อ', () => {
  const go = () => { const t = T([1000, 1000, 1000], { breakEvery: 1, breakMin: 2, turnSec: 180 }); t.s.deadline = 1e9; t.tick(300000); return t; };
  let t = go();
  assert.equal(t.s.level, 1); assert.equal(t.s.levelEnds, null); assert.ok(t.midHand);
  act(t, 'fold'); act(t, 'fold'); t.tick(400000);
  assert.equal(t.s.breakEnds, 520000); assert.equal(t.s.street, null); assert.equal(t.tick(519999), false);
  t.pause(true, 450000); t.pause(false, 460000); assert.equal(t.s.breakEnds, 530000);
  t.tick(530000); assert.equal(t.s.bb, 200); assert.equal(t.s.levelEnds, 830000); assert.equal(t.s.breakEnds, null);
  t = go(); act(t, 'fold'); act(t, 'fold'); t.tick(400000);
  assert.ok(t.endBreak(410000)); t.tick(410000); assert.equal(t.s.handNo, 2);
  t = go(); t.setRules({ breakEvery: 0 }); act(t, 'fold'); act(t, 'fold'); t.tick(400000); // ปิดเบรกก่อนถึงเวลาพัก
  assert.equal(t.s.handNo, 2); assert.equal(t.s.levelEnds, 700000);
});

test('เข้าสาย: เข้าได้ถึงจบ level ที่ตั้ง ย้ายที่ไม่ได้', () => {
  const t = T([1000, 1000], { lateUntil: 1 });
  const p = t.join('late', 'สาย'); assert.equal(p.stack, 10000); assert.equal(p.inHand, false);
  assert.equal(t.sit('late', 'สาย'), false);
  t.s.level = 1; assert.ok(t.canSeatNew()); // มือของ level 1 ยังไม่จบ
  act(t, 'fold'); t.tick(t.s.nextAt);
  assert.ok(p.inHand); assert.equal(t.join('x', 'สายไป'), null);
  assert.equal(T([1000, 1000]).join('x', 'x'), null);
});

test('Rebuy: เหลือคนเดียวต้องรอคนตัดสินใจก่อน', () => {
  const go = () => { const t = T([1000, 1000], { rebuyMax: 1, rebuyUntil: 3 }); bust(t); return t; };
  let t = go();
  assert.equal(P(t, 0).place, null); assert.ok(t.viewFor('p2', 0).canRebuy); assert.equal(t.viewFor('p1', 0).canRebuy, false);
  t.tick(t.s.nextAt); assert.equal(t.s.phase, 'playing'); assert.ok(t.s.waitEnds);
  assert.ok(t.rebuy('p2')); assert.equal(P(t, 1).place, null); t.tick(t.s.waitEnds - 1);
  assert.equal(t.s.handNo, 2); assert.equal(P(t, 1).buys, 1); assert.equal(chips(t), 12000);
  P(t, 1).stack = 0; P(t, 1).out = 101; assert.equal(t.rebuy('p2'), false); // ครบจำนวนแล้ว
  t = go(); t.tick(t.s.nextAt); assert.ok(t.skipRebuy('p2')); t.tick(8000);
  assert.equal(t.s.phase, 'finished'); assert.deepEqual(t.s.players.map(p => p.place), [1, 2]);
  t = go(); t.tick(t.s.nextAt); t.tick(t.s.waitEnds); assert.equal(t.s.phase, 'finished');
  t.reset(); assert.deepEqual(t.s.players.map(p => [p.stack, p.out, p.buys]), [[10000, null, 0], [10000, null, 0]]);
});

test('อันดับเลื่อนเมื่อคนตกรอบซื้อใหม่', () => {
  const t = T([1000, 300, 600, 1000], { rebuyMax: 1, rebuyUntil: 3, bb: 3 });
  t.s.players.slice(1, 3).forEach((p, i) => { p.stack = 0; p.out = 101 + i; }); t.rank();
  assert.deepEqual(t.s.players.map(p => p.place), [null, 4, 3, null]);
  P(t, 2).boo = 7;
  t.rebuy('p3'); assert.deepEqual(t.s.players.map(p => p.place), [null, 4, null, null]); assert.equal(P(t, 2).boo, null);
});

test('ตั้งเวลาเริ่ม: ถึงเวลาเริ่มเอง คนไม่พอรอแล้วนับถอยหลัง แก้และยกเลิกได้', () => {
  const lobby = n => { const t = Table.create({ mode: 'tournament', stack: 1000, sb: 10, turnSec: 30 }); for (let i = 1; i <= n; i++) t.join('t' + i, 'P' + i, 0); return t; };
  let t = lobby(3);
  assert.equal(t.setStart(500, 1000), false); assert.equal(t.setStart(1e12, 0), false); assert.equal(t.setStart('9', 0), false);
  assert.ok(t.setStart(60000, 0)); assert.equal(t.viewFor('p1', 20000).startLeft, 40000);
  t.shift(5000); assert.equal(t.s.startAt, 60000); // เวลาจริง ปิดหน้าไปแล้วกลับมาก็ยังเวลาเดิม
  assert.equal(t.tick(59999), false); assert.equal(t.s.phase, 'lobby');
  assert.ok(t.tick(60000)); assert.equal(t.s.phase, 'playing'); assert.equal(t.s.startAt, null);
  assert.equal(t.setStart(90000, 61000), false); // เริ่มแล้วตั้งไม่ได้
  t = lobby(1); t.setStart(60000, 0);
  assert.ok(t.tick(60000)); assert.ok(t.s.startLate); assert.equal(t.tick(60250), false);
  t.join('t2', 'P2', 70000); assert.ok(t.tick(70000)); assert.equal(t.viewFor('p1', 80000).goLeft, 20000);
  assert.equal(t.tick(99999), false); assert.equal(t.s.phase, 'lobby'); t.tick(100000); assert.equal(t.s.phase, 'playing'); assert.equal(t.s.startGo, null);
  t = lobby(2); t.setStart(60000, 0); assert.ok(t.setStart(null, 1000)); t.tick(1e6); assert.equal(t.s.phase, 'lobby');
  t.setStart(2e6, 1e6); assert.ok(t.start(1e6 + 1)); assert.equal(t.s.startAt, null);
});

test('เริ่มเองเมื่อคนครบ: นับถอยหลัง หลุดแล้วเลิกนับ ใช้คู่กับเวลาได้', () => {
  const lobby = (n, mode = 'tournament') => { const t = Table.create({ mode, stack: 1000, sb: 10, turnSec: 30 }); for (let i = 1; i <= n; i++) t.join('t' + i, 'P' + i, 0); return t; };
  let t = lobby(3);
  for (const bad of [1, 11, 2.5, '4']) assert.equal(t.setStart(null, 0, bad), false);
  assert.ok(t.setStart(null, 0, 4)); assert.equal(t.viewFor('p1', 0).startMin, 4); assert.equal(t.tick(1e6), false); // ยังไม่ครบ ไม่เริ่ม
  t.join('t4', 'P4', 1e6); assert.ok(t.tick(1e6)); assert.equal(t.viewFor('p1', 1e6 + 10000).goLeft, 20000); assert.equal(t.s.phase, 'lobby');
  t.offline('t4'); assert.ok(t.tick(1e6 + 15000)); assert.equal(t.s.startGo, null); assert.equal(t.tick(1e6 + 40000), false); assert.equal(t.s.phase, 'lobby');
  t.join('t4', 'P4', 2e6); t.tick(2e6); t.join('t5', 'P5', 2e6 + 5000); t.tick(2e6 + 30000);
  assert.equal(t.s.phase, 'playing'); assert.equal(t.seated().length, 5); assert.equal(t.s.startMin, null);
  // กดหยุดนับ และเครื่องที่ยังไม่อัปเดตส่งมาแต่เวลา ต้องไม่ลบจำนวนคน
  t = lobby(4); t.setStart(null, 0, 4); t.tick(0); assert.ok(t.setStart(null, 5000, null)); t.tick(1e6); assert.equal(t.s.phase, 'lobby');
  t.setStart(null, 0, 3); t.setStart(5000, 0); assert.equal(t.s.startMin, 3);
  // ตั้งทั้งคู่: ครบก่อนเวลาเริ่มตรงเวลา ถึงเวลาแล้วยังไม่ครบรอจนครบแล้วนับ
  t = lobby(4); t.setStart(60000, 0, 4); assert.equal(t.tick(59999), false); assert.ok(t.tick(60000)); assert.equal(t.s.phase, 'playing');
  t = lobby(2); t.setStart(60000, 0, 4); assert.ok(t.tick(60000)); assert.ok(t.s.startLate); t.join('t3', 'P3', 61000); t.tick(61000); assert.equal(t.s.startGo, null);
  t.join('t4', 'P4', 62000); t.tick(62000); assert.equal(t.s.startGo, 92000); t.tick(92000); assert.equal(t.s.phase, 'playing');
  t = lobby(2, 'cash'); t.setStart(null, 0, 2); t.tick(0); t.tick(30000); assert.equal(t.s.phase, 'playing'); // cash ก็ใช้ได้
});

test('คอมคุมโต๊ะ: ย้ายที่นั่งไปอีกเครื่อง ไพ่ ชิป และคะแนนตามไป และเล่นอีกรอบยังคุมโต๊ะอยู่', () => {
  const t = T([1000, 700]), p = P(t, 0), cards = [...p.cards];
  t.s.season.rows[p.token] = { name: 'x', pts: 5 }; t.s.desk = true;
  const old = p.token; t.retoken(old, 'phone');
  assert.equal(t.byToken(old), undefined); assert.equal(t.byToken('phone'), p); assert.deepEqual(p.cards, cards); assert.equal(p.stack + p.total, 1000);
  assert.equal(t.s.season.rows.phone.pts, 5); assert.equal(t.s.season.rows[old], undefined);
  assert.ok(t.viewFor(undefined, 0, old).players.every(x => x.cards.every(c => c === null))); // เครื่องที่คุมโต๊ะไม่เห็นไพ่ใคร
  t.reset(); assert.equal(t.s.desk, true);
});

test('Add-on: เปิดหลัง level ที่ตั้ง คนละครั้ง เลือกครบแล้วนับ 10 วินาทีแล้วเล่นต่อ', () => {
  const t = T([1000, 1000], { addonAt: 1, addonStack: 500, turnSec: 180 });
  assert.equal(t.takeAddon('p1', true), false);
  t.s.deadline = 1e9; t.tick(300000); act(t, 'fold'); t.tick(400000);
  assert.ok(t.s.addonOpen); assert.equal(t.tick(400001), false);
  assert.ok(t.takeAddon('p1', true, 400001)); assert.equal(t.takeAddon('p1', true, 400001), false); assert.ok(t.takeAddon('p2', false, 400002));
  t.tick(410001); assert.equal(t.s.handNo, 1); t.tick(410002); assert.equal(t.s.handNo, 2); assert.equal(chips(t), 2500); assert.equal(t.takeAddon('p2', true, 410003), false); assert.equal(t.takeAddon('p1', false, 410003), false);
});

test('Add-on: เปลี่ยนใจได้จนกว่าจะเริ่มต่อ ชิปและยอดเงินกลับตาม และนับถอยหลังใหม่', () => {
  const t = T([1000, 1000], { addonAt: 1, addonStack: 500, buyIn: 100, addonCost: 50, turnSec: 180 }), rest = now => t.viewFor(t.byId('p1').token, now).rest;
  t.s.deadline = 1e9; t.tick(300000); act(t, 'fold'); t.tick(400000);
  const was = t.byId('p1').stack, pool = t.money().pool;
  assert.equal(rest(400000).all, false); assert.equal(rest(400000).left, 60000);
  t.takeAddon('p1', true, 401000); assert.equal(t.byId('p1').stack, was + 500); assert.equal(t.money().pool, pool + 50);
  assert.ok(t.takeAddon('p1', false, 402000)); assert.equal(t.byId('p1').stack, was); assert.equal(t.byId('p1').bought, 1000); assert.equal(t.money().pool, pool);
  t.takeAddon('p2', false, 403000); assert.deepEqual([rest(403000).all, rest(403000).left], [true, 10000]);
  assert.ok(t.takeAddon('p2', true, 412000)); assert.equal(rest(412000).left, 10000); // คนสุดท้ายเปลี่ยนใจ ได้เวลาใหม่
  t.pause(true, 413000); t.pause(false, 500000); assert.equal(rest(500000).left, 9000); // เจ้าห้องพักเกม เวลาไม่เดิน
  t.tick(508999); assert.equal(t.s.handNo, 1); t.tick(509000); assert.equal(t.s.handNo, 2); assert.equal(chips(t), 2500);
});

test('Add-on ตรงกับพักเบรก: เลือกครบเล่นต่อก่อนหมดเบรก แต่คนที่หลุดและยังไม่เลือกยังต้องรอ', () => {
  const go = () => { const t = T([1000, 1000], { addonAt: 1, addonStack: 500, breakEvery: 1, breakMin: 10, turnSec: 180 }); t.s.deadline = 1e9; t.tick(300000); act(t, 'fold'); t.tick(400000); assert.equal(t.s.addonOnly, false); return t; };
  const a = go(); a.takeAddon('p1', true, 401000); a.takeAddon('p2', false, 401000); a.tick(411000); assert.equal(a.s.handNo, 2);
  const b = go(); b.takeAddon('p1', true, 401000); b.byId('p2').conn = false; b.tick(500000); assert.equal(b.s.handNo, 1); b.tick(1000000); assert.equal(b.s.handNo, 2);
  // ช่วง add-on ล้วนๆ ไม่รอคนหลุด แต่ถ้ากลับมาทันระหว่างนับถอยหลังก็ได้เลือก
  const c = T([1000, 1000], { addonAt: 1, addonStack: 500, turnSec: 180 }); c.s.deadline = 1e9; c.tick(300000); act(c, 'fold'); c.tick(400000);
  c.takeAddon('p1', true, 401000); c.byId('p2').conn = false; assert.equal(c.tick(402000), true); assert.equal(c.s.addonGo, 412000);
  c.byId('p2').conn = true; assert.equal(c.tick(403000), true); assert.equal(c.s.addonGo, null); c.tick(413000); assert.equal(c.s.handNo, 1); c.tick(460000); assert.equal(c.s.handNo, 2);
});

test('Add-on: ภาพที่ส่งบอกว่าใครเพิ่งซื้อ คนละเหรียญ คนไม่ซื้อไม่มีเหรียญ', () => {
  const t = T([1000, 1000, 1000], { addonAt: 1, addonStack: 500, turnSec: 180 }), see = () => JSON.parse(JSON.stringify(t.viewFor(t.byId('p3').token, 0)));
  t.s.deadline = 1e9; t.tick(300000); act(t, 'fold'); act(t, 'fold'); t.tick(400000);
  const a = see(); assert.equal(a.rest.addon, true);
  t.takeAddon('p1', false, 400001); const b = see();
  assert.deepEqual(addonBuys(a, b), []); assert.deepEqual(soundsFor(a, b), []);
  t.takeAddon('p2', true, 400001); t.takeAddon('p3', true, 400001); const c = see();
  assert.deepEqual(addonBuys(b, c).map(p => p.id), ['p2', 'p3']); assert.deepEqual(soundsFor(b, c), [['coin', 0], ['coin', COIN_GAP]]);
  t.tick(410001); const d = see(); // ภาพระหว่างทางหายได้ ภาพถัดมาอาจเป็นมือใหม่แล้ว
  assert.equal(d.rest, null); assert.equal(addonBuys(c, d).length, 0); assert.equal(addonBuys(b, d).length, 2);
  assert.equal(addonBuys(null, c).length, 0); // เพิ่งเข้าห้องหรือสลับโต๊ะ ไม่ย้อนเล่นของเก่า
});

test('คนตกรอบคืนที่นั่งให้คนใหม่ คนที่ยังซื้อใหม่ได้มีเวลา 1 นาที', () => {
  const go = o => { const t = T(Array(10).fill(1000), { bb: 2, lateUntil: 3, ...o }); for (const i of [4, 5]) { P(t, i).stack = 0; P(t, i).out = i + 100; P(t, i).keepTill = 60000; P(t, i).inHand = false; } t.rank(); return t; };
  let t = go();
  const p = t.join('new', 'ใหม่'); assert.equal(p.seat, 4); assert.equal(P(t, 4).seat, null); // คนตกก่อนคืนก่อน
  assert.deepEqual([P(t, 4).place, P(t, 5).place], [11, 10]);
  assert.equal(t.join('new2', 'x').seat, 5); assert.equal(t.join('new3', 'x'), null);
  t = go({ rebuyMax: 1, rebuyUntil: 3 });
  assert.equal(t.join('new', 'ใหม่', 59999), null); assert.ok(t.enqueue('new', 'ใหม่', 59999));
  assert.equal(t.viewFor('p5', 50000).keepLeft, 10000); assert.equal(t.viewFor(undefined, 0, 'new').queue.pos, 1);
  t.skipRebuy('p6'); assert.ok(t.fill(59999)); assert.equal(t.byToken('new').seat, 5); // กดไม่ซื้อ = คืนที่ทันที
  assert.ok(t.enqueue('n2', 'x', 60000)); assert.equal(t.byToken('n2').seat, 4);
  // เปลี่ยนใจซื้อใหม่หลังคืนที่: ต้องต่อคิว
  assert.ok(t.rebuy('p5', 60000)); assert.equal(t.viewFor('p5', 0).queue.pos, 1); assert.equal(P(t, 4).stack, 0);
  P(t, 0).stack = 0; P(t, 0).out = 200; P(t, 0).buys = 1; P(t, 0).inHand = false; assert.ok(t.fill(60000));
  assert.deepEqual([P(t, 4).seat, P(t, 4).stack, P(t, 4).out, P(t, 0).seat], [0, 10000, null, null]);
});

test('คิว: ห้ามแซง ข้ามคนหลุด ปิดรับแล้วคิวหาย และทัวร์ไม่จบก่อนคนในคิวได้นั่ง', () => {
  const t = Table.create({ mode: 'cash', sb: 5, stack: 400 });
  for (let i = 0; i < 10; i++) t.join('t' + i, 'P' + i).seat = i;
  for (const q of ['a', 'b', 'c']) assert.ok(t.enqueue(q, q, 0));
  assert.equal(t.enqueue('a', 'a', 0), false); assert.equal(t.enqueue('t1', 'x', 0), false);
  t.offline('a'); t.leave('p3', 0);
  assert.equal(t.join('d', 'd'), null); assert.ok(t.sit('d', 'd')); // แตะที่ว่างตอนมีคิว = ต่อท้าย
  assert.equal(t.byToken('b').seat, 2); assert.deepEqual(t.s.queue.map(q => q.token), ['a', 'c', 'd']);
  t.join('a', 'a'); t.leave('p4', 0); t.fill(0); assert.equal(t.byToken('a').seat, 3);
  const u = T(Array(10).fill(1000), { lateUntil: 1 });
  u.enqueue('a', 'a', 0); u.s.handLevel = 1; assert.ok(u.fill(0)); assert.equal(u.s.queue.length, 0);
  const w = T([1000, 1000, ...Array(8).fill(1000)], { lateUntil: 5, rebuyMax: 1, rebuyUntil: 5 });
  w.s.players.slice(1).forEach((p, i) => { p.stack = 0; p.out = i + 101; p.keepTill = 60000; }); w.clearHand(); w.rank();
  w.enqueue('a', 'a', 0); w.tick(0); w.tick(30000); assert.equal(w.s.phase, 'playing');
  w.tick(60000); assert.ok(w.byToken('a').inHand); assert.equal(w.s.waitEnds, null);
});

test('เล่นอีกรอบ: คนที่คืนที่นั่งไปได้คิวก่อน', () => {
  const t = T(Array(10).fill(1000), { lateUntil: 3 });
  t.clearHand(); P(t, 4).stack = 0; P(t, 4).out = 101; t.join('n', 'n'); t.enqueue('z', 'z', 0);
  for (const p of t.s.players) if (p.id !== 'p1' && p.out == null) { p.stack = 0; p.out = ++t.s.outNo; }
  t.finish(); t.reset();
  assert.equal(t.s.players.length, 10); assert.deepEqual(t.s.queue.map(q => q.token), ['t4', 'z']);
});

// เงินเข้าต้องเท่ากับเงินออกเสมอ
const balance = t => {
  const m = t.money(), c = t.s.cfg, ps = t.s.players, add = (f) => ps.reduce((a, p) => a + f(p), 0);
  assert.equal(m.prizes.reduce((a, b) => a + b, 0), m.pool);
  assert.ok(m.prizes.every((x, i) => x >= 0 && (!i || x <= m.prizes[i - 1])), m.prizes.join());
  const bounties = c.bountyMode === 'off' ? 0 : m.entries * c.bounty;
  if (c.bountyMode === 'fixed' || c.bountyMode === 'pko') assert.equal(add(p => p.won + p.head), bounties);
  if (t.s.phase !== 'finished') return;
  assert.equal(m.fee + add(p => m.prize[p.id] + (c.bountyMode === 'off' ? 0 : p.won)), add(p => (1 + p.buys) * c.buyIn + (p.addon ? c.addonCost : 0)));
};

test('กองรางวัล: แบ่งตามสัดส่วน ตามจำนวนคน และ bubble protection', () => {
  const c = o => cleanConfig({ mode: 'tournament', sb: 10, buyIn: 100, ...o });
  assert.deepEqual([4, 5, 6].map(n => prizeList(c(), n, n * 100)), [[400], [350, 150], [360, 180, 60]]);
  assert.deepEqual(prizeList(c({ payout: [20, 50, 30] }), 10, 1001), [501, 300, 200]);
  assert.deepEqual(prizeList(c({ payout: [50, 30, 20], bubble: true }), 10, 1000), [450, 270, 180, 100]);
  assert.deepEqual(prizeList(c({ payout: [50, 30, 20], bubble: true }), 4, 400), [200, 120, 80]);
  assert.deepEqual(prizeList(c({ payout: [50, 30, 20] }), 2, 200), [125, 75]);
  assert.deepEqual(c({ payout: [50, 30] }).payout, []); assert.equal(c({ buyIn: 0, bubble: true }).bubble, false);
  assert.equal(c({ bountyMode: 'pko', bounty: 500 }).bounty, 100);
  for (let n = 2; n <= 30; n++) for (const bubble of [false, true]) { const l = prizeList(c({ bubble }), n, n * 100); assert.equal(l.reduce((a, b) => a + b, 0), n * 100); assert.ok(l.every((x, i) => !i || x <= l[i - 1])); }
  assert.equal(T([1, 1], { buyIn: 0 }).money(), null);
});

test('ตารางแบ่งรางวัลตามจำนวนคน: ตั้งเองได้ กันค่าผิด เปลี่ยนตามคนในห้องรอ และล็อกหลังเริ่ม', () => {
  const pay = t => [2, 3, 4, 5, 6, 8, 9, 13, 30].map(n => payoutFor({ payout: [], payTable: t }, n).join('/'));
  assert.deepEqual(pay(PAY_TABLE), ['100', '100', '100', '70/30', '60/30/10', '60/30/10', '50/30/20', '40/27/20/13', '40/27/20/13']);
  assert.deepEqual(cleanPay([[6, [10, 30, 60]], [99, [100]], [4, [70, 20]], ['x', [100]], [3, [80, 20]], null, [3, [75, 25]]]), [[2, [100]], [3, [75, 25]], [6, [60, 30, 10]], [30, [100]]]);
  for (const bad of [undefined, null, 'x', [], [[5, [50, 20]]], [[5, [150, -50]]], [[5, [33.5, 66.5]]]]) assert.deepEqual(cleanPay(bad), PAY_TABLE);
  assert.ok(cleanPay(Array.from({ length: 50 }, (_, i) => [i + 2, [100]])).length <= 12); // ส่งไปกับทุกจอ ต้องไม่ยาว
  assert.equal(payoutFor({ payout: [], payTable: [[4, [65, 35]]] }, 2).join('/'), '65/35'); // คนน้อยกว่าแถวแรก ใช้แถวแรก
  const t = Table.create({ mode: 'tournament', stack: 1000, sb: 10, buyIn: 100 }), prizes = () => t.viewFor('p1', 0).money.prizes;
  for (let i = 1; i <= 4; i++) t.join('t' + i, 'P' + i, 0);
  assert.deepEqual(prizes(), [400]); t.join('t5', 'P5', 0); assert.deepEqual(prizes(), [350, 150]); t.join('t6', 'P6', 0); assert.deepEqual(prizes(), [360, 180, 60]);
  t.offline('t6'); assert.deepEqual(prizes(), [350, 150]); // คนที่หลุดก่อนเริ่มไม่ได้ลงแข่ง ไม่นับ
  t.setRules({ payTable: [[2, [100]], [5, [80, 20]]] }); assert.deepEqual(prizes(), [400, 100]);
  t.start(0); assert.deepEqual(prizes(), [400, 100]);
  t.setRules({ payTable: [[2, [100]]] }); t.s.newRules && t.applyRules(t.s.newRules); assert.deepEqual(prizes(), [400, 100]); // เริ่มแล้วแก้ไม่ได้
  assert.equal(t.s.cfg.payTable.length, 2); assert.equal(Table.create({ mode: 'cash' }).s.cfg.payTable, undefined);
});

test('ICM และแบ่งตามชิป', () => {
  assert.deepEqual(dealShares([5000, 3000, 2000], [50, 30, 20], 'icm'), [40, 32, 28]); // 38.39, 32.75, 28.85 เศษให้คนชิปมากสุด
  assert.deepEqual(dealShares([5000, 3000, 2000], [50000, 30000, 20000], 'chip'), [40000, 32000, 28000]);
  const [a, b, d] = dealShares([5000, 3000, 2000], [50000, 30000, 20000], 'icm');
  assert.ok(Math.abs(a - 38393) <= 2 && Math.abs(b - 32750) <= 2 && Math.abs(d - 28857) <= 2, [a, b, d].join());
  assert.deepEqual(dealShares([1, 1], [100], 'icm'), [50, 50]);
  const t0 = performance.now(), ten = dealShares([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], [500, 300, 200], 'icm');
  assert.equal(ten.reduce((x, y) => x + y, 0), 1000); assert.ok(ten.every((x, i) => !i || x >= ten[i - 1])); assert.ok(performance.now() - t0 < 200);
});

test('Bounty: คงที่, PKO, Mystery และกองข้างให้คนที่ชนะชิปสุดท้ายของคนตกรอบ', () => {
  const go = (bountyMode, hands = ['Ks Kd', '2c 7d', 'As Ad']) => {
    const t = T([1000, 600, 300], { buyIn: 100, bounty: 41, bountyMode });
    rig(t, hands, 'Qh Jc 8s 4d 3h'); act(t, 'raise', 1000); act(t, 'call'); act(t, 'call'); finish(t); balance(t);
    return t;
  };
  let t = go('fixed'); // ที่นั่ง 2 ชนะกองหลัก แต่ชิปสุดท้ายของที่นั่ง 1 อยู่กองข้างที่ที่นั่ง 0 ชนะ
  assert.deepEqual(t.s.players.map(p => [p.won, p.head, p.kos]), [[41, 41, 1], [0, 0, 0], [0, 41, 0]]);
  t = go('pko'); assert.deepEqual(t.s.players.map(p => [p.won, p.head]), [[21, 61], [0, 0], [0, 41]]);
  t = go('pko', ['As Ad', '2c 7d', 'Ks Kd']); t.tick(t.s.nextAt); balance(t);
  assert.equal(t.s.phase, 'finished'); assert.equal(P(t, 0).won, 123); assert.equal(P(t, 0).head, 0);
  t = go('mystery', ['As Ad', '2c 7d', 'Ks Kd']); assert.equal(t.s.result.kos.length, 2); t.tick(t.s.nextAt); balance(t); assert.equal(P(t, 0).won, 123);
  t = go('off'); assert.equal(t.s.result.kos, undefined);
  t = go('fixed', ['As Kd', '2c 7d', 'Ah Kc']); assert.deepEqual(t.s.players.map(p => p.won), [41, 0, 0]);
});

test('Bubble protection: คนตกรอบก่อนติดรางวัลได้ค่าเข้าคืน', () => {
  const t = T([1000, 300, 1000, 1000], { buyIn: 100, payout: [65, 35], bubble: true, bb: 3 });
  P(t, 1).stack = 0; P(t, 1).out = 101; t.rank(); assert.equal(t.money().prize.p2, 0);
  P(t, 2).stack = 0; P(t, 2).out = 102; t.rank(); assert.deepEqual(t.money().prize, { p2: 0, p3: 100 });
  balance(t); t.setRules({ buyIn: 999, bubble: false }); assert.deepEqual([t.s.newRules.buyIn, t.s.newRules.bubble], [100, true]); // ปิดรับแล้วแก้ไม่ได้
});

test('Deal: ถามหลังจบมือ ครบทุกคนจึงจบ ปฏิเสธหรือหมดเวลาเล่นต่อ', () => {
  const go = o => { const t = T([5000, 3000, 2000], { buyIn: 1000, payout: [50, 30, 20], bountyMode: 'pko', bounty: 100, ...o }); assert.equal(t.askDeal('p1', 'icm'), !o); return t; };
  const open = () => { const t = go(); assert.equal(t.s.deal, null); act(t, 'fold'); act(t, 'fold'); t.tick(t.s.nextAt); assert.ok(t.s.deal); return t; };
  go({ lateUntil: 2 }); go({ addonAt: 3 }); go({ buyIn: 0 });
  let t = open(); const end = t.s.levelEnds, at = t.s.deal.at;
  assert.equal(t.tick(at + 59999), false); assert.equal(t.answerDeal('p1', true, at), false);
  assert.ok(t.answerDeal('p2', false, at + 10000)); t.tick(at + 10000);
  assert.equal(t.s.levelEnds, end + 10000); assert.equal(t.s.handNo, 2); assert.equal(t.canDeal(P(t, 0)), false); t.s.handNo = 4; assert.ok(t.canDeal(P(t, 0)));
  t = open(); t.tick(t.s.deal.ends); assert.equal(t.s.deal, null); assert.equal(t.s.handNo, 2);
  t = open(); assert.equal(t.viewFor('p2', at).deal.mine, null); assert.equal(t.viewFor('p1', at).deal.mine, true); assert.equal(t.viewFor(undefined, at).deal.mine, false);
  assert.ok(t.answerDeal('p3', true, at)); assert.equal(t.s.phase, 'playing'); assert.ok(t.answerDeal('p2', true, at));
  assert.equal(t.s.phase, 'finished'); assert.deepEqual(t.s.players.map(p => p.place), [1, 2, 3]); balance(t);
  assert.deepEqual(t.s.players.map(p => p.won), [100, 100, 100]); t.reset(); assert.equal(t.s.dealt, null);
  // คนที่ตกรอบไปก่อนแต่ติดรางวัลแล้วยังได้รางวัลเดิม
  t = T([5000, 3000, 0], { buyIn: 1000, payout: [50, 30, 20] }); P(t, 2).out = 101; t.rank(); t.askDeal('p1', 'chip');
  act(t, 'fold'); t.tick(t.s.nextAt); t.answerDeal('p2', true, t.s.deal.at); assert.equal(t.money().prize.p3, 600); balance(t);
});

test('คะแนนสะสมข้ามทัวร์ และบอกว่าใครน็อกใคร', () => {
  const t = T([1000, 600, 300], { buyIn: 100, payout: [100] }), end = () => { rig(t, ['As Ad', '2c 7d', 'Ks Kd'], 'Qh Jc 8s 4d 3h'); while (t.s.turn) { const o = t.options(t.byId(t.s.turn)); act(t, o.canRaise ? 'raise' : 'call', o.maxTo); } finish(t); };
  end(); assert.deepEqual(t.s.result.out, [{ id: 'p3', by: ['p1'], again: false }, { id: 'p2', by: ['p1'], again: false }]);
  t.tick(t.s.nextAt); let s = t.seasonFor('t1');
  assert.deepEqual(s.rows.map(r => [r.name, r.pts, r.wins, r.kos, r.net, r.me, r.itm, r.prized]), [['P0', 6, 1, 2, null, false, 1, 1], ['P1', 4, 0, 0, -100, true, 0, 1], ['P2', 1, 0, 0, null, false, 0, 1]]); // เงินสุทธิเห็นแค่ของตัวเอง
  const nets = () => Object.values(t.s.season.rows).map(r => r.net); assert.deepEqual(nets().sort((a, b) => a - b), [-100, -100, 200]);
  assert.ok(!JSON.stringify(s).includes('"t1"'));
  t.reset(); t.start(0); end(); t.tick(t.s.nextAt); s = t.seasonFor('x');
  assert.equal(s.no, 2); assert.equal(s.rows.reduce((a, r) => a + r.played, 0), 6); assert.ok(s.rows.every(r => r.net === null)); assert.equal(nets().reduce((a, b) => a + b, 0), 0);
  t.clearSeason(); assert.equal(t.seasonFor('x').rows.length, 0);
});

// ---------- สถิติ ----------

const ints = s => s.split(' ').map(c => '23456789TJQKA'.indexOf(c[0]) * 4 + 'shdc'.indexOf(c[1]));
// โต๊ะที่จดสถิติด้วย ทุกคนมีบัญชี u0, u1, … ยกเว้นคนใน guests
function tracked(stacks, rules, guests = []) {
  const t = T(stacks, rules), g = newGame('g', 0);
  t.s.players.forEach((p, i) => { if (!guests.includes(i)) t.s.accounts[p.token] = { pid: 'u' + i, name: p.name }; });
  t.onHand = hand => recordHand(g, hand, id => t.s.accounts[t.byId(id).token]?.pid);
  return { t, g };
}

test('สถิติบนโต๊ะ: ตรงกับใบผลเกม ขยับตอนจบมือเท่านั้น ทุกคนเห็นเท่ากัน และไม่ส่งถ้าไม่ได้เปิด', () => {
  const t = table([5000, 5000, 5000, 5000], { hud: true, straddle: true, bombEvery: 7 }), g = newGame('g', 0), ps = t.s.players, seen = id => JSON.stringify(t.viewFor(id, 0).players.map(p => p.hud));
  t.onHand = hand => { recordHand(g, hand, id => id); tallyHand(t.s.tally, hand); };
  assert.equal(seen(null), '[[0,0,0],[0,0,0],[0,0,0],[0,0,0]]');
  for (let i = 0, was = seen(null), hands = 0; i < 1500; i++) {
    const q = t.byId(t.s.turn), k = randomInt(6);
    if (q) { const o = t.options(q); t.act(q.id, k === 0 && o.toCall ? 'fold' : k === 1 && o.canRaise ? 'raise' : o.toCall ? 'call' : 'check', o.minTo, 0); q.sitOut = false; }
    else { if (t.s.street === 'end') for (const p of ps) if (!p.stack) t.rebuy(p.id); t.tick(t.s.nextAt); }
    if (g.hands === hands) assert.equal(seen(null), was);
    was = seen(null); hands = g.hands;
  }
  assert.ok(g.hands > 30, g.hands); const rows = ps.map(p => { const { h, v, r } = g.players[p.id]; return [h, v, r]; });
  assert.equal(seen(null), JSON.stringify(rows)); assert.ok(rows.every(([h, v, r]) => v > 0 && v <= h && r <= v));
  for (const p of ps) assert.equal(seen(p.id), seen(null));
  t.s.cfg.hud = false; assert.ok(t.viewFor(ps[0].id, 0).players.every(p => !('hud' in p)));
  t.s.cfg.hud = true; const old = JSON.parse(JSON.stringify(t.s)); delete old.tally; assert.deepEqual(new Table(old).viewFor(null, 0).players[0].hud, [0, 0, 0]); // ห้องที่เซฟไว้ก่อนมีของนี้
});

test('สถิติ: ตัวคิดคะแนนแบบเร็วตรงกับตัวหลัก', () => {
  for (let n = 0; n < 4000; n++) {
    const d = newDeck(), a = d.slice(0, 7), b = [...d.slice(7, 9), ...d.slice(2, 7)], k = x => fastScore(ints(x.join(' ')));
    assert.equal(Math.sign(k(a) - k(b)), Math.sign(bestHand(a).score - bestHand(b).score), a.join(' ') + ' / ' + b.join(' '));
  }
  assert.ok(fastScore(ints('6s 5d 4h 3c 2d')) > fastScore(ints('As 2d 3h 4c 5d')));
  assert.ok(fastScore(ints('As Ks Qs Js Ts 2d 2h')) > fastScore(ints('2s 2d 2h 2c Ah Kd Kc')));
});

test('สถิติ: โอกาสชนะ', () => {
  const near = (x, y, d) => assert.ok(Math.abs(x - y) < d, `${x} ควรใกล้ ${y}`);
  near(equity([ints('As Ah'), ints('Ks Kh')], [])[0], .82, .03);
  near(equity([ints('As Ks'), ints('Qh Qd')], ints('2s 7s Jd'))[0], .5485, .03);
  near(equity([ints('As Ah'), ints('Ks Kh')], ints('2c 7d 9s Jd'))[1], 2 / 44, 1e-9);
  assert.deepEqual(equity([ints('As Kd'), ints('Ac Kh')], ints('Qs Jd Th 2c 3c')), [.5, .5]);
});

test('โอกาสชนะบนโต๊ะ: เปลี่ยนตามไพ่กลาง จบที่ 100/0 เสมอแบ่งเท่ากัน และไม่โชว์ถ้ายังมีไพ่คว่ำ', () => {
  const near = (x, y, d) => assert.ok(Math.abs(x - y) < d, `${x} ควรใกล้ ${y}`), odds = t => tableOdds(t.viewFor(null, 0)), next = t => t.tick(t.s.nextAt);
  let t = table([5000, 5000, 5000]); // ตัวอย่างจากถ่ายทอดสด: Q8 ดอกจิก กับ AJ บนกระดาน K 5 4
  rig(t, ['Qc 8c', 'Ac Jd', '7s 2h'], 'Kh 5h 4s 8d 9s');
  act(t, 'call'); act(t, 'call'); act(t, 'check'); next(t); assert.equal(odds(t), null); // ยังไม่มีใครเปิดไพ่
  act(t, 'raise', 4900); assert.equal(odds(t), null); act(t, 'fold'); act(t, 'call');
  let o = odds(t); assert.deepEqual(Object.keys(o), [P(t, 0).id, P(t, 1).id]); near(o[P(t, 0).id][0], .25, .03); near(o[P(t, 0).id][0] + o[P(t, 1).id][0], 1, 1e-9);
  assert.deepEqual(o, odds(t)); next(t); // ได้คู่ 8 ที่ turn เหลือ A กับ J ที่กลับมาชนะ
  o = odds(t); near(o[P(t, 1).id][0], 6 / 44, 1e-9); next(t); assert.equal(t.s.street, 'river'); assert.deepEqual(Object.values(odds(t)), [[1], [0]]);
  next(t); assert.equal(t.s.street, 'end'); assert.deepEqual(Object.values(odds(t)), [[1], [0]]); next(t); assert.equal(odds(t), null);

  t = table([5000, 5000, 5000]); rig(t, ['As Kd', 'Ac Kh', '7s 2h'], 'Qs Jd Th 2c 3c'); // ก่อน flop สองคนไพ่เดียวกัน จบแล้วเสมอ
  act(t, 'raise', 5000); act(t, 'call'); act(t, 'fold'); near(odds(t)[P(t, 0).id][0], .5, .02); assert.deepEqual(odds(t), odds(t));
  finish(t); assert.deepEqual(Object.values(odds(t)), [[.5], [.5]]);

  t = table([5000, 5000, 5000], { runTwice: true }); rig(t, ['As Ah', 'Kd Kh', 'Ks 7c'], '2c 5d 9s Jd 3h'); // เปิดสองรอบ แยกเลขของแต่ละกระดาน
  t.s.deck.unshift('Kc', 'x', '4d', 'x', 'Tc', '8h', '6c', 'x');
  act(t, 'raise', 5000); act(t, 'call'); act(t, 'call'); o = odds(t); assert.equal(Object.keys(o).length, 3); near(Object.values(o).reduce((a, x) => a + x[0], 0), 1, 1e-9);
  for (const p of t.s.players) t.voteTwice(p.id, true, 0);
  assert.equal(Object.values(odds(t))[0].length, 1); while (t.s.board.length < 5) next(t); // สองกระดานเริ่มเหมือนกัน แล้วแยกกันตอนไพ่ใบใหม่มา
  assert.ok(Object.values(odds(t)).every(x => x.length === 2)); assert.equal(odds(t)[P(t, 0).id][0], 1);
  finish(t); assert.deepEqual(Object.values(odds(t)), [[1, 0], [0, 1], [0, 0]]);
});

test('สถิติ: นับมือ ลงเงินเอง raise all-in ดวง และ bad beat', () => {
  const { t, g } = tracked([2000, 2000, 2000], { mode: 'cash' }, []);
  rig(t, ['As Ah', 'Ks Kh', '7c 2d'], 'Kd 8s 5c 3h 9d');
  act(t, 'raise', 300); act(t, 'raise', 2000); act(t, 'fold'); act(t, 'call'); finish(t);
  const [a, b, c] = ['u0', 'u1', 'u2'].map(k => g.players[k]);
  assert.deepEqual([a.h, a.w, a.v, a.r, a.a, a.s, a.sw], [1, 0, 1, 1, 1, 1, 0]);
  assert.deepEqual([b.h, b.w, b.v, b.r, b.a, b.s, b.sw], [1, 1, 1, 1, 1, 1, 1]);
  assert.deepEqual([c.h, c.v, c.r, c.a, c.s, c.net], [1, 0, 0, 0, 0, -100]);
  assert.equal(a.net + b.net + c.net, 0); assert.equal(b.pot, 4100);
  assert.ok(a.luck < -3000 && Math.abs(a.luck + b.luck) <= 2, `${a.luck} ${b.luck}`);
  assert.equal(g.top.beat[0].pid, 'u0'); assert.ok(g.top.beat[0].val > 780); assert.equal(g.top.best[0].pid, 'u1');
  assert.ok(!JSON.stringify(g).includes('7c 2d'), 'ไพ่ที่หมอบห้ามหลุด');
});

test('เช็คดวง: นับทุกมือรวมที่หมอบ มือที่จบก่อนนับไพ่ที่จะเปิดต่อ และไม่ส่งระหว่างเล่น', () => {
  const { t, g } = tracked([5000, 5000, 5000, 5000], { mode: 'cash' }, [3]), doc = more => gameDoc(g, t, { room: 'R', host: 'h', done: false, now: 5, ...more });
  rig(t, ['8h 2d', '9s 9d', 'Ac 7c', 'Kh Qh'], 'As Kd 3c 5h 2c'); // จบก่อน flop: u0 เข้าคู่ที่ river, u1 คู่ในมือ, u2 เข้าคู่ตั้งแต่ flop
  while (t.s.street === 'pre') act(t, 'fold');
  assert.equal(t.s.board.length, 0); assert.equal(t.s.deck.length, 8); // ดูไพ่ที่เหลือโดยไม่หยิบออกจากสำรับ
  assert.deepEqual(g.cards, { u0: { n: 1, pp: 0, f: 0, t: 0, r: 1 }, u1: { n: 1, pp: 1, f: 0, t: 0, r: 0 }, u2: { n: 1, pp: 0, f: 1, t: 1, r: 1 } });
  t.tick(t.s.nextAt); rig(t, ['Jh 5d', 'Ks 4d', 'Ac 7c', 'Kh Qh'], 'As Kd 3c 5h 2c'); // เล่นจนถึง turn
  let n = 0; while (t.s.board.length < 4) { assert.ok(n++ < 20); if (t.s.turn) act(t, t.options(t.byId(t.s.turn)).toCall ? 'call' : 'check'); else t.tick(t.s.nextAt); }
  while (t.s.street !== 'end') { if (!t.s.turn) t.tick(t.s.nextAt); else if (t.options(t.byId(t.s.turn)).toCall) act(t, 'fold'); else act(t, 'raise', 100); }
  assert.equal(t.s.board.length, 4);
  assert.deepEqual([g.cards.u0, g.cards.u1, g.cards.u2.f], [{ n: 2, pp: 0, f: 0, t: 1, r: 2 }, { n: 2, pp: 1, f: 1, t: 1, r: 1 }, 2]);
  assert.equal(doc().luck, undefined); assert.equal(doc({ ended: true }).luck, g.cards); assert.equal(doc({ done: true }).luck, g.cards);
  assert.equal(doc({ done: true }).cards, undefined); // เล่นกันน้อยมือ ไม่ส่งยอดรวม
  for (const x of [doc({ done: true }), t.s.history, t.viewFor('p0', 0), t.historyFor('p0')]) assert.ok(!JSON.stringify(x).includes('full'));
  assert.ok(!JSON.stringify(doc({ done: true })).includes('7c')); assert.equal(gameDoc(newGame('x', 0), t, { room: 'R', host: 'h', done: true, now: 5 }).luck, undefined);
});

test('เช็คดวง: ยอดรวมของกลุ่มไม่บอกว่าใคร และส่งเมื่อคนกับมือมากพอ', () => {
  const { t } = tracked([5000, 5000, 5000, 5000], { mode: 'cash' }, [3]), c = n => ({ n, pp: 2, f: 10, t: 12, r: 15 });
  const doc = cards => gameDoc({ ...newGame('x', 0), cards }, t, { room: 'R', host: 'h', done: true, now: 5 });
  const d = doc({ u0: c(34), u1: c(33), u2: c(33) }); assert.deepEqual(d.cards, { n: 100, pp: 6, f: 30, t: 36, r: 45 }); assert.deepEqual(Object.keys(d.luck), ['u0', 'u1', 'u2']);
  assert.equal(doc({ u0: c(33), u1: c(33), u2: c(33) }).cards, undefined); assert.equal(doc({ u0: c(300), u1: c(300) }).cards, undefined);
  assert.deepEqual(addCards([]), { n: 0, pp: 0, f: 0, t: 0, r: 0 });
});

test('เช็คดวง: ค่าตามทฤษฎีและช่วงปกติ', () => {
  const near = (x, y, d = 5e-5) => assert.ok(Math.abs(x - y) < d, `${x} ควรใกล้ ${y}`);
  LUCK.forEach(([, , , p], i) => near(p, [.05882, .32429, .41055, .48743][i]));
  // เทียบกับการบวกความน่าจะเป็นตรงๆ
  const tail = (n, p, from, to) => { let c = 1, s = 0; for (let k = 0; k <= n; k++) { if (k >= from && k <= to) s += c * p ** k * (1 - p) ** (n - k); c = c * (n - k) / (k + 1); } return s; };
  for (const n of [1, 5, 40, 219]) for (const [, , , p] of LUCK) {
    const [lo, hi] = usual(n, p);
    assert.ok(tail(n, p, 0, lo - 1) <= .0015 && tail(n, p, hi + 1, n) <= .0015001, `${n} ${p}`);
    assert.ok(tail(n, p, 0, lo) > .0015 && (hi === 0 || tail(n, p, hi, n) > .0015), `ช่วงกว้างเกิน ${n} ${p}`);
  }
  const [lo, hi] = usual(50000, .5); assert.ok(lo > 24600 && lo < 24700 && hi > 25300 && hi < 25400);
});

test('เช็คดวง: อ่านผลทีละข้อและสรุปเป็นคำ', () => {
  const c = { n: 342, pp: 23, f: 95, t: 133, r: 168 }, off = x => readLuck(x).map(y => y.off);
  assert.deepEqual(readLuck(c).map(x => [x.n, x.k]), [[342, 23], [319, 95], [319, 133], [319, 168]]); assert.deepEqual(off(c), [false, false, false, false]);
  assert.deepEqual(off({ n: 342, pp: 38, f: 109, t: 141, r: 171 }), [true, false, false, false]); assert.deepEqual(off({ ...c, f: 60 }), [false, true, false, false]);
  const words = [[7, 110], [17, 150], [20, 157], [24, 165], [38, 171]].map(([pp, r]) => mood({ n: 342, pp, f: 0, t: 0, r }));
  assert.deepEqual(words, ['ดวงแย่กว่าปกติ', 'ดวงแย่กว่าปกตินิดหน่อย', 'ดวงกลางๆ ตามปกติ', 'ดวงดีกว่าปกตินิดหน่อย', 'ดวงดีกว่าปกติ']);
});

test('สถิติ: draw เยอะแต่ไม่ติด และคนไม่ login ไม่ถูกนับ', () => {
  const { t, g } = tracked([2000, 2000, 2000], { mode: 'cash' }, [2]);
  rig(t, ['9s 8s', 'Ac Ad', '7c 2d'], '7s 6s Kd 2h 3c');
  act(t, 'raise', 2000); act(t, 'call'); act(t, 'fold'); finish(t);
  assert.equal(g.top.draw.length, 1); assert.equal(g.top.draw[0].pid, 'u0'); assert.ok(g.top.draw[0].outs[0] >= 14);
  assert.deepEqual(Object.keys(g.players), ['u0', 'u1']);
});

test('สถิติ: สรุปทัวร์ ITM bubble และน็อกใคร', () => {
  const { t, g } = tracked([1000, 600, 300], { buyIn: 100, payout: [100], bountyMode: 'pko', bounty: 40 });
  rig(t, ['As Ad', '2c 7d', 'Ks Kd'], 'Qh Jc 8s 4d 3h');
  while (t.s.turn) { const o = t.options(t.byId(t.s.turn)); act(t, o.canRaise ? 'raise' : 'call', o.maxTo); }
  finish(t); t.tick(t.s.nextAt);
  const d = gameDoc(g, t, { room: 'ABCDEF', host: 'h', done: true, now: 5 }), { u0, u1, u2 } = d.players;
  assert.deepEqual([u0.place, u0.itm, u0.bubble, u0.money, u0.ko], [1, true, false, 200, { u2: 1, u1: 1 }]);
  assert.deepEqual([u1.place, u1.itm, u1.bubble, u1.money], [2, false, true, -100]);
  assert.deepEqual([u2.place, u2.itm, u2.bubble], [3, false, false]);
  assert.deepEqual(d.pids, ['u0', 'u1', 'u2']); assert.ok(!JSON.stringify(d).includes('t0'));
  t.reset(); assert.equal(t.s.rec, null); assert.equal(Object.keys(t.s.accounts).length, 3);
});

test('ที่นั่ง: สุ่มตอนเริ่ม ย้ายเองไม่ได้ และสลับตามรอบ', () => {
  const open = (rules, n = 6) => { const t = Table.create({ sb: 50, stack: 10000, levelMin: 5, ...rules }); for (let i = 0; i < n; i++) t.join('t' + i, 'P' + i); return t; };
  const where = t => t.s.players.map(p => p.seat).join(), bb = t => t.s.players.find(p => p.last === 'BB')?.id;
  const firsts = new Set();
  for (let k = 0; k < 40; k++) { const t = open({ mode: 'cash' }); t.start(0); assert.deepEqual(t.seated().map(p => p.seat), [0, 1, 3, 5, 6, 8]); firsts.add(where(t)); }
  assert.ok(firsts.size > 20);
  const end = (t, now) => { while (t.s.turn) t.act(t.s.turn, t.options(t.byId(t.s.turn)).toCall ? 'fold' : 'check', 0, now); t.s.nextAt = now; t.tick(now); };
  // cash ทุก 10 นาที: ยังไม่ถึงเวลาไม่สลับ ถึงแล้วสลับตอนจบมือ และคนเดิมไม่โดน BB ซ้ำ
  for (let k = 0; k < 30; k++) {
    const t = open({ mode: 'cash', shuffleEvery: 10, shuffleBy: 'level' }, 2 + k % 8);
    assert.equal(t.s.cfg.shuffleBy, 'min'); t.start(0);
    const was = where(t); end(t, 599999); assert.equal(where(t), was); assert.equal(t.s.handNo, 2);
    const last = bb(t); assert.equal(t.sit('t0', 'P0'), false);
    end(t, 600000); assert.equal(t.s.shuffled, 3); assert.ok(bb(t) !== last); assert.equal(new Set(t.seated().map(p => p.seat)).size, t.s.players.length);
    end(t, 600001); assert.equal(t.s.shuffled, 3);
  }
  const t = open({ mode: 'tournament', shuffleEvery: 2, shuffleBy: 'level' }); t.start(0);
  t.s.level = 1; end(t, 1); assert.equal(t.s.shuffled, 1); t.s.level = 2; end(t, 2); assert.equal(t.s.shuffled, 3); t.s.level = 3; end(t, 3); assert.equal(t.s.shuffled, 3);
});

test('Early bird: มาก่อนเริ่มได้ชิปเพิ่ม รวมคนในคิว แต่คนเข้าสายและซื้อใหม่ไม่ได้', () => {
  const t = Table.create({ mode: 'tournament', sb: 50, stack: 10000, earlyPct: 25, lateUntil: 3, rebuyMax: 1, rebuyUntil: 3 });
  for (let i = 0; i < 10; i++) t.join('t' + i, 'P' + i);
  t.enqueue('q', 'Q', 0); t.start(0);
  assert.ok(t.s.players.every(p => p.stack + p.total === 12500 && p.bought === 12500));
  t.setRules({ earlyPct: 90 }); assert.equal((t.s.newRules || t.s.cfg).earlyPct, 25);
  t.clearHand(); for (const i of [3, 4]) Object.assign(P(t, i), { stack: 0, out: 100 + i, noRebuy: true });
  t.fill(0); assert.equal(t.byToken('q').stack, 12500);
  assert.equal(t.join('late', 'สาย').stack, 10000);
  Object.assign(P(t, 5), { stack: 0, out: 110 }); assert.ok(t.reenter(P(t, 5))); assert.equal(P(t, 5).stack, 10000);
  assert.equal(Table.create({ mode: 'cash', earlyPct: 25 }).s.cfg.earlyPct, undefined);
});

test('โชว์ไพ่หลังจบมือ: คนที่หมอบก็โชว์ได้ และเพื่อนเห็น', () => {
  const t = table([1000, 1000, 1000]);
  act(t, 'fold'); act(t, 'fold');
  const p = P(t, 0), seen = () => t.viewFor('p2', 0).players[0].cards;
  assert.equal(t.s.street, 'end'); assert.deepEqual(seen(), [null, null]);
  assert.ok(t.showCards(p.id, undefined, true, t.s.nextAt - 10)); assert.deepEqual(seen(), p.cards); assert.ok(t.s.nextAt > 3500);
  assert.equal(t.showCards(p.id, 0), false);
});

test('Rake ทัวร์: หักจากกองรางวัลก่อนแบ่ง ไม่แตะค่าหัว แก้หลังเริ่มไม่ได้', () => {
  const m = (n, o) => T(Array(n).fill(1000), o).money();
  assert.deepEqual([m(2, { buyIn: 50, feePct: 2 }).fee, m(2, { buyIn: 50, feePct: 2 }).pool, m(2, { buyIn: 50, feePct: 2 }).prizes], [2, 98, [98]]);
  assert.deepEqual([m(10, { buyIn: 100, feePct: 5 }).fee, m(10, { buyIn: 100, feePct: 5, payout: [50, 30, 20] }).prizes], [50, [475, 285, 190]]);
  const b = m(4, { buyIn: 100, bounty: 50, bountyMode: 'pko', feePct: 10 }); assert.deepEqual([b.fee, b.pool], [20, 180]);
  assert.equal(m(2, { buyIn: 20, feePct: 2 }).fee, 0); assert.equal(m(3, { buyIn: 100 }).fee, 0);
  const t = T([1000, 1000, 1000], { buyIn: 100, feePct: 2 }); t.setRules({ feePct: 20 }); assert.equal((t.s.newRules || t.s.cfg).feePct, 2);
  assert.equal(t.viewFor('p1', 0).money.fee, 6);
  assert.equal(Table.create({ mode: 'tournament', feePct: 5 }).s.cfg.feePct, 0); // ไม่มีกองรางวัลก็ไม่มีอะไรให้หัก
});

test('โชว์ไพ่ทีละใบ: เลือกไว้ก่อนเป็นความลับจนจบมือ', () => {
  const t = table([1000, 1000, 1000]), p = P(t, 0), eyes = id => t.viewFor(id, 0).players[0], [a, b] = p.cards;
  assert.ok(t.showCards('p1', 0)); assert.ok(t.showCards('p1', 1)); assert.ok(t.showCards('p1', 0, false)); // เปลี่ยนใจได้ระหว่างมือ
  assert.equal(t.showCards('p1', 2), false); assert.equal(t.showCards('p1', 1), false);
  assert.deepEqual(eyes('p2').cards, [null, null]); assert.equal(eyes('p2').pick, undefined); assert.deepEqual(eyes('p1').pick, [false, true]);
  act(t, 'fold'); act(t, 'fold');
  assert.deepEqual(eyes('p2').cards, [null, b]); assert.equal(t.s.nextAt, 5000);
  const row = me => t.historyFor(me)[0].rows.find(r => r.id === 'p1');
  assert.deepEqual(row('p2').cards, [null, b]); assert.equal(row('p2').pick, undefined); assert.deepEqual(row('p1').cards, [a, b]);
  assert.equal(t.showCards('p1', 1, false), false); // เปิดแล้วเอาคืนไม่ได้
  assert.ok(t.showCards('p1', 0)); assert.deepEqual(row('p2').cards, [a, b]);
  t.tick(t.s.nextAt); assert.deepEqual(eyes('p1').pick, [false, false]); // มือใหม่เริ่มเลือกใหม่
});

test('Rake: หักตาม % มีเพดาน จบก่อน flop ไม่หัก และทัวร์ไม่มี', () => {
  let t = table([10000, 10000, 10000], { rakePct: 5, rakeCap: 0 }); act(t, 'raise', 1000); act(t, 'fold'); act(t, 'fold'); assert.equal(t.s.rake, 0);
  const flop = o => { const t = table([10000, 10000, 10000], o); act(t, 'raise', 1000); act(t, 'call'); act(t, 'fold'); t.tick(t.s.nextAt); act(t, 'raise', 500); act(t, 'fold'); return t; };
  t = flop({ rakePct: 5, rakeCap: 0 }); // pot 2100 ส่วน 500 ที่ไม่มีใครตามได้คืนเต็ม
  assert.equal(t.s.result.pot, 2100); assert.equal(t.s.rake, 105); assert.equal(t.s.result.wins[0].amount, 1995); assert.equal(chips(t), 29895);
  assert.equal(t.viewFor('p1', 0).rake, 105); assert.equal(t.historyFor('p1')[0].rake, 105);
  assert.equal(flop({ rakePct: 5, rakeCap: 1 }).s.rake, 100);
  assert.equal(flop({ rakePct: 2.5, rakeCap: 3 }).s.rake, 52);
  assert.equal(T([1000, 1000], { rakePct: 5 }).s.cfg.rakePct, 0);
  const pct = x => Table.create({ mode: 'cash', rakePct: x }).s.cfg.rakePct;
  assert.deepEqual([undefined, -3, 'x', 2.6, 99].map(pct), [0, 0, 0, 2.5, 20]);
});

test('ชื่อผีคำผวนพอสำหรับทุกคนและไม่ซ้ำ', () => {
  assert.ok(new Set(GHOSTS.map(g => g[0])).size === GHOSTS.length && GHOSTS.length >= 30);
  assert.ok(GHOSTS.every(([a, b]) => a.startsWith('ผี') && /ี[่้]?$/.test(b)));
});

test('ชื่อตำแหน่งตามจำนวนคน', () => {
  const names = n => { const ps = Array.from({ length: n }, (_, i) => ({ id: i, seat: i, inHand: true })), r = positions([...ps, { id: 'x', seat: 9.5, inHand: false }], 0); return ps.map(p => r[p.id]).join(' '); };
  assert.equal(names(2), 'BTN BB'); assert.equal(names(3), 'BTN SB BB'); assert.equal(names(4), 'BTN SB BB CO'); assert.equal(names(5), 'BTN SB BB UTG CO');
  assert.equal(names(6), 'BTN SB BB UTG HJ CO'); assert.equal(names(7), 'BTN SB BB UTG LJ HJ CO');
  assert.equal(names(10), 'BTN SB BB UTG UTG+1 UTG+2 UTG+3 LJ HJ CO');
  const t = T([1000, 1000, 1000, 1000]), p = positions(t.s.players, t.s.btn), at = k => t.s.players.find(x => p[x.id] === k);
  assert.equal(at('BTN').seat, t.s.btn); assert.equal(at('SB').last, 'SB'); assert.equal(at('BB').last, 'BB'); assert.equal(t.s.turn, at('CO').id);
});

test('ไฮไลต์: มือเด่น คนไม่ login ก็นับ และไม่เผยไพ่ที่หมอบ', () => {
  const t = T([2000, 2000, 2000]), g = newGame('', 0);
  t.onHand = hand => recordHand(g, hand, id => id);
  rig(t, ['As Ah', 'Ks Kh', '7c 2d'], 'Kd 8s 5c 3h 9d');
  act(t, 'raise', 300); act(t, 'raise', 2000); act(t, 'fold'); act(t, 'call'); finish(t);
  const accounts = Object.fromEntries(t.s.players.map(p => [p.token, { pid: p.id, name: p.name }]));
  const doc = gameDoc(g, t, { done: true, now: 1, accounts }), r = recapOf(doc), [a, b] = t.s.players;
  assert.deepEqual([r.top.best.pid, r.top.pot.pid, r.top.beat.pid, r.top.draw], [b.id, b.id, a.id, null]);
  assert.equal(Object.keys(doc.players).length, 3); assert.equal(r.top.beat.rows.length, 2); assert.equal(r.at, 1);
  assert.ok(!JSON.stringify(r).includes('7c 2d')); assert.ok(!JSON.stringify(r).includes(a.token + '"'));
});

test('ไฮไลต์: ฉายาคนละหนึ่ง และต้องเป็นที่หนึ่งของเรื่องนั้นจริง', () => {
  const p = (name, place, more) => ({ name, place, h: 20, w: 2, v: 6, r: 1, a: 0, luck: 0, kos: 0, buys: 0, bubble: false, ...more });
  const n = nicknames({ entries: 5, players: {
    a: p('A', 1, { kos: 3, a: 5, w: 9 }), b: p('B', 2, { bubble: true, luck: -5000 }), c: p('C', 3, { a: 4, luck: -2500 }), d: p('D', 4, { v: 2 }), e: p('E', 5, { h: 3, v: 3, r: 3 }),
  } });
  // C all-in 4 ครั้งแต่ A มากกว่า จึงไม่ได้ฉายา และ E เล่นน้อยเกินจะตัดสินสไตล์
  assert.deepEqual(n.map(x => [x.pid, x.title]), [['a', 'นักล่า'], ['b', 'ราชา Bubble'], ['d', 'สายหิน'], ['e', 'มาไวไปไว']]);
  assert.deepEqual(nicknames({ entries: 2, players: { a: p('A', 1, { h: 1, w: 1 }), b: p('B', 2, { h: 1, w: 0 }) } }), []);
});

test('อันดับ: ช่วงสัปดาห์เริ่มวันจันทร์ และเดือน', () => {
  const at = (...x) => +new Date(...x), r = (k, b, now) => { const { from, to } = rangeOf(k, b, now); return [from, to]; };
  assert.deepEqual(r('week', 0, at(2026, 11, 20, 23, 59)), [at(2026, 11, 14), at(2026, 11, 21)]); // อาทิตย์ยังเป็นสัปดาห์เดิม
  assert.deepEqual(r('week', 0, at(2026, 11, 21)), [at(2026, 11, 21), at(2026, 11, 28)]);
  assert.deepEqual(r('week', 1, at(2027, 0, 2)), [at(2026, 11, 21), at(2026, 11, 28)]);
  assert.deepEqual(r('month', 1, at(2027, 0, 31)), [at(2026, 11, 1), at(2027, 0, 1)]);
  assert.deepEqual(r('year', 0, at(2027, 0, 1)), [at(2027, 0, 1), at(2028, 0, 1)]);
  assert.deepEqual(r('year', 1, at(2027, 11, 31, 23, 59)), [at(2026, 0, 1), at(2027, 0, 1)]);
  assert.equal(rangeOf('all').from, 0);
});

test('คะแนนฤดูกาล: เดือนละ 5 ทัวร์ดีสุด ปีละ 9 เดือนดีสุด', () => {
  // ทัวร์ n คน: 'a' จบที่ k ที่เหลือเป็นคนอื่น แต้มตามสูตรของ gameDoc
  const tour = (at, n, k, more) => ({ at: +new Date(...at), mode: 'tournament', entries: n, players: { a: { place: k, pts: n - k + 1 + Math.max(0, 4 - k), itm: k < 4, bubble: k === 4 } }, prizes: true, ...more });
  const month = m => [1, 9, 2, 3, 5, 4, 1].map((k, i) => tour([2027, m, 1 + i], 9, k)); // แต้ม 13 1 10 8 1 6 13
  const one = season(month(0)).a;
  assert.deepEqual([one.pts, one.wins, one.itm], [13 + 13 + 10 + 8 + 6, 2, 4]);
  assert.deepEqual(one.months, [{ from: +new Date(2027, 0, 1), pts: 50, best: [13, 13, 10, 8, 6], n: 7, used: true }]);
  // ทัวร์เล็ก ทัวร์ที่ไม่จบ และ cash ไม่นับ
  const skip = [tour([2027, 0, 9], SEASON.field - 1, 1), tour([2027, 0, 9], 9, 1, { players: { a: { h: 5 } } }), tour([2027, 0, 9], 9, 1, { mode: 'cash' })];
  assert.deepEqual(season(skip), {});
  assert.deepEqual(season([...month(0), ...skip]).a, one);
  assert.equal(season([tour([2027, 0, 9], SEASON.field, 1)]).a.pts, 9); assert.equal(season([tour([2026, 11, 31, 23, 59], SEASON.field, 1)]).a.pts, 8); // แชมป์บวก 4 เริ่มปี 2027
  // เกมสุดท้ายของเดือนกับเกมแรกของเดือนถัดไปอยู่คนละเดือน
  assert.deepEqual(season([tour([2027, 0, 31, 23, 59], 9, 1), tour([2027, 1, 1], 9, 2)]).a.months.map(m => m.pts), [13, 10]);
  // 11 เดือน เดือน ก.พ. กับ มี.ค. แต้มน้อยสุดจึงไม่ถูกนับ
  const year = [...Array(11).keys()].flatMap(m => m === 1 ? [tour([2027, 1, 3], 9, 9)] : m === 2 ? [tour([2027, 2, 3], 9, 1)] : month(m)), y = season(year).a;
  assert.equal(y.pts, 50 * 9);
  assert.deepEqual(y.months.filter(m => !m.used).map(m => m.pts), [1, 13]);
  assert.equal(season(year.reverse()).a.pts, y.pts); // ลำดับที่โหลดมาไม่มีผล
});

test('Mystery: มูลค่าซองรวมกันเท่ากองค่าหัว เรียงมากไปน้อย ไม่มีซองเปล่า', () => {
  for (let n = 1; n <= 24; n++) for (const b of [1, 2, 3, 7, 20, 25, 40, 50, 100, 250, 333, 1000]) {
    const l = envelopes(n, n * b, b); assert.equal(l.length, n); assert.equal(l.reduce((a, x) => a + x, 0), n * b);
    assert.ok(l.every((x, i) => Number.isInteger(x) && x > 0 && (!i || x <= l[i - 1])), `${n} คน ค่าหัว ${b}: ${l}`);
  }
  assert.deepEqual(envelopes(9, 450, 50), [210, 80, 50, 40, 20, 20, 10, 10, 10]); assert.deepEqual(envelopes(0, 0, 50), []);
});

test('Mystery: คนที่น็อกเลือกซองเอง ลำดับซองไม่หลุดไปถึงผู้เล่น', () => {
  const start = (n = 4, o) => {
    const t = Table.create({ mode: 'tournament', sb: 50, stack: 1000, buyIn: 100, bounty: 40, bountyMode: 'mystery', anteFrom: 0, ...o });
    for (let i = 0; i < n; i++) t.join('t' + i, 'P' + i);
    assert.equal(t.viewFor('p1', 0).env, null); assert.ok(t.start(0)); return t;
  };
  // ให้คนที่ถือปุ่ม all-in ชนกับ big blind แล้วปุ่มชนะ
  const bust = (t, now = 0) => {
    const s = t.s, w = t.byId(s.turn), l = t.alive().find(p => p.seat === s.bbSeat); w.cards = ['As', 'Ad']; l.cards = ['2c', '7d']; s.deck = ['x', 'Qh', 'Jc', '8s', 'x', '4d', 'x', '3h'].reverse();
    assert.ok(t.act(w.id, 'raise', t.options(w).maxTo, now)); while (s.turn && s.turn !== l.id) assert.ok(t.act(s.turn, 'fold', 0, now)); assert.ok(t.act(l.id, 'call', 0, now));
    let k = 0; while (s.street !== 'end') { assert.ok(k++ < 9); t.tick(s.nextAt); } return [w, l];
  };
  const sums = t => t.s.env.filter(e => !e.to).reduce((a, e) => a + e.v, 0);
  let t = start(), v = t.viewFor('p2', 0); assert.deepEqual(v.env.left, envelopes(4, 160, 40)); assert.deepEqual([v.env.shut, v.env.gone], [[0, 1, 2, 3], []]);
  const orders = new Set(Array.from({ length: 60 }, () => start().s.env.map(e => e.v).join())); assert.ok(orders.size > 5, 'ลำดับต้องสุ่ม');
  t.s.players[3].stack -= 0; let [w, l] = bust(t); const s = t.s, end = s.nextAt;
  assert.equal(s.result.kos, undefined); assert.deepEqual(s.result.picks, [{ id: l.id, by: [w.id], who: w.id }]); assert.deepEqual([w.won, w.kos], [0, 1]); balance(t);
  v = t.viewFor(l.id, end - 5000); assert.equal(v.pickLeft, 5000); assert.ok(!JSON.stringify(v).includes(JSON.stringify(s.env))); assert.deepEqual(Object.keys(v.env), ['shut', 'left', 'gone']); assert.deepEqual(v.env.left, envelopes(4, 160, 40));
  assert.ok(!t.pickEnv(l.id, 0, 1)); assert.ok(!t.pickEnv(w.id, 9, 1)); assert.ok(!t.pickEnv(w.id, '0', 1)); assert.ok(!t.pickEnv('p99', 0, 1));
  t.pause(true, 1); assert.ok(!t.pickEnv(w.id, 2, 1)); t.pause(false, 1);
  const want = s.env[2].v; assert.ok(t.pickEnv(w.id, 2, 1000)); assert.equal(w.won, want); assert.deepEqual(s.result.kos, [{ id: l.id, total: want, slot: 2, by: [{ id: w.id, cash: want, up: 0 }] }]); balance(t);
  assert.ok(!t.pickEnv(w.id, 1, 1000)); assert.equal(s.result.picks.length, 0); assert.equal(s.nextAt, 5500); assert.equal(t.viewFor('p1', 0).pickLeft, null);
  assert.deepEqual([t.viewFor('p1', 0).env.gone, t.viewFor('p1', 0).env.shut], [[want], [0, 1, 3]]); assert.equal(sums(t), 160 - want);
  // ไม่เลือกในเวลา ระบบสุ่มให้
  t = start(); [w] = bust(t); t.tick(t.s.nextAt); assert.equal(t.s.street, 'end'); assert.equal(t.s.result.kos.length, 1); assert.ok(w.won > 0); balance(t); t.tick(t.s.nextAt); assert.ok(t.midHand);
  // หลุดอยู่ตอนน็อก เปิดให้เลย
  t = start(); w = t.byId(t.s.turn); w.conn = false; bust(t); assert.equal(t.s.result.picks, undefined); assert.equal(t.s.result.kos[0].by[0].id, w.id); balance(t);
  // ซื้อใหม่และเข้าสาย เพิ่มซองละหนึ่งค่าหัว ซองที่เปิดแล้วไม่ขยับ
  t = start(4, { rebuyMax: 1, rebuyUntil: 5, lateUntil: 5 }); [w, l] = bust(t); assert.ok(t.pickEnv(w.id, 1, 1)); const got = w.won; assert.ok(t.rebuy(l.id, 1)); t.join('new', 'N', 1);
  assert.equal(t.s.env.length, 6); assert.deepEqual([t.s.env[1].v, t.s.env[1].to], [got, l.id]); assert.equal(sums(t), 240 - got); balance(t);
  // ห้องที่เซฟไว้ก่อนมีซอง เล่นต่อได้
  t = start(); delete t.s.env; t.s.players[0].won = 10; const old = new Table(JSON.parse(JSON.stringify(t.s))); assert.equal(old.viewFor('p1', 0).env, null); bust(old); assert.equal(old.s.result.picks.length, 1); old.tick(old.s.nextAt); balance(old);
  // เหลือสองคน: ซองของคนสุดท้ายเปิดเลย ซองที่เหลือเป็นของแชมป์
  t = start(2); w = t.byId(t.s.turn); l = t.s.players.find(p => p !== w); w.cards = ['As', 'Ad']; l.cards = ['2c', '7d']; t.s.deck = ['x', 'Qh', 'Jc', '8s', 'x', '4d', 'x', '3h'].reverse();
  act(t, 'raise', 1000); act(t, 'call'); finish(t); assert.equal(t.s.result.picks, undefined); assert.equal(t.s.result.kos.length, 1); t.tick(t.s.nextAt); assert.equal(t.s.phase, 'finished'); assert.equal(w.won, 80); balance(t);
});

test('แต้มต่อทัวร์: ติดเงินกับ bubble ได้แต้มเต็ม คนอื่นได้ 1', () => {
  // จบทัวร์ n คนตามอันดับ แล้วเทียบแต้มในห้องกับแต้มในหน้าอันดับ ต้องเท่ากันทุกคน
  const play = (n, o, dealt, kos = [], at = 0) => {
    const t = T(Array(n).fill(1000), o); t.s.accounts = Object.fromEntries(t.s.players.map((p, i) => [p.token, { pid: 'u' + i, name: p.name }]));
    t.s.players.forEach((p, i) => { p.place = i + 1; p.kos = kos[i] || 0; }); t.s.phase = 'finished'; if (dealt) t.s.dealt = { shares: Object.fromEntries(t.s.players.slice(0, dealt).map(p => [p.id, 100])) };
    t.score(at); const doc = gameDoc(newGame('x', at), t, { room: 'R', host: 'h', done: true, now: 5 });
    const room = t.s.players.map(p => t.s.season.rows[p.token].pts); if (doc.prizes) assert.deepEqual(t.s.players.map(p => !!t.s.season.rows[p.token].itm), t.s.players.map((p, i) => doc.players['u' + i].itm)); assert.deepEqual(t.s.players.map((p, i) => points(doc, doc.players['u' + i])), room); return room;
  };
  const buy = { buyIn: 100 };
  assert.deepEqual(play(9, buy), [12, 10, 8, 6, 1, 1, 1, 1, 1]); assert.deepEqual(play(5, buy), [8, 6, 4, 1, 1]);
  assert.deepEqual(play(9, { buyIn: 0 }), [12, 10, 8, 6, 1, 1, 1, 1, 1]); // ไม่ได้ตั้งเงินรางวัล ใช้ตารางมาตรฐาน
  assert.deepEqual(play(6, { ...buy, payout: [100] }), [9, 7, 1, 1, 1, 1]); assert.deepEqual(play(8, { ...buy, payout: [40, 30, 20, 10] }), [11, 9, 7, 5, 4, 1, 1, 1]);
  assert.deepEqual(play(8, { ...buy, payout: [60, 40] }, 4), [11, 9, 7, 5, 1, 1, 1, 1]); // ตกลงแบ่งเงิน 4 คน ทั้ง 4 คนถือว่าติดเงิน
  assert.deepEqual(play(2, buy), [5, 3]);
  assert.deepEqual(play(9, buy, 0, [], CHAMP_FROM - 1), [12, 10, 8, 6, 1, 1, 1, 1, 1]); assert.deepEqual(play(9, buy, 0, [], CHAMP_FROM), [13, 10, 8, 6, 1, 1, 1, 1, 1]); // ปี 2027 แชมป์บวก 4
  // KO นับเฉพาะทัวร์ Bounty คนละ +1 ไม่เกิน 3 ได้แม้ไม่ติดเงิน (ตัวเลขจากทัวร์จริง 26 ธ.ค. 2026)
  const kos = [9, 2, 3, 1, 3];
  for (const bountyMode of ['fixed', 'pko', 'mystery']) assert.deepEqual(play(9, { ...buy, bountyMode, bounty: 40 }, 0, kos), [15, 12, 11, 7, 4, 1, 1, 1, 1]);
  assert.deepEqual(play(9, buy, 0, kos), [12, 10, 8, 6, 1, 1, 1, 1, 1]);
});

test('อันดับ: รวมหลายเกม ชื่อล่าสุด เสมอกัน และคู่ปรับ', () => {
  const p = (name, more) => ({ name, h: 10, w: 2, a: 1, pot: 500, luck: 0, net: 0, ko: {}, best: null, ...more });
  const tour = (at, players) => ({ at, mode: 'tournament', prizes: true, players });
  const games = [
    tour(1, { a: p('เก่า', { place: 1, pts: 7, kos: 2, money: 100, itm: true, bubble: false, ko: { b: 1 } }), b: p('B', { place: 2, pts: 4, kos: 0, money: -100, itm: false, bubble: true }) }),
    tour(5, { a: p('ใหม่', { place: 2, pts: 4, kos: 0, money: -100, itm: false, bubble: true, pot: 900 }), b: p('B', { place: 1, pts: 7, kos: 1, money: 100, itm: true, bubble: false }), x: p('X', {}) }),
    tour(6, { a: p('ใหม่', { ko: { b: 1 } }) }), // ไม่จบ
    { at: 7, mode: 'cash', players: { a: p('ใหม่', { net: -2500, luck: -300, best: { val: 5, hand: 'Flush' } }), x: p('X', { net: 2500, luck: 300, best: { val: 9, hand: 'Quads' } }) } },
  ];
  const l = totals(games, { x: 'ชื่อปัจจุบัน' }), [a, b, x] = ['a', 'b', 'x'].map(k => l.find(y => y.pid === k));
  assert.deepEqual([a.name, a.h, a.tours, a.wins, a.itm, a.bubble, a.miss, a.pts, a.money, a.pot], ['ใหม่', 40, 2, 1, 1, 1, 1, 11, 0, 900]);
  assert.deepEqual([a.cashGames, a.cashH, a.net, x.net, x.tours, x.name], [1, 10, -2500, 2500, 0, 'ชื่อปัจจุบัน']);
  assert.deepEqual(ranked([a, b, x], y => y.pts, y => y.wins).map(y => [y.pid, y.place]), [['a', 1], ['b', 1], ['x', 3]]);
  assert.deepEqual(rivals(l), [{ by: 'ใหม่', who: 'B', n: 2 }]);
  const top = title => { const [, , val] = AWARDS.flatMap(g => g[1]).find(y => y[0] === title); return ranked(l.filter(y => val(y) > 0), val).map(y => y.pid); };
  assert.deepEqual([top('ไพ่ใหญ่สุด'), top('ดวงดีสุด'), top('ดวงซวยสุด')], [['x', 'a'], ['x'], ['a']]);
});

test('ห้องทัวร์ที่เซฟไว้ก่อนอัปเดตเปิดต่อได้', () => {
  const s = JSON.parse(JSON.stringify(T([1000, 0, 1000]).s));
  for (const k of ['ante', 'each', 'handLevel', 'breakDue', 'breakEnds', 'addonOpen', 'addonOnly', 'addonGo', 'waitEnds', 'outNo', 'queue', 'deal', 'dealAsk', 'dealHand', 'dealt', 'season']) delete s[k];
  for (const k of ['speed', 'levels', 'anteFrom', 'anteBy', 'antes', 'breakEvery', 'breakMin', 'lateUntil', 'rebuyMax', 'rebuyUntil', 'addonAt', 'addonStack', 'buyIn', 'addonCost', 'payout', 'bountyMode', 'bounty', 'bubble']) delete s.cfg[k];
  s.level = 2; for (const p of s.players) for (const k of ['out', 'buys', 'addon', 'noRebuy', 'keepTill', 'head', 'won', 'kos']) delete p[k];
  s.players[1].place = 3;
  const t = new Table(s); t.s.players[2].stack += 0;
  assert.equal(t.blindsAt(2).sb, 150); assert.equal(t.canSeatNew(), false);
  t.rank(); assert.deepEqual(t.s.players.map(p => p.place), [null, 3, null]);
  act(t, 'fold'); t.tick(t.s.nextAt); assert.equal(t.s.handNo, 2);
  // เริ่มไปแล้วด้วยการแบ่งแบบเดิม (ยังไม่มีตาราง) เงินรางวัลต้องไม่เปลี่ยนกลางเกม แม้ปิดเปิดห้องอีกรอบ
  const old = JSON.parse(JSON.stringify(T(Array(5).fill(1000), { buyIn: 100 }).s)); delete old.cfg.payTable;
  const o = new Table(JSON.parse(JSON.stringify(new Table(old).s))); assert.deepEqual(o.money().prizes, [325, 175]);
});

test('Bomb pot: ลงเท่ากัน เปิด flop เลย และคิว blind ไม่ขยับ', () => {
  const t = table([1000, 1000, 1000], { bombEvery: 2, bombBB: 3 });
  assert.equal(t.s.bomb, false); assert.equal(t.viewFor('p1', 0).bombIn, 1);
  act(t, 'fold'); act(t, 'fold'); t.tick(t.s.nextAt);
  assert.equal(t.s.handNo, 2); assert.ok(t.s.bomb);
  assert.deepEqual(t.s.players.map(p => p.total), [300, 300, 300]);
  assert.equal(t.s.turn, null); assert.equal(t.s.board.length, 0);
  t.tick(t.s.nextAt);
  assert.equal(t.s.street, 'flop'); assert.equal(t.s.btn, 1); assert.equal(turnSeat(t), 2);
  assert.equal(t.options(P(t, 2)).minTo, 100);
  act(t, 'raise', 100); act(t, 'fold'); act(t, 'fold'); t.tick(t.s.nextAt);
  assert.deepEqual([t.s.bomb, t.s.btn, t.s.sbSeat, t.s.bbSeat], [false, 1, 2, 0]);
});

test('Straddle: ลง 2 BB พูดคนสุดท้าย และ raise ขั้นต่ำเป็น 4 BB', () => {
  const t = table([10000, 10000, 10000, 10000], { straddle: true });
  assert.ok(t.setStraddle('p1', true)); // มือถัดไป BB อยู่ที่นั่ง 3 คนแรกที่ต้องเล่นคือที่นั่ง 0
  act(t, 'fold'); act(t, 'fold'); act(t, 'fold'); t.tick(t.s.nextAt);
  assert.equal(P(t, 0).bet, 200); assert.equal(turnSeat(t), 1);
  assert.equal(t.options(P(t, 1)).minTo, 400);
  act(t, 'call'); act(t, 'call'); act(t, 'call');
  assert.equal(turnSeat(t), 0); assert.ok(t.options(P(t, 0)).canRaise); act(t, 'check');
  t.tick(t.s.nextAt); assert.equal(t.s.street, 'flop');
});

test('Run it twice: ตกลงครบแบ่งกองครึ่งต่อกระดาน ไม่ครบเปิดรอบเดียว', () => {
  const go = () => {
    const t = table([1001, 1001], { runTwice: true });
    rig(t, ['As Ad', 'Ks Kd'], 'Qh Jc 8s 4d 3h');
    t.s.deck = ['x', 'Qh', 'Jc', '8s', 'x', '4d', 'x', '3h', 'x', 'Kh', '9c', '6s', 'x', '5d', 'x', '2h'].reverse();
    act(t, 'raise', 1001); act(t, 'call');
    assert.deepEqual(t.s.vote, []);
    return t;
  };
  let t = go();
  assert.ok(t.voteTwice('p1', true, 0)); assert.equal(t.voteTwice('p1', true, 0), false); assert.ok(t.voteTwice('p2', true, 0));
  finish(t);
  assert.deepEqual(t.s.board2, ['Kh', '9c', '6s', '5d', '2h']);
  assert.deepEqual(stacks(t), [1001, 1001]); assert.equal(t.s.result.runs.length, 2);
  for (const decide of [t => t.voteTwice('p2', false, 0), () => {}]) {
    t = go(); t.voteTwice('p1', true, 0); decide(t); finish(t);
    assert.equal(t.s.board2, null); assert.deepEqual(stacks(t), [2002, 0]);
  }
  t = go(); t.leave('p2', 0); finish(t); // ลุกระหว่างรอเปิดไพ่ ยังมีสิทธิ์ในกอง
  assert.equal(P(t, 1).folded, false); assert.equal(t.s.result.showdown, true);
});

test('เวลาสำรอง: ต่อเวลาให้เอง เหลือเท่าไรเก็บไว้ ใช้หมดแล้ว fold', () => {
  const t = table([1000, 1000, 1000], { bankSec: 20 });
  t.tick(30000);
  assert.ok(t.s.bankOn); assert.equal(turnSeat(t), 0); assert.equal(t.s.deadline, 50000);
  assert.ok(t.act('p1', 'call', 0, 42000));
  assert.equal(P(t, 0).bank, 8000); assert.equal(t.s.bankOn, false);
  t.tick(72000); t.tick(92000); // คนที่สองไม่ขยับเลย
  assert.equal(P(t, 1).last, 'Fold'); assert.equal(P(t, 1).bank, 0); assert.equal(turnSeat(t), 2);
});

test('เปลี่ยนกติกากลางมือมีผลมือถัดไป', () => {
  const t = table([1000, 1000, 1000]);
  t.setRules({ sevenTwo: 4, bankSec: 60 });
  assert.equal(t.s.cfg.sevenTwo, 0);
  act(t, 'fold'); act(t, 'fold'); t.tick(t.s.nextAt);
  assert.equal(t.s.cfg.sevenTwo, 4); assert.equal(P(t, 0).bank, 60000);
});

test('ประวัติมือ: ไพ่ที่ไม่ได้เปิดเห็นเฉพาะเจ้าของ', () => {
  const t = table([1000, 1000, 1000]);
  act(t, 'raise', 300); act(t, 'fold'); act(t, 'fold');
  const row = (me, who) => t.historyFor(me)[0].rows.find(r => r.id === who);
  assert.equal(row('p2', 'p1').cards, null); assert.equal(row('p1', 'p1').cards.length, 2); assert.equal(row(undefined, 'p2').cards, null);
  assert.deepEqual(t.historyFor('p1')[0].rows.map(r => r.net), [150, -50, -100]);
  t.showCards('p1'); assert.equal(row('p2', 'p1').cards.length, 2);
});

test('เหตุการณ์ล่าสุด: ปกติส่ง 15 บรรทัด บรรทัดยาวมากส่งเท่าที่ไหว โดยเอาของใหม่ไว้ก่อน', () => {
  const t = Table.create({ mode: 'cash', sb: 5, stack: 1000 }), got = x => { t.s.log = Array.from({ length: 40 }, (_, i) => i + ' ' + x); return t.viewFor(null, 0).log.map(y => parseInt(y)); };
  assert.deepEqual(got('ต้น ได้ 1,500 · Two Pair'), Array.from({ length: 15 }, (_, i) => 25 + i));
  assert.deepEqual(got('ก'.repeat(200)), [38, 39]);
});

test('ข้อความที่ส่งให้เพื่อนเล็กกว่า 16 KB เสมอ', () => {
  const size = x => new TextEncoder().encode(JSON.stringify(x)).length;
  const top = cleanConfig({ mode: 'tournament', sb: 100000, stack: 1e7, levels: Array(40).fill(1e9), antes: Array(40).fill(1e9), anteBy: 'all' });
  const t = Table.create({ mode: 'cash', sb: 50000, stack: 1e7, sevenTwo: 50, runTwice: true, straddle: true, bombEvery: 2 });
  for (let i = 0; i < 10; i++) t.join('t' + i, 'ก'.repeat(16));
  t.start(0);
  let now = 0, view = 0, hand = 0;
  for (let i = 0; i < 3000; i++) {
    if (t.s.vote) for (const p of t.alive()) t.voteTwice(p.id, true, now);
    const q = t.byId(t.s.turn);
    if (q) { const o = t.options(q); assert.ok(o.canRaise && randomInt(4) ? t.act(q.id, 'raise', o.minTo, now) : t.act(q.id, o.toCall ? 'call' : 'check', 0, now)); }
    else { now = Math.max(now, t.s.nextAt ?? now + 1); t.tick(now); }
    if (t.s.street === 'end') for (const p of t.s.players) t.rebuy(p.id);
    if (!(i % 5)) view = Math.max(view, size(t.viewFor('p1', now)));
  }
  for (const g of t.historyFor('p1')) hand = Math.max(hand, size(g));
  const spare = { id: 'p40', name: 'ก'.repeat(16), seat: null, conn: false, stack: 1e7, total: 0, bought: 1e7, place: 30, buys: 20, addon: false, noRebuy: false, cards: [], prize: 3e8, won: 3e8, head: 1e7, kos: 20 };
  view += size(Array(20).fill(spare)) + size(Array(10).fill('ก'.repeat(16))); // คนที่คืนที่นั่งแล้วกับชื่อในคิว
  view += size(top); // เผื่อทัวร์ที่ตาราง blind ยาวสุด
  console.log(`ใหญ่สุด: view ${view} ไบต์, ประวัติหนึ่งมือ ${hand} ไบต์`);
  assert.ok(view < 15000 && hand < 15000);
});

test('cash: นับซื้อใหม่ตอนชิปหมดแยกจากเติมชิป และห้องเก่าประมาณจากยอดที่ซื้อ', () => {
  const t = Table.create({ mode: 'cash', stack: 1000, sb: 5, turnSec: 30 });
  for (const k of ['a', 'b']) t.join(k, k, 0);
  t.start(0);
  const p = t.byToken('a'), v = () => t.viewFor(p.id, 0).players.find(x => x.id === p.id);
  t.clearHand();
  p.stack = 400; assert.ok(t.rebuy(p.id)); assert.deepEqual([p.buys, p.tops, p.bought], [0, 1, 1600]);
  assert.equal(t.rebuy(p.id), false); // เต็มอยู่แล้ว ไม่นับ
  for (let i = 1; i < 3; i++) { p.stack = 0; assert.ok(t.rebuy(p.id)); assert.equal(p.buys, i); }
  assert.deepEqual([v().buys, v().tops, v().bought], [2, 1, 3600]);
  t.leave(p.id, 0); assert.deepEqual([v().seat, v().buys, v().tops], [null, 2, 1]); // ลุกแล้วยังดูได้
  t.sit('a', 'a', 0); assert.equal(p.buys, 2);
  const old = JSON.parse(JSON.stringify(t.s)); for (const x of old.players) { delete x.tops; x.buys = 0; }
  assert.deepEqual(new Table(old).s.players.map(x => [x.buys, x.tops]), [[2, 0], [0, 0]]);
});

// สุ่มเล่นมั่วๆ ทั้งคนหลุด ลุก นั่ง เติมชิป: ชิปต้องไม่หาย ไม่งอก และเกมต้องไม่ค้าง
for (const mode of ['cash', 'tournament']) test(`จำลองสุ่ม ${mode}`, () => {
  let hands = 0, docSize = 0, recapSize = 0;
  const seen = { votes: 0, twice: 0, bounty: 0, bomb: 0, ante: 0, each: 0, rest: 0, rebuy: 0, addon: 0, late: 0, wait: 0, queue: 0, ask: 0, dealt: 0, money: 0, mystery: 0, pick: 0 };
  const must = mode === 'cash' ? ['votes', 'twice', 'bounty', 'bomb'] : ['ante', 'each', 'rest', 'rebuy', 'addon', 'late', 'wait', 'queue', 'ask', 'dealt', 'mystery', 'pick']; // ต้องเจอครบทุกเหตุการณ์
  for (let g = 0; g < (mode === 'cash' ? 40 : 150) || (g < 1000 && must.some(k => !seen[k])); g++) { // เหตุการณ์ที่เกิดยาก (wait) บางครั้งไม่โผล่ในรอบปกติ สุ่มต่อจนเจอ
    const n = 2 + randomInt(9), t = Table.create({
      mode, sb: 5, stack: 400, turnSec: 10, levelMin: 1, sevenTwo: randomInt(4), bankSec: randomInt(3) * 10,
      bombEvery: randomInt(4), bombBB: 1 + randomInt(6), straddle: randomInt(2), runTwice: randomInt(2), rakePct: randomInt(5) * 2.5, rakeCap: randomInt(4),
      anteFrom: randomInt(4), anteBy: ['bb', 'all'][randomInt(2)], antes: [randomInt(12), randomInt(12)], breakEvery: randomInt(4), breakMin: 1, lateUntil: randomInt(5), rebuyMax: randomInt(3), rebuyUntil: 1 + randomInt(6), addonAt: randomInt(4), addonStack: 300,
      buyIn: randomInt(5) * 37, addonCost: randomInt(3) * 25, bountyMode: ['off', 'fixed', 'pko', 'mystery'][randomInt(4)], bounty: 1 + randomInt(60), bubble: randomInt(2), feePct: randomInt(4) * 2.5, earlyPct: randomInt(3) * 10, shuffleEvery: randomInt(3), shuffleBy: ['min', 'level'][randomInt(2)], payout: [[], [100], [50, 30, 20], [70, 30]][randomInt(4)], payTable: [undefined, [[3, [60, 40]], [7, [40, 30, 20, 10]]]][randomInt(2)],
    });
    for (let i = 0; i < n; i++) assert.ok(t.join('t' + i, 'P' + i));
    if (n === 10) assert.equal(t.join('x', 'เกิน'), null);
    const rec = newGame('g', 0);
    if (g % 8 === 0) t.onHand = hand => recordHand(rec, hand, id => t.byId(id).token); // จดสถิติบางเกมพอ
    let now = 0; assert.ok(t.start(now));
    const bought = () => t.s.players.reduce((a, p) => a + p.bought, 0);
    for (let i = 0; i < 4000 && t.s.phase === 'playing'; i++) {
      const s = t.s, p = s.players[randomInt(s.players.length)], r = randomInt(100);
      if (r < 2) t.sitOut(p.id, true, now);
      else if (r < 8) t.sitOut(p.id, false, now);
      else if (r < 9) p.conn = false;
      else if (r < 14) t.join(p.token, p.name);
      else if (r < 15) t.leave(p.id, now);
      else if (r < 20) t.sit(p.token, p.name, now);
      else if (r < 26) { if (t.rebuy(p.id) && mode === 'tournament') seen.rebuy++; }
      else if (r < 32) t.setStraddle(p.id, true);
      else if (r < 33) t.callBomb(true);
      if (r === 40) t.enqueue('q' + i, 'Q', now);
      if (r === 41 && s.queue.length) t.offline(s.queue[0].token);
      if (r === 42 && s.queue.length) t.join(s.queue[0].token, 'Q', now);
      const line = s.queue.length; t.fill(now);
      if (t.s.queue.length < line && s.phase === 'playing') seen.queue++;
      assert.equal(new Set(t.seated().map(x => x.seat)).size, t.seated().length); assert.ok(t.seated().length <= 10);
      assert.ok(t.s.players.every(x => x.seat != null || x.stack === 0 || mode === 'cash'));
      if (mode === 'tournament') {
        if (r > 96 && t.join('n' + i, 'N', now)) seen.late++;
        if (r > 80 && r < 86) t.skipRebuy(p.id);
        if (r === 87 && t.askDeal(p.id, randomInt(2) ? 'icm' : 'chip')) seen.ask++;
        if (s.deal && r > 60) t.answerDeal(p.id, r > 62, now);
        if (s.cfg.buyIn) balance(t);
        if (s.addonOpen && r > 50 && t.takeAddon(p.id, r > 60, now)) seen.addon++;
        if (s.ante) seen.ante++;
        if (s.each) seen.each++;
        if (s.breakEnds != null) seen.rest++;
        if (s.waitEnds != null) seen.wait++;
      }
      if (s.vote) { seen.votes++; for (const q of t.alive()) if (randomInt(20)) t.voteTwice(q.id, randomInt(8) > 0, now); }
      if (s.board2?.length === 5) seen.twice++;
      if (s.result?.bounty) seen.bounty++;
      if (s.bomb) seen.bomb++;
      if (s.turn && randomInt(20)) {
        const q = t.byId(s.turn), o = t.options(q), k = randomInt(10);
        assert.ok(t.needsAction(q));
        if (o.canRaise && k < 3) assert.ok(t.act(q.id, 'raise', k ? o.minTo : o.minTo + randomInt(o.maxTo - o.minTo + 1), now));
        else if (o.toCall) assert.ok(t.act(q.id, k < 6 ? 'fold' : 'call', 0, now));
        else assert.ok(t.act(q.id, 'check', 0, now));
      } else { now = Math.max(now, s.deadline ?? s.nextAt ?? now + (randomInt(10) ? 500 : 20000)); t.tick(now); }
      assert.equal(chips(t) + t.s.rake, bought());
      if (s.env) { assert.equal(s.env.filter(e => !e.to).reduce((a, e) => a + e.v, 0), s.phase === 'finished' ? s.env.filter(e => !e.to).reduce((a, e) => a + e.v, 0) : t.bountyFund()); assert.equal(s.env.length, s.players.reduce((a, x) => a + 1 + x.buys, 0)); }
      const ask = s.result?.picks?.[0]; if (ask && s.street === 'end' && r < 60) { const { shut } = t.viewFor(ask.who, now).env; if (t.pickEnv(ask.who, shut[randomInt(shut.length)], now)) seen.pick++; }
      if (r > 90) t.showCards(p.id, [0, 1, undefined][randomInt(3)], randomInt(3) > 0, now);
      assert.ok(t.s.players.every(x => x.stack >= 0 && Number.isInteger(x.stack)));
      assert.ok(t.s.phase !== 'playing' || t.s.street === null || t.s.turn || t.s.nextAt != null, 'ค้าง');
    }
    if (rec.hands) {
      for (const p of Object.values(rec.players)) assert.ok(p.w <= p.h && p.sw <= p.s && p.r <= p.v && p.v <= p.h && Number.isInteger(p.luck), JSON.stringify(p));
      for (const [k, c] of Object.entries(rec.cards)) assert.ok(c.n === rec.players[k].h && c.f <= c.t && c.t <= c.r && c.r + c.pp <= c.n, JSON.stringify(c));
      assert.equal(rec.hands, t.s.handNo - (t.midHand ? 1 : 0)); assert.equal(Object.values(rec.players).reduce((a, p) => a + p.chips, 0) + t.s.rake, 0);
      for (const p of t.s.players) t.s.accounts[p.token] = { pid: p.token, name: p.name };
      if (mode === 'tournament') recapSize = Math.max(recapSize, new TextEncoder().encode(JSON.stringify(recapOf(gameDoc(rec, t, { done: true, now: 1 })))).length);
      docSize = Math.max(docSize, JSON.stringify(gameDoc(rec, t, { room: 'x', host: 'x', done: true, now: 1 })).length);
    }
    hands += t.s.handNo;
    if (mode === 'tournament') {
      if (t.s.cfg.buyIn) { balance(t); seen.money++; }
      if (t.s.dealt) seen.dealt++;
      assert.equal(Object.values(t.s.season.rows).reduce((a, r) => a + r.net, 0) + (t.money()?.fee || 0), 0);
      if (t.s.cfg.bountyMode === 'mystery') seen.mystery++;
      assert.equal(t.s.phase, 'finished', 'ทัวร์ไม่จบ');
      assert.deepEqual(t.s.players.map(p => p.place).sort((a, b) => a - b), t.s.players.map((_, i) => i + 1));
    }
  }
  assert.ok(must.every(k => seen[k]), JSON.stringify(seen));
  assert.ok(docSize > 0 && docSize < 200000); assert.ok(recapSize < 12000, `ไฮไลต์ ${recapSize}`); console.log(`${mode}: สรุปเกมใหญ่สุด ${docSize} ตัวอักษร, ${hands} มือ ${JSON.stringify(seen)}`);
});

// ---------- ทัวร์สองโต๊ะ ----------

const crowd = (n, o = {}) => { const t = Table.create({ mode: 'tournament', split: true, sb: 50, stack: 10000, turnSec: 30, levelMin: 5, ...o }); for (let i = 0; i < n; i++) assert.ok(t.join('t' + i, 'P' + i)); return t; };
const sizes = t => t.tables.map(x => x.living().length).sort((a, b) => b - a);
const seatsOk = t => { for (const x of t.tables) { const ps = x.seated(); assert.ok(ps.length <= 10); assert.equal(new Set(ps.map(p => p.seat)).size, ps.length); } };
const passHand = (x, now) => { while (x.s.turn) assert.ok(x.act(x.s.turn, x.options(x.byId(x.s.turn)).toCall ? 'fold' : 'check', 0, now)); assert.equal(x.s.street, 'end'); }; // ทุกคนหมอบให้ BB
const dropOut = (t, p) => { p.stack = 0; p.out = ++t.s.outNo; p.keepTill = 0; t.rank(); };

test('แบ่งสองโต๊ะ: ชิปเฉลี่ยใกล้กันที่สุด และเท่ากันหมดก็สุ่ม', () => {
  const gap = (c, two) => { const s = [0, 0], n = [0, 0]; c.forEach((x, i) => { s[+two.has(i)] += x; n[+two.has(i)]++; }); return Math.abs(s[0] / n[0] - s[1] / n[1]); };
  for (let k = 0; k < 60; k++) {
    const n = 11 + k % 4, c = Array.from({ length: n }, () => 100 * (1 + randomInt(300))), two = halves(c);
    assert.equal(two.size, n >> 1);
    let best = Infinity;
    for (let m = 0; m < 1 << n; m++) { let b = 0; for (let x = m; x; x &= x - 1) b++; if (b === n >> 1) best = Math.min(best, gap(c, { has: i => !!(m >> i & 1) })); }
    assert.ok(gap(c, two) < best + 1e-6);
    if (k > 11) break;
  }
  const seen = new Set(); for (let k = 0; k < 30; k++) seen.add([...halves(Array(12).fill(500))].sort().join()); assert.ok(seen.size > 20);
  const now = Date.now(); halves(Array.from({ length: 20 }, () => 1 + randomInt(1e6))); assert.ok(Date.now() - now < 400);
  assert.deepEqual([maxSeats({ mode: 'tournament', split: true }), maxSeats({ mode: 'tournament' }), maxSeats({ mode: 'cash', split: true })], [20, 10, 10]);
});

test('สองโต๊ะ: เปิดเองเมื่อคนที่ 11 เข้า คนออกแล้วรวม ปิดไว้ก็ต่อคิวเหมือนเดิม', () => {
  const t = crowd(10); assert.equal(t.tables.length, 1);
  assert.ok(t.join('a', 'A')); assert.deepEqual(sizes(t), [6, 5]); seatsOk(t);
  t.leave(t.byToken('a').id, 0); assert.equal(t.tables.length, 1); seatsOk(t);
  const u = crowd(20); assert.deepEqual(sizes(u), [10, 10]); assert.equal(u.join('x', 'X'), null); assert.ok(u.enqueue('x', 'X', 0)); assert.equal(u.s.queue.length, 1);
  for (const p of u.tables[0].living().slice(0, 4)) u.leave(p.id, 0);
  assert.ok(sizes(u)[0] - sizes(u)[1] <= 1); seatsOk(u);
  for (const o of [{ split: false }, { mode: 'cash' }]) { const w = Table.create({ mode: 'tournament', split: true, ...o }); for (let i = 0; i < 10; i++) w.join('t' + i, 'P'); assert.equal(w.join('x', 'X'), null); assert.equal(w.tables.length, 1); }
  assert.ok(t.setStart(null, 0, 20)); assert.equal(t.setStart(null, 0, 21), false);
});

test('สองโต๊ะ: เริ่มพร้อมกัน เลขมือไม่ซ้ำ แต่ละโต๊ะเดินเอง และเซฟแล้วเปิดต่อได้', () => {
  let t = crowd(13, { earlyPct: 20 }); P(t, 0).conn = false; assert.ok(t.start(0));
  assert.deepEqual(sizes(t), [6, 6]); assert.deepEqual(t.tables.map(x => x.s.handNo), [1, 2]); assert.ok(t.tables.every(x => x.midHand)); assert.equal(chips(t) + t.tables[1].s.ante, 12 * 12000);
  const [a, b] = t.tables; passHand(a, 1000); a.s.nextAt = 2000; t.tick(2000);
  assert.deepEqual([a.s.handNo, b.s.handNo], [3, 2]); assert.equal(b.s.street, 'pre'); // โต๊ะ 1 แจกต่อได้ ไม่ต้องรอ
  assert.ok(a.s.players === b.s.players && a.s.deck !== b.s.deck);
  t = new Table(JSON.parse(JSON.stringify(t.s))); const [c, d] = t.tables;
  assert.deepEqual([c.s.handNo, d.s.handNo, d.s.turn], [3, 2, b.s.turn]); assert.ok(t.act(d.s.turn, 'fold', 0, 2000)); // สั่งผ่านโต๊ะหลัก ไปถึงโต๊ะที่นั่ง
  const due = d.s.deadline; t.pause(true, 3000); t.pause(false, 13000); assert.equal(d.s.deadline, due + 10000);
});

test('สองโต๊ะ: เห็นอีกโต๊ะได้แต่ไม่เห็นไพ่ในมือ', () => {
  const t = crowd(14); t.start(0);
  const p = t.tables[0].living()[0], own = t.viewFor(p.id, 0), other = t.viewFor(p.id, 0, p.token, 1);
  assert.deepEqual([own.tb, own.mine, other.tb, other.mine], [0, 0, 1, 0]); assert.deepEqual(own.tables, [7, 7]);
  assert.equal(own.players.find(x => x.id === p.id).cards.filter(Boolean).length, 2);
  for (const v of [other, t.viewFor(undefined, 0, 'watch', 1)]) { assert.equal(v.players.filter(x => x.seat != null).length, 7); assert.ok(v.players.every(x => !x.cards.some(Boolean))); assert.equal(v.opts, null); assert.equal(v.players.length, 14); }
  assert.equal(other.players.reduce((a, x) => a + x.stack + x.total, 0) + other.loose, 140000);
  assert.ok(!/"deck"|"token"/.test(JSON.stringify([own, other])));
  passHand(t.tables[1], 0); const q = t.tables[1].living()[0]; assert.ok(t.historyFor(q.id).length === 1 && t.historyFor(p.id).length === 0);
});

test('สองโต๊ะ: ย้ายคนเมื่อต่างกันสองคน เลือกคนที่ทำให้ชิปเฉลี่ยใกล้กันที่สุด', () => {
  const t = crowd(14); t.start(0); const [a, b] = t.tables;
  passHand(b, 0); b.clearHand(); for (const p of b.living().slice(0, 2)) dropOut(t, p); // เหลือ 7 กับ 5
  b.living().forEach((p, i) => { p.stack = 9000 + i; });
  passHand(a, 0); const ps = a.living(); a.clearHand(); ps.forEach((p, i) => { p.stack = [2000, 5000, 8000, 11000, 14000, 17000, 20000][i]; });
  b.startHand(0); const wait = b.living().length; // โต๊ะ 2 กำลังเล่นอยู่ คนย้ายมานั่งรอมือถัดไป
  const avg = l => l.reduce((x, p) => x + p.stack + p.total, 0) / l.length, gapIf = p => Math.abs(avg(ps.filter(x => x !== p)) - avg([...b.living(), p])), best = ps.reduce((x, p) => gapIf(p) < gapIf(x) ? p : x);
  a.s.nextAt = null; t.tick(1); assert.equal(best.tb, 1); assert.equal(b.living().length, wait + 1); assert.equal(best.inHand, false); assert.ok(a.midHand); seatsOk(t);
  assert.equal(t.viewFor(best.id, 1).mine, 1);
});

test('สองโต๊ะ: เหลือ 10 คนรออีกโต๊ะจบมือแล้วรวม เว้นให้ดูที่ใหม่ก่อนแจก', () => {
  const t = crowd(12); t.start(0); const [a, b] = t.tables;
  passHand(a, 0); a.clearHand(); a.s.nextAt = null; for (const p of a.living().slice(0, 2)) dropOut(t, p);
  t.tick(1); assert.equal(a.s.street, null); assert.equal(t.viewFor(a.living()[0].id, 1).hold, true); assert.equal(t.tables.length, 2);
  passHand(b, 2); t.tick(b.s.nextAt); assert.equal(t.tables.length, 1); assert.equal(t.living().length, 10); seatsOk(t);
  assert.equal(t.s.street, null); assert.ok(t.viewFor('p1', t.s.calm - 2000).calm === 2000); t.tick(t.s.calm - 1); assert.equal(t.s.street, null); t.tick(t.s.calm); assert.equal(t.s.handNo, 3);
  assert.ok(t.s.players.filter(p => p.out != null).every(p => p.seat == null)); // เต็มสิบ ผีไม่มีที่
});

test('สองโต๊ะ: เข้าสายคนที่ 11 รอจบมือแล้วแยก และซื้อใหม่ระหว่างเวลาตัดสินใจไม่ทำให้รวมก่อน', () => {
  const t = crowd(10, { lateUntil: 3, rebuyMax: 1, rebuyUntil: 3 }); t.start(0);
  assert.equal(t.join('late', 'สาย', 0), null); assert.equal(t.viewFor(undefined, 0, 'late').queue.pos, 1); assert.equal(t.viewFor('p1', 0).soon, true);
  t.s.players.forEach((p, i) => { p.stack += i * 700; }); passHand(t, 0); t.tick(t.s.nextAt);
  assert.deepEqual(sizes(t), [6, 5]); assert.equal(t.byToken('late').stack, 10000); assert.ok(t.s.calm); seatsOk(t);
  const [x, y] = t.tables.map(k => { const l = k.living(); return l.reduce((s, p) => s + p.stack, 0) / l.length; }); assert.ok(Math.abs(x - y) < 300, `${x} ${y}`);
  t.tick(t.s.calm); const [a, b] = t.tables; let now = 20000;
  passHand(a, now); a.clearHand(); a.s.nextAt = null; const p = a.living()[0]; dropOut(t, p); p.keepTill = now + 60000;
  t.tick(now); assert.ok(a.midHand); passHand(a, now); passHand(b, now); t.tick(now + 9000); assert.equal(t.tables.length, 2); // ยังมีเวลาซื้อใหม่
  assert.ok(t.rebuy(p.id, now)); assert.equal(t.live.length, 11);
  t.s.level = 3; passHand(a, now); t.tick(a.s.nextAt); assert.equal(a.s.handLevel, 3); assert.equal(t.lateOpen, true); // โต๊ะเดียวขึ้น level แล้ว อีกโต๊ะยัง
});

test('สองโต๊ะ: พักเบรกพร้อมกันเมื่อจบมือทั้งคู่', () => {
  const t = crowd(12, { breakEvery: 1, breakMin: 5 }); t.start(0); const [a, b] = t.tables;
  t.s.turnSec = 0; for (const x of [a, b]) x.s.deadline = 1e9; t.tick(300000); assert.ok(t.s.breakDue);
  passHand(a, 300001); t.tick(a.s.nextAt); assert.equal(t.s.breakEnds, null); assert.equal(a.s.street, null);
  passHand(b, 310000); t.tick(b.s.nextAt); assert.ok(t.s.breakEnds); t.tick(t.s.breakEnds); assert.ok(a.midHand && b.midHand);
});

test('สองโต๊ะใกล้ได้เงิน: แจกพร้อมกัน ตกรอบพร้อมกันนับชิปตอนเริ่มมือ', () => {
  const pay = Array(10).fill(10), t = crowd(12, { buyIn: 100, payout: pay }); t.start(0); let [a, b] = t.tables;
  for (const x of [a, b]) { passHand(x, 0); x.clearHand(); x.s.nextAt = null; }
  dropOut(t, a.living()[0]); assert.ok(t.onBubble); t.tick(1); assert.ok(t.s.round && a.midHand && b.midHand);
  passHand(a, 2); t.tick(a.s.nextAt); assert.equal(a.s.street, null); t.tick(9000); assert.equal(a.s.street, null); // รออีกโต๊ะ
  passHand(b, 9000); t.tick(b.s.nextAt); assert.ok(a.midHand && b.midHand);
  // ตกรอบโต๊ะละคนในรอบเดียวกัน: คนเริ่มมือด้วยชิปมากกว่าได้อันดับดีกว่า แม้ตกก่อน
  const lose = (x, n, now) => { const p = x.living().find(q => !q.folded && x.s.turn !== q.id) || x.living()[0]; for (const q of x.living()) if (q !== p) q.stack += 0; p.startStack = n; p.folded = false; const w = x.living().find(q => q !== p);
    for (const q of x.living()) if (q !== p && q !== w) q.folded = true;
    p.cards = ['2c', '7d']; w.cards = ['As', 'Ad']; x.s.board = 'Ah Kc 9s 4d 3h'.split(' '); const back = p.stack; w.stack += back; p.stack = 0; p.total = w.total = Math.max(p.total, w.total); x.s.turn = null; x.settle(now); return p; };
  const p = lose(a, 9000, 10000), q = lose(b, 4000, 11000);
  assert.deepEqual([p.place, q.place], [10, 11]);
});

test('สุ่มเล่นทัวร์สองโต๊ะจนจบ: ชิปไม่หาย ไม่ค้าง โต๊ะไม่เหลื่อม', () => {
  const seen = { split: 0, merge: 0, move: 0, late: 0, rebuy: 0, round: 0, rest: 0, hold: 0, big: 0, look: 0 }, enc = new TextEncoder();
  for (let g = 0; g < 45 || (g < 500 && !Object.values(seen).every(Boolean)); g++) { // ครบรอบแล้วยังไม่เจอบางเหตุการณ์ สุ่มต่อจนเจอ
    const n = g % 3 ? 11 + randomInt(10) : 8 + randomInt(3), ten = g % 4 === 0, t = Table.create({ mode: 'tournament', split: true, sb: 5, stack: 400, turnSec: 10, levelMin: 1, bankSec: 0, anteFrom: randomInt(3), anteBy: ['bb', 'all'][g % 2],
      breakEvery: randomInt(4), breakMin: 1, lateUntil: 3, rebuyMax: ten ? 0 : randomInt(3), rebuyUntil: 3, addonAt: randomInt(3), addonStack: 300, buyIn: 100, bountyMode: ['off', 'pko', 'mystery'][g % 3], bounty: 30, bubble: randomInt(2), earlyPct: 10, shuffleEvery: randomInt(3), ...(ten && { payout: Array(10).fill(10), lateUntil: 0, addonAt: 0 }) });
    for (let i = 0; i < n; i++) assert.ok(t.join('t' + i, 'ผู้เล่น' + i));
    const rec = newGame('g', 0); if (g % 9 === 0) t.onHand = x => recordHand(rec, x, id => t.byId(id).token);
    let now = 0, last = t.tables.length, still = 0; assert.ok(t.start(now)); if (t.tables.length > 1) seen.split++;
    const all = () => t.s.players.reduce((a, p) => a + p.stack + p.total, 0) + t.tables.reduce((a, x) => a + x.s.ante, 0);
    let step = 0;
    for (; step < 30000 && t.s.phase === 'playing'; step++) {
      const { s } = t, r = randomInt(300), p = s.players[randomInt(s.players.length)], tb = s.players.map(x => x.tb).join('');
      if (r < 2) t.sitOut(p.id, true, now); else if (r < 6) t.sitOut(p.id, false, now); else if (r === 7) p.conn = false; else if (r < 12) t.join(p.token, p.name, now);
      else if (r < 40) { if (t.rebuy(p.id, now)) seen.rebuy++; } else if (r < 46) t.skipRebuy(p.id); else if (r === 47 && step < 900) { if (t.join('n' + step, 'N', now)) seen.late++; t.fill(now); }
      else if (r === 48) t.takeAddon(p.id, true, now); else if (r === 49 && g % 5 === 0) { const j = JSON.parse(JSON.stringify(t.s)); const u = new Table(j); assert.equal(u.tables.length, t.tables.length); }
      const x = t.tables[randomInt(t.tables.length)];
      if (x.s.turn && randomInt(30)) {
        const q = t.byId(x.s.turn), o = x.options(q), k = randomInt(10);
        assert.equal(q.tb, x.no); assert.ok(o.canRaise && k < 3 ? t.act(q.id, 'raise', k ? o.minTo : o.maxTo, now) : o.toCall ? t.act(q.id, k < 7 ? 'fold' : 'call', 0, now) : t.act(q.id, 'check', 0, now));
      } else {
        const next = Math.min(...t.tables.flatMap(y => [y.s.deadline, y.s.nextAt]).filter(v => v != null), now + 700 + 400 * randomInt(20));
        now = Math.max(now, next); t.tick(now);
      }
      if (t.s.players.map(y => y.tb).join('').slice(0, tb.length) !== tb && t.tables.length === last) seen.move++;
      if (t.tables.length !== last) { t.tables.length > last ? seen.split++ : seen.merge++; last = t.tables.length; }
      if (s.round) seen.round++; if (s.breakEnds != null) seen.rest++;
      assert.equal(all(), t.s.players.reduce((a, y) => a + y.bought, 0)); seatsOk(t); balance(t);
      assert.ok(t.s.players.every(y => y.stack >= 0 && (y.out != null || y.seat != null))); if (t.tables.length === 1) assert.ok(t.s.players.every(y => y.tb === 0));
      for (const y of t.tables) assert.ok(t.s.phase !== 'playing' || y.idle || y.s.turn || y.s.nextAt != null, 'ค้าง');
      still = t.tables.every(y => y.idle) && t.s.breakEnds == null && t.s.calm == null ? still + 1 : 0; assert.ok(still < 400, 'ไม่แจกต่อ');
      if (!(step % 7)) { const v = t.viewFor(p.id, now, p.token, randomInt(3) - 1); if (v.hold) seen.hold++; if (v.tb !== v.mine) seen.look++; seen.big = Math.max(seen.big, enc.encode(JSON.stringify(v)).length); assert.equal(v.players.reduce((a, y) => a + y.stack + y.total, 0) + v.loose, all()); }
    }
    assert.equal(t.s.phase, 'finished', `ทัวร์ไม่จบ ${step}`); assert.equal(t.tables.length, 1);
    assert.deepEqual(t.s.players.map(p => p.place).sort((a, b) => a - b), t.s.players.map((_, i) => i + 1));
    if (rec.hands) assert.equal(rec.hands, t.s.handNo);
    t.reset(); t.fill(0); seatsOk(t); assert.ok(t.start(now)); 
  }
  assert.ok(Object.values(seen).every(Boolean) && seen.big < 15000, JSON.stringify(seen)); console.log('สองโต๊ะ ' + JSON.stringify(seen));
});

// ---------- rabbit ----------

test('rabbit: เห็นใบที่จะออกจริง ดูคนเดียวไม่หลุดไปหาใคร เปิดให้ทุกคนแล้วเห็นหมด เงินและผลไม่เปลี่ยน', () => {
  const t = table([5000, 5000, 5000]), ps = t.s.players, see = i => t.viewFor(i == null ? null : P(t, i).id, 0).rabbit;
  rig(t, ['As Ad', 'Ks Kd', '7s 2d'], '3c 4c 5c 9h Jh');
  act(t, 'call'); act(t, 'call');
  assert.equal(see(0), null); assert.equal(t.openRabbit(P(t, 0).id, true, 0), false); // ยังเล่นอยู่
  act(t, 'check'); t.tick(t.s.nextAt); assert.equal(t.s.board.join(' '), '3c 4c 5c');
  act(t, 'raise', 200); act(t, 'fold'); act(t, 'fold');
  const before = JSON.stringify([ps.map(p => p.stack), t.s.result, t.s.history, t.s.board, t.s.deck]);
  assert.deepEqual(see(0), { can: true, by: null, cards: null }); assert.equal(see(null), null);
  const all = i => JSON.stringify(t.viewFor(i == null ? null : P(t, i).id, 0));
  assert.ok(t.openRabbit(P(t, 0).id, false, 1000)); assert.equal(t.openRabbit(P(t, 0).id, false, 1000), false);
  assert.deepEqual(see(0).cards, ['9h', 'Jh']); assert.equal(see(0).can, true);
  for (const i of [1, 2, null]) assert.ok(!all(i).includes('"9h"') && !all(i).includes('"Jh"'));
  assert.ok(t.openRabbit(P(t, 1).id, true, 2000));
  for (const i of [0, 1, 2, null]) assert.deepEqual(see(i), { can: false, by: P(t, 1).id, cards: ['9h', 'Jh'] });
  assert.equal(t.openRabbit(P(t, 2).id, false, 2000), false);
  assert.equal(JSON.stringify([ps.map(p => p.stack), t.s.result, t.s.history, t.s.board, t.s.deck]), before);
  assert.ok(!all(0).includes('"7s"') || P(t, 0).cards.includes('7s')); // ไพ่ที่หมอบไม่ติดมาด้วย
  assert.equal(t.s.nextAt, 5500);
  t.tick(t.s.nextAt); assert.equal(t.s.rabbit, null); assert.equal(see(0), null);
});

test('rabbit: จบก่อน flop เห็นครบ 5 ใบ ผลัดกันกดถ่วงมือไม่ได้ เปิดไพ่วัดกันหรือเจ้าห้องปิดแล้วกดไม่ได้', () => {
  let t = table([5000, 5000, 5000, 5000]); rig(t, ['As Ad', 'Ks Kd', '7s 2d', '8s 8d'], '3c 4c 5c 9h Jh');
  act(t, 'fold'); act(t, 'fold'); act(t, 'fold');
  [0, 3000, 6000, 9000].forEach((at, i) => assert.ok(t.openRabbit(P(t, i).id, false, at)));
  assert.deepEqual(t.viewFor(P(t, 0).id, 0).rabbit.cards, ['3c', '4c', '5c', '9h', 'Jh']); assert.equal(t.s.nextAt, 7000);

  t = table([5000, 5000], { rabbit: false }); act(t, 'fold');
  assert.equal(t.viewFor(P(t, 0).id, 0).rabbit, null); assert.equal(t.openRabbit(P(t, 0).id, true, 0), false);

  t = table([5000, 5000]); act(t, 'raise', 5000); act(t, 'call'); finish(t);
  assert.equal(t.viewFor(P(t, 0).id, 0).rabbit, null); assert.equal(t.openRabbit(P(t, 0).id, true, 0), false);
  assert.equal(cleanConfig({}).rabbit, true); assert.equal(cleanConfig({ rabbit: false }).rabbit, false);
});

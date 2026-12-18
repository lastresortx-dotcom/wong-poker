import test from 'node:test';
import assert from 'node:assert/strict';
import { Table, bestHand, score5, newDeck, randomInt } from '../js/engine.js';

const chips = t => t.s.players.reduce((a, p) => a + p.stack + p.total, 0);

// โต๊ะที่กำหนดสแต็กเองได้ ที่นั่ง 0..n-1 และ BB มือแรกอยู่ที่นั่ง bb
function table(stacks, { mode = 'cash', bb = 2 % stacks.length } = {}) {
  const t = Table.create({ mode, sb: 50, stack: 10000, turnSec: 30, levelMin: 5 });
  stacks.forEach((x, i) => { const p = t.join('t' + i, 'P' + i); p.stack = p.bought = x; });
  t.s.phase = 'playing';
  t.s.bbSeat = (bb - 1 + stacks.length) % stacks.length;
  if (mode === 'tournament') t.s.levelEnds = 300000;
  t.startHand(0);
  return t;
}
const P = (t, i) => t.s.players[i];
const turnSeat = t => t.byId(t.s.turn)?.seat;
const act = (t, type, amt) => assert.ok(t.act(t.s.turn, type, amt, 0), `${type} ${amt ?? ''}`);
const rig = (t, hands, board) => { hands.forEach((h, i) => P(t, i).cards = h.split(' ')); t.s.deck = board.split(' ').reverse(); };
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
  t.tick(t.s.nextAt); assert.equal(t.s.phase, 'finished');
});

test('พักเกมแล้วเวลาไม่เดิน', () => {
  const t = table([1000, 1000]);
  t.pause(true, 5000); assert.equal(t.tick(9e6), false);
  t.pause(false, 105000); assert.equal(t.s.deadline, 130000);
});

// สุ่มเล่นมั่วๆ ทั้งคนหลุด ลุก นั่ง เติมชิป: ชิปต้องไม่หาย ไม่งอก และเกมต้องไม่ค้าง
for (const mode of ['cash', 'tournament']) test(`จำลองสุ่ม ${mode}`, () => {
  let hands = 0;
  for (let g = 0; g < (mode === 'cash' ? 40 : 150); g++) {
    const n = 2 + randomInt(9), t = Table.create({ mode, sb: 5, stack: 400, turnSec: 10, levelMin: 1 });
    for (let i = 0; i < n; i++) assert.ok(t.join('t' + i, 'P' + i));
    if (n === 10) assert.equal(t.join('x', 'เกิน'), null);
    let now = 0; assert.ok(t.start(now));
    const bought = () => t.s.players.reduce((a, p) => a + p.bought, 0);
    for (let i = 0; i < 4000 && t.s.phase === 'playing'; i++) {
      const s = t.s, p = s.players[randomInt(s.players.length)], r = randomInt(100);
      if (r < 2) t.sitOut(p.id, true, now);
      else if (r < 8) t.sitOut(p.id, false, now);
      else if (r < 9) p.conn = false;
      else if (r < 14) t.join(p.token, p.name);
      else if (r < 15) t.leave(p.id, now);
      else if (r < 20) t.sit(p.token, p.name, randomInt(10));
      else if (r < 26) t.rebuy(p.id);
      if (s.turn && randomInt(20)) {
        const q = t.byId(s.turn), o = t.options(q), k = randomInt(10);
        assert.ok(t.needsAction(q));
        if (o.canRaise && k < 3) assert.ok(t.act(q.id, 'raise', k ? o.minTo : o.minTo + randomInt(o.maxTo - o.minTo + 1), now));
        else if (o.toCall) assert.ok(t.act(q.id, k < 6 ? 'fold' : 'call', 0, now));
        else assert.ok(t.act(q.id, 'check', 0, now));
      } else { now = Math.max(now, s.deadline ?? s.nextAt ?? now + 1000); t.tick(now); }
      assert.equal(chips(t), bought());
      assert.ok(t.s.players.every(x => x.stack >= 0 && Number.isInteger(x.stack)));
      assert.ok(t.s.phase !== 'playing' || t.s.street === null || t.s.turn || t.s.nextAt != null, 'ค้าง');
    }
    hands += t.s.handNo;
    if (mode === 'tournament') {
      assert.equal(t.s.phase, 'finished', 'ทัวร์ไม่จบ');
      assert.deepEqual(t.s.players.map(p => p.place).sort((a, b) => a - b), t.s.players.map((_, i) => i + 1));
    }
  }
  console.log(`${mode}: ${hands} มือ`);
});

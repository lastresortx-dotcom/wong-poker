import test from 'node:test';
import assert from 'node:assert/strict';
import { Table, bestHand, score5, newDeck, randomInt } from '../js/engine.js';

const chips = t => t.s.players.reduce((a, p) => a + p.stack + p.total, 0);

// โต๊ะที่กำหนดสแต็กเองได้ ที่นั่ง 0..n-1 และ BB มือแรกอยู่ที่นั่ง bb
function table(stacks, { mode = 'cash', bb = 2 % stacks.length, ...rules } = {}) {
  const t = Table.create({ ...rules, mode, sb: 50, stack: 10000, turnSec: 30, levelMin: 5 });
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

test('7-2 ในทัวร์ไม่ทำให้ใครตกรอบ', () => {
  const t = table([1000, 1000, 120], { mode: 'tournament', sevenTwo: 5 });
  P(t, 0).cards = ['7c', '2d'];
  act(t, 'raise', 400); act(t, 'fold'); act(t, 'fold');
  assert.equal(P(t, 2).stack, 1); assert.equal(P(t, 2).place, null); assert.equal(chips(t), 2120);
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

test('ข้อความที่ส่งให้เพื่อนเล็กกว่า 16 KB เสมอ', () => {
  const size = x => new TextEncoder().encode(JSON.stringify(x)).length;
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
  console.log(`ใหญ่สุด: view ${view} ไบต์, ประวัติหนึ่งมือ ${hand} ไบต์`);
  assert.ok(view < 15000 && hand < 15000);
});

// สุ่มเล่นมั่วๆ ทั้งคนหลุด ลุก นั่ง เติมชิป: ชิปต้องไม่หาย ไม่งอก และเกมต้องไม่ค้าง
for (const mode of ['cash', 'tournament']) test(`จำลองสุ่ม ${mode}`, () => {
  let hands = 0;
  const seen = { votes: 0, twice: 0, bounty: 0, bomb: 0 };
  for (let g = 0; g < (mode === 'cash' ? 40 : 150); g++) {
    const n = 2 + randomInt(9), t = Table.create({
      mode, sb: 5, stack: 400, turnSec: 10, levelMin: 1, sevenTwo: randomInt(4), bankSec: randomInt(3) * 10,
      bombEvery: randomInt(4), bombBB: 1 + randomInt(6), straddle: randomInt(2), runTwice: randomInt(2),
    });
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
      else if (r < 32) t.setStraddle(p.id, true);
      else if (r < 33) t.callBomb(true);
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
  if (mode === 'cash') assert.ok(seen.votes && seen.twice && seen.bounty && seen.bomb, JSON.stringify(seen));
  console.log(`${mode}: ${hands} มือ ${JSON.stringify(seen)}`);
});

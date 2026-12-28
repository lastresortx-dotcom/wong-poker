// วิเคราะห์มือ: เก็บมือถูกคน ไพ่ที่ไม่ได้เปิดไม่หลุด และคำตัดสินสมเหตุผล
import './env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { Table, randomInt } from '../js/engine.js';
import { gameDoc, newGame, recordHand } from '../js/stats.js';
import { logHand, MAX_HANDS, readHands, splitHands } from '../js/hands.js';
import { flopSpot, orderOf, replay, review, share } from '../js/coach.js';
import { loadFlop, readFlop } from '../js/flop.js';
import { kindOf, why } from '../js/coachui.js';
import { ALL, betTree, CA, CB } from '../js/river.js';
import { defend, spotOf, wider } from '../js/defend.js';
import { HANDS, jamTable, order, percent } from '../js/train.js';
import jamText from '../js/jam.js';

const jam = jamTable(jamText), cut = s => s ? s.split(' ') : [];
const NAME = { f: 'Fold', x: 'Check', c: 'Call', b: 'Bet', r: 'Raise', j: 'All-in' };
// มือสมมุติ: ชิปเป็น BB (1 BB = 100) เรียงจาก button, line = 'UTG r2.5, BB c2.5 / BB x, UTG b3' (/ = เปิดไพ่ใบต่อไป)
function hand({ stacks, me, cards, board = '', line, ante = 1, left, net = 0, show = {}, no = 7, extra = [] }) {
  const n = stacks.length, l = order(n), names = n === 2 ? l : [...l.slice(-3), ...l.slice(0, -3)], at = p => { const i = names.indexOf(p); assert.ok(i >= 0, p); return i; };
  const acts = [...(n === 2 ? [[0, 'SB', 50]] : [[1, 'SB', 50]]), [n === 2 ? 1 : 2, 'BB', 100], ...(ante ? [[n === 2 ? 1 : 2, 'Ante', ante * 100]] : []), ...extra].map(([who, name, to]) => ({ street: 0, who, name, to, auto: false }));
  line.split('/').forEach((part, street) => part.split(',').map(x => x.trim()).filter(Boolean).forEach(x => { const m = /^(\S+) (\w)([\d.]*)(\*?)$/.exec(x); acts.push({ street, who: at(m[1]), name: NAME[m[2]], to: Math.round((m[3] || 0) * 100), auto: !!m[4] }); }));
  return { no, sb: 50, bb: 100, ante: ante * 100, each: 0, left: left ?? n, bomb: false, board: cut(board), board2: null, pot: 0, rake: 0, me: at(me), acts,
    seats: names.map((pos, i) => ({ name: 'P' + i, pos, stack: stacks[i] * 100, net: i === at(me) ? net : 0, cards: i === at(me) ? cut(cards) : show[pos] ? cut(show[pos]) : null })) };
}
const judge = (h, info = {}) => { const j = review(h, { jam, mode: 'tournament', ...info }); let x; while (!(x = j.next()).done); return x.value; };
const spot = (o, info) => { const h = hand(o), r = judge(h, info), l = replay(h); return { ...r.spots.at(-1), all: r, text: r.spots.filter(s => s.k).map(s => why(s, l.find(a => a.at === s.at)).join(' ')).join('|') }; };

test('เก็บมือ: แต่ละคนเห็นไพ่ตัวเองครบ คนอื่นเห็นแค่ใบที่เปิด และส่งหลังเลิกเล่นเท่านั้น', () => {
  let hidden = 0, open = 0, half = 0, total = 0;
  for (const mode of ['cash', 'tournament']) for (let g = 0; g < 6; g++) {
    const t = Table.create({ mode, sb: 50, stack: 3000, turnSec: 10, levelMin: 2, anteFrom: 1, anteBy: g % 2 ? 'all' : 'bb', straddle: true, bombEvery: g % 3 ? 0 : 5, runTwice: true, buyIn: 100, bountyMode: 'pko', bounty: 20 });
    for (let i = 0; i < 6; i++) { t.join('t' + i, 'P' + i); if (i) t.s.accounts['t' + i] = { pid: 'u' + i, name: 'P' + i }; }
    const rec = newGame('g', 0), raw = [], pidOf = id => t.s.accounts[t.byId(id).token]?.pid;
    t.onHand = x => { recordHand(rec, x, pidOf); logHand(rec, x, pidOf); raw.push(JSON.parse(JSON.stringify(x))); };
    let now = 0; t.start(now);
    for (let i = 0; i < 3000 && t.s.phase === 'playing' && raw.length < 40; i++) {
      const s = t.s;
      if (s.vote) for (const q of t.alive()) t.voteTwice(q.id, true, now);
      if (!s.turn || !randomInt(25)) { if (s.midHand && randomInt(2)) t.showCards(s.players[1].id, randomInt(2), true, now); now = Math.max(now, s.deadline ?? s.nextAt ?? now + 500); t.tick(now); if (mode === 'cash') for (const p of s.players) if (!p.stack) t.rebuy(p.id); continue; }
      const q = t.byId(s.turn), o = t.options(q), k = randomInt(10);
      if (!randomInt(4)) t.showCards(q.id, randomInt(2), true, now);
      if (o.canRaise && k < 2) t.act(q.id, 'raise', k ? o.minTo : o.minTo + randomInt(o.maxTo - o.minTo + 1), now); else t.act(q.id, o.toCall ? k < 6 ? 'fold' : 'call' : 'check', 0, now);
    }
    assert.equal(gameDoc(rec, t, { done: false, now: 1 }).own, undefined); // ยังเล่นอยู่ ห้ามส่ง
    const doc = gameDoc(rec, t, { done: false, ended: true, now: 1 }), { own, ...pub } = doc;
    assert.ok(!own['']); assert.ok(!JSON.stringify(pub).includes('"list"'));
    for (const [pid, x] of Object.entries(own)) {
      assert.equal(x.mode, mode); assert.ok(x.list.length / x.n < 600, String(x.list.length / x.n));
      const hands = readHands(x.list); assert.equal(hands.length, x.n);
      for (const h of hands) {
        const r = raw.find(y => y.no === h.no), rows = h.seats.map(s => r.rows.find(y => y.name === s.name)), l = replay(h);
        total++; assert.equal(rows[h.me].name, 'P' + pid[1]); assert.deepEqual(h.board, r.board);
        h.seats.forEach((s, i) => {
          const y = rows[i]; assert.equal(s.net, y.net);
          if (i === h.me || y.show) { assert.deepEqual(s.cards, y.cards); if (i !== h.me) open++; } else if (y.pick.some(Boolean)) { half++; assert.deepEqual(s.cards, y.cards.map((c, k) => y.pick[k] ? c : null)); } else { hidden++; assert.equal(s.cards, null); }
        });
        // เล่นซ้ำแล้วต้องได้ยอดเดียวกับของจริง: คนที่ fold เสียเท่าที่ลงไป
        for (const a of l) { assert.ok(a.pot > 0 && a.toCall >= 0 && a.left.every(z => z >= 0)); if (a.kind === 'fold') assert.equal(h.seats[a.who].stack - a.left[a.who] + h.seats[a.who].net, 0); if (a.kind === 'check') assert.equal(a.toCall, 0); }
        if (total % 40 === 0) judge(h, { mode, paid: x.paid, ko: x.ko }); // วิเคราะห์บางมือพอ แค่ดูว่าไม่พัง
      }
    }
  }
  assert.ok(hidden > 200 && open > 30 && half > 5 && total > 200, `${hidden} ${open} ${half} ${total}`);
});

test('เก็บมือ: เก็บไม่เกินที่กำหนด เอามือล่าสุด', () => {
  const g = {}, x = { no: 0, sb: 1, bb: 2, board: [], pot: 3, acts: [[0, 'a', 'SB', 1], [0, 'b', 'BB', 2], [0, 'a', 'Fold', 0, 1]], pos: { a: 'BTN', b: 'BB' }, stacks: { a: 50, b: 60 }, left: 2,
    rows: [{ id: 'b', name: 'B', cards: ['As', 'Ad'], net: 1 }, { id: 'a', name: 'A', cards: ['2s', '7d'], net: -1 }] };
  for (let i = 1; i <= MAX_HANDS + 5; i++) logHand(g, { ...x, no: i }, id => 'p' + id);
  const own = splitHands(g.log), l = readHands(own.pa.list);
  assert.equal(l.length, MAX_HANDS); assert.equal(l.at(-1).no, MAX_HANDS + 5); assert.equal(own.pa.net, -50 * MAX_HANDS);
  assert.ok(!own.pa.list.includes('As') && !own.pb.list.includes('7d'));
  assert.deepEqual(l[0].acts.at(-1), { street: 0, who: 0, name: 'Fold', to: 0, auto: true }); assert.deepEqual(splitHands(undefined), {});
});

test('วิเคราะห์: pot และยอดที่ต้องจ่ายตามจริง รวมคน all-in ชิปน้อย', () => {
  const l = replay(hand({ stacks: [20, 20, 20, 6], me: 'BTN', cards: 'As Ks', line: 'CO j6, BTN r14, SB f, BB f' }));
  assert.deepEqual(l.map(a => [a.kind, a.toCall, a.pot]), [['raise', 100, 250], ['raise', 600, 850], ['fold', 1350, 2250], ['fold', 1300, 2250]]);
  assert.equal(l[2].win, 50 + 100 + 600 + 1400 + 100); assert.deepEqual(orderOf(2), [0, 1]); assert.deepEqual(orderOf(6), [3, 4, 5, 0, 1, 2]);
  const s = replay(hand({ stacks: [50, 5, 50], me: 'SB', cards: 'As Ks', line: 'BTN r20, SB j5' }));
  assert.equal(s[1].toCall, 450); assert.equal(s[1].win, 500 + 50 + 100 + 100); assert.equal(s[1].kind, 'call'); // สู้ได้แค่ส่วนของตัวเอง
});

test('วิเคราะห์: โอกาสชนะตรงกับค่าที่รู้กัน', () => {
  const only = (...l) => Float64Array.from({ length: ALL }, (_, i) => +l.some(([a, b]) => CA[i] === Math.max(a, b) && CB[i] === Math.min(a, b)));
  const c = x => '23456789TJQKA'.indexOf(x[0]) * 4 + 'shdc'.indexOf(x[1]); let s = 1; const rand = () => (s = s * 16807 % 2147483647) / 2147483647;
  const near = (x, y, d = .025) => assert.ok(Math.abs(x - y) < d, `${x} ควรใกล้ ${y}`);
  near(share([c('As'), c('Ah')], [only([c('Ks'), c('Kh')])], [], rand), .82); near(share([c('As'), c('Ks')], [only([c('Qh'), c('Qd')])], ['2s', '7s', 'Jd'].map(c), rand), .5485);
  near(share([c('As'), c('Ah')], [only([c('Ks'), c('Kh')]), only([c('Qs'), c('Qh')])], [], rand), .67); near(share([c('As'), c('Kd')], [only([c('Ah'), c('Kc')])], ['2s', '7h', 'Jd', '9c', '3h'].map(c), rand), .5, .001);
  assert.equal(share([c('As'), c('Ah')], [only([c('As'), c('Kh')])], [], rand), null);
});

test('วิเคราะห์: ชิปน้อยใช้ตาราง all-in บอกว่าเสียกี่ BB และผ่อนให้ตอนใกล้ได้เงิน', () => {
  const o = { stacks: [10, 10, 10, 10, 10, 10], me: 'BTN' };
  let s = spot({ ...o, cards: 'As Kd', line: 'UTG f, HJ f, CO f, BTN f' }); assert.equal(s.k, 'miss'); assert.ok(s.lost > .8 && s.lost < 4, String(s.lost)); assert.ok(/ควร all-in/.test(s.text), s.text);
  s = spot({ ...o, cards: 'As Kd', line: 'UTG f, HJ f, CO f, BTN j10, SB f, BB f' }); assert.ok(['good', 'right'].includes(s.k)); assert.equal(s.lost, 0);
  s = spot({ ...o, cards: '7s 2d', line: 'UTG f, HJ f, CO f, BTN f' }); assert.equal(s.k, 'right');
  s = spot({ ...o, cards: '7s 2d', line: 'UTG j10, HJ f, CO f, BTN j10' }); assert.equal(s.k, 'miss'); assert.equal(s.best, 'fold');
  s = spot({ ...o, cards: '7s 2d', line: 'UTG j10, HJ f, CO f, BTN f' }); assert.equal(s.k, 'right');
  const edge = { ...o, cards: 'Ks 9d', line: 'UTG f, HJ f, CO f, BTN f' }, a = spot(edge, { paid: 3 }), b = spot({ ...edge, left: 4 }, { paid: 3 });
  assert.ok(['miss', 'soft'].includes(a.k)); assert.equal(b.k, 'edge'); assert.ok(b.icm); assert.ok(/ใกล้ได้เงิน/.test(b.text), b.text);
});

test('วิเคราะห์: ก่อน flop ชิปลึก', () => {
  const o = { stacks: [40, 40, 40, 40, 40, 40], me: 'UTG' }, k = (cards, line, more) => { const s = spot({ ...o, cards, line, ...more }); return [s.k, s.best]; };
  assert.deepEqual(k('As Ad', 'UTG f'), ['miss', 'play']); assert.deepEqual(k('9s 2d', 'UTG r2.2'), ['miss', 'fold']); assert.equal(k('9s 2d', 'UTG f')[0], 'right'); assert.equal(k('As Ad', 'UTG r2.2')[0], 'right');
  assert.equal(k('As Ad', 'UTG c1')[0], 'soft'); assert.equal(k('As Ad', 'UTG r9')[0], 'soft'); // ลงเบา กับเปิดใหญ่ไป
  assert.deepEqual(k('Ks Kd', 'UTG r2.2, HJ f, CO f, BTN f', { me: 'BTN' }), ['miss', 'raise']); assert.deepEqual(k('Js 4d', 'UTG r2.2, HJ f, CO f, BTN c2.2', { me: 'BTN' }), ['miss', 'fold']);
  assert.equal(k('Ks Kd', 'UTG r2.2, HJ f, CO f, BTN r4', { me: 'BTN' })[0], 'soft'); assert.equal(k('Ks Kd', 'UTG r2.2, HJ f, CO f, BTN r7', { me: 'BTN' })[0], 'right');
  assert.equal(k('Qs Qd', 'UTG c1, HJ c1, CO f, BTN r2.5', { me: 'BTN' })[0], 'soft'); // เล็กไปเมื่อมีคนลงเบามาแล้วสองคน
  assert.deepEqual(k('9s 8s', 'UTG f, HJ f, CO f, BTN r2.2, SB f, BB f', { me: 'BB' }), ['soft', 'call']);
  assert.deepEqual(k('Qs 4c', 'UTG c1, HJ f, CO f, BTN f, SB f, BB r3', { me: 'BB' }), ['soft', 'check']); // BB ดูฟรีได้ ห้ามบอกให้ fold
  assert.equal(judge(hand({ stacks: [40, 40], me: 'BB', cards: 'As 7d', line: 'BTN c1, BB r4, BTN r12, BB c12' })).spots[1].k, undefined); // สองคน เล่นกว้างได้
  assert.equal(k('Qs Jd', 'UTG c1, HJ f, CO f, BTN r2.5, SB f, BB c2.5, UTG r6.3, BTN c6.3', { me: 'BTN' })[0], 'soft'); // ตามถูก มือพอไหว ไม่ถึงกับพลาด
  assert.equal(k('7s 2d', 'UTG c1, HJ f, CO f, BTN r2.5, SB f, BB c2.5, UTG r6.3, BTN c6.3', { me: 'BTN' })[0], 'miss');
  const auto = judge(hand({ ...o, cards: 'As Ad', line: 'UTG f*' })); assert.equal(auto.spots.length, 0); // หมดเวลา ไม่ใช่การตัดสินใจ
  const straddle = judge(hand({ ...o, cards: 'As Ad', line: 'HJ f, CO f, BTN f, SB f, BB f', extra: [[3, 'Straddle', 200]], me: 'HJ' })); assert.equal(straddle.k, null);
});

test('วิเคราะห์: ตารางเจอคนเปิด raise กว้างใกล้ตัวเลขของ solver และไม่ขัดกันเอง', () => {
  assert.deepEqual([8, 5, 4, 3, 2, 1].map(spotOf), ['early', 'early', 'mid', 'co', 'btn', 'btn']); assert.equal(defend('tour', 'ip', 'co'), null);
  const wide = (g, seat, spot, size, any) => { const d = defend(g, seat, spot, size); return percent(k => d[k] === 'fold' ? 0 : d[k] === 'any' ? any : 1); };
  // [เกม, เรา, คนเปิด, % ที่ solver ไม่ fold] ทัวร์ 40 BB จาก Card Player กับ Poker Academy, cash 100 BB จาก VIP Grinders กับ PokerStrategy
  for (const [g, seat, spot, want] of [['tour', 'ip', 'early', 11], ['tour', 'sb', 'early', 19.2], ['tour', 'sb', 'co', 27.4], ['tour', 'sb', 'btn', 28.6], ['cash', 'ip', 'early', 8.4], ['cash', 'ip', 'mid', 9.6], ['cash', 'btn', 'early', 12.4], ['cash', 'btn', 'mid', 14], ['cash', 'btn', 'co', 18], ['cash', 'sb', 'co', 15], ['cash', 'sb', 'btn', 20]])
    assert.ok(Math.abs(wide(g, seat, spot, 2.3, .5) - want) < 3.6, [g, seat, spot, wide(g, seat, spot, 2.3, .5)].join(' '));
  for (const [spot, want] of [['early', 57], ['mid', 63.7]]) assert.ok(Math.abs(wide('tour', 'bb', spot, 2.3, 1) - want) < 5, spot + wide('tour', 'bb', spot, 2.3, 1));
  for (const g of ['tour', 'cash']) for (const seat of ['ip', 'btn', 'sb', 'bb']) for (const size of [2.2, 3, 4.5]) for (let spot = 'early'; spot; spot = wider(spot)) {
    const d = defend(g, seat, spot, size), next = wider(spot) && defend(g, seat, wider(spot), size);
    if (!d) continue;
    for (const [k, name] of HANDS.entries()) if (d[k] !== 'fold') {
      if (name[2] === 'o') assert.ok(d[HANDS.indexOf(name[0] + name[1] + 's')] !== 'fold', [g, seat, spot, name].join(' ')); // ต่างดอกเล่นได้ ดอกเดียวกันต้องเล่นได้
      if (next) assert.ok(next[k] !== 'fold', [g, seat, spot, size, name].join(' ')); // คนเปิดยิ่งนั่งท้าย เรายิ่งเล่นกว้าง
    }
    assert.equal(d[HANDS.indexOf('AA')], 'raise'); assert.ok(wide(g, seat, spot, 4.5, 1) <= wide(g, seat, spot, 2.2, 1));
  }
});

test('วิเคราะห์: มีคนเปิด raise มาก่อน บอกว่าควร raise กลับ call หรือ fold ตามที่นั่ง', () => {
  const o = { stacks: [40, 40, 40, 40, 40, 40] }, at = (me, cards, line, more) => { const s = spot({ ...o, me, cards, line, ...more }); assert.equal(s.src, 'rfi', line); return s; }, k = (...x) => at(...x).k;
  assert.equal(k('HJ', 'Kh Jd', 'UTG r2.2, HJ f'), 'good'); assert.equal(k('HJ', 'Kh Jd', 'UTG r2.2, HJ c2.2'), 'soft'); assert.equal(k('HJ', '9h 4d', 'UTG r2.2, HJ c2.2'), 'miss');
  assert.equal(k('BTN', 'Kh Jd', 'UTG f, HJ f, CO r2.2, BTN c2.2'), 'right'); assert.equal(k('BTN', 'Kh Jd', 'UTG f, HJ f, CO r2.2, BTN f'), 'soft'); // ที่นั่งเปลี่ยน คำตอบเปลี่ยน
  assert.equal(k('BTN', 'Ah Ad', 'UTG f, HJ f, CO r2.2, BTN c2.2'), 'soft'); assert.equal(k('BTN', 'Ah Ad', 'UTG f, HJ f, CO r2.2, BTN f'), 'miss'); assert.equal(k('BTN', 'Ah 5h', 'UTG f, HJ f, CO r2.2, BTN r7'), 'good');
  assert.equal(k('BB', '8h 6h', 'UTG f, HJ f, CO r2.2, BTN f, SB f, BB c2.2'), 'right'); assert.equal(k('BB', '7h 2d', 'UTG r2.2, HJ f, CO f, BTN f, SB f, BB c2.2'), 'miss');
  assert.equal(k('BB', 'Kh 9d', 'UTG r2.2, HJ f, CO f, BTN f, SB f, BB c2.2'), 'edge'); const small = k('BB', 'Kh 8d', 'UTG r2.2, HJ f, CO f, BTN f, SB f, BB c2.2'), big = at('BB', 'Kh 8d', 'UTG r4, HJ f, CO f, BTN f, SB f, BB c4'); assert.deepEqual([small, big.k], ['edge', 'soft']); assert.ok(/เปิดใหญ่/.test(big.text), big.text);
  assert.equal(k('HJ', '8h 6h', 'UTG r2.2, HJ c2.2'), 'soft'); assert.equal(k('BB', '6h 2d', 'BTN r2.5, BB c2.5', { stacks: [40, 40] }), 'soft');
  const text = at('SB', 'Qh Td', 'UTG r2.2, HJ f, CO f, BTN f, SB c2.2').text; assert.ok(/^UTG raise เปิดมา คุณอยู่ SB /.test(text), text);
  assert.equal(k('BTN', 'Ah Kd', 'UTG f, HJ f, CO r2.5, BTN j100', { stacks: [100, 100, 100, 100, 100, 100], ante: 0 }), 'soft');
  // มีคนตามมาแล้ว หรือเราลงเบาไปก่อน ตารางนี้ใช้ไม่ได้
  assert.ok(spot({ ...o, me: 'BTN', cards: 'Kh Jd', line: 'UTG r2.2, HJ c2.2, CO f, BTN f' }).src !== 'rfi'); assert.ok(spot({ ...o, me: 'UTG', cards: 'Kh Jd', line: 'UTG c1, HJ f, CO f, BTN r3, SB f, BB f, UTG c3' }).src !== 'rfi');
});

test('วิเคราะห์: ตัดสินได้ทุกที่นั่งและทุกมือเมื่อมีคนเปิดมาก่อน', () => { // เคยพังตอน BTN call คนเปิดจาก CO ด้วยมืออ่อน แล้วทั้งมือไม่ถูกวิเคราะห์
  const seats = order(9), cards = k => { const [a, b, s] = HANDS[k]; return `${a}h ${b}${s === 's' ? 'h' : 'd'}`; };
  for (const mode of ['tournament', 'cash']) for (let from = 0; from < 8; from++) for (let to = from + 1; to < 9; to++) for (let k = 0; k < 169; k += 5) for (const does of ['c', 'r7', 'f']) {
    const folds = l => l.map(p => p + ' f').join(', '), size = does === 'c' ? 'c2.3' : does, open = 2.3;
    const line = [folds(seats.slice(0, from)), `${seats[from]} r${open}`, folds(seats.slice(from + 1, to)), `${seats[to]} ${size}`].filter(Boolean).join(', ');
    judge(hand({ stacks: Array(9).fill(60), me: seats[to], cards: cards(k), line }), { mode });
  }
});

test('วิเคราะห์: ตามหรือทิ้งตอนเจอ all-in ไม่ดูว่าสุดท้ายแพ้หรือชนะ', () => {
  const o = { stacks: [30, 30, 30, 30, 30, 30], me: 'BB', board: '8s 7d 2c Kh 3h' }, line = 'UTG f, HJ f, CO f, BTN r2.2, SB f, BB c2.2 / BB x, BTN j27.8, BB ';
  const call = spot({ ...o, cards: '8h 8d', line: line + 'c27.8' }), fold = spot({ ...o, cards: '8h 8d', line: line + 'f' });
  assert.ok(['good', 'right'].includes(call.k)); assert.equal(fold.k, 'miss'); assert.ok(fold.lost > 5); assert.ok(call.eq[0] > .8);
  const junk = spot({ ...o, cards: 'Js 9c', line: line + 'c27.8' }); assert.ok(junk.k !== 'good');
  const trash = spot({ ...o, cards: 'Qs 5c', line: line + 'c27.8' }); assert.equal(trash.k, 'miss'); assert.equal(trash.best, 'fold');
  const lose = spot({ ...o, cards: '8h 8d', line: line + 'c27.8', net: -3000, show: { BTN: 'Ks Kd' } }), win = spot({ ...o, cards: '8h 8d', line: line + 'c27.8', net: 3000, show: { BTN: 'As Ad' } });
  assert.deepEqual(lose.all, win.all); // ผลและไพ่ที่เปิดทีหลังไม่มีผลต่อคำตัดสิน
  assert.equal(spot({ ...o, cards: 'Qs 5c', line: 'UTG f, HJ f, CO f, BTN r2.2, SB f, BB c2.2 / BB f' }).src, 'free');
  const tiny = 'UTG f, HJ f, CO r2.2, BTN c2.2, SB f, BB c2.2 / ', a = spot({ ...o, cards: '8h 8d', line: tiny + 'BB b0.7' }), b = spot({ ...o, cards: '8h 8d', line: tiny + 'BB x, CO x, BTN x / BB x, CO x, BTN x / BB b0.7' });
  assert.ok(a.src === 'small' && b.src === 'small' && /ลุ้นไพ่/.test(a.text) && !/ลุ้นไพ่/.test(b.text), a.text + b.text); // river ไม่มีใครลุ้นไพ่แล้ว
});

test('วิเคราะห์: river ตัวต่อตัว ขนาดที่เล่นจริงอยู่ในต้นไม้ และบอกทางที่ดีกว่า', () => {
  const { root } = betTree(10, 40, undefined, [0, 4.3, 17, -1]); let d = root; const path = [];
  while (!d.end) { assert.ok(d.real != null); path.push(d.acts[d.real].name + d.acts[d.real].to); d = d.kids[d.real]; }
  assert.deepEqual(path, ['check0', 'bet4.3', 'raise17', 'fold4.3']); assert.equal(betTree(10, 40).all.some(x => x.real != null), false);
  const pre = 'UTG f, HJ f, CO f, BTN r2.2, SB f, BB c2.2 / BB x, BTN b2, BB c2 / BB x, BTN b6, BB c6 / ', o = { stacks: [40, 40, 40, 40, 40, 40], board: 'Ks 8d 4c 2h 9s' };
  let s = spot({ ...o, me: 'BTN', cards: 'Kd Kc', line: pre + 'BB x, BTN x' }); assert.equal(s.k, 'miss'); assert.equal(s.best, 'bet'); assert.ok(s.lost > 2); assert.ok(/แทนการ check/.test(s.text), s.text); // set ใหญ่สุดไม่ bet
  s = spot({ ...o, me: 'BTN', cards: 'Kd Kc', line: pre + 'BB x, BTN b1' }); assert.ok(['miss', 'soft'].includes(s.k)); assert.ok(s.sizing && s.part > .5); assert.ok(/เล็กไป/.test(s.text), s.text);
  // ไม่ได้ bluff ไม่เคยถูกนับว่าพลาด และไม่คิดเป็น BB ที่เสีย
  for (const cards of ['Kh 4d', 'Kh 3d', 'Ah 4d', '8h 7d', '7h 5d']) {
    const b = spot({ ...o, board: '9c Jc 6c Qc 2d', me: 'BTN', cards, line: 'UTG f, HJ f, CO f, BTN r2.5, SB f, BB r6.3, BTN c6.3 / BB x, BTN x / BB x, BTN x / BB x, BTN x' });
    if (b.eq?.[1] < .4) { assert.ok(b.k !== 'miss', cards); assert.equal(b.lost, 0); if (b.k === 'soft') assert.ok(b.bluff && /bluff/.test(b.text), b.text); }
  }
  s = spot({ ...o, me: 'BB', cards: '6s 5s', line: pre + 'BB x, BTN b14, BB c14' }); assert.equal(s.k, 'miss'); assert.equal(s.best, 'fold');
  s = spot({ ...o, me: 'BB', cards: '6s 5s', line: pre + 'BB x, BTN b14, BB f' }); assert.equal(s.k, 'right');
  assert.deepEqual(judge(hand({ ...o, me: 'BB', cards: '6s 5s', line: pre + 'BB x, BTN b14, BB f' })), judge(hand({ ...o, me: 'BB', cards: '6s 5s', line: pre + 'BB x, BTN b14, BB f' }))); // เปิดกี่ครั้งก็ได้คำตอบเดิม
});

test('วิเคราะห์: turn ตัวต่อตัว ไม่รู้ river ล่วงหน้า และบอกทางที่ดีกว่า', () => {
  const pre = 'UTG f, HJ f, CO f, BTN r2.2, SB f, BB c2.2 / BB x, BTN b2, BB c2 / ', o = { stacks: [40, 40, 40, 40, 40, 40], board: 'Ks 8d 4c 2h' };
  const turn = x => { const h = hand({ ...o, ...x }), l = replay(h), s = judge(h, x.info).spots.filter(y => y.street === 2).at(-1); return { ...s, text: why(s, l.find(a => a.at === s.at)).join(' ') }; };
  let s = turn({ me: 'BTN', cards: 'Kd Kc', line: pre + 'BB x, BTN x' }); assert.equal(s.src, 'turn'); assert.equal(s.k, 'miss'); assert.equal(s.best, 'bet'); assert.ok(s.lost > 1.5); assert.ok(/แทนการ check/.test(s.text), s.text); // set ใหญ่สุดไม่ bet
  s = turn({ me: 'BTN', cards: 'Kd Kc', line: pre + 'BB x, BTN b6, BB f' }); assert.ok(['good', 'right'].includes(s.k)); assert.equal(s.lost, 0);
  s = turn({ me: 'BTN', cards: 'Kd Kc', line: pre + 'BB x, BTN b1, BB f' }); assert.ok(['miss', 'soft'].includes(s.k) && s.sizing); assert.ok(/เล็กไป/.test(s.text), s.text);
  s = turn({ me: 'BB', cards: '4s 4d', line: pre + 'BB x, BTN b6, BB f' }); assert.equal(s.k, 'miss'); assert.notEqual(s.best, 'fold'); // set ทิ้ง
  s = turn({ me: 'BB', cards: 'Qs Ts', line: pre + 'BB x, BTN b12, BB c12' }); assert.equal(s.k, 'miss'); assert.equal(s.best, 'fold'); assert.ok(s.eq[1] < s.need); // ไม่มีคู่ ไม่มีลุ้น เจอ bet ใหญ่
  s = turn({ me: 'BB', cards: 'Qs Ts', line: pre + 'BB x, BTN b12, BB f' }); assert.ok(['good', 'right'].includes(s.k));
  s = turn({ me: 'BTN', cards: 'Qd Jc', line: pre + 'BB x, BTN x' }); assert.ok(s.k !== 'miss'); // ไม่ได้ bluff ไม่นับว่าพลาด
  // river ออกอะไร หรือเล่น river ยังไง คำตัดสินของ turn ต้องเหมือนเดิม
  const same = ['Ks 8d 4c 2h', 'Ks 8d 4c 2h Kd', 'Ks 8d 4c 2h 7s'].map((board, i) => turn({ me: 'BB', cards: '8s 7c', board, line: pre + 'BB x, BTN b6, BB c6' + ['', ' / BB x, BTN x', ' / BB j29.8, BTN f'][i], net: i * 900 }));
  assert.deepEqual(same[1], same[0]); assert.deepEqual(same[2], same[0]);
  // สามคนยังใช้วิธีเดิม ไม่คำนวณเป็นตัวต่อตัว
  assert.ok(!judge(hand({ ...o, me: 'BTN', cards: 'Kd Kc', line: 'UTG f, HJ f, CO r2.2, BTN c2.2, SB f, BB c2.2 / BB x, CO x, BTN x / BB x, CO x, BTN x' })).spots.some(x => x.src === 'turn'));
});

test('วิเคราะห์: flop ตัวต่อตัว เทียบตาราง check กับ bet และเลือกแบบให้ตรงกับก่อน flop', async () => {
  const int = c => '23456789TJQKA'.indexOf(c[0]) * 4 + 'shdc'.indexOf(c[1]), three = Array(3).fill(40), four = Array(4).fill(40), board = 'Qs Js 2h 5c 9d';
  const flop = await loadFlop(board.split(' ').slice(0, 3).map(int)), at = o => flopSpot(hand({ stacks: three, board, cards: 'Qc Qd', ...o }));
  const btn = 'BTN r2.2, SB f, BB c2.2 / BB x, BTN ';
  // แบบของ pot: ใคร raise ใครพูดหลัง ชิปเป็นกี่เท่า
  const s = at({ me: 'BTN', line: btn + 'x' });
  assert.deepEqual(s.cases, ['btn']); assert.equal(s.last, true); assert.ok(s.spr > 6 && s.spr < 7);
  assert.equal(at({ me: 'BB', line: btn + 'x' }), null); // คน call ที่พูดก่อน ไม่มีในตาราง
  assert.equal(at({ me: 'BTN', line: 'BTN r2.2, SB c2.2, BB c2.2 / SB x, BB x, BTN x' }), null); // สามคน
  assert.equal(at({ me: 'BTN', line: 'BTN r2.2, SB f, BB c2.2 / BB b2, BTN c2' }), null); // เจอ bet แล้ว
  assert.deepEqual(at({ me: 'SB', line: 'BTN f, SB r3, BB c3 / SB x, BB x' }).cases, ['sb']);
  assert.deepEqual(at({ me: 'BB', line: 'BTN r2.2, SB f, BB r9, BTN c9 / BB x, BTN x' }).cases, ['bb3']);
  assert.deepEqual(at({ stacks: four, me: 'BTN', line: 'CO r2.2, BTN r7, SB f, BB f, CO c7 / CO x, BTN x' }).cases, ['ip3']);
  const nine = order(9), from = p => at({ stacks: Array(9).fill(40), me: p, line: nine.slice(0, -1).map(x => x + (x === p ? ' r2.2' : ' f')).join(', ') + `, BB c2.2 / BB x, ${p} x` }).cases;
  assert.deepEqual(from(nine[0]), ['early']); assert.deepEqual(from('CO'), ['btn', 'early']); assert.deepEqual(from('BTN'), ['btn']);
  assert.deepEqual(at({ stacks: four, me: 'CO', line: 'CO r2.2, BTN c2.2, SB f, BB f / CO x, BTN x' }).cases, ['cold']);
  // มีตารางถึงตัดสิน ไม่มีก็ยังดูมือที่เหลือได้ และผลเหมือนเดิมทุกครั้ง
  const o = { stacks: three, me: 'BTN', cards: 'Qc Qd', board: board.slice(0, 8), line: btn + 'x' }, on = l => spot({ ...o, ...l }, { flop });
  assert.equal(spot(o).k, undefined);
  assert.deepEqual(on({}), on({}));
  for (const cards of ['Qc Qd', 'Ac Qc', '4c 3c', 'Kh Th', '8c 8d']) for (const act of ['x', 'b2', 'b4']) { // ตัดสินสองทางขัดกันเองไม่ได้
    const r = on({ cards, line: btn + act });
    assert.equal(r.src, 'flop'); assert.ok(['miss', 'soft', 'good', 'right', 'edge'].includes(r.k)); assert.ok(r.text.length > 10);
    if (['miss', 'soft'].includes(r.k)) { assert.equal(r.best, act === 'x' ? 'bet' : 'check'); assert.ok(!['miss', 'soft'].includes(on({ cards, line: btn + (act === 'x' ? 'b2' : 'x') }).k)); }
  }
  // คู่ 8 บน 7 6 2 ควร bet ส่วน 4 3 ที่ลุ้นตรงกลางควร check รอไพ่ฟรี
  const low = await loadFlop(['7s', '6h', '2s'].map(int)), short = (cards, act) => spot({ stacks: [16, 16, 16], me: 'BTN', cards, board: '7s 6h 2s', line: btn + act }, { flop: low });
  const slow = short('8c 8d', 'x'), wild = short('4c 3c', 'b2');
  assert.ok(['miss', 'soft'].includes(slow.k)); assert.equal(slow.best, 'bet'); assert.ok(slow.lost > .2 && slow.lost < 1.5); assert.equal(short('8c 8d', 'b2').k, 'right');
  assert.ok(['miss', 'soft'].includes(wild.k)); assert.equal(wild.best, 'check'); assert.equal(short('4c 3c', 'x').k, 'right');
});

test('วิเคราะห์: ตาราง flop อ่านได้ทุก flop สลับดอกแล้วได้คำตอบเดิม', async () => {
  const R = '23456789TJQKA', boards = [];
  for (let a = 0; a < 13; a++) for (let b = 0; b <= a; b++) for (let c = 0; c <= b; c++) if (!(a === b && b === c && a % 4)) boards.push([a * 4, b * 4 + 1, c * 4 + 2]);
  let n = 0, clear = 0;
  for (const [i, board] of boards.entries()) {
    if (i % 6) continue;
    const bytes = await loadFlop(board), hole = [1, 2, 3, 5, 9, 14, 22, 27, 35, 41, 46, 51].filter(x => !board.includes(x)).slice(i % 4, i % 4 + 2), turn = c => (c & ~3) + (c + 1 & 3);
    const x = readFlop(bytes, board, hole), y = readFlop(bytes, board.map(turn).reverse(), hole.map(turn));
    for (const [name, spr] of [['btn', 2], ['btn', 5], ['early', 9], ['cold', 3], ['sb', 6], ['bb3', 1.6], ['ip3', 4]]) {
      const v = x(name, spr, true); assert.deepEqual(v, y(name, spr, true)); assert.ok(v[0] <= v[1]); n++; clear += v[0] > .04 || v[1] < -.04;
    }
    assert.equal(x('btn', 5, false), null); assert.ok(x('sb', 5, false));
  }
  assert.ok(clear / n < .5); // ส่วนใหญ่ check กับ bet ต้องใกล้กัน
});

test('วิเคราะห์: จัดกลุ่มจุดพลาด', () => {
  const f = { kind: 'fold' }, c = { kind: 'call' }, r = { kind: 'raise' };
  assert.deepEqual([kindOf({ best: 'play' }, f), kindOf({ best: 'fold' }, c), kindOf({ best: 'raise' }, c), kindOf({ best: 'check' }, r), kindOf({ best: 'fold' }, r), kindOf({ best: 'raise', small: 2 }, r), kindOf({ best: 'bet', sizing: true }, r)], ['tight', 'loose', 'passive', 'wild', 'wild', 'size', 'size']);
});

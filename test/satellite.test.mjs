// satellite: จำนวนตั๋ว เงินที่เหลือ จบเมื่อเหลือคนเท่าตั๋ว แต้ม และใช้ตั๋วในงาน onsite
import './env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { Table, cleanConfig, ticketPlan, randomInt, fullPts } from '../js/engine.js';
import { newGame, recordHand, gameDoc } from '../js/stats.js';
import { totals, points } from '../js/rank.js';
import { recapOf } from '../js/recap.js';
import { fold, tourTotals } from '../js/live.js';
import { passOf, sortPasses, stateOf } from '../js/passui.js';

const cfg = o => cleanConfig({ mode: 'tournament', sb: 10, buyIn: 300, tix: 2, tixValue: 1000, ...o });

test('satellite: เงินครบราคาตั๋วอีกใบแจกเพิ่ม ที่เหลือน้อยกว่าราคาตั๋วเสมอ และบอกยอดที่ขาด', () => {
  const plan = (n, pool, o) => { const { prizes, short } = ticketPlan(cfg(o), n, pool); return [prizes, short]; };
  assert.deepEqual(plan(8, 2400), [[1000, 1000, 400], 0]);
  assert.deepEqual(plan(12, 3600), [[1000, 1000, 1000, 600], 0]);
  assert.deepEqual(plan(5, 1500), [[1000, 1000], 500]);
  assert.deepEqual(plan(2, 600), [[1000], 400]); // ต้องมีคนไม่ได้ตั๋วหนึ่งคน
  assert.deepEqual(plan(3, 4500), [[2250, 2250], 0]); // rebuy เยอะแต่คนน้อย คนได้ตั๋วแบ่งเงินที่เหลือ
  assert.deepEqual(plan(6, 0, { buyIn: 0 }), [[1000, 1000], 2000]);
  for (let i = 0; i < 3000; i++) {
    const v = 1 + randomInt(2000), n = 2 + randomInt(29), pool = randomInt(40000), p = ticketPlan({ tix: 1 + randomInt(6), tixValue: v }, n, pool);
    assert.ok(p.n >= 1 && p.n < n && p.rest < v && p.prizes.length <= n);
    const paid = p.prizes.reduce((a, b) => a + b, 0) - p.short;
    assert.ok(paid <= pool && pool - paid < p.n, JSON.stringify([n, pool, v, p]));
  }
});

test('satellite: ค่าที่ตั้ง ปิด bubble protection กันค่าผิด ทัวร์ธรรมดาไม่เปลี่ยน', () => {
  assert.equal(cfg({ bubble: true }).bubble, false); assert.equal(cfg({ tix: 0, bubble: true }).bubble, true);
  assert.deepEqual([cfg({ tix: 99 }).tix, cfg({ tixValue: 0 }).tixValue, cfg({ tixDays: 9999 }).tixDays, cfg().tixDays], [29, 1, 365, 90]);
  assert.equal(cleanConfig({ mode: 'cash', tix: 2 }).tix, undefined);
  const t = Table.create(cfg()); for (let i = 0; i < 4; i++) t.join('t' + i, 'P' + i);
  t.start(0); t.setRules({ tix: 1, tixValue: 5 });
  assert.deepEqual([(t.s.newRules || t.s.cfg).tix, (t.s.newRules || t.s.cfg).tixValue], [2, 1000]);
  assert.equal(t.canDeal(t.s.players[0]), false);
});

// เล่นมั่วจนจบ คืนโต๊ะและใบผล
function play(n, o) {
  const t = Table.create({ mode: 'tournament', split: true, sb: 5, stack: 400, turnSec: 10, levelMin: 1, bankSec: 0, buyIn: 300, tix: 2, tixValue: 1000, ...o }), accounts = {};
  for (let i = 0; i < n; i++) { t.join('t' + i, 'P' + i); accounts['t' + i] = { pid: 'a' + i, name: 'P' + i }; }
  const g = newGame('g', 0), pid = id => accounts[t.byId(id).token].pid;
  t.onHand = h => recordHand(g, h, pid);
  let now = 0;
  t.start(now);
  for (let k = 0; t.s.phase === 'playing'; k++) {
    assert.ok(k < 60000, 'ไม่จบ');
    now += 100 + randomInt(700);
    for (const x of t.tables) if (x.s.turn) {
      const p = t.byId(x.s.turn), c = x.options(p), r = randomInt(10);
      if (r < 2 && c.canRaise) t.act(p.id, 'raise', c.maxTo, now); else if (r < 7) t.act(p.id, c.toCall ? 'call' : 'check', 0, now); else t.act(p.id, c.toCall ? 'fold' : 'check', 0, now);
    }
    for (const p of t.s.players) if (t.canReenter(p) && !p.noRebuy) randomInt(2) ? t.rebuy(p.id, now) : t.skipRebuy(p.id);
    t.tick(now);
  }
  return { t, doc: gameDoc(g, t, { room: 'R', host: 'h', done: true, now, accounts }) };
}

test('satellite: เล่นมั่ว 90 ทัวร์ จบเมื่อเหลือเท่าจำนวนตั๋ว ทั้งโต๊ะเดียวและสองโต๊ะ', () => {
  let stopped = 0;
  for (let g = 0; g < 90; g++) {
    const n = g % 3 ? 3 + randomInt(7) : 11 + randomInt(9), o = [{}, { rebuyMax: 2, rebuyUntil: 2 }, { bountyMode: ['fixed', 'pko', 'mystery'][g % 3], bounty: 100 }, { buyIn: 0, tix: 1 + randomInt(4) }, { tix: 1, lateUntil: 30 }, { lateUntil: 30, tix: 3 }][g % 6];
    const { t, doc } = play(n, o), m = t.money(), won = t.s.players.filter(p => p.place <= m.tix), live = t.live;
    assert.equal(won.length, m.tix, `ตั๋ว ${m.tix} คนได้ ${won.length}`);
    assert.ok(live.length <= m.tix && live.every(p => won.includes(p)));
    if (live.length > 1) stopped++;
    assert.ok(won.every(p => p.place === m.tix && m.prize[p.id] === 1000 + m.each));
    const rest = t.s.players.filter(p => !won.includes(p)).map(p => p.place).sort((a, b) => a - b);
    assert.deepEqual(rest, rest.map((_, i) => m.tix + 1 + i));
    assert.equal(doc.tix, m.tix);
    const ps = Object.values(doc.players), pts = new Set(ps.filter(p => p.place <= m.tix).map(p => points(doc, { ...p, kos: 0 })));
    assert.deepEqual([...pts], [fullPts(n, m.tix)]); // ได้ตั๋วแต้มเท่ากันทุกคน
    assert.equal(totals([doc]).reduce((a, x) => a + x.wins, 0), m.tix === 1 ? 1 : 0); // หลายใบไม่มีแชมป์
    const top = recapOf(doc).podium[0].name.split(', ');
    assert.deepEqual(top.sort(), won.map(p => p.name).sort());
    for (const p of t.s.players) assert.equal(t.viewFor(p.id, 0).money.tix, m.tix);
  }
  assert.ok(stopped > 20, String(stopped));
});

test('satellite: คะแนนในห้องตรงกับหน้าอันดับ', () => {
  for (let g = 0; g < 10; g++) {
    const { t, doc } = play(6 + g % 4, {});
    for (const p of t.s.players) assert.equal(t.s.season.rows[p.token].pts, points(doc, doc.players['a' + p.token.slice(1)]));
  }
});

test('ตั๋วในงาน onsite: แทน buy-in ไม่ทอน ขาดแล้วยังค้าง และย้อนกลับได้', () => {
  const op = (t, o, id = t + Math.random()) => ({ id, at: 1, t, ...o }), run = (...l) => tourTotals(fold('tour', [op('new', { set: { buyIn: 800, stack: 5000 } }), op('add', { p: 'a', name: 'แพร' }), ...l])).players[0];
  const buy = (tix, o) => op('buy', { p: 'a', baht: 800, chips: 5000, pass: 'x', tix, ...o }, 'b');
  let p = run(buy(1000)); assert.deepEqual([p.due, p.paid, p.cost, p.pass, p.bird], [0, 800, 800, 'x', false]);
  p = run(buy(500)); assert.deepEqual([p.due, p.paid], [300, 500]);
  p = run(buy(1000, { pre: true })); assert.deepEqual([p.paid, p.bird], [800, true]);
  p = run(buy(1000), op('undo', { x: 'b' })); assert.deepEqual([p.paid, p.buys, p.pass], [0, 0, undefined]);
});

test('ตั๋ว: เลือกใบที่ใกล้หมดอายุก่อน ไม่ใช้ใบที่ใช้แล้วหรือหมดอายุ', () => {
  const x = (id, to, till, used = '') => ({ id, to, toName: 'แพร', till: new Date(till), used }), l = [x('1', 'p1', 500), x('2', 'p1', 300), x('3', 'p1', 50), x('4', 'p1', 200, 'live'), x('5', 'p2', 150)];
  assert.deepEqual([passOf(l, { u: 'p1', name: 'z' }, 100).id, passOf(l, { pid: 'p2', name: 'z' }, 100).id, passOf(l, { name: 'แพร' }, 100).id], ['2', '5', '5']);
  assert.equal(passOf(l, { u: 'p3', name: 'แพร' }, 100), null); assert.equal(passOf(null, { name: 'แพร' }), null);
  assert.deepEqual(l.map(p => stateOf(p, 100)), ['ok', 'ok', 'late', 'used', 'ok']); assert.equal(sortPasses(l, 100).at(-1).id, '4');
});

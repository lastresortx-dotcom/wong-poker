// โปรแกรมซ้อม (practice/): ตัวจำลองต้องตรงกับกติกาจริงทุกตา และคำแนะนำในตาที่ชัดเจนต้องถูก
import './env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { jamTable } from '../js/train.js';
import { equityTable } from '../js/icm.js';
import { fastScore } from '../js/stats.js';
import { ALL, CA, CB } from '../js/river.js';
import jamText from '../js/jam.js';
import eqText from '../js/eq2.js';
import { Game, MODES, setup, toInt } from '../practice/game.js';
import { advise, fresh, seeded, taxes, moneyFor } from '../practice/advise.js';
import { STYLES, deal, idOf, mix, pick, play, strength } from '../practice/sim.js';
setup(jamTable(jamText), equityTable(eqText));

test('แต้มไพ่แบบเร็วเรียงเหมือน fastScore', () => {
  const r = seeded(5);
  for (let t = 0; t < 12; t++) {
    const b = []; while (b.length < 3 + t % 3) { const c = Math.floor(r() * 52); if (!b.includes(c)) b.push(c); }
    const T = strength(b), l = []; for (let i = 0; i < ALL; i += 7) if (T.pts[i] >= 0) l.push([T.pts[i], fastScore([CA[i], CB[i], ...b])]);
    l.sort((x, y) => x[1] - y[1]); for (let i = 1; i < l.length; i++) assert.equal(Math.sign(l[i][0] - l[i - 1][0]), Math.sign(l[i][1] - l[i - 1][1]));
  }
});
test('ทุกโหมดเล่นจนจบ ตัวจำลองตรงกับโต๊ะจริงทุกตา ชิปไม่หาย และไม่ส่งไพ่บอทให้ตัวแนะนำ', () => {
  for (const mode of Object.keys(MODES)) for (let g = 0; g < 4; g++) {
    const G = new Game({ mode, hands: 5, rand: seeded(g + 1) }), chips = G.start.reduce((a, b) => a + b, 0);
    let steps = 0;
    while (!G.out) {
      assert.ok(++steps < 20000);
      if (!G.turn) { G.next(); if (!G.turn) assert.equal(G.s.players.reduce((t, p) => t + p.stack + p.total, G.s.ante), chips); continue; }
      const i = G.who(G.turn); assert.equal(G.sim.turn, i);
      G.seats.forEach((id, k) => { const p = G.t.byId(id); assert.deepEqual([p.stack, p.bet, p.folded], [G.sim.stack[k], G.sim.bet[k], G.sim.fold[k]]); });
      if (!G.mine) { G.bot(); continue; }
      const q = G.ask(); assert.deepEqual(Object.keys(q).sort(), ['board', 'hole', 'me', 'prizes', 's', 'seed', 'start', 'styles', 'w']); assert.ok(!('deck' in q.s) && !('cards' in q.s));
      const [kind, to] = pick(G.sim, i, mix(G.sim, i, idOf(...q.hole), G.T, STYLES.solid), G.rand()); G.act(kind, to);
    }
    assert.ok(G.place >= 1 && G.place <= MODES[mode].n);
  }
});
test('คำแนะนำในตาที่ชัดเจน', () => {
  const at = (stacks, cards, before, prizes = null) => {
    const s = deal(stacks.map(x => x * 100), 50, 100, 100), start = stacks.map(x => x * 100), pay = prizes || [1, 0], m = prizes && moneyFor(start, pay, 100);
    if (m) s.tax = taxes(m, start.length);
    for (const [k, to] of before) play(s, k, to * 100);
    const a = advise({ s, me: s.turn, hole: cards.map(toInt), board: [], w: fresh(stacks.length), styles: stacks.map(() => STYLES.solid), start: prizes ? start : start.slice(0, 2), prizes: pay, ms: 400 });
    return { ...a, best: a.list[a.pick] };
  }, folds = n => Array(n).fill(['f', 0]);
  assert.equal(at(Array(9).fill(40), ['Ah', 'Ad'], []).best.kind, 'r');
  assert.equal(at(Array(9).fill(40), ['7h', '2d'], []).best.kind, 'f');
  assert.ok(at(Array(9).fill(10), ['As', 'Qs'], folds(6)).best.all); // BTN 10 BB
  assert.equal(at(Array(6).fill(10), ['Kh', 'Kd'], [...folds(3), ['r', 10], ['f', 0]]).best.kind, 'c');
  // ใกล้ได้เงิน: มือเดียวกัน คิดเป็นชิปแล้วตาม คิดเป็นเงินแล้วทิ้ง
  const spot = [[20, 20, 20, 2], ['Ah', '9d'], [['f', 0], ['f', 0], ['r', 20]]];
  const chip = at(...spot), cash = at(...spot, [50, 30, 20]), ev = (a, k) => a.list.find(x => x.kind === k).val;
  assert.ok(ev(chip, 'c') > ev(chip, 'f')); assert.equal(cash.best.kind, 'f');
});

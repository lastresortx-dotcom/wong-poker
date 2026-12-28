import './env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { bestHand } from '../js/engine.js';
import { River, RIVER, betTree, riverJob, riverCheck, story } from '../js/river.js';

const RANKS = '23456789TJQKA', SUITS = 'shdc', int = c => RANKS.indexOf(c[0]) * 4 + SUITS.indexOf(c[1]), text = c => RANKS[c >> 2] + SUITS[c & 3];
const seeded = (s = 7) => () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };
const hand = (t, w = 1) => { const [a, b] = [int(t.slice(0, 2)), int(t.slice(2))]; return { a: Math.max(a, b), b: Math.min(a, b), w }; };
const run = it => { for (;;) { const r = it.next(); if (r.done) return r.value; } };
const near = (a, b, by, what) => assert.ok(Math.abs(a - b) <= by, `${what}: ${a} ควรราว ${b}`);

test('river: เกมที่รู้คำตอบอยู่แล้ว bet เท่า pot ต้อง bluff ครึ่งหนึ่งของมือดี และโดน call ครึ่งหนึ่ง', () => {
  // คนแรกถือ KKK หรือไพ่ขยะเท่าๆ กัน คนหลังถือ AA เสมอ เหลือชิปเท่า pot พอดี
  const g = new River({ board: ['Ks', '8d', '5h', '3c', '2s'].map(int), pot: 10, stack: 10, hands: [[hand('KhKd'), hand('Tc9c')], [hand('AhAd')]], sizes: [1] });
  for (let i = 0; i < 1500; i++) g.step();
  g.average();
  const { root } = g, n = 2, junk = 0, nuts = 1, facing = root.kids[1];
  assert.deepEqual(root.acts.map(a => a.name + a.to), ['check0', 'bet10']);
  near(root.avg[n + nuts], 1, .01, 'มือดี bet'); near(root.avg[n + junk], .5, .02, 'ไพ่ขยะ bluff'); near(facing.avg[1], .5, .02, 'โดน call');
  assert.ok(g.leak() < .003);
  const v = g.value(root, 0, g.p[1].w);
  near(v[nuts], 15, .15, 'มูลค่ามือดี'); near(v[junk], 0, .1, 'มูลค่าไพ่ขยะ');
});

test('river: ทางลัดนับแพ้ชนะตรงกับไล่เทียบทุกคู่มือด้วยตัวเทียบไพ่ของเกมจริง', () => {
  const s = run(story('tour', seeded(4))), thin = l => l.filter((_, i) => i % 7 === 0);
  s.hands = s.hands.map(thin);
  const g = new River(s), [A, B] = g.p, board = s.board.map(text), score = P => Array.from({ length: P.n }, (_, i) => bestHand([text(P.a[i]), text(P.b[i]), ...board]).score);
  const better = (x, y) => { for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] ?? 0) - (y[i] ?? 0); if (d) return Math.sign(d); } return 0; };
  const sa = score(A).map(x => [].concat(x)), sb = score(B).map(x => [].concat(x)), all = g.versus(0, B.w, new Float64Array(A.n)), lead = g.ahead(0, B.w, new Float64Array(A.n));
  assert.ok(A.n > 20 && B.n > 10);
  for (let i = 0; i < A.n; i++) {
    let t = 0, d = 0;
    for (let j = 0; j < B.n; j++) if (new Set([A.a[i], A.b[i], B.a[j], B.b[j]]).size === 4) { t += B.w[j]; d += B.w[j] * better(sa[i], sb[j]); }
    near(all[i], t, 1e-9, 'น้ำหนัก'); near(lead[i], d, 1e-9, 'ชนะลบแพ้');
  }
});

test('river: ขนาด bet ไม่เกินชิปที่มี และ raise ต้องมากกว่าที่ลงมาเสมอ', () => {
  for (const [pot, stack] of [[13.7, 33.9], [23.1, 29.2], [21.3, 89.6], [20, 6], [5.9, 37.8]]) {
    const { all } = betTree(pot, stack);
    assert.ok(all.length > 3 && all.length < 40);
    for (const d of all) {
      const bets = d.acts.filter(a => a.name === 'bet' || a.name === 'raise').map(a => a.to);
      assert.ok(bets.every((x, i) => x <= stack && x > Math.max(...d.paid) && (!i || x > bets[i - 1])), `${pot} ${stack} ${bets}`);
      assert.ok(d.acts.length <= 4 && d.acts.length === d.kids.length);
    }
  }
});

test('river: โจทย์ครบ ตรวจคำตอบได้ และ EV ของ call ตรงกับโอกาสชนะ', () => {
  const r = seeded(9);
  assert.deepEqual(RIVER, { game: 'tour', kind: 'both' });
  for (const o of [{ game: 'tour', kind: 'act' }, { game: 'cash', kind: 'face' }, { game: 'tour', kind: 'face' }]) {
    const s = run(riverJob(o, r)), used = [...s.cards, ...s.board];
    assert.equal(s.kind, o.kind); assert.equal(s.board.length, 5); assert.equal(new Set(used).size, 7);
    near(s.acts.reduce((t, a) => t + a.freq, 0), 1, 1e-9, 'รวมทุกทาง');
    const got = s.acts.map((_, a) => riverCheck(s, a));
    assert.ok(got.some(x => x.result === 'right') && got.some(x => x.result === 'wrong'));
    for (const x of got) assert.equal(x.result === 'right', x.lost === 0);
    assert.equal(got[got[0].best].result, 'right');
    assert.ok(s.acts.every(a => a.freq < .15 || got[s.acts.indexOf(a)].lost < s.pot * .03), 'ทางที่ GTO เลือกบ่อยต้องไม่ถูกตัดสินว่าพลาดมาก');
    if (o.kind === 'face') {
      const call = s.acts.find(a => a.name === 'call');
      assert.equal(s.acts[0].name, 'fold'); near(s.acts[0].ev, 0, 1e-9, 'fold');
      near(call.ev, s.win * (s.pot + s.owe) - s.owe, 1e-6, 'call'); near(s.need, s.owe / (s.pot + s.owe), 1e-9, 'ราคา');
    } else assert.equal(s.acts[0].name, 'check');
    for (const c of [s.mine, s.theirs]) {
      assert.equal(c.length, 169); near(c.reduce((t, x) => t + (x?.share || 0), 0), 1, 1e-9, 'ตาราง');
      assert.ok(c.every(x => !x || x.fill > 0 && x.fill <= 1 + 1e-9 && Math.abs(x.mix.reduce((a, b) => a + b, 0) - 1) < 1e-9));
    }
    assert.ok(s.mine[s.hand]);
    const beat = s.theirs.reduce((t, x) => t + (x ? x.share * x.mix[0] : 0), 0);
    near(beat, s.win, 1e-6, 'ตารางคู่แข่งกับโอกาสชนะ');
  }
});

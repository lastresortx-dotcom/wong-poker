// ตัวคำนวณ turn: เกมที่รู้คำตอบอยู่แล้ว และไพ่ river ครบทุกใบ
import './env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { bestHand } from '../js/engine.js';
import { Turn } from '../js/turn.js';

const RANKS = '23456789TJQKA', SUITS = 'shdc', int = c => RANKS.indexOf(c[0]) * 4 + SUITS.indexOf(c[1]), text = c => RANKS[c >> 2] + SUITS[c & 3];
const seeded = (s = 7) => () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };
const hand = (t, w = 1) => { const [a, b] = [int(t.slice(0, 2)), int(t.slice(2))]; return { a: Math.max(a, b), b: Math.min(a, b), w }; };
const near = (a, b, by, what) => assert.ok(Math.abs(a - b) <= by, `${what}: ${a} ควรราว ${b}`);
const make = (o, rounds) => {
  const g = new Turn({ rand: seeded(), ...o, board: o.board.split(' ').map(int), hands: o.hands.map(l => l.map(x => hand(...[].concat(x)))) });
  for (const _ of g.deal());
  for (let i = 0; i < rounds; i++) g.step();
  return g.average();
};
const at = (g, me, t) => { const { a, b } = hand(t), P = g.p[me]; return P.a.findIndex((x, i) => x === a && P.b[i] === b); };
const score = x => [].concat(bestHand(x).score), better = (x, y) => { for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] ?? 0) - (y[i] ?? 0); if (d) return Math.sign(d); } return 0; };
const cut = t => [t.slice(0, 2), t.slice(2)];
// ส่วนแบ่งของมือ x เจอมือ y ไล่ไพ่ river ทุกใบด้วยตัวเทียบไพ่ของเกมจริง
const share = (x, y, board) => {
  const used = [...cut(x), ...cut(y), ...board.split(' ')];
  let got = 0, n = 0;
  for (let c = 0; c < 52; c++) if (!used.includes(text(c))) { const full = [...board.split(' '), text(c)]; got += (1 + better(score([...cut(x), ...full]), score([...cut(y), ...full]))) / 2; n++; }
  assert.equal(n, 44);
  return got / n;
};

test('turn: เกมที่รู้คำตอบอยู่แล้ว bet เท่า pot สองรอบ ไพ่ขยะต้อง bluff 5 ต่อมือดี 4 และโดน call ครึ่งหนึ่งทุกรอบ', () => {
  // คนแรกถือ KKKK หรือไพ่ขยะที่ไม่มีทางชนะ คนหลังถือ AA เสมอ ไพ่ river เปลี่ยนอะไรไม่ได้
  const g = make({ board: 'Ks Kd 8h 3c', pot: 10, stack: 40, hands: [['KhKc', '7d6d', '7s6s', '7c6c'], ['AhAd']], sizes: [1], raises: 1, later: [1], laterRaises: 1 }, 1500);
  const { root } = g, bet = root.acts.findIndex(a => a.name === 'bet'), n = g.p[0].n, nuts = at(g, 0, 'KhKc'), junk = ['7d6d', '7s6s', '7c6c'].map(t => root.avg[bet * n + at(g, 0, t)]);
  assert.equal(root.acts[bet].to, 10);
  near(root.avg[bet * n + nuts], 1, .02, 'มือดี bet'); near(junk.reduce((a, b) => a + b), 1.25, .08, 'ไพ่ขยะ bluff'); near(root.kids[bet].avg[1], .5, .04, 'โดน call');
  assert.ok(g.leak() < .01, String(g.leak()));
  const v = g.value(root, 0, g.p[1].w); // 10 + ครึ่งหนึ่งของ 10 + หนึ่งในสี่ของ 30
  near(v[nuts], 22.5, .5, 'มูลค่ามือดี'); near(v[at(g, 0, '7d6d')], 0, .3, 'มูลค่าไพ่ขยะ');
});

test('turn: ไม่มีใคร bet ได้ มูลค่าต้องเท่ากับโอกาสชนะที่ไล่ไพ่ river ทุกใบ', () => {
  const board = 'Ah 9h 4c 2d', mine = ['KhQh', 'AsKd', '9s9c', '5s3s', 'JhTh'], theirs = [['AcQd', 2], ['KhQh', 1], ['4s4h', .5], ['8h7h', 1], ['AsKd', 1]];
  const g = make({ board, pot: 10, stack: 20, hands: [mine, theirs], sizes: [], later: [] }, 3), clash = (x, y) => cut(x).some(c => cut(y).includes(c));
  for (const me of [0, 1]) {
    const v = g.value(g.root, me, g.p[1 - me].w).slice(), all = g.versus(me, g.p[1 - me].w, new Float64Array(9)).slice(), lead = g.ahead(me, g.p[1 - me].w, new Float64Array(9));
    for (const x of me ? theirs.map(y => y[0]) : mine) {
      let w = 0, got = 0;
      for (const y of me ? mine.map(z => [z, 1]) : theirs) if (!clash(x, y[0])) { w += y[1]; got += y[1] * share(x, y[0], board); }
      const i = at(g, me, x);
      near(all[i], w, 1e-9, x + ' น้ำหนัก'); near((all[i] + lead[i]) / 2, got, 1e-9, x + ' โอกาสชนะ'); near(v[i], got * 10, 1e-9, x + ' มูลค่า');
    }
  }
});

test('turn: เจอ all-in มือลุ้นดอกมี 9 ใบ call เมื่อราคาถึงเท่านั้น', () => {
  // K-high ลุ้นดอกหัวใจ เจอ AA: ชนะ 9 จาก 44 ใบ
  const board = 'Qh 8h 5c 2d', eq = 9 / 44;
  near(share('KhJh', 'AsAc', board), eq, 1e-9, 'จำนวนใบ');
  for (const [pot, stack, name] of [[10, 10, 'fold'], [30, 6, 'call']]) { // ต้องชนะ 33% กับ 14%
    const g = make({ board, pot, stack, hands: [['AsAc'], ['KhJh']], line: [stack] }, 300), bet = g.root.real, x = g.look([bet]), call = x.d.acts.findIndex(a => a.name === 'call');
    near(x.evs[0][0], 0, 1e-9, 'fold'); near(x.evs[call][0], eq * (pot + 2 * stack) - stack, 1e-9, 'call');
    near(x.d.avg[x.d.acts.findIndex(a => a.name === name)], 1, .02, name);
  }
});

test('turn: ชิปเหลือเยอะ ลุ้นไพ่ที่ราคายังไม่ถึงก็ call ได้ เพราะได้เงินเพิ่มที่ river', () => {
  // ลุ้นดอกหัวใจกับดอกจิก อย่างละ 9 ใบ เจอ AA: จ่าย 5 ลุ้น 15 ต้องชนะ 25% มีจริง 20%
  // ไพ่ออกหัวใจ คนลุ้นหัวใจ bet เท่า pot (20) อีกมือ bluff ครึ่งหนึ่ง AA จึง call ครึ่งหนึ่ง คนที่ติดได้เฉลี่ย 1.5 เท่าของ pot
  const eq = 9 / 44, deal = stack => { const g = make({ board: 'Qh 8h 5c 2c', pot: 10, stack, hands: [['AsAd'], ['KhJh', 'KcJc']], sizes: [.5], line: [5], raises: 1, later: [1], laterRaises: 1 }, 600); return g.look([g.root.real]); };
  const deep = deal(100), short = deal(5);
  for (const i of [0, 1]) {
    near(deep.evs[1][i], eq * 1.5 * 20 - 5, .15, 'ชิปลึก call ได้กำไร'); near(deep.d.avg[2 + i], 1, .05, 'ชิปลึกต้อง call');
    near(short.evs[1][i], eq * 20 - 5, 1e-9, 'ชิปหมดพอดี call ขาดทุน'); near(short.d.avg[i], 1, .02, 'ชิปหมดพอดีต้อง fold');
  }
});

test('turn: สุ่มไพ่ river ทีละ 6 ใบ ได้คำตอบใกล้กับคิดครบทุกใบทุกรอบ', () => {
  const o = { board: 'Ts 7d 4h 2c', pot: 12, stack: 30, hands: [['AhTh', 'KdTd', '9s8s', 'AsKs', '7h7c', 'QhJh', 'Ac5c', '6d5d'], ['AdTc', 'QsQd', 'Jc9c', '8h8d', 'KhQc', '4s4d', 'Kc7c', '6s6h']] };
  const few = make(o, 200), full = make({ ...o, each: 48 }, 200), worth = g => { const { w } = g.p[0]; return g.value(g.root, 0, g.p[1].w).reduce((t, x, i) => t + (i < w.length ? w[i] * x : 0), 0) / g.norm; };
  assert.ok(few.leak() < .02 && full.leak() < .01, `${few.leak()} ${full.leak()}`);
  near(worth(few), worth(full), 12 * .015, 'มูลค่าของเกมทั้งเกม'); // มูลค่ารวมมีค่าเดียว ส่วน EV รายมือต่างกันได้ตามแผนที่ดีเท่ากัน
});

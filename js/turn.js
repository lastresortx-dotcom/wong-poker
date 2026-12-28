// turn ตัวต่อตัว: คำนวณ GTO ของ turn โดยคิดไพ่ river ครบทั้ง 48 ใบ ต่อยอดจากตัวคำนวณใน river.js
// เป็นการประมาณ เพราะตัวเต็มช้าเกินไปสำหรับมือถือ: ที่ river มี bet ขนาดเดียวและ raise ได้ครั้งเดียว (ตัด raise ออกแล้วการ check ดูแย่เกินจริง) และแต่ละรอบคิดไพ่ river แค่บางใบ เวียนจนครบทุกใบ
import { River, sides } from './river.js';
import { fastScore } from './stats.js';

const RUNS = 44; // มือสองมือไม่ซ้ำกัน เหลือไพ่ river ที่ออกได้ 44 ใบเสมอ
const TURN = [1 / 3, .75], LATER = [.75]; // ขนาด bet ที่ turn (บวกขนาดที่ลงจริง) กับที่ river

// ช่วงมือกว้างช้าเกินไป: เรียงตามแต้มตอนนี้แล้วหยิบห่างเท่าๆ กันตามน้ำหนัก เหลือราว most คู่ น้ำหนักรวมเท่าเดิมโดยเฉลี่ย keep = มือที่ต้องอยู่เสมอ
export function thin(hands, most, board, rand, keep = () => false) {
  if (hands.length <= most) return hands;
  const each = hands.reduce((t, x) => t + x.w, 0) / most, s = new Map(hands.map(x => [x, fastScore([x.a, x.b, ...board])]));
  let at = rand();
  return [...hands].sort((x, y) => s.get(x) - s.get(y)).flatMap(x => {
    if (keep(x) || x.w >= each) return [x];
    at += x.w / each;
    return at >= 1 ? (at--, [{ ...x, w: each }]) : [];
  });
}

export class Turn extends River {
  constructor({ board, hands, pot, stack, sizes = TURN, line, raises = 2, later = LATER, laterRaises = 2, each = 6, rand = Math.random }) {
    super({ p: sides(hands, board), pot, stack, sizes, line, raises });
    Object.assign(this, { board, stack, later, laterRaises, each, rand, cards: [], next: 0 });
    for (let c = 0; c < 52; c++) if (!board.includes(c)) this.cards.push(c);
    this.edge = new Int8Array(this.p[0].n * this.p[1].n); // คนแรกชนะลบแพ้กี่ใบจาก 44 ของแต่ละคู่มือ
    this.runs = []; // ไพ่ river แต่ละใบ: มือที่ยังเป็นไปได้ เรียงตามแต้ม
  }
  // เตรียมไพ่ river ทุกใบ ทำทีละใบ (yield)
  *deal() {
    const [A, B] = this.p, { edge } = this;
    for (const c of this.cards) {
      const all = this.p.map(P => Float64Array.from(P.a, (a, i) => a === c || P.b[i] === c ? NaN : fastScore([a, P.b[i], ...this.board, c])));
      for (let i = 0, k = 0; i < A.n; i++) {
        const s = all[0][i];
        for (let j = 0; j < B.n; j++, k++) edge[k] += (s > all[1][j]) - (s < all[1][j]); // NaN = มือที่มีไพ่ใบนี้ เทียบแล้วได้ 0
      }
      const at = all.map(s => Int32Array.from(s.keys()).filter(i => s[i] === s[i]).sort((x, y) => s[x] - s[y]));
      const back = at.map((l, me) => { const out = new Int32Array(this.p[me].n).fill(-1); l.forEach((i, j) => { out[i] = j; }); return out; });
      const p = at.map((l, me) => {
        const P = this.p[me], pick = x => x.constructor.from(l, i => x[i]);
        return { n: l.length, a: pick(P.a), b: pick(P.b), s: pick(all[me]), w: pick(P.w), same: Int32Array.from(l, i => P.same[i] < 0 ? -1 : back[1 - me][P.same[i]]) };
      });
      this.runs[c] = { at, p }; yield;
    }
    const clash = (i, j) => A.a[i] === B.a[j] || A.a[i] === B.b[j] || A.b[i] === B.a[j] || A.b[i] === B.b[j];
    for (let i = 0, k = 0; i < A.n; i++) for (let j = 0; j < B.n; j++, k++) if (clash(i, j)) edge[k] = 0;
  }
  // all-in แล้ว: เฉลี่ยผลของ river ทุกใบ
  ahead(me, r, out) {
    const { edge } = this, [A, B] = this.p;
    out.fill(0);
    for (let i = 0, k = 0; i < A.n; i++) {
      if (me) { const x = r[i]; if (x) for (let j = 0; j < B.n; j++) out[j] -= x * edge[k + j]; }
      else { let t = 0; for (let j = 0; j < B.n; j++) t += r[j] * edge[k + j]; out[i] = t; }
      k += B.n;
    }
    for (let i = 0; i < this.p[me].n; i++) out[i] /= RUNS;
    return out;
  }
  finish(d, me, theirs, mine, best) {
    if (d.end === 'fold' || d.c[0] >= this.stack) return super.finish(d, me, theirs);
    const v = this.versus(me, theirs, d.v), n = this.p[me].n, l = mine ? this.now : this.cards, part = this.cards.length / l.length / RUNS;
    for (let i = 0; i < n; i++) v[i] *= -d.c[0];
    d.later ??= new Later(this, d.c[0]);
    for (const c of l) {
      const u = d.later.play(this.runs[c], c, me, mine, theirs, best), at = this.runs[c].at[me];
      for (let j = 0; j < at.length; j++) v[at[j]] += part * u[j];
    }
    return v;
  }
  step() {
    const { cards, each, rand } = this, n = cards.length;
    this.now = [];
    while (this.now.length < Math.min(each, n)) { // เวียนไพ่ river จนครบทุกใบ แล้วสับลำดับใหม่
      if (!this.next) for (let i = n - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [cards[i], cards[j]] = [cards[j], cards[i]]; }
      this.now.push(cards[this.next]); this.next = (this.next + 1) % n;
    }
    super.step();
  }
}

// river หลังจบ turn แบบหนึ่ง: ต้นไม้เดียวใช้กับไพ่ทุกใบ แต่แผนของแต่ละใบแยกกัน
class Later extends River {
  constructor(turn, paid) {
    super({ p: turn.p, pot: turn.pot + 2 * paid, stack: turn.stack - paid, sizes: turn.later, raises: turn.laterRaises });
    this.plans = []; this.w = turn.p.map(p => new Float64Array(p.n)); this.m = turn.p.map(p => new Float64Array(p.n));
  }
  play({ at, p }, c, me, mine, theirs, best) {
    const plan = this.plans[c] ??= { t: 0, nodes: this.all.map(d => [0, 1].map(() => new Float64Array(d.kids.length * p[d.who].n))) };
    this.p = p; this.all.forEach((d, i) => { [d.reg, d.sum] = plan.nodes[i]; });
    const r = this.w[1 - me], o = at[1 - me];
    for (let j = 0; j < o.length; j++) r[j] = theirs[o[j]];
    if (!mine) { this.average(); return this.value(this.root, me, r, best); }
    if (!me || !plan.t) plan.t++;
    const m = this.m[me], l = at[me], t = plan.t, x = t ** 1.5;
    for (let j = 0; j < l.length; j++) m[j] = mine[l[j]];
    this.up = x / (x + 1); this.old = (t / (t + 1)) ** 2;
    return this.walk(this.root, me, m, r);
  }
}

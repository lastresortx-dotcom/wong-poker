// ฝึก river ตัวต่อตัว: แต่งเรื่องตั้งแต่ก่อน flop ให้ทั้งคู่มีช่วงมือที่สมเหตุผล แล้วคำนวณ GTO ของ river สดในเครื่อง
// ช่วงมือที่มาถึง river เป็นการประมาณ ส่วนการเล่นที่ river เป็น GTO ของช่วงมือนั้นจริง
import { OPENS, order, range } from './train.js';
import { fastScore } from './stats.js';

const RANKS = '23456789TJQKA', SUITS = 'shdc';
const text = c => RANKS[c >> 2] + SUITS[c & 3];

// ไพ่สองใบทั้ง 1326 คู่ และเป็นมือแบบไหนใน 169 แบบ (เรียงเหมือน HANDS)
export const CA = [], CB = [], KIND = [];
for (let a = 1; a < 52; a++) for (let b = 0; b < a; b++) {
  const hi = 12 - (a >> 2), lo = 12 - (b >> 2); // a ใหญ่กว่าหรือเท่ากันเสมอ
  CA.push(a); CB.push(b); KIND.push((a & 3) === (b & 3) ? hi * 13 + lo : lo * 13 + hi);
}
export const ALL = CA.length;

// ---------- ตัวคำนวณ GTO ----------
// ต้นไม้ของ river: คนที่ 0 พูดก่อน แต่ละจุดเลือก check / bet หรือ fold / call / raise
// วิธี: discounted CFR ทุกคู่ไพ่พร้อมกัน เปิดไพ่เทียบด้วยการไล่ตามแต้มที่เรียงไว้ จึงเร็วพอสำหรับมือถือ

const tidy = n => n >= 10 ? Math.round(n * 2) / 2 : Math.round(n * 10) / 10;
// line = มือจริงที่เล่นไปแล้ว: ยอดรวมที่แต่ละตาลงไปบน river (-1 = fold) ขนาดที่ใช้จริงจะอยู่ในต้นไม้แน่นอน และ d.real บอกว่าเลือกทางไหน
// most = bet กับ raise รวมกันได้กี่ครั้ง (ไม่นับที่เกิดขึ้นจริง)
export function betTree(pot, stack, sizes = [1 / 3, .75, 1.5], line = [], most = 3) {
  const all = [];
  const bets = real => {
    const out = [];
    for (const f of sizes) {
      const to = f * pot >= stack * .75 ? stack : tidy(f * pot);
      if (!out.includes(to)) out.push(to);
      if (to === stack) break;
    }
    return real > 0 ? [...out.filter(to => Math.abs(to / real - 1) > .2), real].sort((a, b) => a - b) : out;
  };
  const end = (kind, c, winner) => ({ end: kind, c, winner });
  // paid = แต่ละคนลงไปแล้วที่ river, raises = bet กับ raise ไปกี่ครั้ง
  const node = (who, paid, raises, line) => {
    const d = { who, paid, acts: [], kids: [], id: all.length }, me = paid[who], other = paid[1 - who], real = line.length ? Math.min(stack, line[0]) : null;
    all.push(d);
    const add = (name, to, kid) => {
      const hit = real != null && (name === 'fold' ? real < 0 : to === real);
      if (hit) d.real = d.acts.length;
      d.acts.push({ name, to, allIn: to === stack }); d.kids.push(kid(hit ? line.slice(1) : []));
    };
    const put = to => who ? [paid[0], to] : [to, paid[1]];
    if (me === other) {
      add('check', me, l => who ? end('show', paid) : node(1, paid, 0, l));
      for (const to of bets(real)) add('bet', to, l => node(1 - who, put(to), 1, l));
    } else {
      add('fold', me, () => end('fold', paid, 1 - who));
      add('call', other, () => end('show', put(other)));
      if (other < stack && (raises < most || real > other)) {
        const want = other * (raises === 1 ? 3 : 2.5), to = want >= stack * .65 ? stack : tidy(want), up = real > other ? [...(raises < most && Math.abs(to / real - 1) > .2 ? [to] : []), real].sort((a, b) => a - b) : [to];
        for (const x of up) add('raise', x, l => node(1 - who, put(x), raises + 1, l));
      }
    }
    return d;
  };
  return { root: node(0, [0, 0], 0, line), all };
}

// ให้ทุกทางมีคนเผลอเลือกบ้างนิดเดียว ไม่งั้นคำตอบหลังทางที่ไม่มีใครเลือกจะไม่ถูกฝึก และบอก EV ของทางนั้นผิด
const SLIP = .002;

// hands = [{ a, b, w }] ของแต่ละคน ไพ่เป็นเลข 0-51 เรียงตามแต้มบนกระดานนี้
export function sides(hands, board) {
  const p = hands.map(list => {
    const l = list.map(x => ({ ...x, s: fastScore([x.a, x.b, ...board]) })).sort((x, y) => x.s - y.s), n = l.length;
    return { n, a: Uint8Array.from(l, x => x.a), b: Uint8Array.from(l, x => x.b), s: Float64Array.from(l, x => x.s), w: Float64Array.from(l, x => x.w), k: l.map(x => x.k) };
  });
  for (const me of [0, 1]) { // มือเดียวกันเป๊ะของอีกฝั่ง ใช้ตอนหักไพ่ซ้ำ
    const at = new Map(), P = p[me], O = p[1 - me];
    for (let j = 0; j < O.n; j++) at.set(O.a[j] * 52 + O.b[j], j);
    P.same = Int32Array.from({ length: P.n }, (_, i) => at.get(P.a[i] * 52 + P.b[i]) ?? -1);
  }
  return p;
}

export class River {
  constructor({ board, pot, stack, hands, sizes, line, raises, p = sides(hands, board) }) {
    this.pot = pot; this.t = 0; this.p = p;
    Object.assign(this, betTree(pot, stack, sizes, line, raises));
    const N = Math.max(p[0].n, p[1].n), prep = d => {
      d.v = new Float64Array(N);
      if (d.end) return;
      const size = d.kids.length * p[d.who].n;
      d.reg = new Float64Array(size); d.sum = new Float64Array(size); d.now = new Float64Array(size);
      d.reach = new Float64Array(N); d.kids.forEach(prep);
    };
    prep(this.root);
    this.card = new Float64Array(52);
    // น้ำหนักรวมของคู่มือที่เป็นไปได้จริง (ไพ่ไม่ซ้ำกัน)
    const u = this.versus(0, this.p[1].w, new Float64Array(N));
    this.norm = this.p[0].w.reduce((t, w, i) => t + w * u[i], 0);
  }

  // น้ำหนักรวมของมือคู่แข่งที่อยู่ร่วมกับมือเราแต่ละมือได้
  versus(me, r, out) {
    const P = this.p[me], O = this.p[1 - me], card = this.card.fill(0);
    let all = 0;
    for (let j = 0; j < O.n; j++) { const x = r[j]; if (x) { all += x; card[O.a[j]] += x; card[O.b[j]] += x; } }
    for (let i = 0; i < P.n; i++) out[i] = all - card[P.a[i]] - card[P.b[i]] + (P.same[i] < 0 ? 0 : r[P.same[i]]);
    return out;
  }
  // น้ำหนักที่เราชนะ ลบที่เราแพ้
  ahead(me, r, out) {
    const P = this.p[me], O = this.p[1 - me], card = this.card;
    let all = 0, j = 0;
    card.fill(0);
    for (let i = 0; i < P.n; i++) {
      for (; j < O.n && O.s[j] < P.s[i]; j++) { const x = r[j]; if (x) { all += x; card[O.a[j]] += x; card[O.b[j]] += x; } }
      out[i] = all - card[P.a[i]] - card[P.b[i]];
    }
    card.fill(0); all = 0; j = O.n - 1;
    for (let i = P.n - 1; i >= 0; i--) {
      for (; j >= 0 && O.s[j] > P.s[i]; j--) { const x = r[j]; if (x) { all += x; card[O.a[j]] += x; card[O.b[j]] += x; } }
      out[i] -= all - card[P.a[i]] - card[P.b[i]];
    }
    return out;
  }
  // mine กับ best ใช้ตอน turn ที่จบรอบแล้วยังต้องเล่น river ต่อ (turn.js)
  finish(d, me, theirs, mine, best) {
    const n = this.p[me].n, v = d.v;
    if (d.end === 'fold') {
      const gain = d.winner === me ? this.pot + d.c[1 - me] : -d.c[me];
      this.versus(me, theirs, v);
      for (let i = 0; i < n; i++) v[i] *= gain;
      return v;
    }
    const half = this.pot / 2, swing = half + d.c[0], all = this.versus(me, theirs, this.tmp ??= new Float64Array(d.v.length));
    this.ahead(me, theirs, v);
    for (let i = 0; i < n; i++) v[i] = half * all[i] + swing * v[i];
    return v;
  }

  // แผนตอนนี้จาก regret
  plan(d) {
    const N = this.p[d.who].n, A = d.kids.length, { reg, now } = d;
    for (let i = 0; i < N; i++) {
      let t = 0;
      for (let k = i; k < A * N; k += N) if (reg[k] > 0) t += reg[k];
      for (let k = i; k < A * N; k += N) now[k] = t > 0 ? (reg[k] > 0 ? reg[k] / t : 0) : 1 / A;
    }
  }
  walk(d, me, mine, theirs) {
    if (d.end) return this.finish(d, me, theirs, mine);
    const N = this.p[d.who].n, n = this.p[me].n, A = d.kids.length, { now, reg, sum, v, reach } = d;
    this.plan(d); v.fill(0);
    if (d.who !== me) {
      for (let a = 0; a < A; a++) {
        let any = 0;
        for (let i = 0; i < N; i++) any += reach[i] = theirs[i] * (now[a * N + i] + SLIP);
        if (!any) { d.kids[a].v.fill(0); continue; }
        const u = this.walk(d.kids[a], me, mine, reach);
        for (let i = 0; i < n; i++) v[i] += u[i];
      }
      return v;
    }
    for (let a = 0; a < A; a++) {
      for (let i = 0; i < N; i++) reach[i] = mine[i] * now[a * N + i];
      const u = this.walk(d.kids[a], me, reach, theirs);
      for (let i = 0; i < n; i++) v[i] += now[a * N + i] * u[i];
    }
    const { up, old } = this;
    for (let a = 0; a < A; a++) {
      const u = d.kids[a].v;
      for (let i = 0, k = a * N; i < N; i++, k++) {
        const r = reg[k] + u[i] - v[i];
        reg[k] = r > 0 ? r * up : r * .5;
        sum[k] = sum[k] * old + mine[i] * now[k];
      }
    }
    return v;
  }
  step() {
    const t = ++this.t, x = t * Math.sqrt(t), y = t / (t + 1);
    this.up = x / (x + 1); this.old = y * y;
    for (const me of [0, 1]) this.walk(this.root, me, this.p[me].w, this.p[1 - me].w);
  }

  // แผนเฉลี่ย = คำตอบ
  average() {
    for (const d of this.all) {
      const N = this.p[d.who].n, A = d.kids.length;
      d.avg ??= new Float64Array(d.now.length);
      for (let i = 0; i < N; i++) {
        let t = 0;
        for (let a = 0; a < A; a++) t += d.sum[a * N + i];
        for (let a = 0; a < A; a++) d.avg[a * N + i] = t > 0 ? d.sum[a * N + i] / t : 1 / A;
      }
    }
    return this;
  }
  keep() { this.average(); for (const d of this.all) d.old = d.avg.slice(); }
  swap() { for (const d of this.all) [d.avg, d.old] = [d.old, d.avg]; }
  // เล่นมาตาม route แล้วอยู่จุดไหน และแต่ละมือของทั้งคู่เหลือน้ำหนักเท่าไร
  reach(route) {
    const w = this.p.map(p => p.w);
    let d = this.root;
    for (const a of route) { const { who, avg } = d, N = this.p[who].n; w[who] = w[who].map((x, i) => x * avg[a * N + i]); d = d.kids[a]; }
    return { d, w };
  }
  // ถึงตาคนที่ route พาไป: น้ำหนักของแต่ละมือที่เล่นมาถึงตรงนี้ และ EV ของแต่ละทางเทียบกับทิ้งไพ่ตอนนี้ (ถ้าเล่นต่อดีที่สุด)
  look(route) {
    const { d, w } = this.reach(route), me = d.who, n = this.p[me].n, all = this.versus(me, w[1 - me], new Float64Array(n));
    const evs = d.kids.map(kid => { const v = this.value(kid, me, w[1 - me], true); return Array.from({ length: n }, (_, i) => all[i] > 0 ? v[i] / all[i] + d.paid[me] : 0); });
    return { d, me, mine: w[me], theirs: w[1 - me], all, evs };
  }
  // มูลค่าของแต่ละมือเมื่ออีกฝั่งเล่นตามแผนเฉลี่ย best = เราเลือกทางที่ดีที่สุดทุกมือ ไม่งั้นเล่นตามแผนเช่นกัน
  value(d, me, theirs, best = false) {
    if (d.end) return this.finish(d, me, theirs, null, best);
    const N = this.p[d.who].n, n = this.p[me].n, A = d.kids.length, v = d.v, mine = d.who === me;
    v.fill(mine && best ? -Infinity : 0);
    for (let a = 0; a < A; a++) {
      let r = theirs;
      if (!mine) { r = d.reach; for (let i = 0; i < N; i++) r[i] = theirs[i] * d.avg[a * N + i]; }
      const u = this.value(d.kids[a], me, r, best);
      for (let i = 0; i < n; i++) v[i] = !mine ? v[i] + u[i] : best ? Math.max(v[i], u[i]) : v[i] + d.avg[a * N + i] * u[i];
    }
    return v;
  }
  // ยังโดนเอาเปรียบได้อีกกี่ส่วนของ pot (0 = GTO เป๊ะ)
  leak() {
    let t = 0;
    for (const me of [0, 1]) { const v = this.value(this.root, me, this.p[1 - me].w, true), { w, n } = this.p[me]; for (let i = 0; i < n; i++) t += w[i] * v[i]; }
    return (t / this.norm - this.pot) / 2 / this.pot;
  }
}

// ---------- เรื่องก่อนถึง river ----------

// BB call คนที่ raise มา [call เสมอ, บางครั้ง] มือที่ควร re-raise ไม่อยู่ในนี้ เป็นตารางแนวทางเหมือนตารางเปิดไพ่
const CALL = {
  cash: {
    early: ['JJ-22 AQs-ATs A5s-A2s KTs+ QTs+ J9s+ T9s 98s 87s 76s 65s AQo KQo', 'QQ AKo A9s-A6s K9s Q9s T8s 97s 86s 54s AJo'],
    late: ['TT-22 AJs-A2s KJs-K7s QJs-Q8s J8s+ T8s+ 97s+ 86s+ 75s+ 65s 54s AJo-ATo KJo+ QJo', 'JJ AQs AQo KQs K6s-K4s 64s 53s A9o KTo QTo JTo'],
    btn: ['99-22 ATs-A2s KTs-K2s QTs-Q5s J7s+ T7s+ 96s+ 85s+ 75s+ 64s+ 54s 43s AJo-A7o KJo-K9o QTo+ J9o+ T9o 98o', 'TT AJs KJs QJs Q4s-Q2s J6s-J4s T6s 95s 84s 74s 53s A6o-A2o K8o Q9o 87o'],
  },
  tour: {
    early: ['JJ-22 AQs-A2s K7s+ Q8s+ J8s+ T8s+ 97s+ 86s+ 75s+ 64s+ 54s 43s AQo-ATo KTo+ QTo+ JTo', 'QQ AKo K6s-K2s Q7s-Q5s J7s T7s 96s 53s A9o-A8o K9o T9o 98o'],
    late: ['99-22 AJs-A2s KJs-K2s QJs-Q4s J6s+ T6s+ 95s+ 85s+ 74s+ 63s+ 53s+ 43s AJo-A5o KJo-K9o Q9o+ J9o+ T9o 98o', 'TT AQs AQo KQs KQo Q3s-Q2s J5s-J3s 84s A4o-A2o K8o T8o 87o'],
    btn: ['88-22 ATs-A2s KTs-K2s QTs-Q2s J4s+ T5s+ 95s+ 85s+ 74s+ 63s+ 53s+ 43s ATo-A2o KTo-K6o QJo-Q8o J8o+ T8o+ 97o+ 87o 76o', '99 AJs KJs QJs AJo KJo J3s-J2s T4s-T3s 94s 84s 73s 62s 52s K5o-K2o Q7o-Q5o J7o T7o 86o 65o'],
  },
};
export const BBCALL = Object.fromEntries(Object.entries(CALL).map(([g, t]) => [g, Object.fromEntries(Object.entries(t).map(([k, [a, b]]) => [k, [range(a), range(b)]]))]));
const FROM = [8, 7, 5, 4, 3, 3, 2, 2, 2]; // จำนวนคนข้างหลังของคนเปิด ตำแหน่งท้ายเจอบ่อยกว่า
const GAME = { cash: { stack: 100, open: 2.5, dead: .5 }, tour: { stack: 40, open: 2.2, dead: 1.5 } }; // dead = small blind กับ ante

// กว่าจะถึง river แต่ละคนทิ้งมือไปบ้างแล้ว: ให้ทุกมือที่ถือได้เล่นอย่างที่คนเล่นเป็นจะเล่น แล้วเหลือไว้ตามสัดส่วน
// q = มือนี้แข็งแค่ไหนเทียบกับมืออื่นของตัวเอง (0-1), hit = โอกาสที่ไพ่ใบหลังทำให้กลายเป็นมือใหญ่
const rise = (x, at, soft) => 1 / (1 + exp((at - x) / soft));
// Math.exp และ ** ของแต่ละเบราว์เซอร์ปัดเศษทศนิยมตัวท้ายไม่เหมือนกัน แล้วบานปลายจนได้คนละโจทย์ โจทย์ประจำวันต้องเหมือนกันทุกเครื่อง ไฟล์นี้จึงใช้แค่บวก ลบ คูณ หาร และ sqrt
export function exp(x) {
  const r = x / 1024;
  let y = 1;
  for (let i = 8; i > 0; i--) y = 1 + y * r / i;
  for (let i = 0; i < 10; i++) y *= y;
  return y;
}
export const PLAY = {
  small: (q, hit) => Math.min(.9, .45 + .42 * rise(q, .7, .04) + (q < .6 ? .6 * hit : 0)),
  big: (q, hit) => Math.min(.86, .14 + .72 * rise(q, .66, .06) + (q < .6 ? 2.4 * hit : 0)),
  callSmall: (q, hit) => Math.max(rise(q, .36, .04), rise(hit, .14, .02)) * (1 - .4 * rise(q, .93, .015)),
  callBig: (q, hit) => Math.max(rise(q, .48, .04), rise(hit, .13, .02)) * (1 - .4 * rise(q, .93, .015)),
};
// flop กับ turn เล่นมายังไง: BB = 0 พูดก่อน, คนเปิด = 1
export const LINES = {
  one: { flop: 'open', turn: null }, two: { flop: 'open', turn: 'open' }, probe: { flop: null, turn: 'bb' }, none: { flop: null, turn: null },
};

export function* narrow(w, board, act, rand) {
  // ไพ่ใบหลังสุ่มมาบางส่วนพอ แค่ใช้จัดลำดับมือ
  const need = 5 - board.length, live = [], used = new Set(board);
  for (let i = 0; i < ALL; i++) if ((w[0][i] || w[1][i]) && !used.has(CA[i]) && !used.has(CB[i])) live.push(i); else w[0][i] = w[1][i] = 0;
  const eq = [new Float64Array(ALL), new Float64Array(ALL)], hit = [new Float64Array(ALL), new Float64Array(ALL)], seen = new Float64Array(ALL);
  const runs = need === 2 ? 32 : 24, deck = Array.from({ length: 52 }, (_, c) => c).filter(c => !used.has(c)), keys = new Float64Array(live.length);
  for (let t = 0; t < runs; t++) {
    for (let i = 0; i < need; i++) { const j = i + Math.floor(rand() * (deck.length - i)); [deck[i], deck[j]] = [deck[j], deck[i]]; }
    const add = deck.slice(0, need), full = [...board, ...add];
    let n = 0;
    for (const i of live) if (!add.includes(CA[i]) && !add.includes(CB[i])) keys[n++] = fastScore([CA[i], CB[i], ...full]) * 2048 + i;
    const l = keys.subarray(0, n).sort(), all = [0, 0], low = [0, 0];
    for (const k of l) { const i = k % 2048; all[0] += w[0][i]; all[1] += w[1][i]; }
    for (let i = 0; i < n;) {
      const s = Math.floor(l[i] / 2048), tie = [0, 0];
      let j = i;
      for (; j < n && Math.floor(l[j] / 2048) === s; j++) { const x = l[j] % 2048; tie[0] += w[0][x]; tie[1] += w[1][x]; }
      for (const me of [0, 1]) {
        const share = (low[1 - me] + tie[1 - me] / 2) / (all[1 - me] || 1);
        for (let k = i; k < j; k++) { const x = l[k] % 2048; eq[me][x] += share; if (share > .87) hit[me][x]++; if (!me) seen[x]++; }
      }
      low[0] += tie[0]; low[1] += tie[1]; i = j;
    }
    if (t % 4 === 3) yield;
  }
  for (const me of [0, 1]) {
    const f = act[me];
    if (!f) continue;
    const l = live.filter(i => w[me][i]).sort((a, b) => eq[me][a] / seen[a] - eq[me][b] / seen[b]), all = l.reduce((t, i) => t + w[me][i], 0);
    let low = 0;
    for (const i of l) { const x = w[me][i]; w[me][i] = x * f((low + x / 2) / all, hit[me][i] / (seen[i] || 1)); low += x; }
  }
}
export const not = f => (q, hit) => 1 - f(q, hit);

export const RIVER = { game: 'tour', kind: 'both' };
export const ROUNDS = 350, CHECK = 200; // จดคำตอบไว้ที่รอบ CHECK แล้วคิดต่อ มือที่คำตอบยังขยับไม่เอามาถาม

// โจทย์หนึ่งข้อ ทำงานทีละนิด (yield) หน้าจอจะได้ไม่ค้าง
export function* riverJob(opts = RIVER, rand = Math.random) {
  for (;;) {
    const s = yield* story(opts.game, rand), game = new River(s);
    for (let i = 1; i <= ROUNDS; i++) {
      game.step(); yield;
      if (i === CHECK) game.keep();
    }
    const spot = ask(s, game.average(), opts.kind, rand);
    if (spot) return spot;
  }
}

export function* story(kind, rand) {
  const pick = l => l[Math.floor(rand() * l.length)], g = GAME[kind], behind = pick(FROM.filter(k => OPENS[kind][k]));
  const line = pick(['one', 'one', 'two', 'two', 'two', 'probe', 'probe', 'none']), { flop, turn } = LINES[line];
  const deck = Array.from({ length: 52 }, (_, c) => c);
  for (let i = 0; i < 5; i++) { const j = i + Math.floor(rand() * (52 - i)); [deck[i], deck[j]] = [deck[j], deck[i]]; }
  const board = deck.slice(0, 5), [sure, some] = BBCALL[kind][behind > 4 ? 'early' : behind > 2 ? 'late' : 'btn'], open = OPENS[kind][behind];
  const w = [Float64Array.from(KIND, k => sure.has(k) ? 1 : some.has(k) ? .5 : 0), Float64Array.from(KIND, k => ({ play: 1, edge: .5, fold: 0 })[open[k]])];
  let pot = 2 * g.open + g.dead, stack = g.stack - g.open;
  const steps = [{ name: 'pre', to: g.open }];
  const street = (name, by, share) => {
    const bet = by ? tidy(pot * share) : 0;
    steps.push({ name, by, bet });
    pot += 2 * bet; stack -= bet;
  };
  yield* narrow(w, board.slice(0, 3), flop ? [PLAY.callSmall, PLAY.small] : [null, not(PLAY.small)], rand);
  street('flop', flop, 1 / 3);
  yield* narrow(w, board.slice(0, 4), turn === 'open' ? [PLAY.callBig, PLAY.big] : turn === 'bb' ? [PLAY.big, PLAY.callBig] : [line === 'none' ? not(PLAY.big) : null, not(PLAY.big)], rand);
  street('turn', turn, 2 / 3);
  const used = new Set(board), hands = w.map(x => {
    const top = Math.max(...x), out = [];
    for (let i = 0; i < ALL; i++) if (x[i] > top * .04 && !used.has(CA[i]) && !used.has(CB[i])) out.push({ a: CA[i], b: CB[i], w: x[i], k: KIND[i] });
    return out;
  });
  pot = Math.round(pot * 10) / 10; stack = Math.round(stack * 10) / 10;
  return { board, pot, stack, hands, line, steps, opener: order(9)[8 - behind], game: kind };
}

// จุดที่ถึงตาเรา: พูดก่อน (หรืออีกฝั่ง check มา) กับโดน bet / raise
function ask(s, g, kind, rand) {
  const tries = [], go = (d, w, route) => { // w = น้ำหนักของแต่ละมือของทั้งคู่ที่เล่นมาถึงตรงนี้
    if (d.end) return;
    const N = g.p[d.who].n, all = g.versus(d.who, w[1 - d.who], new Float64Array(N)), p = w[d.who].reduce((t, x, i) => t + x * all[i], 0) / g.norm;
    if (p < .004) return;
    tries.push({ route, p, kind: d.paid[0] === d.paid[1] ? 'act' : 'face' });
    if (route.length < 3) d.kids.forEach((kid, a) => go(kid, w.map((l, who) => who === d.who ? l.map((x, i) => x * d.avg[a * N + i]) : l), [...route, a])); // ลึกกว่านี้เจอน้อยมาก
  };
  go(g.root, g.p.map(p => p.w), []);
  const want = kind === 'both' ? (rand() < .5 ? 'act' : 'face') : kind, fit = tries.filter(t => t.kind === want);
  if (!fit.length) return null;
  let r = rand() * fit.reduce((t, x) => t + x.p, 0);
  const at = fit.find(x => (r -= x.p) < 0) || fit[0], { d, me, mine, theirs, all, evs } = g.look(at.route), P = g.p[me], A = d.kids.length;
  g.swap(); const before = g.look(at.route); g.swap();
  const path = at.route.map((a, i) => { let x = g.root; for (const b of at.route.slice(0, i)) x = x.kids[b]; return { ...x.acts[a], me: x.who === me }; });
  const pot = Math.round((s.pot + d.paid[0] + d.paid[1]) * 10) / 10, near = pot * NEAR;
  // เลือกมือ: ทุกข้อต้องมีทางที่ผิดชัด ครึ่งหนึ่งเอามือที่ตัดสินใจยาก
  const hard = rand() < .5, weight = Array.from({ length: P.n }, (_, i) => {
    if (!(mine[i] > 0) || !(all[i] > 0) || !(before.all[i] > 0)) return 0;
    const l = evs.map(e => e[i]), top = Math.max(...l), was = before.evs.map(e => e[i]), high = Math.max(...was), miss = l.map(x => top - x).filter(x => x > near);
    if (l.some(x => top - x > near * .6 && top - x < near * 1.6)) return 0; // คาบเส้นพอดี ไม่เอามาถาม
    if (l.some((x, a) => (top - x <= near) !== (high - was[a] <= near) || Math.abs(top - x - high + was[a]) > near * 2)) return 0; // คำตอบยังไม่นิ่ง
    return miss.length && Math.max(...miss) > near * 2.5 ? mine[i] * all[i] * (hard ? 1 / (.05 + Math.min(...miss) / pot) : 1) * (top - l[0] > near ? 2 : 1) : 0; // มือที่ check หรือ fold แล้วพลาด ออกบ่อยขึ้น ไม่งั้นกดแบบเดิมตลอดก็ถูกเกือบหมด
  });
  const total = weight.reduce((t, x) => t + x, 0);
  if (!total) return null;
  r = rand() * total;
  let i = weight.findIndex(x => (r -= x) < 0);
  if (i < 0) i = weight.findIndex(x => x > 0);

  const chance = (r, all) => { const l = g.ahead(me, r, new Float64Array(P.n))[i]; return (1 + l / all) / 2; };
  const acts = d.acts.map((x, a) => {
    const out = { ...x, ev: evs[a][i], freq: d.avg[a * P.n + i] }, kid = d.kids[a];
    if (x.name === 'bet' || x.name === 'raise') { // ถ้าลงไป: เขาทิ้งบ่อยแค่ไหน และถ้าเขาตาม เราชนะเท่าไร
      const tmp = new Float64Array(P.n), stay = theirs.map((x, j) => x * (1 - kid.avg[j])), left = g.versus(me, stay, tmp)[i];
      out.folds = 1 - left / all[i]; out.wins = left > 1e-9 ? chance(stay, left) : null;
      out.share = (x.to - d.paid[1 - me]) / (s.pot + 2 * d.paid[1 - me]);
    }
    return out;
  });
  // ตาราง 13x13: มือแบบนั้นมาถึงตรงนี้เท่าไร (เต็ม 1) เป็นกี่ส่วนของทุกมือ และแบ่งเป็นอะไรบ้าง part(j) = สัดส่วนของคู่ไพ่ที่ j
  const chart = (p, r, parts, part) => {
    const O = g.p[p], sum = new Float64Array(169), n = new Float64Array(169), mix = Array.from({ length: 169 }, () => new Float64Array(parts));
    let all = 0, most = 0;
    for (let j = 0; j < O.n; j++) {
      const k = O.k[j], x = p === me || free(j) ? r[j] : 0;
      all += x; sum[k] += x; n[k]++;
      for (let a = 0; a < parts; a++) mix[k][a] += x * part(a, j);
    }
    for (let k = 0; k < 169; k++) if (n[k]) most = Math.max(most, sum[k] / n[k]);
    return Array.from(sum, (x, k) => x > 0 ? { fill: x / n[k] / most, share: x / all, mix: Array.from(mix[k], y => y / x) } : null);
  };
  const O = g.p[1 - me], mineCards = [P.a[i], P.b[i]], free = j => !mineCards.includes(O.a[j]) && !mineCards.includes(O.b[j]);
  const owe = d.paid[1 - me] - d.paid[me];
  return {
    drill: 'river', kind: at.kind, me, game: s.game, line: s.line, steps: s.steps, opener: s.opener, path, route: at.route,
    cards: [P.a[i], P.b[i]].map(text), board: s.board.map(text), pot, stack: s.stack, paid: d.paid, owe,
    win: chance(theirs, all[i]), need: owe ? owe / (pot + owe) : 0, acts, near,
    hand: P.k[i], mine: chart(me, mine, A, (a, j) => d.avg[a * P.n + j]),
    theirs: chart(1 - me, theirs, 2, (a, j) => O.s[j] === P.s[i] ? .5 : +(O.s[j] < P.s[i] === !a)),
  };
}

const NEAR = .015; // ต่างจากทางที่ดีที่สุดไม่ถึงเท่านี้ของ pot ถือว่าดีเท่ากัน
export function riverCheck(spot, a) {
  const top = Math.max(...spot.acts.map(x => x.ev)), lost = top - spot.acts[a].ev, fine = spot.acts.map(x => top - x.ev <= spot.near);
  const best = spot.acts.reduce((b, x, i) => fine[i] && (b < 0 || x.freq > spot.acts[b].freq) ? i : b, -1); // ดีเท่ากันหลายทาง ยกทางที่ GTO เลือกบ่อยสุด
  return { result: fine[a] ? 'right' : 'wrong', best, fine, lost: fine[a] ? 0 : lost, chose: a };
}

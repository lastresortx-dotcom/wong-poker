// ตัวแนะนำ: ลองเล่นมือนี้ต่อหลายพันแบบกับไพ่ที่บอทน่าจะถือ แล้วเทียบว่าทางไหนได้มากสุด ทั้งชิปและเงินรางวัล (ICM)
// รู้เท่าที่คนเล่นเห็น: ไพ่ตัวเอง ไพ่กลาง สิ่งที่แต่ละคนทำ และสไตล์ที่เขียนไว้ใต้ชื่อ ไม่ดูไพ่ของบอท
import { ALL, CA, CB } from '../js/river.js';
import { Money } from '../js/icm.js';
import { canRaise, copy, foesOf, idOf, mix, nextStreet, over, owe, pick, play, potOf, settle, sizes, strength, STYLES, winOf } from './sim.js';

const sum = l => l.reduce((a, b) => a + b, 0), clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export function seeded(seed) {
  return () => { seed = seed + 0x6d2b79f5 | 0; let x = Math.imul(seed ^ seed >>> 15, 1 | seed); x = x + Math.imul(x ^ x >>> 7, 61 | x) ^ x; return ((x ^ x >>> 14) >>> 0) / 2 ** 32; };
}

// ---------- ไพ่ที่แต่ละคนน่าจะถือ ----------
export const fresh = n => Array.from({ length: n }, () => new Float32Array(ALL).fill(1));
// เขาทำอย่างที่ a (ลำดับใน mix) ก่อนเรียก play: มือไหนทำแบบนี้บ่อย น้ำหนักเพิ่ม
export function learn(w, s, i, a, T, sty) {
  const l = w[i]; let top = 0;
  for (let k = 0; k < ALL; k++) if (l[k]) { l[k] = T && T.q[k] < 0 ? 0 : l[k] * (.01 + .99 * mix(s, i, k, T, sty)[a]); if (l[k] > top) top = l[k]; }
  if (top) for (let k = 0; k < ALL; k++) l[k] /= top;
}

// ---------- ทางเลือกของเรา ----------
export function choices(s, i) {
  const call = owe(s, i), all = s.bet[i] + s.stack[i], pot = potOf(s), list = [], low = s.top + s.minR, { bb } = s;
  if (call) list.push({ kind: 'f', to: 0 });
  list.push({ kind: call ? 'c' : 'x', to: 0 });
  if (!canRaise(s, i)) return list;
  const r = x => Math.round(Math.round(x / bb * 10) * bb / 10), want = s.street ? s.top ? [s.top + .6 * (pot + call), s.top + (pot + call)] : [pot * .33, pot * .66, pot] : !s.raises ? [sizes(s, i)[0] ?? 2 * bb, 3 * bb + s.calls * bb + (i === 1 && s.n > 2 || !call ? bb : 0)] : [sizes(s, i)[0] ?? 0];
  let last = 0;
  for (let x of want) { x = Math.max(low, r(x)); if (x < all * .7 && x > last * 1.15) { list.push({ kind: 'r', to: x, part: s.street ? (x - s.top) / (pot + call) : 0 }); last = x; } }
  const most = Math.min(all, Math.max(...s.stack.map((x, k) => k !== i && !s.fold[k] ? x + s.bet[k] : 0)));
  if (most <= (s.street ? 1.25 * (pot + call) + s.top : 45 * bb) || list.length < (call ? 3 : 2)) list.push({ kind: 'r', to: all, all: true });
  return list;
}

// start = ชิปของทุกคนตอนเริ่มมือ, prizes = เงินรางวัลของอันดับที่ยังเหลือ
export const moneyFor = (start, prizes, bb) => start.length < 3 ? null : new Money({ start, prizes, bb });
export const taxes = (m, n) => m && Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, k) => i === k ? 0 : clamp(m.tax(i, k), 0, .25)));

// หลังจากตานี้เราจะเล่นต่อยังไง ลองสองแบบแล้วใช้แบบที่ได้มากกว่า ไม่งั้นทางที่ต้องเล่นต่ออีกหลายตาจะดูแย่เกินจริงเพราะตามไปจนสุด
const AFTER = [STYLES.solid, { loose: -2, aggro: .7 }];
// s = สภาพโต๊ะตอนถึงตาเรา, me, hole/board = เลขไพ่, w = น้ำหนักไพ่ของแต่ละคน, styles = สไตล์ของแต่ละคน
export function advise({ s, me, hole, board, w, styles, start, prizes, ms = 900, most = 6000, least = 900, seed = 1 }) {
  const t0 = Date.now(), m = moneyFor(start, prizes, s.bb), list = choices(s, me), n = list.length, mine = idOf(...hole), rand = seeded(seed), now = s.stack[me];
  const foes = []; for (let k = 0; k < s.n; k++) if (k !== me && !s.fold[k]) foes.push(k);
  const used0 = new Uint8Array(52); for (const c of [...hole, ...board]) used0[c] = 1;
  const pools = foes.map(k => { const ids = [], cum = []; let t = 0; for (let j = 0; j < ALL; j++) if (w[k][j] > 0 && !used0[CA[j]] && !used0[CB[j]]) { t += w[k][j]; ids.push(j); cum.push(t); } return { k, ids, cum, t }; });
  const Tnow = board.length ? strength(board) : null, each = board.length === 5 ? 400 : board.length ? 14 : 10;
  const plans = list.flatMap((x, a) => (x.kind === 'f' || x.all ? [0] : [0, 1]).map(way => ({ a, way, chip: 0, cash: 0, won: 0, shown: 0, beat: 0, vals: [], t: 0 })));
  const mean = p => p.vals.length ? p.t / p.vals.length : 0, lead = () => list.map((_, a) => plans.filter(p => p.a === a).reduce((b, p) => mean(p) > mean(b) ? p : b));
  const inPot = foes.filter(k => s.street || s.stack[k] === 0 || s.acted[k] && s.bet[k] > 0);
  let runs = 0, eq = 0, eqN = 0;
  const held = Array(s.n).fill(-1), used = new Uint8Array(52);
  held[me] = mine;
  outer: while (runs < most) {
    used.set(used0);
    const full = board.slice(), T = [null, null, null, null];
    while (full.length < 5) { const c = Math.floor(rand() * 52); if (!used[c]) { used[c] = 1; full.push(c); } }
    for (let st = 1; st < 4; st++) T[st] = st === s.street ? Tnow : st > s.street ? strength(full.slice(0, st + 2)) : null;
    const keep = used.slice();
    for (let e = 0; e < each; e++) {
      used.set(keep);
      let ok = true;
      const shift = Math.floor(rand() * pools.length);
      for (let z = 0; z < pools.length && ok; z++) {
        const { k, ids, cum, t } = pools[(z + shift) % pools.length];
        ok = false;
        for (let tries = 0; tries < 12 && !ok && ids.length; tries++) {
          const r = rand() * t; let a = 0, b = ids.length - 1;
          while (a < b) { const x = (a + b) >> 1; if (cum[x] > r) b = x; else a = x + 1; }
          const j = ids[a];
          if (!used[CA[j]] && !used[CB[j]]) { used[CA[j]] = used[CB[j]] = 1; held[k] = j; ok = true; }
        }
      }
      if (!ok) { if (Date.now() - t0 > ms * 3) break outer; continue; }
      if (inPot.length) { const P = T[3].pts, mn = P[mine]; let x = 1, tie = 1; for (const k of inPot) { if (P[held[k]] > mn) { x = 0; break; } if (P[held[k]] === mn) tie++; } eq += x / tie; eqN++; }
      const dice = Math.floor(rand() * 2 ** 31);
      for (const plan of plans) {
        const { a } = plan, me2 = AFTER[plan.way];
        const g = copy(s), u = seeded(dice);
        play(g, list[a].kind, list[a].to);
        for (;;) {
          while (g.turn >= 0) { const i = g.turn, p = pick(g, i, mix(g, i, held[i], T[g.street], i === me ? me2 : styles[i]), u()); play(g, p[0], p[1]); }
          if (over(g) || g.street === 3) break;
          nextStreet(g);
        }
        const P = T[3].pts, end = settle(g, i => P[held[i]]), d = (end[me] - now) / s.bb;
        plan.chip += d;
        if (!g.fold[me]) { const sd = foesOf(g, me) > 0, win = end[me] > g.stack[me] + 1e-6 && (!sd || end[me] - g.stack[me] >= g.tot[me]); if (win) plan.won++; if (sd) { plan.shown++; if (win) plan.beat++; } }
        const v = m ? m.value(end.map(x => Math.round(x)))[me] : d;
        const x = m ? v / m.unit : v; plan.cash += v; plan.t += x; plan.vals.push(x);
      }
      runs++;
    }
    if (m && m.known.size > 20000) m.known.clear();
    const dt = Date.now() - t0;
    if (dt > ms * 2 || runs >= least && dt > ms) break;
    if (runs >= least && n > 1) { // ต่างกันชัดแล้วหยุดได้
      const L = lead(), a = L.map(mean), i = a.indexOf(Math.max(...a)); let clear = true;
      for (let k = 0; k < n; k++) if (k !== i && a[i] - a[k] < 3 * gapErr(L[i].vals, L[k].vals)) clear = false;
      if (clear && dt > ms / 3) break;
    }
  }
  // ทางที่ต่างกันไม่ถึงความคลาดเคลื่อน ให้เลือกตามตารางมาตรฐาน
  const prior = [...mix(s, me, mine, Tnow, STYLES.solid)], z = sizes(s, me), weight = list.map(x => x.kind === 'f' ? prior[0] : x.kind !== 'r' ? prior[1] : x.all ? prior[4] : Math.max(Math.abs(x.to - (z[0] ?? 1e9)) < s.bb * .5 + .2 * x.to ? prior[2] : 0, Math.abs(x.to - (z[1] ?? 1e9)) < .2 * x.to ? prior[3] : 0));
  // ก่อน flop จะ raise ก็ต่อเมื่อตารางมาตรฐานก็ raise มือนี้ บอทบางตัวหมอบง่าย ถ้าดู EV อย่างเดียวจะสอนให้ raise ไพ่ขยะ ซึ่งใช้กับคนจริงไม่ได้
  const raises = prior[2] + prior[3] + prior[4], short = Math.min(s.stack[me] + s.bet[me], Math.max(...foes.map(k => s.stack[k] + s.bet[k]))) <= 20 * s.bb, smallBlind = s.n === 2 ? 0 : 1;
  const fits = list.map(x => !!s.street || (x.kind === 'r' ? raises >= .05 && (!x.all || short || prior[4] >= .05 || list.every(y => y.kind !== 'r' || y.all)) : x.kind !== 'c' || s.raises > 0 || me === smallBlind && !short || prior[1] >= .05));
  const L = lead(), vals = L.map(p => p.vals), avg = L.map(mean), base = list[0].kind === 'f' ? 0 : -1, top = avg.reduce((b, x, k) => fits[k] && (b < 0 || x > avg[b]) ? k : b, -1);
  // หลัง flop เผื่อมากกว่า เพราะการเล่นรอบต่อไปเป็นแบบย่อ โดยเฉพาะการตามที่ยังมีรอบต่อไป ซึ่งคิดได้ต่ำกว่าจริง
  const room = x => (!s.street ? .02 : x.kind === 'c' && s.street < 3 && s.stack[me] > owe(s, me) && list[top].kind === 'f' ? .1 : .05) * potOf(s) / s.bb;
  const close = list.map((x, k) => fits[k] && avg[top] - avg[k] <= Math.max(s.street ? .1 : .18, room(x), 1.6 * (k === top ? 0 : gapErr(vals[top], vals[k]))));
  let pickAt = top;
  for (let k = 0; k < n; k++) if (close[k] && weight[k] > weight[pickAt] + .1) pickAt = k;
  const foldCash = base === 0 ? L[0].cash / runs : null, call = owe(s, me), pot = potOf(s);
  const win = winOf(s, me, call);
  return {
    runs, pick: pickAt, call: call / s.bb, pot: pot / s.bb, need: call ? call / (win + call) : 0, tax: s.tax && call && s.agg >= 0 ? s.tax[me][s.agg] * Math.min(1, call / Math.min(s.stack[me], s.stack[s.agg] + s.bet[s.agg] - s.bet[me])) : 0, icm: !!m,
    eq: eqN ? eq / eqN : null, foes: inPot.length, eqCalled: (k => k >= 0 && L[k].shown > 20 ? L[k].beat / L[k].shown : null)(pickAt && list[pickAt].kind === 'r' ? pickAt : list.findIndex(x => x.kind === 'r')),
    list: list.map((x, k) => ({ ...x, bb: x.to / s.bb, ev: L[k].chip / runs, cash: m ? L[k].cash / runs - (foldCash ?? L[0].cash / runs) : null, val: avg[k], lost: Math.max(0, avg[pickAt] - avg[k]), err: k === top ? 0 : gapErr(vals[top], vals[k]), close: close[k], fits: fits[k], won: L[k].won / runs })),
  };
}
function gapErr(a, b) { const n = a.length; let t = 0, q = 0; for (let i = 0; i < n; i++) { const d = a[i] - b[i]; t += d; q += d * d; } return n > 1 ? Math.sqrt(Math.max(0, q / n - (t / n) ** 2) / n) : 9; }

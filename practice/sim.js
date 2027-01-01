// จำลองหนึ่งมือแบบเร็ว + นิสัยของบอท ใช้ทั้งให้บอทเล่นจริงและให้ตัวแนะนำลองเล่นต่อหลายพันแบบ ไม่ยุ่งกับหน้าจอ
// ที่นั่งเรียงจาก button (0) ไปทางซ้ายเหมือน coach.js
import { OPENS, STACKS, MAX_BEHIND, range } from '../js/train.js';
import { ALL, CA, CB, KIND } from '../js/river.js';
import { defend, spotOf } from '../js/defend.js';

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const idOf = (a, b) => a > b ? a * (a - 1) / 2 + b : b * (b - 1) / 2 + a; // ลำดับใน CA, CB

// ---------- แต้มไพ่แบบเร็ว ----------

const N = 8192, TOP5 = new Int32Array(N), TOPS = new Int8Array(N), LINE = new Int8Array(N), OUTS = new Uint16Array(N), BITS = new Uint8Array(N);
for (let m = 0; m < N; m++) {
  let v = 0, n = 0;
  TOPS[m] = m ? 31 - Math.clz32(m) : 0;
  for (let r = 12; r >= 0; r--) if (m >> r & 1) { BITS[m]++; if (n < 5) { v = v * 16 + r; n++; } }
  while (n++ < 5) v *= 16;
  TOP5[m] = v; LINE[m] = -1;
  for (let t = 12; t >= 4; t--) if ((m >> (t - 4) & 31) === 31) { LINE[m] = t; break; }
  if (LINE[m] < 0 && (m & 0x100f) === 0x100f) LINE[m] = 3;
}
for (let m = 0; m < N; m++) for (let r = 0; r < 13; r++) if (!(m >> r & 1) && LINE[m | 1 << r] > LINE[m]) OUTS[m] |= 1 << r;

function pack(board) {
  const s = [0, 0, 0, 0];
  let m1 = 0, m2 = 0, m3 = 0, m4 = 0;
  for (const c of board) { const b = 1 << (c >> 2); m4 |= m3 & b; m3 |= m2 & b; m2 |= m1 & b; m1 |= b; s[c & 3] |= b; }
  return { s, m1, m2, m3, m4 };
}
function score(B, a, b) {
  let { m1, m2, m3, m4 } = B, x = 1 << (a >> 2);
  m4 |= m3 & x; m3 |= m2 & x; m2 |= m1 & x; m1 |= x; x = 1 << (b >> 2);
  m4 |= m3 & x; m3 |= m2 & x; m2 |= m1 & x; m1 |= x;
  let f = 0;
  for (let s = 0; s < 4; s++) { let m = B.s[s]; if ((a & 3) === s) m |= 1 << (a >> 2); if ((b & 3) === s) m |= 1 << (b >> 2); if (BITS[m] >= 5) f = m; }
  if (f && LINE[f] >= 0) return 8 << 20 | LINE[f];
  if (m4) { const q = TOPS[m4]; return 7 << 20 | q << 4 | TOPS[m1 & ~(1 << q)]; }
  if (m3) { const t = TOPS[m3], p = m2 & ~(1 << t); if (p) return 6 << 20 | t << 4 | TOPS[p]; }
  if (f) return 5 << 20 | TOP5[f];
  if (LINE[m1] >= 0) return 4 << 20 | LINE[m1];
  if (m3) { const t = TOPS[m3]; return 3 << 20 | t << 16 | TOP5[m1 & ~(1 << t)] >> 12; }
  if (m2) {
    const p = TOPS[m2], r = m2 & ~(1 << p);
    if (r) { const q = TOPS[r]; return 2 << 20 | p << 8 | q << 4 | TOPS[m1 & ~(1 << p | 1 << q)]; }
    return 1 << 20 | p << 16 | TOP5[m1 & ~(1 << p)] >> 8;
  }
  return TOP5[m1];
}
// ทุกคู่ไพ่บนโต๊ะนี้: q = แข็งกว่ามือที่คนเล่นกันจริงกี่ส่วน (-1 = ใบซ้ำกับโต๊ะ), draw = ค่าของไพ่ที่ยังลุ้นอยู่, pts = แต้ม
const REAL = (() => { const a = range('22+ A2s+ K8s+ Q9s+ J9s+ T8s+ 97s+ 87s 76s 65s A9o+ KTo+ QTo+ JTo'), b = range('K2s+ Q5s+ J7s+ T7s+ 96s+ 86s+ 75s+ 64s+ 54s A2o+ K8o+ Q9o+ J9o+ T9o 98o'); return Float32Array.from(KIND, k => a.has(k) ? 1 : b.has(k) ? .5 : .12); })();
export function strength(board) {
  const B = pack(board), q = new Float32Array(ALL).fill(-1), draw = new Float32Array(ALL), pts = new Int32Array(ALL).fill(-1), used = new Uint8Array(52), keys = new Float64Array(ALL), last = board.length === 5;
  for (const c of board) used[c] = 1;
  let n = 0;
  for (let i = 0; i < ALL; i++) {
    const a = CA[i], b = CB[i];
    if (used[a] || used[b]) continue;
    keys[n++] = (pts[i] = score(B, a, b)) * 2048 + i;
    if (last) continue;
    let d = 0;
    for (let s = 0; s < 4; s++) { const mine = ((a & 3) === s ? 1 << (a >> 2) : 0) | ((b & 3) === s ? 1 << (b >> 2) : 0); if (mine && BITS[B.s[s] | mine] === 4) d += mine > 255 || BITS[mine] > 1 ? .18 : .13; }
    const o = BITS[OUTS[B.m1 | 1 << (a >> 2) | 1 << (b >> 2)] & ~OUTS[B.m1]];
    d += o > 1 ? .15 : o ? .06 : 0;
    draw[i] = Math.min(.3, d) * (board.length === 4 ? .55 : 1);
  }
  const l = keys.subarray(0, n).sort();
  let all = 0, low = 0;
  for (let i = 0; i < n; i++) all += REAL[l[i] % 2048];
  for (let i = 0; i < n;) { const s = Math.floor(l[i] / 2048); let j = i, w = 0; while (j < n && Math.floor(l[j] / 2048) === s) w += REAL[l[j++] % 2048]; for (let k = i; k < j; k++) q[l[k] % 2048] = (low + w / 2) / all; low += w; i = j; }
  return { q, draw, pts };
}

// ---------- สภาพโต๊ะ ----------

const ORDERS = Array.from({ length: 11 }, (_, n) => n < 2 ? [] : n === 2 ? [0, 1] : [...Array.from({ length: n - 3 }, (_, i) => i + 3), 0, 1, 2]);
// stacks = ชิปก่อนลง blind เรียงจาก button, ante = ยอดที่ BB จ่ายแทนทั้งโต๊ะ
export function deal(stacks, sb, bb, ante) {
  const n = stacks.length, s = { n, bb, dead: 0, stack: [...stacks], bet: Array(n).fill(0), tot: Array(n).fill(0), fold: Array(n).fill(false), acted: Array(n).fill(false), street: 0, top: bb, minR: bb, raises: 0, calls: 0, agg: -1, lead: -1, size: 0, opener: -1, heat: 0, turn: -1, tax: null };
  const [S, B] = n === 2 ? [0, 1] : [1, 2];
  pay(s, S, sb); pay(s, B, bb);
  s.dead = Math.min(ante, s.stack[B]); s.stack[B] -= s.dead;
  s.turn = seek(s, B);
  return s;
}
function pay(s, i, x) { x = Math.min(x, s.stack[i]); s.stack[i] -= x; s.bet[i] += x; s.tot[i] += x; }
export const copy = s => ({ ...s, stack: s.stack.slice(), bet: s.bet.slice(), tot: s.tot.slice(), fold: s.fold.slice(), acted: s.acted.slice() });
export const potOf = s => { let t = s.dead; for (let i = 0; i < s.n; i++) t += s.tot[i]; return t; };
// ส่วนของกองที่คนนี้มีสิทธิ์ได้ถ้าตาม ไม่นับเงินเกินของคนที่ชิปมากกว่า
export function winOf(s, i, call = owe(s, i)) { const reach = s.tot[i] + call; let t = s.dead; for (let k = 0; k < s.n; k++) t += Math.min(s.tot[k], reach); return t; }
export function owe(s, i) { // ต้องจ่ายเท่าไรถึงจะตาม
  let most = 0, free = false;
  for (let k = 0; k < s.n; k++) if (k !== i && !s.fold[k]) { if (s.stack[k] > 0) free = true; if (s.bet[k] > most) most = s.bet[k]; }
  return clamp((free ? s.top : Math.min(s.top, most)) - s.bet[i], 0, s.stack[i]);
}
export const foesOf = (s, i) => { let t = 0; for (let k = 0; k < s.n; k++) if (k !== i && !s.fold[k]) t++; return t; };
const free = (s, i) => { for (let k = 0; k < s.n; k++) if (k !== i && !s.fold[k] && s.stack[k] > 0) return true; return false; };
// คนถัดไปที่ต้องตัดสินใจ -1 = จบรอบนี้
function seek(s, from) {
  let live = 0;
  for (let k = 0; k < s.n; k++) if (!s.fold[k]) live++;
  if (live < 2) return -1;
  for (let k = 1; k <= s.n; k++) { const i = (from + k) % s.n; if (!s.fold[i] && s.stack[i] > 0 && (owe(s, i) > 0 || !s.acted[i] && free(s, i))) return i; }
  return -1;
}
// ทำหนึ่งอย่าง: kind = f x c r, to = ยอดรวมของรอบนี้หลัง raise
export function play(s, kind, to) {
  const i = s.turn;
  if (kind === 'f') s.fold[i] = true;
  else if (kind === 'c') { pay(s, i, owe(s, i)); s.calls++; }
  else if (kind === 'r') { const by = to - s.top; if (by >= s.minR) s.minR = by; if (!s.raises) { s.size = to / s.bb; s.opener = i; } s.top = to; pay(s, i, to - s.bet[i]); s.raises++; s.calls = 0; s.agg = i; }
  s.acted[i] = true; s.turn = seek(s, i);
}
export const over = s => { let live = 0; for (let k = 0; k < s.n; k++) if (!s.fold[k]) live++; return live < 2; };
export function nextStreet(s) {
  if (s.street && s.raises) s.heat += s.raises > 1 ? 1.5 : 1;
  s.street++; s.bet.fill(0); s.acted.fill(false); s.top = 0; s.minR = s.bb; s.raises = 0; s.calls = 0;
  if (s.agg >= 0) s.lead = s.agg;
  s.agg = -1; s.turn = seek(s, 0);
}
export const canRaise = (s, i) => s.bet[i] + s.stack[i] > s.top && free(s, i) && (!s.acted[i] || s.top - s.bet[i] >= s.minR);

// จ่ายกอง: pts(i) = แต้มของคนที่ยังอยู่ ได้ชิปสุดท้ายของทุกคน
export function settle(s, pts) {
  const end = s.stack.slice(), live = [], n = s.n;
  for (let i = 0; i < n; i++) if (!s.fold[i]) live.push(i);
  if (live.length === 1) { end[live[0]] += potOf(s); return end; }
  const v = live.map(pts), cuts = [...new Set(live.map(i => s.tot[i]))].sort((a, b) => a - b);
  let from = 0;
  for (const to of cuts) {
    let amount = from ? 0 : s.dead, best = -1, w = [];
    for (let i = 0; i < n; i++) amount += Math.max(0, (to === cuts.at(-1) ? s.tot[i] : Math.min(s.tot[i], to)) - from);
    live.forEach((i, k) => { if (s.tot[i] >= to) { if (v[k] > best) { best = v[k]; w = [i]; } else if (v[k] === best) w.push(i); } });
    for (const i of w) end[i] += amount / w.length;
    from = to;
  }
  return end;
}

// ---------- นิสัยของบอท ----------
// loose: -1 แน่น 0 ปกติ 1 หลวม, aggro = bet กับ bluff บ่อยแค่ไหน (1 = ปกติ)
export const STYLES = { solid: { loose: 0, aggro: 1 }, tight: { loose: -1, aggro: .7 }, loose: { loose: 1, aggro: .6 }, wild: { loose: .7, aggro: 1.7 } };

const SETS = Object.fromEntries(Object.entries({
  shove: 'QQ-44 AJs-A8s A5s KQs-KJs AQo-AJo KQo', three: 'TT+ AQs+ AKo A5s KQs', four: 'QQ+ AKs AKo', flat3: 'JJ-77 AQs-ATs KTs+ QJs JTs T9s AQo', strong: 'TT+ AQs+ AKo', top: 'QQ+ AKs AKo', over: 'JJ+ AKs AKo',
  flat: 'JJ-22 AJs-A9s KTs+ QTs+ JTs T9s 98s AQo KQo', wide: '22+ A2s+ K5s+ Q7s+ J7s+ T7s+ 96s+ 86s+ 75s+ 64s+ 54s A2o+ K8o+ Q9o+ J9o+ T9o 98o',
}).map(([k, v]) => [k, range(v)]));
let jam, eq;
const cache = new Map();
export function setup(jamT, eqT) { jam = jamT; eq = eqT; cache.clear(); }
const keep = (k, f) => { let v = cache.get(k); if (!v) cache.set(k, v = f()); return v; };
const pushRow = (bb, behind) => { const s = STACKS.reduce((a, b) => Math.abs(b - bb) < Math.abs(a - bb) ? b : a), k = clamp(behind, 1, MAX_BEHIND); return keep(`p${s},${k}`, () => jam.push(true, s, k)); };
const pushAt = (bb, behind, h) => { // ระหว่างช่องของตาราง เฉลี่ยตามระยะ
  const x = clamp(bb, STACKS[0], STACKS.at(-1)); let i = 0;
  while (STACKS[i + 1] < x) i++;
  const a = STACKS[i], b = STACKS[i + 1], t = (x - a) / (b - a);
  return pushRow(a, behind)[h] * (1 - t) + pushRow(b, behind)[h] * t;
};
const against = (key, test) => keep('e' + key, () => { const w = Array.from({ length: 169 }, (_, k) => +test(k)); return Array.from({ length: 169 }, (_, k) => eq.vs(k, w) ?? .5); });
const openRow = behind => OPENS.tour[clamp(behind, 2, 8)];
// เปิดแล้วโดน raise กลับ: เล่นต่อด้วยมือบนสุดของช่วงที่ตัวเองเปิด ไม่งั้นใครก็ raise กลับด้วยไพ่อะไรก็ได้ -> อยู่บนสุดกี่ส่วนของช่วงนั้น
const inOpen = (behind, h) => keep('r' + clamp(behind, 1, 8), () => {
  const mine = Array.from({ length: 169 }, (_, k) => +((behind < 2 ? sbOpen(k) : openRow(behind)[k]) !== 'fold')), e = against('mid', k => SETS.three.has(k) || SETS.flat.has(k)), size = k => k % 14 === 0 ? 6 : k % 13 > Math.floor(k / 13) ? 4 : 12;
  const l = mine.map((x, k) => [e[k] + (size(k) === 4 ? .035 : 0) + (size(k) === 6 ? .01 : 0), k]).sort((a, b) => b[0] - a[0]), out = Array(169).fill(1), all = l.reduce((t, [, k]) => t + mine[k] * size(k), 0);
  let n = 0; for (const [, k] of l) { if (mine[k]) { out[k] = (n + size(k) / 2) / all; n += size(k); } }
  return out;
})[h];
const sbOpen = h => OPENS.tour[2][h] === 'fold' && OPENS.cash[1][h] === 'fold' ? 'fold' : OPENS.cash[1][h] === 'fold' ? 'edge' : OPENS.cash[1][h];
const near = (x, soft) => x > 6 * soft ? 1 : x < -6 * soft ? 0 : 1 / (1 + Math.exp(-x / soft));
const behindOf = (s, i) => s.n - 1 - ORDERS[s.n].indexOf(i);
const AFTER = .012;

// ขนาดที่บอทใช้: [ยอดรวมหลัง raise เล็ก, ใหญ่] null = ชิปไม่พอให้ raise แบบธรรมดา ต้อง all-in
export function sizes(s, i) {
  const all = s.bet[i] + s.stack[i], low = Math.min(all, s.top + s.minR), r = x => { x = Math.max(low, Math.round(x / s.bb * 10) * s.bb / 10); return x >= all * (s.street ? .6 : .4) ? null : Math.round(x); };
  if (!s.street) {
    if (!s.raises) { const x = r(((i === 1 && s.n > 2 ? 3 : i === (s.n === 2 ? 1 : 2) ? 3.5 : 2.2) + Math.max(0, s.calls)) * s.bb); return [x, x]; }
    const out = s.n > 2 && (i === 1 || i === 2), x = r((s.raises > 1 ? 2.3 : out ? 3.7 : 3) * s.top + s.calls * s.top); return [x, x];
  }
  const pot = potOf(s), call = owe(s, i);
  return s.top ? [r(s.top + .6 * (pot + call)), r(s.top + .9 * (pot + call))] : [r(.4 * pot), r(.72 * pot)];
}

const P = [0, 0, 0, 0, 0]; // fold, check/call, raise เล็ก, raise ใหญ่, all-in (ใช้ซ้ำ อ่านแล้วต้องรีบใช้)
function out(s, i, f, c, small, big, all) {
  const need = owe(s, i) > 0, z = sizes(s, i);
  if (!need) { c += f; f = 0; }
  if (!canRaise(s, i)) { c += small + big + all; small = big = all = 0; }
  if (z[0] == null) { all += small; small = 0; }
  if (z[1] == null) { all += big; big = 0; }
  const t = f + c + small + big + all || 1;
  P[0] = f / t; P[1] = c / t; P[2] = small / t; P[3] = big / t; P[4] = all / t;
  return P;
}
const taxOf = (s, i) => { if (!s.tax) return 0; if (s.agg >= 0) return s.tax[i][s.agg]; let t = 0; for (let k = 0; k < s.n; k++) if (k !== i && !s.fold[k]) t = Math.max(t, s.tax[i][k]); return t; };

function preflop(s, i, h, sty) {
  const { n, bb } = s, { loose: L, aggro: A } = sty, me = s.stack[i] + s.bet[i], call = owe(s, i), behind = behindOf(s, i), BB = n === 2 ? 1 : 2, tax = taxOf(s, i);
  let big = 0, later = 0;
  for (let k = 0; k < n; k++) if (k !== i && !s.fold[k]) { big = Math.max(big, s.stack[k] + s.bet[k]); if (!s.acted[k] && s.stack[k] > 0) later++; }
  const eff = Math.min(me, big) / bb, wide = SETS.wide.has(h), strong = SETS.strong.has(h);
  if (!s.raises) {
    if (!call) return strong ? out(s, i, 0, .2, .8, 0, 0) : out(s, i, 0, 1, 0, 0, 0);
    if (s.calls) return strong ? out(s, i, 0, .1, .9, 0, 0) : openRow(5)[h] === 'play' ? out(s, i, 0, .5, .5, 0, 0) : wide ? out(s, i, .45 - .25 * L, .55 + .25 * L, 0, 0, 0) : i === 1 && n > 2 ? out(s, i, .7, .3, 0, 0, 0) : out(s, i, 1, 0, 0, 0, 0);
    if (eff <= 12.5) { const ev = pushAt(eff, behind, h), p = near(ev + .08 * L + Math.max(0, 4.5 - eff) * .25 - tax * eff * .3, .03); return out(s, i, 1 - p, 0, 0, 0, p); }
    const a = behind < 2 ? sbOpen(h) : openRow(behind)[h];
    let p = a === 'play' ? 1 : a === 'edge' ? clamp(.5 + .5 * L, .05, 1) : L > 0 && wide ? .35 * L : 0, c = L > 0 && A < 1 && wide && p < 1 ? .4 : 0;
    if (L < 0 && a === 'play' && behind < 8 && openRow(behind + 1)[h] !== 'play') p = .5;
    if (tax > .05 && a === 'edge') p *= .5;
    return out(s, i, Math.max(0, 1 - p - c), c, p, 0, 0);
  }
  const g = s.agg, allin = s.stack[g] === 0, from = behindOf(s, g), commit = call >= .33 * s.stack[i] || !free(s, i);
  if (commit) {
    let deep = Math.min(me, s.stack[g] + s.bet[g]) / bb;
    const late = behindOf(s, s.opener) < 3, e = s.raises > 2 ? against('top', k => SETS.top.has(k) || SETS.over.has(k))[h] : s.raises > 1 ? against('re' + (deep > 25 ? 0 : late ? 2 : 1), k => SETS.three.has(k) || SETS.strong.has(k) || deep <= 25 && (SETS.shove.has(k) || late && (SETS.flat.has(k) || openRow(6)[k] === 'play')))[h]
      : allin && deep <= 13 ? against(`j${deep = Math.max(1, Math.round(deep))},${clamp(from, 1, 8)}`, k => pushAt(deep, from, k) > -.03 - Math.max(0, 4.5 - deep) * .25)[h]
      : deep > 22 && allin ? against('deep', k => SETS.shove.has(k) || SETS.strong.has(k))[h] : against('o' + clamp(from, 2, 8), k => openRow(from)[k] === 'play')[h];
    const wait = deep > 13 ? .006 : AFTER, win = winOf(s, i), risk = allin || !free(s, i) ? call : Math.min(s.stack[i], big - s.bet[i]), need = risk / (win + 2 * risk - call) + tax + wait * later + .07 * s.calls - .02 * L, p = near(e - need, .008), up = free(s, i) && !allin ? 1 : later && e > need + .1 ? .6 : 0;
    return out(s, i, 1 - p, p * (1 - up), 0, 0, p * up);
  }
  if (s.raises > 1) {
    if (SETS.top.has(h)) return out(s, i, 0, .25, .75, 0, 0);
    if (s.raises === 2 && s.opener === i) {
      const at = inOpen(behind, h), price = call / (winOf(s, i) + call), p = near(.46 + .1 * L + (.3 - price) * 1.2 - 2 * tax - at, .02), up = SETS.strong.has(h) ? .4 : at > .4 && p > .1 ? .12 * A : 0;
      return out(s, i, 1 - p, p * (1 - up), p * up, 0, 0);
    }
    if (SETS.flat3.has(h) || strong) { const c = clamp(.75 + .2 * L - 3 * tax - (s.raises - 2) * .6, 0, 1); return out(s, i, 1 - c, c, 0, 0, 0); }
    const c = L > 0 && wide && s.raises === 2 ? .2 * L : 0, b = A > 1 && s.raises === 2 && wide ? .05 : 0;
    return out(s, i, 1 - c - b, c, b, 0, 0);
  }
  const seat = i === BB ? 'bb' : behind === 1 ? 'sb' : behind === 2 ? 'btn' : 'ip', x = defend('tour', seat, spotOf(from), s.size) || defend('tour', 'btn', spotOf(from), s.size) || defend('tour', 'bb', spotOf(from), s.size), b = x[h];
  let r = 0, c = 0;
  if (b === 'raise') { r = .85; c = .15; }
  else if (b === 'both') { r = clamp((tax > .05 ? .15 : .4) * A, 0, .8); c = 1 - r; }
  else if (b === 'call') c = eff < 22 && seat !== 'bb' ? .55 + .25 * L : 1;
  else if (b === 'any') { c = clamp(.5 + .4 * L - 4 * tax, .05, 1); r = .06 * A; }
  else { c = L > 0 && wide ? .4 * L : seat === 'bb' && s.calls && wide ? .5 : 0; r = A > 1 && wide ? .06 : 0; }
  return out(s, i, Math.max(0, 1 - r - c), c, r, 0, 0);
}

function postflop(s, i, q, draw, sty) {
  const { loose: L, aggro: A } = sty, call = owe(s, i), pot = winOf(s, i, call), foes = foesOf(s, i), st = s.street, tax = taxOf(s, i);
  let big = 0;
  for (let k = 0; k < s.n; k++) if (k !== i && !s.fold[k]) big = Math.max(big, s.stack[k] + s.bet[k] - s.bet[i]);
  const eff = Math.min(s.stack[i], big), spr = eff / pot, crowd = foes - 1;
  if (call) {
    const need = call / (pot + call), f = need / Math.max(.05, 1 - 2 * need), risk = Math.min(1, call / (eff || 1));
    const base = 1 - .87 / (1 + f) + .03 * (st - 1) + .04 * s.heat, line = (s.raises > 1 ? Math.max(base, (s.raises > 2 ? .93 : .85) - (.33 - Math.min(.33, need)) * .6) : base) + tax * risk * 1.5 + .07 * crowd - .07 * L, p = near(q + draw - line, .025);
    const value = near(q - (.94 + .02 * crowd + .03 * (s.raises - 1)), .01) * .65, semi = st < 3 && draw >= .13 && spr > 1 ? .12 * A : st === 3 && q < .3 ? .025 * A : 0, shallow = (eff - call) / (pot + call);
    let r = Math.min(.9, value + semi), all = shallow < .8 && s.stack[i] > call ? Math.max(near(q - .76 - tax / 2, .02) * .75, semi * 2.5) : 0;
    r *= 1 - all;
    return out(s, i, (1 - p) * (1 - r - all), p * (1 - r - all), r * .7, r * .3, all);
  }
  const lead = s.lead === i, good = near(q - (.72 + .05 * crowd + .04 * s.heat + tax), .02) * (q > .97 && st < 3 ? .7 : .82), semi = draw >= .13 ? (lead ? .5 : .25) * A : 0;
  const air = q < .45 ? (lead && st === 1 && !crowd ? .45 : st === 3 ? .2 : lead && !crowd ? .25 : .1) * A / (1 + crowd) : (lead && st === 1 ? .35 : .1) * A / (1 + crowd);
  const b = clamp(Math.max(good, semi, air), 0, .92), large = st === 1 ? .2 : q > .74 || q < .45 ? .7 : .2;
  if (spr < .7) { const j = clamp(Math.max(near(q - .58 - tax, .03) * .85, semi * 1.3, air * 1.6, .12), 0, .92); return out(s, i, 0, 1 - j, 0, 0, j); }
  return out(s, i, 0, 1 - b, b * (1 - large), b * large, 0);
}
// โอกาสที่คนนี้จะทำแต่ละอย่างถ้าถือคู่ไพ่ k (T = strength ของโต๊ะตอนนี้)
export const mix = (s, i, k, T, sty) => s.street ? postflop(s, i, T.q[k], T.draw[k], sty) : preflop(s, i, KIND[k], sty);
export function pick(s, i, p, u) { // -> [kind, to, ลำดับ]
  let a = 0;
  while (a < 4 && (u -= p[a]) >= 0) a++;
  while (a && !p[a]) a--;
  return [a === 0 ? 'f' : a === 1 ? owe(s, i) ? 'c' : 'x' : 'r', a > 3 ? s.bet[i] + s.stack[i] : a > 1 ? sizes(s, i)[a - 2] : 0, a];
}

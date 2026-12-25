// โหมดฝึก: ออกโจทย์และตรวจคำตอบ ไม่ยุ่งกับหน้าจอ (หน้าจออยู่ใน trainui.js)
import { positions } from './engine.js';
import { equity, fastScore } from './stats.js';

const RANKS = '23456789TJQKA', SUITS = 'shdc';

// ---------- ไพ่ 169 แบบ ----------
// เรียงแบบตาราง 13x13: แถวและช่องไล่จาก A ลงไป 2 ขวาบนดอกเดียวกัน (s) ซ้ายล่างต่างดอก (o)

export const HANDS = Array.from({ length: 169 }, (_, k) => {
  const r = Math.floor(k / 13), c = k % 13, a = RANKS[12 - Math.min(r, c)], b = RANKS[12 - Math.max(r, c)];
  return a + b + (r === c ? '' : r < c ? 's' : 'o');
});
export const combosOf = k => HANDS[k].length === 2 ? 6 : HANDS[k][2] === 's' ? 4 : 12;
const TOTAL = 1326;

export function handOf([a, b]) {
  const [x, y] = [a, b].sort((p, q) => RANKS.indexOf(q[0]) - RANKS.indexOf(p[0]));
  return HANDS.indexOf(x[0] + y[0] + (x[0] === y[0] ? '' : x[1] === y[1] ? 's' : 'o'));
}

const pickOne = (list, rand) => list[Math.floor(rand() * list.length)];
// ไพ่จริงสองใบของมือแบบที่ k สุ่มดอก
export function dealHand(k, rand = Math.random) {
  const n = HANDS[k], s = pickOne(SUITS, rand);
  return [n[0] + s, n[1] + (n[2] === 's' ? s : pickOne(SUITS.replace(s, ''), rand))];
}

// 'ATs+ 77-55 KQo' -> Set ของลำดับมือ
export function range(text) {
  const out = new Set(), at = c => RANKS.indexOf(c);
  for (const t of text.split(/\s+/).filter(Boolean)) {
    const m = /^([2-9TJQKA])([2-9TJQKA])([so]?)(\+|-([2-9TJQKA])([2-9TJQKA])[so]?)?$/.exec(t);
    if (!m) throw new Error('range ' + t);
    const pair = m[1] === m[2], hi = at(m[1]), a = at(m[2]);
    const b = m[4] === '+' ? (pair ? 12 : hi - 1) : m[6] ? at(m[6]) : a;
    for (let r = Math.min(a, b); r <= Math.max(a, b); r++) {
      const i = HANDS.indexOf(pair ? RANKS[r] + RANKS[r] : m[1] + RANKS[r] + m[3]);
      if (i < 0) throw new Error('range ' + t);
      out.add(i);
    }
  }
  return out;
}
export const percent = test => { let n = 0; for (let k = 0; k < 169; k++) n += combosOf(k) * test(k); return n / TOTAL * 100; };

// ---------- ที่นั่ง ----------

// ชื่อตำแหน่งไล่ตามลำดับที่ได้พูดก่อน flop คนสุดท้ายคือ BB (ชื่อเดียวกับในเกมจริง)
export function order(n) {
  const names = Object.values(positions(Array.from({ length: n }, (_, i) => ({ id: i, seat: i, inHand: true })), 0));
  return n === 2 ? names : [...names.slice(3), ...names.slice(0, 3)];
}

// ---------- All-in หรือ Fold ----------

export const STACKS = [5, 6, 7, 8, 9, 10, 12], MAX_BEHIND = 8;
export const EDGE = .05; // ต่างจาก fold ไม่ถึงเท่านี้ (BB) ถือว่าก้ำกึ่ง เล่นได้ทั้งสองแบบ
const CODE = 90, FIRST = 35; // ตัวเลขหนึ่งค่าเก็บเป็นสองตัวอักษร ห่างกัน 0.005 BB

const code = c => c.charCodeAt(0) - FIRST - (c > '\\' ? 1 : 0);
// text = EV (BB เทียบกับ fold) เรียงตาม ante, stack, จำนวนคนข้างหลัง, แล้วเป็น คนเปิด all-in ตามด้วยคน call ทีละที่นั่ง
export function jamTable(text) {
  const per = Array.from({ length: MAX_BEHIND }, (_, i) => i + 2), block = per.reduce((a, b) => a + b, 0);
  if (text.length !== 2 * STACKS.length * block * 169 * 2) throw new Error('jam');
  const start = (ante, stack, k, seat) => ((ante ? STACKS.length : 0) + STACKS.indexOf(stack)) * block + per.slice(0, k - 1).reduce((a, b) => a + b, 0) + seat;
  const row = i => Array.from({ length: 169 }, (_, h) => { const p = (i * 169 + h) * 2; return ((code(text[p]) * CODE + code(text[p + 1])) - CODE * CODE / 2) / 200; });
  return {
    // k = คนข้างหลังที่ยังไม่พูด, caller = คนที่เท่าไรข้างหลังคน all-in (นับจาก 0)
    push: (ante, stack, k) => row(start(ante, stack, k, 0)),
    call: (ante, stack, k, caller) => row(start(ante, stack, k, caller + 1)),
  };
}
export const verdict = ev => Math.abs(ev) < EDGE ? 'edge' : ev > 0 ? 'play' : 'fold';

// เลือกมือ: ครึ่งหนึ่งสุ่มตามไพ่จริง อีกครึ่งเอามือที่ตัดสินใจยาก ไม่งั้นโจทย์ส่วนใหญ่จะ fold ง่ายๆ
function pickHand(hard, rand) {
  const w = HANDS.map((_, k) => combosOf(k) * (hard ? hard(k) : 1));
  let t = rand() * w.reduce((a, b) => a + b, 0);
  for (let k = 0; k < 169; k++) if ((t -= w[k]) < 0) return k;
  return 0;
}

export const JAM = { seats: 9, stack: 'any', ante: true, kind: 'both' };
export const STACK_SETS = { any: STACKS, low: STACKS.filter(s => s <= 6), mid: STACKS.filter(s => s > 6 && s <= 9), high: STACKS.filter(s => s > 9) };

export function jamSpot(table, opts = JAM, rand = Math.random) {
  const seats = order(opts.seats), last = opts.seats - 1, stack = pickOne(STACK_SETS[opts.stack] || STACKS, rand);
  const facing = opts.kind === 'call' || (opts.kind === 'both' && rand() < .5);
  const shover = Math.floor(rand() * last), me = facing ? shover + 1 + Math.floor(rand() * (last - shover)) : shover;
  const evs = facing ? table.call(opts.ante, stack, last - shover, me - shover - 1) : table.push(opts.ante, stack, last - shover);
  const hand = pickHand(rand() < .5 && (k => 1 / (.15 + Math.abs(evs[k])) ** 1.5), rand);
  return { drill: 'jam', kind: facing ? 'call' : 'push', seats, me, shover: facing ? shover : null, stack, ante: opts.ante, hand, cards: dealHand(hand, rand), evs };
}
export function jamCheck(spot, play) {
  const ev = spot.evs[spot.hand], v = verdict(ev);
  return { result: v === 'edge' ? 'edge' : (v === 'play') === play ? 'right' : 'wrong', best: v, ev, lost: v === 'edge' || (v === 'play') === play ? 0 : Math.abs(ev) };
}

// ---------- เปิดไพ่ก่อน flop (stack ลึก) ----------
// ตารางแนวทาง ไม่ได้คำนวณเอง: [เปิดเสมอ, ก้ำกึ่ง] เรียงตามจำนวนคนข้างหลังที่ยังไม่พูด 8 = UTG ของโต๊ะ 9 คน 2 = BTN 1 = SB

const OPEN = {
  cash: {
    8: ['77+ ATs+ KJs+ QJs JTs AQo+', '66-55 A9s A5s-A4s KTs QTs T9s 98s AJo KQo'],
    7: ['66+ ATs+ A5s KTs+ QTs+ JTs T9s AQo+', '55-44 A9s-A8s A4s-A3s K9s J9s 98s 87s AJo KQo'],
    6: ['55+ A9s+ A5s-A4s KTs+ QTs+ JTs T9s 98s AJo+ KQo', '44-33 A8s-A7s A3s K9s J9s 87s 76s ATo'],
    5: ['44+ A7s+ A5s-A3s KTs+ QTs+ J9s+ T9s 98s 87s AJo+ KQo', '33-22 A6s A2s K9s-K8s Q9s T8s 76s 65s ATo KJo QJo'],
    4: ['33+ A2s+ K9s+ Q9s+ J9s+ T8s+ 98s 87s 76s ATo+ KJo+', '22 K8s-K6s J8s 97s 65s 54s A9o KTo QJo'],
    3: ['22+ A2s+ K7s+ Q8s+ J8s+ T8s+ 97s+ 87s 76s 65s A9o+ KTo+ QTo+ JTo', 'K6s-K4s Q7s-Q6s J7s T7s 86s 75s 54s A8o-A7o A5o K9o'],
    2: ['22+ A2s+ K2s+ Q5s+ J7s+ T7s+ 96s+ 86s+ 75s+ 64s+ 54s A3o+ K8o+ Q9o+ J9o+ T9o', 'Q4s-Q2s J6s-J4s T6s 95s 85s 74s 53s 43s A2o K7o-K5o Q8o J8o T8o 98o'],
    1: ['22+ A2s+ K4s+ Q6s+ J7s+ T7s+ 97s+ 86s+ 75s+ 65s 54s A5o+ K9o+ Q9o+ J9o+ T9o', 'K3s-K2s Q5s-Q3s J6s-J5s T6s 96s 85s 74s 64s 53s A4o-A2o K8o-K7o Q8o J8o T8o 98o'],
  },
  tour: {
    8: ['66+ A9s+ A5s KTs+ QTs+ JTs T9s AJo+ KQo', '55-33 A8s-A7s A4s-A3s K9s Q9s J9s 98s ATo'],
    7: ['55+ A8s+ A5s-A4s K9s+ QTs+ J9s+ T9s 98s AJo+ KQo', '44-22 A7s-A6s A3s-A2s K8s Q9s T8s 87s 76s ATo KJo'],
    6: ['44+ A7s+ A5s-A3s K9s+ Q9s+ J9s+ T8s+ 98s 87s AJo+ KQo', '33-22 A6s A2s K8s-K7s J8s 97s 76s 65s ATo KJo QJo'],
    5: ['33+ A3s+ K8s+ Q9s+ J9s+ T8s+ 98s 87s 76s ATo+ KJo+', '22 A2s K7s-K5s Q8s J8s 97s 65s 54s A9o KTo QJo'],
    4: ['22+ A2s+ K7s+ Q8s+ J8s+ T8s+ 97s+ 87s 76s 65s A9o+ KTo+ QJo', 'K6s-K4s Q7s J7s T7s 86s 75s 54s A8o-A7o QTo JTo'],
    3: ['22+ A2s+ K5s+ Q7s+ J7s+ T7s+ 97s+ 86s+ 76s 65s 54s A8o+ A5o KTo+ QTo+ JTo', 'K4s-K2s Q6s-Q5s J6s 96s 75s 64s A7o-A6o A4o-A3o K9o Q9o J9o T9o'],
    2: ['22+ A2s+ K2s+ Q2s+ J5s+ T6s+ 95s+ 85s+ 74s+ 64s+ 53s+ A2o+ K7o+ Q8o+ J8o+ T8o+ 98o', 'J4s-J2s T5s-T4s 94s 84s 73s 63s 43s K6o-K4o Q7o-Q6o J7o T7o 97o 87o'],
  },
};
export const OPENS = Object.fromEntries(Object.entries(OPEN).map(([game, rows]) => [game, Object.fromEntries(Object.entries(rows).map(([k, [core, edge]]) => {
  const a = range(core), b = range(edge);
  return [k, HANDS.map((_, i) => a.has(i) ? 'play' : b.has(i) ? 'edge' : 'fold')];
}))]));
export const DEPTH = { cash: 100, tour: 40 };

export const OPENOPT = { seats: 9, game: 'tour' };
export function openSpot(opts = OPENOPT, rand = Math.random) {
  const seats = order(opts.seats), last = opts.seats - 1, table = OPENS[opts.game], me = Math.floor(rand() * (table[1] ? last : last - 1));
  const list = table[last - me], near = HANDS.map((_, k) => { // มือใกล้เส้นแบ่ง: เพื่อนบ้านในตารางคำตอบไม่เหมือนกัน
    const r = Math.floor(k / 13), c = k % 13;
    return list[k] === 'edge' || [[r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]].some(([a, b]) => a >= 0 && b >= 0 && a < 13 && b < 13 && list[a * 13 + b] !== list[k]);
  });
  const hand = pickHand(rand() < .7 && (k => near[k] ? 1 : .08), rand);
  return { drill: 'open', kind: 'open', seats, me, shover: null, stack: DEPTH[opts.game], ante: opts.game === 'tour', game: opts.game, hand, cards: dealHand(hand, rand), list };
}
export function openCheck(spot, play) {
  const best = spot.list[spot.hand];
  return { result: best === 'edge' ? 'edge' : (best === 'play') === play ? 'right' : 'wrong', best, lost: 0 };
}

// ---------- อ่าน odds ----------

const toInt = c => RANKS.indexOf(c[0]) * 4 + SUITS.indexOf(c[1]);
function shuffled(rand) {
  const d = [];
  for (const r of RANKS) for (const s of SUITS) d.push(r + s);
  for (let i = d.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [d[i], d[j]] = [d[j], d[i]]; }
  return d;
}
// มือที่คนเล่นกันจริง โจทย์จะได้ไม่เป็นไพ่ขยะเจอไพ่ขยะ
const PLAYED = range('22+ A2s+ K7s+ Q8s+ J8s+ T8s+ 97s+ 86s+ 75s+ 65s 54s A7o+ K9o+ QTo+ JTo');

// ใบถัดไปที่ทำให้มือ i ชนะคนเดียว และใบที่เสมอ (ใช้ตอนเหลือไพ่ใบเดียว)
export function outsOf(hole, other, board) {
  const known = [...hole, ...other, ...board], win = [], tie = [];
  for (const r of RANKS) for (const s of SUITS) {
    const c = r + s;
    if (known.includes(c)) continue;
    const a = fastScore([...hole, ...board, c].map(toInt)), b = fastScore([...other, ...board, c].map(toInt));
    if (a > b) win.push(c); else if (a === b) tie.push(c);
  }
  return { win, tie };
}

const near = (right, step, lo, hi, rand) => { // ตัวเลือก 4 ข้อ ห่างกันพอให้แยกออก ข้อถูกอยู่ตรงไหนก็ได้
  const fits = [0, 1, 2, 3].filter(i => right - i * step >= lo && right + (3 - i) * step <= hi), at = fits.length ? pickOne(fits, rand) : 0;
  return [0, 1, 2, 3].map(i => right + (i - at) * step);
};

export const ODDS = { kind: 'both' };
export function oddsSpot(opts = ODDS, rand = Math.random) {
  const kind = opts.kind === 'both' ? pickOne(['chance', 'outs', 'price'], rand) : opts.kind;
  for (;;) {
    const d = shuffled(rand), cards = d.slice(0, 2), other = d.slice(2, 4);
    if (!PLAYED.has(handOf(cards)) || !PLAYED.has(handOf(other))) continue;
    const street = kind === 'outs' ? 4 : kind === 'chance' ? pickOne([0, 3, 4], rand) : pickOne([3, 4], rand), board = d.slice(4, 4 + street);
    const base = { drill: 'odds', kind, cards, other, board };
    if (kind === 'outs') {
      const { win, tie } = outsOf(cards, other, board);
      if (tie.length || win.length < 2 || win.length > 21) continue;
      const step = win.length < 5 ? 2 : 3;
      return { ...base, outs: win, chance: win.length / 44, right: win.length, choices: near(win.length, step, 1, 30, rand) };
    }
    const chance = equity([cards.map(toInt), other.map(toInt)], board.map(toInt), [], 12000)[0];
    if (kind === 'chance') {
      const right = Math.round(chance * 100);
      if (right < 4 || right > 96) continue;
      return { ...base, chance, right, choices: near(right, street ? 14 : 12, 1, 99, rand) };
    }
    // เขา all-in ใส่: ไม่มีการลงเงินต่อ จึงเทียบโอกาสชนะกับราคาได้ตรงๆ
    if (chance < .08 || chance > .62) continue;
    const pot = pickOne([200, 300, 400, 500, 600, 800, 1000, 1200], rand), bet = Math.round(pot * pickOne([.33, .5, .67, .75, 1, 1.5, 2], rand) / 10) * 10;
    const need = bet / (pot + 2 * bet), gap = Math.abs(chance - need);
    if (gap < .03 || gap > .22) continue;
    return { ...base, chance, pot, bet, need, ev: chance * (pot + 2 * bet) - bet, right: chance > need, choices: null };
  }
}
// สูตรลัดที่ใช้คิดในหัว (ใช้ตอนที่ยังตามอยู่): เหลือไพ่ใบเดียว outs คูณ 2 เหลือสองใบ outs คูณ 4
// เหลือสองใบและ outs เกิน 9 คูณ 4 จะสูงเกินจริง ใช้คูณ 3 บวก 9 แทน (13 outs: 48% ของจริงราว 47%)
export function shortcut({ cards, other, board }) {
  if (board.length < 3 || fastScore([...cards, ...board].map(toInt)) >= fastScore([...other, ...board].map(toInt))) return null;
  const outs = outsOf(cards, other, board).win.length, many = board.length === 3 && outs > 9;
  const times = many ? 3 : board.length === 3 ? 4 : 2, add = many ? 9 : 0, guess = outs * times + add;
  return outs && guess < 60 ? { outs, times, add, guess } : null;
}
export function oddsCheck(spot, answer) {
  const right = answer === spot.right;
  return { result: right ? 'right' : 'wrong', lost: 0, best: spot.right };
}

// ---------- จดผล (เก็บในเครื่อง) ----------

export const blankScore = () => ({ n: 0, ok: 0, lost: 0, run: 0, best: 0, by: {} });
// where = กลุ่มที่อยากรู้ว่าพลาดบ่อยไหม เช่น ตำแหน่ง
export function addScore(score, where, { result, lost }) {
  const s = score && typeof score === 'object' && score.by ? score : blankScore(), ok = result !== 'wrong', b = s.by[where] || [0, 0];
  const run = ok ? s.run + 1 : 0;
  return { n: s.n + 1, ok: s.ok + ok, lost: Math.round((s.lost + lost) * 1000) / 1000, run, best: Math.max(s.best, run), by: { ...s.by, [where]: [b[0] + 1, b[1] + ok] } };
}
export const whereOf = spot => spot.drill === 'odds' ? spot.kind : spot.drill === 'river' ? `${spot.kind}:${spot.me ? 'last' : 'first'}` : `${spot.kind}:${spot.seats[spot.me]}`;
// กลุ่มที่พลาดบ่อยสุดขึ้นก่อน ต้องเล่นมาอย่างน้อย 3 ข้อ
export const weak = (score, min = 3) => Object.entries(score?.by || {}).map(([k, [n, ok]]) => ({ k, n, ok })).filter(x => x.n >= min && x.ok < x.n).sort((a, b) => a.ok / a.n - b.ok / b.n || b.n - a.n);

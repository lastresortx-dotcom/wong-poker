// กติกา Texas Hold'em (No-Limit) ล้วนๆ ไม่ยุ่งกับหน้าจอหรือเน็ตเวิร์ก
// state ทั้งหมดเป็น JSON ธรรมดา จึงเซฟ/โหลดได้ทันที
import { GHOSTS } from './ghosts.js';
import { line } from './lang.js';

export const MAX_SEATS = 10, MAX_TABLES = 2; // ทัวร์ที่คนเกินหนึ่งโต๊ะแยกได้สองโต๊ะ
const SUITS = 'shdc';
const RANKS = '23456789TJQKA';
// ความเร็วทัวร์: min = นาทีต่อ level, bbs = ชิปเริ่มต้นกี่ BB, mult = small blind แต่ละ level เป็นกี่เท่าของ level 1
export const SPEEDS = {
  turbo: { min: 5, bbs: 75, mult: [1, 2, 3, 5, 8, 12, 20, 30, 50, 80, 120, 200, 300, 500, 800, 1200, 2000] },
  normal: { min: 10, bbs: 100, mult: [1, 2, 3, 4, 6, 8, 10, 15, 20, 30, 40, 60, 80, 100, 150, 200, 300, 400, 600, 800, 1000] },
  deep: { min: 15, bbs: 200, mult: [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30, 40, 50, 60, 80, 100, 120, 150, 200, 250, 300, 400, 500] },
  // ตารางแบบ MTT: ทุกคนจ่าย ante (ant = ante ต่อคนเป็นกี่เท่าของ small blind level 1) เริ่มที่ 50/100
  mtt: { min: 10, bbs: 200, sb: 50, mult: [1, 2, 3, 4, 6, 8, 10, 12, 16, 20, 30, 40, 60, 80, 100, 120, 160, 200, 300, 400, 600, 800, 1000, 1200, 1600],
    ant: [0, 0, 1, 1, 1.5, 2, 3, 4, 4, 6, 8, 10, 16, 20, 30, 30, 40, 60, 80, 100, 160, 200, 300, 300, 400] },
};
export const MAX_LEVELS = 40;
export const levelsFor = (speed, sb) => SPEEDS[speed].mult.map(m => Math.round(sb * m));
export const antesFor = (speed, sb) => (SPEEDS[speed].ant || []).map(m => Math.round(sb * m));
export const MAX_ENTRIES = 30; // คนลงทัวร์รวมทั้งหมด รวมคนที่ตกรอบและคืนที่นั่งไปแล้ว
const SEAT_MS = 60000; // คนชิปหมดที่ยังซื้อใหม่ได้ กันที่นั่งไว้ได้นานเท่านี้เมื่อมีคนรอ
const ADDON_MS = 60000, ADDON_GO_MS = 10000, WAIT_MS = 30000; // เวลาตัดสินใจ add-on, นับถอยหลังหลังเลือกครบ (เผื่อเปลี่ยนใจ) และเวลารอคนซื้อใหม่เมื่อเหลือคนเดียว
const CALM_MS = 6000; // แยกหรือรวมโต๊ะแล้วเว้นให้ทุกคนเห็นที่ใหม่ก่อนแจก
const STREETS = ['pre', 'flop', 'turn', 'river'];
const HISTORY = 40; // เก็บมือย้อนหลังกี่มือ

// ---------- ไพ่ ----------

export function randomInt(n) {
  const limit = Math.floor(0x100000000 / n) * n;
  const buf = new Uint32Array(1);
  do crypto.getRandomValues(buf); while (buf[0] >= limit);
  return buf[0] % n;
}

export function newDeck() {
  const d = [];
  for (const r of RANKS) for (const s of SUITS) d.push(r + s);
  for (let i = d.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [d[i], d[j]] = [d[j], d[i]];
  }
  return d;
}

export const HAND_NAMES = ['High Card', 'One Pair', 'Two Pair', 'Three of a Kind', 'Straight',
  'Flush', 'Full House', 'Four of a Kind', 'Straight Flush', 'Royal Flush'];

// คะแนนไพ่ 5 ใบ: เลขมากกว่าชนะ
export function score5(cards) {
  const rs = cards.map(c => RANKS.indexOf(c[0]) + 2).sort((a, b) => b - a);
  const flush = cards.every(c => c[1] === cards[0][1]);
  const count = {};
  for (const r of rs) count[r] = (count[r] || 0) + 1;
  const groups = Object.entries(count).map(([r, n]) => [n, +r]).sort((a, b) => b[0] - a[0] || b[1] - a[1]);
  let straight = 0;
  if (groups.length === 5) {
    if (rs[0] - rs[4] === 4) straight = rs[0];
    else if (rs[0] === 14 && rs[1] === 5) straight = 5; // A-2-3-4-5
  }
  let cat;
  if (straight && flush) cat = straight === 14 ? 9 : 8;
  else if (groups[0][0] === 4) cat = 7;
  else if (groups[0][0] === 3 && groups[1][0] === 2) cat = 6;
  else if (flush) cat = 5;
  else if (straight) cat = 4;
  else if (groups[0][0] === 3) cat = 3;
  else if (groups[0][0] === 2 && groups[1][0] === 2) cat = 2;
  else if (groups[0][0] === 2) cat = 1;
  else cat = 0;
  const kick = straight ? [straight] : groups.map(g => g[1]);
  let score = cat;
  for (let i = 0; i < 5; i++) score = score * 15 + (kick[i] || 0);
  return { score, cat };
}

// มือที่ดีที่สุดจากไพ่ 5-7 ใบ
export function bestHand(cards) {
  let best = null;
  const n = cards.length;
  for (let a = 0; a < n - 4; a++)
    for (let b = a + 1; b < n - 3; b++)
      for (let c = b + 1; c < n - 2; c++)
        for (let d = c + 1; d < n - 1; d++)
          for (let e = d + 1; e < n; e++) {
            const five = [cards[a], cards[b], cards[c], cards[d], cards[e]];
            const r = score5(five);
            if (!best || r.score > best.score) best = { ...r, cards: five, name: HAND_NAMES[r.cat] };
          }
  return best;
}

// ---------- โต๊ะ ----------

const clamp = (v, lo, hi, dflt) => {
  v = Math.floor(Number(v));
  return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : dflt;
};

const cleanPct = v => Math.min(20, Math.max(0, Math.round((Number(v) || 0) * 2) / 2)); // rake ทีละ 0.5%

export function cleanConfig(c = {}) {
  const sb = clamp(c.sb, 1, 100000, 10), tour = c.mode === 'tournament';
  return {
    mode: c.mode === 'tournament' ? 'tournament' : 'cash',
    sb,
    bb: sb * 2,
    stack: clamp(c.stack, sb * 20, 10000000, sb * 200),
    turnSec: clamp(c.turnSec, 10, 180, 30),
    ...cleanRules(c, !tour),
    ...(tour && cleanTour(c, sb)),
  };
}

// โครงสร้างทัวร์ เลข level นับจาก 1 (0 = ปิด)
function cleanTour(c, sb) {
  let prev = sb;
  const { antes } = c;
  const list = Array.isArray(c.levels) && c.levels.length ? c.levels.slice(0, MAX_LEVELS) : levelsFor('normal', sb);
  return {
    speed: SPEEDS[c.speed] ? c.speed : 'custom',
    levelMin: clamp(c.levelMin, 1, 120, 10),
    levels: list.map((x, i) => prev = i ? clamp(x, prev, 1e9, prev) : sb), // blind ไม่มีวันลดลง
    anteFrom: clamp(c.anteFrom, 0, MAX_LEVELS, 0), anteBy: c.anteBy === 'all' ? 'all' : 'bb', // all = ทุกคนจ่าย, bb = big blind จ่ายแทนทั้งโต๊ะ 1 BB
    antes: list.map((_, i) => clamp(Array.isArray(antes) ? antes[i] : 0, 0, 1e9, 0)), // ยอดต่อคนแบบ all แต่ละ level (0 = คิดให้)
    breakEvery: clamp(c.breakEvery, 0, MAX_LEVELS, 0), breakMin: clamp(c.breakMin, 1, 60, 5),
    lateUntil: clamp(c.lateUntil, 0, MAX_LEVELS, 0),
    split: !!c.split, // เกินหนึ่งโต๊ะแล้วแยกเป็นสองโต๊ะ ปิด = ต่อคิว
    earlyPct: clamp(c.earlyPct, 0, 100, 0), // โบนัสชิปของคนที่มาก่อนเริ่ม
    rebuyMax: clamp(c.rebuyMax, 0, 20, 0), rebuyUntil: clamp(c.rebuyUntil, 1, MAX_LEVELS, 6),
    addonAt: clamp(c.addonAt, 0, MAX_LEVELS, 0), addonStack: clamp(c.addonStack, 1, 10000000, clamp(c.stack, sb * 20, 10000000, sb * 200)),
    ...cleanMoney(c),
    ...finalRules(c),
  };
}

// ---------- Grand Final ของ Season ----------

// seats = ชิงกี่คน, pool = มารอในห้องได้ถึงอันดับไหน, stack + คะแนน × per = ชิปตั้งต้น, from = เดือนแรกที่มีคืนชิง
export const FINAL = { seats: 6, pool: 10, stack: 10000, per: 50, from: '2027-01' };
const THAI = 7 * 36e5;
// เดือนตามเวลาไทยเสมอ เซิร์ฟเวอร์แจกไพ่ใช้เวลาสากล ถ้าคิดตามเวลาเครื่องจะนับทัวร์ช่วงเที่ยงคืนถึงเจ็ดโมงผิดเดือน
export const monthAt = t => new Date(t + THAI).toISOString().slice(0, 7);
export const monthSpan = key => { const [y, m] = key.split('-').map(Number); return { from: Date.UTC(y, m - 1, 1) - THAI, to: Date.UTC(y, m, 1) - THAI }; };
const isMonth = x => typeof x === 'string' && /^20\d\d-(0[1-9]|1[0-2])$/.test(x);
// ทุกคนเริ่มตามคะแนนที่ทำมา ไม่มีทางซื้อชิปเพิ่ม และเงินทั้งกองเป็นรางวัล
const finalRules = c => isMonth(c.final) && { final: c.final, stack: FINAL.stack, rebuyMax: 0, addonAt: 0, lateUntil: 0, earlyPct: 0, split: false, feePct: 0, bountyMode: 'off', bounty: 0, tix: 0, tixValue: 0, tixDays: 0 };

// ---------- เงินรางวัล (คิดยอดให้เฉยๆ เว็บไม่รับจ่ายเงิน) ----------

export const BOUNTY = ['off', 'fixed', 'pko', 'mystery'];

function cleanMoney(c) {
  const buyIn = clamp(c.buyIn, 0, 10000000, 0), bounty = clamp(c.bounty, 0, buyIn, 0);
  const payout = (Array.isArray(c.payout) ? c.payout : []).slice(0, 10).map(x => clamp(x, 1, 100, 1)), tix = clamp(c.tix, 0, MAX_ENTRIES - 1, 0);
  return {
    buyIn, addonCost: buyIn && clamp(c.addonCost, 0, 10000000, buyIn),
    payout: payout.reduce((a, b) => a + b, 0) === 100 ? payout.sort((a, b) => b - a) : [], payTable: cleanPay(c.payTable), // payout ว่าง = ดูจาก payTable ตามจำนวนคน
    bountyMode: bounty && BOUNTY.includes(c.bountyMode) ? c.bountyMode : 'off', bounty, // ค่าหัวหักจากค่าเข้า
    bubble: !!buyIn && !tix && !!c.bubble,
    tix, tixValue: tix && clamp(c.tixValue, 1, 10000000, 1000), tixDays: tix && clamp(c.tixDays, 1, 365, 90), // satellite: แจกตั๋วเข้างาน onsite อย่างน้อยกี่ใบ ใบละกี่บาท ใช้ได้กี่วัน (0 = ทัวร์ธรรมดา)
    feePct: buyIn ? cleanPct(c.feePct) : 0, // rake ของทัวร์ หักจากกองรางวัลก่อนแบ่ง ไม่แตะค่าหัว
  };
}

// แบ่งรางวัลตามจำนวนคน: [[ตั้งแต่กี่คน, [% ของที่ 1, 2, …]], …] คนน้อยกว่าแถวแรกใช้แถวแรก
export const PAY_TABLE = [[2, [100]], [5, [70, 30]], [6, [60, 30, 10]], [9, [50, 30, 20]], [13, [40, 27, 20, 13]]];
const OLD_PAY = [[2, [100]], [4, [65, 35]], [7, [50, 30, 20]], [13, [40, 27, 20, 13]]]; // ห้องที่เซฟไว้ก่อนมีตาราง ใช้แบบเดิมต่อ
export const PAY_ROWS = 12;
export const pctOk = a => Array.isArray(a) && a.length > 0 && a.length <= 10 && a.every(x => Number.isInteger(x) && x > 0) && sum(a, x => x) === 100;
export function cleanPay(t) {
  const rows = new Map();
  for (const r of Array.isArray(t) ? t.slice(0, PAY_ROWS) : []) if (Array.isArray(r) && pctOk(r[1])) rows.set(clamp(r[0], 2, MAX_ENTRIES, 2), [...r[1]].sort((a, b) => b - a));
  return rows.size ? [...rows].sort((a, b) => a[0] - b[0]) : PAY_TABLE;
}
export const payoutFor = (c, n) => c.payout.length ? c.payout : (c.payTable.filter(r => n >= r[0]).at(-1) || c.payTable[0])[1];

// แต้มต่อทัวร์: คนติดเงินกับ bubble ได้เท่าจำนวนคนที่จบอันดับไม่ดีกว่าเรา (นับตัวเอง) ที่ 1 บวก 3, ที่ 2 บวก 2, ที่ 3 บวก 1 คนอื่นได้ 1
export const fullPts = (n, place) => n - place + 1 + Math.max(0, 4 - place);
const NO_MONEY = { payout: [], payTable: PAY_TABLE };
export const inPoints = (c, n, place) => place <= payoutFor(c || NO_MONEY, n).length + 1; // c = null: ห้องที่ไม่ได้ตั้งเงินรางวัล ใช้ตารางมาตรฐาน
export const KO_MAX = 3; // ทัวร์ Bounty น็อกได้คนละ +1 ทุกอันดับ มีเพดานเพราะคน rebuy ถูกน็อกซ้ำได้
export const CHAMP_FROM = +new Date(2027, 0, 1); // ทัวร์ที่เริ่มตั้งแต่วันนี้ แชมป์ได้เพิ่มอีก 1 (รวมเป็นบวก 4) ใบผลเกมยังเก็บแต้มแบบเดิม บวกตอนคิดคะแนน
export const champPts = (place, at) => place === 1 && at >= CHAMP_FROM ? 1 : 0;
export const koPts = (bounty, kos) => bounty && bounty !== 'off' ? Math.min(KO_MAX, kos || 0) : 0;

// เงินรางวัลของอันดับ 1, 2, 3, … คนตกรอบก่อนติดรางวัลได้ค่าเข้าคืนจากกอง (ถ้าเปิดไว้)
export function prizeList(c, players, pool) {
  const pct = payoutFor(c, players).slice(0, Math.max(1, players)), all = sum(pct, x => x);
  const low = pct.at(-1);
  // ไม่เกินรางวัลต่ำสุด และถ้าเหลือแค่คนเดียวที่ไม่ติดรางวัล ไม่ต้องคืน (ไม่งั้นทุกคนได้หมด)
  const back = c.bubble && players > pct.length + 1 ? Math.min(c.buyIn, Math.floor(pool * low / (all + low))) : 0, rest = pool - back;
  const list = pct.map(x => Math.floor(rest * x / all));
  list[0] += rest - sum(list, x => x);
  return back ? [...list, back] : list;
}

// satellite: เงินกองครบราคาตั๋วอีกใบก็แจกเพิ่ม เงินที่เหลือจึงน้อยกว่าราคาตั๋วเสมอ และให้คนที่ตกรอบคนสุดท้าย
// ต้องมีคนไม่ได้ตั๋วอย่างน้อยหนึ่งคน ถ้าติดเพดานนี้แล้วเงินยังเหลือครบราคาตั๋ว คนที่ได้ตั๋วแบ่งกันเท่าๆ กัน (เศษไม่ถึงคนละบาทตัดทิ้ง) short = กองขาดอีกเท่าไรถึงพอค่าตั๋ว
export function ticketPlan({ tix, tixValue }, players, pool) {
  const n = Math.min(Math.max(1, players - 1), Math.max(tix, Math.floor(pool / tixValue))), over = pool - n * tixValue, each = over >= tixValue ? Math.floor(over / n) : 0, rest = each ? 0 : Math.max(0, over);
  return { n, each, rest, short: Math.max(0, -over), prizes: [...Array(n).fill(tixValue + each), ...(rest ? [rest] : [])] };
}

// แบ่งรางวัลที่เหลือ: chip = ทุกคนได้รางวัลต่ำสุดก่อน ที่เหลือแบ่งตามชิป, icm = ตามโอกาสจบแต่ละอันดับ
export function dealShares(stacks, prizes, method) {
  const n = stacks.length, chips = sum(stacks, x => x), pay = Array.from({ length: n }, (_, i) => prizes[i] || 0), total = sum(pay, x => x);
  const low = Math.min(...pay);
  let ev = stacks.map(x => low + (total - low * n) * x / chips);
  if (method === 'icm') {
    ev = Array(n).fill(0);
    const prob = new Float64Array(1 << n); // prob[ชุดคน] = โอกาสที่คนชุดนี้จองอันดับต้นๆ ครบพอดี
    prob[0] = 1;
    for (let set = 0; set < prob.length - 1; set++) {
      let left = chips, place = 0;
      for (let i = 0; i < n; i++) if (set >> i & 1) { left -= stacks[i]; place++; }
      for (let i = 0; i < n; i++) if (!(set >> i & 1)) {
        const p = prob[set] * stacks[i] / left;
        prob[set | 1 << i] += p; ev[i] += p * pay[place];
      }
    }
  }
  const out = ev.map(x => Math.floor(x + 1e-6));
  out[stacks.indexOf(Math.max(...stacks))] += total - sum(out, x => x);
  return out;
}

// Mystery: มูลค่าซอง n ใบ มากไปน้อย รวมกันเท่า fund พอดี ปัดเป็นเลขกลม เศษไปซองใหญ่สุด บอกทุกคนได้ตั้งแต่เริ่ม
const ENV_SIZE = [12, 6, 4, 3, 2, 2, 1, 1, 1, 1];
export function envelopes(n, fund, bounty) {
  if (n < 1) return [];
  const w = Array.from({ length: n }, (_, i) => ENV_SIZE[i] ?? [2, 1, 1][i % 3]).sort((a, b) => b - a), all = sum(w, x => x);
  const step = [1000, 500, 100, 50, 10, 5, 1].find(x => x <= bounty / 4) || 1;
  const list = w.map(x => Math.max(step, Math.floor(fund * x / all / step) * step));
  list[0] = fund - sum(list.slice(1), x => x);
  if (n > 1 && list[0] < list[1]) { list.fill(Math.floor(fund / n)); list[0] += fund % n; } // ค่าหัวน้อยจนแบ่งไม่ได้ ให้เท่ากันหมด
  return list;
}
const ENV_LEAD = 2700, ENV_SHOW = 4000, ENV_PICK = 12000; // ให้ดูไพ่ก่อน, ท่าเปิดซอง, เวลาเลือก

export const sbAt = (levels, i) => levels[i] ?? levels.at(-1) * 2 ** (i - levels.length + 1);

// ante ต่อคนราว 1/8 BB ปัดเป็นเลขกลม
export function roundAnte(bb) {
  const x = bb / 8, u = 10 ** Math.floor(Math.log10(Math.max(1, x)));
  return [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].map(k => Math.round(k * u)).reduce((a, b) => Math.abs(b - x) < Math.abs(a - x) ? b : a);
}
// ante ของ level (นับจาก 0): แบบ bb เป็นยอดที่ big blind จ่าย แบบ all เป็นยอดต่อคน ไม่เกิน 1 BB
export function anteAt(c, i) {
  const bb = sbAt(c.levels, i) * 2;
  return !c.anteFrom || i + 1 < c.anteFrom ? 0 : c.anteBy === 'all' ? Math.min(bb, c.antes?.[i] || roundAnte(bb)) : bb;
}

// เดาว่าอีกกี่นาทีจบและจบที่ level ไหน (นับจาก 1): ยิ่ง BB ใหญ่เทียบกับชิปทั้งโต๊ะ คนยิ่งตกรอบเร็ว
// ตัวเลขในสูตรได้จากให้บอทเล่นทัวร์จนจบราว 4,500 ครั้ง โครงสร้าง 18 แบบ 3-10 คน (คลาดเฉลี่ย 12%)
export function estimateLeft(c, n, chips, level, leftMs) {
  let need = .266 * n ** .15, min = 0, left = leftMs / 60000;
  for (let i = level; ; i++, left = c.levelMin) {
    const rate = (sbAt(c.levels, i) * 2 / chips) ** 1.15;
    if (rate * left >= need) return { min: min + need / rate, level: i + 1 };
    need -= rate * left; min += left;
    if (c.breakEvery && (i + 1) % c.breakEvery === 0) min += c.breakMin;
  }
}
// ก่อนเริ่ม: เผื่อชิปที่จะเพิ่มจากการซื้อใหม่ add-on และโบนัสคนมาก่อน
export function estimate(c, n) {
  const chips = n * (c.stack * (1 + .3 * Math.min(3, c.rebuyMax || 0) + (c.earlyPct || 0) / 100) + (c.addonAt ? c.addonStack * .7 : 0));
  return estimateLeft(c, n, chips, 0, c.levelMin * 60000);
}

// ห้องนี้นั่งพร้อมกันได้กี่คน
export const maxSeats = c => MAX_SEATS * (c.mode === 'tournament' && c.split ? MAX_TABLES : 1);

// กติกาเสริม เปลี่ยนระหว่างเล่นได้ (0/false = ปิด)
export function cleanRules(c = {}, cash = true) {
  return {
    sevenTwo: cash ? clamp(c.sevenTwo, 0, 50, 0) : 0, // กี่ BB ที่แต่ละคนจ่ายให้คนชนะด้วย 7-2 ต่างดอก
    bankSec: clamp(c.bankSec, 0, 300, 30), // เวลาสำรองของแต่ละคน
    bombEvery: cash ? clamp(c.bombEvery, 0, 100, 0) : 0,
    bombBB: clamp(c.bombBB, 1, 50, 5),
    straddle: cash && !!c.straddle,
    hud: !!c.hud, // แตะรูปแล้วเห็น VPIP กับ PFR ของเกมนี้
    runTwice: cash && !!c.runTwice,
    rabbit: c.rabbit !== false, // จบมือก่อนเปิดครบ 5 ใบ กดดูใบที่จะออกต่อได้ (ห้องเก่าไม่มีค่านี้ = เปิด)
    rakePct: cash ? cleanPct(c.rakePct) : 0, rakeCap: clamp(c.rakeCap, 0, 1000, 3), // หัก % จาก pot เข้าระบบ ไม่เกินกี่ BB ต่อมือ (0 = ไม่จำกัด)
    shuffleEvery: clamp(c.shuffleEvery, 0, 240, 0), shuffleBy: !cash && c.shuffleBy === 'level' ? 'level' : 'min', // สลับที่นั่งทุกกี่นาที/level
  };
}

// ชื่อตำแหน่งของคนที่ได้ไพ่มือนี้ { id: 'BTN' } นับวนจาก button
export function positions(players, btn) {
  const ps = players.filter(p => p.inHand && p.seat != null).sort((a, b) => a.seat - b.seat), i = ps.findIndex(p => p.seat === btn), n = ps.length;
  if (i < 0 || n < 2) return {};
  const early = Math.max(0, n - 6), mid = n - 3 - early; // mid = ที่นั่งท้ายๆ ก่อน button ส่วนคนแรกที่พูดเป็น UTG เสมอ (เหลือ 4 คนเป็น CO)
  const rest = [...Array.from({ length: early }, (_, k) => k ? `UTG+${k}` : 'UTG'), ...['LJ', 'HJ', 'CO'].slice(3 - Math.max(0, mid))];
  if (!early && mid > 1) rest[0] = 'UTG';
  const names = n === 2 ? ['BTN', 'BB'] : ['BTN', 'SB', 'BB', ...rest];
  return Object.fromEntries(names.map((x, k) => [ps[(i + k) % n].id, x]));
}

export const is72o = ([a, b]) => a[1] !== b[1] && [a[0], b[0]].sort().join('') === '27';

export const cleanName = n => String(n ?? '').replace(/\s+/g, ' ').trim().slice(0, 16) || 'ไม่มีชื่อ';
const sum = (arr, f) => arr.reduce((t, x) => t + f(x), 0);

const LOG_BYTES = 1800, bytes = new TextEncoder();
const RUNOUT_MS = 2400; // all-in แล้วเว้นก่อนเปิดไพ่ใบถัดไป ให้ทันอ่านโอกาสชนะ
const START_MAX = 30 * 86400000; // ตั้งเวลาเริ่มล่วงหน้าได้ไม่เกิน 30 วัน
const GO_MS = 30000; // คนครบแล้วนับถอยหลังเท่านี้ก่อนเริ่มเอง ให้ทันตั้งตัว

// แบ่งคนเป็นสองโต๊ะให้ชิปเฉลี่ยใกล้กันที่สุด คืนลำดับของคนที่ไปโต๊ะ 2 (ถ้าดีเท่ากันหลายแบบ สุ่มเอา)
export function halves(chips) {
  const n = chips.length, k = n >> 1, order = chips.map((_, i) => i), want = sum(chips, x => x) * k / n, cur = [];
  for (let i = n - 1; i > 0; i--) { const j = randomInt(i + 1); [order[i], order[j]] = [order[j], order[i]]; }
  let best = Infinity, pick = [];
  const go = (from, left, total) => {
    if (!left) { const d = Math.abs(total - want); if (d < best - 1e-6) { best = d; pick = [...cur]; } return; }
    for (let j = from; j <= n - left && best > 1e-6; j++) { cur.push(order[j]); go(j + 1, left - 1, total + chips[order[j]]); cur.pop(); }
  };
  go(0, k, 0);
  return new Set(pick);
}

// ของแต่ละโต๊ะ นอกนั้นเป็นของทั้งทัวร์ (คน คิว เงิน นาฬิกา blind) โต๊ะแรกเก็บไว้ใน state ตรงๆ โต๊ะสองอยู่ใน state.side
const freshSide = s => ({
  handNo: 0, street: null, board: [], board2: null, deck: [], btn: null, sbSeat: null, bbSeat: null, sb: 0, bb: 0, curBet: 0, minRaise: 0,
  turn: null, turnNo: 100000, deadline: null, turnMs: 0, backNo: null, nextAt: null, result: null, vote: null, runs: 0, bankOn: false, acts: [],
  ante: 0, each: 0, handLevel: s.handLevel, runAt: null, rabbit: null, bomb: false, log: [], shuffleAt: null, shuffleLv: s.level, shuffled: 0,
});
const OWN = new Set(Object.keys(freshSide({})));

export class Table {
  constructor(state, main = null) {
    this.main = main || this; this.no = main ? 1 : 0;
    if (main) {
      this.s = new Proxy({}, {
        get: (_, k) => OWN.has(k) ? main.s.side[k] : main.s[k],
        set: (_, k, v) => { (OWN.has(k) ? main.s.side : main.s)[k] = v; return true; },
      });
      return;
    }
    // เติมช่องที่ห้องซึ่งเซฟไว้ก่อนอัปเดตยังไม่มี
    this.s = { bomb: false, bombNext: false, board2: null, vote: null, runs: 0, bankOn: false, newRules: null, acts: [], history: [],
      ante: 0, each: 0, handLevel: state.level, breakDue: null, breakEnds: null, addonOpen: false, addonOnly: false, addonGo: null, waitEnds: null, outNo: 100, queue: [], deal: null, dealAsk: null, dealHand: null, dealt: null, env: null, season: { no: 0, rows: {} },
      runAt: null, rabbit: null, rec: null, reel: null, recap: null, chat: [], shuffleAt: null, shuffleLv: 0, shuffled: 0, rake: 0, accounts: {}, statsOn: null, desk: false, startAt: null, startLate: false, startMin: null, startGo: null, side: null, calm: null, round: null, tally: {}, ...state }; // tally = { id: [มือ, VPIP, PFR] ของเกมนี้ }, rec = สถิติของเกมนี้, reel = จดไว้ทำไฮไลต์, recap = ไฮไลต์ของทัวร์ล่าสุด, calm = เพิ่งจัดโต๊ะใหม่ แจกได้เมื่อไร, round = มือที่แจกพร้อมกันสองโต๊ะตอนใกล้ได้เงิน, accounts = token -> บัญชี
    this.s.cfg = cleanConfig({ payTable: OLD_PAY, ...this.s.cfg });
    for (const p of this.s.players) {
      p.tb ??= 0; p.bank ??= this.s.cfg.bankSec * 1000; p.straddle ??= false;
      p.head ??= 0; p.won ??= 0; p.kos ??= 0; p.buys ??= 0; p.keepTill ??= null; p.addon ??= null; p.noRebuy ??= false;
      if (p.out === undefined) p.out = p.place > 1 ? 100 - p.place : null;
      if (p.tops === undefined) { p.tops = 0; if (this.cash) p.buys = Math.max(0, Math.floor(p.bought / this.s.cfg.stack) - 1); } // ห้องเก่าไม่ได้นับไว้ ประมาณจากยอดที่ซื้อ
    }
  }

  static create(cfg) {
    return new Table({
      cfg: cleanConfig(cfg), phase: 'lobby', pausedAt: null, players: [], nextId: 1,
      handNo: 0, street: null, board: [], deck: [], btn: null, sbSeat: null, bbSeat: null,
      sb: 0, bb: 0, curBet: 0, minRaise: 0, turn: null, turnNo: 0, deadline: null, turnMs: 0,
      nextAt: null, level: 0, levelEnds: null, result: null, log: [],
    });
  }

  get cash() { return this.s.cfg.mode === 'cash'; }
  get midHand() { return STREETS.includes(this.s.street); }
  byId(id) { return this.s.players.find(p => p.id === id); }
  byToken(t) { return this.s.players.find(p => p.token === t); }
  get tables() { const { main } = this; return main.s.side ? [main, main.pair ??= new Table(null, main)] : [main]; }
  at(p) { return this.tables[p?.tb] || this.main; } // โต๊ะที่คนนี้นั่ง
  here() { return this.s.players.filter(p => p.tb === this.no); }
  sitting() { return this.s.players.filter(p => p.seat != null); } // ทุกโต๊ะ
  seated() { return this.here().filter(p => p.seat != null).sort((a, b) => a.seat - b.seat); }
  get idle() { return this.s.street === null && this.s.nextAt == null; }
  alive() { return this.seated().filter(p => p.inHand && !p.folded); }
  blindsAt(level) {
    const { cfg } = this.s;
    if (this.cash) return { sb: cfg.sb, bb: cfg.bb, ante: 0 };
    const sb = sbAt(cfg.levels, level);
    return { sb, bb: sb * 2, ante: anteAt(cfg, level) };
  }
  log(text) { this.s.log.push(text); if (this.s.log.length > 40) this.s.log.shift(); }
  tell(text) { for (const t of this.tables) t.log(text); } // เรื่องของทั้งทัวร์
  // เหตุการณ์ล่าสุดที่ส่งให้ทุกจอ 15 บรรทัด น้อยกว่านั้นถ้าบรรทัดยาวมาก (แบ่งกองกันหลายคน) เพราะข้อความหนึ่งมีได้ไม่เกิน 16 KB
  recent() {
    const out = [];
    let left = LOG_BYTES;
    for (const x of this.s.log.slice(-15).reverse()) { left -= bytes.encode(JSON.stringify(x)).length; if (left < 0) break; out.unshift(x); }
    return out;
  }

  // เลื่อนเวลาทุกตัว (ใช้ตอนเลิกพัก หรือเจ้าห้องรีเฟรชหน้า)
  shift(ms) {
    for (const k of ['pausedAt', 'levelEnds', 'breakEnds', 'addonGo', 'waitEnds', 'calm']) if (this.s[k] != null) this.s[k] += ms;
    for (const t of this.tables) for (const k of ['deadline', 'nextAt', 'shuffleAt']) if (t.s[k] != null) t.s[k] += ms;
    for (const p of this.s.players) if (p.keepTill != null) p.keepTill += ms;
    if (this.s.deal) { this.s.deal.at += ms; this.s.deal.ends += ms; }
  }

  // ---------- คนเข้าออก ----------

  // ช่วงเข้าสาย/ซื้อใหม่นับตาม level ของมือล่าสุด จึงยังเปิดอยู่จนกว่าจะแจกมือแรกของ level ถัดไป (ครบทุกโต๊ะ)
  get dealtLevel() { return Math.min(...this.tables.map(t => t.s.handLevel)); }
  get lateOpen() { return !this.cash && this.s.phase === 'playing' && this.dealtLevel < this.s.cfg.lateUntil; }
  get rebuyOpen() { const { cfg } = this.s; return !this.cash && this.s.phase === 'playing' && cfg.rebuyMax > 0 && this.dealtLevel < cfg.rebuyUntil; }
  canSeatNew() { return this.s.phase === 'lobby' || (this.cash && this.s.phase === 'playing') || this.lateOpen; }

  join(token, name, now = 0) {
    const p = this.byToken(token), q = this.s.queue.find(x => x.token === token);
    if (q) { q.conn = true; q.name = cleanName(name); }
    if (p) { p.name = cleanName(name); p.conn = true; return p; }
    const spot = this.canEnter(token) && !this.waiting().length ? this.takeSeat(now) : null; // มีคนต่อคิวอยู่ ห้ามแซง
    if (spot) return this.addPlayer(token, name, spot);
    if (this.canSplit && this.s.phase === 'playing') this.enqueue(token, name, now); // จบมือนี้แล้วแยกโต๊ะ จะได้นั่งเอง
    return null;
  }

  addPlayer(token, name, spot) {
    const s = this.s, p = {
      id: 'p' + s.nextId++, token, name: cleanName(name), ...spot, conn: true, straddle: false, ...this.freshEntry(),
    };
    s.players.push(p);
    this.fillEnv();
    this.tell(line`${p.name} เข้าโต๊ะ`);
    this.rank();
    return p;
  }

  freshEntry() {
    const { cfg } = this.s;
    return {
      stack: cfg.stack, bought: cfg.stack, sitOut: false, leaving: false, timeouts: 0, bank: cfg.bankSec * 1000,
      place: null, out: null, keepTill: null, head: cfg.bounty || 0, won: 0, kos: 0, buys: 0, tops: 0, addon: null, noRebuy: false, boo: null, ...this.blankHand(), // out = ลำดับที่ตกรอบ, boo = ชื่อผีลำดับที่, buys = ซื้อใหม่ตอนชิปหมดกี่ครั้ง, tops = เติมชิปกี่ครั้ง (cash)
    };
  }

  blankHand() {
    return { inHand: false, folded: false, allIn: false, bet: 0, total: 0, acted: false, cards: [], show: false, pick: [false, false], last: '', startStack: 0 };
  }

  // มาก่อนเริ่มได้ชิปเพิ่ม (ซื้อใหม่ไม่ได้ซ้ำ)
  earlyBird(p) {
    const n = Math.round(this.s.cfg.stack * this.s.cfg.earlyPct / 100);
    p.stack += n; p.bought += n;
  }

  // ที่ว่างแบบสุ่ม เลือกเองไม่ได้
  freeSeat() {
    const taken = new Set(this.here().map(p => p.seat)), free = Array.from({ length: MAX_SEATS }, (_, i) => i).filter(i => !taken.has(i));
    return free.length ? free[randomInt(free.length)] : null;
  }

  // สุ่มที่นั่งใหม่ทั้งโต๊ะ กระจายให้ห่างเท่าๆ กัน และสุ่ม BB โดยไม่ให้คนที่เพิ่งเป็น BB โดนซ้ำ
  shuffleSeats() {
    const s = this.s, ps = this.seated(), last = ps.find(p => p.seat === s.bbSeat);
    for (let i = ps.length - 1; i > 0; i--) { const j = randomInt(i + 1); [ps[i], ps[j]] = [ps[j], ps[i]]; }
    ps.forEach((p, i) => { p.seat = Math.floor(i * MAX_SEATS / ps.length); });
    const next = ps.filter(p => this.canPlay(p) && p !== last);
    if (next.length) s.bbSeat = next[randomInt(next.length)].seat - 1; // BB คือคนแรกที่นั่งถัดจากเลขนี้
    s.shuffled = -1; // มือถัดไป
  }

  shuffleDue(now) {
    const s = this.s, { shuffleEvery: every, shuffleBy } = s.cfg;
    if (!every) { s.shuffleAt = null; s.shuffleLv = s.level; return false; }
    if (shuffleBy === 'level') {
      if (s.level - s.shuffleLv < every) return false;
      s.shuffleLv = s.level;
      return true;
    }
    const due = s.shuffleAt != null && now >= s.shuffleAt;
    if (due || s.shuffleAt == null) s.shuffleAt = now + every * 60000;
    return due;
  }

  // ---------- คิวรอที่นั่ง ----------

  waiting() { return this.s.queue.filter(q => q.conn); }

  // ตอนนี้มีสิทธิ์ลงเล่นไหม ไม่สนว่ามีที่ว่างหรือเปล่า
  canEnter(token) {
    const p = this.byToken(token);
    if (this.s.cfg.final && !this.seedOf?.(token)) return false; // Grand Final เฉพาะอันดับต้นๆ ของเดือน (net.js บอกว่าใครอันดับอะไร)
    if (this.cash || this.s.phase === 'lobby') return this.canSeatNew() && p?.seat == null;
    return p ? p.seat == null && this.canReenter(p) : this.lateOpen && this.s.players.length < MAX_ENTRIES;
  }

  // ที่นั่งในโต๊ะที่คนน้อยกว่า { tb, seat } ก่อนเริ่มทัวร์ ถ้าโต๊ะแรกเต็มก็เปิดโต๊ะสองเลย
  takeSeat(now) {
    if (this.canSplit && this.s.phase === 'lobby' && this.freeSeat() == null) this.split();
    const list = this.tables.map(t => [t, t.living().length]).sort((a, b) => a[1] - b[1]);
    for (const [t] of list) { const seat = t.openSeat(now); if (seat != null) return { tb: t.no, seat }; }
    return null;
  }

  // ที่ว่าง หรือที่ของคนตกรอบ: คนที่ซื้อใหม่ไม่ได้แล้วคืนก่อน คนที่ยังไม่ตัดสินใจมีเวลา SEAT_MS
  openSeat(now) {
    const free = this.freeSeat();
    if (free != null || this.cash || this.s.phase !== 'playing') return free;
    const gone = p => !this.canReenter(p) || p.noRebuy;
    const p = this.here().filter(x => x.seat != null && x.out != null && !x.inHand && (gone(x) || now >= x.keepTill))
      .sort((a, b) => gone(b) - gone(a) || a.out - b.out)[0];
    if (!p) return null;
    const { seat } = p;
    p.seat = null; p.noRebuy = true;
    return seat;
  }

  enqueue(token, name, now) {
    const s = this.s;
    if (s.queue.length >= 30 || s.queue.some(q => q.token === token) || !this.canEnter(token)) return false;
    s.queue.push({ token, name: cleanName(name), conn: true });
    this.fill(now);
    return true;
  }

  unqueue(token) {
    const n = this.s.queue.length;
    this.s.queue = this.s.queue.filter(q => q.token !== token);
    return this.s.queue.length < n;
  }

  // ย้ายที่นั่ง คิว และคะแนนสะสมไปผูกกับอีกเครื่องของคนเดิม
  retoken(from, to) {
    const { players, queue, season } = this.s;
    for (const x of [...players, ...queue]) if (x.token === from) x.token = to;
    if (season.rows[from] && !season.rows[to]) { season.rows[to] = season.rows[from]; delete season.rows[from]; }
  }

  offline(token) {
    for (const x of [this.byToken(token), this.s.queue.find(q => q.token === token)]) if (x) x.conn = false;
  }

  // ให้คนหัวคิวนั่งเมื่อมีที่ (คนที่หลุดอยู่ถูกข้าม แต่ยังเก็บลำดับไว้)
  fill(now) {
    const s = this.s, before = s.queue.length;
    if (!before || s.phase === 'finished') return false;
    s.queue = s.queue.filter(q => this.canEnter(q.token));
    for (const q of this.waiting()) {
      const spot = this.takeSeat(now), p = this.byToken(q.token);
      if (!spot) break;
      this.unqueue(q.token);
      if (!p) { const x = this.addPlayer(q.token, q.name, spot); if (q.early) this.earlyBird(x); }
      else {
        Object.assign(p, spot); p.leaving = p.sitOut = false;
        if (this.cash) this.log(line`${p.name} กลับเข้าโต๊ะ`); else this.reenter(p);
      }
    }
    return s.queue.length !== before;
  }

  // แตะที่ว่าง: เข้ามานั่ง หรือกลับมานั่งหลังลุกไป ระบบสุ่มที่ให้ คนที่นั่งอยู่แล้วย้ายเองไม่ได้
  sit(token, name, now = 0) {
    const p = this.byToken(token);
    if (p?.seat == null && this.waiting().length) return this.enqueue(token, name, now);
    if (!p) return !!this.join(token, name, now);
    if (p.seat != null || !this.canSeatNew() || (p.inHand && this.s.street)) return false;
    if (!this.cash && this.s.phase !== 'lobby') return false; // ทัวร์เริ่มแล้วห้ามย้ายที่
    const free = this.freeSeat();
    if (free == null) return false;
    this.log(line`${p.name} กลับเข้าโต๊ะ`);
    p.seat = free; p.leaving = false; p.sitOut = false;
    return true;
  }

  leave(id, now) {
    const p = this.byId(id), s = this.s;
    if (!p || p.seat == null) return false;
    if (s.phase === 'lobby') { s.players = s.players.filter(x => x !== p); this.tidyLobby(); return true; }
    if (!this.cash) return this.sitOut(id, true, now);
    if (this.midHand && p.inHand) {
      p.leaving = true;
      if (s.vote) this.voteTwice(id, false, now);
      // ถ้าเหลือแค่รอเปิดไพ่ (อีกฝั่ง all-in แล้ว) ไม่ต้องหมอบ ยังมีสิทธิ์ในกอง
      const locked = s.turn == null && this.alive().filter(x => !x.allIn).length <= 1;
      if (!p.folded && !p.allIn && !locked) {
        p.folded = true; p.last = 'Fold';
        const cur = this.byId(s.turn);
        if (cur === p || this.alive().length === 1) this.advance(now, p.seat);
        else if (cur && !this.needsAction(cur)) this.advance(now, cur.seat);
      }
    } else this.standUp(p);
    return true;
  }

  standUp(p) {
    p.seat = null; p.leaving = false;
    Object.assign(p, this.blankHand());
    this.log(line`${p.name} ลุกจากโต๊ะ (${p.stack})`);
  }

  sitOut(id, on, now) {
    const p = this.byId(id), { s } = this.at(p);
    if (!p || p.seat == null || s.phase !== 'playing') return false;
    p.sitOut = !!on; p.timeouts = 0;
    if (s.turn === p.id && s.pausedAt == null) {
      if (on) this.at(p).stopBank(now);
      if (on) s.deadline = Math.min(s.deadline, now + 1000);
    }
    return true;
  }

  rebuy(id, now = 0) {
    const p = this.byId(id), s = this.s;
    if (!this.cash) return p && p.seat == null ? this.enqueue(p.token, p.name, now) : this.reenter(p);
    if (s.phase !== 'playing' || !p || p.seat == null) return false;
    if ((this.midHand && p.inHand) || p.stack >= s.cfg.stack) return false;
    const add = s.cfg.stack - p.stack;
    if (p.stack) { p.tops++; this.log(line`${p.name} เติมชิป ${add}`); } else { p.buys++; this.log(line`${p.name} ซื้อใหม่ ${add} (ครั้งที่ ${p.buys})`); }
    p.stack += add; p.bought += add; p.sitOut = false;
    return true;
  }

  // ---------- ทัวร์: ซื้อใหม่ / add-on / พักเบรก / อันดับ ----------

  canReenter(p) { return !!p && this.rebuyOpen && p.out != null && p.buys < this.s.cfg.rebuyMax; }

  reenter(p) {
    if (!this.canReenter(p)) return false;
    const { stack } = this.s.cfg;
    Object.assign(p, { stack, out: null, head: this.s.cfg.bounty, noRebuy: false, boo: null, sitOut: false, timeouts: 0, allIn: false });
    p.bought += stack; p.buys++;
    this.fillEnv();
    this.tell(line`${p.name} ซื้อใหม่ ${stack} (ครั้งที่ ${p.buys})`);
    this.rank();
    return true;
  }

  skipRebuy(id) {
    const p = this.byId(id);
    if (!this.canReenter(p) || p.noRebuy) return false;
    p.noRebuy = true;
    this.rank();
    return true;
  }

  canAddon(p) { return !!p && this.s.addonOpen && p.stack > 0 && p.addon == null; }

  // เลือกไปแล้วแต่ยังไม่เริ่มเล่นต่อ เปลี่ยนใจได้ ชิปยังไม่ขยับเพราะยังไม่แจกไพ่
  canSwap(p) { return !!p && this.s.addonOpen && p.stack > 0 && p.addon != null; }

  takeAddon(id, yes, now) {
    const p = this.byId(id), n = this.s.cfg.addonStack, had = !!p?.addon;
    if (!this.canAddon(p) && !(this.canSwap(p) && had !== !!yes)) return false;
    p.addon = !!yes;
    if (yes) { p.stack += n; p.bought += n; this.tell(line`${p.name} ซื้อ add-on ${n}`); }
    else if (had) { p.stack -= n; p.bought -= n; this.tell(line`${p.name} ยกเลิก add-on ${n}`); }
    this.s.addonGo = null; // ทุกครั้งที่มีคนเลือกหรือเปลี่ยนใจ เริ่มนับถอยหลังใหม่
    this.clockAddon(this.s.pausedAt ?? now);
    return true;
  }

  // เลือกครบหรือยัง ช่วง add-on ล้วนๆ ไม่รอคนที่หลุดหรือไม่อยู่
  // ถ้าตรงกับพักเบรก คนปิดจอไปเข้าห้องน้ำยังนับว่าไม่ได้เลือก ไม่งั้นเบรกจบก่อนเขากลับมา
  get addonDone() {
    const ps = this.sitting().filter(p => p.stack > 0 && !p.sitOut), { addonOnly } = this.s;
    return !this.deciding().length && !ps.some(p => p.addon == null && (p.conn || !addonOnly)) && (addonOnly || ps.length > 0);
  }

  // เลือกครบแล้วนับถอยหลังสั้นๆ ก่อนเล่นต่อ มีคนกลับมาและยังไม่ได้เลือกก็หยุดนับ คืน true ถ้าเปลี่ยน
  clockAddon(now) {
    const { s } = this, go = s.addonOpen && this.addonDone ? s.addonGo ?? now + ADDON_GO_MS : null;
    if (go === s.addonGo) return false;
    s.addonGo = go;
    return true;
  }

  // คนที่ตกรอบแต่ยังมีสิทธิ์ซื้อใหม่และยังไม่ได้บอกว่าไม่ซื้อ
  deciding() { return this.s.players.filter(p => this.canReenter(p) && p.conn && !p.noRebuy); }

  // อันดับคิดใหม่ทุกครั้ง เพราะมีคนซื้อใหม่หรือเข้าสายได้ คนตกรอบทีหลังได้อันดับดีกว่า
  rank(final = false) {
    if (this.cash || this.s.phase === 'lobby') return;
    const ps = this.s.players, live = ps.filter(p => p.out == null);
    for (const p of live) p.place = live.length === 1 && (final || !this.deciding().length) ? 1 : null;
    ps.filter(p => p.out != null).sort((a, b) => b.out - a.out).forEach((p, i) => { p.place = live.length + 1 + i; });
  }

  // ---------- ทัวร์: รางวัล / ค่าหัว / ตกลงแบ่งรางวัล ----------

  // ปิดรับครบทุกอย่างแล้ว: ยอดกองและอันดับจะไม่ขยับอีก
  get closed() {
    const { s } = this, { addonAt } = s.cfg;
    return s.phase === 'finished' || (s.phase === 'playing' && !this.lateOpen && !this.rebuyOpen && !s.addonOpen && !s.breakDue?.addon && !(addonAt && s.level < addonAt));
  }
  get live() { return this.s.players.filter(p => p.out == null); }

  // เงินค่าหัวที่จ่ายเข้ามาแล้วแต่ยังไม่มีใครได้ (ใช้กับ Mystery)
  bountyFund() { const { players, cfg } = this.s; return sum(players, p => (1 + p.buys) * cfg.bounty - p.won); }

  money() {
    const s = this.s, c = s.cfg;
    if (this.cash || !(c.buyIn || c.tix)) return null;
    const ps = s.phase === 'lobby' ? s.players.filter(p => p.conn) : s.players; // ก่อนเริ่ม นับเฉพาะคนที่อยู่ในห้องตอนนี้
    const entries = sum(ps, p => 1 + p.buys), perEntry = c.buyIn - (c.bountyMode === 'off' ? 0 : c.bounty);
    const gross = entries * perEntry + s.players.filter(p => p.addon).length * c.addonCost, fee = Math.floor(gross * c.feePct / 100), pool = gross - fee;
    const plan = c.tix ? ticketPlan(c, ps.length, pool) : null, prizes = plan?.prizes || prizeList(c, ps.length, pool), prize = {};
    if (this.closed) for (const p of s.players) if (p.place) prize[p.id] = s.dealt?.shares[p.id] ?? prizes[p.place - 1] ?? 0;
    return { entries, pool, fee, prizes, prize, ...(plan && { tix: plan.n, each: plan.each, short: plan.short }) };
  }
  // จบที่อันดับนี้หรือดีกว่าได้เงินหรือตั๋ว
  get paidPlaces() { const n = this.s.players.length; return Math.min(n, this.s.cfg.tix ? this.money().prizes.length : payoutFor(this.s.cfg, n).length); }
  // satellite: เหลือคนไม่เกินจำนวนตั๋ว และไม่มีใครรอซื้อใหม่หรือรอที่นั่ง จบได้เลย ไม่ต้องรอปิดรับ (เหมือนทัวร์ธรรมดาที่เหลือคนเดียว)
  get ticketsOut() { return !this.cash && this.s.cfg.tix > 0 && this.s.phase === 'playing' && this.live.length <= this.money().tix && !this.deciding().length && !this.waiting().length; }

  // ให้ค่าหัวกับคนที่ชนะกองสุดท้ายที่คนตกรอบมีสิทธิ์ ชนะร่วมกันก็หารกัน
  payKnockout(p, winners) {
    const { bountyMode: mode } = this.s.cfg, k = winners.length;
    for (const w of winners) w.kos++;
    if (mode === 'off' || !k) return null;
    if (mode === 'mystery') { p.head = 0; return { id: p.id, by: winners.map(w => w.id), who: winners.find(w => w.conn && !w.sitOut)?.id ?? null }; } // ยอดรู้ตอนเปิดซอง
    const total = p.head;
    const cash = mode === 'pko' ? Math.ceil(total / 2) : total, up = total - cash;
    const part = (n, i) => Math.floor(n / k) + (i < n % k ? 1 : 0);
    winners.forEach((w, i) => { w.won += part(cash, i); w.head += part(up, i); });
    p.head = 0;
    return { id: p.id, total, by: winners.map((w, i) => ({ id: w.id, cash: part(cash, i), up: part(up, i) })) };
  }

  // ซองของทัวร์มีเท่าจำนวนการซื้อเข้า เข้าสายหรือซื้อใหม่เพิ่มซองละหนึ่งค่าหัว ลำดับสุ่มใหม่ทุกครั้งที่เพิ่ม ห้ามส่งลำดับให้ผู้เล่น
  fillEnv() {
    const s = this.s, { bountyMode, bounty } = s.cfg, n = sum(s.players, p => 1 + p.buys), left = this.live.length;
    if (this.cash || s.phase !== 'playing' || bountyMode !== 'mystery' || s.env?.length >= n) return;
    s.env ??= [...Array(n - left).fill({ v: 0, to: '?' }), ...envelopes(left, this.bountyFund(), bounty).map(v => ({ v, to: null }))]; // '?' = ห้องที่เซฟไว้ก่อนมีซอง เปิดไปแล้ว
    while (s.env.length < n) s.env.push({ v: bounty, to: null });
    const shut = s.env.filter(e => !e.to);
    for (let i = shut.length - 1; i > 0; i--) { const j = randomInt(i + 1); [shut[i].v, shut[j].v] = [shut[j].v, shut[i].v]; }
  }

  // เปิดซองที่ i ให้คนที่น็อก ไม่ระบุคือสุ่ม ชนะร่วมกันก็หารกัน
  openEnv({ id, by }, i) {
    const s = this.s, shut = s.env.flatMap((e, k) => e.to ? [] : [k]), slot = i ?? shut[randomInt(shut.length)], e = s.env[slot];
    const total = e.v, cash = by.map((_, k) => Math.floor(total / by.length) + (k < total % by.length ? 1 : 0));
    e.to = id;
    by.forEach((x, k) => { this.byId(x).won += cash[k]; });
    (s.result.kos ??= []).push({ id, total, slot, by: by.map((x, k) => ({ id: x, cash: cash[k], up: 0 })) });
    this.log(line`${by.map(x => this.byId(x).name).join(', ')} น็อก ${this.byId(id).name} ได้ค่าหัว ${total}`);
  }

  // ซองที่กำลังรอให้เลือก หมดเวลาแล้วสุ่มให้ แล้วเว้นให้ดูท่าเปิดซอง
  takeEnv(i, now) {
    const s = this.s, { picks } = s.result;
    this.openEnv(picks.shift(), i);
    s.nextAt = now + ENV_SHOW + (picks.length ? ENV_PICK : 500);
  }

  pickEnv(id, i, now) {
    const t = this.at(this.byId(id)), { s } = t, k = s.street === 'end' && s.result?.picks?.[0];
    if (!k || k.who !== id || s.pausedAt != null || !Number.isInteger(i) || !s.env[i] || s.env[i].to) return false;
    t.takeEnv(i, now);
    return true;
  }

  canDeal(p) {
    const s = this.s;
    return !this.cash && s.phase === 'playing' && !s.side && s.cfg.buyIn > 0 && !s.cfg.tix && !!p && p.out == null && this.closed && this.live.length > 1
      && !s.deal && !s.dealAsk && (s.dealHand == null || s.handNo >= s.dealHand + 3); // ถูกปฏิเสธแล้วเว้น 3 มือ
  }

  askDeal(id, method) {
    if (!this.canDeal(this.byId(id)) || !['icm', 'chip'].includes(method)) return false;
    this.s.dealAsk = { by: id, method };
    this.log(line`${this.byId(id).name} ขอตกลงแบ่งรางวัล`);
    return true;
  }

  openDeal(now) {
    const s = this.s, { by, method } = s.dealAsk, live = this.live;
    s.dealAsk = null;
    if (live.length < 2 || !live.some(p => p.id === by)) return false;
    const got = dealShares(live.map(p => p.stack), this.money().prizes, method);
    s.deal = { by, method, shares: Object.fromEntries(live.map((p, i) => [p.id, got[i]])), yes: [by], at: now, ends: now + 60000 };
    return true;
  }

  answerDeal(id, yes, now) {
    const { s } = this, d = s.deal;
    if (!d || s.pausedAt != null || now >= d.ends || !(id in d.shares) || (yes && d.yes.includes(id))) return false;
    if (!yes) { this.dropDeal(now, line`${this.byId(id).name} ไม่รับข้อตกลง เล่นต่อ`); return true; }
    d.yes.push(id);
    if (d.yes.length === this.live.length) {
      s.dealt = { method: d.method, shares: d.shares }; s.deal = null;
      this.live.sort((a, b) => a.stack - b.stack || a.seat - b.seat).slice(0, -1).forEach(p => { p.out = ++s.outNo; }); // อันดับตามชิป
      this.log(line`ทุกคนตกลงแบ่งรางวัล`);
      this.finish(now);
    }
    return true;
  }

  dropDeal(now, why) {
    const s = this.s;
    if (s.levelEnds != null) s.levelEnds += now - s.deal.at; // เวลาที่คุยกันไม่นับเป็นเวลา level
    s.deal = null; s.dealHand = s.handNo;
    this.log(why);
  }

  // ---------- คะแนนสะสมข้ามทัวร์ในห้องเดียวกัน ----------

  score(now = 0) {
    const s = this.s, at = s.rec?.at ?? now, n = s.players.length, m = this.money(), c = s.cfg;
    s.season.no++;
    for (const p of s.players) {
      const r = s.season.rows[p.token] ??= { played: 0, wins: 0, pts: 0, kos: 0, net: 0 };
      r.name = p.name; r.played++; r.kos += p.kos;
      r.wins += p.place === 1 ? 1 : 0;
      const itm = m && ((s.dealt && p.id in s.dealt.shares) || p.place <= this.paidPlaces);
      if (m) { r.prized = (r.prized || 0) + 1; r.itm = (r.itm || 0) + (itm ? 1 : 0); } // ห้องที่เซฟไว้ก่อนมีช่องนี้ นับ %ITM จากทัวร์ถัดไป
      r.pts += itm || (c.tix ? p.place === this.paidPlaces + 1 : inPoints(m && c, n, p.place)) ? fullPts(n, p.place) : 1;
      r.pts += koPts(c.bountyMode, p.kos) + champPts(p.place, at);
      if (m) r.net += this.prizeOf(p) + (c.bountyMode === 'off' ? 0 : p.won) - (1 + p.buys) * c.buyIn - (p.addon ? c.addonCost : 0);
    }
  }

  // รางวัลตามอันดับสุดท้าย (เรียกตอนทัวร์จบ)
  prizeOf(p) { return this.s.dealt?.shares[p.id] ?? this.money().prizes[p.place - 1] ?? 0; }

  // เงินสุทธิส่งให้เจ้าตัวคนเดียว
  seasonFor(token) {
    const { no, rows } = this.s.season;
    return { no, rows: Object.entries(rows).map(([t, r]) => ({ ...r, me: t === token, net: t === token ? r.net : null })).sort((a, b) => b.pts - a.pts || b.wins - a.wins).slice(0, 60) };
  }

  clearSeason() { this.s.season = { no: 0, rows: {} }; return true; }

  endBreak(now) {
    if (this.s.breakEnds == null || this.s.pausedAt != null) return false;
    this.s.breakEnds = now; this.s.addonOnly = false;
    return true;
  }

  // ---------- ทัวร์สองโต๊ะ ----------

  get canSplit() { const { s } = this; return !this.cash && s.cfg.split && !s.side; }
  living() { return this.here().filter(p => p.out == null); } // คนที่ยังไม่ตกรอบในโต๊ะนี้
  // โต๊ะเดียวแล้วมีคนรอจนเกินที่นั่ง
  get crowded() { return this.canSplit && this.live.length + this.waiting().length > MAX_SEATS; }
  // สองโต๊ะแล้วเหลือพอนั่งโต๊ะเดียว เผื่อที่ให้คนที่ยังมีเวลาตัดสินใจซื้อใหม่ เว้นแต่คนเหลือน้อยจนไม่ควรแยกต่อ
  fits(now) {
    const n = this.live.length;
    return n <= MAX_SEATS && (n <= 6 || n + this.waiting().length + this.deciding().filter(p => now < p.keepTill).length <= MAX_SEATS);
  }
  // เหลืออีกคนเดียวก่อนติดเงิน
  get onBubble() {
    const m = this.closed && this.money(), n = this.live.length;
    return !!m && (n === 1 + m.prizes.filter(x => x > 0).length || n === 1 + m.tix); // satellite: อีกคนเดียวก่อนได้ตั๋วด้วย
  }

  // จัดคนใหม่เป็นสองโต๊ะ ให้จำนวนคนต่างกันไม่เกินหนึ่งและชิปเฉลี่ยใกล้กันที่สุด ที่นั่งสุ่ม
  split() {
    const s = this.s, live = this.live, two = halves(live.map(p => p.stack));
    s.side ??= freshSide(s);
    live.forEach((p, i) => { p.tb = two.has(i) ? 1 : 0; });
    for (const t of this.tables) { t.dropGhosts(); t.shuffleSeats(); }
  }

  merge() {
    const s = this.s, { handNo, handLevel } = s.side;
    s.handNo = Math.max(s.handNo, handNo); s.handLevel = Math.max(s.handLevel, handLevel);
    s.side = null;
    for (const p of s.players) p.tb = 0;
    this.dropGhosts(); this.shuffleSeats();
  }

  // คนตกรอบได้ที่ที่เหลือ คนตกทีหลังได้ก่อน นอกนั้นคืนที่นั่ง
  dropGhosts() {
    this.seated().filter(p => p.out != null).sort((a, b) => b.out - a.out).slice(MAX_SEATS - this.living().length).forEach(p => { p.seat = null; p.noRebuy = true; });
  }

  // ก่อนเริ่ม: คนออกจนพอนั่งโต๊ะเดียวหรือสองโต๊ะไม่เท่ากัน
  tidyLobby() {
    if (!this.s.side) return;
    const [a, b] = this.tables.map(t => t.here().length);
    if (a + b <= MAX_SEATS) this.merge(); else if (Math.abs(a - b) > 1) this.split();
  }

  // ย้ายทีละคนจนสองโต๊ะต่างกันไม่เกินหนึ่ง เลือกคนที่ย้ายแล้วชิปเฉลี่ยใกล้กันที่สุด ย้ายได้เฉพาะจากโต๊ะที่จบมือแล้ว
  balance(now) {
    let moved = false;
    for (const chips = p => p.stack + p.total; this.s.side;) {
      const [to, from] = [...this.tables].sort((a, b) => a.living().length - b.living().length), a = from.living(), b = to.living();
      if (a.length - b.length < 2 || !from.idle) break;
      const seat = to.openSeat(now), A = sum(a, chips), B = sum(b, chips);
      if (seat == null) break;
      const gap = p => Math.abs((A - p.stack) / (a.length - 1) - (B + p.stack) / (b.length + 1)), best = Math.min(...a.map(gap)), pick = a.filter(p => gap(p) === best), p = pick[randomInt(pick.length)];
      Object.assign(p, this.blankHand(), { tb: to.no, seat });
      this.tell(line`${p.name} ย้ายไปโต๊ะ ${to.no + 1}`);
      moved = true;
    }
    return moved;
  }

  // แจกให้ทุกโต๊ะที่จบมือแล้ว
  dealAll(now) {
    let done = this.balance(now);
    for (const t of this.tables) if (t.idle && t.startHand(now)) done = true;
    return done;
  }

  // ระหว่างมือ: จัดโต๊ะ รอคนซื้อใหม่ พักเบรก จบทัวร์ หรือแจกมือถัดไป คืน true เมื่อมีอะไรเปลี่ยน
  between(now) {
    const s = this.s;
    if (s.newRules) this.applyRules(s.newRules);
    this.fill(now);
    if (this.cash) return this.startHand(now);
    if (s.calm != null) {
      if (now < s.calm) return false;
      s.calm = null;
    }
    if (!this.tables.every(t => t.idle)) {
      if (s.breakDue || s.round || this.fits(now) || this.onBubble || this.ticketsOut) return false; // รออีกโต๊ะจบมือ แล้วพัก รวมโต๊ะ หรือแจกพร้อมกัน
      return this.dealAll(now);
    }
    if (this.ticketsOut) { this.finish(now); return true; }
    if (s.side ? this.fits(now) : this.crowded) {
      if (s.side) { this.merge(); this.log(line`รวมเป็นโต๊ะเดียว`); }
      else { s.side = freshSide(s); this.fill(now); this.split(); this.tell(line`แยกเป็น 2 โต๊ะ`); }
      s.round = null; s.calm = now + CALM_MS;
      return true;
    }
    if (this.sitting().filter(p => p.stack > 0).length < 2) {
      const last = !this.deciding().length || (s.waitEnds != null && now >= s.waitEnds);
      if (last && !this.waiting().length) { this.finish(now); return true; } // ยังมีคนในคิว: รอจนได้ที่นั่งหรือปิดรับ
      if (s.waitEnds != null) return false;
      s.waitEnds = now + WAIT_MS;
      return true;
    }
    s.waitEnds = null;
    if (s.deal) {
      if (now < s.deal.ends) return false;
      this.dropDeal(now, line`ตกลงแบ่งรางวัลไม่ครบในเวลา เล่นต่อ`);
    }
    if (s.dealAsk && this.openDeal(now)) return true;
    if (s.breakDue) {
      const { rest, addon } = s.breakDue, ms = rest && s.cfg.breakEvery ? s.cfg.breakMin * 60000 : 0;
      s.breakDue = null;
      if (ms || addon) {
        s.breakEnds = now + Math.max(ms, addon ? ADDON_MS : 0); s.addonOpen = addon; s.addonOnly = !ms;
        this.tell(ms ? line`พักเบรก ${s.cfg.breakMin} นาที` : line`เปิดให้ซื้อ add-on`);
        return true;
      }
      s.levelEnds = now + s.cfg.levelMin * 60000;
    }
    if (s.breakEnds != null) {
      const moved = this.clockAddon(now);
      if (now < s.breakEnds && !(s.addonGo != null && now >= s.addonGo)) return moved;
      s.breakEnds = s.addonGo = null; s.addonOpen = s.addonOnly = false;
      s.levelEnds = now + s.cfg.levelMin * 60000;
    }
    s.round = s.side && this.onBubble ? [] : null;
    return this.dealAll(now);
  }

  finish(now) {
    const s = this.s;
    this.rank(true);
    if (s.cfg.tix) { const n = this.money().tix; for (const p of s.players) if (p.place == null || p.place <= n) p.place = n; } // ทุกคนที่ได้ตั๋วอันดับเท่ากัน ไม่ดูชิป
    // แชมป์เก็บค่าหัวตัวเอง ถ้าแบ่งรางวัลกัน แต่ละคนเก็บของตัวเอง (Mystery หารเงินซองที่เหลือ)
    const left = s.dealt ? s.players.filter(p => p.id in s.dealt.shares).sort((a, b) => a.place - b.place) : this.live, { bountyMode } = s.cfg;
    const fund = bountyMode === 'mystery' ? this.bountyFund() : 0;
    if (bountyMode !== 'off') left.forEach((p, i) => {
      p.won += bountyMode === 'mystery' ? Math.floor(fund / left.length) + (i < fund % left.length ? 1 : 0) : p.head;
      p.head = 0;
    });
    this.score(now);
    Object.assign(s, { deal: null, dealAsk: null, phase: 'finished', street: null, levelEnds: null, breakDue: null, breakEnds: null, addonOpen: false, addonGo: null, waitEnds: null, calm: null, round: null });
    this.clearHand();
  }

  // ---------- เริ่ม / พัก / เล่นใหม่ ----------

  start(now) {
    const s = this.s;
    if (s.phase !== 'lobby' || this.sitting().filter(p => p.conn).length < 2) return false;
    if (s.cfg.final && now < monthSpan(s.cfg.final).to) return false; // เดือนยังไม่จบ อันดับยังไม่นิ่ง
    if (!this.cash) {
      s.players = s.players.filter(p => p.conn); // คนที่หลุดไปก่อนเริ่มไม่นับ
      if (s.cfg.final) this.pickFinalists();
      this.tidyLobby();
      this.fill(now);
      for (const p of s.players) { p.head = s.cfg.bounty; this.earlyBird(p); }
      for (const q of s.queue) q.early = q.conn; // มาทันแต่โต๊ะเต็ม ได้โบนัสตอนได้นั่ง
      if (s.cfg.earlyPct) this.tell(line`Early bird: ทุกคนที่มาทันได้ชิปเพิ่ม ${s.cfg.earlyPct}%`);
    }
    s.phase = 'playing'; Object.assign(s, { startAt: null, startLate: false, startMin: null, startGo: null });
    if (!this.cash) {
      s.level = 0; s.levelEnds = now + s.cfg.levelMin * 60000;
    }
    this.fillEnv();
    if (s.env) this.tell(line`ซองค่าหัว ${s.env.length} ซอง: ${s.env.map(e => e.v).sort((a, b) => b - a).join(', ')}`);
    if (s.side) this.split();
    for (const t of this.tables) { t.s.shuffleAt = null; t.s.shuffleLv = 0; t.shuffleSeats(); t.startHand(now); }
    return true;
  }

  // อันดับดีที่สุดในห้องตอนเริ่มได้เล่น ที่เหลือเป็นผู้ชม ชิปตั้งต้นมาจากคะแนนของเดือน
  pickFinalists() {
    const s = this.s, rank = p => this.seedOf(p.token) || { n: Infinity, pts: 0 };
    s.queue = [];
    s.players = s.players.filter(p => this.seedOf(p.token)).sort((a, b) => rank(a).n - rank(b).n).slice(0, FINAL.seats);
    for (const p of s.players) { const { n, pts } = rank(p); p.seed = n; p.stack = p.bought = FINAL.stack + pts * FINAL.per; }
  }

  // ให้เกมเริ่มเอง: at = เวลาจริง (ไม่เลื่อนตาม shift) min = ต้องครบกี่คน ตั้งทั้งคู่ต้องได้ทั้งสองอย่าง null ทั้งคู่ = ยกเลิก
  setStart(at, now, min = this.s.startMin) {
    const s = this.s;
    if (s.phase !== 'lobby' || (at != null && !(Number.isInteger(at) && at > now && at < now + START_MAX))) return false;
    if (min != null && !(Number.isInteger(min) && min >= 2 && min <= maxSeats(s.cfg))) return false;
    Object.assign(s, { startAt: at ?? null, startMin: min ?? null, startLate: false, startGo: null });
    return true;
  }

  // คนครบตั้งแต่ก่อนเวลาที่นัดก็เริ่มตรงเวลา นอกนั้นพอครบแล้วนับถอยหลังก่อน มีคนหลุดจนไม่ครบก็เลิกนับ
  startDue(now) {
    const s = this.s, timed = s.startAt != null;
    if ((!timed && !s.startMin) || (timed && now < s.startAt)) return false;
    if (this.sitting().filter(p => p.conn).length < (s.startMin || 2)) {
      const changed = s.startGo != null || s.startLate !== timed;
      s.startGo = null; s.startLate = timed;
      return changed;
    }
    if (timed && !s.startLate) return this.start(now);
    if (s.startGo == null) { s.startGo = now + GO_MS; return true; }
    return now >= s.startGo && this.start(now);
  }

  pause(on, now) {
    const s = this.s;
    if (s.phase !== 'playing' || on === (s.pausedAt != null)) return false;
    if (on) s.pausedAt = now;
    else { const d = now - s.pausedAt; s.pausedAt = null; this.shift(d); }
    return true;
  }

  reset() {
    const s = this.s;
    const keep = s.players.filter(p => p.conn && p.seat != null).map(p => ({
      ...p, ...this.freshEntry(), seed: undefined,
    }));
    // คนที่คืนที่นั่งไปกลางทัวร์ได้คิวก่อนคนที่ยังไม่เคยลง
    const back = this.cash ? [] : s.players.filter(p => p.conn && p.seat == null).sort((a, b) => a.place - b.place).map(({ token, name, conn }) => ({ token, name, conn }));
    const fresh = Table.create({ ...s.cfg, final: '' }).s; // Grand Final มีรอบเดียว เล่นต่อเป็นทัวร์ธรรมดา
    this.s = Object.assign(fresh, { players: keep, nextId: s.nextId, season: s.season, recap: s.recap, chat: s.chat, accounts: s.accounts, statsOn: s.statsOn, desk: s.desk, queue: [...back, ...s.queue.filter(q => !s.players.some(p => p.token === q.token))] });
    if (s.side) { this.s.side = freshSide(this.s); this.tidyLobby(); }
    this.fill(0);
  }

  // ---------- กติกาเสริม ----------

  setRules(rules) {
    const s = this.s, c = { ...s.cfg, ...s.newRules, ...rules, final: s.cfg.final }; // ห้องธรรมดากลายเป็น Grand Final ทีหลังไม่ได้
    // เงินและค่าหัวแก้ได้ก่อนเริ่มเท่านั้น (bubble protection แก้ได้จนกว่าจะปิดรับ)
    if (!this.cash && s.phase !== 'lobby') for (const k of ['buyIn', 'addonCost', 'payout', 'payTable', 'bountyMode', 'bounty', 'feePct', 'earlyPct', 'tix', 'tixValue', 'tixDays', ...(this.closed ? ['bubble'] : [])]) c[k] = s.cfg[k];
    const r = { ...cleanRules(c, this.cash), ...(!this.cash && cleanTour(c, s.cfg.sb)) };
    const busy = this.tables.some(t => t.midHand);
    if (busy) s.newRules = r; else this.applyRules(r); // กลางมือให้มีผลมือถัดไป
    this.tell(busy ? line`เจ้าห้องเปลี่ยนกติกา มีผลมือถัดไป` : line`เจ้าห้องเปลี่ยนกติกา`);
    return true;
  }

  applyRules(r) {
    const s = this.s;
    if (r.shuffleEvery !== s.cfg.shuffleEvery || r.shuffleBy !== s.cfg.shuffleBy) for (const t of this.tables) { t.s.shuffleAt = null; t.s.shuffleLv = s.level; } // เริ่มนับใหม่
    if (r.bankSec !== s.cfg.bankSec) for (const p of s.players) p.bank = r.bankSec * 1000;
    Object.assign(s.cfg, r);
    s.newRules = null;
  }

  callBomb(on) {
    if (!this.cash || this.s.phase !== 'playing') return false;
    this.s.bombNext = !!on;
    return true;
  }

  setStraddle(id, on) {
    const p = this.byId(id);
    if (!p || !this.s.cfg.straddle) return false;
    p.straddle = !!on;
    return true;
  }

  // ตอบว่าจะเปิดไพ่ที่เหลือสองรอบไหม ต้องตกลงครบทุกคน
  voteTwice(id, yes, now) {
    const s = this.s, alive = this.alive();
    if (!s.vote || s.pausedAt != null || s.vote.includes(id) || !alive.some(p => p.id === id)) return false;
    if (yes) s.vote.push(id);
    if (yes && s.vote.length < alive.length) return true;
    s.vote = null; s.runs = yes ? 2 : 1; s.nextAt = now + 900;
    if (yes) s.board2 = [...s.board];
    return true;
  }

  // ชนะกองหลักคนเดียวด้วย 7-2 ต่างดอก (ทุกกระดานถ้าเปิดสองรอบ): ทุกคนที่ได้ไพ่มือนั้นจ่ายให้
  payBounty(mains) {
    const s = this.s, w = mains[0]?.[0], paid = {};
    if (!s.cfg.sevenTwo || !w || !mains.every(m => m.length === 1 && m[0] === w) || !is72o(w.cards)) return null;
    w.show = true;
    for (const p of this.here()) {
      if (!p.inHand || p === w) continue;
      const n = Math.min(s.cfg.sevenTwo * s.bb, p.stack);
      if (n) { p.stack -= n; w.stack += n; paid[p.id] = n; }
    }
    return { id: w.id, paid, total: sum(Object.values(paid), n => n) };
  }

  // หยุดนับเวลาสำรอง เก็บส่วนที่เหลือไว้ใช้ต่อ
  stopBank(now) {
    const s = this.s, p = s.bankOn && this.byId(s.turn);
    if (p) p.bank = Math.max(0, s.deadline - now);
    s.bankOn = false;
  }

  // ---------- เดินเกม ----------

  canPlay(p) { return p.stack > 0 && (!this.cash || (!p.sitOut && p.conn)); }

  clearHand() {
    for (const p of this.here()) Object.assign(p, this.blankHand());
    Object.assign(this.s, {
      street: null, board: [], board2: null, vote: null, runs: 0, bomb: false, acts: [], bankOn: false,
      turn: null, deadline: null, nextAt: null, curBet: 0, ante: 0, each: 0, result: null, runAt: null, rabbit: null,
    });
  }

  startHand(now) {
    const s = this.s;
    this.clearHand();
    if (s.newRules) this.applyRules(s.newRules);
    if (this.seated().filter(p => this.canPlay(p)).length < 2) return false;
    if (this.shuffleDue(now)) { this.shuffleSeats(); this.log(line`สลับที่นั่งใหม่`); }
    const ps = this.seated().filter(p => this.canPlay(p));

    // BB เดินหน้าเสมอ ไม่มีใครโดน BB ซ้ำหรือรอด BB ตอนมีคนออก
    const bbI = Math.max(0, ps.findIndex(p => p.seat > s.bbSeat));
    const at = k => ps[(bbI + k + ps.length * 2) % ps.length];
    const bbP = at(0), sbP = at(-1), btnP = ps.length === 2 ? sbP : at(-2);
    const { sb, bb, ante } = this.blindsAt(s.level);
    Object.assign(s, { sb, bb, handLevel: s.level, btn: btnP.seat, handNo: Math.max(...this.tables.map(t => t.s.handNo)) + 1, street: 'pre', deck: newDeck(), minRaise: bb });
    if (s.shuffled < 0) s.shuffled = s.handNo;
    for (const p of ps) {
      p.inHand = true; p.startStack = p.stack; p.cards = [s.deck.pop(), s.deck.pop()];
      p.bank = Math.min(s.cfg.bankSec * 1000, p.bank + 2000); // เวลาสำรองเติมคืนมือละ 2 วิ
    }
    s.bomb = this.cash && (s.bombNext || (s.cfg.bombEvery > 0 && s.handNo % s.cfg.bombEvery === 0));
    if (s.bomb) {
      // ทุกคนลงเท่ากัน ไม่มี blind ไม่มีรอบก่อน flop และไม่เลื่อนคิว blind
      s.bombNext = false;
      for (const p of ps) { this.put(p, s.cfg.bombBB * bb); p.bet = 0; p.last = 'Ante'; this.note(p, p.total); }
      s.nextAt = now + 1800;
      return true;
    }
    s.sbSeat = sbP.seat; s.bbSeat = bbP.seat;
    const post = (p, n, name) => { this.put(p, n); p.last = name; this.note(p); }, each = ante > 0 && s.cfg.anteBy === 'all';
    // ทุกคนจ่าย: จ่าย ante ก่อน blind นับรวมในยอดที่ลง คนชิปไม่พอจึงมีสิทธิ์แค่ส่วนของตัวเอง
    if (each) { s.each = ante; for (const p of ps) { this.put(p, ante); p.bet = 0; } }
    post(sbP, sb, 'SB'); post(bbP, bb, 'BB');
    if (ante && !each) {
      // ลง blind ก่อน เหลือเท่าไรค่อยจ่าย ante เข้ากองหลัก (ไม่นับเป็นยอดที่คนอื่นต้องตาม)
      s.ante = Math.min(ante, bbP.stack); bbP.stack -= s.ante;
      if (bbP.stack === 0) bbP.allIn = true;
      if (s.ante) s.acts.push([0, bbP.id, 'Ante', s.ante]);
    }
    s.curBet = bb;
    const utg = at(1), straddle = s.cfg.straddle && ps.length > 2 && utg.straddle && utg.stack >= bb * 2;
    if (straddle) { post(utg, bb * 2, 'Straddle'); s.curBet = s.minRaise = bb * 2; }
    this.advance(now, (straddle ? utg : bbP).seat);
    return true;
  }

  // จดไว้ดูย้อนหลัง
  note(p, n = p.bet, auto = false) { if (this.s.acts.length < 150) this.s.acts.push([STREETS.indexOf(this.s.street), p.id, p.last, n, ...(auto ? [1] : [])]); } // auto = หมดเวลา ระบบเล่นให้

  put(p, amt) {
    const a = Math.min(amt, p.stack);
    p.stack -= a; p.bet += a; p.total += a;
    if (p.stack === 0) p.allIn = true;
  }

  // ยอดที่ต้องตามให้ถึง: ถ้าคนอื่น all-in หมดแล้ว ตามแค่เท่าที่เขาลงจริง
  callTo(p) {
    const others = this.alive().filter(o => o !== p);
    return others.some(o => !o.allIn) ? this.s.curBet : Math.min(this.s.curBet, Math.max(0, ...others.map(o => o.bet)));
  }

  needsAction(p) {
    if (p.allIn || p.folded) return false;
    if (p.bet < this.callTo(p)) return true;
    return !p.acted && this.alive().some(o => o !== p && !o.allIn);
  }

  options(p) {
    const s = this.s;
    const toCall = Math.max(0, Math.min(p.stack, this.callTo(p) - p.bet));
    const maxTo = p.bet + p.stack;
    // all-in ที่ไม่ถึงขั้นต่ำไม่เปิดสิทธิ์ให้คนที่เล่นไปแล้ว raise ซ้ำ
    const open = !p.acted || s.curBet - p.bet >= s.minRaise;
    const canRaise = open && maxTo > s.curBet && this.alive().some(o => o !== p && !o.allIn);
    return { toCall, canRaise, minTo: Math.min(s.curBet + s.minRaise, maxTo), maxTo };
  }

  advance(now, fromSeat) {
    const s = this.s, alive = this.alive();
    this.stopBank(now);
    s.turn = null; s.deadline = null;
    if (alive.length === 1) return this.settle(now);
    const order = [...alive.filter(p => p.seat > fromSeat), ...alive.filter(p => p.seat <= fromSeat)];
    const next = order.find(p => this.needsAction(p));
    if (next) {
      s.turn = next.id; s.turnNo++;
      s.turnMs = next.sitOut ? 1000 : s.cfg.turnSec * 1000;
      s.deadline = now + s.turnMs;
      return;
    }
    const runout = alive.filter(p => !p.allIn).length <= 1;
    if (runout) { for (const p of alive) p.show = true; s.runAt ??= s.board.length; }
    if (runout && s.cfg.runTwice && !s.runs && s.board.length < 5 && alive.every(p => p.conn && !p.sitOut && !p.leaving)) {
      s.vote = []; s.nextAt = now + 12000; // ไม่ตอบครบในเวลานี้ = เปิดรอบเดียว
      return;
    }
    s.nextAt = now + (runout ? RUNOUT_MS : 700);
  }

  act(id, type, amt, now, auto = false) {
    const s = this.s, p = this.byId(id);
    if (this.at(p) !== this) return this.at(p).act(id, type, amt, now, auto);
    if (!p || s.turn !== id || s.pausedAt != null) return false;
    const o = this.options(p);
    if (type === 'fold') { p.folded = true; p.last = 'Fold'; }
    else if (type === 'check') { if (o.toCall) return false; p.last = 'Check'; }
    else if (type === 'call') {
      if (!o.toCall) return false;
      this.put(p, o.toCall); p.last = p.allIn ? 'All-in' : 'Call';
    } else if (type === 'raise') {
      if (!o.canRaise || !Number.isInteger(amt) || amt < o.minTo || amt > o.maxTo) return false;
      const opening = s.curBet === 0, by = amt - s.curBet;
      if (by >= s.minRaise) s.minRaise = by;
      s.curBet = amt;
      this.put(p, amt - p.bet);
      p.last = p.allIn ? 'All-in' : opening ? 'Bet' : 'Raise';
    } else return false;
    p.acted = true; p.timeouts = 0;
    this.note(p, ['Fold', 'Check'].includes(p.last) ? 0 : p.bet, auto);
    this.advance(now, p.seat);
    return true;
  }

  tick(now) {
    const s = this.s;
    if (s.phase === 'lobby') return this.startDue(now);
    if (s.phase !== 'playing' || s.pausedAt != null) return false;
    let changed = false;
    while (!s.deal && s.levelEnds != null && now >= s.levelEnds) {
      s.level++; changed = true;
      const b = this.blindsAt(s.level), { breakEvery, addonAt } = s.cfg;
      this.tell(line`Blind ขึ้นเป็น ${b.sb}/${b.bb}${b.ante ? ` ante ${b.ante}` : ''} ตั้งแต่มือถัดไป`);
      const rest = breakEvery > 0 && s.level % breakEvery === 0, addon = s.level === addonAt;
      // พักหลังจบมือนี้ นาฬิกา level หยุดรอจนเลิกพัก
      if (rest || addon) { s.breakDue = { rest, addon }; s.levelEnds = null; }
      else s.levelEnds += s.cfg.levelMin * 60000;
    }
    let step = false;
    for (const t of this.tables) if (!t.no || s.side) step = t.step(now) || step; // โต๊ะแรกจบมือแล้วอาจรวมโต๊ะไปแล้ว
    return step || (this.tables.some(t => t.idle) && this.between(now)) || changed;
  }

  // หนึ่งจังหวะของโต๊ะนี้: หมดเวลาคิด หรือถึงเวลาเปิดไพ่ต่อ/จบมือ
  step(now) {
    const s = this.s;
    if (s.turn && now >= s.deadline) {
      const p = this.byId(s.turn), n = p.timeouts + 1;
      // หมดเวลาปกติแล้วใช้เวลาสำรองต่อให้เอง ยกเว้นคนที่ปล่อยหมดเวลามาแล้วตาก่อน
      if (!s.bankOn && p.bank >= 1000 && p.conn && !p.sitOut && n === 1) {
        s.bankOn = true; s.turnMs = p.bank; s.deadline = now + p.bank;
        return true;
      }
      this.act(p.id, this.options(p).toCall ? 'fold' : 'check', 0, now, true);
      p.timeouts = n;
      if (n >= 2 || !p.conn) p.sitOut = true;
      return true;
    }
    if (s.nextAt != null && now >= s.nextAt) {
      s.nextAt = null;
      if (s.street === 'end' && s.result?.picks?.length) this.takeEnv(undefined, now);
      else if (s.street === 'end') this.endHand(now);
      else this.dealNext(now);
      return true;
    }
    return false;
  }

  dealNext(now) {
    const s = this.s;
    if (s.vote) { s.vote = null; s.runs = 1; }
    for (const p of this.here()) { p.bet = 0; p.acted = false; if (!p.folded && !p.allIn) p.last = ''; }
    s.curBet = 0; s.minRaise = s.bb;
    if (s.street === 'river') {
      if (!s.board2 || s.board2.length === 5) return this.settle(now);
      this.deal(s.board2);
      s.nextAt = now + RUNOUT_MS;
      return;
    }
    s.street = STREETS[STREETS.indexOf(s.street) + 1];
    this.deal(s.board);
    this.advance(now, s.btn);
  }

  deal(board, deck = this.s.deck) {
    deck.pop(); // burn 1 ใบก่อนเปิดไพ่กลางทุกครั้ง ไม่มีใครเห็น
    for (let i = board.length ? 1 : 3; i > 0; i--) board.push(deck.pop());
  }

  // ไพ่กลางครบ 5 ใบ มือที่จบก่อนได้ใบที่จะเปิดต่อจากสำรับเดิม ใช้นับดวงไพ่บนเครื่องเจ้าห้อง ส่งให้ผู้เล่นได้ทาง rabbitFor เท่านั้น
  runout() {
    const board = [...this.s.board], deck = [...this.s.deck];
    while (board.length < 5 && deck.length) this.deal(board, deck);
    return board;
  }

  // แบ่งกองหลัก/กองข้างจากยอดที่แต่ละคนลง
  pots(amountOf = p => p.total) {
    const all = this.here().filter(p => p.inHand), alive = all.filter(p => !p.folded);
    const levels = [...new Set(alive.map(amountOf))].filter(x => x > 0).sort((a, b) => a - b);
    const pots = [];
    let prev = 0;
    for (const L of levels) {
      pots.push({
        amount: sum(all, p => Math.min(amountOf(p), L) - Math.min(amountOf(p), prev)),
        ids: alive.filter(p => amountOf(p) >= L).map(p => p.id),
      });
      prev = L;
    }
    const extra = sum(all, p => Math.max(0, amountOf(p) - prev)); // เงินเกินของคนที่หมอบไปแล้ว
    if (extra) pots.length ? pots.at(-1).amount += extra : pots.push({ amount: extra, ids: alive.map(p => p.id) });
    const { ante } = this.s;
    if (ante) pots.length ? pots[0].amount += ante : pots.push({ amount: ante, ids: alive.map(p => p.id) });
    return pots;
  }

  // หัก rake จากทุกกองตามสัดส่วน มือที่จบก่อนเห็น flop ไม่หัก
  takeRake(pots, pot) {
    const s = this.s, { rakePct, rakeCap } = s.cfg;
    if (!this.cash || !rakePct || !s.board.length) return 0;
    const rake = Math.min(Math.floor(pot * rakePct / 100), rakeCap ? rakeCap * s.bb : Infinity);
    let left = rake;
    pots.forEach((p, i) => { const n = i === pots.length - 1 ? left : Math.floor(rake * p.amount / pot); p.amount -= n; left -= n; });
    s.rake += rake;
    return rake;
  }

  settle(now) {
    const s = this.s, alive = this.alive(), showdown = alive.length > 1;
    // คืนส่วนที่ไม่มีใครตาม
    const byTotal = this.here().filter(p => p.inHand).sort((a, b) => b.total - a.total);
    const [top, second] = byTotal;
    if (!top.folded && top.total > second.total) { top.stack += top.total - second.total; top.total = second.total; }

    if (showdown) for (const p of alive) p.show = true;
    const order = [...alive.filter(p => p.seat > s.btn), ...alive.filter(p => p.seat <= s.btn)];
    const pots = this.pots(), boards = showdown && s.board2 ? [s.board, s.board2] : [s.board];
    const pot = sum(pots, p => p.amount), rake = this.takeRake(pots, pot);
    const hands = {}, mains = [], last = {}; // mains = คนชนะกองหลักของแต่ละกระดาน, last = คนชนะกองสุดท้ายที่แต่ละคนมีสิทธิ์
    const runs = boards.map((board, b) => {
      const won = {}, best = {};
      if (showdown) for (const p of alive) {
        best[p.id] = bestHand([...p.cards, ...board]);
        (hands[p.id] ??= []).push(best[p.id].name);
      }
      pots.forEach((pot, i) => {
        const amount = Math.floor((pot.amount + boards.length - 1 - b) / boards.length); // สองกระดานแบ่งครึ่ง เศษไปกระดานแรก
        let w = order.filter(p => pot.ids.includes(p.id));
        if (showdown) { const m = Math.max(...w.map(p => best[p.id].score)); w = w.filter(p => best[p.id].score === m); }
        if (i === 0) mains.push(w);
        for (const id of pot.ids) last[id] = w;
        const each = Math.floor(amount / w.length);
        let odd = amount - each * w.length; // เศษชิปให้คนแรกทางซ้ายของปุ่ม
        for (const p of w) { const n = each + (odd-- > 0 ? 1 : 0); if (n) won[p.id] = (won[p.id] || 0) + n; }
      });
      return order.filter(p => won[p.id]).map(p => {
        p.stack += won[p.id];
        return { id: p.id, amount: won[p.id], hand: best[p.id]?.name || null, cards: best[p.id]?.cards || [] };
      });
    });
    const wins = runs.length === 1 ? runs[0] : order.map(p => ({
      id: p.id, hand: null, cards: [], amount: sum(runs.flat().filter(w => w.id === p.id), w => w.amount),
    })).filter(w => w.amount);
    const bounty = this.payBounty(mains);
    s.result = { wins, runs: runs.length > 1 ? runs : null, pot, rake, showdown, bounty };
    this.log(line`มือ #${s.handNo}: ${wins.map(w => line`${this.byId(w.id).name} ได้ ${w.amount}${w.hand ? ' · ' + w.hand : ''}`)}${runs.length > 1 ? line` (เปิดสองรอบ)` : ''}`);
    if (bounty) this.log(line`${this.byId(bounty.id).name} ชนะด้วย 7-2 ได้เพิ่ม ${bounty.total}`);

    const pos = positions(this.here(), s.btn);
    s.history.push({
      no: s.handNo, ...(s.side && { tb: this.no }), bomb: s.bomb, sb: s.sb, bb: s.bb, ante: s.ante, board: [...s.board], board2: s.board2 && [...s.board2], pot, rake, bounty: bounty?.total || 0, each: s.each, acts: s.acts,
      rows: this.here().filter(p => p.inHand).map(p => ({
        id: p.id, name: p.name, pos: pos[p.id], stack: p.startStack, cards: p.cards, show: p.show || this.picked(p).every(Boolean), pick: this.picked(p), folded: p.folded, put: p.total + (p.seat === s.bbSeat ? s.ante : 0), net: p.stack - p.startStack, hand: hands[p.id]?.join(' / ') || '',
      })),
    });
    if (s.history.length > HISTORY * this.tables.length) s.history.shift();
    // ส่วนที่ตัววิเคราะห์มือต้องใช้: ตำแหน่ง ชิปตอนเริ่มมือ และทัวร์เหลือกี่คน
    const more = { pos, stacks: Object.fromEntries(this.here().filter(p => p.inHand).map(p => [p.id, p.startStack])), left: this.main.s.players.filter(p => p.inHand || p.stack > 0).length };
    if (this.main.closed && this.money()) { // เงินรางวัลนิ่งแล้ว ตกรอบคือตกจริง: ชิปของคนที่ไม่ได้อยู่ในมือนี้ และค่าหัวตอนเริ่มมือ (mystery = เฉลี่ยซองที่เหลือ)
      const mode = s.cfg.bountyMode, shut = this.main.s.env?.filter(e => !e.to) || [], head = p => mode === 'mystery' ? Math.round(sum(shut, e => e.v) / (shut.length || 1)) : p.head;
      const chips = p => p.tb !== this.no && p.inHand && this.at(p).midHand ? p.startStack : p.stack; // อีกโต๊ะเล่นค้างอยู่ ใช้ชิปก่อนเริ่มมือนั้น
      const others = this.main.s.players.filter(p => !(p.tb === this.no && p.inHand) && p.out == null && chips(p) > 0);
      Object.assign(more, { others: others.map(chips) }, mode !== 'off' && { heads: Object.fromEntries(this.here().filter(p => p.inHand).map(p => [p.id, head(p)])), otherHeads: others.map(head) });
    }
    s.ante = 0;
    for (const p of this.here()) { p.bet = 0; p.total = 0; p.allIn = p.allIn && p.stack === 0; }

    if (!this.cash) {
      const out = this.here().filter(p => p.inHand && p.stack === 0).sort((a, b) => a.startStack - b.startStack); // ชิปน้อยกว่าถือว่าตกก่อน
      const kos = [], mystery = s.cfg.bountyMode === 'mystery';
      this.fillEnv(); // ห้องที่เซฟไว้ก่อนมีซอง
      for (const p of out) {
        const k = this.payKnockout(p, last[p.id] || []);
        if (k) kos.push(k);
        p.out = ++s.outNo; p.noRebuy = false; p.keepTill = now + SEAT_MS;
        const free = GHOSTS.map((_, i) => i).filter(i => !s.players.some(x => x.boo === i));
        p.boo = free.length ? free[randomInt(free.length)] : randomInt(GHOSTS.length);
      }
      // แจกพร้อมกันสองโต๊ะแล้วตกรอบทั้งคู่ นับเหมือนตกในมือเดียวกัน: เริ่มมือด้วยชิปมากกว่าได้อันดับดีกว่า
      if (s.round && out.length) {
        s.round.push(...out.map(p => ({ id: p.id, n: p.startStack, out: p.out })));
        const nos = s.round.map(x => x.out).sort((a, b) => a - b);
        s.round.sort((a, b) => a.n - b.n).forEach((x, i) => { x.out = this.byId(x.id).out = nos[i]; });
      }
      if (kos.length && !mystery) s.result.kos = kos;
      if (out.length) s.result.out = out.map(p => ({ id: p.id, by: (last[p.id] || []).map(w => w.id), again: this.canReenter(p) }));
      if (!mystery) for (const k of kos) this.log(line`${k.by.map(b => this.byId(b.id).name).join(', ')} น็อก ${this.byId(k.id).name} ได้ค่าหัว ${sum(k.by, b => b.cash)}`);
      this.rank();
      if (mystery && kos.length) {
        // ทัวร์จบแล้ว ซองที่เหลือเป็นของคนเดียวกันหมด หรือคนน็อกไม่อยู่ ไม่ต้องรอให้เลือก
        const over = this.live.length < 2 && !this.deciding().length && !this.waiting().length;
        for (const k of kos) if (over || !k.who) this.openEnv(k); else (s.result.picks ??= []).push(k);
      }
      for (const p of out) this.tell(this.canReenter(p) ? line`${p.name} ชิปหมด ยังซื้อใหม่ได้` : line`${p.name} ตกรอบ อันดับ ${p.place}`);
    }
    this.main.onHand?.({ ...s.history.at(-1), ...more, pots, wins, showdown, runAt: s.runAt, out: s.result.out, full: this.runout() });
    s.street = 'end'; s.turn = null; s.deadline = null;
    s.nextAt = now + (showdown ? 7000 : 3500) + (runs.length > 1 ? 3000 : 0) + (bounty ? 2500 : 0) + (!showdown && this.here().some(p => p.inHand && this.picked(p).some(Boolean)) ? 1500 : 0);
    if (s.result.picks || s.result.kos?.[0].slot != null) s.nextAt = Math.max(s.nextAt, now + ENV_LEAD + ENV_SHOW * (s.result.kos?.length || 0) + (s.result.picks ? ENV_PICK : 500));
  }

  endHand(now) {
    for (const p of this.here()) if (p.leaving) this.standUp(p);
    this.clearHand();
    this.main.between(now);
  }

  // ต่อกลับมาระหว่างตาตัวเอง: มีเวลาคิดอย่างน้อย 12 วินาที (ไม่เกินเวลาปกติของตา) ให้ตาละครั้ง
  backInTurn(id, now) {
    const { s } = this.at(this.byId(id)), ms = Math.min(12000, s.cfg.turnSec * 1000);
    if (s.turn !== id || s.pausedAt != null || s.bankOn || this.byId(id).sitOut || s.backNo === s.turnNo || s.deadline - now >= ms) return;
    s.backNo = s.turnNo; s.deadline = now + ms;
  }

  picked(p) { return p.pick || [false, false]; }

  // เลือกใบที่จะโชว์ (i = 0, 1 หรือไม่ระบุ = ทั้งคู่) เลือกไว้ก่อนได้ เปิดจริงตอนจบมือ ระหว่างมือเปลี่ยนใจได้ เปิดแล้วเอาคืนไม่ได้
  showCards(id, i, on = true, now = 0) {
    const p = this.byId(id), t = this.at(p), end = t.s.street === 'end';
    if (!(end || t.midHand) || !p?.inHand || p.show || ![0, 1, undefined].includes(i) || (end && !on)) return false;
    const next = this.picked(p).map((x, k) => i === undefined || i === k ? !!on : x);
    if (next.join() === this.picked(p).join()) return false;
    p.pick = next;
    if (!end) return true;
    if (t.s.nextAt != null) t.s.nextAt = Math.max(t.s.nextAt, now + 3500); // ให้เพื่อนดูทัน
    const row = this.s.history.find(g => g.no === t.s.handNo)?.rows.find(r => r.id === id);
    if (row) { row.pick = next; row.show = next.every(Boolean); }
    return true;
  }

  // ---------- rabbit: ดูไพ่กลางที่จะออก ถ้ามือนี้เล่นต่อ ----------

  // ใครใช้ rabbit ได้ ตัดสินที่นี่ที่เดียว ถ้าวันหน้าจะให้เฉพาะบางคน แก้ตรงนี้
  mayRabbit(p) { return !!p && this.s.cfg.rabbit; }

  // มือนี้มีไพ่เหลือให้ดูไหม: จบเพราะคนหมอบหมด และไพ่กลางยังไม่ครบ
  get hasRabbit() { const { s } = this; return s.street === 'end' && !!s.result && !s.result.showdown && s.board.length < 5; }

  // all = เปิดให้ทั้งโต๊ะ ไม่งั้นเห็นคนเดียว ดูอย่างเดียว ไม่แตะเงิน ผล และสถิติ
  openRabbit(id, all, now) {
    const p = this.byId(id), t = this.at(p), { s } = t;
    if (!t.hasRabbit || p?.seat == null || !this.mayRabbit(p)) return false;
    const r = s.rabbit || { by: null, ids: [], cap: now + 7000 }; // ผลัดกันกดก็ถ่วงมือถัดไปได้ไม่เกินนี้
    if (r.by != null || (!all && r.ids.includes(id))) return false;
    s.rabbit = r;
    if (all) r.by = id; else r.ids.push(id);
    if (s.nextAt != null) s.nextAt = Math.max(s.nextAt, Math.min(r.cap, now + 3500));
    return true;
  }

  // ส่งไพ่ให้เฉพาะคนที่เปิดแล้ว คนอื่นรู้แค่ว่ากดได้
  rabbitFor(p) {
    if (!this.hasRabbit) return null;
    const r = this.s.rabbit, by = r?.by ?? null, mine = !!p && !!r?.ids.includes(p.id), can = by == null && p?.seat != null && p.tb === this.no && this.mayRabbit(p);
    return by != null || mine || can ? { can, by, cards: by != null || mine ? this.runout().slice(this.s.board.length) : null } : null;
  }

  // ---------- สิ่งที่ผู้เล่นแต่ละคนมีสิทธิ์เห็น ----------

  // มือย้อนหลัง ใหม่สุดอยู่ก่อน ไพ่คนอื่นเห็นเฉพาะที่เปิดแล้ว
  // เล่นสองโต๊ะ: เห็นของโต๊ะที่นั่งอยู่ กับทุกมือที่ตัวเองได้ไพ่
  historyFor(id) {
    const tb = this.byId(id)?.tb || 0;
    return this.s.history.filter(g => (g.tb || 0) === tb || g.rows.some(r => r.id === id)).map(g => ({
      ...g, rows: g.rows.map(({ show, pick, ...r }) => ({ ...r, me: r.id === id, cards: show || r.id === id ? r.cards : pick?.some(Boolean) ? r.cards.map((c, i) => pick[i] ? c : null) : null })),
    })).reverse();
  }

  // look = ขอดูโต๊ะไหน ไม่ระบุคือโต๊ะที่ตัวเองนั่ง
  viewFor(id, now, token = this.byId(id)?.token, look) {
    const me = this.byId(id), at = this.tables[look] || this.at(me);
    if (at !== this) return at.viewFor(id, now, token, at.no);
    const s = this.s, t = s.pausedAt ?? now, two = !!s.side;
    const left = x => x == null ? null : Math.max(0, x - t);
    const money = this.money(), bonus = p => money && { prize: money.prize[p.id], won: p.won, head: s.cfg.bountyMode === 'mystery' ? 0 : p.head, kos: p.kos };
    const line = this.waiting(), pos = token ? line.findIndex(q => q.token === token) + 1 : 0;
    const next = this.blindsAt(s.level + 1), cur = this.blindsAt(this.midHand ? s.handLevel : s.level);
    return {
      me: me ? me.id : null, cfg: s.cfg, phase: s.phase, desk: s.desk, startAt: s.startAt, startLeft: left(s.startAt), startLate: s.startLate, startMin: s.startMin, goLeft: left(s.startGo), paused: s.pausedAt != null,
      handNo: s.handNo, street: s.street, board: s.board, btn: s.street ? s.btn : null,
      sb: this.midHand ? s.sb : cur.sb, bb: this.midHand ? s.bb : cur.bb,
      curBet: s.curBet, turn: s.turn, turnNo: s.turnNo, turnLeft: left(s.deadline), turnMs: s.turnMs,
      ante: cur.ante, level: s.level, levelLeft: left(s.levelEnds), next, canSeat: this.canSeatNew(),
      breakDue: !!s.breakDue, rest: s.breakEnds == null ? null : { left: left(Math.min(s.breakEnds, s.addonGo ?? Infinity)), addonOnly: s.addonOnly, addon: s.addonOpen, all: s.addonGo != null },
      waitLeft: left(s.waitEnds), rebuyOpen: this.rebuyOpen, canRebuy: this.canReenter(me), canAddon: this.canAddon(me), canSwap: this.canSwap(me),
      queue: { pos, n: line.length, names: line.slice(0, 10).map(q => q.name) }, canQueue: !pos && this.canEnter(token),
      keepLeft: line.length && this.canReenter(me) && me.seat != null && !me.noRebuy ? left(me.keepTill) : null,
      money: money && { entries: money.entries, pool: money.pool, fee: money.fee, prizes: money.prizes, closed: this.closed, ...(money.tix && { tix: money.tix, each: money.each, short: money.short }) }, dealt: s.dealt?.method,
      env: s.env && { shut: s.env.flatMap((e, i) => e.to ? [] : [i]), left: s.env.filter(e => !e.to).map(e => e.v).sort((a, b) => b - a), gone: s.env.filter(e => e.to && e.v).map(e => e.v).sort((a, b) => b - a) }, pickLeft: s.result?.picks?.length ? left(s.nextAt) : null, // บอกว่าเหลือยอดอะไรบ้าง ไม่บอกว่าอยู่ซองไหน
      canDeal: this.canDeal(me), dealAsk: s.dealAsk, deal: s.deal && { ...s.deal, left: left(s.deal.ends), mine: me && me.id in s.deal.shares ? s.deal.yes.includes(me.id) || null : false },
      // tb = โต๊ะที่กำลังดู, mine = โต๊ะที่นั่งอยู่, hold = จบมือแล้วแต่ต้องรออีกโต๊ะ, loose = ante ที่ไม่ได้อยู่กับใคร
      ...(two && { tb: this.no, mine: me ? me.tb : null, tables: this.tables.map(x => x.living().length), hold: s.phase === 'playing' && this.idle && s.calm == null && s.breakEnds == null, bubble: !!s.round }),
      calm: left(s.calm), soon: s.phase === 'playing' && this.crowded, loose: sum(this.tables, x => x.s.ante),
      stats: s.statsOn == null ? null : { on: s.statsOn, n: s.players.filter(p => p.seat != null && s.accounts[p.token]).length, mine: !!s.accounts[token], ...(s.phase === 'finished' && s.rec && { id: s.rec.id }) },
      pot: sum(this.here(), p => p.total) + s.ante, pots: this.pots(p => p.total - p.bet).map(p => p.amount),
      bomb: s.bomb, board2: s.board2, rabbit: this.rabbitFor(me), vote: s.vote && { yes: s.vote, left: left(s.nextAt) }, bankOn: s.bankOn, newRules: s.newRules,
      bombNext: s.bombNext, bombIn: !this.cash ? null : s.bombNext ? 1 : s.cfg.bombEvery ? s.cfg.bombEvery - s.handNo % s.cfg.bombEvery : null,
      rake: s.rake, result: s.result, recap: !!s.recap, shuffled: s.handNo > 0 && s.shuffled === s.handNo, log: this.recent(), opts: me && s.turn === me.id ? this.options(me) : null,
      players: s.players.map(p => p.seat == null || p.tb !== this.no ? { // ไม่ได้นั่งโต๊ะนี้: ส่งเท่าที่ใช้ในหน้าสรุป
        id: p.id, name: p.name, seat: null, ...(two && p.seat != null && { tb: p.tb }), conn: p.conn, stack: p.stack, total: p.total, bought: p.bought, place: p.place, buys: p.buys, ...(this.cash && { tops: p.tops }), addon: p.addon, noRebuy: p.noRebuy, boo: p.boo, cards: [], ...bonus(p),
      } : ({
        id: p.id, name: p.name, seat: p.seat, conn: p.conn, stack: p.stack, bought: p.bought, sitOut: p.sitOut,
        place: p.place, inHand: p.inHand, folded: p.folded, allIn: p.allIn, bet: p.bet, total: p.total, last: p.last, show: p.show,
        ...(s.cfg.hud && { hud: s.tally[p.id] || [0, 0, 0] }),
        acted: p.acted, bank: p.bank, straddle: p.straddle, buys: p.buys, ...(this.cash && { tops: p.tops }), addon: p.addon, noRebuy: p.noRebuy, ...(p.out != null && { boo: p.boo }), ...bonus(p),
        ...(p === me && { pick: this.picked(p) }), // คนอื่นไม่รู้ว่าเลือกอะไรไว้จนกว่าจะจบมือ
        cards: p === me || p.show ? p.cards : p.cards.map((c, i) => s.street === 'end' && this.picked(p)[i] ? c : null),
      })),
    };
  }
}

// ตัววิเคราะห์มือหลังเลิกเล่น ไม่ยุ่งกับหน้าจอ (หน้าจออยู่ใน coachui.js)
// ตัดสินจากสิ่งที่เจ้าของมือรู้ตอนนั้นเท่านั้น ไม่ดูว่าสุดท้ายแพ้หรือชนะ และไม่ใช้ไพ่ที่คู่แข่งเปิดทีหลัง
// ไพ่ของคู่แข่งเป็นการประมาณ จึงคิดสองแบบเสมอ (เขาเล่นแน่น / เล่นหลวม) จะบอกว่าพลาดเมื่อทั้งสองแบบเห็นตรงกัน
import { HANDS, OPENS, STACKS, MAX_BEHIND, EDGE, range, handOf } from './train.js';
import { ALL, BBCALL, CA, CB, KIND, PLAY, River, narrow, not } from './river.js';
import { Turn, thin } from './turn.js';
import { readFlop } from './flop.js';
import { fastScore } from './stats.js';
import { defend, spotOf, wider } from './defend.js';
import { Money, MOST_LEFT } from './icm.js';

const RANKS = '23456789TJQKA', SUITS = 'shdc', toInt = c => RANKS.indexOf(c[0]) * 4 + SUITS.indexOf(c[1]);
const sum = l => l.reduce((a, b) => a + b, 0), clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const JAM_MAX = 13; // ชิปไม่เกินกี่ BB ใช้ตาราง all-in หรือ fold
const ROUNDS = 160; // รอบคำนวณต่อหนึ่งแบบ ทั้ง river และ turn
const MOST = 200; // ช่วงมือตอน turn เก็บไว้ราวกี่คู่ไพ่
const SMALL = 2.6; // กองเล็กกว่านี้ (BB) และไม่มีใครลงเยอะ ไม่วิเคราะห์
// ผิดกี่ส่วนของกอง (และอย่างน้อยกี่ BB) ถึงเรียกว่าพลาด / พอได้ และไม่เกินเท่าไรถือว่าถูก turn คำนวณแบบย่อ คลาดเคลื่อนได้มากกว่า จึงเผื่อไว้มากกว่า
const BAR = { 1: { miss: [.08, .6], soft: [.04, .3], fine: [.04, .15] }, 2: { miss: [.08, .6], soft: [.04, .3], fine: [.04, .15] }, 3: { miss: [.06, .4], soft: [.03, .2], fine: [.03, .1] } };
const TAX = .03; // ต้องชนะเพิ่มจากราคาตามชิปอย่างน้อยเท่านี้ ถึงนับว่าเงินรางวัลมีผลกับการตัดสินใจ
const AFTER = .012; // คนข้างหลังที่ยังไม่พูดหนึ่งคน ทำให้ต้องมีโอกาสชนะเพิ่มเท่านี้ถึงจะ call all-in (ปรับให้ตรงกับตาราง all-in เมื่อคิดเป็นชิป)
const RARE = .04; // GTO แทบไม่เล่นแบบที่คู่แข่งเล่นมา ช่วงมือที่คำนวณได้จึงเชื่อไม่ได้

// ลำดับสุ่มตายตัว เปิดดูมือเดิมกี่ครั้งก็ได้คำตอบเดิม
function seeded(seed) {
  return () => {
    seed = seed + 0x6d2b79f5 | 0;
    let x = Math.imul(seed ^ seed >>> 15, 1 | seed);
    x = x + Math.imul(x ^ x >>> 7, 61 | x) ^ x;
    return ((x ^ x >>> 14) >>> 0) / 2 ** 32;
  };
}

// ---------- เล่นมือซ้ำ ----------

// ลำดับพูดก่อน flop (ที่นั่ง 0 = button)
export const orderOf = n => n === 2 ? [0, 1] : [...Array.from({ length: n - 3 }, (_, i) => i + 3), 0, 1, 2];

// ทุกการกระทำ พร้อมสภาพโต๊ะก่อนทำ: pot, ต้องจ่ายเท่าไร, ใครยังอยู่
export function replay(h) {
  const n = h.seats.length, bet = Array(n).fill(0), folded = Array(n).fill(false), tot = h.seats.map(s => Math.min(h.each, s.stack)), left = h.seats.map((s, i) => s.stack - tot[i]), out = [];
  let street = 0, top = 0, dead = 0;
  const put = (i, to) => { const x = Math.min(left[i], Math.max(0, to - bet[i])); left[i] -= x; bet[i] += x; tot[i] += x; };
  for (const [at, a] of h.acts.entries()) {
    if (a.street !== street) { street = a.street; bet.fill(0); top = 0; }
    const i = a.who;
    if (a.name === 'Ante') { const x = Math.min(left[i], a.to); left[i] -= x; if (h.bomb) tot[i] += x; else dead += x; continue; } // bomb = ทุกคนลงเข้ากองเท่ากัน ไม่งั้นคือ ante ที่ BB จ่าย
    if (['SB', 'BB', 'Straddle'].includes(a.name)) { put(i, a.to); top = Math.max(top, a.name === 'SB' ? a.to : a.name === 'BB' ? h.bb : a.to); continue; }
    const others = h.seats.map((_, k) => k).filter(k => k !== i && !folded[k]), most = Math.max(0, ...others.map(k => bet[k]));
    const toCall = clamp((others.some(k => left[k] > 0) ? top : Math.min(top, most)) - bet[i], 0, left[i]), reach = tot[i] + toCall;
    const kind = a.name === 'Fold' ? 'fold' : a.name === 'Check' ? 'check' : a.to > top ? 'raise' : 'call';
    out.push({
      at, street, who: i, kind, to: a.to, auto: a.auto, top, toCall, others, bet: [...bet], left: [...left], put: [...tot], dead,
      pot: dead + sum(tot), // ทั้งกองตอนนี้
      win: dead + sum(tot.map(x => Math.min(x, reach))), // ส่วนที่เรามีสิทธิ์ได้ถ้าตาม ไม่นับของเรา
      allIn: kind !== 'fold' && kind !== 'check' && a.to - bet[i] >= left[i],
    });
    if (kind === 'fold') folded[i] = true;
    else if (kind !== 'check') { put(i, a.to); top = Math.max(top, a.to); }
  }
  return out;
}

// ---------- ช่วงมือของคู่แข่ง ----------

// [น่าจะมีแน่ๆ, มีบ้าง]
const SETS = Object.fromEntries(Object.entries({
  three: ['TT+ AQs+ AKo', '99-77 AJs-ATs A5s-A4s KQs AQo-AJo KQo'], four: ['QQ+ AKs AKo', 'JJ-TT AQs AQo'],
  shove: ['88+ ATs+ KQs AJo+', '77-22 A9s-A2s KJs-KTs QJs ATo-A8o KQo-KJo'],
  flat: ['JJ-22 AJs-A2s KTs+ QTs+ JTs T9s 98s 87s AQo-AJo KQo', 'QQ AKo A9s-A2s K9s Q9s J9s T8s 97s 76s 65s ATo KJo QJo'],
  flat3: ['QQ-77 AQs-ATs KTs+ QJs JTs T9s AKo AQo', 'KK 66-22 A9s-A2s 98s 87s AJo KQo'],
  limp: ['99-22 A9s-A2s KJs-K7s QTs-Q8s J8s+ T8s+ 97s+ 86s+ 76s 65s 54s AJo-A7o KJo-K9o QTo+ JTo', 'TT ATs KQs QJs A6o-A2o K6s-K2s Q7s-Q5s K8o Q9o J9o T9o 98o'],
}).map(([k, v]) => [k, v.map(range)]));
const WIDE = range('22+ A2s+ K5s+ Q7s+ J7s+ T7s+ 96s+ 86s+ 75s+ 64s+ 54s A2o+ K8o+ Q9o+ J9o+ T9o 98o');
const STRONG = range('TT+ AQs+ AKo'), TOP = range('QQ+ AKs AKo'), PAIRS = range('KK+');
const by = ([sure, some], loose) => k => sure.has(k) ? 1 : some.has(k) ? loose ? 1 : .35 : loose && WIDE.has(k) ? .35 : 0;

const lerp = (row, bb) => { // ตารางมีเป็นช่วงๆ ค่าระหว่างกลางเฉลี่ยตามระยะ
  const x = clamp(bb, STACKS[0], STACKS.at(-1)), hi = STACKS.findIndex(s => s >= x), lo = Math.max(0, STACKS[hi] === x ? hi : hi - 1);
  const a = row(STACKS[lo]), b = row(STACKS[hi]), t = hi === lo ? 0 : (x - STACKS[lo]) / (STACKS[hi] - STACKS[lo]);
  return a.map((v, i) => v + (b[i] - v) * t);
};
const openList = (c, behind) => OPENS[c.game][clamp(behind, 1, MAX_BEHIND)] || OPENS.cash[1];

// น้ำหนักของมือ 169 แบบ จากสิ่งที่คนนั้นทำก่อน flop
export function preRange(c, who, until, loose) {
  const w = Array(169).fill(1), mul = f => { for (let k = 0; k < 169; k++) w[k] *= f(k); };
  let raises = 0, limped = false;
  for (const a of c.line) {
    if (a.street || a.at >= until) break;
    if (a.who === who) {
      if (a.kind === 'raise' && !raises) {
        const behind = c.n - 1 - c.order.indexOf(who), eff = c.eff(who, a.others);
        if (a.allIn && eff <= 20) { const ev = lerp(s => c.jam.push(c.ante, s, clamp(behind, 1, MAX_BEHIND)), eff); mul(k => ev[k] > (loose ? -.3 : -.03) ? 1 : 0); }
        else { const l = openList(c, behind); mul(k => l[k] === 'play' ? 1 : l[k] === 'edge' ? loose ? 1 : .5 : loose && WIDE.has(k) ? .4 : 0); }
      } else if (a.kind === 'raise') mul(by(a.allIn && c.eff(who, a.others) <= 25 && raises === 1 ? SETS.shove : raises === 1 ? SETS.three : SETS.four, loose));
      else if (a.kind === 'call') {
        if (!raises) { mul(by(SETS.limp, loose)); limped = true; }
        else if (a.toCall >= a.left[who] && raises === 1) mul(by(SETS.shove, loose));
        else if (raises > 1) mul(by(limped ? SETS.flat : SETS.flat3, loose));
        else { const o = c.line.find(x => x.kind === 'raise').who, far = c.n - 1 - c.order.indexOf(o); mul(by(c.bbSeat === who ? BBCALL[c.game][far > 4 ? 'early' : far > 2 ? 'late' : 'btn'] : SETS.flat, loose)); }
      } else if (a.kind === 'check') mul(k => STRONG.has(k) ? .3 : 1);
    }
    if (a.kind === 'raise') raises++;
  }
  return w;
}

const HARD = (q, hit) => { const r = 1 / (1 + Math.exp((.82 - q) / .04)); return Math.min(.9, .05 + .8 * r + (q < .6 ? 1.2 * hit : 0)); };
const soft = f => f && ((q, hit) => .35 + .65 * f(q, hit));
// สิ่งที่คนนั้นทำในรอบนี้บอกว่าถือไพ่แบบไหน
function styleOf(c, who, street, until, loose) {
  const own = c.line.filter(a => a.street === street && a.who === who && a.at < until && a.kind !== 'fold'), a = own.findLast(x => x.kind === 'raise') || own.at(-1);
  if (!a) return null;
  const f = a.kind === 'check' ? not(PLAY.small) : a.kind === 'call' ? a.toCall / a.pot < .34 ? PLAY.callSmall : PLAY.callBig
    : a.top > 0 || (a.to - a.top) / a.pot > 1.1 ? HARD : (a.to - a.top) / a.pot < .5 ? PLAY.small : PLAY.big;
  return loose ? soft(f) : f;
}

// น้ำหนักของไพ่ 1326 คู่ของเรากับคู่แข่งหนึ่งคน ณ ก่อนการกระทำที่ until (street = ไล่ถึงรอบไหน)
function* rangesAt(c, foe, until, street, loose, rand) {
  const w = [c.me, foe].map(who => { const p = preRange(c, who, until, loose); return Float64Array.from(KIND, k => p[k]); });
  for (let s = 1; s <= street; s++) {
    const act = [c.me, foe].map(who => styleOf(c, who, s, until, loose));
    if (act.some(Boolean)) yield* narrow(w, c.board.slice(0, s + 2), act, rand);
  }
  // ไพ่ที่เราถือจริงต้องอยู่ในช่วงมือของเราเสมอ และคู่แข่งถือไพ่ใบเดียวกับเราหรือบนโต๊ะไม่ได้
  const used = new Set(c.board.slice(0, street ? street + 2 : 0)), top = Math.max(...w[0]) || 1;
  for (let i = 0; i < ALL; i++) if (used.has(CA[i]) || used.has(CB[i])) w[0][i] = w[1][i] = 0;
  w[0][c.combo] = Math.max(w[0][c.combo], top * .5);
  return w;
}

// เราได้ส่วนแบ่งกี่ส่วนของกอง ถ้าคู่แข่งแต่ละคนถือไพ่ตามน้ำหนักนี้
// seen = ฟังก์ชันรับแต้มของทุกคนในแต่ละรอบ (เราก่อน แล้วตามลำดับ foes)
export function share(hole, foes, board, rand, tries = 3000, seen = null) {
  const lists = foes.map(w => {
    const ids = [], cum = [];
    let t = 0;
    for (let i = 0; i < ALL; i++) if (w[i] > 0 && !hole.includes(CA[i]) && !hole.includes(CB[i])) { t += w[i]; ids.push(i); cum.push(t); }
    return { ids, cum, t };
  });
  if (lists.some(l => !l.t)) return null;
  const used = new Uint8Array(52);
  let got = 0, n = 0;
  for (let k = 0; k < tries * 4 && n < tries; k++) {
    used.fill(0);
    for (const x of [...hole, ...board]) used[x] = 1;
    const held = [];
    for (const { ids, cum, t } of lists) {
      const r = rand() * t;
      let a = 0, b = ids.length - 1;
      while (a < b) { const m = (a + b) >> 1; if (cum[m] > r) b = m; else a = m + 1; }
      const x = CA[ids[a]], y = CB[ids[a]];
      if (used[x] || used[y]) break;
      used[x] = used[y] = 1; held.push([x, y]);
    }
    if (held.length < lists.length) continue;
    const full = [...board];
    while (full.length < 5) { const x = Math.floor(rand() * 52); if (!used[x]) { used[x] = 1; full.push(x); } }
    const mine = fastScore([...hole, ...full]);
    let best = 1, ties = 1;
    if (seen) seen([mine, ...held.map(f => fastScore([...f, ...full]))]);
    for (const f of held) { const s = fastScore([...f, ...full]); if (s > mine) { best = 0; break; } if (s === mine) ties++; }
    got += best / ties; n++;
  }
  return n ? got / n : null;
}

// ---------- ตัดสิน ----------
// k: good = เล่นดี (ตัดสินใจยากแล้วถูก), right = ถูก, edge = ก้ำกึ่ง, soft = พอได้ แต่มีทางดีกว่า, miss = พลาด, ไม่มี k = ไม่ตัดสิน
// lost = เสียไปกี่ BB เทียบกับทางที่ดีที่สุด (null = ตารางบอกแค่ถูกผิด)

const MISS = .15; // พลาดไม่ถึงเท่านี้ (BB) ถือว่าพอได้

function byEv(c, ev, went, src, more) { // ev = ลงเงินดีกว่าทิ้งไพ่กี่ BB, went = เราลงเงินไหม
  if (more.stack < STACKS[0] - 1 && ev < 0 && ev > -.4) return { src, k: 'edge', lost: 0, best: 'fold', ev, ...more }; // ชิปน้อยกว่าที่ตารางมี ต้องเล่นหลวมกว่าตาราง
  const lost = went ? Math.max(0, -ev) : Math.max(0, ev);
  const k = Math.abs(ev) < EDGE ? 'edge' : lost ? lost < MISS ? 'soft' : 'miss' : Math.abs(ev) < .6 && (went || WIDE.has(c.hand)) ? 'good' : 'right';
  return { src, k, lost: k === 'edge' ? 0 : lost, best: ev > 0 ? 'play' : 'fold', ev, ...more };
}

// all-in เป็นคนแรก คิดเป็นเงินรางวัลกับชิปจริงของทุกคน: คนข้างหลังตามเมื่อคุ้มเงินของเขา (แน่น) หรือคุ้มชิป (หลวม) คิดถึงคน call คนแรก
// ได้ [ดีกว่า fold กี่ BB ถ้าเขาแน่น, ถ้าเขาหลวม]
function pushMoney(c, a) {
  const { m, me, eq } = c, all = a.left[me], put = [...a.put], left = [...a.left], at = c.order.indexOf(me), behind = c.order.slice(at + 1).filter(i => a.others.includes(i));
  const row = lerp(s => c.jam.push(c.ante, s, clamp(behind.length, 1, MAX_BEHIND)), c.eff(me, a.others)), fold = m.settle(a.left, a.put, a.dead, { [behind.at(-1)]: 1 })[me];
  put[me] += all; left[me] = 0;
  const steal = m.settle(left, put, a.dead, { [me]: 1 })[me];
  const callers = behind.map((i, k) => {
    const pay = Math.min(left[i], Math.max(0, put[me] - put[i])), p = [...put], l = [...left];
    p[i] += pay; l[i] -= pay;
    const [won, lost] = [2, 0].map(x => m.settle(l, p, a.dead, { [me]: 1, [i]: x })), next = behind[k + 1], out = m.settle(left, put, a.dead, { [me]: 1 })[i];
    const pot = a.dead + sum(p.map(x => Math.min(x, p[i])));
    return { i, next, need: [(out - lost[i]) / (won[i] - lost[i]), pay / pot].map(x => x + AFTER * (behind.length - 1 - k)), win: lost[me], lose: won[me] }; // lost = เขาแพ้ คือเราชนะ
  });
  return [false, true].map(loose => {
    const mine = row.map(ev => +(ev > (loose ? -.15 : -.03))), his = row.map((_, k) => eq.vs(k, mine) ?? 0);
    let clear = 1, ev = 0;
    for (const x of callers) {
      const w = his.map(e => +(e >= x.need[+loose])), n = [0, 0];
      for (let k = 0; k < ALL; k++) if (!c.hole.includes(CA[k]) && !c.hole.includes(CB[k])) { n[0]++; n[1] += w[KIND[k]]; }
      const q = n[1] / n[0], e = q ? eq.vs(c.hand, w) : 0;
      ev += clear * q * (e * x.win + (1 - e) * x.lose); clear *= 1 - q;
    }
    return (ev + clear * steal - fold) / m.unit;
  });
}

function firstIn(c, a) {
  const behind = c.n - 1 - c.order.indexOf(c.me), eff = c.eff(c.me, a.others), size = a.to / c.bb;
  if (eff <= JAM_MAX) {
    const ev = lerp(s => c.jam.push(c.ante, s, clamp(behind, 1, MAX_BEHIND)), eff)[c.hand], big = a.kind === 'raise' && (a.allIn || a.to >= .4 * (a.left[c.me] + a.bet[c.me]));
    if ((a.kind === 'fold' || big) && c.eq && (c.heads || c.tax(a) >= .01)) { // ตารางให้ทุกคนชิปเท่ากันและคิดแค่ชิป ใช้ไม่ได้ตรงๆ เมื่อเงินรางวัลมีผล
      const evs = pushMoney(c, a), [lo, hi] = [Math.min(...evs), Math.max(...evs)];
      return byEv(c, lo > 0 ? lo : hi < 0 ? hi : 0, big, 'jam', { stack: eff, behind, money: true });
    }
    if (a.kind === 'fold' || big) return byEv(c, ev, big, 'jam', { stack: eff, behind });
    // raise เล็กหรือเข้าเบาตอนชิปน้อย ตารางไม่มีคำตอบตรงๆ บอกได้แค่มือนี้ควรเล่นไหม
    if (ev < -MISS && !WIDE.has(c.hand)) return { src: 'jam', k: 'miss', lost: null, best: 'fold', stack: eff, behind };
    return ev > MISS && a.kind === 'call' && behind > 1 ? { src: 'jam', k: 'soft', lost: null, best: 'play', stack: eff, behind } : { src: 'jam', k: 'edge', lost: 0, best: ev > 0 ? 'play' : 'fold', stack: eff, behind };
  }
  const at = b => openList(c, b)[c.hand], says = at(behind), base = { src: 'open', behind, best: says };
  if (a.kind === 'fold') return { ...base, k: says === 'fold' ? 'right' : says === 'edge' ? 'edge' : at(behind + 2) === 'play' ? 'miss' : 'soft', lost: null }; // พลาดชัด = ต้องเปิดแม้นั่งก่อนหน้านี้สองที่
  const near = behind > 2 ? at(behind - 1) !== 'fold' : behind === 2 ? WIDE.has(c.hand) : BBCALL.tour.btn.some(s => s.has(c.hand)); // หลุดตารางไปนิดเดียว
  const off = c.n > 2 && says === 'fold' ? near ? 'soft' : 'miss' : null;
  if (a.kind === 'call') return behind < 2 ? { ...base, k: off === 'miss' && !WIDE.has(c.hand) ? 'soft' : 'edge', lost: null, limp: true } : { ...base, k: off || 'soft', lost: null, limp: true };
  if (off) return { ...base, k: off, lost: null };
  if (size > 4.5 && eff > 25 && !a.allIn) return { ...base, k: 'soft', lost: null, big: size };
  if (a.allIn && eff > 25) return { ...base, k: 'soft', lost: null, big: size };
  return { ...base, k: says === 'edge' ? 'edge' : 'right', lost: null };
}

function overLimps(c, a, limps) {
  const strong = STRONG.has(c.hand), base = { src: 'limp', limps, best: strong ? 'raise' : 'any' }, size = a.to / c.bb, want = 3 + limps;
  if (a.kind === 'check') return strong ? { ...base, k: 'soft', lost: null, want } : { ...base, k: 'right', lost: null };
  if (a.kind === 'fold') return strong ? { ...base, k: 'miss', lost: null, want } : WIDE.has(c.hand) ? null : { ...base, k: 'right', lost: null };
  if (a.kind === 'call') return strong ? { ...base, k: 'soft', lost: null, want } : WIDE.has(c.hand) || c.order.indexOf(c.me) >= c.n - 2 ? null : { ...base, k: 'miss', lost: null, best: 'fold' };
  if (!WIDE.has(c.hand)) return a.toCall ? { ...base, k: 'miss', lost: null, best: 'fold' } : { ...base, k: 'soft', lost: null, best: 'check' };
  if (size < want - 1 && !a.allIn) return { ...base, k: 'soft', lost: null, want, small: size };
  return openList(c, 5)[c.hand] === 'play' ? { ...base, k: 'right', lost: null } : null;
}

// คนเปิดคนเดียว ยังไม่มีใครตาม และเรายังไม่ได้ทำอะไร: เทียบตารางตามที่นั่งของเรากับของคนเปิด
function facingOpen(c, a, last, far, eff, small) {
  const mine = c.n - 1 - c.order.indexOf(c.me), seat = c.me === c.bbSeat ? 'bb' : mine === 1 ? 'sb' : mine === 2 ? 'btn' : 'ip', spot = spotOf(far), size = last.to / c.bb;
  const at = s => defend(c.game, seat, s, size), best = at(spot)?.[c.hand];
  if (!best) return null;
  const strong = STRONG.has(c.hand), base = { src: 'rfi', lost: null, best, from: c.pos[last.who], seat: c.pos[c.me], open: size > 3.3 ? size : 0 };
  const lone = best === 'call' && (eff < 25 || base.open); // ชิปน้อยหรือเขาเปิดใหญ่ มือที่แค่ตามได้ จะทิ้งก็ไม่ผิด
  if (a.kind === 'fold') return { ...base, k: best === 'fold' ? openList(c, 5)[c.hand] === 'play' ? 'good' : 'right' : best === 'any' || lone ? 'edge' : best === 'raise' || strong ? 'miss' : 'soft' };
  if (best === 'fold') { // มือที่เล่นได้ถ้าเขาเปิดจากตำแหน่งท้ายกว่านี้ = หลุดไปนิดเดียว
    const next = base.open ? spot : wider(spot), z = base.open ? 2.3 : size, chart = next && (defend(c.game, seat, next, z) || defend(c.game, 'btn', next, z)); // BTN เจอ CO เปิด: ไม่มีตารางที่คนเปิดนั่งท้ายกว่านั้น
    const near = (chart ? chart[c.hand] !== 'fold' : WIDE.has(c.hand)) || seat === 'bb' && WIDE.has(c.hand);
    const light = far === 1 || a.kind === 'call' && WIDE.has(c.hand) && HANDS[c.hand][2] === 's'; // คนเปิดเหลือเราคนเดียวเปิดกว้างมาก และ call ด้วยไพ่ดอกเดียวกันเรียงกันเสียไม่มาก
    return { ...base, k: near || light ? 'soft' : 'miss', near: near || light };
  }
  if (a.kind === 'raise') {
    if (a.allIn && eff > 45) return { ...base, k: 'soft', huge: eff };
    if (small) return { ...base, k: 'soft', small };
    return { ...base, k: best === 'raise' ? 'right' : best === 'both' ? strong ? 'right' : 'good' : 'edge' };
  }
  return { ...base, k: best === 'raise' ? 'soft' : best === 'any' ? 'edge' : 'right' };
}

function facingRaise(c, a, raises, clean) {
  const last = raises.at(-1), strong = STRONG.has(c.hand), base = { src: 'pre', raises: raises.length, lost: null }, small = a.kind === 'raise' && !a.allIn && a.to / a.top < 2.2 ? a.to / a.top : 0;
  if (raises.length > 1) {
    if (a.kind === 'fold') return PAIRS.has(c.hand) ? { ...base, k: 'miss', best: 'raise' } : strong ? null : { ...base, k: WIDE.has(c.hand) && SETS.flat3.every(s => !s.has(c.hand)) ? 'good' : 'right', best: 'fold' };
    if (strong) return { ...base, k: 'right', best: 'raise' };
    const wide = WIDE.has(c.hand), cheap = a.toCall / a.pot; // cheap = จ่ายเพิ่มกี่ส่วนของกอง ยิ่งถูกยิ่งตามด้วยมือกลางๆ ได้
    if (SETS.flat3.some(s => s.has(c.hand)) || wide && (c.n === 2 || a.kind === 'call' && cheap < .2)) return null;
    return { ...base, k: wide && raises.length === 2 && (a.kind === 'raise' || cheap < .45) ? 'soft' : 'miss', best: 'fold' };
  }
  const far = c.n - 1 - c.order.indexOf(last.who), eff = c.eff(c.me, [last.who]);
  if (clean && eff > 18 && last.to / c.bb <= 5) return facingOpen(c, a, last, far, eff, small);
  if (a.kind === 'raise') {
    if (small && (strong || WIDE.has(c.hand))) return { ...base, k: 'soft', best: 'raise', small };
    return strong ? { ...base, k: 'right', best: 'raise' } : WIDE.has(c.hand) ? null : { ...base, k: 'miss', best: 'fold' };
  }
  if (a.kind === 'fold' && strong) return { ...base, k: TOP.has(c.hand) || far <= 5 ? 'miss' : 'soft', best: 'raise' };
  if (a.kind === 'fold') return WIDE.has(c.hand) && far <= 3 ? null : { ...base, k: 'right', best: 'fold' };
  if (strong) return null;
  return WIDE.has(c.hand) || a.toCall / (a.win + a.toCall) < .2 ? null : { ...base, k: 'miss', best: 'fold' };
}

// ตามแล้วได้เสียเป็นเงินรางวัลเท่าไรเทียบกับ fold ends = { ลำดับแต้มของเรากับคู่แข่ง: กี่ครั้ง } ยังมีรอบต่อไปให้ถือว่า check กันจนเปิดไพ่
// need = ต้องชนะกี่ส่วนถึงเท่าทุน
function byMoney(c, a, foes, ends) {
  const { m, me } = c, put = [...a.put], left = [...a.left], got = { fold: 0, call: 0, win: 0, wins: 0, lose: 0, loses: 0 };
  put[me] += a.toCall; left[me] -= a.toCall;
  let n = 0;
  for (const [key, times] of ends) {
    const s = key.split(',').map(Number), him = Object.fromEntries(foes.map((f, i) => [f, s[i + 1]])), top = Math.max(...s.slice(1));
    const call = m.settle(left, put, a.dead, { ...him, [me]: s[0] })[me];
    n += times; got.fold += times * m.settle(a.left, a.put, a.dead, him)[me]; got.call += times * call;
    if (s[0] > top) { got.win += times * call; got.wins += times; } else if (s[0] < top) { got.lose += times * call; got.loses += times; }
  }
  const win = got.win / got.wins, lose = got.lose / got.loses, fold = got.fold / n;
  return { ev: (got.call - got.fold) / n / m.unit, need: win > lose ? clamp((fold - lose) / (win - lose), 0, 1) : null };
}

// ตามหรือไม่ตาม เทียบ odds กับโอกาสชนะ เจอคู่แข่งกี่คนก็ได้
function* callOdds(c, a, rand) {
  const foes = a.others.filter(i => a.street || a.left[i] === 0 || c.line.some(x => x.at < a.at && x.who === i && ['call', 'raise'].includes(x.kind)));
  const board = c.board.slice(0, a.street ? a.street + 2 : 0), eq = [], cash = [];
  if (!foes.length) return null;
  for (const loose of [false, true]) {
    const w = [];
    for (const f of foes) w.push((yield* rangesAt(c, f, a.at, a.street, loose, rand))[1]);
    const ends = c.m && new Map(), x = share(c.hole, w, board, rand, 3000, ends && (l => { const s = [...new Set(l)].sort((p, q) => p - q), k = l.map(v => s.indexOf(v)).join(); ends.set(k, (ends.get(k) || 0) + 1); }));
    if (x == null) return null;
    if (c.m) cash.push(byMoney(c, a, foes, ends));
    eq.push(x); yield;
  }
  const chip = a.toCall / (a.win + a.toCall), need = c.m ? sum(cash.map(x => x.need ?? chip)) / cash.length : chip, evs = c.m ? cash.map(x => x.ev) : eq.map(x => (x * (a.win + a.toCall) - a.toCall) / c.bb), [lo, hi] = [Math.min(...evs), Math.max(...evs)];
  const more = a.others.length - foes.length, last = a.toCall >= a.left[c.me] || (foes.every(i => a.left[i] === 0) && !more) || (a.street === 3 && a.others.length === 1); // last = จ่ายแล้วไม่มีเดิมพันต่อ
  const out = { src: 'odds', need, eq: [Math.min(...eq), Math.max(...eq)], foes: foes.length, last, cost: a.toCall / c.bb, prize: a.win / c.bb, ...(c.m && { money: true, chip, heads: c.heads }) };
  const gap = last ? more ? .06 : .03 : .1, big = (a.win + a.toCall) / c.bb >= 10; // ยังมีรอบต่อไปเผื่อมากขึ้น เพราะมีเงินที่ได้หรือเสียเพิ่ม
  if (a.kind === 'fold') {
    const weak = (!last || a.street === 3) && a.street > 0 && !c.pretty(a.street) ? .1 : 0; // ยังไม่มีคู่ โอกาสชนะบนกระดาษใช้ได้จริงไม่หมด
    if (out.eq[0] > need + gap + weak && lo > .5) return { ...out, k: 'miss', best: 'play', lost: last ? lo : null };
    return out.eq[1] < need + (last ? 0 : .02) ? { ...out, k: big && c.pretty(a.street) ? 'good' : 'right', best: 'fold', lost: null } : { ...out, k: 'edge', lost: 0 };
  }
  if (a.kind === 'raise' && !last) return null; // raise ใส่เขา ไม่ได้วัดกันที่ odds อย่างเดียว
  if (out.eq[1] < need - gap && hi < -.3) return { ...out, k: 'miss', best: 'fold', lost: last ? -hi : null };
  return out.eq[0] >= need ? { ...out, k: big && last && out.eq[0] < .75 && out.eq[0] > need + .04 ? 'good' : 'right', best: 'play', lost: null } : { ...out, k: 'edge', lost: 0 };
}

// turn กับ river ตัวต่อตัว: คำนวณ GTO ของมือจริงทั้งรอบ แล้วเทียบทุกตาของเรา (turn เป็นแบบย่อ ดู turn.js)
function* solved(c, foe, rand, street) {
  const acts = c.line.filter(a => a.street === street), first = acts[0], who = [first.who, first.who === c.me ? foe : c.me], me = who.indexOf(c.me), round = x => Math.round(x / c.bb * 100) / 100;
  const pot = round(first.pot), stack = round(Math.min(first.left[c.me], first.left[foe])), games = [];
  const line = acts.map(a => a.kind === 'fold' ? -1 : round(a.kind === 'check' ? a.bet[a.who] : Math.min(a.to, first.left[c.me], first.left[foe])));
  for (const loose of [false, true]) {
    const w = yield* rangesAt(c, foe, first.at, street - 1, loose, rand), card = c.board[street + 1], both = [w[0], w[1]].map((x, side) => {
      const top = Math.max(...x), l = [];
      for (let i = 0; i < ALL; i++) if (x[i] > top * .03 && CA[i] !== card && CB[i] !== card && (!side || (!c.hole.includes(CA[i]) && !c.hole.includes(CB[i])))) l.push({ a: CA[i], b: CB[i], w: x[i], k: KIND[i] });
      return street === 2 ? thin(l, MOST, c.board.slice(0, 4), rand, x => !side && x.a === CA[c.combo] && x.b === CB[c.combo]) : l;
    });
    if (both.some(l => l.length < 3)) return [];
    const o = { board: c.board.slice(0, street + 2), pot, stack, line, hands: me ? [both[1], both[0]] : both, rand }, g = street === 2 ? new Turn(o) : new River(o);
    if (g.deal) yield* g.deal();
    for (let i = 0; i < ROUNDS; i++) { g.step(); if (street === 2 || i % 4 === 3) yield; }
    games.push(g.average());
  }
  const out = [], route = [], often = [1, 1]; // often = คู่แข่งเล่นมาแบบนี้บ่อยแค่ไหนตาม GTO
  let d = games.map(g => g.root);
  for (const a of acts) {
    const pick = d[0].real;
    if (pick == null) break;
    if (a.who !== c.me) games.forEach((g, m) => { const P = g.p[1 - me], w = g.reach(route).w[1 - me], t = sum(w); often[m] = t ? w.reduce((s, x, i) => s + x * d[m].avg[pick * P.n + i], 0) / t : 0; });
    if (a.who === c.me && !a.auto && Math.min(...often) < RARE) out.push({ at: a.at, street, ...(a.toCall && a.kind !== 'raise' ? yield* callOdds(c, a, rand) : null) });
    else if (a.who === c.me && !a.auto) {
      const looks = [];
      for (const g of games) {
        const x = g.look(route), P = g.p[me], i = P.a.findIndex((v, j) => v === Math.max(...c.hole) && P.b[j] === Math.min(...c.hole));
        const r = g.ahead(me, x.theirs, new Float64Array(P.n))[i];
        looks.push({ evs: x.evs.map(e => e[i]), eq: (1 + r / x.all[i]) / 2 }); yield;
      }
      const now = pot + d[0].paid[0] + d[0].paid[1], losses = looks.map(l => Math.max(...l.evs) - l.evs[pick]), tops = looks.map(l => l.evs.indexOf(Math.max(...l.evs)));
      if (street === 2) { // ทางเดียวกันที่ดีกว่าในทั้งสองแบบ เช่น fold ทั้งที่ call หรือ raise ก็ดีกว่ามาก
        const gain = d[0].acts.map((_, i) => Math.min(...looks.map(l => l.evs[i] - l.evs[pick]))), i = gain.indexOf(Math.max(...gain));
        losses.push(gain[i]); tops.fill(i);
      }
      const lost = Math.min(...losses), names = tops.map(t => d[0].acts[t].name), chose = d[0].acts[pick], best = d[0].acts[tops[0]], agree = names[0] === names[1];
      const other = Math.min(...looks.map(l => Math.max(...l.evs) - Math.max(...l.evs.filter((_, i) => d[0].acts[i].name !== chose.name)))); // ถ้าเลือกอย่างอื่นจะเสียเท่าไร
      const bar = k => Math.max(BAR[street][k][0] * now, BAR[street][k][1]), grade = lost > bar('miss') ? agree ? 'miss' : 'soft' : Math.max(...losses) <= bar('fine') ? now >= 6 && other > .08 * now && chose.name !== 'check' && (chose.name !== 'fold' || c.pretty(street)) ? 'good' : 'right' : lost > bar('soft') ? 'soft' : 'edge';
      const bluff = ['miss', 'soft'].includes(grade) && ['bet', 'raise'].includes(best.name) && !['bet', 'raise'].includes(chose.name) && Math.max(...looks.map(l => l.eq)) < .4, k = bluff ? 'soft' : grade; // ไม่ได้ bluff ไม่นับว่าพลาด เพราะจะได้ผลไหมขึ้นกับว่าเขายอม fold หรือเปล่า
      const owe = Math.max(0, d[0].paid[1 - me] - d[0].paid[me]);
      out.push({ at: a.at, street, src: street === 2 ? 'turn' : 'river', k, lost: ['miss', 'soft'].includes(k) && !bluff ? lost : 0, bluff, best: best.name, chose: chose.name, sizing: chose.name === best.name, to: best.to, part: (best.to - d[0].paid[1 - me]) / (now + owe), mine: (chose.to - d[0].paid[1 - me]) / (now + owe), allIn: best.allIn, eq: looks.map(l => l.eq).sort((x, y) => x - y), need: owe / (now + owe) });
    }
    route.push(pick); d = d.map(x => x.kids[pick]);
    if (d[0].end) break;
  }
  return out;
}

// flop ตัวต่อตัว ยังไม่มีใครลงเงิน: pot นี้ตรงกับแบบไหนที่คำนวณไว้ (tools/flop/) null = ไม่มี
// คนที่แค่ call ก่อน flop แล้วต้องพูดก่อน ไม่ได้คำนวณ เพราะแทบทุกมือควร check ให้คน raise อยู่แล้ว
export function flopSpot(h, line = replay(h)) {
  const n = h.seats.length, { me } = h, a = line.find(x => x.street === 1 && x.who === me), first = line.find(x => x.street === 1);
  if (!a || a.auto || a.toCall || !['check', 'raise'].includes(a.kind) || first.others.length !== 1 || h.bomb || h.acts.some(x => x.name === 'Straddle')) return null;
  const foe = a.others[0], pre = line.filter(x => !x.street), raises = pre.filter(x => x.kind === 'raise'), r = raises.at(-1);
  if (!first.left[me] || !first.left[foe] || !r || raises.length > 2 || ![me, foe].includes(r.who) || pre.some(x => x.kind === 'call' && x.at < raises[0].at)) return null;
  const late = i => i || n, last = late(me) > late(foe), lead = late(r.who) < late(me === r.who ? foe : me), spr = Math.min(first.left[me], first.left[foe]) / first.pot, order = orderOf(n), far = n - 1 - order.indexOf(r.who);
  if (!last && !lead) return null;
  if (raises.length === 2) return spr < .5 || spr > 6 ? null : { a, last, spr, cases: [lead ? 'bb3' : 'ip3'] };
  if (spr < 1) return null;
  return { a, last, spr, cases: lead ? [h.seats[r.who].pos === 'SB' ? 'sb' : 'cold'] : far <= 2 ? ['btn'] : far >= 5 ? ['early'] : ['btn', 'early'] }; // เปิดจากกลางโต๊ะ: ต้องตรงกันทั้งแบบเปิดต้นและเปิดท้าย
}

function* onFlop(c, a, spot, bytes, rand) {
  const at = readFlop(bytes, c.board.slice(0, 3), c.hole), got = spot.cases.map(x => at(x, spot.spr, spot.last));
  if (got.some(x => !x)) return null;
  const lo = Math.min(...got.map(x => x[0])), hi = Math.max(...got.map(x => x[1])), bet = a.kind === 'raise', now = a.pot / c.bb; // lo, hi = bet ดีกว่า check กี่ส่วนของ pot
  const lost = Math.max(0, bet ? -hi : lo) * now, most = Math.max(0, bet ? -lo : hi) * now, sure = Math.max(0, bet ? lo : -hi) * now, bar = k => Math.max(BAR[1][k][0] * now, BAR[1][k][1]) - 1e-9;
  if (bet && lost < bar('soft') && a.to / a.pot > 1.5) return null; // ลงใหญ่กว่าที่คำนวณไว้มาก บอกไม่ได้ว่าถูก
  const eq = [];
  for (const loose of [false, true]) {
    const x = share(c.hole, [(yield* rangesAt(c, a.others[0], a.at, 1, loose, rand))[1]], c.board.slice(0, 3), rand);
    if (x == null) return null;
    eq.push(x); yield;
  }
  eq.sort((x, y) => x - y);
  const grade = lost >= bar('miss') ? 'miss' : lost >= bar('soft') ? 'soft' : most <= bar('fine') ? bet && now >= 6 && sure >= .08 * now ? 'good' : 'right' : 'edge';
  if ((c.m ? c.tax(a) >= TAX : c.icm) && !bet && ['miss', 'soft'].includes(grade)) return { src: 'flop', k: 'edge', lost: 0, best: 'bet', eq }; // ใกล้ได้เงิน ตารางคิดแค่ชิป เล่นเบาไว้ก่อนอาจถูกแล้ว
  const bluff = !bet && ['miss', 'soft'].includes(grade) && eq[1] < .4, k = bluff ? 'soft' : grade;
  return { src: 'flop', k, lost: ['miss', 'soft'].includes(k) && !bluff ? lost : 0, bluff, best: lost > 0 === bet ? 'check' : 'bet', eq };
}

// ใกล้ได้เงิน: ตารางกับ odds คิดแค่ชิป การทิ้งไพ่แน่นกว่านั้นอาจถูกแล้ว และทัวร์ที่มีค่าหัว ตามหลวมกว่านั้นอาจถูกแล้ว
// คิดเป็นเงินรางวัลมาแล้วไม่ต้องผ่อน ยกเว้นเกมเก่าที่มีค่าหัวแต่ไม่รู้ยอด
function allow(c, a, r) {
  if (r?.money && (c.heads || !c.ko)) return r;
  if (!r || !['miss', 'soft'].includes(r.k) || !['jam', 'odds', 'rfi', 'turn'].includes(r.src)) return r;
  if (!r.money && (c.m ? c.tax(a) >= TAX : c.icm) && a.kind === 'fold' && (r.lost ?? 1) < 1.5) return { ...r, k: 'edge', lost: 0, icm: true };
  if (c.ko && a.kind !== 'fold' && a.others.some(i => a.left[i] === 0 && a.bet[i] <= a.left[c.me] + a.bet[c.me]) && (r.lost ?? 1) < 1.5) return { ...r, k: 'edge', lost: 0, ko: true };
  return r;
}

// เงินรางวัลของมือนี้ null = ไม่รู้ครบ (ยังซื้อใหม่ได้ ไม่ได้ตั้งเงินรางวัล หรือเกมเก่า) หรือไม่ต่างจากคิดเป็นชิป
// เกมเก่ามีแค่ชิปของคนที่ได้ไพ่ จึงใช้ได้เมื่อทุกคนที่เหลืออยู่ในมือ และใกล้เงินรางวัลพอที่จะปิดรับแล้ว
function moneyOf(h, near, prizes) {
  const list = h.pay?.prizes || prizes, others = h.others || (!h.pay && near && h.left === h.seats.length ? [] : null);
  if (!list || !others) return null;
  const start = [...h.seats.map(s => s.stack), ...others], heads = h.heads?.length === start.length ? h.heads : null;
  if (start.length > MOST_LEFT || start.length < 3 && !heads) return null; // สองคนสุดท้ายไม่มีค่าหัว คิดเป็นชิปก็ได้คำตอบเดียวกัน
  return new Money({ start, prizes: list, heads, pko: h.pay?.ko === 'pko', bb: h.bb });
}

// วิเคราะห์หนึ่งมือ ทำงานทีละนิด (yield) หน้าจอจะได้ไม่ค้าง
// jam = ตาราง all-in, game = { mode, paid, ko } ได้ { spots, k, lost }
// eq = ตารางจาก equityTable, prizes = รางวัลของเกมเก่าที่ไม่ได้เก็บไว้กับมือ, flop = ไฟล์ของ flop นี้จาก loadFlop (ไม่มีก็ได้ แค่ไม่ตัดสิน check กับ bet บน flop)
export function* review(h, { jam, eq = null, mode, paid = 0, ko = false, prizes = null, flop = null }) {
  const n = h.seats.length, line = replay(h), order = orderOf(n), { me, bb } = h, cards = h.seats[me].cards, hole = cards.map(toInt), ante = (h.ante + h.each * n) / bb >= .5;
  const near = mode === 'tournament' && paid > 0 && h.left > 2 && h.left <= paid + 2, m = mode === 'tournament' ? moneyOf(h, near, prizes) : null, taxes = {};
  const c = {
    m, eq: m && eq, heads: !!m?.heads, tax: a => Math.max(0, ...a.others.map(i => taxes[i] ??= m.tax(me, i))),
    n, me, bb, line, order, jam, pos: h.seats.map(s => s.pos), ante, ko, hole, hand: handOf(cards), board: h.board.map(toInt), game: ante ? 'tour' : 'cash', bbSeat: h.seats.findIndex(s => s.pos === 'BB'),
    icm: near,
    combo: CA.findIndex((a, i) => a === Math.max(...hole) && CB[i] === Math.min(...hole)),
    eff: (who, others) => Math.min(h.seats[who].stack, Math.max(0, ...others.map(i => h.seats[i].stack))) / bb,
    pretty: street => { // ไพ่ดูดีพอที่การทิ้งต้องใช้ความคิด: ก่อน flop เป็นมือน่าเล่น หลัง flop มีคู่ขึ้นไป
      if (!street) return WIDE.has(c.hand);
      const b = c.board.slice(0, street + 2);
      return fastScore([...hole, ...b]) >= 16 ** 5 && hole.some(x => b.some(y => x >> 2 === y >> 2)) || hole[0] >> 2 === hole[1] >> 2;
    },
  };
  const rand = seeded(h.no * 7919 + hole[0] * 53 + hole[1]), spots = [], done = {}, own = line.filter(a => a.who === me && !a.auto), odd = h.bomb || h.acts.some(a => a.name === 'Straddle');
  const tiny = a => a.kind === 'raise' && !a.allIn && a.to / a.pot < .2 && a.pot / bb >= 6 ? { src: 'small', k: 'soft', lost: null, best: 'raise', mine: a.to / a.pot } : null;
  const add = (a, r) => { r = allow(c, a, r); spots.push({ at: a.at, street: a.street, ...(r || {}) }); };
  for (const a of own) {
    yield;
    if (a.kind === 'fold' && !a.toCall) { add(a, { src: 'free', k: 'miss', best: 'check', lost: null }); continue; }
    const before = line.filter(x => x.street === a.street && x.at < a.at);
    if (!a.street) {
      if (odd) { add(a, null); continue; }
      const raises = before.filter(x => x.kind === 'raise'), limps = before.filter(x => x.kind === 'call').length;
      if (!raises.length) { add(a, limps || me === c.bbSeat ? overLimps(c, a, limps) : firstIn(c, a)); continue; }
      const shover = raises[0], eff = c.eff(me, [shover.who]), only = raises.length === 1 && shover.allIn && !limps && !before.some(x => x.kind === 'call');
      const cash = only && m && (c.heads || c.tax(a) >= .01) ? yield* callOdds(c, a, rand) : null;
      if (cash) add(a, cash);
      else if (only && eff <= JAM_MAX && eff >= STACKS[0] - 1) {
        const k = clamp(n - 1 - order.indexOf(shover.who), 1, MAX_BEHIND), seat = clamp(k - (n - 1 - order.indexOf(me)) - 1, 0, k - 1);
        add(a, byEv(c, lerp(s => jam.call(ante, s, k, seat), eff)[c.hand], a.kind !== 'fold', 'jam', { stack: eff, call: true }));
      } else if (a.toCall >= a.left[me] || a.others.some(i => a.left[i] === 0 && a.bet[i] >= a.top)) add(a, yield* callOdds(c, a, rand));
      else add(a, facingRaise(c, a, raises, raises.length === 1 && !limps && !before.some(x => x.who === me)));
      continue;
    }
    if (a.street >= 2 && a.others.length === 1 && a.left[me] + a.bet[me] > 0) {
      const first = line.find(x => x.street === a.street), foe = a.others[0];
      if (m && a.toCall && (a.toCall >= a.left[me] || !a.left[foe]) && (c.heads || c.tax(a) >= TAX)) { add(a, yield* callOdds(c, a, rand)); continue; } // เหลือแค่ตามหรือทิ้ง คิดเป็นเงินได้ตรงๆ
      if (first.others.length === 1 && first.left[foe] > 0 && first.left[me] > 0) {
        if (first.pot < SMALL * bb && !line.some(x => x.street === a.street && x.to >= SMALL * bb)) { add(a, a.street === 2 && a.toCall ? yield* callOdds(c, a, rand) : null); continue; } // กองเล็กมาก ได้เสียไม่ถึง 1 BB ไม่คุ้มเวลาคำนวณ
        const r = done[a.street] ??= yield* solved(c, foe, a.street === 2 ? seeded(h.no * 7919 + hole[0] * 53 + hole[1] + 1) : rand, a.street); // turn สุ่มแยก คำตอบของ river จะได้ไม่ขึ้นกับมัน
        const s = r.find(x => x.at === a.at);
        if (a.street === 3) { if (s) spots.push(s); continue; }
        if (s?.k) { add(a, s); continue; } // turn ที่คำนวณไม่ได้ ใช้วิธีเดิมข้างล่าง
      }
    }
    if (a.toCall) add(a, yield* callOdds(c, a, rand));
    else {
      const at = flop && flopSpot(h, line), r = at?.a.at === a.at ? yield* onFlop(c, a, at, flop, seeded(h.no * 7919 + hole[0] * 53 + hole[1] + 2)) : null, small = tiny(a); // สุ่มแยกเหมือน turn
      add(a, small && r?.k !== 'miss' ? small : r);
    }
  }
  const has = k => spots.some(s => s.k === k);
  return { spots, k: ['miss', 'soft', 'good', 'right', 'edge'].find(has) || null, lost: sum(spots.map(s => s.lost || 0)) };
}

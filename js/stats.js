// สถิติผู้เล่น คิดจากมือที่จบแล้วบนเครื่องเจ้าห้อง ไม่ยุ่งกับหน้าจอหรือเน็ตเวิร์ก
// ยอดที่เป็น BB เก็บเป็น BB x 100 (จำนวนเต็ม) และไม่เก็บไพ่ที่ไม่ได้เปิดให้เห็นบนโต๊ะ
import { fullPts } from './engine.js';
import { splitHands } from './hands.js';
import { countThemes } from './popular.js';

const RANKS = '23456789TJQKA', SUITS = 'shdc';
const toInt = c => RANKS.indexOf(c[0]) * 4 + SUITS.indexOf(c[1]);
const TOP = 3; // เก็บมือเด่นแต่ละแบบกี่มือต่อเกม
const MIN_BB = 10; // bad beat / draw ไม่ติด นับเฉพาะมือที่ลงไปอย่างน้อยเท่านี้

// ---------- โอกาสชนะ ----------

const cnt = new Uint8Array(13), suitN = new Uint8Array(4), suitMask = new Uint16Array(4);
function straightTop(m) {
  for (let t = 12; t >= 4; t--) if ((m >> (t - 4) & 31) === 31) return t;
  return (m & 0x100f) === 0x100f ? 3 : -1;
}

// คะแนนไพ่ 5-7 ใบแบบเร็ว เลขมากกว่าชนะ (ลำดับตรงกับ bestHand ใน engine)
export function fastScore(cards) {
  cnt.fill(0); suitN.fill(0); suitMask.fill(0);
  let mask = 0, flush = -1;
  for (const c of cards) {
    const r = c >> 2, s = c & 3;
    cnt[r]++; mask |= 1 << r; suitMask[s] |= 1 << r;
    if (++suitN[s] === 5) flush = s;
  }
  const pack = (cat, ...k) => { let v = cat; for (let i = 0; i < 5; i++) v = v * 16 + (k[i] ?? 0); return v; };
  const tops = (m, n) => { const out = []; for (let r = 12; r >= 0 && out.length < n; r--) if (m >> r & 1) out.push(r); return out; };
  if (flush >= 0) { const t = straightTop(suitMask[flush]); if (t >= 0) return pack(8, t); }
  let four = -1, three = -1, p1 = -1, p2 = -1;
  for (let r = 12; r >= 0; r--) {
    if (cnt[r] === 4 && four < 0) four = r;
    else if (cnt[r] === 3 && three < 0) three = r;
    else if (cnt[r] >= 2) { if (p1 < 0) p1 = r; else if (p2 < 0) p2 = r; }
  }
  if (four >= 0) return pack(7, four, ...tops(mask & ~(1 << four), 1));
  if (three >= 0 && p1 >= 0) return pack(6, three, p1);
  if (flush >= 0) return pack(5, ...tops(suitMask[flush], 5));
  const st = straightTop(mask);
  if (st >= 0) return pack(4, st);
  if (three >= 0) return pack(3, three, ...tops(mask & ~(1 << three), 2));
  if (p2 >= 0) return pack(2, p1, p2, ...tops(mask & ~(1 << p1 | 1 << p2), 1));
  if (p1 >= 0) return pack(1, p1, ...tops(mask & ~(1 << p1), 3));
  return pack(0, ...tops(mask, 5));
}

const rest = used => { const u = new Set(used), d = []; for (let c = 0; c < 52; c++) if (!u.has(c)) d.push(c); return d; };

// ส่วนแบ่งที่แต่ละมือควรได้ เหลือไพ่ไม่เกิน 2 ใบนับครบทุกแบบ ก่อน flop สุ่มเอา (ลำดับสุ่มตายตัว ทุกเครื่องจึงได้เลขเดียวกัน)
export function equity(holes, board, dead = [], tries = 4000) {
  const share = holes.map(() => 0), deck = rest([...holes.flat(), ...board, ...dead]), need = 5 - board.length;
  let n = 0, seed = 1;
  const random = () => { // mulberry32
    seed = seed + 0x6d2b79f5 | 0;
    let x = Math.imul(seed ^ seed >>> 15, 1 | seed);
    x = x + Math.imul(x ^ x >>> 7, 61 | x) ^ x;
    return ((x ^ x >>> 14) >>> 0) / 2 ** 32;
  };
  const count = add => {
    const full = [...board, ...add], v = holes.map(x => fastScore([...x, ...full])), m = Math.max(...v), k = v.filter(x => x === m).length;
    v.forEach((x, i) => { if (x === m) share[i] += 1 / k; });
    n++;
  };
  if (need <= 0) count([]);
  else if (need === 1) for (const a of deck) count([a]);
  else if (need === 2) { for (let i = 0; i < deck.length; i++) for (let j = i + 1; j < deck.length; j++) count([deck[i], deck[j]]); }
  else for (let t = 0; t < tries; t++) {
    for (let i = 0; i < need; i++) { const j = i + Math.floor(random() * (deck.length - i)); [deck[i], deck[j]] = [deck[j], deck[i]]; }
    count(deck.slice(0, need));
  }
  return share.map(x => x / n);
}

// โอกาสชนะที่โชว์บนโต๊ะ มีเมื่อทุกคนที่ยังลุ้นเปิดไพ่แล้ว คิดจากไพ่ที่ทุกจอเห็นเท่านั้น (ไม่รู้ไพ่ของคนที่ fold)
// ได้ { id: [ส่วนแบ่ง] } ถ้าเปิดสองรอบและสองกระดานต่างกันแล้วจะมีสองค่า
export function tableOdds({ street, players, board, board2 }) {
  const live = players.filter(p => p.inHand && !p.folded);
  if (!street || live.length < 2 || !live.every(p => p.show && p.cards.length === 2 && p.cards.every(Boolean))) return null;
  const holes = live.map(p => p.cards.map(toInt)), a = board.map(toInt), b = (board2 || []).map(toInt);
  const runs = [equity(holes, a, b.filter(c => !a.includes(c)), 12000)];
  if (board2 && b.join() !== a.join()) runs.push(equity(holes, b, a.filter(c => !b.includes(c)), 12000));
  return Object.fromEntries(live.map((p, i) => [p.id, runs.map(r => r[i])]));
}

// จำนวนไพ่ใบถัดไปที่ทำให้มือที่ i ขึ้นนำคนเดียว
function outs(holes, board, i) {
  return rest([...holes.flat(), ...board]).filter(c => {
    const v = holes.map(x => fastScore([...x, ...board, c]));
    return v.every((x, j) => j === i || v[i] > x);
  }).length;
}

// ---------- จดทีละมือ ----------

export const newGame = (id, at) => ({ id, at, hands: 0, rake: 0, players: {}, top: { best: [], pot: [], beat: [], draw: [] } });

// h มือที่เล่น, w ชนะ, v ลงเงินเองก่อน flop, r raise ก่อน flop, a all-in, s ถึงเปิดไพ่, sw ชนะตอนเปิดไพ่, pot กองใหญ่สุดที่ชนะ,
// net ได้เสีย (BB), chips ได้เสีย (ชิป), luck ได้จริงลบที่ควรได้ตอน all-in, ko น็อกใครไปกี่ครั้ง, best ไพ่ใหญ่สุด
const blank = () => ({ h: 0, w: 0, v: 0, r: 0, a: 0, s: 0, sw: 0, pot: 0, net: 0, chips: 0, luck: 0, ko: {}, best: null });

function keepTop(list, item) {
  list.push(item);
  list.sort((a, b) => b.val - a.val);
  list.length = Math.min(TOP, list.length);
}

// มือเดียวกันอาจจดสองที่ (สถิติของบัญชี กับไฮไลต์ของห้อง) โอกาสชนะคิดครั้งเดียวพอ
const known = new WeakMap();
function odds(hand, ...args) {
  if (!known.has(hand)) known.set(hand, new Map());
  const m = known.get(hand), key = JSON.stringify(args);
  if (!m.has(key)) m.set(key, equity(...args));
  return m.get(key);
}

// ดวงไพ่: นับทุกมือที่ได้ไพ่ รวมมือที่หมอบ เก็บแค่จำนวนครั้ง
// n มือที่ได้ไพ่, pp ได้คู่ในมือ, f t r = ไพ่ในมือเข้าคู่กับไพ่กลางภายใน flop / turn / river (นับเฉพาะมือที่ไม่ได้คู่มาแต่แรก)
function countCards(g, rows, full, pidOf) {
  if (full?.length !== 5 || !full.every(Boolean)) return;
  const rank = c => toInt(c) >> 2, board = full.map(rank);
  for (const r of rows) {
    const pid = pidOf(r.id);
    if (!pid) continue;
    const c = (g.cards ??= {})[pid] ??= { n: 0, pp: 0, f: 0, t: 0, r: 0 }, [a, b] = r.cards.map(rank), at = board.findIndex(x => x === a || x === b);
    c.n++;
    if (a === b) { c.pp++; continue; }
    if (at < 0) continue;
    c.r++; if (at < 4) c.t++; if (at < 3) c.f++;
  }
}

// ใครลงเงินเล่นเองและใคร raise ก่อน flop บ้าง
function preflop(hand) {
  const voluntary = new Set(), raised = new Set();
  let top = hand.bb;
  for (const [street, id, name, n] of hand.acts) if (street === 0) {
    if (['Call', 'Bet', 'Raise', 'All-in'].includes(name)) { voluntary.add(id); if (n > top) raised.add(id); }
    if (name !== 'Ante') top = Math.max(top, n);
  }
  return { voluntary, raised };
}

// นับ [มือ, VPIP, PFR] ของแต่ละที่นั่งไว้โชว์บนโต๊ะ เพิ่มตอนจบมือเท่านั้น ระหว่างมือจึงไม่บอกอะไรเกินที่เห็น
export function tallyHand(t, hand) {
  const { voluntary, raised } = preflop(hand);
  for (const { id } of hand.rows) { const x = t[id] ??= [0, 0, 0]; x[0]++; x[1] += voluntary.has(id); x[2] += raised.has(id); }
}

// hand = รายการเดียวกับมือย้อนหลัง บวก full (ไพ่กลางครบ 5 ใบ), pots, runAt (ไพ่กลางกี่ใบตอนที่ไม่มีใครเล่นต่อได้แล้ว), wins, showdown, out
// pidOf(id) = บัญชีของผู้เล่น หรือ undefined ถ้าไม่ได้ login
export function recordHand(g, hand, pidOf) {
  const { bb, rows, wins, pots } = hand, cbb = n => Math.round(n * 100 / bb), won = id => wins.find(w => w.id === id)?.amount || 0;
  const stat = id => { const pid = pidOf(id); return pid && (g.players[pid] ??= blank()); };
  g.hands++; g.rake = (g.rake || 0) + cbb(hand.rake || 0);
  countCards(g, rows, hand.full, pidOf);

  const { voluntary, raised } = preflop(hand), jammed = new Set(hand.acts.filter(a => a[2] === 'All-in').map(a => a[1]));

  const shown = hand.showdown ? rows.filter(r => !r.folded && r.show) : [];
  const brief = (row, val, more = {}) => ({
    val, no: hand.no, bb, pot: cbb(hand.pot), board: hand.board.join(' '), ...(hand.board2 && { board2: hand.board2.join(' ') }),
    name: row.name, pid: pidOf(row.id) || '', ...more,
    rows: rows.filter(r => r.show || won(r.id)).map(r => ({ name: r.name, pid: pidOf(r.id) || '', cards: r.show ? r.cards.join(' ') : '', hand: r.show ? r.hand : '', net: cbb(r.net) })),
  });

  for (const r of rows) {
    const p = stat(r.id), got = won(r.id);
    if (!p) continue;
    p.h++; p.net += cbb(r.net); p.chips += r.net;
    if (got) { p.w++; p.pot = Math.max(p.pot, cbb(hand.pot)); }
    if (voluntary.has(r.id)) p.v++;
    if (raised.has(r.id)) p.r++;
    if (jammed.has(r.id)) p.a++;
    if (shown.includes(r)) { p.s++; if (got) p.sw++; }
  }
  for (const o of hand.out || []) for (const id of o.by) {
    const a = stat(id), b = pidOf(o.id);
    if (a && b) a.ko[b] = (a.ko[b] || 0) + 1;
  }

  const main = [...rows].sort((a, b) => won(b.id) - won(a.id))[0];
  keepTop(g.top.pot, brief(main, cbb(hand.pot)));
  if (shown.length < 2) return;

  const board = hand.board.map(toInt), holes = shown.map(r => r.cards.map(toInt));
  shown.forEach((r, i) => {
    const score = Math.max(...[hand.board, hand.board2].filter(Boolean).map(b => fastScore([...holes[i], ...b.map(toInt)]))), p = stat(r.id);
    const item = brief(r, score, { hand: r.hand });
    keepTop(g.top.best, item);
    if (p && score > (p.best?.val ?? -1)) p.best = { val: score, hand: r.hand, cards: r.cards.join(' '), board: item.board, ...(item.board2 && { board2: item.board2 }) };
  });

  // ดวงตอน all-in: ได้จริงเทียบกับที่ควรได้ตามโอกาส ณ ตอนที่เงินลงครบ
  if (hand.runAt != null && hand.runAt < 5) {
    const want = {}, then = board.slice(0, hand.runAt);
    for (const pot of pots) {
      const in_ = shown.filter(r => pot.ids.includes(r.id)), out_ = shown.filter(r => !pot.ids.includes(r.id));
      const eq = in_.length > 1 ? odds(hand, in_.map(r => r.cards.map(toInt)), then, out_.flatMap(r => r.cards.map(toInt))) : [1];
      in_.forEach((r, i) => { want[r.id] = (want[r.id] || 0) + eq[i] * pot.amount; });
    }
    for (const r of shown) { const p = stat(r.id); if (p) p.luck += cbb(won(r.id) - (want[r.id] || 0)); }
  }

  if (hand.board2) return; // เปิดสองรอบแล้วไม่นับ bad beat
  const losers = shown.filter(r => !won(r.id) && r.put >= MIN_BB * bb);
  if (!losers.length) return;
  const eqs = [0, 3, 4].map(n => [n, odds(hand, holes, board.slice(0, n))]);
  for (const r of losers) {
    const i = shown.indexOf(r), [at, eq] = eqs.map(([n, e]) => [n, e[i]]).sort((a, b) => b[1] - a[1])[0];
    if (eq >= .7) keepTop(g.top.beat, brief(r, Math.round(eq * 1000), { at, hand: r.hand }));
    const a = outs(holes, board.slice(0, 3), i), b = outs(holes, board.slice(0, 4), i);
    if (a >= 8 && b >= 8 && eqs[1][1][i] < .7 && eqs[2][1][i] < .5) keepTop(g.top.draw, brief(r, a + b, { outs: [a, b], hand: r.hand }));
  }
}

// ---------- สรุปเป็นเอกสารหนึ่งเกม ----------

// รวมจำนวนครั้งของดวงไพ่หลายชุด (หลายเกม หรือหลายคน)
export function addCards(list) {
  const sum = { n: 0, pp: 0, f: 0, t: 0, r: 0 };
  for (const c of list) for (const k in sum) sum[k] += c[k];
  return sum;
}

// luck = ของแต่ละคน ส่งแยกให้เจ้าตัวอ่านได้คนเดียว, cards = ยอดรวมที่ทุกคนเห็น ไม่บอกว่าใคร
// คนหรือมือน้อยไปไม่ส่งยอดรวม เพราะเอาของตัวเองมาลบแล้วเดาไพ่ที่เพื่อนหมอบได้
function luckOf(cards) {
  const list = Object.values(cards || {}), sum = addCards(list);
  return list.length ? { luck: cards, ...(list.length >= 3 && sum.n >= 100 && { cards: sum }) } : {};
}

// t = Table, accounts = { token: { pid, name } }
// ended = เลิกเล่นแล้ว จึงแนบดวงไพ่กับมือของแต่ละคนได้ ระหว่างเล่นห้ามแนบ เพราะเทียบเลขก่อนกับหลังแล้วเดาไพ่ที่หมอบได้ และห้ามใช้ตัววิเคราะห์ช่วยเล่น
export function gameDoc(g, t, { room, host, done, ended = done, now, accounts = t.s.accounts }) {
  const s = t.s, c = s.cfg, tour = c.mode === 'tournament', over = tour && s.phase === 'finished', m = tour && t.money();
  const players = {};
  for (const p of s.players) {
    const a = accounts[p.token];
    if (!a) continue;
    const x = { ...blank(), ...g.players[a.pid], name: a.name, ...(p.seed && { seed: p.seed }) };
    if (over) {
      const n = s.players.length, places = t.paidPlaces;
      Object.assign(x, { place: p.place, buys: p.buys, addon: !!p.addon, kos: p.kos, pts: fullPts(n, p.place) }); // แต้มเต็ม คนที่ไม่ติดเงินและไม่ใช่ bubble ถูกปรับเป็น 1 ตอนรวมใน rank.js
      if (m) {
        const prize = t.prizeOf(p), won = c.bountyMode === 'off' ? 0 : p.won, paid = (1 + p.buys) * c.buyIn + (p.addon ? c.addonCost : 0);
        const dealt = !!s.dealt && p.id in s.dealt.shares;
        Object.assign(x, { paid, prize, won, money: prize + won - paid, itm: dealt || p.place <= places, bubble: !dealt && p.place === places + 1 });
      }
    }
    if (x.h || over) players[a.pid] = x;
  }
  // คนที่เล่นไปแล้วแต่ไม่ได้อยู่ในรายชื่อโต๊ะแล้ว ยังเก็บสถิติไว้
  for (const pid in g.players) players[pid] ??= { ...g.players[pid], name: Object.values(accounts).find(a => a.pid === pid)?.name || '' };
  const themes = countThemes(g.themes, Object.keys(players).filter(pid => players[pid].h));
  const extra = { mode: c.mode, ...(m && { paid: t.paidPlaces, ko: c.bountyMode !== 'off' }) }, hands = ended ? splitHands(g.log, m && { prizes: m.prizes, ko: c.bountyMode }) : {};
  return {
    id: g.id, v: 1, room, host, mode: c.mode, at: g.at, end: now, done, hands: g.hands, rake: g.rake || 0, bb: c.bb,
    entries: s.players.length, guests: s.players.filter(p => !accounts[p.token]).length, prizes: !!m,
    ...(c.final && { final: c.final }), ...(m && { buyIn: c.buyIn, pool: m.pool, fee: m.fee, bounty: c.bountyMode, dealt: s.dealt?.method || '', ...(m.tix && { tix: m.tix }) }),
    pids: Object.keys(players), players, top: g.top, ...(Object.keys(themes).length && { themes }), ...(ended && luckOf(g.cards)),
    ...(Object.keys(hands).length && { own: Object.fromEntries(Object.entries(hands).map(([pid, x]) => [pid, { ...extra, ...x }])) }), // แยกส่งให้เจ้าตัว ไม่อยู่ในใบผลเกม
  };
}

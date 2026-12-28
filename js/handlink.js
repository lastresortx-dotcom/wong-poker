// มือหนึ่งมือในลิงก์เดียว: ย่อทั้งมือเป็นข้อความต่อท้าย #h= ไม่ผ่านเซิร์ฟเวอร์ และแตกเป็นภาพทีละจังหวะให้หน้าดูมือเล่น (หน้าจออยู่ใน handview.js)
// รูปแบบมือเป็นแบบเดียวกับ readHands ใน hands.js: ที่นั่งเรียงจาก button ไปทางซ้าย
// ลิงก์มาจากใครก็ได้ อ่านกลับแล้วต้องตรวจทุกช่อง ผิดช่องเดียวถือว่าใช้ไม่ได้ทั้งลิงก์
import { positions } from './engine.js';

const VERSION = '1', MAX_LINK = 4000, MAX_ACTS = 200, MAX_CHIPS = 1e12, NAME_LEN = 16;
const CODE = { Fold: 'f', Check: 'x', Call: 'c', Bet: 'b', Raise: 'r', 'All-in': 'j', SB: 's', BB: 'l', Straddle: 't', Ante: 'a' };
const NAME = Object.fromEntries(Object.entries(CODE).map(([k, v]) => [v, k]));
const FORCED = ['SB', 'BB', 'Straddle', 'Ante'];
const RANKS = '23456789TJQKA', SUITS = 'shdc', LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const ORDER = ['BTN', 'SB', 'BB', 'UTG', 'UTG+1', 'UTG+2', 'UTG+3', 'LJ', 'HJ', 'CO'];
const sum = l => l.reduce((a, b) => a + b, 0);

const toLetter = c => c ? LETTERS[RANKS.indexOf(c[0]) * 4 + SUITS.indexOf(c[1])] : '0'; // 0 = ใบที่ไม่ได้เปิด
const toCard = x => { const i = LETTERS.indexOf(x); return i < 0 ? null : RANKS[i >> 2] + SUITS[i & 3]; };
const posOf = n => Object.values(positions(Array.from({ length: n }, (_, i) => ({ id: 'p' + i, inHand: true, seat: i })), 0));

// ชื่อคน: ไทยกับอังกฤษตัวละ 1 byte ตัวอื่น (เช่นอีโมจิ) 4 byte ลิงก์จะได้ไม่ยาว
function packNames(names) {
  const out = [];
  for (const ch of names.join('\n')) {
    const c = ch.codePointAt(0);
    if (c === 10 || (c >= 32 && c < 127)) out.push(c);
    else if (c >= 0xe00 && c < 0xe80) out.push(c - 0xe00 + 128);
    else out.push(1, c >> 16, c >> 8 & 255, c & 255);
  }
  return btoa(String.fromCharCode(...out)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function unpackNames(text) {
  const b = [...atob(text.replace(/-/g, '+').replace(/_/g, '/'))].map(x => x.charCodeAt(0));
  let out = '';
  for (let i = 0; i < b.length; i++) out += b[i] >= 128 ? String.fromCodePoint(b[i] - 128 + 0xe00) : b[i] === 1 ? String.fromCodePoint(b[++i] << 16 | b[++i] << 8 | b[++i]) : String.fromCharCode(b[i]);
  return out.split('\n').map(x => [...x.replace(/[\p{Cc}\p{Cf}\p{Co}\p{Cs}]/gu, '')].slice(0, NAME_LEN).join('').trim());
}

// มือในรายการมือย้อนหลังของห้อง เจ้าห้องที่ยังเป็นเว็บรุ่นเก่าไม่ได้ส่งตำแหน่งกับชิปเริ่มมือมา = แชร์ไม่ได้
export function fromRoom(g) {
  if (g.rows.length < 2 || g.sb == null || !g.rows.every(r => ORDER.includes(r.pos) && r.stack != null)) return null;
  const rows = [...g.rows].sort((a, b) => ORDER.indexOf(a.pos) - ORDER.indexOf(b.pos)), at = Object.fromEntries(rows.map((r, i) => [r.id, i]));
  return {
    no: g.no, sb: g.sb, bb: g.bb, ante: g.ante, each: g.each, bomb: !!g.bomb, board: g.board, board2: g.board2, pot: g.pot, rake: g.rake, me: rows.findIndex(r => r.me),
    seats: rows.map(r => ({ name: r.name, pos: r.pos, stack: r.stack, net: r.net, cards: r.cards })),
    acts: g.acts.filter(a => a[1] in at).map(([street, id, name, to, auto]) => ({ street, who: at[id], name, to: to || 0, auto: !!auto })),
  };
}

// ก่อนแชร์: names = ไม่ใส่ชื่อคนอื่น, mine = ไม่ใส่ไพ่ของเรา
export const hide = (h, { names, mine }) => ({ ...h, seats: h.seats.map((s, i) => ({ ...s, ...(names && i !== h.me && { name: '' }), ...(mine && i === h.me && { cards: null }) })) });

export function encodeHand(h) {
  const num = x => String(Math.max(0, Math.round(x || 0))), cards = l => (l || []).map(toLetter).join('');
  const acts = [0, 1, 2, 3].map(k => h.acts.filter(a => a.street === k).map(a => LETTERS[a.who] + (a.auto ? CODE[a.name].toUpperCase() : CODE[a.name]) + (a.to ? num(a.to) : '')).join(''));
  while (acts.length > 1 && !acts.at(-1)) acts.pop();
  return [VERSION, [h.no, h.sb, h.bb, h.ante, h.each, h.pot, h.rake, h.me + 1, h.bomb ? 1 : 0].map(num).join('_'), cards(h.board) + (h.board2 ? '_' + cards(h.board2) : ''),
    h.seats.map(s => [num(s.stack), num(s.stack + s.net), cards(s.cards)].join('_')).join('-'), packNames(h.seats.map(s => s.name)), acts.join('-')].join('.');
}

const bad = () => { throw new Error('bad link'); };
function read(text) {
  const parts = text.split('.');
  if (text.length > MAX_LINK || parts.length !== 6 || parts[0] !== VERSION) bad();
  const [, meta, boards, seats, names, acts] = parts;
  const num = x => /^\d{1,13}$/.test(x) && +x <= MAX_CHIPS ? +x : bad();
  const cards = (x, sizes) => sizes.includes(x.length) && /^[A-Za-z0]*$/.test(x) ? [...x].map(toCard) : bad();
  const m = meta.split('_').map(num), rows = seats.split('-').map(x => x.split('_')), n = rows.length, who = unpackNames(names), pos = posOf(n), sides = boards.split('_');
  if (m.length !== 9 || n < 2 || n > ORDER.length || who.length !== n || sides.length > 2) bad();
  const [no, sb, bb, ante, each, pot, rake, me, bomb] = m, [board, board2 = null] = sides.map(x => cards(x, [0, 3, 4, 5]));
  if (!bb || me > n || [...board, ...(board2 || [])].includes(null) || (board2 && board2.length !== board.length)) bad();
  const list = rows.map((r, i) => {
    if (r.length !== 3) bad();
    const stack = num(r[0]), own = cards(r[2], [0, 2]);
    return { name: who[i], pos: pos[i], stack, net: num(r[1]) - stack, cards: own.some(Boolean) ? own : null };
  });
  // ไพ่ใบเดียวกันโผล่สองที่ไม่ได้ ยกเว้นไพ่กลางที่ใช้ร่วมกันก่อนเปิดสองรอบ
  const same = board2 ? board2.findIndex((c, i) => c !== board[i]) : 0, all = [...board, ...(board2 ? board2.slice(same < 0 ? 5 : same) : []), ...list.flatMap(s => s.cards || []).filter(Boolean)];
  if (new Set(all).size !== all.length) bad();
  const steps = acts.split('-').flatMap((x, street) => {
    if (street > 3 || !/^([A-J][a-zA-Z]\d*)*$/.test(x)) bad();
    return [...x.matchAll(/([A-J])([a-zA-Z])(\d*)/g)].map(([, w, c, to]) => {
      const name = NAME[c.toLowerCase()], i = LETTERS.indexOf(w);
      return name && i < n ? { street, who: i, name, to: to ? num(to) : 0, auto: c < 'a' } : bad();
    });
  });
  if (steps.length > MAX_ACTS) bad();
  return { no, sb, bb, ante, each, bomb: !!bomb, board, board2, pot, rake, me: me - 1, seats: list, acts: steps };
}
export function decodeHand(text) { try { return read(text); } catch { return null; } }

// #h=… ในลิงก์ ไม่ใช่ลิงก์แชร์มือเป็น null
export const handRoute = (hash = location.hash) => hash.startsWith('#h=') ? hash.slice(3) : null;

// ---------- แตกเป็นภาพทีละจังหวะ ----------

// kind: deal ลง blind แล้ว, act มีคนเล่น, show all-in แล้วเปิดไพ่, street เปิดไพ่กลาง, end จบมือ
// open: 0 เห็นแค่ไพ่คนแชร์, 1 คนที่ยังลุ้นเปิดไพ่, 2 จบมือ เห็นทุกใบที่เปิด
export function frames(h) {
  const n = h.seats.length, zero = () => Array(n).fill(0), left = h.seats.map(s => s.stack), out = [];
  let tot = zero(), bet = zero(), folded = Array(n).fill(false), tag = Array(n).fill(''), dead = 0, board = 0, board2 = 0, street = 0, open = 0;
  const pay = (i, x) => { x = Math.min(left[i], Math.max(0, x)); left[i] -= x; return x; };
  const snap = (kind, more) => out.push({ kind, street, board: h.board.slice(0, board), board2: board2 ? h.board2.slice(0, board2) : null, pot: dead + sum(tot) - sum(bet), bet: [...bet], left: [...left], folded: [...folded], tag: [...tag], open, ...more });
  const sweep = () => { bet = zero(); tag = tag.map((t, i) => folded[i] || (t === 'All-in' && !left[i]) ? t : ''); };
  const act = a => {
    if (a.name === 'Ante') { const x = pay(a.who, a.to); if (h.bomb) tot[a.who] += x; else dead += x; return; } // bomb pot ทุกคนลงเท่ากัน ไม่งั้นคือ ante ที่ BB จ่ายแทนทั้งโต๊ะ
    if (a.name === 'Fold') folded[a.who] = true;
    else { const x = pay(a.who, a.to - bet[a.who]); bet[a.who] += x; tot[a.who] += x; }
    tag[a.who] = a.name;
  };
  if (h.each) for (let i = 0; i < n; i++) tot[i] += pay(i, h.each);
  const forced = h.acts.filter(a => !a.street && FORCED.includes(a.name)), rest = h.acts.filter(a => !forced.includes(a));
  forced.forEach(act);
  snap('deal');
  const alive = () => folded.filter(x => !x).length;
  let from = 0;
  for (street = 0; street < 4; street++) {
    if (street) {
      if (h.board.length < street + 2) break;
      sweep();
      if (!open && alive() > 1 && !rest.some(a => a.street >= street)) { open = 1; from = board; snap('show'); }
      board = street + 2;
      snap('street');
    }
    for (const a of rest.filter(x => x.street === street)) { act(a); snap('act', { who: a.who, name: a.name, to: a.to, auto: a.auto }); }
  }
  street = Math.max(0, board - 2);
  sweep();
  if (h.board2) for (const k of [3, 4, 5]) if (k > from && k <= h.board2.length) { board2 = k; snap('street', { second: true, street: k - 2 }); }
  // คืนส่วนที่ไม่มีใครตาม แล้วจ่ายกองให้คนชนะ
  const [a, b] = [...tot].sort((x, y) => y - x), top = tot.indexOf(a);
  if (a > b && !folded[top]) { tot[top] = b; left[top] += a - b; }
  const end = h.seats.map(s => s.stack + s.net), won = end.map((x, i) => Math.max(0, x - left[i]));
  open = 2;
  snap('end', { won, left: end });
  return out;
}

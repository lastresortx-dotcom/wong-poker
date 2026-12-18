// กติกา Texas Hold'em (No-Limit) ล้วนๆ ไม่ยุ่งกับหน้าจอหรือเน็ตเวิร์ก
// state ทั้งหมดเป็น JSON ธรรมดา จึงเซฟ/โหลดได้ทันที

export const MAX_SEATS = 10;
const SUITS = 'shdc';
const RANKS = '23456789TJQKA';
const LEVELS = [1, 2, 3, 4, 6, 8, 10, 15, 20, 30, 40, 60, 80, 100, 150, 200, 300, 400, 600, 800, 1000];
const STREETS = ['pre', 'flop', 'turn', 'river'];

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

export function cleanConfig(c = {}) {
  const sb = clamp(c.sb, 1, 100000, 10);
  return {
    mode: c.mode === 'tournament' ? 'tournament' : 'cash',
    sb,
    bb: sb * 2,
    stack: clamp(c.stack, sb * 20, 10000000, sb * 200),
    turnSec: clamp(c.turnSec, 10, 180, 30),
    levelMin: clamp(c.levelMin, 1, 120, 10),
  };
}

const cleanName = n => String(n ?? '').replace(/\s+/g, ' ').trim().slice(0, 16) || 'ไม่มีชื่อ';
const sum = (arr, f) => arr.reduce((t, x) => t + f(x), 0);

export class Table {
  constructor(state) { this.s = state; }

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
  seated() { return this.s.players.filter(p => p.seat != null).sort((a, b) => a.seat - b.seat); }
  alive() { return this.seated().filter(p => p.inHand && !p.folded); }
  blindsAt(level) {
    const sb = this.s.cfg.sb * (LEVELS[level] ?? LEVELS.at(-1) * 2 ** (level - LEVELS.length + 1));
    return { sb, bb: sb * 2 };
  }
  log(text) { this.s.log.push(text); if (this.s.log.length > 40) this.s.log.shift(); }

  // เลื่อนเวลาทุกตัว (ใช้ตอนเลิกพัก หรือเจ้าห้องรีเฟรชหน้า)
  shift(ms) {
    for (const k of ['pausedAt', 'deadline', 'nextAt', 'levelEnds']) if (this.s[k] != null) this.s[k] += ms;
  }

  // ---------- คนเข้าออก ----------

  canSeatNew() { return this.s.phase === 'lobby' || (this.cash && this.s.phase === 'playing'); }

  join(token, name, seat) {
    const s = this.s;
    let p = this.byToken(token);
    if (p) { p.name = cleanName(name); p.conn = true; return p; }
    if (!this.canSeatNew()) return null;
    const free = this.freeSeat(seat);
    if (free == null) return null;
    p = {
      id: 'p' + s.nextId++, token, name: cleanName(name), seat: free, conn: true,
      stack: s.cfg.stack, bought: s.cfg.stack, sitOut: false, leaving: false, place: null, timeouts: 0,
      ...this.blankHand(),
    };
    s.players.push(p);
    this.log(`${p.name} เข้าโต๊ะ`);
    return p;
  }

  blankHand() {
    return { inHand: false, folded: false, allIn: false, bet: 0, total: 0, acted: false, cards: [], show: false, last: '', startStack: 0 };
  }

  freeSeat(want) {
    const taken = new Set(this.s.players.map(p => p.seat));
    if (want != null) return Number.isInteger(want) && want >= 0 && want < MAX_SEATS && !taken.has(want) ? want : null;
    for (let i = 0; i < MAX_SEATS; i++) if (!taken.has(i)) return i;
    return null;
  }

  // แตะที่ว่าง: ย้ายที่ หรือกลับมานั่งหลังลุกไป
  sit(token, name, seat) {
    const p = this.byToken(token);
    if (!p) return !!this.join(token, name, seat);
    if (!this.canSeatNew() || (p.inHand && this.s.street)) return false;
    const free = this.freeSeat(seat);
    if (free == null) return false;
    if (p.seat == null) this.log(`${p.name} กลับเข้าโต๊ะ`);
    p.seat = free; p.leaving = false; p.sitOut = false;
    return true;
  }

  leave(id, now) {
    const p = this.byId(id), s = this.s;
    if (!p || p.seat == null) return false;
    if (s.phase === 'lobby') { s.players = s.players.filter(x => x !== p); return true; }
    if (!this.cash) return this.sitOut(id, true, now);
    if (this.midHand && p.inHand) {
      p.leaving = true;
      if (!p.folded && !p.allIn) {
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
    this.log(`${p.name} ลุกจากโต๊ะ (${p.stack})`);
  }

  sitOut(id, on, now) {
    const p = this.byId(id), s = this.s;
    if (!p || p.seat == null || s.phase !== 'playing') return false;
    p.sitOut = !!on; p.timeouts = 0;
    if (s.turn === p.id && s.pausedAt == null) {
      if (on) s.deadline = Math.min(s.deadline, now + 1000);
    }
    return true;
  }

  rebuy(id) {
    const p = this.byId(id), s = this.s;
    if (!this.cash || s.phase !== 'playing' || !p || p.seat == null) return false;
    if ((this.midHand && p.inHand) || p.stack >= s.cfg.stack) return false;
    const add = s.cfg.stack - p.stack;
    p.stack += add; p.bought += add; p.sitOut = false;
    this.log(`${p.name} เติมชิป ${add}`);
    return true;
  }

  // ---------- เริ่ม / พัก / เล่นใหม่ ----------

  start(now) {
    const s = this.s;
    if (s.phase !== 'lobby' || this.seated().filter(p => p.conn).length < 2) return false;
    s.phase = 'playing';
    if (!this.cash) {
      s.players = s.players.filter(p => p.conn); // คนที่หลุดไปก่อนเริ่มไม่นับ
      s.level = 0; s.levelEnds = now + s.cfg.levelMin * 60000;
    }
    const ps = this.seated();
    s.bbSeat = ps[randomInt(ps.length)].seat;
    this.startHand(now);
    return true;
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
      ...p, stack: s.cfg.stack, bought: s.cfg.stack, sitOut: false, leaving: false, place: null, timeouts: 0, ...this.blankHand(),
    }));
    const fresh = Table.create(s.cfg).s;
    this.s = Object.assign(fresh, { players: keep, nextId: s.nextId });
  }

  // ---------- เดินเกม ----------

  canPlay(p) { return p.stack > 0 && (!this.cash || (!p.sitOut && p.conn)); }

  startHand(now) {
    const s = this.s;
    for (const p of s.players) Object.assign(p, this.blankHand());
    Object.assign(s, { street: null, board: [], turn: null, deadline: null, nextAt: null, curBet: 0, result: null });
    const ps = this.seated().filter(p => this.canPlay(p));
    if (ps.length < 2) return false;

    // BB เดินหน้าเสมอ ไม่มีใครโดน BB ซ้ำหรือรอด BB ตอนมีคนออก
    const bbI = Math.max(0, ps.findIndex(p => p.seat > s.bbSeat));
    const at = k => ps[(bbI + k + ps.length * 2) % ps.length];
    const bbP = at(0), sbP = at(-1), btnP = ps.length === 2 ? sbP : at(-2);
    const { sb, bb } = this.cash ? s.cfg : this.blindsAt(s.level);
    Object.assign(s, { sb, bb, btn: btnP.seat, sbSeat: sbP.seat, bbSeat: bbP.seat, handNo: s.handNo + 1, street: 'pre', deck: newDeck() });
    for (const p of ps) { p.inHand = true; p.startStack = p.stack; p.cards = [s.deck.pop(), s.deck.pop()]; }
    this.put(sbP, sb); sbP.last = 'SB';
    this.put(bbP, bb); bbP.last = 'BB';
    s.curBet = bb; s.minRaise = bb;
    this.advance(now, bbP.seat);
    return true;
  }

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
    if (runout) for (const p of alive) p.show = true;
    s.nextAt = now + (runout ? 1600 : 700);
  }

  act(id, type, amt, now) {
    const s = this.s, p = this.byId(id);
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
    this.advance(now, p.seat);
    return true;
  }

  tick(now) {
    const s = this.s;
    if (s.phase !== 'playing' || s.pausedAt != null) return false;
    let changed = false;
    while (s.levelEnds != null && now >= s.levelEnds) {
      s.level++; s.levelEnds += s.cfg.levelMin * 60000; changed = true;
      const b = this.blindsAt(s.level);
      this.log(`Blind ขึ้นเป็น ${b.sb}/${b.bb} ตั้งแต่มือถัดไป`);
    }
    if (s.turn && now >= s.deadline) {
      const p = this.byId(s.turn), n = p.timeouts + 1;
      this.act(p.id, this.options(p).toCall ? 'fold' : 'check', 0, now);
      p.timeouts = n;
      if (n >= 2 || !p.conn) p.sitOut = true;
      return true;
    }
    if (s.nextAt != null && now >= s.nextAt) {
      s.nextAt = null;
      if (s.street === 'end') this.endHand(now);
      else this.dealNext(now);
      return true;
    }
    if (s.street === null && s.nextAt == null) return this.startHand(now) || changed;
    return changed;
  }

  dealNext(now) {
    const s = this.s;
    for (const p of s.players) { p.bet = 0; p.acted = false; if (!p.folded && !p.allIn) p.last = ''; }
    s.curBet = 0; s.minRaise = s.bb;
    if (s.street === 'river') return this.settle(now);
    s.street = STREETS[STREETS.indexOf(s.street) + 1];
    for (let i = s.street === 'flop' ? 3 : 1; i > 0; i--) s.board.push(s.deck.pop());
    this.advance(now, s.btn);
  }

  // แบ่งกองหลัก/กองข้างจากยอดที่แต่ละคนลง
  pots(amountOf = p => p.total) {
    const all = this.s.players.filter(p => p.inHand), alive = all.filter(p => !p.folded);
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
    return pots;
  }

  settle(now) {
    const s = this.s, alive = this.alive(), showdown = alive.length > 1;
    // คืนส่วนที่ไม่มีใครตาม
    const byTotal = s.players.filter(p => p.inHand).sort((a, b) => b.total - a.total);
    const [top, second] = byTotal;
    if (!top.folded && top.total > second.total) { top.stack += top.total - second.total; top.total = second.total; }

    const best = {};
    if (showdown) for (const p of alive) { best[p.id] = bestHand([...p.cards, ...s.board]); p.show = true; }
    const order = [...alive.filter(p => p.seat > s.btn), ...alive.filter(p => p.seat <= s.btn)];
    const won = {}, pots = this.pots();
    for (const pot of pots) {
      let w = order.filter(p => pot.ids.includes(p.id));
      if (showdown) { const m = Math.max(...w.map(p => best[p.id].score)); w = w.filter(p => best[p.id].score === m); }
      const each = Math.floor(pot.amount / w.length);
      let odd = pot.amount - each * w.length; // เศษชิปให้คนแรกทางซ้ายของปุ่ม
      for (const p of w) { won[p.id] = (won[p.id] || 0) + each + (odd-- > 0 ? 1 : 0); }
    }
    const wins = order.filter(p => won[p.id]).map(p => {
      p.stack += won[p.id];
      return { id: p.id, amount: won[p.id], hand: best[p.id]?.name || null, cards: best[p.id]?.cards || [] };
    });
    for (const p of s.players) { p.bet = 0; p.total = 0; p.allIn = p.allIn && p.stack === 0; }
    s.result = { wins, pot: sum(pots, p => p.amount), showdown };
    this.log(`มือ #${s.handNo}: ` + wins.map(w => `${this.byId(w.id).name} ได้ ${w.amount}${w.hand ? ' · ' + w.hand : ''}`).join(', '));

    if (!this.cash) {
      const left = this.seated().filter(p => p.stack > 0);
      s.players.filter(p => p.inHand && p.stack === 0 && p.place == null)
        .sort((a, b) => b.startStack - a.startStack)
        .forEach((p, i) => { p.place = left.length + 1 + i; this.log(`${p.name} ตกรอบ อันดับ ${p.place}`); });
      if (left.length === 1) left[0].place = 1;
    }
    s.street = 'end'; s.turn = null; s.deadline = null;
    s.nextAt = now + (showdown ? 7000 : 3500);
  }

  endHand(now) {
    const s = this.s;
    for (const p of s.players) if (p.leaving) this.standUp(p);
    if (!this.cash && this.seated().filter(p => p.stack > 0).length === 1) {
      s.phase = 'finished'; s.street = null; s.levelEnds = null;
      for (const p of s.players) Object.assign(p, this.blankHand());
      s.board = []; s.result = null;
      return;
    }
    this.startHand(now);
  }

  showCards(id) {
    const p = this.byId(id);
    if (this.s.street !== 'end' || !p?.inHand || p.show) return false;
    p.show = true;
    return true;
  }

  // ---------- สิ่งที่ผู้เล่นแต่ละคนมีสิทธิ์เห็น ----------

  viewFor(id, now) {
    const s = this.s, t = s.pausedAt ?? now, me = this.byId(id);
    const left = x => x == null ? null : Math.max(0, x - t);
    const next = this.blindsAt(s.level + 1), cur = this.cash ? s.cfg : this.blindsAt(s.level);
    return {
      me: me ? me.id : null, cfg: s.cfg, phase: s.phase, paused: s.pausedAt != null,
      handNo: s.handNo, street: s.street, board: s.board, btn: s.street ? s.btn : null,
      sb: this.midHand ? s.sb : cur.sb, bb: this.midHand ? s.bb : cur.bb,
      curBet: s.curBet, turn: s.turn, turnNo: s.turnNo, turnLeft: left(s.deadline), turnMs: s.turnMs,
      level: s.level, levelLeft: left(s.levelEnds), next, canSeat: this.canSeatNew(),
      pot: sum(s.players, p => p.total), pots: this.pots(p => p.total - p.bet).map(p => p.amount),
      result: s.result, log: s.log, opts: me && s.turn === me.id ? this.options(me) : null,
      players: s.players.map(p => ({
        id: p.id, name: p.name, seat: p.seat, conn: p.conn, stack: p.stack, bought: p.bought, sitOut: p.sitOut,
        place: p.place, inHand: p.inHand, folded: p.folded, allIn: p.allIn, bet: p.bet, total: p.total, last: p.last, show: p.show,
        cards: p === me || p.show ? p.cards : p.cards.map(() => null),
      })),
    };
  }
}

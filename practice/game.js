// หนึ่งทัวร์กับบอท: กติกาทั้งหมดใช้ Table ของเว็บ ไฟล์นี้คุมเวลา บอท และจดว่าใครน่าจะถืออะไร ไม่ยุ่งกับหน้าจอ
import { Table, anteAt, sbAt } from '../js/engine.js';
import { logHand, readHands, splitHands } from '../js/hands.js';
import { deal, idOf, mix, nextStreet, pick, play, setup, strength, STYLES } from './sim.js';
import { fresh, learn, moneyFor, taxes } from './advise.js';

const RANKS = '23456789TJQKA', SUITS = 'shdc';
export const toInt = c => RANKS.indexOf(c[0]) * 4 + SUITS.indexOf(c[1]);
export { setup };
export const LEVELS = [50, 100, 150, 200, 300, 400, 500, 600, 800, 1000, 1500, 2000, 3000, 4000, 5000, 6000, 8000, 10000, 15000, 20000, 30000, 40000, 50000, 60000, 80000, 100000];
// from = เริ่มที่ level ไหน (นับจาก 1), stacks = กี่ BB (ไม่มี = เท่ากันหมดที่ bb)
export const MODES = {
  sng9: { name: 'ทัวร์เต็ม 9 คน', note: 'เริ่มคนละ 60 BB ได้เงิน 3 คน', n: 9, from: 2, bb: 60, pay: [50, 30, 20] },
  sng6: { name: 'ทัวร์เต็ม 6 คน', note: 'เริ่มคนละ 60 BB ได้เงิน 2 คน', n: 6, from: 2, bb: 60, pay: [65, 35] },
  bubble: { name: 'ใกล้ได้เงิน', note: 'เหลือ 6 คน ได้เงิน 5 คน', n: 6, from: 10, stacks: [42, 30, 22, 16, 11, 7], pay: [34, 24, 18, 13, 11] },
  final: { name: 'Final table', note: 'เหลือ 9 คน ได้เงินทุกคน', n: 9, from: 12, stacks: [58, 44, 36, 30, 24, 19, 15, 11, 8], pay: [30, 20, 14, 10, 8, 6, 5, 4, 3] },
  three: { name: '3 คนสุดท้าย', note: 'ได้เงินทุกคน ต่างกันที่อันดับ', n: 3, from: 14, stacks: [34, 22, 14], pay: [50, 30, 20] },
};
const NAMES = ['แบงค์', 'มิ้นต์', 'โอ๊ต', 'พลอย', 'เจมส์', 'ฟ้า', 'ต้น', 'แพร', 'นิว', 'กาย', 'ใบเตย', 'บอส'];
const KINDS = ['solid', 'solid', 'solid', 'tight', 'tight', 'loose', 'loose', 'wild'];
const mixUp = (l, r) => { l = [...l]; for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [l[i], l[j]] = [l[j], l[i]]; } return l; };

export class Game {
  constructor({ mode = 'sng9', hands = 8, pool = 10000, rand = Math.random }) {
    const M = MODES[mode], levels = LEVELS.slice(M.from - 1), sb = levels[0];
    Object.assign(this, { mode, M, perLevel: hands, rand, now: 0, count: 0, lastNo: 0, log: {}, style: {}, done: null });
    const t = this.t = Table.create({ mode: 'tournament', sb, levels, stack: (M.bb || 40) * sb * 2, turnSec: 180, levelMin: 120, anteFrom: 1, anteBy: 'bb', payout: M.pay, buyIn: Math.max(1, Math.round(pool / M.n)) });
    const names = mixUp(NAMES, rand), kinds = mixUp(KINDS, rand), chips = M.stacks && mixUp(M.stacks, rand);
    for (let i = 0; i < M.n; i++) { const p = t.join('p' + i, i ? names[i] : 'คุณ'); if (chips) p.stack = p.bought = chips[i] * sb * 2; this.style[p.id] = i ? kinds[(i - 1) % kinds.length] : 'solid'; }
    this.me = t.byToken('p0').id;
    t.onHand = h => { this.last = h; logHand(this.log, h, id => id === this.me ? 'me' : ''); };
    t.start(0); this.begin();
  }
  get s() { return this.t.s; }
  get prizes() { return this.t.money().prizes; }
  get level() { return this.s.level + this.M.from; }
  get toNext() { return this.perLevel - this.count; } // อีกกี่มือ blind ขึ้น (นับมือนี้)
  blinds(level) { const { cfg } = this.s, sb = sbAt(cfg.levels, level - this.M.from); return { sb, bb: sb * 2, ante: anteAt(cfg, level - this.M.from) }; }
  begin() { // แจกมือใหม่แล้ว
    const { s } = this, ps = this.t.seated().filter(p => p.inHand), at = ps.findIndex(p => p.seat === s.btn);
    this.seats = ps.map((_, i) => ps[(at + i) % ps.length].id);
    const start = this.start = this.seats.map(id => this.t.byId(id).startStack);
    this.sim = deal(start, s.sb, s.bb, this.t.blindsAt(s.level).ante);
    this.sim.tax = taxes(moneyFor(start, this.prizes, s.bb), start.length);
    this.w = fresh(start.length); this.T = null; this.lastNo = s.handNo;
  }
  who(id) { return this.seats.indexOf(id); }
  styleAt(i) { return STYLES[this.style[this.seats[i]]]; }
  get board() { return this.s.board.map(toInt); }
  get turn() { return this.s.turn; }
  get mine() { return this.s.turn === this.me; }
  act(kind, to, a = null) { // a = ลำดับใน mix (บอทเท่านั้น) จดไว้เดาไพ่
    const i = this.who(this.s.turn);
    if (a != null) learn(this.w, this.sim, i, a, this.T, this.styleAt(i));
    if (!this.t.act(this.s.turn, { f: 'fold', x: 'check', c: 'call', r: 'raise' }[kind], to, this.now)) throw new Error(`act ${kind} ${to}`);
    play(this.sim, kind, to);
  }
  bot() {
    const i = this.who(this.s.turn), c = this.t.byId(this.s.turn).cards.map(toInt), [kind, to, a] = pick(this.sim, i, mix(this.sim, i, idOf(...c), this.T, this.styleAt(i)), this.rand());
    this.act(kind, to, a);
  }
  // เดินหนึ่งจังหวะเมื่อไม่มีใครต้องตัดสินใจ: เปิดไพ่ จบมือ แจกมือใหม่
  next() {
    const { s } = this, street = s.board.length;
    if (s.phase === 'finished') return false;
    if (s.street === 'end' && ++this.count >= this.perLevel) { this.count = 0; s.levelEnds = this.now; }
    this.now = Math.max(this.now + 1, s.nextAt ?? 0);
    if (s.levelEnds != null && this.count) s.levelEnds = this.now + 1e9;
    this.t.tick(this.now);
    if (s.phase === 'playing' && s.handNo !== this.lastNo) this.begin();
    else if (s.board.length > street) { nextStreet(this.sim); this.T = strength(this.board); this.sim.street < 4 || (this.sim.street = 3); }
    return s.phase === 'playing';
  }
  get place() { return this.t.byId(this.me).place; }
  get out() { return this.t.byId(this.me).out != null || this.s.phase === 'finished'; }
  // ข้อมูลให้ตัวแนะนำ ไม่มีไพ่ของบอทติดไปด้วย
  ask(more = {}) {
    const { sim: { ...s } } = this;
    return { s, me: this.who(this.me), hole: this.t.byId(this.me).cards.map(toInt), board: this.board, w: this.w, styles: this.seats.map((_, i) => this.styleAt(i)), start: this.start, prizes: this.prizes, seed: this.s.handNo * 97 + this.s.turnNo, ...more };
  }
  history() { const x = splitHands(this.log.log, { prizes: this.prizes, ko: 'off' }).me; return x ? readHands(x.list) : []; }
}

// เงินรางวัลกับการตัดสินใจ: ชิปเท่านี้มีค่ากี่บาทตามโอกาสจบแต่ละอันดับ (ICM) รวมค่าหัว ใช้ในตัววิเคราะห์มือ ไม่ยุ่งกับหน้าจอ
// ไม่ได้ใช้จ่ายรางวัลจริง สูตรแบ่งเป็นตัวเดียวกับปุ่ม Deal (dealShares ใน engine.js)
import { dealShares } from './engine.js';
import { ALL, CA, CB, KIND } from './river.js';

export const MOST_LEFT = 10; // เหลือเกินนี้ยังไกลเงินรางวัล และคำนวณช้าขึ้นเท่าตัวต่อคน
const FINE = 1e9; // dealShares ปัดเป็นจำนวนเต็ม ขยายก่อนจะได้ไม่เสียเศษ
const sum = l => l.reduce((a, b) => a + b, 0);

// ---------- โอกาสชนะของไพ่ 169 แบบ ----------

const code = c => c.charCodeAt(0) - 35 - (c > '\\' ? 1 : 0);
// text จาก eq2.js -> { vs(a, w) = มือแบบ a ชนะกี่ส่วนเมื่ออีกฝ่ายถือไพ่ตามน้ำหนัก w ของ 169 แบบ, eq(a, b) }
export function equityTable(text) {
  const H = 169, eq = new Float64Array(H * H).fill(.5), pairs = new Float64Array(H * H);
  if (text.length !== H * (H - 1)) throw new Error('eq2');
  for (let i = 0, p = 0; i < H; i++) for (let j = i + 1; j < H; j++, p += 2) { const x = (code(text[p]) * 90 + code(text[p + 1])) / 8000; eq[i * H + j] = x; eq[j * H + i] = 1 - x; }
  for (let i = 0; i < ALL; i++) for (let j = 0; j < ALL; j++) if (CA[i] !== CA[j] && CA[i] !== CB[j] && CB[i] !== CA[j] && CB[i] !== CB[j]) pairs[KIND[i] * H + KIND[j]]++; // ไพ่ชนกันถือพร้อมกันไม่ได้
  return {
    eq: (a, b) => eq[a * H + b],
    vs(a, w) { let t = 0, x = 0; for (let b = 0; b < H; b++) if (w[b]) { const n = pairs[a * H + b] * w[b]; t += n; x += n * eq[a * H + b]; } return t ? x / t : null; },
  };
}

// ---------- มูลค่าของชิป ----------

// ทุกคนที่ยังเหลือตอนเริ่มมือ: start = ชิป (คนในมือก่อน แล้วตามด้วยคนอื่น), prizes = รางวัลที่ 1, 2, 3, …
// heads = ค่าหัวของแต่ละคน (null = ไม่มี), pko = น็อกแล้วได้ครึ่งเดียว อีกครึ่งไปเพิ่มหัวตัวเอง
export class Money {
  constructor({ start, prizes, heads = null, pko = false, bb }) {
    Object.assign(this, { start, heads, pko });
    const n = start.length, pay = start.map((_, i) => prizes[i] || 0), chips = sum(start), stake = sum(pay) - Math.min(...pay) * n + sum(heads || []);
    this.pay = pay.map(x => x * FINE / (sum(prizes) || 1)); this.big = FINE / (sum(prizes) || 1);
    this.unit = stake / chips * bb; // 1 BB มีค่าเฉลี่ยเท่าไร เงินที่ได้เสียหารด้วยค่านี้จะเทียบกับ BB ได้ (ถ้าคนชนะได้หมดจะเท่ากับชิปพอดี)
    this.known = new Map();
  }
  // ชิปของทุกคนหลังจบมือ -> แต่ละคนมีค่ากี่บาท ชิปหมด = ตกรอบ (เริ่มมือด้วยชิปมากกว่าได้อันดับดีกว่า)
  value(stacks, heads = this.heads) {
    const key = stacks.join() + '|' + (heads || []).join();
    if (this.known.has(key)) return this.known.get(key);
    const alive = [], out = [], v = Array(stacks.length).fill(0), chips = sum(stacks);
    stacks.forEach((x, i) => (x > 0 ? alive : out).push(i));
    dealShares(alive.map(i => stacks[i]), this.pay, 'icm').forEach((x, k) => { v[alive[k]] = x / this.big; });
    out.sort((a, b) => this.start[b] - this.start[a]).forEach((i, k) => { v[i] = this.pay[alive.length + k] / this.big; });
    if (heads) for (const i of alive) v[i] += heads[i] * stacks[i] / chips; // ค่าหัวตัวเองได้คืนเมื่อเป็นแชมป์
    this.known.set(key, v);
    return v;
  }
  // จบมือ: left = ชิปที่ยังไม่ได้ลง, put = ลงไปคนละเท่าไร, dead = เงินในกองที่ไม่นับเป็นของใคร (ante ของ BB), score = แต้มของคนที่ลุ้นกอง { ที่นั่ง: แต้ม }
  settle(left, put, dead, score) {
    const live = Object.keys(score).map(Number), end = this.start.map((x, i) => left[i] ?? x), last = {}, top = Math.max(...live.map(i => put[i]));
    let from = 0;
    for (const to of [...new Set(live.map(i => put[i]))].sort((a, b) => a - b)) {
      const amount = sum(put.map(x => Math.max(0, (to === top ? x : Math.min(x, to)) - from))) + (from ? 0 : dead), ids = live.filter(i => put[i] >= to), best = Math.max(...ids.map(i => score[i])), won = ids.filter(i => score[i] === best);
      for (const i of won) end[i] += amount / won.length;
      for (const i of ids) last[i] = won;
      from = to;
    }
    if (!this.heads) return this.value(end);
    const heads = [...this.heads], got = Array(end.length).fill(0);
    for (const i of live) if (end[i] < 1e-6) {
      const cash = this.pko ? heads[i] / 2 : heads[i];
      for (const w of last[i]) { got[w] += cash / last[i].length; heads[w] += (this.heads[i] - cash) / last[i].length; }
      heads[i] = 0;
    }
    return this.value(end, heads).map((x, i) => x + got[i]);
  }
  // เสี่ยงทั้งกองกับคนนี้ตัวต่อตัว ต้องชนะเกินครึ่งไปเท่าไร (0 = เหมือนคิดเป็นชิป) ไม่นับค่าหัว
  tax(me, foe) {
    const x = Math.min(this.start[me], this.start[foe]), at = d => { const s = [...this.start]; s[me] += d; s[foe] -= d; return this.value(s, null)[me]; };
    const lose = at(-x), win = at(x);
    return win > lose ? (at(0) - lose) / (win - lose) - .5 : 0;
  }
}

// เกมเก่าไม่ได้เก็บรางวัลไว้กับมือ อ่านจากใบผลของเกมแทน ขาดได้ไม่เกินหนึ่งอันดับ (คนที่ไม่ได้ login ไม่อยู่ในใบผล)
export function prizesOf(game, paid) {
  if (!game?.prizes || game.dealt || !game.done || !(paid > 0)) return null;
  const got = Object.values(game.players || {}).filter(p => p.place && p.prize > 0), list = Array.from({ length: Math.max(paid, ...got.map(p => p.place)) }, (_, i) => got.find(p => p.place === i + 1)?.prize ?? null);
  const gaps = list.filter(x => x == null).length, rest = game.pool - sum(list.map(x => x || 0));
  if (gaps > 1 || rest < 0 || !gaps && rest) return null; // ยอดไม่ครบกอง = มีอันดับที่เราไม่รู้
  const out = list.map(x => x ?? rest);
  return out.every((x, i) => x > 0 && (!i || x <= out[i - 1])) ? out : null;
}

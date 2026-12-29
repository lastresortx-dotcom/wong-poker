// งาน onsite (เล่นไพ่จริง เว็บช่วยจดและคิดเลข): ทุกยอดคิดใหม่จาก log ที่เพิ่มได้อย่างเดียว กดผิดก็เพิ่มรายการย้อนกลับ ไม่ลบของเดิม
import { SPEEDS, anteAt } from './engine.js';

const num = (v, lo, hi, d) => { v = v === '' || v == null ? NaN : Number(v); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; };
const int = (...a) => Math.round(num(...a));
const sum = (list, f) => list.reduce((a, x) => a + f(x), 0);
export const money = x => Math.round(x * 100) / 100; // บาท ละเอียดสุดเป็นสตางค์

export const ROUNDS = [1, 10, 20, 50, 100, 500], WARNS = [0, 30, 60, 120, 300], MAX_ROWS = 60, MAX_ITM = 10, MAX_NOTE = 500, MAX_TABLES = 20, MAX_QR = 240000;
// รูป QR ที่ย่อแล้ว (ขนาดเดียวกับในกฎของฐานข้อมูล)
export const okQr = x => typeof x === 'string' && x.length < MAX_QR && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(x);

// ---------- ตาราง blind: แถว level = { s, b, a, m } แถวพัก = { r: true, m } (m = นาที) ----------

// ปัดให้ลงตัวกับชิปจริงที่เล็กที่สุดบนโต๊ะ
export function buildLevels({ speed = 'normal', sb = 100, min = 15, breakEvery = 4, breakMin = 10, anteFrom = 3 } = {}) {
  const unit = sb % 100 ? sb : sb / 2, fit = x => Math.max(unit, Math.round(x / unit) * unit), rows = [];
  let last = 0, n = 0;
  const { mult, ant } = SPEEDS[speed] || SPEEDS.normal;
  mult.forEach((m, i) => {
    const s = fit(sb * m);
    if (s <= last) return;
    last = s; n++;
    rows.push({ s, b: s * 2, a: !anteFrom || n < anteFrom ? 0 : ant?.[i] ? fit(sb * ant[i]) : s * 2, m: min });
    if (breakEvery && n % breakEvery === 0) rows.push({ r: true, m: breakMin });
  });
  if (rows.at(-1).r) rows.pop();
  return rows;
}
// preset ที่บันทึกไว้จากห้องออนไลน์
export const fromPreset = x => x.levels.flatMap((s, i) => [{ s, b: s * 2, a: anteAt(x, i) || 0, m: x.levelMin }, ...(x.breakEvery && (i + 1) % x.breakEvery === 0 && i + 1 < x.levels.length ? [{ r: true, m: x.breakMin }] : [])]);

export function cleanLevels(list) {
  const out = (Array.isArray(list) ? list : []).slice(0, MAX_ROWS).map(x => x?.r ? { r: true, m: int(x.m, 1, 240, 10) }
    : { s: int(x?.s, 1, 1e9, 1), b: int(x?.b, 1, 1e9, 2), a: int(x?.a, 0, 1e9, 0), m: int(x?.m, 1, 240, 15) });
  return out.some(x => !x.r) ? out : buildLevels();
}

// ---------- เงินรางวัล ----------

const PAY = { 1: [100], 2: [65, 35], 3: [50, 30, 20], 4: [40, 27, 20, 13], 5: [36, 24, 17, 13, 10], 6: [33, 22, 16, 12, 9, 8], 7: [30, 20, 15, 12, 9, 8, 6],
  8: [28, 19, 14, 11, 9, 7, 6, 6], 9: [27, 18, 13, 11, 9, 7, 6, 5, 4], 10: [26, 17, 13, 10, 8, 7, 6, 5, 4, 4] };
export const payFor = itm => PAY[int(itm, 1, MAX_ITM, 1)];
// แนะนำตามจำนวนคน คนน้อยใช้ชุดเดียวกับทัวร์ออนไลน์ คนเยอะราว 15% ได้เงิน
export const suggestPay = n => n < 5 ? PAY[1] : n < 6 ? [70, 30] : n < 9 ? [60, 30, 10] : n < 13 ? PAY[3] : n < 21 ? PAY[4] : payFor(Math.min(MAX_ITM, 5 + Math.floor((n - 21) / 8)));
export const pctOk = a => Array.isArray(a) && a.length > 0 && a.length <= MAX_ITM && a.every(x => Number.isInteger(x) && x > 0) && sum(a, x => x) === 100;

// แบ่งกองตาม % ปัดลงทีละ step บาท เศษทั้งหมดให้ที่ 1
export function splitPool(pool, pct, players, step = 1) {
  const cut = pct.slice(0, Math.max(1, players)), all = sum(cut, x => x), list = cut.map(x => Math.floor(money(pool * x / all) / step) * step);
  list[0] = money(list[0] + pool - sum(list, x => x));
  return list;
}

// ---------- ค่าของงาน ----------

export function cleanCfg(kind, c = {}) {
  const name = String(c.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
  // ประกาศถึงคนสมัคร, สมัครเองผ่านลิงก์ได้ไหม และรับสูงสุดกี่คน (0 = ไม่จำกัด)
  const about = { note: String(c.note ?? '').replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim().slice(0, MAX_NOTE), join: !!c.join, max: int(c.max, 0, 500, 0) };
  if (kind === 'cash') return { name, ...about, baht: int(c.baht, 1, 1e7, 500), chips: int(c.chips, 1, 1e9, 1000) };
  const buyIn = int(c.buyIn, 0, 1e7, 500), stack = int(c.stack, 1, 1e9, 20000), tables = int(c.tables, 0, MAX_TABLES, 0), per = int(c.per, 2, 10, 9);
  return {
    name, ...about, buyIn, stack, addonCost: int(c.addonCost, 0, 1e7, 0), addonStack: int(c.addonStack, 1, 1e9, stack), birdStack: int(c.birdStack, 0, 1e9, 0),
    rakeMode: ['pct', 'baht'].includes(c.rakeMode) ? c.rakeMode : 'off', rakePct: Math.round(num(c.rakePct, 0, 50, 5) * 2) / 2, rakeBaht: int(c.rakeBaht, 0, 1e7, 0),
    payMode: c.payMode === 'own' && pctOk(c.pct) ? 'own' : 'auto', pct: pctOk(c.pct) ? [...c.pct] : PAY[3], round: ROUNDS.includes(c.round) ? c.round : 10,
    warn: WARNS.includes(c.warn) ? c.warn : 60, tables, per, seats: tables ? tables * per : int(c.seats, 0, 200, 0), lateLv: int(c.lateLv, 0, MAX_ROWS, 0), levels: cleanLevels(c.levels),
  };
}

// ---------- นาฬิกา: จำเวลาที่เหลือ ณ เวลาหนึ่ง แล้วคิดต่อเอง ทุกจอจึงตรงกันโดยไม่ต้องส่งเวลากันทุกวินาที ----------

const startClock = levels => ({ i: 0, left: levels[0].m * 60000, base: 0, on: false, begun: false });
function runClock(c, levels, at) {
  if (!c.on) return c;
  let { i } = c, left = c.left - Math.max(0, at - c.base);
  while (left <= 0 && i < levels.length - 1) left += levels[++i].m * 60000;
  return { ...c, i, left: Math.max(0, left), base: Math.max(c.base, at) };
}
export function clockAt(s, now) {
  const { levels } = s.cfg, c = runClock(s.clock, levels, now), at = levels[c.i], nums = levels.slice(0, c.i + 1).filter(x => !x.r).length;
  const next = levels.slice(c.i + 1).find(x => !x.r) || null, brk = levels.findIndex((x, i) => i > c.i && x.r);
  return {
    ...c, row: at, rest: !!at.r, no: nums, blind: at.r ? next : at, next, last: c.i === levels.length - 1,
    breakIn: brk < 0 ? null : c.left + sum(levels.slice(c.i + 1, brk), x => x.m * 60000), len: at.m * 60000,
  };
}

// ปิดรับเมื่อขึ้น level ถัดจากที่ตั้งไว้ พักเบรกหลัง level นั้นยังรับอยู่
export const lateClosed = (s, now) => s.cfg.lateLv > 0 && clockAt(s, now).no > s.cfg.lateLv;

// ---------- คิดสถานะจาก log ----------

export const UNDO = new Set(['add', 'buy', 'addon', 'pay', 'out', 'rake', 'bust', 'wait', 'leave', 'bird', 'draw', 'seat']);

export function fold(kind, log) {
  const dead = new Set(), byId = {};
  for (const o of log) { byId[o.id] = o; if (o.t === 'undo') dead.add(o.x); }
  let cfg = cleanCfg(kind), clock = null, done = false, rake = 0, busts = 0, waits = 0, draw = null, qr = ''; // qr = รุ่นของรูป QR ตัวรูปอยู่นอก log ('' = ไม่มี)
  const ver = v => /^[a-z0-9]{1,20}$/.test(v ?? '') ? v : '';
  const ps = new Map(), names = {}, nth = {}, was = {};
  // ที่นั่ง = [โต๊ะ, ที่] นอกจำนวนโต๊ะหรือจำนวนที่ต่อโต๊ะตอนนี้ถือว่าไม่มี
  const inside = v => Array.isArray(v) && v[0] >= 1 && v[0] <= cfg.tables && v[1] >= 1 && v[1] <= cfg.per, holder = v => [...ps.values()].find(q => q.seat && q.seat[0] === v[0] && q.seat[1] === v[1]);
  for (const o of log) {
    if (o.t === 'undo' || (dead.has(o.id) && UNDO.has(o.t))) { if (o.t === 'add') names[o.p] = o.name; continue; }
    const p = ps.get(o.p);
    if (o.t === 'new' || o.t === 'cfg') {
      const next = cleanCfg(kind, { ...cfg, ...o.set });
      if (kind === 'tour') {
        clock = clock ? runClock(clock, cfg.levels, o.at) : startClock(next.levels);
        if (!clock.begun) clock = startClock(next.levels);
        else if (clock.i >= next.levels.length) clock = { ...clock, i: next.levels.length - 1 };
      }
      was[o.id] = cfg; cfg = next; if (o.t === 'new') qr = ver(o.qr);
      for (const q of ps.values()) if (q.seat && !inside(q.seat)) q.seat = null; // ลดโต๊ะหรือลดที่ คนที่หลุดต้องได้ที่ใหม่
    } else if (o.t === 'add') { names[o.p] = o.name; if (!p) ps.set(o.p, { id: o.p, name: o.name, u: o.u || null, at: o.at, bird: false, pre: false, seat: null, buys: 0, addons: 0, cost: 0, chips: 0, paid: 0, out: 0, left: false, bust: 0, wait: 0, waitAt: 0 }); }
    else if (o.t === 'done') done = !!o.v;
    else if (o.t === 'qr') qr = ver(o.v);
    else if (o.t === 'draw') { draw = { id: o.id, at: o.at, who: o.who === 'in' ? 'in' : 'all' }; for (const q of ps.values()) q.seat = null; for (const q of ps.values()) { const v = o.v?.[q.id]; if (inside(v) && !holder(v)) q.seat = v; } }
    else if (o.t === 'rake') rake = money(rake + num(o.baht, 0, 1e9, 0));
    else if (o.t === 'clk' && clock) {
      clock = runClock(clock, cfg.levels, o.at);
      if (o.do === 'go') clock = { ...clock, on: true, begun: true, base: o.at };
      else if (o.do === 'stop') clock = { ...clock, on: false };
      else if (o.do === 'jump') { const i = int(o.v, 0, cfg.levels.length - 1, 0); clock = { ...clock, i, left: cfg.levels[i].m * 60000, begun: true }; }
      else if (o.do === 'time') clock = { ...clock, left: Math.max(1000, clock.left + num(o.v, -36e5, 36e5, 0)), begun: true };
    } else if (!p) continue;
    else if (o.t === 'name') { was[o.id] = p.name; p.name = names[o.p] = o.name; }
    else if (o.t === 'del') ps.delete(o.p);
    else if (o.t === 'buy' || o.t === 'addon') {
      if (o.t === 'buy') { nth[o.id] = ++p.buys; p.left = false; p.bust = p.wait = 0; } else p.addons++;
      p.cost = money(p.cost + num(o.baht, 0, 1e9, 0)); p.chips += int(o.chips, 0, 1e12, 0);
      if (o.pass) { p.paid = money(p.paid + Math.min(num(o.baht, 0, 1e9, 0), num(o.tix, 0, 1e9, 0))); p.pass = o.pass; if (o.pre) p.pre = p.bird = true; } // จ่ายด้วยตั๋ว ไม่ทอนส่วนเกิน ใช้ก่อนเริ่มงานได้ early bird เหมือนโอนก่อน
      else if (o.pre) { p.paid = money(p.paid + num(o.baht, 0, 1e9, 0)); p.pre = p.bird = true; } // โอนมาก่อนวันงาน: จ่ายแล้วและได้ early bird
    } else if (o.t === 'pay') p.paid = money(p.paid + num(o.baht, -1e9, 1e9, 0));
    else if (o.t === 'out') { p.out += int(o.chips, 0, 1e12, 0); p.left = true; }
    else if (o.t === 'bust') { p.bust = ++busts; p.seat = null; }
    else if (o.t === 'bird') p.bird = o.v !== false;
    else if (o.t === 'seat') { // ระบบจับให้เอง (auto) ไม่ย้ายคนที่มีที่แล้ว และไม่ไล่คนที่ยังแข่งอยู่
      const q = inside(o.v) && holder(o.v);
      if (inside(o.v) && q !== p && !(o.auto && (p.seat || (q && q.buys && !q.bust)))) { if (q) q.seat = null; p.seat = o.v; }
    }
    else if (o.t === 'wait') { if (!p.wait && (!p.buys || p.bust)) { p.wait = ++waits; p.waitAt = o.at; } }
    else if (o.t === 'leave') { if (p.buys || p.paid) p.wait = 0; else ps.delete(o.p); } // ไม่เคยซื้อก็ไม่ต้องค้างอยู่ในรายชื่อ
  }
  return { kind, cfg, clock, done, rake, draw, qr, players: [...ps.values()], names, nth, was, dead, byId, log };
}

// ย้อนรายการนี้ได้ไหม: คนที่มีรายการอื่นอยู่ ต้องย้อนรายการพวกนั้นก่อน
export const canUndo = (s, o) => UNDO.has(o.t) && !o.auto && !s.dead.has(o.id) && (o.t !== 'leave' || !s.players.some(p => p.id !== o.p && p.name === s.names[o.p])) && (o.t !== 'add' || !s.log.some(x => x.p === o.p && x.id !== o.id && x.t !== 'seat' && UNDO.has(x.t) && !s.dead.has(x.id)));

// ---------- รายชื่อสมัคร ----------

// รวมคนที่จดไว้ใน log กับคนที่สมัครผ่านลิงก์ (signs = [{ pid, name, at }]) คนที่ซื้อแล้วได้ที่แน่นอน ที่เหลือใครมาก่อนได้ก่อน เกินจำนวนที่รับเป็นสำรอง
export function roster(s, signs) {
  const low = x => x.toLowerCase(), rest = new Map((signs || []).map(x => [x.pid, x])), all = [];
  const match = p => rest.get(p.u) || [...rest.values()].find(x => low(x.name) === low(p.name) && !s.players.some(q => q.u === x.pid));
  for (const p of s.players) {
    const x = match(p);
    if (x) rest.delete(x.pid);
    else if (p.u && signs && !p.buys && !p.wait) continue; // สมัครเองแล้วถอนชื่อไป
    all.push({ id: p.id, pid: x?.pid || p.u, name: p.name, at: x?.at ?? p.at, bird: p.bird, signed: !!x, bought: p.buys > 0, pre: p.pre, wait: p.wait > 0, bust: p.bust > 0, seat: p.seat });
  }
  for (const x of rest.values()) all.push({ id: null, pid: x.pid, name: x.name, at: x.at, bird: false, signed: true, bought: false, pre: false, wait: false, bust: false, seat: null });
  all.sort((a, b) => b.bought - a.bought || a.at - b.at);
  const max = s.cfg.max, n = all.length;
  return { list: all.map((x, i) => ({ ...x, no: i + 1, spare: max && i >= max && !x.bought ? i - max + 1 : 0 })), n, max, full: max > 0 && n >= max, spares: max ? Math.max(0, n - max) : 0 };
}

// คนในงานคือสมาชิกคนไหน: สมัครเองรู้จากบัญชี เจ้าของงานพิมพ์ชื่อให้ดูจากชื่อที่ตรงกัน
export const memberOf = (p, members) => (members || []).find(m => p.u ? m.id === p.u : m.key === p.name.normalize('NFC').toLowerCase());

// ---------- โต๊ะและที่นั่ง ----------

const mix = (a, rnd) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const upto = n => Array.from({ length: n }, (_, i) => i + 1);
// ใครควรมีที่นั่ง: คนที่ยังแข่งอยู่ และ (ถ้าสุ่มให้ทุกคนที่สมัคร) คนที่ยังไม่จ่ายแต่ไม่ใช่สำรอง
export const canSit = (x, who) => !x.bust && !x.wait && (x.bought || (!x.spare && who !== 'in'));

// ผังตอนนี้: ใครนั่งไหน และใครยังไม่มีที่ คนที่ถอนชื่อหรือตกรอบไม่อยู่ใน r แล้ว ที่จึงว่างเอง
export function seating(s, r) {
  if (!s.draw || !s.cfg.tables) return null;
  const tables = upto(s.cfg.tables).map(no => ({ no, n: 0, birds: 0, seats: Array(s.cfg.per).fill(null) })), need = [];
  for (const x of r.list) {
    if (!canSit(x, s.draw.who)) continue;
    if (!x.seat) { need.push(x); continue; }
    const t = tables[x.seat[0] - 1];
    t.seats[x.seat[1] - 1] = x; t.n++; if (x.bird) t.birds++;
  }
  return { tables, need, who: s.draw.who };
}

// สุ่มใหม่ทั้งหมด: แต่ละโต๊ะต่างกันไม่เกิน 1 คน คนเกินที่ คนที่ซื้อแล้วได้ก่อน
export function drawSeats(list, tables, per, rnd = Math.random) {
  const sit = mix([...list].sort((a, b) => b.bought - a.bought).slice(0, tables * per), rnd), order = mix(upto(tables), rnd), free = order.map(() => mix(upto(per), rnd));
  return Object.fromEntries(sit.map((x, i) => [x.id, [order[i % tables], free[i % tables].pop()]]));
}

// คนที่ยังไม่มีที่: สุ่มที่ว่างในโต๊ะที่คนน้อยสุด ที่เต็มแล้วคนที่ซื้อเข้าได้ที่ของคนที่ยังไม่จ่าย (คนสมัครหลังสุดก่อน)
export function lateSeats(m, rnd = Math.random) {
  const tables = m.tables.map(t => ({ no: t.no, seats: [...t.seats] })), out = [], n = t => t.seats.filter(Boolean).length;
  for (const x of [...m.need].sort((a, b) => b.bought - a.bought)) {
    let t = mix(tables.filter(y => n(y) < y.seats.length), rnd).sort((a, b) => n(a) - n(b))[0], i;
    if (t) i = mix(t.seats.map((y, k) => y ? -1 : k).filter(k => k >= 0), rnd)[0];
    else {
      const last = x.bought && tables.flatMap(y => y.seats).filter(y => y && !y.bought).sort((a, b) => b.no - a.no)[0];
      if (!last) continue;
      t = tables.find(y => y.seats.includes(last)); i = t.seats.indexOf(last);
    }
    t.seats[i] = x; out.push({ x, v: [t.no, i + 1] });
  }
  return out;
}

// cash: เงินที่แต่ละคนต้องจ่ายหรือรับ และชิปขาดเกิน
export function cashTotals(s) {
  const rate = s.cfg.baht / s.cfg.chips;
  const players = s.players.map(p => { const back = money(p.out * rate), due = money(p.cost - p.paid); return { ...p, back, due, net: money(back - p.cost), settle: money(back - due), playing: p.buys > 0 && !p.left }; });
  const sold = sum(players, p => p.chips), soldBaht = money(sum(players, p => p.cost)), counted = sum(players, p => p.out), countedBaht = money(sum(players, p => p.back));
  const rakeChips = Math.round(s.rake / rate), left = sold - counted - rakeChips, playing = players.filter(p => p.playing).length;
  // left = ชิปที่ควรอยู่บนโต๊ะ ถ้าคืนครบทุกคนแล้วยังไม่เป็นศูนย์คือชิปขาด (+) หรือเกิน (-)
  return { players, rate, sold, soldBaht, counted, countedBaht, rake: s.rake, rakeChips, left, leftBaht: money(soldBaht - countedBaht - s.rake), playing, counting: playing > 0, paid: money(sum(players, p => p.paid)), keep: money(soldBaht - countedBaht) };
}

// ทัวร์: กองรางวัล อันดับ และเงินที่ต้องจ่ายหรือรับจริงหลังหักค่า buy in
export function tourTotals(s) {
  const c = s.cfg, inn = s.players.filter(p => p.buys), alive = inn.filter(p => !p.bust), gross = money(sum(inn, p => p.cost)), chips = sum(inn, p => p.chips + (p.bird ? c.birdStack : 0)); // early bird ได้ชิปแถมครั้งเดียว ไม่นับซ้ำตอนซื้อใหม่
  const rake = Math.min(gross, c.rakeMode === 'pct' ? Math.floor(gross * c.rakePct / 100) : c.rakeMode === 'baht' ? c.rakeBaht : 0), pool = money(gross - rake);
  const pct = c.payMode === 'own' ? c.pct : suggestPay(inn.length), prizes = splitPool(pool, pct, inn.length, c.round), over = inn.length > 1 && alive.length === 1;
  const place = new Map([...inn.filter(p => p.bust).sort((a, b) => b.bust - a.bust).map((p, i) => [p.id, alive.length + i + 1]), ...(over ? [[alive[0].id, 1]] : [])]);
  const players = s.players.map(p => {
    const at = place.get(p.id) || null, prize = at ? prizes[at - 1] || 0 : 0, due = money(p.cost - p.paid);
    return { ...p, place: at, prize, due, net: money(prize - p.cost), settle: money(prize - due), alive: p.buys > 0 && !p.bust };
  });
  // ที่ว่าง = null เมื่อไม่ได้ตั้งจำนวนที่นั่ง คนตกรอบคืนที่นั่งทันที
  const queue = players.filter(p => p.wait).sort((a, b) => a.wait - b.wait), free = c.seats ? Math.max(0, c.seats - alive.length) : null;
  return { players, queue, free, n: inn.length, alive: alive.length, over, buys: sum(inn, p => p.buys), addons: sum(inn, p => p.addons), gross, rake, pool, pct: pct.slice(0, prizes.length), prizes, chips, avg: alive.length ? Math.round(chips / alive.length) : 0, paid: money(sum(inn, p => p.paid)) };
}

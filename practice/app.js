// หน้าจอของโปรแกรมซ้อม
import jamText from '../js/jam.js';
import eqText from '../js/eq2.js';
import { jamTable } from '../js/train.js';
import { equityTable } from '../js/icm.js';
import { positions } from '../js/engine.js';
import { Game, LEVELS, MODES, setup } from './game.js';
import { moneyFor } from './advise.js';

setup(jamTable(jamText), equityTable(eqText));
const $ = s => document.querySelector(s), app = $('#app'), dlg = $('#dlg');
const h = (tag, props = {}, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(props || {})) if (k === 'class') e.className = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'style') e.style.cssText = v; else if (v === true) e.setAttribute(k, ''); else if (v !== false && v != null) e.setAttribute(k, v); e.append(...kids.flat(9).filter(x => x != null && x !== false)); return e; };
const load = (k, d) => { try { return { ...d, ...JSON.parse(localStorage.getItem(k)) }; } catch { return d; } }, save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* เปิดแบบไม่ให้เก็บข้อมูล */ } };
const set = load('practice', { mode: 'sng9', hands: 8, pool: 10000, tip: 'before', speed: 'normal' }), SPEED = { slow: 1100, normal: 600, fast: 150 };
const STYLE = { solid: 'มาตรฐาน', tight: 'แน่น', loose: 'หลวม', wild: 'ดุ' }, SUIT = { s: '♠', h: '♥', d: '♦', c: '♣' };
const int = n => Math.round(n).toLocaleString('en-US'), one = n => (Math.round(n * 10) / 10).toLocaleString('en-US'), pct = x => Math.round(x * 100) + '%', sign = (n, d = 2) => (n > 0 && n.toFixed(d) != 0 ? '+' : n < 0 && n.toFixed(d) != 0 ? '−' : '') + Math.abs(n).toFixed(d);
const card = (c, back) => back ? h('div', { class: 'card back', 'aria-label': 'ไพ่คว่ำ' }) : h('div', { class: 'card ' + c[1] }, c[0] === 'T' ? '10' : c[0], h('i', {}, SUIT[c[1]]));
const mini = l => h('span', { class: 'mini' }, l.map(c => card(c)));
const worker = new Worker(URL.createObjectURL(new Blob([window.WORKER], { type: 'text/javascript' })));

let G = null, tip = null, asked = 0, pending = null, log = [], timer = 0, skip = false, over = false, raiseTo = 0, last = null, failed = '';
const nameOf = x => x.kind === 'f' ? 'Fold' : x.kind === 'x' ? 'Check' : x.kind === 'c' ? 'Call' : x.all ? 'All-in' : x.first ? 'Bet' : 'Raise';
const label = x => x.kind === 'r' ? `${nameOf(x)} ${one(x.bb)} BB` : x.kind === 'c' && x.cost ? `Call ${one(x.cost)} BB` : nameOf(x);

worker.onmessage = ({ data: { id, a, error } }) => {
  if (id !== asked || !G) return;
  if (error) { failed = error; console.error(error); pending = null; draw(); return run(); }
  a.street = G.q.s.street; a.faced = G.q.s.top > 0;
  for (const x of a.list) { x.cost = x.kind === 'c' ? a.call : 0; x.first = x.kind === 'r' && a.street > 0 && !a.faced; }
  tip = a; if (pending) judge(); draw(); run();
};
worker.onerror = e => { failed = e.message; draw(); };

// ---------- เดินเกม ----------
function begin() { G = new Game({ mode: set.mode, hands: +set.hands, pool: +set.pool }); tip = pending = last = null; log = []; skip = over = false; failed = ''; draw(); scrollTo(0, 0); run(); }
function run() {
  clearTimeout(timer);
  if (!G || over || dlg.open) return;
  if (G.out && (!G.s.street || G.s.street === 'end')) { timer = setTimeout(finish, skip ? 300 : 1800); return; }
  const wait = skip ? 30 : SPEED[set.speed];
  if (G.mine) { if (!tip && !pending && G.key !== turnKey()) ask(); return; }
  if (pending) return; // รอผลของตาที่เพิ่งเล่น
  if (G.turn) { timer = setTimeout(() => { G.bot(); draw(); run(); }, wait * (G.sim.street ? 1.2 : .8)); return; }
  if (G.s.street === 'end') return; // รอกดมือต่อไป
  timer = setTimeout(() => { G.next(); draw(); run(); }, wait);
}
const turnKey = () => `${G.s.handNo}:${G.s.turnNo}`;
function ask() {
  asked++; G.key = turnKey(); failed = ''; tip = null; raiseTo = 0;
  const q = G.ask({ ms: 900 }); G.q = q;
  worker.postMessage({ id: asked, q });
}
function act(kind, to = 0) {
  if (!G.mine || pending) return;
  const { s } = G, me = G.t.byId(G.me), o = G.t.options(me);
  if (kind === 'r') to = Math.round(Math.min(o.maxTo, Math.max(o.minTo, to)));
  pending = { kind, to, all: kind === 'r' && to === o.maxTo, bb: to / s.bb, cost: o.toCall / s.bb, first: kind === 'r' && s.board.length > 0 && !s.curBet, cards: [...me.cards], board: [...s.board], pos: pos()[G.me], no: s.handNo, stack: me.stack / s.bb };
  G.act(kind, to);
  if (tip) judge();
  skip = kind === 'f' && set.speed !== 'slow'; draw(); run();
}
function judge() {
  const p = pending, same = tip.list.filter(x => x.kind === p.kind); pending = null;
  const mine = p.kind !== 'r' ? same[0] : p.all ? same.find(x => x.all) : same.filter(x => !x.all).sort((a, b) => Math.abs(Math.log(a.to / p.to)) - Math.abs(Math.log(b.to / p.to)))[0];
  const best = tip.list[tip.pick], known = mine && (p.kind !== 'r' || p.all || Math.abs(Math.log(mine.to / p.to)) < .45);
  const ok = known && (mine === best || mine.close), off = known && !ok && !mine.fits && mine.val > best.val - .1;
  last = { ...p, best: label(best), known, ok, off, same: mine === best, lost: known && !ok ? mine.lost : 0 };
  if (known) log.push(last);
  tip = null;
}
function nextHand() { if (G?.s.street !== 'end' || over) return; skip = false; last = null; tip = null; G.next(); draw(); run(); }
const pos = () => positions(G.s.players, G.s.btn);

// ---------- วาด ----------
function home() {
  clearTimeout(timer); G = null;
  const pick = (k, list) => h('select', { onchange: e => { set[k] = e.target.value; save('practice', set); } }, list.map(([v, t]) => h('option', { value: v, selected: String(set[k]) === String(v) }, t)));
  app.replaceChildren(h('main', { class: 'home' }, window.studyTabs?.('bots'), // มีเฉพาะไฟล์ที่รวมกับแบบฝึกหัด (study/)
    h('div', {}, h('h1', {}, 'ซ้อม Tournament'), h('p', { class: 'dim' }, 'เล่นกับบอท มีคำแนะนำสดทุกตา')),
    h('div', { class: 'modes' }, Object.entries(MODES).map(([k, m]) => h('button', { 'aria-pressed': String(set.mode === k), onclick: () => { set.mode = k; save('practice', set); home(); } }, h('b', {}, m.name), h('span', { class: 'dim' }, m.note), h('span', { class: 'dim num' }, `เริ่มที่ blind ${int(LEVELS[m.from - 1])}/${int(LEVELS[m.from - 1] * 2)}`)))),
    h('div', { class: 'opts' },
      h('label', {}, 'blind ขึ้นทุกกี่มือ', pick('hands', [4, 6, 8, 12, 20].map(x => [x, x + ' มือ']))),
      h('label', {}, 'เงินรางวัลรวม (สมมุติ)', pick('pool', [1000, 5000, 10000, 50000, 100000].map(x => [x, int(x) + ' บาท']))),
      h('label', {}, 'คำแนะนำ', pick('tip', [['before', 'บอกก่อนเล่น'], ['after', 'ให้ตัดสินใจเองก่อน']])),
      h('label', {}, 'ความเร็วบอท', pick('speed', [['slow', 'ช้า'], ['normal', 'ปกติ'], ['fast', 'เร็ว']]))),
    h('div', {}, h('button', { class: 'primary', onclick: begin }, 'เริ่มเล่น')), record()));
}
function record() {
  const r = load('practice-total', { n: 0, ok: 0, lost: 0, games: 0, itm: 0 });
  return r.games ? h('p', { class: 'dim num' }, `ซ้อมมาแล้ว ${int(r.games)} ครั้ง ติดเงิน ${int(r.itm)} ครั้ง ตัดสินใจ ${int(r.n)} ตา ตรงกับคำแนะนำ ${pct(r.ok / (r.n || 1))}`) : null;
}
function draw() {
  if (!G) return;
  const { s } = G, P = pos(), b = G.blinds(G.level), nx = G.blinds(G.level + 1), live = s.players.filter(p => p.stack > 0 || p.inHand && s.street !== 'end').length;
  app.replaceChildren(h('div', { class: 'game' },
    h('header', { class: 'top num' },
      h('div', {}, h('small', {}, `Level ${G.level}`), h('b', {}, `${int(b.sb)}/${int(b.bb)}`, h('span', { class: 'ante' }, ` ante ${int(b.ante)}`))),
      h('div', {}, h('small', {}, G.toNext > 1 ? `อีก ${G.toNext} มือขึ้นเป็น` : 'มือหน้าขึ้นเป็น'), h('b', {}, `${int(nx.sb)}/${int(nx.bb)}`)),
      h('div', {}, h('small', {}, 'เหลือ'), h('b', {}, `${live} คน`)),
      h('div', {}, h('small', {}, 'ได้เงิน'), h('b', {}, live <= G.prizes.length ? 'ทุกคน' : `${G.prizes.length} คน`)),
      h('div', {}, h('small', {}, 'มือที่'), h('b', {}, s.handNo)),
      h('nav', {}, h('button', { onclick: structure }, 'Blind และรางวัล'), h('button', { onclick: review }, 'ตาที่เล่นไป'), h('button', { onclick: () => ask2('เลิกทัวร์นี้ กลับหน้าแรกไหม', home) }, 'เลิก'))),
    h('section', { class: 'left' }, table(P), strip(), bar()),
    side(P)));
}
function table(P) {
  const { s } = G, all = s.players.filter(p => p.seat != null).sort((a, b) => a.seat - b.seat), at = all.findIndex(p => p.id === G.me), n = all.length, res = s.street === 'end' ? s.result : null, seats = [];
  all.forEach((p, i) => {
    const t = Math.PI / 2 + ((i - at + n) % n) / n * 2 * Math.PI, x = 50 + 50 * Math.cos(t), y = 50 + 50 * Math.sin(t), me = p.id === G.me, open = me || p.show && s.street, won = res?.wins.find(w => w.id === p.id);
    if (!p.inHand && p.stack === 0) { seats.push(h('div', { class: 'seat gone', style: `left:${x}%;top:${y}%` }, h('div', { class: 'plate' }, h('div', { class: 'who' }, p.name), h('small', {}, 'ตกรอบ')))); return; }
    seats.push(h('div', { class: `seat ${me ? 'me' : ''} ${s.turn === p.id ? 'turn' : ''} ${p.folded ? 'gone' : ''} ${won ? 'win' : ''}`, style: `left:${x}%;top:${y}%` },
      p.inHand && (!p.folded || me) ? h('div', { class: 'cards' }, p.cards.map(c => card(c, !open))) : null,
      h('div', { class: 'plate num' }, p.last && p.inHand ? h('span', { class: 'act' }, won ? `+${one(won.amount / s.bb)} BB` : p.last) : null,
        h('div', { class: 'who' }, P[p.id] ? h('span', { class: 'pos ' + P[p.id] }, P[p.id]) : null, p.name), h('b', {}, `${one(p.stack / s.bb)} BB`), h('small', {}, int(p.stack) + (me ? '' : ' · ' + STYLE[G.style[p.id]])))));
    if (p.bet && s.street !== 'end') seats.push(h('div', { class: 'bet num', style: `left:${50 + 31 * Math.cos(t)}%;top:${(me ? 46 : 50) + 29 * Math.sin(t)}%` }, one(p.bet / s.bb)));
  });
  const pot = res ? res.pot : s.players.reduce((t, p) => t + p.total, 0) + s.ante;
  const say = res ? res.wins.map(w => `${s.players.find(p => p.id === w.id).name} ได้ ${one(w.amount / s.bb)} BB${w.hand ? ' · ' + w.hand : ''}`).join(', ') : '';
  return h('div', { class: 'felt' }, h('div', { class: 'mid' }, h('div', { class: 'board' }, s.board.map(c => card(c))), h('div', { class: 'pot num' }, `กองกลาง ${one(pot / s.bb)} BB`), h('div', { class: 'say num' }, say)), seats);
}
// จอแคบ: คำแนะนำย่อเหนือปุ่ม แตะแล้วเลื่อนลงไปดูตารางเต็ม
function strip() {
  const t = tip, show = t && G.mine && set.tip === 'before', x = show && t.list[t.pick], e = show && (t.eq ?? t.eqCalled), v = last && (last.same ? 'ตรงกับคำแนะนำ' : last.ok ? 'ใกล้เคียงคำแนะนำ' : 'แนะนำ ' + last.best);
  return h('button', { class: 'strip num', 'aria-label': 'ดูคำแนะนำเต็ม', onclick: () => $('.side').scrollIntoView({ behavior: 'smooth' }) },
    show ? [h('b', {}, label(x)), h('span', {}, `${e == null ? '' : `ชนะ ${pct(e)} · `}EV ${sign(x.ev)} BB`)] : h('span', { class: 'dim' }, failed ? 'ตานี้ไม่มีคำแนะนำ' : G.mine && !pending ? tip ? 'ตาคุณ ตัดสินใจก่อน' : 'กำลังคิด' : v ? `ตาล่าสุด ${label(last)}: ${v}` : 'รอถึงตาคุณ'), h('span', { class: 'more' }, 'ดูเต็ม ↓'));
}
function bar() {
  const { s } = G, me = G.t.byId(G.me);
  if (s.street === 'end' && !G.out) return h('div', { class: 'bar' }, h('button', { class: 'primary', onclick: nextHand }, 'มือต่อไป', h('kbd', {}, 'Space')));
  if (!G.mine || pending) return h('div', { class: 'bar dim' }, pending ? 'กำลังคิดผลของตานี้' : me.folded && !skip && s.street !== 'end' ? h('button', { onclick: () => { skip = true; run(); } }, 'ข้ามไปจบมือ') : '');
  const o = G.t.options(me), pot = s.players.reduce((t, p) => t + p.total, 0) + s.ante, { bb } = s;
  raiseTo ||= Math.min(o.maxTo, Math.max(o.minTo, Math.round(s.board.length ? s.curBet + (pot + o.toCall) * .6 : s.curBet > bb ? s.curBet * 3 : bb * 2.2)));
  const range = h('input', { type: 'range', min: o.minTo, max: o.maxTo, step: 'any', value: raiseTo, 'aria-label': 'ขนาด raise' }), num = h('input', { type: 'number', step: .1, value: (raiseTo / bb).toFixed(1), 'aria-label': 'ขนาด raise เป็น BB' });
  const btn = h('button', { onclick: () => act('r', raiseTo) }), name = s.curBet ? 'Raise' : 'Bet';
  const show = (v, from) => { raiseTo = Math.round(Math.min(o.maxTo, Math.max(o.minTo, v))); if (from !== range) range.value = raiseTo; if (from !== num) num.value = (raiseTo / bb).toFixed(1); btn.replaceChildren(raiseTo === o.maxTo ? 'All-in' : name, ` ${one(raiseTo / bb)} BB`, h('kbd', {}, 'R')); };
  range.addEventListener('input', () => show(+range.value, range)); num.addEventListener('input', () => show(num.value * bb, num)); show(raiseTo);
  const quick = (s.board.length ? [['⅓', .33], ['⅔', .66], ['Pot', 1]].map(([t, f]) => [t, s.curBet + (pot + o.toCall) * f]) : s.curBet > bb ? [['3x', s.curBet * 3], ['4x', s.curBet * 4]] : [['2.2', bb * 2.2], ['3', bb * 3]]).filter(([, v]) => v >= o.minTo && v < o.maxTo);
  return h('div', { class: 'bar num' }, o.toCall ? h('button', { onclick: () => act('f') }, 'Fold', h('kbd', {}, 'F')) : null,
    h('button', { onclick: () => act(o.toCall ? 'c' : 'x') }, o.toCall ? `Call ${one(o.toCall / bb)} BB` : 'Check', h('kbd', {}, 'C')),
    o.canRaise ? [btn, h('div', { class: 'size' }, range, num, quick.map(([t, v]) => h('button', { onclick: () => show(v) }, t)), h('button', { onclick: () => show(o.maxTo) }, 'All-in'))] : null);
}
function why(t) {
  const x = t.list[t.pick], out = [], p = pos()[G.me];
  if (!t.street && G.sim.raises === 0) out.push(x.kind === 'f' ? `มือนี้อ่อนเกินไปสำหรับเปิดจาก ${p}` : x.kind === 'x' ? 'ดูไพ่กลางฟรี' : x.kind === 'c' ? 'จ่ายถูกพอที่จะเข้าไปดูไพ่กลาง' : x.all ? `ชิปน้อย all-in เลยดีกว่า raise เล็ก คนข้างหลังตามได้ยาก` : G.sim.calls ? 'แรงพอที่จะ raise ใส่คนที่ call เข้ามาเฉยๆ' : `แรงพอที่จะเปิดจาก ${p}`);
  else if (x.kind === 'f') out.push(t.eq == null ? 'ไม่คุ้มที่จะจ่าย' : t.eq < t.need ? `โอกาสชนะ ${pct(t.eq)} ไม่ถึงราคาที่ต้องจ่าย ${pct(t.need)}` : t.tax >= .03 && t.eq < t.need + t.tax ? `โอกาสชนะ ${pct(t.eq)} พอกับราคา ${pct(t.need)} ถ้าคิดแค่ชิป แต่ตกรอบแล้วเสียเงินมากกว่าที่ชนะแล้วได้ จึงต้องชนะราว ${pct(t.need + t.tax)}` : `โอกาสชนะ ${pct(t.eq)} ดูพอกับราคา ${pct(t.need)} แต่ยังต้องเจอการลงเงินในรอบต่อไป จึงไม่คุ้ม`);
  else if (x.kind === 'c') out.push(t.eq != null && t.eq >= t.need ? `โอกาสชนะ ${pct(t.eq)} มากกว่าราคาที่ต้องจ่าย ${pct(t.need)}` : `โอกาสชนะ ${pct(t.eq ?? 0)} ต่ำกว่าราคานิดหน่อย แต่ยังมีโอกาสได้เพิ่มในรอบต่อไป`);
  else if (x.kind === 'x') out.push((t.eq ?? .5) > .6 ? 'ไพ่ดี แต่ check ให้เขาลงเองได้ไม่แพ้กัน' : 'ไพ่ยังไม่แรงพอจะลง ดูไพ่ต่อฟรี');
  else out.push((t.eq ?? 0) >= .55 ? `น่าจะนำอยู่ (${pct(t.eq)}) ลงเพื่อให้มือที่แย่กว่าจ่าย` : `โอกาสชนะ ${pct(t.eq ?? 0)} ได้กำไรส่วนใหญ่จากตอนที่เขาหมอบ`);
  const near = t.list.filter((y, i) => i !== t.pick && y.close);
  if (near.length) out.push(` ${near.map(label).join(' หรือ ')} ก็ได้ ต่างกันน้อยมาก`);
  if (t.list.some(y => !y.fits && y.val > x.val + .2)) out.push(' ทางที่ขึ้นตัวจาง EV สูงกว่าเพราะบอทหมอบง่าย กับคนจริงไม่แนะนำ');
  return out.join('');
}
function side(P) {
  const { s } = G, n = G.start.length, show = tip && G.mine && set.tip === 'before', m = moneyFor(G.start, G.prizes, s.bb), sumAll = G.start.reduce((a, b) => a + b, 0), worth = n > 2 ? m.value(G.start) : G.start.map(x => (G.prizes[1] || 0) + (G.prizes[0] - (G.prizes[1] || 0)) * x / sumAll);
  const kids = [h('h2', {}, 'คำแนะนำ', h('select', { 'aria-label': 'บอกคำแนะนำเมื่อไร', onchange: e => { set.tip = e.target.value; save('practice', set); draw(); } }, [['before', 'บอกก่อนเล่น'], ['after', 'ให้ตัดสินใจเองก่อน']].map(([v, t]) => h('option', { value: v, selected: set.tip === v }, t))))];
  if (failed) kids.push(h('p', { class: 'bad' }, 'คำนวณไม่สำเร็จ ตานี้ไม่มีคำแนะนำ เล่นต่อได้'));
  if (show) {
    const t = tip, e = t.eq ?? t.eqCalled, paid = t.list.some(x => x.cash != null);
    kids.push(h('div', { class: 'tip num' }, h('div', { class: 'big' }, label(t.list[t.pick])), h('p', {}, why(t))),
      h('div', { class: 'facts num' }, h('div', {}, h('small', {}, t.eq != null ? 'โอกาสชนะ' : 'โอกาสชนะ ถ้ามีคนตาม'), h('b', {}, e == null ? '–' : pct(e))), h('div', {}, h('small', {}, 'ต้องชนะอย่างน้อย'), h('b', {}, t.call ? pct(Math.min(1, t.need + t.tax)) : '–'))),
      h('div', {}, h('table', {}, h('tr', {}, h('th', {}, 'ทางเลือก'), h('th', {}, 'EV (BB)'), paid ? h('th', {}, 'EV เงิน (บาท)') : null, h('th', {}, 'ได้กอง')), t.list.map((x, i) => h('tr', { class: i === t.pick ? 'pick' : x.fits ? '' : 'off' }, h('td', {}, label(x)), h('td', { class: x.ev > .05 ? 'good' : x.ev < -.05 ? 'bad' : '' }, sign(x.ev)), paid ? h('td', {}, sign(x.cash, 0)) : null, h('td', {}, pct(x.won))))),
        h('p', { class: 'note' }, `EV เป็นค่าประมาณจากการลองเล่นต่อ ${int(t.runs)} แบบ เทียบกับ${t.call ? 'หมอบตอนนี้' : 'ชิปที่มีตอนนี้'}${paid ? ' EV เงินคิดแบบ ICM เทียบกับ ' + label(t.list[0]) + ' และใช้ตัวนี้เลือก' : ''}`)));
  } else kids.push(h('div', { class: 'tip' }, h('p', { class: 'dim' }, G.mine ? tip ? 'ตาคุณ ตัดสินใจก่อนแล้วจะบอกว่าตรงไหม' : failed ? 'ตาคุณ' : 'กำลังคิด' : G.out ? 'จบทัวร์แล้ว' : 'รอถึงตาคุณ')));
  if (last) kids.push(h('div', { class: 'verdict num ' + (last.ok ? '' : last.off ? 'mid2' : last.known ? 'off' : 'mid2') }, h('b', {}, `ตาล่าสุด: ${label(last)}`), h('p', { class: 'note' }, !last.known ? `ขนาดนี้ไม่ได้คำนวณไว้ แนะนำ ${last.best}` : last.same ? 'ตรงกับคำแนะนำ' : last.ok ? `ก็ได้ ใกล้เคียงกับ ${last.best}` : last.off ? `ได้ผลกับบอทเท่านั้น ปกติควร ${last.best}` : `แนะนำ ${last.best} เสียไปราว ${last.lost.toFixed(2)} BB`)));
  const order = G.seats.map((id, i) => ({ id, i })).sort((a, b) => G.start[b.i] - G.start[a.i]);
  kids.push(h('div', {}, h('h2', {}, 'ชิปตอนเริ่มมือ'), h('table', {}, h('tr', {}, h('th', {}, 'ตำแหน่ง'), h('th', {}, 'BB'), h('th', {}, 'ค่าเป็นเงิน (ICM)')), order.map(({ id, i }) => h('tr', { class: id === G.me ? 'me' : '' }, h('td', {}, `${P[id] || ''} ${s.players.find(p => p.id === id).name}`), h('td', {}, one(G.start[i] / s.bb)), h('td', {}, int(worth[i])))))));
  return h('aside', { class: 'side' }, kids);
}

// ---------- กล่องข้อความ ----------
function box(...kids) { clearTimeout(timer); dlg.replaceChildren(...kids.flat().filter(Boolean)); if (!dlg.open) dlg.showModal(); }
const shut = () => dlg.close(); dlg.addEventListener('close', () => { if (G && !over) run(); });
const closeRow = (...more) => h('div', { class: 'row' }, more, h('button', { onclick: shut }, 'ปิด'));
function ask2(text, yes) { box(h('h2', {}, text), h('div', { class: 'row' }, h('button', { onclick: shut }, 'เล่นต่อ'), h('button', { class: 'primary', onclick: () => { G = null; shut(); yes(); } }, 'เลิก'))); }
function structure() {
  box(h('h2', {}, 'Blind และรางวัล'), h('div', { style: 'display:grid;grid-template-columns:1.4fr 1fr;gap:28px;align-items:start' },
    h('table', {}, h('tr', {}, h('th', {}, 'Level'), h('th', {}, 'Blind'), h('th', {}, 'Ante')), Array.from({ length: 10 }, (_, k) => G.level + k).map(l => { const b = G.blinds(l); return h('tr', { class: l === G.level ? 'pick' : '' }, h('td', {}, l), h('td', {}, `${int(b.sb)}/${int(b.bb)}`), h('td', {}, int(b.ante))); })),
    h('table', {}, h('tr', {}, h('th', {}, 'อันดับ'), h('th', {}, 'บาท')), G.prizes.map((x, i) => h('tr', {}, h('td', {}, i + 1), h('td', {}, int(x)))))), h('p', { class: 'note' }, `blind ขึ้นทุก ${G.perLevel} มือ big blind จ่าย ante แทนทั้งโต๊ะ`), closeRow());
}
const rows = l => h('table', {}, h('tr', {}, h('th', {}, 'มือ'), h('th', {}, 'เล่น'), h('th', {}, 'แนะนำ'), h('th', {}, 'เสียราว (BB)')), l.map(x => h('tr', {}, h('td', {}, `#${x.no} ${x.pos} `, mini(x.cards), x.board.length ? [' ', mini(x.board)] : null), h('td', {}, label(x)), h('td', {}, x.best), h('td', { class: x.lost > .5 ? 'bad' : '' }, x.ok ? '–' : x.lost.toFixed(2)))));
const score = () => ({ n: log.length, ok: log.filter(x => x.ok).length, lost: log.reduce((t, x) => t + x.lost, 0) });
function review() {
  const t = score();
  box(h('h2', {}, 'ตาที่เล่นไป'), log.length ? [h('p', { class: 'num' }, `${t.n} ตา ตรงกับคำแนะนำ ${pct(t.ok / t.n)} เสียไปราว ${t.lost.toFixed(1)} BB`), rows([...log].reverse().slice(0, 60))] : h('p', { class: 'dim' }, 'ยังไม่ได้ตัดสินใจสักตา'), closeRow());
}
function finish() {
  over = true;
  const t = score(), { place } = G, prize = G.prizes[place - 1] || 0, worst = log.filter(x => x.lost > .2).sort((a, b) => b.lost - a.lost).slice(0, 3), r = load('practice-total', { n: 0, ok: 0, lost: 0, games: 0, itm: 0 });
  save('practice-total', { n: r.n + t.n, ok: r.ok + t.ok, lost: r.lost + t.lost, games: r.games + 1, itm: r.itm + (prize > 0) });
  box(h('h2', {}, place === 1 ? 'ชนะทัวร์นี้' : `จบอันดับ ${place}`), h('p', { class: 'num' }, prize ? `ได้เงินรางวัล ${int(prize)} บาท` : 'ไม่ติดเงินรางวัล'), t.n ? h('p', { class: 'num' }, `ตัดสินใจ ${t.n} ตา ตรงกับคำแนะนำ ${pct(t.ok / t.n)} เสียไปราว ${t.lost.toFixed(1)} BB`) : null,
    worst.length ? [h('h3', { style: 'margin:16px 0 4px' }, 'ตาที่เสียมากสุด'), rows(worst)] : null, h('div', { class: 'row' }, h('button', { onclick: () => { G = null; shut(); home(); } }, 'หน้าแรก'), h('button', { class: 'primary', onclick: () => { G = null; shut(); begin(); } }, 'เล่นอีกครั้ง')));
}
dlg.addEventListener('cancel', e => { if (over) e.preventDefault(); });
addEventListener('keydown', e => {
  if (!G || dlg.open || e.ctrlKey || e.metaKey || e.altKey || e.repeat || ['SELECT'].includes(e.target.tagName)) return;
  const typing = e.target.type === 'number', k = e.code;
  if (k === 'Space' || k === 'Enter' && e.target.tagName !== 'BUTTON') { if (G.s.street === 'end') { e.preventDefault(); nextHand(); } else if (typing && k === 'Enter') act('r', raiseTo); return; }
  if (typing || !G.mine) return;
  const o = G.t.options(G.t.byId(G.me));
  if (k === 'KeyF' && o.toCall) act('f'); else if (k === 'KeyC') act(o.toCall ? 'c' : 'x'); else if (k === 'KeyR' && o.canRaise) act('r', raiseTo);
});
home();

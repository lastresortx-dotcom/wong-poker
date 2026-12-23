// หน้าอันดับของกลุ่ม: รวมผลทุกเกมในช่วงเวลาที่เลือก แล้วจัดอันดับ
import * as cloud from './cloud.js';
import { tr, locale } from './lang.js';

const DAY = { day: 'numeric', month: 'short' };

// ---------- คิดตัวเลข (ไม่ยุ่งกับหน้าจอ) ----------

// ช่วงเวลาตามเวลาของเครื่อง สัปดาห์เริ่มวันจันทร์ back = ย้อนหลังกี่ช่วง
export function rangeOf(kind, back = 0, now = Date.now()) {
  if (kind === 'all') return { from: 0, to: Infinity, label: tr`ตั้งแต่เริ่มเก็บสถิติ` };
  const d = new Date(now), y = d.getFullYear(), m = d.getMonth();
  if (kind === 'month') {
    const from = new Date(y, m - back, 1);
    return { from: +from, to: +new Date(y, m - back + 1, 1), label: from.toLocaleDateString(locale(), { month: 'long', year: 'numeric' }) };
  }
  const start = d.getDate() - (d.getDay() + 6) % 7 - back * 7;
  const from = new Date(y, m, start), last = new Date(y, m, start + 6);
  return { from: +from, to: +new Date(y, m, start + 7), label: `${from.toLocaleDateString(locale(), DAY)} – ${last.toLocaleDateString(locale(), { ...DAY, year: '2-digit' })}` };
}

const blank = pid => ({
  pid, name: '', seen: -1, h: 0, w: 0, a: 0, pot: 0, luck: 0, best: null, ko: {},
  tours: 0, wins: 0, prized: 0, itm: 0, bubble: 0, miss: 0, kos: 0, pts: 0, money: 0, cashGames: 0, cashH: 0, net: 0,
});

// รวมผลรายคน names = ชื่อปัจจุบัน { pid: ชื่อ } ไม่มีก็ใช้ชื่อจากเกมล่าสุด
export function totals(games, names = {}) {
  const all = {};
  for (const g of games) for (const [pid, p] of Object.entries(g.players)) {
    const x = all[pid] ??= blank(pid);
    if (p.name && g.at > x.seen) { x.name = p.name; x.seen = g.at; }
    for (const k of ['h', 'w', 'a', 'luck']) x[k] += p[k];
    x.pot = Math.max(x.pot, p.pot);
    if (p.best && p.best.val > (x.best?.val ?? -1)) x.best = p.best;
    for (const [who, n] of Object.entries(p.ko)) x.ko[who] = (x.ko[who] || 0) + n;
    if (g.mode === 'cash') { x.cashGames++; x.cashH += p.h; x.net += p.net; }
    if (g.mode !== 'tournament' || !p.place) continue; // ทัวร์ที่ไม่จบ นับแค่มือที่เล่น
    x.tours++; x.pts += p.pts; x.kos += p.kos;
    if (p.place === 1) x.wins++;
    if (!g.prizes) continue;
    x.prized++; x.money += p.money;
    if (p.itm) x.itm++; else x.miss++;
    if (p.bubble) x.bubble++;
  }
  for (const x of Object.values(all)) x.name = names[x.pid] || x.name || '?';
  return Object.values(all);
}

// เรียงมากไปน้อยตามค่าแต่ละตัวใน keys เท่ากันทุกตัวได้อันดับเดียวกัน
export function ranked(list, ...keys) {
  const cmp = (a, b) => { for (const k of keys) if (k(a) !== k(b)) return k(b) - k(a); return 0; };
  const out = [...list].sort((a, b) => cmp(a, b) || a.name.localeCompare(b.name, 'th'));
  let place = 0;
  return out.map((x, i) => { if (!i || cmp(out[i - 1], x)) place = i + 1; return { ...x, place }; });
}

export const num = n => n.toLocaleString('en-US');
export const bb = n => num(Math.round(n / 100)) + ' BB';
const pct = (a, b) => b ? Math.round(a * 100 / b) + '%' : '';
// [ชื่อ, คำอธิบาย, ค่าที่ใช้เรียง (ต้องมากกว่า 0), ข้อความ, รายละเอียด]
export const AWARDS = [
  ['Tournament', [
    ['แชมป์มากสุด', '', x => x.wins, x => tr`${num(x.wins)} ครั้ง`, x => tr`จาก ${num(x.tours)} ทัวร์`],
    ['ITM มากสุด', 'จบในอันดับที่ได้เงิน', x => x.itm, x => tr`${num(x.itm)} ครั้ง`, x => pct(x.itm, x.prized)],
    ['Bubble มากสุด', 'ตกรอบก่อนถึงเงินแค่คนเดียว', x => x.bubble, x => tr`${num(x.bubble)} ครั้ง`],
    ['แพ้มากสุด', 'จบแบบไม่ได้เงินรางวัล', x => x.miss, x => tr`${num(x.miss)} ครั้ง`, x => pct(x.miss, x.prized)],
    ['น็อกเพื่อนมากสุด', '', x => x.kos, x => tr`${num(x.kos)} คน`],
  ]],
  ['ทุกเกม', [
    ['Pot ใหญ่สุดที่ชนะ', '', x => x.pot, x => bb(x.pot)],
    ['ไพ่ใหญ่สุด', 'ที่เปิดบนโต๊ะ', x => (x.best?.val ?? -1) + 1, x => x.best.hand, x => x.best],
    ['ชนะมากมือสุด', '', x => x.w, x => tr`${num(x.w)} มือ`, x => pct(x.w, x.h)],
    ['เล่นมากมือสุด', '', x => x.h, x => tr`${num(x.h)} มือ`],
    ['All-in มากสุด', '', x => x.a, x => tr`${num(x.a)} ครั้ง`],
    ['ดวงดีสุด', 'ตอน all-in ได้มากกว่าที่ควรได้', x => x.luck, x => '+' + bb(x.luck)],
    ['ดวงซวยสุด', 'ตอน all-in ได้น้อยกว่าที่ควรได้', x => -x.luck, x => '−' + bb(-x.luck)],
  ]],
];

// ใครน็อกใครบ่อยสุด
export function rivals(list) {
  const name = Object.fromEntries(list.map(x => [x.pid, x.name]));
  return list.flatMap(x => Object.entries(x.ko).map(([pid, n]) => ({ by: x.name, who: name[pid], n }))).filter(x => x.who && x.n > 1)
    .sort((a, b) => b.n - a.n).slice(0, 3);
}

// ---------- หน้าจอ ----------

const FRESH = 60000; // เปิดซ้ำในหนึ่งนาทีใช้ของเดิม ไม่โหลดใหม่
const cache = new Map();
function cached(key, load) {
  const c = cache.get(key);
  if (c && Date.now() - c.at < FRESH) return c.value;
  const value = load();
  cache.set(key, { at: Date.now(), value });
  value.catch(() => cache.delete(key));
  return value;
}

export function rankUI({ h, tiny, signed, openDialog, onSignedOut }) {
  let kind = 'week', back = 0, tab = 'tour', run = 0;

  const seg = (label, name, options, value, pick) => h('fieldset', { class: 'seg' }, h('legend', { class: 'sr' }, label),
    options.map(([id, text]) => h('label', {}, h('input', { type: 'radio', name, checked: id === value, onchange: () => pick(id) }), h('span', {}, text))));
  const table = (head, rows) => h('div', { class: 'scroll' }, h('table', { class: 'rank' }, h('thead', {}, h('tr', {}, head.map(x => h('th', {}, x)))),
    h('tbody', {}, rows.map(([x, ...cells]) => h('tr', { class: x.pid === cloud.me?.pid ? 'mine' : '' },
      h('td', {}, String(x.place)), cells.map(c => h('td', {}, c)))))));
  const who = (x, sub) => h('span', {}, x.name, h('small', {}, sub));
  const none = text => h('p', { class: 'hint' }, text);

  const views = {
    tour(list, { fee }) {
      const l = ranked(list.filter(x => x.tours), x => x.pts, x => x.wins, x => x.itm, x => x.money), money = l.some(x => x.prized);
      return l.length ? [table(['#', tr`ชื่อ`, tr`แชมป์|ครั้ง`, ...(money ? ['ITM', tr`เงิน`] : []), tr`แต้ม`],
        l.map(x => [x, who(x, tr`${num(x.tours)} ทัวร์`), num(x.wins), ...(money ? [num(x.itm), signed(x.money)] : []), h('b', {}, num(x.pts))])),
        none(tr`แต้มต่อทัวร์ = จำนวนคนที่ชนะได้ + 1 และที่ 1, 2, 3 บวกเพิ่ม 3, 2, 1`), ...(fee ? [h('p', {}, tr`Rake จากกองรางวัลช่วงนี้ `, h('b', {}, num(fee)))] : [])] : [none(tr`ช่วงนี้ยังไม่มีทัวร์ที่เล่นจบ`)];
    },
    cash(list, { rake }) {
      const l = ranked(list.filter(x => x.cashH), x => x.net);
      return l.length ? [table(['#', tr`ชื่อ`, tr`มือ`, 'BB/100', tr`ได้เสีย`],
        l.map(x => [x, who(x, tr`${num(x.cashGames)} เกม`), num(x.cashH), signed(Math.round(x.net / x.cashH)), signed(Math.round(x.net / 100))])),
        none(tr`ได้เสียคิดเป็น big blind เพื่อให้เทียบกันได้ทุกโต๊ะ ส่วน BB/100 คือเฉลี่ยต่อ 100 มือ`), ...(rake ? [h('p', {}, tr`Rake จาก pot ช่วงนี้ `, h('b', {}, `${num(Math.round(rake / 10) / 10)} BB`))] : [])] : [none(tr`ช่วงนี้ยังไม่มีเกม cash`)];
    },
    best(list) {
      const foes = rivals(list);
      const item = (title, hint, rows) => h('section', { class: 'award' }, h('h3', {}, title, hint && h('small', {}, hint)), h('ol', {}, rows));
      const row = (place, name, value, sub, mine) => h('li', { class: mine ? 'me' : '' }, h('i', {}, String(place)), h('span', {}, name), h('b', {}, value, typeof sub === 'string' && h('small', {}, sub)), Array.isArray(sub) && h('p', {}, sub));
      const cards = b => [b.cards, b.board].map(x => x.split(' ').map(tiny)).flatMap((x, i) => i ? [' ', ...x] : x);
      const out = AWARDS.map(([group, items]) => [tr(group), items.map(([title, hint, val, text, more]) => {
        const l = ranked(list.filter(x => val(x) > 0), val).filter(x => x.place <= 3).slice(0, 5);
        return l.length && item(tr(title), tr(hint), l.map(x => { const m = more?.(x); return row(x.place, x.name, text(x), m?.cards ? cards(m) : m, x.pid === cloud.me?.pid); }));
      }).filter(Boolean)]);
      if (foes.length) out[0][1].push(item(tr`คู่ปรับ`, tr`น็อกคนเดิมบ่อยสุด`, foes.map((f, i) => row(i + 1, tr`${f.by} น็อก ${f.who}`, tr`${num(f.n)} ครั้ง`))));
      const full = out.filter(([, items]) => items.length);
      return full.length ? full.flatMap(([group, items]) => [h('h2', {}, group), ...items]) : [none(tr`ช่วงนี้ยังไม่มีเกมที่เก็บสถิติ`)];
    },
  };

  async function show() {
    const id = ++run, range = rangeOf(kind, back), body = h('div', { class: 'stackv ranks', 'aria-live': 'polite' }, none(tr`กำลังโหลด…`));
    const step = (label, text, n, off) => h('button', { class: 'btn small', 'aria-label': label, disabled: off, onclick: () => { back += n; show(); } }, text);
    openDialog(h('h2', {}, tr`อันดับของกลุ่ม`),
      seg(tr`ช่วงเวลา`, 'rank-kind', [['week', tr`สัปดาห์`], ['month', tr`เดือน`], ['all', tr`ทั้งหมด`]], kind, k => { kind = k; back = 0; show(); }),
      h('div', { class: 'period' }, kind !== 'all' && step(tr`ย้อนไปช่วงก่อน`, '‹', 1), h('b', {}, range.label), kind !== 'all' && step(tr`ช่วงถัดไป`, '›', -1, back === 0)),
      seg(tr`แบบ`, 'rank-tab', [['tour', 'Tournament'], ['cash', 'Cash'], ['best', tr`ที่สุด`]], tab, t => { tab = t; draw(); }), body);
    let list = null, cut = {};
    const draw = () => { if (list) body.replaceChildren(...views[tab](list, cut)); };
    try {
      const [games, players] = await Promise.all([cached(`${kind} ${range.from}`, () => cloud.gamesBetween(range.from, range.to)), cached('players', cloud.players)]);
      if (id !== run) return;
      const add = f => games.reduce((a, g) => a + (f(g) || 0), 0);
      cut = { rake: add(g => g.rake), fee: add(g => g.done && g.fee) }; // ทัวร์ที่ไม่จบยังไม่มีการแบ่งรางวัล
      list = totals(games, Object.fromEntries(players.map(p => [p.id, p.name])));
      draw();
    } catch (e) {
      if (id !== run) return;
      body.replaceChildren(h('p', { class: 'error' }, e.message), h('button', { class: 'btn', onclick: show }, tr`ลองใหม่`));
      if (!cloud.me) onSignedOut(); else if (!e.code) console.error(e);
    }
  }
  return () => { back = 0; return show(); };
}

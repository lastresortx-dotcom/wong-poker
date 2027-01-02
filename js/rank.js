// หน้าอันดับของกลุ่ม: รวมผลทุกเกมในช่วงเวลาที่เลือก แล้วจัดอันดับ
import * as cloud from './cloud.js';
import { tr, locale } from './lang.js';
import { addCards } from './stats.js';
import { inPoints, koPts, champPts, KO_MAX, CHAMP_FROM } from './engine.js';

const DAY = { day: 'numeric', month: 'short' };

// ---------- คิดตัวเลข (ไม่ยุ่งกับหน้าจอ) ----------

// ช่วงเวลาตามเวลาของเครื่อง สัปดาห์เริ่มวันจันทร์ back = ย้อนหลังกี่ช่วง
export function rangeOf(kind, back = 0, now = Date.now()) {
  if (kind === 'all') return { from: 0, to: Infinity, label: tr`ตั้งแต่เริ่มเก็บสถิติ` };
  const d = new Date(now), y = d.getFullYear(), m = d.getMonth();
  if (kind === 'year') {
    const from = new Date(y - back, 0, 1), year = new Intl.DateTimeFormat(locale(), { year: 'numeric' }).formatToParts(from).find(x => x.type === 'year').value;
    return { from: +from, to: +new Date(y - back + 1, 0, 1), label: tr`ปี ${year}` };
  }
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

// แต้มของคนหนึ่งในทัวร์หนึ่ง คิดตอนแสดงผล เกมเก่าจึงใช้สูตรเดียวกัน
export const points = (g, p) => ((g.prizes ? p.itm || p.bubble : inPoints(null, g.entries, p.place)) ? p.pts : 1) + koPts(g.bounty, p.kos) + champPts(p.place, g.at);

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
    x.tours++; x.pts += g.final ? 0 : points(g, p); x.kos += p.kos; // Grand Final ชิงถ้วย ไม่ให้คะแนนเพิ่ม
    if (p.place === 1) x.wins++;
    if (!g.prizes) continue;
    x.prized++; x.money += p.money;
    if (p.itm) x.itm++; else x.miss++;
    if (p.bubble) x.bubble++;
  }
  for (const x of Object.values(all)) x.name = names[x.pid] || x.name || '?';
  return Object.values(all);
}

// คะแนนรายเดือนและรายปี: เล่นบ่อยมีโอกาสแก้ตัวมากกว่า แต่เก็บแต้มจากจำนวนครั้งอย่างเดียวไม่ได้
export const SEASON = { tours: 5, months: 9, field: 5, final: 9 }; // เดือนละกี่ทัวร์, ปีละกี่เดือน, ทัวร์ต้องมีกี่คน, เข้าไฟนอลกี่คน
const add = l => l.reduce((a, b) => a + b, 0);

// games = ทุกเกมของเดือนเดียวหรือปีเดียว คืน { pid: { pts, wins, itm, months: [{ from, pts, best: [แต้มที่นับ], n: เล่นกี่ทัวร์, used }] } }
export function season(games, only) { // only = เกมทั้งหมดอยู่ในเดือนที่เริ่มตอนนี้ ไม่ต้องดูจากเวลาของเครื่อง
  const all = {};
  for (const g of games) {
    if (g.mode !== 'tournament' || g.final || !(g.entries >= SEASON.field)) continue;
    const d = new Date(g.at), from = only ?? +new Date(d.getFullYear(), d.getMonth(), 1);
    for (const [pid, p] of Object.entries(g.players)) {
      if (!p.place) continue;
      const x = all[pid] ??= { pts: 0, wins: 0, itm: 0, by: {} };
      (x.by[from] ??= []).push(points(g, p));
      if (p.place === 1) x.wins++;
      if (p.itm) x.itm++;
    }
  }
  for (const x of Object.values(all)) {
    const months = Object.entries(x.by).map(([from, l]) => { const best = l.sort((a, b) => b - a).slice(0, SEASON.tours); return { from: +from, pts: add(best), best, n: l.length }; });
    const used = [...months].sort((a, b) => b.pts - a.pts || a.from - b.from).slice(0, SEASON.months);
    delete x.by;
    x.pts = add(used.map(m => m.pts));
    x.months = months.map(m => ({ ...m, used: used.includes(m) })).sort((a, b) => a.from - b.from);
  }
  return all;
}

// เรียงมากไปน้อยตามค่าแต่ละตัวใน keys เท่ากันทุกตัวได้อันดับเดียวกัน
export function ranked(list, ...keys) {
  const cmp = (a, b) => { for (const k of keys) if (k(a) !== k(b)) return k(b) - k(a); return 0; };
  const out = [...list].sort((a, b) => cmp(a, b) || a.name.localeCompare(b.name, 'th'));
  let place = 0;
  return out.map((x, i) => { if (!i || cmp(out[i - 1], x)) place = i + 1; return { ...x, place }; });
}

// เช็คดวง: [หัวตาราง, ชื่อเต็ม, ช่องที่นับ, โอกาสตามทฤษฎี, นับจากกี่มือ]
const miss = n => { let x = 1; for (let i = 0; i < n; i++) x *= (44 - i) / (50 - i); return x; }; // ไพ่กลาง n ใบไม่เข้าคู่เลย
const unpaired = c => c.n - c.pp;
export const NEED = 150; // เล่นครบกี่มือในเดือนนั้นถึงเห็นผลของตัวเอง น้อยกว่านี้ช่วงปกติกว้างจนบอกอะไรไม่ได้
export const LUCK = [
  ['คู่ในมือ', 'ได้คู่ในมือ', 'pp', 3 / 51, c => c.n], ['Flop', 'ติดคู่ที่ flop', 'f', 1 - miss(3), unpaired],
  ['Turn', 'ติดคู่ภายใน turn', 't', 1 - miss(4), unpaired], ['River', 'ติดคู่ภายใน river', 'r', 1 - miss(5), unpaired],
];

// ช่วงจำนวนครั้งที่ปกติเมื่อลอง n ครั้ง โอกาสครั้งละ p ไพ่ธรรมดาหลุดช่วงนี้ไม่เกิน 3 ใน 1,000
export function usual(n, p) {
  const TAIL = .0015;
  let sum = 0, lo = null, log = n * Math.log(1 - p);
  for (let k = 0; k < n; k++) {
    sum += Math.exp(log);
    if (lo === null && sum > TAIL) lo = k;
    if (sum >= 1 - TAIL) return [lo, k];
    log += Math.log((n - k) / (k + 1) * p / (1 - p));
  }
  return [lo ?? n, n];
}

// c = จำนวนครั้งของคนหนึ่ง บอกทีละข้อว่าได้เท่าไร ช่วงปกติเท่าไร และหลุดช่วงไหม
export const readLuck = c => LUCK.map(([, title, key, p, of]) => {
  const n = of(c), k = c[key], [lo, hi] = usual(n, p);
  return { title, key, n, k, lo, hi, off: k < lo || k > hi };
});

// สรุปเป็นคำเดียว รวมคู่ในมือกับ river เพราะสองข้อนี้ไม่ขึ้นต่อกัน (flop กับ turn ถูกนับอยู่ใน river แล้ว)
export function mood(c) {
  const z = [LUCK[0], LUCK[3]].reduce((a, [, , key, p, of]) => a + (c[key] - of(c) * p) / Math.sqrt(of(c) * p * (1 - p)), 0) / Math.SQRT2;
  return Math.abs(z) < .5 ? 'ดวงกลางๆ ตามปกติ' : z > 0 ? z < 1.5 ? 'ดวงดีกว่าปกตินิดหน่อย' : 'ดวงดีกว่าปกติ' : z > -1.5 ? 'ดวงแย่กว่าปกตินิดหน่อย' : 'ดวงแย่กว่าปกติ';
}

export const num = n => n.toLocaleString('en-US');
export const bb = n => num(Math.round(n / 100)) + ' BB';
export const pct = (a, b) => b ? Math.round(a * 100 / b) + '%' : '';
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

const SHOWN = 3; // คนปลดล็อกน้อยกว่านี้ไม่โชว์ยอดของกลุ่ม เพราะเดาได้ว่าเป็นใคร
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

export function rankUI({ h, tiny, signed, ownNet, openDialog, onSignedOut }) {
  let kind = 'month', back = 0, tab = 'tour', run = 0, moon = 0; // moon = เช็คดวงย้อนไปกี่เดือน

  const seg = (label, name, options, value, pick) => h('fieldset', { class: 'seg' }, h('legend', { class: 'sr' }, label),
    options.map(([id, text]) => h('label', {}, h('input', { type: 'radio', name, checked: id === value, onchange: () => pick(id) }), h('span', {}, text))));
  const table = (head, rows, last) => h('div', { class: 'scroll' }, h('table', { class: 'rank' }, h('thead', {}, h('tr', {}, head.map(x => h('th', {}, x)))),
    h('tbody', {}, rows.map(([x, ...cells]) => h('tr', { class: (x.pid === cloud.me?.pid ? 'mine' : '') + (x.pid === last ? ' last' : '') },
      h('td', {}, String(x.place)), cells.map(c => h('td', {}, c)))))));
  const who = (x, sub) => h('span', {}, x.name, h('small', {}, sub));
  const none = text => h('p', { class: 'hint' }, text);

  const percent = (x, key) => (x * 100).toFixed(key === 'pp' ? 1 : 0) + '%'; // คู่ในมือเกิดน้อย ต้องเห็นทศนิยม

  // คะแนนของตัวเองมาจากทัวร์ไหนหรือเดือนไหน และต้องได้เท่าไรถึงจะเพิ่ม
  function myPoints({ months }) {
    if (!months.length) return [];
    if (kind === 'year') return [
      h('p', { class: 'mypts' }, tr`คะแนนเดือนของคุณ `, months.flatMap(m => [h('span', {}, new Date(m.from).toLocaleDateString(locale(), { month: 'short' }) + ' ', h(m.used ? 'b' : 's', {}, num(m.pts))), ' '])),
      ...(months.some(m => !m.used) ? [none(tr`เดือนที่ขีดฆ่าไม่ถูกนับ`)] : [])];
    const { best } = months[0], left = SEASON.tours - best.length;
    return [h('p', { class: 'mypts' }, tr`แต้มที่นับของคุณ `, h('b', {}, best.map(num).join(' + '))),
      ...(back ? [] : [none(left ? tr`ยังนับเพิ่มได้อีก ${num(left)} ทัวร์` : tr`ทัวร์ต่อไปต้องได้มากกว่า ${num(best.at(-1))} แต้ม คะแนนเดือนนี้ถึงจะเพิ่ม`)])];
  }

  const NONE = { pts: 0, wins: 0, itm: 0, months: [] };
  const views = {
    tour(list, { fee, from }) {
      const year = kind === 'year', race = year || kind === 'month', at = x => race ? x.season || NONE : x; // race = มีคะแนนฤดูกาล ช่วงอื่นรวมแต้มทุกทัวร์
      const l = ranked(list.filter(x => x.tours), x => at(x).pts, x => at(x).wins, x => at(x).itm), money = l.some(x => x.prized), me = l.find(x => x.pid === cloud.me?.pid);
      if (!l.length) return [none(tr`ช่วงนี้ยังไม่มีทัวร์ที่เล่นจบ`)];
      return [table(['#', tr`ชื่อ`, race ? tr`คะแนน` : tr`แต้ม`, ...(money ? ['%ITM'] : [])],
        l.map(x => [x, who(x, tr`${num(x.tours)} ทัวร์`), h('b', {}, num(at(x).pts)), ...(money ? [pct(x.itm, x.prized) || '–'] : [])]),
        year && l.length > SEASON.final && l.findLast(x => x.place <= SEASON.final).pid),
        ...(race && me ? myPoints(at(me)) : []), ...(me?.prized ? [ownNet(me.money)] : []), // เงินของคนอื่นไม่โชว์
        ...(race ? [none(year ? tr`คะแนนปี = รวมคะแนนเดือน ${num(SEASON.months)} เดือนที่ดีที่สุด และ ${num(SEASON.final)} อันดับแรกเข้าไฟนอลปลายปี` : tr`คะแนนเดือน = รวมแต้ม ${num(SEASON.tours)} ทัวร์ที่ดีที่สุดของเดือน นับทัวร์ที่มีตั้งแต่ ${num(SEASON.field)} คน`), ...(year ? [] : [none(tr`เริ่มนับใหม่ทุกวันที่ 1 เดือนก่อนๆ ยังดูได้และใช้คิดคะแนนปี`)])] : []),
        ...(year ? [] : [none(tr`คนติดเงินกับ bubble ได้แต้ม = จำนวนคนที่ชนะได้ + 1 และที่ 1, 2, 3 บวกเพิ่ม ${from < CHAMP_FROM ? 3 : 4}, 2, 1 คนอื่นได้ทัวร์ละ 1 แต้ม`), ...(from < CHAMP_FROM ? [none(tr`ตั้งแต่ 1 ม.ค. 2570 แชมป์บวกเพิ่มเป็น 4`)] : []), none(tr`ทัวร์ Bounty น็อกได้คนละ +1 แต้ม ไม่เกินทัวร์ละ ${KO_MAX} แต้ม`)]),
        ...(fee ? [h('p', {}, tr`Rake จากกองรางวัลช่วงนี้ `, h('b', {}, num(fee)))] : [])];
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

  // ผลของตัวเอง เห็นคนเดียว ยังไม่ครบจำนวนมือบอกว่าเหลืออีกเท่าไร
  function myLuck(c, past) {
    const top = h('div', { class: 'dhead' }, h('h3', {}, tr`ดวงของฉัน`), h('small', { class: 'only' }, tr`เห็นคนเดียว`));
    if (c.n < NEED) return h('section', { class: 'myluck' }, top,
      h('p', { class: 'goal' }, h('b', {}, num(c.n)), ' / ' + tr`${num(NEED)} มือ`),
      h('div', { class: 'fill' }, h('i', { style: { width: c.n / NEED * 100 + '%' } })),
      h('p', {}, past ? tr`เดือนนั้นเล่นไม่ครบ ${num(NEED)} มือ จึงไม่มีผล` : tr`เล่นอีก ${num(NEED - c.n)} มือเพื่อปลดล็อกดวงเดือนนี้`),
      !past && none(tr`ไม่ต้องครบในวันเดียว ยอดเพิ่มเมื่อปิดโต๊ะหรือจบทัวร์ และเริ่มนับใหม่ทุกวันที่ 1`),
      !past && LUCK.map(([, title]) => h('div', { class: 'meter wait' }, h('span', {}, tr(title)), h('b', {}, '? %'), h('div', { class: 'track' }))));
    const all = readLuck(c), odd = all.filter(x => x.off).length;
    return h('section', { class: 'myluck' }, top,
      h('div', {}, h('p', { class: 'say' }, tr(mood(c))), h('p', {}, odd ? tr`จาก ${num(c.n)} มือ มี ${num(odd)} ข้ออยู่นอกช่วงปกติ` : tr`จาก ${num(c.n)} มือ ทุกข้ออยู่ในช่วงปกติ`)),
      all.map(x => {
        const at = 22 + (x.k - x.lo) / (x.hi - x.lo) * 56, edge = v => (v / x.n * 100).toFixed(0); // ช่วงปกติกินพื้นที่ 22-78% ของแถบ
        return h('div', { class: 'meter' + (x.off ? ' off' : '') }, h('span', {}, tr(x.title), ' ', h('small', {}, tr`ปกติ ${edge(x.lo)}–${edge(x.hi)}%`)), h('b', {}, percent(x.k / x.n, x.key)),
          h('div', { class: 'track' }, h('u'), h('i', { style: { left: Math.min(97, Math.max(3, at)) + '%' } })));
      }),
      none(tr`แถบตรงกลางคือช่วงปกติ จุดคือของคุณ`), odd > 0 && none(tr`ไพ่ธรรมดาก็หลุดช่วงได้บ้าง เล่นต่อไปมักกลับเข้าช่วงเอง`));
  }
  // ทั้งกลุ่ม: ยอดรวมเท่านั้น ไม่มีชื่อและไม่มีแถวรายคน
  function groupLuck(g, vote) {
    const row = (label, val) => h('tr', {}, h('td', {}, label), LUCK.map(x => h('td', {}, val(x))));
    return h('section', { class: 'crew' }, h('div', { class: 'dhead' }, h('h3', {}, tr`ทั้งกลุ่ม`), h('small', {}, tr`รวม ${num(g.n)} มือ`)),
      vote && h('p', {}, vote.all < SHOWN ? tr`สรุปของกลุ่มจะขึ้นเมื่อมีคนปลดล็อกครบ ${num(SHOWN)} คน` : tr`${num(vote.ok)} จาก ${num(vote.all)} คนที่ปลดล็อกแล้ว อยู่ในช่วงปกติ` + (vote.ok < vote.all ? ' ' + tr`(หลุดช่วงบ้างเป็นเรื่องธรรมดาของไพ่)` : '')),
      h('table', { class: 'rank luck' }, h('thead', {}, h('tr', {}, h('th'), LUCK.map(([head]) => h('th', {}, tr(head))))), h('tbody', {},
        row(tr`ค่าปกติ`, ([, , key, p]) => percent(p, key)), row(tr`กลุ่มเรา`, ([, , key, , of]) => of(g) ? percent(g[key] / of(g), key) : '–'))));
  }
  async function loadLuck({ from, to }) {
    const d = new Date(from), month = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const [games, own] = await Promise.all([cached(`month ${from}`, () => cloud.gamesBetween(from, to)), cached(`luck ${from}`, () => cloud.myLuck(from, to))]), c = addCards(own);
    const vote = await cached(`vote ${from}`, () => cloud.luckVote(month, c.n < NEED ? null : !readLuck(c).some(x => x.off))).catch(e => { if (!e.code) console.error(e); return null; }); // ไม่มียอดนี้ก็ดูส่วนอื่นได้
    return [myLuck(c, moon > 0), groupLuck(addCards(games.map(g => g.cards).filter(Boolean)), vote),
      none(tr`นับทุกมือที่ได้ไพ่ รวมมือที่หมอบ ส่วนติดคู่นับเฉพาะมือที่ไม่ได้คู่มาแต่แรก เก็บแค่จำนวนครั้ง ไม่เก็บว่าใครได้ไพ่อะไร`)];
  }

  async function show() {
    const id = ++run, luck = tab === 'luck', range = luck ? rangeOf('month', moon) : rangeOf(kind, back), body = h('div', { class: 'stackv ranks', 'aria-live': 'polite' }, none(tr`กำลังโหลด…`));
    const step = (label, text, n, off) => h('button', { class: 'btn small', 'aria-label': label, disabled: off, onclick: () => { if (luck) moon += n; else back += n; show(); } }, text), all = !luck && kind === 'all';
    openDialog(h('h2', {}, tr`อันดับของกลุ่ม`),
      seg(tr`แบบ`, 'rank-tab', [['tour', 'Tournament'], ['cash', 'Cash'], ['best', tr`ที่สุด`], ['luck', tr`เช็คดวง`]], tab, t => {
        const other = luck || t === 'luck'; // เช็คดวงดูได้ทีละเดือนอย่างเดียว
        tab = t;
        if (!other) return draw();
        show(); document.querySelector('[name=rank-tab]:checked').focus();
      }),
      !luck && seg(tr`ช่วงเวลา`, 'rank-kind', [['week', tr`สัปดาห์`], ['month', tr`เดือน`], ['year', tr`ปี`], ['all', tr`ทั้งหมด`]], kind, k => { kind = k; back = 0; show(); }),
      h('div', { class: 'period' }, !all && step(tr`ย้อนไปช่วงก่อน`, '‹', 1), h('b', {}, range.label), !all && step(tr`ช่วงถัดไป`, '›', -1, !(luck ? moon : back))), body);
    let list = null, cut = {};
    const draw = () => { if (list) body.replaceChildren(...views[tab](list, cut)); };
    try {
      if (luck) { const out = await loadLuck(range); if (id === run) body.replaceChildren(...out); return; }
      const [games, players] = await Promise.all([cached(`${kind} ${range.from}`, () => cloud.gamesBetween(range.from, range.to)), cached('players', cloud.players)]);
      if (id !== run) return;
      cut = { from: range.from, rake: add(games.map(g => g.rake || 0)), fee: add(games.map(g => g.done && g.fee || 0)) }; // ทัวร์ที่ไม่จบยังไม่มีการแบ่งรางวัล
      const pts = season(games);
      list = totals(games, Object.fromEntries(players.map(p => [p.id, p.name]))).map(x => ({ ...x, season: pts[x.pid] }));
      draw();
    } catch (e) {
      if (id !== run) return;
      body.replaceChildren(h('p', { class: 'error' }, luck && e.code === 'denied' ? tr`เช็คดวงยังไม่เปิดใช้ รอเจ้าของเว็บวางกฎใหม่ใน Firebase` : e.message), h('button', { class: 'btn', onclick: show }, tr`ลองใหม่`));
      if (!cloud.me) onSignedOut(); else if (!e.code) console.error(e);
    }
  }
  return () => { back = moon = 0; return show(); };
}

// หน้าจองาน onsite: รายการงาน จดโต๊ะ cash จดทัวร์ นาฬิกา blind (จอ TV) สรุปเงิน และ log
import * as cloud from './cloud.js';
import { SPEEDS } from './engine.js';
import { buildLevels, fromPreset, cleanCfg, fold, clockAt, cashTotals, tourTotals, roster, memberOf, seating, canSit, drawSeats, lateSeats, lateClosed, canUndo, money, suggestPay, payFor, splitPool, pctOk, ROUNDS, WARNS, MAX_ITM, MAX_ROWS, MAX_NOTE, MAX_TABLES, MAX_QR, okQr } from './live.js';
import { saveActs, fitPicture } from './picture.js';
import { prefs, setPref, play, audioOn } from './prefs.js';
import { tr, locale } from './lang.js';
import { passUI, passOf } from './passui.js';

const profile = new URLSearchParams(location.search).get('p') || '';
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k + profile)) ?? d; } catch { return d; } };
const keep = (k, v) => { try { if (v == null) localStorage.removeItem(k + profile); else localStorage.setItem(k + profile, JSON.stringify(v)); } catch { /* โหมดส่วนตัวหรือที่เต็ม */ } };
const LIST = 'poker-lives', SAVE = 'poker-live-', QR = 'poker-live-qr';
const num = n => Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 }).replace('-', '−');
const baht = n => (n < 0 ? '−' : '') + '\u0E3F' + num(Math.abs(n));
const signed = n => (n > 0 ? '+' : '') + baht(n);
const short = n => n < 10000 ? num(n) : n < 1e6 ? num(n / 1000) + 'K' : num(n / 1e6) + 'M'; // blind สูงๆ บนจอ TV
const mmss = ms => { const s = Math.ceil(ms / 1000); return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
const newId = () => [...crypto.getRandomValues(new Uint8Array(8))].map(b => (b % 36).toString(36)).join('');
const UA = navigator.userAgent, DEVICE = /iPad/.test(UA) || (/Macintosh/.test(UA) && navigator.maxTouchPoints > 1) ? 'ipad' : /Mobi|Android|iPhone/.test(UA) ? 'phone' : 'pc';
const DEVICES = { ipad: 'iPad', phone: 'มือถือ', pc: 'คอม' };

export const liveRoute = () => { const m = /^#(live|tv)(?:-([a-z0-9]{16}))?$/.exec(location.hash); return m && { id: m[2] || null, tv: m[1] === 'tv' }; };

export function liveUI({ h, root, openDialog, closeDialog, settings, goHome, outside, face }) {
  let id = null, doc = null, pending = [], tab = '', tv = false, side = '', sideAt = false, s = null, t = null, trouble = '', gone = false;
  let sending = null, reading = false, readAt = 0, prev = null, ref = {}, flashEnd = 0, toastEnd = 0, wake = null, run = 0;
  let r = null, signs = null, signAt = 0; // r = รายชื่อรวม, signs = คนที่สมัครผ่านลิงก์ (null = ยังไม่รู้, false = ฐานข้อมูลยังไม่เปิดส่วนนี้)
  let sm = null, seen = false, stale = false; // sm = ผังที่นั่ง, seen = อ่านรายชื่อสมัครจากระบบแล้วในรอบนี้, stale = รายชื่อที่มีเก่าไป ต้องอ่านใหม่เลย
  const dice = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;
  const toastBox = h('div', { class: 'toast', role: 'status', hidden: true }), flashBox = h('div', { class: 'flash', role: 'alert', hidden: true }), rang = {};

  const btn = (text, onclick, cls = '', more = {}) => h('button', { type: 'button', class: 'btn ' + cls, onclick, ...more }, text);
  const field = (label, input) => h('label', { class: 'field' }, label, input);
  const nIn = (value, min, max, more = {}) => h('input', { type: 'number', inputmode: 'numeric', value, min, max, required: true, ...more });
  const pick = (value, options, more = {}) => { const e = h('select', more, options.map(([v, text]) => h('option', { value: v }, text))); e.value = String(value); return e; };
  const seg = (label, name, options, value, on) => h('fieldset', { class: 'seg' }, h('legend', { class: 'sr' }, label), options.map(([v, text]) => h('label', {}, h('input', { type: 'radio', name, checked: v === value, onchange: () => on(v) }), h('span', {}, text))));
  const tickets = passUI({ h, openDialog, closeDialog });
  let passes = null, passAt = 0; // ตั๋วที่เราแจก ใช้เป็นค่าเข้างานของเราได้
  const mine = () => !!doc && !!cloud.me && doc.pid === cloud.me.pid;
  const canEdit = () => mine() && !s.done && !gone;

  // ---------- หน้าแรก แท็บ Onsite ----------

  function drawHome(box, meet = null) { // meet = เปิดงานจากนัดวันเล่น
    if (!cloud.me) return box.replaceChildren(h('p', { class: 'hint' }, tr`จด buy-in โต๊ะ cash, คิดเงินรางวัลทัวร์ และเปิดนาฬิกา blind ขึ้นจอ TV สำหรับตอนเล่นไพ่จริงด้วยกัน`));
    const list = h('div', { class: 'stackv' }), at = ++run;
    const draw = l => list.replaceChildren(...(l.length ? l.slice(0, 30).map(x => h('a', { class: 'liveitem', href: '#live-' + x.id }, h('b', {}, x.name || (x.kind === 'cash' ? 'Cash' : 'Tournament')),
      h('small', {}, `${x.kind === 'cash' ? 'Cash' : 'Tournament'} · ${new Date(x.at).toLocaleDateString(locale(), { weekday: 'short', day: 'numeric', month: 'short' })}${x.done ? tr` · จบแล้ว` : ''}`))) : [h('p', { class: 'hint' }, tr`ยังไม่มีงาน เปิดงานแรกได้ด้านล่าง`)]));
    const saved = load(LIST, null);
    draw(saved?.pid === cloud.me.pid ? saved.list : []);
    cloud.myLives().then(l => { if (at !== run) return; keep(LIST, { pid: cloud.me.pid, list: l.slice(0, 30) }); draw(l); }).catch(() => {});
    box.replaceChildren(tickets.box(), h('section', { class: 'sheet' }, h('h2', {}, tr`งานของฉัน`), list), createForm(meet),
      h('p', { class: 'hint' }, tr`เว็บช่วยจดและคิดเลขเท่านั้น ไม่ได้รับหรือจ่ายเงิน คนที่เปิดงานแก้ได้คนเดียว เพื่อนที่มีลิงก์ดูได้อย่างเดียว`));
  }

  function createForm(meet) {
    let kind = load('poker-live-kind', 'tour');
    const name = h('input', { maxlength: 40, value: meet?.title || '', placeholder: tr`เช่น วันเสาร์บ้านต้น` }), error = h('p', { class: 'error', role: 'alert' }), go = h('button', { class: 'btn primary wide' }, tr`เปิดงาน`);
    const about = aboutFields(cleanCfg('cash', { join: true, note: meet?.note })), cash = cashFields(cleanCfg('cash')), tour = tourFields(cleanCfg('tour', { tables: 1 })), plan = planFields();
    const boxes = { cash: h('fieldset', { class: 'plain' }, cash.els), tour: h('fieldset', { class: 'plain' }, tour.els, h('h3', {}, tr`ความเร็ว blind`), plan.els, h('p', { class: 'hint' }, tr`Rake, จำนวนคนที่ได้เงิน, % และตาราง blind แก้ได้หลังเปิดงาน`)) };
    const show = k => { kind = k; keep('poker-live-kind', k); for (const x in boxes) boxes[x].hidden = boxes[x].disabled = x !== k; };
    const mode = (k, title, text) => h('label', {}, h('input', { type: 'radio', name: 'live-kind', checked: kind === k, onchange: () => show(k) }), h('span', {}, h('b', {}, title), text));
    show(kind);
    return h('form', { class: 'sheet', onsubmit: async e => {
      e.preventDefault(); error.textContent = ''; go.disabled = true;
      const set = cleanCfg(kind, { name: name.value, ...about.read(), ...(kind === 'cash' ? cash.read() : { ...tour.read(), levels: plan.read() }) });
      try { const img = await about.qr(), next = await cloud.newLive(kind, set.name, [op('new', { set, ...(img && { qr: newId() }) })], img);
        // คนที่กดว่ามาในนัด ใส่ชื่อให้เลยเหมือนเจ้าของงานพิมพ์เอง (ไม่ผูกบัญชี ไม่งั้นระบบจะนึกว่าสมัครแล้วถอนชื่อ) พลาดก็พิมพ์เพิ่มเองได้
        if (meet?.people.length) await cloud.addLive(next, meet.people.map(p => op('add', { p: 'u' + p.pid, name: p.name })), { name: set.name, done: false }).catch(() => {});
        meet?.done(next); location.hash = '#live-' + next; } catch (err) { error.textContent = err.code === 'denied' ? tr`ฐานข้อมูลยังไม่ได้เปิดส่วน onsite ผู้ดูแลต้องวางกฎใหม่ใน Firebase ก่อน (ดู FIREBASE.md)` : err.message; }
      go.disabled = false;
    } }, h('h2', {}, tr`เปิดงานใหม่`), meet && h('div', { class: 'warnbox told' }, h('span', {}, tr`งานนี้ของนัด ${meet.title} ${meet.when}`), btn(tr`ไม่ใช่`, meet.drop, 'small')),
    h('fieldset', { class: 'modes' }, h('legend', { class: 'sr' }, tr`รูปแบบเกม`), mode('cash', 'Cash', tr`จด buy-in ตรวจชิปตอนเลิก`), mode('tour', 'Tournament', tr`นาฬิกา blind จด buy-in คิดรางวัล`)),
    field(tr`ชื่องาน`, name), about.els, boxes.cash, boxes.tour, error, go);
  }

  function aboutFields(c, has = '') {
    const note = h('textarea', { rows: 4, maxlength: MAX_NOTE, placeholder: tr`เช่น เริ่ม 19:00 น. บ้านต้น โอนค่าเข้าที่ กสิกร xxx-x-xxxxx-x` }), join = h('input', { type: 'checkbox', role: 'switch', checked: c.join }), pay = qrField(has);
    note.value = c.note;
    return { els: [field(tr`ประกาศ (เวลา สถานที่ เลขบัญชี)`, note), pay.el, h('label', { class: 'switch' }, h('span', {}, tr`ให้เพื่อนสมัครเองผ่านลิงก์`), join)], read: () => ({ note: note.value, join: join.checked }), qr: pay.read };
  }
  // เลือกรูป QR จากเครื่อง: has = รูปที่มีอยู่ (true = มีแต่ยังโหลดไม่ขึ้น) read() รอย่อรูปเสร็จแล้วคืนรูปใหม่, '' = ลบ, undefined = ไม่ได้เปลี่ยน
  function qrField(has) {
    let img = has, next, job = null, turn = 0;
    const box = h('div', { class: 'picker qrpick' }), error = h('p', { class: 'error', role: 'alert' });
    const file = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: () => {
      const f = file.files[0], no = turn + 1;
      file.value = ''; error.textContent = '';
      if (f) { turn = no; job = fitPicture(f, 1200, MAX_QR).then(x => { if (no === turn) set(x); return true; }, () => { if (no === turn) error.textContent = tr`เปิดรูปนี้ไม่ได้ ลองรูปอื่น`; return false; }).finally(() => { if (no === turn) job = null; }); }
    } });
    const set = x => { img = x; next = !x && !has ? undefined : x; draw(); };
    const draw = () => box.replaceChildren(typeof img === 'string' && img ? h('img', { src: img, alt: tr`รูป QR สำหรับโอนเงิน` }) : h('span', { class: 'noface' }, img ? '…' : tr`ไม่มีรูป`),
      btn(img ? tr`เปลี่ยนรูป` : tr`เลือกรูป`, () => file.click()), ...(img ? [btn(tr`ลบรูป`, () => { turn++; job = null; set(''); })] : []));
    draw();
    return { el: h('div', { class: 'field' }, tr`รูป QR โอนเงิน (ไม่ใส่ก็ได้)`, box, file, error), read: async () => { if (await job === false) throw new Error(tr`เปิดรูปนี้ไม่ได้ ลองรูปอื่น`); return next; } };
  }
  const maxField = c => nIn(c.max, 0, 500), maxLabel = () => tr`รับสมัครสูงสุดกี่คน (0 = ไม่จำกัด)`;

  function cashFields(c, locked = false) {
    const b = nIn(c.baht, 1, 1e7, { disabled: locked }), chips = nIn(c.chips, 1, 1e9, { disabled: locked }), max = maxField(c);
    return { els: [h('div', { class: 'grid' }, field(tr`1 buy-in (บาท)`, b), field(tr`ได้ชิป`, chips)), field(maxLabel(), max), locked && h('p', { class: 'hint' }, tr`มีคนซื้อชิปไปแล้ว เปลี่ยนเรตไม่ได้ เพราะยอดเก่าจะคิดเงินผิด`)], read: () => ({ baht: +b.value, chips: +chips.value, max: +max.value }) };
  }
  function tourFields(c) {
    const buyIn = nIn(c.buyIn, 0, 1e7), stack = nIn(c.stack, 1, 1e9), add = nIn(c.addonCost, 0, 1e7), addStack = nIn(c.addonStack, 1, 1e9), t0 = c.tables || Math.ceil(c.seats / 10), p0 = c.tables || !c.seats ? c.per : Math.ceil(c.seats / t0), tables = nIn(t0, 0, MAX_TABLES), per = nIn(p0, 2, 10), late = nIn(c.lateLv, 0, MAX_ROWS), max = maxField(c), bird = nIn(c.birdStack, 0, 1e9);
    // งานเก่าที่ตั้งไว้แค่จำนวนที่นั่งรวม และหารเป็นโต๊ะไม่ลงตัว: ไม่แก้ก็คงเดิม
    const room = () => !c.tables && c.seats && +tables.value === t0 && +per.value === p0 && t0 * p0 !== c.seats ? { tables: 0, seats: c.seats } : { tables: +tables.value, per: +per.value, seats: 0 };
    return { els: [h('div', { class: 'grid' }, field(tr`ค่า buy-in (บาท)`, buyIn), field(tr`ได้ชิป`, stack), field(tr`ค่า add-on (0 = ไม่มี)`, add), field(tr`ชิป add-on`, addStack), field(tr`จำนวนโต๊ะ (0 = ไม่จำกัด)`, tables), field(tr`ที่นั่งต่อโต๊ะ`, per), field(tr`รับสมัครถึงจบ level (0 = ไม่ปิด)`, late), field(maxLabel(), max), field(tr`ชิปแถม early bird (0 = ไม่แถม)`, bird))],
      read: () => ({ buyIn: +buyIn.value, stack: +stack.value, addonCost: +add.value, addonStack: +addStack.value, ...room(), lateLv: +late.value, max: +max.value, birdStack: +bird.value }) };
  }
  // ชุดสำเร็จของตาราง blind รวม preset ที่บันทึกไว้จากห้องออนไลน์
  function planFields(onChange = () => {}) {
    const own = (load('poker-blinds', []) || []).filter(x => x?.levels);
    const speed = pick('normal', [['turbo', 'Turbo'], ['normal', tr`ปกติ`], ['deep', 'Deep stack'], ['mtt', 'MTT Deep'], ...own.map((x, i) => ['own' + i, tr`ของฉัน: ${x.name}`])]);
    const sb = nIn(100, 1, 1e6), min = nIn(15, 1, 240), every = nIn(4, 0, 40), brk = nIn(10, 1, 240), ante = nIn(3, 0, 40);
    const read = () => speed.value.startsWith('own') ? fromPreset(own[+speed.value[3]]) : buildLevels({ speed: speed.value, sb: Math.max(1, +sb.value || 1), min: Math.max(1, +min.value || 1), breakEvery: +every.value || 0, breakMin: Math.max(1, +brk.value || 1), anteFrom: +ante.value || 0 });
    const rest = [field(tr`Small blind เริ่มต้น`, sb), field(tr`นาทีต่อ level`, min), field(tr`พักทุกกี่ level (0 = ไม่พัก)`, every), field(tr`พักกี่นาที`, brk), field(tr`Ante ตั้งแต่ level (0 = ไม่มี)`, ante)];
    speed.addEventListener('change', () => { const p = SPEEDS[speed.value]; for (const x of rest) x.hidden = !p; if (p) { min.value = Math.round(p.min * 1.5); if (p.sb) sb.value = p.sb; } });
    const box = h('div', { class: 'grid' }, field(tr`ชุด`, speed), rest);
    box.addEventListener('input', () => onChange());
    return { els: box, read };
  }

  // ---------- ข้อมูลของงานที่เปิดอยู่ ----------

  const op = (type, more = {}) => ({ id: newId(), at: cloud.now(), by: cloud.me.name, dev: DEVICE, t: type, ...more });
  const logNow = () => { const has = new Set(doc.log.map(o => o.id)); return [...doc.log, ...pending.filter(o => !has.has(o.id))]; };
  const save = () => { if (mine()) keep(SAVE + id, { doc, pending, signs: signs || null }); };
  function compute() { s = fold(doc.kind, logNow()); t = doc.kind === 'cash' ? cashTotals(s) : tourTotals(s); r = roster(s, signs || null); sm = doc.kind === 'tour' ? seating(s, r) : null; }
  function act(...ops) {
    if (!canEdit() && ops[0].t !== 'done') return;
    pending.push(...ops); compute();
    const sat = sitLate(), u = ops.at(-1);
    save(); render(); flush();
    toast(say(u) + (sat && ' · ' + sat), canUndo(s, u) ? () => undo(...ops.filter(o => canUndo(s, o) || o.t === 'add').reverse()) : null);
  }
  function undo(...ops) {
    const o = ops.find(x => x.pass);
    if (o) return void freePass(o, ops).catch(e => toast(e.message));
    act(...ops.map(o => op('undo', { x: o.id })));
  }
  // สุ่มที่นั่งไปแล้ว ใครยังไม่มีที่ เครื่องของคนเปิดงานจับให้เอง (จอ TV ไม่ทำ จะได้ไม่แย่งกันจับ)
  function sitLate() {
    if (!sm?.need.length || tv || !canEdit()) return '';
    const got = lateSeats({ ...sm, need: sm.need.filter(x => x.bought || seen || !s.cfg.join) }, dice);
    if (!got.length) return '';
    pending.push(...got.flatMap(({ x, v }) => [...known(x), op('seat', { p: x.id, v, auto: true })])); compute();
    return got.length > 2 ? tr`${got.length} คนได้ที่นั่งแล้ว` : got.map(({ x, v }) => `${x.name} ${seatText(v)}`).join(' · ');
  }
  function settle() { const sat = sitLate(); if (sat) { save(); flush(); } render(); if (sat) toast(sat); }

  function flush() {
    if (sending || !pending.length || !doc) return sending;
    const at = id, now = [...pending];
    return sending = cloud.addLive(id, now, { name: s.cfg.name, done: s.done }).then(() => {
      if (at !== id) return;
      doc = { ...doc, log: logNow() }; pending = pending.filter(o => !now.includes(o)); trouble = '';
      save();
    }).catch(e => { if (at === id) { trouble = e.code; if (e.code === 'missing') gone = true; } }).finally(() => { sending = null; if (at === id) { status(); if (pending.length && !trouble) flush(); } });
  }
  // อ่านของใหม่เป็นระยะ จอ TV ถี่สุดเพราะรอคำสั่งจากมือถือ
  async function pull(first) {
    if (reading || !id) return;
    reading = true; readAt = Date.now();
    const at = id;
    try {
      const d = await cloud.readLive(id, first ? null : doc?.ver);
      if (at !== id) return;
      if (trouble === 'offline' || !pending.length) trouble = '';
      if (d && (!doc || d.log.length >= doc.log.length)) { const fresh = d.log.slice(doc?.log.length || 0); doc = d; const has = new Set(d.log.map(o => o.id)); pending = pending.filter(o => !has.has(o.id)); save(); compute();
        // มีรายการใหม่ของคนที่ไม่อยู่ในรายชื่อที่เรามี: เขาเพิ่งสมัครหลังเราอ่าน ไม่ใช่ถอนชื่อ
        const lost = s.players.filter(p => !r.list.some(x => x.id === p.id));
        if (fresh.some(o => lost.some(p => o.p === p.id || o.v?.[p.id]))) stale = true;
        settle();
      }
    } catch (e) {
      if (at !== id) return;
      trouble = e.code;
      if (e.code === 'missing') { gone = true; if (!doc) return leave(tr`ไม่เจองานนี้ อาจถูกลบไปแล้ว`); }
      if (!doc) return leave(e.message);
    } finally { reading = false; }
    status();
  }

  async function readSigns() {
    const at = id; signAt = Date.now(); stale = false;
    try {
      const l = await cloud.signups(id);
      if (at !== id) return;
      const same = JSON.stringify(l) === JSON.stringify(signs), first = !seen;
      seen = true;
      if (same && !(first && sm?.need.length)) return;
      signs = l; save();
    } catch (e) { if (at !== id || e.code !== 'denied' || signs !== null) return; signs = false; seen = true; }
    compute(); settle();
  }

  function open(next, big) {
    if (id === next) { if (tv !== big) { tv = big; render(); } return; }
    close();
    id = next; tv = big; gone = false; trouble = ''; prev = null; run++;
    const saved = load(SAVE + id, null);
    if (saved?.doc && saved.doc.pid === cloud.me.pid) { ({ doc, pending } = saved); signs = saved.signs || null; compute(); tab = ''; }
    root.hidden = false; render(); pull(true).then(flush); stayAwake();
  }
  // ---------- รูปโปรไฟล์บนจอ TV ----------

  let members = null, faceAt = 0;
  const pics = new Map(); // ใช้ element เดิมซ้ำ วาดจอใหม่รูปจะได้ไม่กะพริบ
  // รูปของทุกคนมาในครั้งเดียว อ่านตอนเปิดจอ แล้วทุก 5 นาที เผื่อมีคนเพิ่งใส่รูป
  async function readFaces() {
    const at = id; faceAt = Date.now();
    const l = await cloud.faces().catch(() => null);
    if (at !== id || !l || JSON.stringify(l) === JSON.stringify(members)) return;
    members = l; render();
  }
  function pic(p) {
    const img = memberOf(p, members)?.face || '', old = pics.get(p.id);
    if (old?.img === img && old.name === p.name) return old.el;
    const el = face(p.name, Math.max(0, s.players.findIndex(x => x.id === p.id)), img);
    pics.set(p.id, { img, name: p.name, el });
    return el;
  }

  // ---------- รูป QR โอนเงิน ----------

  let qr = null, qrTry = '', qrAt = 0; // qr = { v, img, el } ของงานที่เปิดอยู่ ใช้ได้เมื่อ v ตรงกับที่ log บอก รูปเก่าจึงไม่ค้างให้โอนผิดบัญชี
  const holdQr = (v, img) => { qr = { v, img, el: h('img', { src: img, alt: tr`รูป QR สำหรับโอนเงิน` }) }; keep(QR, { id, v, img }); };
  // โหลดครั้งเดียวต่อรูป แล้วเก็บไว้ในเครื่อง
  async function readQr() {
    const at = id, v = qrTry = s.qr, had = load(QR, null);
    qrAt = Date.now();
    const img = had?.id === id && had.v === v ? had.img : await cloud.readQr(id).catch(() => '');
    if (at !== id || v !== s.qr || !okQr(img)) return;
    holdQr(v, img); render();
  }
  const cost = () => doc.kind === 'cash' ? s.cfg.baht : s.cfg.buyIn;
  // ยอดที่คนดูยังค้าง จบงานแล้วหักรางวัลหรือชิปที่คืนให้ด้วย
  function owe(x) { const p = x?.id && t.players.find(y => y.id === x.id); return p ? Math.max(0, s.done ? -p.settle : p.due) : 0; }
  // ยังไม่จ่ายและมีที่แล้วเห็นรูปเลย คนอื่นเป็นปุ่มเล็ก (เผื่อซื้อเพิ่มหรือให้เพื่อนสแกนจากจอนี้)
  function payBox() {
    if (!s.qr || qr?.v !== s.qr) return null;
    const x = meIn(), due = owe(x);
    if (mine() || s.done || (x ? x.bought || x.spare || x.wait : r.full || doc.kind === 'tour' && closed())) return btn(!mine() && due ? tr`QR โอนเงิน · ค้าง ${baht(due)}` : tr`QR โอนเงิน`, qrDialog, 'small qrsmall');
    return h('section', { class: 'signbox paybox' }, h('button', { type: 'button', class: 'qrbtn', 'aria-label': tr`ขยายรูป QR`, onclick: qrDialog }, qr.el),
      h('div', {}, h('b', {}, cost() ? tr`โอนค่า buy-in ${baht(cost())}` : tr`สแกนเพื่อโอนเงิน`), h('p', {}, tr`แตะรูปเพื่อขยายหรือบันทึก โอนแล้วรอเจ้าของงานยืนยัน`)));
  }
  function qrDialog() {
    const x = meIn(), due = owe(x), blob = new Blob([Uint8Array.from(atob(qr.img.split(',')[1]), c => c.charCodeAt(0))], { type: 'image/jpeg' });
    openDialog(h('h2', {}, tr`สแกนเพื่อโอนเงิน`), h('p', { class: 'big' }, mine() ? tr`ให้เพื่อนสแกนจากจอนี้ได้` : due ? tr`คุณค้าง ${baht(due)}` : cost() > 0 && !s.done && `1 buy-in ${baht(cost())}`),
      h('img', { class: 'qrbig', src: qr.img, alt: tr`รูป QR สำหรับโอนเงิน` }), ...saveActs(h, blob, 'qr.jpg'));
  }

  function close() { id = doc = s = t = r = sm = signs = qr = passes = null; passAt = 0; qrTry = ''; signAt = faceAt = 0; pics.clear(); seen = stale = false; side = ''; pending = []; tab = ''; tv = false; ref = {}; root.hidden = toastBox.hidden = flashBox.hidden = true; root.replaceChildren(); wake?.release?.().catch(() => {}); wake = null; if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); }
  function leave(message) { close(); history.replaceState(null, '', location.pathname + location.search + '#live'); goHome(message); }
  async function stayAwake() { try { wake = await navigator.wakeLock?.request('screen'); } catch { /* ไม่รองรับก็ข้าม */ } }
  document.addEventListener('visibilitychange', () => { if (id && document.visibilityState === 'visible') { stayAwake(); pull(); flush(); } });
  addEventListener('online', () => { if (id) { flush(); pull(); } });

  // ---------- ข้อความของแต่ละรายการใน log ----------

  const CFG = { name: 'ชื่องาน', note: 'ประกาศ', join: 'สมัครผ่านลิงก์', max: 'รับสูงสุด (คน)', birdStack: 'ชิป early bird', baht: 'ค่า buy-in', chips: 'ชิปต่อ buy-in', buyIn: 'ค่า buy-in', stack: 'ชิปต่อ buy-in', addonCost: 'ค่า add-on', addonStack: 'ชิป add-on', rakeMode: 'วิธีหัก rake', rakePct: 'Rake %', rakeBaht: 'Rake (บาท)', payMode: 'วิธีแบ่งรางวัล', pct: '% รางวัล', round: 'ปัดเงินรางวัล', warn: 'เตือนก่อน blind ขึ้น', seats: 'จำนวนที่นั่ง', tables: 'จำนวนโต๊ะ', per: 'ที่นั่งต่อโต๊ะ', lateLv: 'รับสมัครถึง level', levels: 'ตาราง blind' };
  const MODE = { off: 'ไม่หัก', pct: '%', baht: 'จำนวนเงิน', auto: 'ระบบแนะนำ', own: 'ตั้งเอง' };
  function say(o) {
    const n = s.names[o.p] || '?', c = num(o.chips || 0), k = s.nth[o.id];
    switch (o.t) {
      case 'new': return tr`เปิดงาน|log`;
      case 'cfg': { const a = s.was[o.id] || {}, show = (key, v) => typeof v === 'boolean' ? (v ? tr`เปิด|สวิตช์` : tr`ปิด|สวิตช์`) : key === 'pct' ? v?.join('/') : (key === 'seats' || key === 'tables' || key === 'max') && !v ? tr`ไม่จำกัด` : key === 'lateLv' && !v ? tr`ไม่ปิด` : MODE[v] ? tr(MODE[v]) : typeof v === 'number' ? num(v) : v;
        return tr`แก้ตั้งค่า: ${Object.keys(o.set).filter(key => key !== 'seats' || !(o.set.tables || o.set.per)).map(key => key === 'levels' || key === 'note' ? tr(CFG[key]) : `${tr(CFG[key])} ${show(key, a[key])} → ${show(key, o.set[key])}`).join(', ')}`; }
      case 'add': return tr`เพิ่มผู้เล่น ${o.name}`;
      case 'name': return tr`เปลี่ยนชื่อ ${s.was[o.id]} เป็น ${o.name}`;
      case 'del': return tr`เอา ${n} ออกจากรายชื่อ`;
      case 'buy': return o.pass ? tr`${n} ใช้ตั๋วเข้างาน ${baht(Math.min(o.baht, o.tix))} ได้ ${c} ชิป` : o.pre ? tr`${n} โอนค่า buy-in แล้ว ${baht(o.baht)} ได้ ${c} ชิป และ early bird` : k ? tr`${n} ซื้อครั้งที่ ${k}: ${baht(o.baht)} ได้ ${c} ชิป` : tr`${n} ซื้อ ${baht(o.baht)} ได้ ${c} ชิป`;
      case 'addon': return tr`${n} add-on: ${baht(o.baht)} ได้ ${c} ชิป`;
      case 'pay': return tr`รับเงินจาก ${n} ${baht(o.baht)}`;
      case 'out': return tr`${n} คืน ${c} ชิป เป็นเงิน ${baht(money((o.chips || 0) * s.cfg.baht / s.cfg.chips))}`;
      case 'rake': return tr`หัก rake ${baht(o.baht)}`;
      case 'wait': return tr`${n} ต่อคิว`;
      case 'leave': return tr`${n} ออกจากคิว`;
      case 'bust': return tr`${n} ตกรอบ`;
      case 'bird': return o.v === false ? tr`เอานก early bird ออกจาก ${n}` : tr`ให้นก early bird กับ ${n}`;
      case 'draw': return tr`สุ่มที่นั่ง ${Object.keys(o.v || {}).length} คน`;
      case 'seat': return o.auto ? tr`${n} ได้ที่นั่ง ${seatText(o.v)}` : tr`ย้าย ${n} ไป${seatText(o.v)}`;
      case 'clk': return o.do === 'go' ? tr`เดินนาฬิกา` : o.do === 'stop' ? tr`หยุดนาฬิกา` : o.do === 'time' ? (o.v > 0 ? tr`เพิ่มเวลา ${o.v / 60000} นาที` : tr`ลดเวลา ${-o.v / 60000} นาที`) : tr`ข้ามไป ${rowName(o.v)}`;
      case 'qr': return o.v ? tr`ใส่รูป QR โอนเงิน` : tr`ลบรูป QR โอนเงิน`;
      case 'done': return o.v ? tr`จบงาน|log` : tr`เปิดงานให้แก้ต่อ`;
      case 'undo': return tr`ย้อนกลับ: ${s.byId[o.x] ? say(s.byId[o.x]) : '?'}`;
      default: return o.t;
    }
  }
  const rowName = i => { const x = s.cfg.levels[i]; return !x ? '?' : x.r ? tr`พักเบรก` : `level ${s.cfg.levels.slice(0, i + 1).filter(y => !y.r).length}`; };
  const logTime = at => { const d = new Date(at), today = d.toDateString() === new Date().toDateString(); return (today ? '' : d.toLocaleDateString(locale(), { day: 'numeric', month: 'short' }) + ' ') + d.toLocaleTimeString('en-GB'); };
  function logRow(o, after) {
    const off = s.dead.has(o.id), wait = pending.includes(o);
    return h('li', { class: (off ? 'off' : '') + (o.t === 'undo' ? ' back' : '') }, h('span', {}, h('b', {}, say(o)), h('small', {}, `${logTime(o.at)} · ${o.by} · ${tr(DEVICES[o.dev] || '')}`, off && tr` · ถูกย้อนกลับแล้ว`, wait && tr` · รอส่ง`)),
      canEdit() && canUndo(s, o) && btn(tr`ย้อนกลับ`, () => { undo(o); after?.(); }, 'small', { 'aria-label': tr`ย้อนกลับ: ${say(o)}` }));
  }

  // ---------- โครงหน้า ----------

  function toast(text, back) {
    const el = ref.toast; if (!el) return;
    toastEnd = Date.now() + 7000;
    el.replaceChildren(h('span', {}, text), ...(back ? [btn(tr`ย้อนกลับ`, () => { toastEnd = 0; back(); }, 'small')] : [])); el.hidden = false;
  }
  function status() {
    if (!ref.status) return;
    const n = pending.length;
    ref.status.textContent = gone ? tr`งานนี้ถูกลบไปแล้ว` : trouble === 'denied' ? tr`บันทึกขึ้นระบบไม่ได้ บัญชีนี้ไม่มีสิทธิ์แก้` : trouble === 'signedout' ? tr`บัญชีนี้ต้อง login ใหม่` : trouble ? (n ? tr`ต่อเน็ตไม่ได้ เก็บ ${n} รายการไว้ในเครื่องนี้ก่อน จะส่งเองเมื่อต่อได้` : tr`ต่อเน็ตไม่ได้ กำลังลองใหม่`) : '';
    ref.status.hidden = !ref.status.textContent;
  }

  function render() {
    if (!id) return;
    root.classList.toggle('tv', tv && doc?.kind === 'tour');
    if (!doc) return root.replaceChildren(h('p', { class: 'loading' }, tr`กำลังโหลด…`));
    document.title = `${s.cfg.name || 'The Final Table'} · LIVE!`;
    const y = scrollY, cash = doc.kind === 'cash';
    ref = { toast: toastBox, flash: flashBox, status: h('p', { class: 'warnbox', role: 'status', hidden: true }) };
    if (tv && !cash) { root.replaceChildren(tvPage(), ref.toast, ref.flash); tick(); return fit(); }
    const tabs = cash ? [['who', tr`ผู้เล่น`], ['sum', tr`สรุป|งาน`], ['log', 'Log']] : [['who', tr`ผู้เล่น`], ['seat', tr`ที่นั่ง`], ['clock', tr`นาฬิกา`], ['sum', tr`รางวัล|แท็บ`], ['log', 'Log']];
    if (!tabs.some(x => x[0] === tab)) tab = 'who';
    const page = tab === 'log' ? logPage() : cash ? (tab === 'sum' ? cashSum() : cashWho()) : tab === 'clock' ? clockPage() : tab === 'seat' ? seatPage() : tab === 'sum' ? tourSum() : tourWho();
    root.replaceChildren(...[h('header', { class: 'lhead' }, btn('‹', () => leave(), 'small', { 'aria-label': tr`กลับหน้าแรก` }), h('h1', {}, s.cfg.name || (cash ? 'Cash' : 'Tournament'), ' ', h('i', { class: 'neon' }, 'LIVE!')), btn(tr`เมนู`, menu, 'small')),
      ref.status, !mine() && h('p', { class: 'hint' }, tr`ดูได้อย่างเดียว คนเปิดงานเป็นคนแก้`), s.done && h('div', { class: 'donebar' }, h('span', {}, tr`งานนี้จบแล้ว`), mine() && btn(tr`เปิดแก้ต่อ`, () => act(op('done', { v: false })), 'small')),
      seg(tr`หน้า`, 'live-tab', tabs, tab, v => { tab = v; render(); scrollTo(0, 0); }), h('div', { class: 'lbody' }, page), ref.toast, ref.flash].filter(Boolean));
    scrollTo(0, y); status(); tick(); fit();
  }
  // วัดกล่องนาฬิกาให้ CSS ใช้คิดขนาดเลข และย่อเลข blind ที่ยาวเกินช่อง (เลขหลักแสน หรือฟอนต์หลักโหลดไม่ขึ้น)
  function fit() {
    // รายชื่อบนจอ TV: คนน้อยรูปใหญ่ คนเยอะย่อจนเห็นครบ
    const who = root.querySelector('.tvwho:not(.one)'), over = e => e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1;
    if (who) for (const size of ['big', 'mid', 'row', 'least'].slice(who.children.length > 8 ? 1 : 0)) { who.dataset.size = size; if (!over(who)) break; }
    const box = root.querySelector('.clock');
    if (!box) return;
    const c = getComputedStyle(box), px = (...k) => k.reduce((n, x) => n + parseFloat(c[x]), 0);
    box.style.setProperty('--w', (box.clientWidth - px('paddingLeft', 'paddingRight')) / 100 + 'px');
    box.style.setProperty('--h', (box.clientHeight - px('paddingTop', 'paddingBottom')) / 100 + 'px');
    for (const b of root.querySelectorAll(':is(.two, .four) b')) {
      b.style.fontSize = '';
      const room = b.parentNode.clientWidth - 8, need = b.scrollWidth;
      if (need > room) b.style.fontSize = Math.floor(parseFloat(getComputedStyle(b).fontSize) * room / need) + 'px';
    }
  }
  addEventListener('resize', () => { if (id) { fit(); setTimeout(fit, 300); } }); // iPad หมุนจอแล้วขนาดนิ่งช้ากว่า event
  document.fonts?.ready.then(() => { if (id) fit(); });
  const stats = list => h('dl', { class: 'stats' }, list.filter(Boolean).map(([k, v, sub]) => h('div', {}, h('dt', {}, k), h('dd', {}, v, sub && h('small', {}, sub)))));

  // ---------- ผู้เล่น ----------

  function addPlayer() {
    const input = h('input', { maxlength: 24, autocomplete: 'off', placeholder: tr`ชื่อผู้เล่น` }), error = h('p', { class: 'error', role: 'alert' }), early = r.n > 0 && !r.list.some(x => x.bought && !x.pre), buy = h('input', { type: 'checkbox', role: 'switch', checked: !early }), quick = h('div', { class: 'quick' }), count = h('p', { class: 'hint' }), tour = doc.kind === 'tour', way = h('div', { class: 'stackv' });
    let how = 'buy', chose = early ? 'none' : 'buy'; // มีชื่ออยู่แล้วแต่ยังไม่มีใครซื้อ แปลว่ากำลังรวมรายชื่อก่อนวันงาน
    const taken = n => s.players.some(p => p.name.toLowerCase() === n.toLowerCase());
    const add = n => {
      n = n.replace(/\s+/g, ' ').trim(); error.textContent = '';
      if (!n) return;
      if (taken(n)) { error.textContent = tr`มีชื่อ ${n} อยู่แล้ว`; return; }
      const x = r.list.find(y => !y.id && y.name.toLowerCase() === n.toLowerCase()) || { id: null, name: n }, pre = known(x), p = x.id; // สมัครผ่านลิงก์ไว้แล้วก็ใช้คนเดิม
      act(...pre, ...((tour ? how === 'buy' : buy.checked) ? [buyOp(p)] : how === 'wait' ? [op('wait', { p })] : []));
      input.value = ''; draw();
    };
    let names = load('poker-live-names', []);
    const draw = () => {
      count.textContent = tr`ตอนนี้มี ${r.n} คน` + (r.full ? tr` ครบ ${r.max} แล้ว คนต่อไปเป็นสำรองจนกว่าจะซื้อเข้า` : r.max ? tr` รับ ${r.max}` : '');
      if (tour) { // เลือกให้เองหลังเพิ่มทุกคน: ที่เต็มหรือมีคนรออยู่ คนต่อไปเข้าคิว
        const shut = closed(); how = shut ? 'none' : t.free === 0 || t.queue.length ? 'wait' : chose;
        way.replaceChildren(h('p', { class: 'hint' }, shut ? closedText() : how === 'buy' ? tr`ซื้อ 1 buy-in ${baht(s.cfg.buyIn)} ได้ ${num(s.cfg.stack)} ชิป` : how === 'none' ? tr`ใส่ชื่อไว้ก่อน กดซื้อเข้าทีหลังได้` : t.free === 0 ? tr`โต๊ะเต็ม ${s.cfg.seats} ที่ คนต่อไปเข้าคิว` : tr`มีคนรอคิวอยู่ คนต่อไปเข้าคิว`),
          seg(tr`เพิ่มแล้วทำอะไรต่อ`, 'live-how', [['buy', tr`ซื้อเข้าเลย`], ['wait', tr`ต่อคิว|สั้น`], ['none', tr`แค่ใส่ชื่อ`]], how, v => { how = v; if (v !== 'wait') chose = v; }));
      }
      quick.replaceChildren(...names.filter(n => !taken(n)).map(n => btn(n, () => add(n), 'small')));
    };
    openDialog(h('h2', {}, tr`เพิ่มผู้เล่น`), count, h('form', { class: 'joinrow', onsubmit: e => { e.preventDefault(); add(input.value); input.focus(); } }, input, h('button', { class: 'btn primary' }, tr`เพิ่ม`)), error,
      tour ? way : h('label', { class: 'switch' }, h('span', {}, tr`ซื้อ 1 buy-in ให้เลย (${baht(buyOp('').baht)} ได้ ${num(buyOp('').chips)} ชิป)`), buy), h('h3', {}, tr`สมาชิกในกลุ่ม`), quick);
    draw(); input.focus();
    cloud.players().then(l => { names = l.map(p => p.name); keep('poker-live-names', names); draw(); }).catch(() => {});
  }
  const buyOp = (p, pre) => op('buy', doc.kind === 'cash' ? { p, baht: s.cfg.baht, chips: s.cfg.chips } : { p, baht: s.cfg.buyIn, chips: s.cfg.stack, ...(pre && { pre: true }) });
  // โอนก่อนเริ่มนาฬิกาเท่านั้นที่ได้ early bird ซื้อหน้างานไม่ได้
  const ahead = () => doc.kind === 'tour' && s.cfg.buyIn > 0 && !s.clock.begun && !s.done;
  const seatText = v => tr`โต๊ะ ${v[0]} ที่ ${v[1]}`, seatSub = x => sm && x.seat ? ' · ' + seatText(x.seat) : '';
  const meIn = () => r.list.find(y => y.pid === cloud.me.pid) || r.list.find(y => y.name.toLowerCase() === cloud.me.name.toLowerCase());
  const duePill = p => !p.cost ? null : p.due > 0
    ? (canEdit() ? btn(tr`ค้าง ${baht(p.due)}`, () => act(op('pay', { p: p.id, baht: p.due })), 'small due', { title: tr`กดเมื่อรับเงินแล้ว` }) : h('span', { class: 'pill due' }, tr`ค้าง ${baht(p.due)}`))
    : h('span', { class: 'pill' }, p.pass ? tr`จ่ายด้วยตั๋ว` : tr`จ่ายแล้ว`);
  const nameBtn = (p, sub) => h('button', { type: 'button', class: 'pname', onclick: () => p.id ? person(p.id) : applicant(p) }, h('b', {}, p.bird && bird(), p.name), h('small', {}, sub));
  const bird = () => h('span', { class: 'bird', role: 'img', 'aria-label': 'early bird' }, '🐤');
  const addBtn = () => canEdit() && btn(tr`+ เพิ่มผู้เล่น`, addPlayer, 'primary wide');
  const empty = text => h('p', { class: 'hint empty' }, text);

  // ---------- ประกาศและรายชื่อสมัคร ----------

  // ลิงก์กดได้ เลขยาว (เลขบัญชี พร้อมเพย์) แตะแล้วคัดลอกเฉพาะตัวเลข
  function noteBox() {
    if (!s.cfg.note) return null;
    const part = x => /^https?:/.test(x) ? h('a', { href: x, target: '_blank', rel: 'noopener noreferrer' }, x)
      : x.replace(/\D/g, '').length > 8 && /^[\d -]+$/.test(x) ? h('button', { type: 'button', class: 'copynum', title: tr`แตะเพื่อคัดลอก`, onclick: async () => { const n = x.replace(/\D/g, ''); try { await navigator.clipboard.writeText(n); toast(tr`คัดลอก ${n} แล้ว`); } catch { toast(n); } } }, x) : x;
    return h('section', { class: 'notice' }, h('h2', {}, tr`ประกาศ`), h('p', {}, s.cfg.note.split(/(https?:\/\/[^\s]+|\d[\d -]{7,}\d)/).map(part)));
  }
  // คนที่สมัครไว้แต่ยังไม่อยู่ใน log ต้องใส่ชื่อก่อนถึงจะจดอย่างอื่นได้
  const known = x => { if (x.id) return []; x.id = x.pid ? 'u' + x.pid : newId(); return [op('add', { p: x.id, name: x.name, ...(x.pid && { u: x.pid }) })]; };
  const flip = x => act(...known(x), op('bird', { p: x.id, v: !x.bird }));
  const signTime = at => new Date(at).toLocaleString(locale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const signSub = x => x.signed ? tr`สมัคร ${signTime(x.at)}` : mine() ? tr`คุณใส่ชื่อให้` : tr`เจ้าของงานใส่ชื่อให้`;
  async function busy(b, job) { b.disabled = true; try { await job(); return true; } catch (e) { toast(e.message); b.disabled = false; return false; } }
  const kick = (x, b) => busy(b, async () => { if (x.signed) { await cloud.unsignLive(id, x.pid); signs = signs.filter(y => y.pid !== x.pid); save(); } if (x.id) act(op('del', { p: x.id })); else { compute(); render(); } closeDialog(); });

  // คนที่เปิดลิงก์มา: สมัคร ดูลำดับ หรือถอนชื่อ
  function signBox() {
    if (mine() || s.done || gone) return null;
    const x = meIn(), box = (...kids) => h('section', { class: 'signbox' }, kids), sure = x?.pre && !s.clock.begun, where = sm && x?.seat && canSit(x, sm.who) && h('p', { class: 'big' }, tr`คุณนั่ง${seatText(x.seat)}`);
    if (x?.bought) return sure || where ? box(sure && h('b', {}, tr`รับเงินโอนแล้ว ที่ของคุณยืนยันแล้ว`), sure && x.bird && h('p', {}, bird(), s.cfg.birdStack > 0 ? tr`คุณได้ early bird แถม ${num(s.cfg.birdStack)} ชิป` : tr`คุณได้ early bird`), where) : null;
    if (!s.cfg.join || !signs) return where ? box(where) : null;
    const offer = ahead() && s.cfg.birdStack > 0 && h('p', {}, bird(), tr`โอนค่า buy-in ${baht(s.cfg.buyIn)} ก่อนเริ่มงาน ได้ early bird แถม ${num(s.cfg.birdStack)} ชิป จ่ายหน้างานไม่ได้สิทธิ์นี้`);
    if (x?.wait) return box(h('b', {}, tr`คุณอยู่ในคิวรอที่นั่ง`));
    if (x && !x.signed) return box(h('b', {}, tr`คุณมีชื่อแล้ว ลำดับที่ ${x.no}`), where, offer, h('p', {}, tr`เจ้าของงานใส่ชื่อให้ ถ้ามาไม่ได้ให้บอกเจ้าของงาน`));
    if (x) return box(h('b', {}, x.spare ? tr`คุณเป็นสำรองลำดับที่ ${x.spare}` : tr`คุณสมัครแล้ว ลำดับที่ ${x.no}`), where, offer, h('p', {}, x.spare ? tr`มีคนถอนชื่อเมื่อไร ลำดับเลื่อนขึ้นให้เอง` : tr`มาไม่ได้แล้วกดถอนชื่อ คนอื่นจะได้ที่แทน`), btn(tr`ถอนชื่อ`, askLeave, 'small'));
    if (doc.kind === 'tour' && closed()) return box(h('b', {}, closedText()));
    const b = btn(r.full ? tr`สมัครเป็นสำรอง` : tr`สมัครเข้างานนี้`, () => busy(b, async () => { await cloud.signLive(id); await readSigns(); }), 'primary wide');
    return box(r.full && h('p', {}, tr`ครบ ${r.max} คนแล้ว สมัครเป็นสำรองไว้ได้ มีคนถอนเมื่อไรเลื่อนขึ้นให้เอง`), !r.full && offer, b);
  }
  function askLeave() {
    const b = btn(tr`ถอนชื่อ`, () => busy(b, async () => { await cloud.unsignLive(id); await readSigns(); closeDialog(); }), 'wide danger');
    openDialog(h('h2', {}, tr`ถอนชื่อจากงานนี้ไหม`), h('p', {}, tr`สมัครใหม่ได้ แต่จะไปต่อท้ายคนอื่น`), b);
  }
  // ทุกคนที่มีชื่อแต่ยังไม่ได้ซื้อเข้า เรียงตามลำดับที่สมัคร
  function signList() {
    const l = r.list.filter(x => !x.bought && !x.wait), edit = canEdit(), ask = edit && s.cfg.join, tour = doc.kind === 'tour';
    if (!l.length && !ask && !(s.cfg.join && signs && !s.done && !r.n)) return null;
    return h('section', { class: 'queue' }, h('h2', {}, r.max ? tr`สมัครแล้ว ${r.n}/${r.max} คน` : tr`สมัครแล้ว ${r.n} คน`, h('small', {}, r.spares > 0 && tr` · สำรอง ${r.spares}`, l.length > 0 && l.length < r.n && tr` · ยังไม่ซื้อเข้า ${l.length}`)),
      ask && (signs === false ? h('p', { class: 'warnbox' }, tr`เพื่อนยังสมัครเองไม่ได้ ผู้ดูแลต้องวางกฎใหม่ใน Firebase ก่อน (ดู FIREBASE.md) ระหว่างนี้เพิ่มชื่อเองได้`) : btn(tr`ส่งลิงก์สมัคร`, share, 'wide')),
      edit && ahead() && l.length > 0 && h('p', { class: 'hint' }, tr`เงินโอนเข้าก่อนเริ่มงาน กด "โอนแล้ว" ได้ early bird คนจ่ายหน้างานกด Buy ไม่ได้ early bird`),
      rows(l.filter(x => !x.spare)), r.spares > 0 && h('h3', {}, tr`สำรอง`), rows(l.filter(x => x.spare)), !l.length && empty(tr`ยังไม่มีคนสมัคร`));
    function rows(list) { return list.length > 0 && h('ol', { class: 'people' }, list.map(x => h('li', {}, nameBtn(x, `${x.spare || x.no}. ${signSub(x)}${seatSub(x)}`),
        edit && h('div', { class: 'acts end' }, passBtn(x), ahead() ? !passFor(x) && btn('🐤 ' + tr`โอนแล้ว`, () => buyIn(x, true), 'small', { 'aria-label': tr`${x.name} โอนค่า buy-in แล้ว ได้ early bird` }) : tour && !s.cfg.buyIn && btn('🐤', () => flip(x), 'small birdbtn', { 'aria-pressed': String(x.bird), 'aria-label': tr`นก early bird ให้ ${x.name}`, title: 'Early bird' }), btn('+ Buy', () => buyIn(x), 'small'))))); }
  }
  const preBtn = x => ahead() && btn('🐤 ' + tr`โอนค่า buy-in แล้ว`, () => { closeDialog(); buyIn(x, true); }, 'primary wide');
  // แตะชื่อคนที่สมัครผ่านลิงก์และยังไม่ได้จดอะไร
  function applicant(x) {
    const drop = canEdit() && btn(tr`เอาชื่อออก`, () => kick(x, drop), 'wide danger');
    openDialog(h('h2', {}, x.name), h('p', {}, tr`สมัครผ่านลิงก์ ${signTime(x.at)}`), canEdit() && h('div', { class: 'stackv' }, preBtn(x), btn(tr`ซื้อเข้า`, () => { closeDialog(); buyIn(x); }, 'wide' + (ahead() ? '' : ' primary')), doc.kind === 'tour' && !s.cfg.buyIn && btn(tr`ให้นก early bird`, () => { closeDialog(); flip(x); }, 'wide'), drop));
  }

  function cashWho() {
    const row = p => h('li', { class: p.left ? 'left' : '' }, nameBtn(p, p.buys ? tr`${p.buys} buy · ${baht(p.cost)} · ${num(p.chips)} ชิป` : tr`ยังไม่ได้ซื้อ`), p.left ? h('span', { class: 'pill ' + (p.net < 0 ? 'bad' : 'good') }, signed(p.net)) : duePill(p),
      h('div', { class: 'acts' }, p.left && h('small', {}, tr`คืน ${num(p.out)} ชิป = ${baht(p.back)}`), canEdit() && btn(p.left ? tr`ซื้อใหม่` : '+ Buy', () => act(buyOp(p.id)), 'small'), canEdit() && p.playing && btn('Cash out', () => cashOut(p.id), 'small')));
    const inn = t.players.filter(p => p.buys);
    return [noteBox(), signBox(), payBox(), stats([[tr`เงินซื้อรวม`, baht(t.soldBaht)], [tr`ชิปที่ขายไป`, num(t.sold)], [tr`ควรอยู่บนโต๊ะ`, num(t.left), tr`ชิป|หน่วย`]]),
      h('p', { class: 'hint' }, tr`1 buy-in ${baht(s.cfg.baht)} ได้ ${num(s.cfg.chips)} ชิป`), addBtn(), signList(),
      inn.length ? h('ul', { class: 'people' }, inn.sort((a, b) => a.left - b.left).map(row)) : !r.n && !s.cfg.join && empty(tr`ยังไม่มีผู้เล่น`)].filter(Boolean);
  }

  // ---------- คิวของทัวร์ ----------

  const closed = () => lateClosed(s, cloud.now());
  // ตั๋วใช้ได้เมื่อต่อเน็ตอยู่เท่านั้น ใบเดียวจะได้ไม่ถูกใช้สองงาน
  async function readPasses() {
    const at = id; passAt = Date.now();
    const l = await cloud.passesFrom().catch(() => null);
    if (at !== id || !l || JSON.stringify(l) === JSON.stringify(passes)) return;
    passes = l; render();
  }
  const passFor = p => doc.kind === 'tour' && canEdit() && s.cfg.buyIn > 0 ? passOf(passes, p, cloud.now()) : null;
  async function sent() { await flush(); if (pending.length) throw new Error(tr`ต่อเน็ตไม่ได้ ใช้ตั๋วต้องต่อเน็ตก่อน`); }
  async function freePass(o, ops) {
    await sent();
    const back = ops.map(x => op('undo', { x: x.id }));
    await cloud.unusePass(o.pass, id, back[ops.indexOf(o)], { name: s.cfg.name, done: s.done });
    act(...back); readPasses();
  }
  function spend(p, x) {
    const over = x.value - s.cfg.buyIn, error = h('p', { class: 'error', role: 'alert' });
    const go = btn(tr`ใช้ตั๋วเข้างาน`, async () => {
      go.disabled = true; error.textContent = '';
      try {
        const first = known(p);
        if (first.length) act(...first);
        await sent();
        const o = { ...buyOp(p.id, ahead()), pass: x.id, tix: x.value };
        await cloud.usePass(x, id, o, { name: s.cfg.name, done: s.done });
        passes = passes.filter(y => y.id !== x.id); closeDialog(); act(o);
      } catch (e) { error.textContent = e.code === 'denied' ? tr`ใช้ตั๋วใบนี้ไม่ได้แล้ว อาจถูกโอนหรือใช้ไปก่อน` : e.message; go.disabled = false; readPasses(); }
    }, 'primary wide');
    openDialog(h('h2', {}, tr`ใช้ตั๋วของ ${p.name}`), h('p', {}, tr`ตั๋ว ${baht(x.value)} แทนค่า buy-in ${baht(s.cfg.buyIn)}`), over > 0 && h('p', { class: 'warnbox' }, tr`ตั๋วมากกว่าค่า buy-in ${baht(over)} ส่วนที่เกินไม่ทอน`), over < 0 && h('p', { class: 'warnbox' }, tr`ตั๋วไม่พอ ต้องเก็บเพิ่มอีก ${baht(-over)}`), error, go);
  }
  const passBtn = p => { const x = passFor(p); return x && btn(tr`ใช้ตั๋ว ${baht(x.value)}`, () => buyIn(p, false, () => spend(p, x)), 'small primary'); };
  const closedText = () => tr`ปิดรับแล้ว งานนี้รับถึงจบ level ${s.cfg.lateLv}`;
  // ซื้อเข้า: ถามก่อนถ้าปิดรับแล้วหรือที่นั่งเต็ม คนที่นั่งอยู่แล้วซื้อเพิ่มไม่กินที่
  function buyIn(p, pre, go = () => act(...known(p), buyOp(p.id, pre))) {
    const shut = doc.kind === 'tour' && closed();
    if (doc.kind === 'cash' || !shut && (p.alive || t.free !== 0)) return go();
    openDialog(h('h2', {}, shut ? tr`ปิดรับแล้ว` : tr`โต๊ะเต็ม ${s.cfg.seats} ที่`), h('p', {}, shut ? tr`งานนี้รับถึงจบ level ${s.cfg.lateLv} ถ้าตกลงกันแล้วหรือลืมจด ให้ ${p.name} ซื้อได้` : tr`ให้ ${p.name} ต่อคิวไว้ก่อน หรือซื้อเข้าเกินจำนวนที่นั่ง`),
      h('div', { class: 'stackv' }, !shut && !p.wait && btn(tr`ต่อคิว`, () => { closeDialog(); act(...known(p), op('wait', { p: p.id })); }, 'primary wide'), btn(tr`ซื้อเข้าเลย`, () => { closeDialog(); go(); }, 'wide')));
  }
  function queueBox() {
    const q = t.queue, shut = closed(), head = q[0], open = !shut && t.free !== 0;
    if (!q.length) return null;
    return h('section', { class: 'queue' }, h('h2', {}, tr`รอคิว ${q.length} คน`), shut && h('p', { class: 'hint' }, closedText()),
      canEdit() && open && h('div', { class: 'callup' }, h('p', {}, h('b', {}, t.free ? tr`ว่าง ${t.free} ที่` : tr`คนต่อไป`), t.players.some(p => p.bust) && h('small', {}, tr`ถามคนที่เพิ่งตกรอบก่อน ว่าจะซื้อใหม่ไหม`)), btn(tr`ให้ ${head.name} ซื้อเข้า`, () => buyIn(head), 'primary wide')),
      h('ol', { class: 'people' }, q.map((p, i) => h('li', {}, nameBtn(p, tr`คิวที่ ${i + 1} · รอตั้งแต่ ${new Date(p.waitAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`),
        canEdit() && h('div', { class: 'acts end' }, open && i > 0 && btn(tr`ซื้อเข้า`, () => buyIn(p), 'small'), btn(tr`ออกจากคิว|สั้น`, () => act(op('leave', { p: p.id })), 'small'))))));
  }

  function tourWho() {
    ref.closed = closed();
    const row = p => h('li', { class: p.bust ? 'left' : '' }, nameBtn(p, p.buys ? tr`${p.buys} buy · ${baht(p.cost)}` + (p.addons ? ' · add-on' : '') + (p.alive ? seatSub(p) : '') : tr`ยังไม่ได้ซื้อ`), p.bust || p.place ? h('span', { class: 'pill' + (p.prize ? ' good' : '') }, tr`ที่ ${p.place}|อันดับ`, p.prize ? ' · ' + baht(p.prize) : '') : duePill(p),
      canEdit() && h('div', { class: 'acts' }, p.bust > 0 && p.due > 0 && duePill(p), p.wait ? h('small', {}, tr`รอคิวที่ ${t.queue.indexOf(p) + 1}`) : !p.alive && passBtn(p), !p.wait && btn(p.bust ? tr`ซื้อใหม่` : '+ Buy', () => buyIn(p), 'small'), !p.alive && !p.wait && !ref.closed && (t.free === 0 || t.queue.length > 0) && btn(tr`ต่อคิว|สั้น`, () => act(op('wait', { p: p.id })), 'small'), s.cfg.addonCost > 0 && p.alive && btn('+ Add-on', () => act(op('addon', { p: p.id, baht: s.cfg.addonCost, chips: s.cfg.addonStack })), 'small'), p.alive && !t.over && btn(tr`ตกรอบ`, () => act(op('bust', { p: p.id })), 'small')));
    const order = t.players.filter(p => p.buys).sort((a, b) => (a.place || 0) - (b.place || 0));
    ref.mini = h('button', { type: 'button', class: 'mini-clock', onclick: () => { tab = 'clock'; render(); } });
    return [noteBox(), signBox(), payBox(), ref.mini, stats([[tr`เหลือ`, `${t.alive}/${t.n}`, tr`คน|หน่วย`], ['Buy-in', num(t.buys), t.addons ? `+${t.addons} add-on` : ''], [tr`กองรางวัล`, baht(t.pool)]]),
      h('p', { class: 'hint' }, [tr`1 buy-in ${baht(s.cfg.buyIn)} ได้ ${num(s.cfg.stack)} ชิป`, s.cfg.tables > 1 ? tr`${s.cfg.tables} โต๊ะ โต๊ะละ ${s.cfg.per} ที่นั่ง` : s.cfg.seats > 0 && tr`${s.cfg.seats} ที่นั่ง`, s.cfg.lateLv > 0 && (ref.closed ? tr`ปิดรับแล้ว` : tr`รับถึงจบ level ${s.cfg.lateLv}`), s.cfg.birdStack > 0 && (ahead() ? tr`โอนก่อนเริ่มงาน ได้ early bird แถม ${num(s.cfg.birdStack)} ชิป` : tr`early bird แถม ${num(s.cfg.birdStack)} ชิป`)].filter(Boolean).join(' · ')), addBtn(), queueBox(), signList(), t.over && h('p', { class: 'champ' }, tr`แชมป์: ${t.players.find(p => p.place === 1).name}`),
      order.length ? h('ul', { class: 'people' }, order.map(row)) : !r.n && !s.cfg.join && empty(tr`ยังไม่มีผู้เล่น`)].filter(Boolean);
  }

  // ---------- ที่นั่ง ----------

  // ที่ 1 อยู่ขวาบน นับตามเข็มนาฬิกา สองข้างเท่ากัน เศษไปอยู่ล่างและบน
  function tableMap(x, big) {
    const n = s.cfg.per, side = n % 2 ? (n - 1) / 2 : n < 6 ? n / 2 : n / 2 - 1, low = n % 2 || n > 5 ? 1 : 0, me = meIn();
    const sit = i => {
      const p = x.seats[i], cls = 'sit' + (!p ? ' free' : p.bought ? '' : ' unpaid') + (p && p === me ? ' mysit' : ''), kids = [h('i', {}, String(i + 1)), p && h('b', {}, p.name), p?.bird && bird()];
      return p && !big ? h('button', { type: 'button', class: cls, onclick: () => p.id ? person(p.id) : applicant(p) }, kids) : h('div', { class: cls }, kids);
    };
    const run = (from, to) => Array.from({ length: Math.max(0, to - from) }, (_, k) => sit(from + k));
    return h('section', { class: 'tmap', 'aria-label': tr`โต๊ะ ${x.no}` }, h('div', { class: 'tcol up' }, run(side + low, side * 2 + low)),
      h('div', { class: 'tcol' }, run(side * 2 + low, n), h('div', { class: 'tmid' }, h('h3', {}, tr`โต๊ะ ${x.no}`), h('small', {}, tr`${x.n} คน`), x.birds > 0 && h('small', {}, bird(), tr`${x.birds} คน`)), run(side, side + low)),
      h('div', { class: 'tcol' }, run(0, side)));
  }
  function seatPage() {
    const edit = canEdit();
    if (!sm) return [empty(edit ? tr`ยังไม่ได้สุ่มที่นั่ง สุ่มแล้วทุกคนที่มีลิงก์เห็นที่ของตัวเอง` : tr`เจ้าของงานยังไม่ได้สุ่มที่นั่ง`), edit && btn(tr`สุ่มที่นั่ง`, drawDialog, 'primary wide')];
    const me = meIn(), by = [...sm.tables].sort((a, b) => b.n - a.n), top = by[0], low = by.at(-1), full = sm.tables.every(x => x.n >= s.cfg.per), some = f => sm.tables.some(x => x.seats.some(p => p && f(p)));
    return [me && canSit(me, sm.who) && h('section', { class: 'signbox' }, h('b', {}, me.seat ? tr`คุณนั่ง${seatText(me.seat)}` : full ? tr`ที่นั่งเต็มแล้ว คุณยังไม่มีที่นั่ง` : tr`คุณยังไม่มีที่นั่ง ระบบจับให้เองเมื่อเจ้าของงานเปิดหน้านี้`)),
      edit && btn(tr`สุ่มใหม่ทั้งหมด`, drawDialog, 'wide'),
      edit && full && sm.need.length > 0 && h('p', { class: 'warnbox' }, tr`ที่นั่งเต็ม ยังไม่มีที่ ${sm.need.length} คน: ${sm.need.map(x => x.name).join(', ')} เพิ่มโต๊ะหรือที่นั่งได้ที่ เมนู → ตั้งค่างาน`),
      edit && top.n - low.n > 1 && h('p', { class: 'warnbox' }, tr`โต๊ะ ${top.no} มากกว่าโต๊ะ ${low.no} อยู่ ${top.n - low.n} คน แตะชื่อคนที่จะย้าย แล้วกดย้ายที่นั่ง`),
      h('div', { class: 'tmaps' }, sm.tables.map(x => tableMap(x))),
      h('p', { class: 'hint' }, [some(p => p.bird) && (s.cfg.birdStack > 0 ? tr`🐤 early bird ได้ชิปแถมคนละ ${num(s.cfg.birdStack)}` : '🐤 early bird'), some(p => !p.bought) && tr`เส้นประ = ยังไม่จ่าย`].filter(Boolean).join(' · '))];
  }
  function drawDialog() {
    const all = r.list.filter(x => canSit(x, 'all')), inn = all.filter(x => x.bought), tables = nIn(Math.min(MAX_TABLES, Math.max(1, s.cfg.tables, Math.ceil(all.length / s.cfg.per))), 1, MAX_TABLES), per = nIn(s.cfg.per, 2, 10), out = h('p', { class: 'big' }), warn = h('p', { class: 'error', role: 'alert' }), go = h('button', { class: 'btn primary wide' }, sm ? tr`สุ่มใหม่ทั้งหมด` : tr`สุ่มเลย`);
    let who = inn.length && inn.length < all.length && (sm?.who === 'in' || s.clock.begun) ? 'in' : 'all';
    const list = () => who === 'in' ? inn : all;
    const draw = () => {
      const n = list().length, a = Math.max(1, +tables.value || 1), room = a * (+per.value || 0), sit = Math.min(n, room), lo = Math.floor(sit / a), hi = Math.ceil(sit / a);
      out.textContent = !n ? tr`ยังไม่มีคนให้สุ่ม` : lo === hi ? tr`${n} คน โต๊ะละ ${lo} คน` : tr`${n} คน โต๊ะละ ${lo}-${hi} คน`;
      warn.textContent = n > room ? tr`ที่ไม่พอ ${n - room} คน เพิ่มโต๊ะหรือที่นั่งก่อน` : ''; go.disabled = !n;
    };
    for (const x of [tables, per]) x.addEventListener('input', draw);
    openDialog(h('h2', {}, tr`สุ่มโต๊ะและที่นั่ง`), sm && h('p', { class: 'warnbox' }, s.clock.begun ? tr`เกมเริ่มแล้ว ทุกคนต้องย้ายที่ใหม่หมด ถ้าย้ายแค่บางคน ให้แตะชื่อในผังแทน` : tr`ทุกคนได้ที่ใหม่ ที่นั่งเดิมถูกยกเลิก`),
      h('form', { class: 'stackv', onsubmit: e => {
        e.preventDefault();
        const l = list(), a = +tables.value, b = +per.value;
        closeDialog(); tab = 'seat';
        act(...cfgOps(cleanCfg('tour', { ...s.cfg, tables: a, per: b })), ...l.flatMap(known), op('draw', { who, v: drawSeats(l, a, b, dice) }));
      } }, h('div', { class: 'grid' }, field(tr`จำนวนโต๊ะ`, tables), field(tr`ที่นั่งต่อโต๊ะ`, per)),
      inn.length > 0 && inn.length < all.length && seg(tr`สุ่มให้ใคร`, 'live-draw', [['all', tr`ทุกคนที่สมัคร (${all.length})`], ['in', tr`คนที่ซื้อเข้าแล้ว (${inn.length})`]], who, v => { who = v; draw(); }), out, warn, go,
      h('p', { class: 'hint' }, tr`คนที่มาทีหลังได้ที่ว่างเอง ในโต๊ะที่คนน้อยกว่า`)));
    draw();
  }
  function moveSeat(pid) {
    const x = r.list.find(y => y.id === pid), open = sm.tables.map(y => ({ ...y, free: y.seats.flatMap((p, i) => p ? [] : [i + 1]) })).filter(y => y.free.length);
    openDialog(h('h2', {}, tr`ย้าย ${x.name}`), x.seat && h('p', {}, tr`ตอนนี้นั่ง${seatText(x.seat)}`), open.length ? h('p', { class: 'hint' }, tr`เลือกที่ว่าง`) : h('p', {}, tr`ไม่มีที่ว่าง เพิ่มโต๊ะหรือที่นั่งได้ที่ เมนู → ตั้งค่างาน`),
      ...open.flatMap(y => [h('h3', {}, tr`โต๊ะ ${y.no}`, h('small', {}, ' · ', tr`${y.n} คน`)), h('div', { class: 'quick' }, y.free.map(k => btn(String(k), () => { closeDialog(); act(op('seat', { p: pid, v: [y.no, k] })); }, 'small', { 'aria-label': seatText([y.no, k]) })))]));
  }

  function cashOut(pid) {
    const p = t.players.find(x => x.id === pid), rate = s.cfg.baht / s.cfg.chips, chips = nIn('', 0, 1e12), out = h('p', { class: 'big' }), last = t.playing === 1;
    const draw = () => { const v = Math.max(0, Math.round(+chips.value || 0)); out.textContent = chips.value === '' ? ' ' : tr`= ${baht(money(v * rate))} · ได้เสีย ${signed(money((p.out + v) * rate - p.cost))}`; };
    chips.addEventListener('input', draw); draw();
    openDialog(h('h2', {}, tr`${p.name} คืนชิป`), h('p', {}, tr`ซื้อไป ${baht(p.cost)} (${num(p.chips)} ชิป)`), h('form', { class: 'stackv', onsubmit: e => { e.preventDefault(); act(op('out', { p: pid, chips: Math.round(+chips.value) })); closeDialog(); } },
      field(tr`นับชิปได้`, chips), out, h('p', { class: 'hint' }, last ? tr`คนสุดท้ายแล้ว ถ้าชิปครบควรนับได้ ${num(t.left)}` : tr`บนโต๊ะรวมทุกคนควรมี ${num(t.left)} ชิป`), h('button', { class: 'btn primary wide' }, 'Cash out')));
    chips.focus();
  }

  // รายละเอียดผู้เล่นหนึ่งคน: ซื้อยอดอื่น รับเงิน เปลี่ยนชื่อ และประวัติเฉพาะคนนี้
  function person(pid) {
    const p = t.players.find(x => x.id === pid);
    if (!p) return closeDialog();
    const again = () => person(pid), cash = doc.kind === 'cash', edit = canEdit(), log = logNow().filter(o => o.p === pid || (o.t === 'undo' && s.byId[o.x]?.p === pid)).reverse();
    const amount = nIn('', 1, 1e7, { placeholder: String(cash ? s.cfg.baht : s.cfg.buyIn) }), hint = h('p', { class: 'hint' }), get = () => Math.round((+amount.value || 0) * s.cfg.chips / s.cfg.baht);
    const drop = !p.buys && !p.paid && !p.out && btn(tr`เอาออกจากรายชื่อ`, () => kick(r.list.find(x => x.id === pid) || { id: pid }, drop), 'wide danger');
    const name = h('input', { maxlength: 24, value: p.name, required: true, 'aria-label': tr`ชื่อผู้เล่น` }), error = h('p', { class: 'error', role: 'alert' });
    if (cash) { const draw = () => { hint.textContent = amount.value ? tr`ได้ ${num(get())} ชิป` : tr`ซื้อไม่เต็ม buy-in ใส่จำนวนเงินเองได้`; }; amount.addEventListener('input', draw); draw(); }
    openDialog(h('h2', {}, p.bird && bird(), p.name),
      h('ul', { class: 'sumlist' }, h('li', {}, tr`ซื้อ|รวม`, h('b', {}, `${p.buys} buy · ${baht(p.cost)}`)), cash && p.out > 0 && h('li', {}, tr`คืนชิป`, h('b', {}, baht(p.back))), !cash && p.prize > 0 && h('li', {}, tr`รางวัล`, h('b', {}, baht(p.prize))),
        !cash && sm && p.seat && !p.bust && h('li', {}, tr`ที่นั่ง|ของคนนี้`, h('b', {}, seatText(p.seat))), h('li', {}, tr`จ่ายแล้ว`, h('b', {}, baht(p.paid))), h('li', {}, settleWord(p.settle), h('b', {}, baht(Math.abs(p.settle))))),
      edit && h('div', { class: 'stackv' }, !p.buys && !p.wait && preBtn(p), p.due > 0 && btn(tr`รับเงินแล้ว ${baht(p.due)}`, () => { act(op('pay', { p: pid, baht: p.due })); again(); }, 'primary wide'), sm && !p.bust && (p.seat || p.buys > 0) && btn(tr`ย้ายที่นั่ง`, () => moveSeat(pid), 'wide'),
        cash && h('form', { class: 'joinrow', onsubmit: e => { e.preventDefault(); act(op('buy', { p: pid, baht: Math.round(+amount.value), chips: get() })); again(); } }, field(tr`ซื้อเพิ่ม (บาท)`, amount), h('button', { class: 'btn' }, tr`ซื้อ|ปุ่ม`)), cash && hint,
        h('form', { class: 'joinrow', onsubmit: e => {
          e.preventDefault(); const n = name.value.replace(/\s+/g, ' ').trim();
          if (s.players.some(x => x.id !== pid && x.name.toLowerCase() === n.toLowerCase())) { error.textContent = tr`มีชื่อ ${n} อยู่แล้ว`; return; }
          if (n && n !== p.name) act(op('name', { p: pid, name: n })); again();
        } }, field(tr`ชื่อผู้เล่น`, name), h('button', { class: 'btn' }, tr`เปลี่ยนชื่อ`)), error,
        !cash && btn(p.bird ? tr`เอานก early bird ออก` : tr`ให้นก early bird`, () => { flip(p); again(); }, 'wide'), drop),
      h('h3', {}, tr`ประวัติ`), h('ul', { class: 'llog' }, log.map(o => logRow(o, again))));
  }
  const settleWord = n => n < 0 ? tr`ต้องจ่าย` : n > 0 ? tr`รับจริง` : tr`ไม่มียอดค้าง`;
  const settleCell = n => h('td', { class: n < 0 ? 'neg' : n > 0 ? 'pos' : '' }, n ? h('small', {}, n < 0 ? tr`จ่าย|ช่อง` : tr`รับ|ช่อง`) : '', baht(Math.abs(n)));

  // ---------- สรุป cash ----------

  function cashSum() {
    const off = t.left, box = !t.players.some(p => p.buys) ? [tr`ยังไม่มีคนซื้อชิป`, ''] : t.counting ? [tr`ยังไม่ได้นับชิปอีก ${t.playing} คน`, tr`บนโต๊ะควรมี ${num(off)} ชิป (${baht(t.leftBaht)}) นับครบแล้วจะบอกว่าขาดหรือเกิน`]
      : !off ? [tr`ชิปตรงพอดี`, tr`เงินกับชิปลงตัว ไม่ขาดไม่เกิน`] : off > 0 ? [tr`ชิปขาด ${num(off)} (${baht(t.leftBaht)})`, tr`นับชิปได้น้อยกว่าที่ขายไป เงินในกองจะเหลือเกินมา ${baht(t.leftBaht)}`] : [tr`ชิปเกิน ${num(-off)} (${baht(-t.leftBaht)})`, tr`นับชิปได้มากกว่าที่ขายไป เงินในกองจะขาดไป ${baht(-t.leftBaht)}`];
    const state = t.counting || !t.sold ? '' : off ? ' bad' : ' good';
    return [h('div', { class: 'verdict' + state }, h('b', {}, box[0]), h('p', {}, box[1])),
      h('table', { class: 'ltable' }, h('thead', {}, h('tr', {}, ['', tr`ชิป|หัวตาราง`, tr`เงิน|หัวตาราง`].map(x => h('th', {}, x)))), h('tbody', {}, [[tr`ขายไป`, t.sold, t.soldBaht], [tr`คืนแล้ว`, t.counted, t.countedBaht], ['Rake', t.rakeChips, t.rake], [t.counting ? tr`ควรอยู่บนโต๊ะ` : tr`ส่วนต่าง`, off, t.leftBaht]].map(([a, b, c]) => h('tr', {}, h('td', {}, a), h('td', {}, num(b)), h('td', {}, baht(c)))))),
      canEdit() && btn(tr`+ หัก rake`, addRake, 'wide'),
      h('h2', {}, tr`แต่ละคน`), h('div', { class: 'scroll' }, h('table', { class: 'ltable' }, h('thead', {}, h('tr', {}, [tr`ชื่อ`, tr`ซื้อ|รวม`, tr`คืนชิป`, tr`ได้เสีย`, tr`จ่ายหรือรับ`].map(x => h('th', {}, x)))),
        h('tbody', {}, t.players.filter(p => p.buys).map(p => h('tr', {}, h('td', {}, p.name, h('small', {}, `${p.buys} buy`)), h('td', {}, baht(p.cost)), h('td', {}, p.playing ? '–' : baht(p.back)), h('td', {}, p.playing ? '–' : signed(p.net)), p.playing ? h('td', {}, '–') : settleCell(p.settle)))))),
      h('p', { class: 'hint' }, tr`"จ่ายหรือรับ" หักเงินที่จ่ายมาแล้วให้ จ่ายครบทุกคนแล้วเงินในกองเหลือ ${baht(t.counting ? s.rake : t.keep)}`)];
  }
  function addRake() {
    const v = nIn('', 1, 1e7), out = h('p', { class: 'hint' }), draw = () => { out.textContent = tr`= ${num(Math.round((+v.value || 0) * s.cfg.chips / s.cfg.baht))} ชิป`; };
    v.addEventListener('input', draw); draw();
    openDialog(h('h2', {}, tr`หัก rake`), h('p', {}, tr`ใส่ยอดที่หยิบออกจากโต๊ะจริง หลายรอบได้ ระบบบวกให้ ตอนนี้รวม ${baht(s.rake)}`), h('form', { class: 'stackv', onsubmit: e => { e.preventDefault(); act(op('rake', { baht: Math.round(+v.value) })); closeDialog(); } }, field(tr`จำนวนเงิน (บาท)`, v), out, h('button', { class: 'btn primary wide' }, tr`หัก rake`)));
    v.focus();
  }

  // ---------- รางวัลทัวร์ ----------

  const rakeText = () => s.cfg.rakeMode === 'pct' ? `Rake ${s.cfg.rakePct}%` : 'Rake';
  function tourSum() {
    const got = i => t.players.find(p => p.place === i + 1)?.name, wait = t.players.filter(p => p.alive && !p.place).length;
    return [stats([[tr`เก็บรวม`, baht(t.gross)], [rakeText(), baht(t.rake)], [tr`กองรางวัล`, baht(t.pool)]]),
      canEdit() && btn(tr`ตั้ง rake และการแบ่งรางวัล`, editPay, 'wide'),
      h('h2', {}, tr`ได้เงิน ${t.prizes.length} คน`, h('small', {}, s.cfg.payMode === 'auto' ? tr` ระบบแนะนำจาก ${t.n} คน` : tr` ตั้งเอง`)),
      h('ol', { class: 'prizes' }, t.prizes.map((x, i) => h('li', {}, h('span', {}, tr`ที่ ${i + 1}|อันดับ`), h('b', {}, got(i) || '–'), h('small', {}, t.pct[i] + '%'), h('strong', {}, baht(x))))),
      h('h2', {}, tr`จ่ายและรับจริง`), h('div', { class: 'scroll' }, h('table', { class: 'ltable' }, h('thead', {}, h('tr', {}, [tr`ชื่อ`, tr`ค่า buy`, tr`รางวัล`, tr`สุทธิ`, tr`จ่ายหรือรับ`].map(x => h('th', {}, x)))),
        h('tbody', {}, [...t.players].filter(p => p.buys).sort((a, b) => (a.place || 0) - (b.place || 0)).map(p => h('tr', {}, h('td', {}, p.name, h('small', {}, (p.place ? tr`ที่ ${p.place}|อันดับ` : tr`ยังเล่นอยู่`) + ` · ${p.buys} buy`)), h('td', {}, baht(p.cost)), h('td', {}, p.prize ? baht(p.prize) : '–'), h('td', {}, p.place ? signed(p.net) : '–'), settleCell(p.settle)))))),
      h('p', { class: 'hint' }, tr`"จ่ายหรือรับ" คือรางวัลลบค่า buy-in ที่ยังไม่ได้จ่าย` + (wait ? tr` คนที่ยังเล่นอยู่ยังไม่รวมรางวัล` : tr` จ่ายครบทุกคนแล้วเหลือ ${baht(money(t.gross - t.prizes.reduce((a, x) => a + x, 0)))} คือ rake`))];
  }

  function editPay() {
    const c = s.cfg, warn = h('p', { class: 'error', role: 'alert' }), show = h('div', {}), auto = suggestPay(t.n);
    let rakeMode = c.rakeMode, payMode = c.payMode, pct = [...(payMode === 'own' ? c.pct : auto)];
    const rp = nIn(c.rakePct, 0, 50, { step: .5, inputmode: 'decimal' }), rb = nIn(c.rakeBaht, 0, 1e7), pctBox = field(tr`หักกี่ %`, rp), bahtBox = field(tr`หักกี่บาท`, rb), itm = nIn(pct.length, 1, MAX_ITM), rows = h('div', { class: 'pcts' });
    const round = pick(c.round, ROUNDS.map(x => [x, x === 1 ? tr`ไม่ปัด` : tr`ลงตัวทีละ ${baht(x)}`])), own = h('div', { class: 'stackv' }, field(tr`กี่คนได้เงิน`, itm), rows, btn(tr`ใช้ % ที่แนะนำสำหรับจำนวนนี้`, () => { pct = [...payFor(pct.length)]; fill(); }, 'small'));
    const next = () => cleanCfg('tour', { ...c, rakeMode, rakePct: +rp.value, rakeBaht: +rb.value, payMode, pct: payMode === 'own' ? pct : c.pct, round: +round.value });
    const draw = () => {
      pctBox.hidden = rakeMode !== 'pct'; bahtBox.hidden = rakeMode !== 'baht'; own.hidden = payMode !== 'own';
      const total = pct.reduce((a, x) => a + x, 0), ok = payMode === 'auto' || pctOk(pct);
      warn.textContent = ok ? '' : tr`รวมได้ ${total}% ต้องรวมกันให้ได้ 100 และทุกช่องอย่างน้อย 1`;
      go.disabled = !ok;
      if (!ok) return;
      const r = tourTotals({ ...s, cfg: next() }), list = payMode === 'auto' ? auto : pct;
      show.replaceChildren(h('p', {}, tr`เก็บรวม ${baht(r.gross)} หัก rake ${baht(r.rake)} เหลือแบ่ง ${baht(r.pool)}`), h('ol', { class: 'prizes' }, splitPool(r.pool, list, Math.max(r.n, list.length), +round.value).map((x, i) => h('li', {}, h('span', {}, tr`ที่ ${i + 1}|อันดับ`), h('b'), h('small', {}, list[i] + '%'), h('strong', {}, baht(x))))));
    };
    const fill = () => { itm.value = pct.length; rows.replaceChildren(...pct.map((x, i) => h('label', {}, tr`ที่ ${i + 1}|อันดับ`, h('span', {}, nIn(x, 1, 100, { oninput: e => { pct[i] = Math.round(+e.target.value) || 0; draw(); } }), '%')))); draw(); };
    itm.addEventListener('change', () => { pct = [...payFor(+itm.value)]; fill(); });
    for (const x of [rp, rb, round]) x.addEventListener('input', () => draw());
    const go = h('button', { class: 'btn primary wide' }, tr`บันทึก`);
    openDialog(h('h2', {}, tr`Rake และรางวัล`), h('form', { class: 'stackv', onsubmit: e => { e.preventDefault(); saveCfg(next()); closeDialog(); } },
      h('h3', {}, tr`หัก rake จากกองก่อนแบ่ง`), seg('Rake', 'live-rake', [['off', tr`ไม่หัก`], ['pct', '%'], ['baht', tr`จำนวนเงิน`]], rakeMode, v => { rakeMode = v; draw(); }), pctBox, bahtBox,
      h('h3', {}, tr`แบ่งรางวัล`), seg(tr`แบ่งรางวัล`, 'live-pay', [['auto', tr`ระบบแนะนำ`], ['own', tr`ตั้งเอง`]], payMode, v => { payMode = v; draw(); }),
      payMode !== undefined && h('p', { class: 'hint' }, tr`ตอนนี้ ${t.n} คน แนะนำให้ ${auto.length} คนได้เงิน แบ่ง ${auto.join('/')} เปลี่ยนเองตามจำนวนคน`), own, field(tr`ปัดเงินรางวัล (เศษให้ที่ 1)`, round), warn, show, go));
    fill();
  }
  // บันทึกเฉพาะค่าที่เปลี่ยน เพื่อให้ log อ่านง่าย
  function cfgOps(next) {
    const set = Object.fromEntries(Object.entries(next).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(s.cfg[k])));
    return Object.keys(set).length ? [op('cfg', { set })] : [];
  }
  function saveCfg(next) { const l = cfgOps(next); if (l.length) act(...l); }

  // ---------- นาฬิกา ----------

  const clk = (what, v) => act(op('clk', { do: what, ...(v != null && { v }) }));
  const blindText = x => x ? `${short(x.s)}/${short(x.b)}` : '–';
  function controls(c) {
    if (!canEdit()) return null;
    return h('div', { class: 'ctl' }, btn('‹ Level', () => clk('jump', clockAt(s, cloud.now()).i - 1), 'small', { disabled: c.i === 0, 'aria-label': tr`ย้อนไป level ก่อน` }), btn(tr`−1 นาที`, () => clk('time', -60000), 'small'),
      btn(c.on ? tr`หยุดเวลา` : c.begun ? tr`เดินต่อ` : tr`เริ่มนาฬิกา`, () => clk(clockAt(s, cloud.now()).on ? 'stop' : 'go'), 'small go' + (c.on ? '' : ' primary')), btn(tr`+1 นาที`, () => clk('time', 60000), 'small'), btn('Level ›', () => clk('jump', clockAt(s, cloud.now()).i + 1), 'small', { disabled: c.last, 'aria-label': tr`ข้ามไป level ถัดไป` }));
  }
  function clockMain() {
    const c = clockAt(s, cloud.now()), next = c.rest ? c.next : s.cfg.levels[c.i + 1];
    ref.i = c.i; ref.on = c.on;
    const ante = x => x && !x.r && x.a ? `Ante ${short(x.a)}` : '\u00a0';
    return h('div', { class: 'main' }, h('div', { class: 'clock' }, ref.level = h('p', { class: 'lv' }), ref.time = h('div', { class: 'time', role: 'timer' }), ref.bar = h('div', { class: 'ticks' }), ref.note = h('p', { class: 'note' })), controls(c),
      h('div', { class: 'two' }, h('div', {}, h('small', {}, c.rest ? tr`กลับมาเล่นที่` : 'Blinds'), h('b', {}, blindText(c.blind)), h('small', {}, ante(c.blind))), h('div', {}, h('small', {}, tr`ถัดไป`), h('b', {}, c.rest ? blindText(s.cfg.levels.slice(c.i + 1).filter(x => !x.r)[1]) : next?.r ? tr`พักเบรก` : blindText(next)), h('small', {}, next?.r ? tr`${next.m} นาที` : ante(next)))),
      h('div', { class: 'four' }, [[tr`ลงแข่ง`, num(t.n)], [tr`เหลือ`, num(t.alive)], [tr`ชิปทั้งหมด`, t.chips < 1e6 ? num(t.chips) : short(t.chips)], [tr`ชิปเฉลี่ย`, num(t.avg), c.blind && t.avg ? `${num(Math.round(t.avg / c.blind.b))} BB` : '']].map(([k, v, sub]) => h('div', {}, h('small', {}, k), h('b', {}, v), sub && h('small', {}, sub)))));
  }
  function structTable(from = 0, big = num) {
    const c = clockAt(s, cloud.now());
    let n = 0;
    const rows = s.cfg.levels.map((x, i) => { const no = x.r ? '' : ++n; return i < from ? null : h('tr', { class: i === c.i ? 'now' : i < c.i ? 'past' : '' }, x.r ? [h('td', { colspan: 4 }, tr`พักเบรก`), h('td', {}, String(x.m))] : [no, big(x.s), big(x.b), x.a ? big(x.a) : '–', x.m].map(v => h('td', {}, String(v)))); });
    return h('table', { class: 'ltable struct' }, h('thead', {}, h('tr', {}, ['Lv', 'Small', 'Big', 'Ante', tr`นาที`].map(x => h('th', {}, x)))), h('tbody', {}, rows.filter(Boolean)));
  }
  function soundRow() {
    return h('div', { class: 'soundrow' }, h('label', { class: 'switch' }, h('span', {}, tr`เสียงเตือน blind ในเครื่องนี้`), h('input', { type: 'checkbox', role: 'switch', checked: prefs.sound && prefs.sBlind, onchange: e => { if (e.target.checked) setPref('sound', true); setPref('sBlind', e.target.checked); if (e.target.checked) play('blindup'); } })),
      h('div', { class: 'acts' }, btn(tr`ลองเสียงก่อนขึ้น`, () => play('blindsoon'), 'small'), btn(tr`ลองเสียงตอนขึ้น`, () => play('blindup'), 'small')));
  }
  function clockPage() {
    return [clockMain(), h('div', { class: 'grid' }, btn(tr`เปิดจอ TV / iPad`, () => goTv(true), 'primary'), canEdit() && btn(tr`แก้ตาราง blind`, editLevels)), soundRow(), structTable()];
  }
  function goTv(on) {
    tv = on; history.replaceState(null, '', location.pathname + location.search + (on ? '#tv-' : '#live-') + id);
    if (on) document.documentElement.requestFullscreen?.().catch(() => {}); else if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    if (!on) tab = 'clock';
    render();
  }
  function tvPage() {
    const c = clockAt(s, cloud.now()), q = closed() ? [] : t.queue;
    ref.closed = closed();
    // สุ่มที่นั่งแล้วแต่ยังไม่เริ่ม จอโชว์ผังให้ทุกคนหาที่ของตัวเอง พอเริ่มนาฬิกาก็กลับเป็นนาฬิกาเอง
    if (side && (sideAt !== c.begun || (side === 'seat' && !sm))) side = '';
    const now = side || (sm && !c.begun ? 'seat' : 'prize'), n = sm?.tables.length, sides = [['prize', tr`รางวัล|แท็บ`], ['who', tr`ผู้เล่น`], ...(sm ? [['seat', tr`ที่นั่ง`]] : [])], choose = seg(tr`หน้า`, 'tv-side', sides, now, v => { side = v; sideAt = c.begun; render(); });
    // แถบเดียวล่างจอ: ไม่แย่งที่รางวัล ชื่อที่เกินความกว้างถูกย่อ จำนวนทั้งหมดอยู่หน้าแถบ
    const line = q.length > 0 && h('section', { class: 'tvq' }, h('h2', {}, tr`รอคิว ${q.length} คน`), h('ol', {}, q.map((p, i) => h('li', {}, `${i + 1}. ${p.name}`))), s.cfg.lateLv > 0 && h('small', {}, tr`รับถึงจบ level ${s.cfg.lateLv}`));
    const lost = t.players.filter(p => p.bust && !p.prize).sort((a, b) => a.place - b.place).slice(0, 8);
    const won = no => { const p = t.players.find(x => x.place === no); return p ? [pic(p), p.name] : []; };
    const prize = () => [h('h2', {}, tr`กองรางวัล ${baht(t.pool)}`), h('ol', { class: 'prizes' }, t.prizes.map((x, i) => h('li', {}, h('span', {}, tr`ที่ ${i + 1}|อันดับ`), h('b', {}, ...won(i + 1)), h('strong', {}, baht(x))))), lost.length > 0 && t.prizes.length < 8 && h('h2', {}, tr`ตกรอบล่าสุด`), lost.length > 0 && t.prizes.length < 8 && h('ul', { class: 'tvwho one fade' }, lost.map(p => h('li', {}, pic(p), h('b', {}, p.name), h('small', {}, tr`ที่ ${p.place}|อันดับ`))))].filter(Boolean);
    const who = () => [h('h2', {}, tr`เหลือ ${t.alive} คน`), h('ul', { class: 'tvwho' }, [...t.players].filter(p => p.buys).sort((a, b) => (a.bust ? 1 : 0) - (b.bust ? 1 : 0) || (a.place || 0) - (b.place || 0)).map(p => h('li', { class: p.bust ? 'left' : '' }, pic(p), h('b', {}, p.bird && bird(), p.name), h('small', { class: p.place || p.buys > 1 ? '' : 'once' }, p.place ? tr`ที่ ${p.place}|อันดับ` : `${p.buys} buy`))))];
    ref.sound = btn(tr`แตะเพื่อเปิดเสียง`, () => { setPref('sound', true); setPref('sBlind', true); setTimeout(() => play('blindup'), 80); }, 'small primary');
    const head = h('header', {}, h('h1', {}, s.cfg.name || 'The Final Table', ' ', h('i', { class: 'neon' }, 'LIVE!')), h('div', { class: 'acts' }, ref.sound, document.fullscreenEnabled && !document.fullscreenElement && btn(tr`เต็มจอ`, () => document.documentElement.requestFullscreen().catch(() => {}), 'small'), btn(tr`ออกจากจอ TV`, () => goTv(false), 'small')));
    if (now === 'seat') {
      Object.assign(ref, { i: c.i, on: c.on, live: true, mini: h('div', { class: 'mini-clock' }) });
      return h('div', { class: 'tvgrid tvseats' }, head, h('div', { class: 'tmaps', style: { '--cols': n < 2 ? 1 : n < 5 ? 2 : n < 7 ? 3 : 4 }, 'data-n': n < 3 ? n : n < 5 ? 4 : 9 }, sm.tables.map(x => tableMap(x, true))),
        h('aside', { class: 'right' }, choose, ref.mini, controls(c), s.cfg.birdStack > 0 && h('p', {}, tr`🐤 early bird ได้ชิปแถมคนละ ${num(s.cfg.birdStack)}`), ...prize()), line);
    }
    return h('div', { class: 'tvgrid' }, head,
      h('aside', { class: 'left' }, h('h2', {}, tr`ตาราง blind`), h('div', { class: 'fade' }, structTable(Math.max(0, c.i - 1), short))), clockMain(),
      h('aside', { class: 'right' }, choose, ...(now === 'prize' ? prize() : who())), line);
  }
  document.addEventListener('fullscreenchange', () => { if (id && tv) render(); });

  function flash(big, small) { flashEnd = Date.now() + 7000; ref.flash?.replaceChildren(h('b', {}, big), h('span', {}, small)); if (ref.flash) ref.flash.hidden = false; }
  function tick() {
    if (!id || !doc) return;
    if (ref.toast && !ref.toast.hidden && Date.now() > toastEnd) ref.toast.hidden = true;
    if (doc.kind !== 'tour') return;
    const c = clockAt(s, cloud.now());
    if ((ref.time || ref.live) && (c.i !== ref.i || c.on !== ref.on)) return render();
    if (ref.closed !== undefined && ref.closed !== closed()) return render(); // ปิดรับพอดี: ปุ่มและคิวต้องเปลี่ยน
    const text = mmss(c.left), title = c.rest ? tr`พักเบรก` : `Level ${c.no}`, paused = c.begun && !c.on, soon = c.on && !c.last && s.cfg.warn && c.left <= s.cfg.warn * 1000;
    if (ref.mini) ref.mini.replaceChildren(h('span', {}, title), h('b', {}, text), h('span', {}, blindText(c.blind)), paused || !c.begun ? h('small', {}, paused ? tr`หยุดอยู่` : tr`ยังไม่เริ่ม`) : '');
    if (ref.time) {
      if (ref.time.dataset.t !== text) { ref.time.dataset.t = text; ref.time.replaceChildren(...[...text].map(x => h('span', { class: x === ':' ? 'c' : '' }, x))); }
      ref.time.className = 'time' + (text.length > 5 ? ' long' : '') + (soon ? ' soon' : '') + (c.on ? '' : ' off');
      ref.level.textContent = title + (paused ? ' · ' + tr`หยุดอยู่` : c.begun ? '' : ' · ' + tr`ยังไม่เริ่ม`);
      ref.bar.style.setProperty('--done', Math.min(1, 1 - c.left / c.len));
      const m = c.breakIn == null ? 0 : Math.ceil(c.breakIn / 60000);
      ref.note.textContent = c.last && !c.left ? tr`level สุดท้าย เล่นต่อจนจบ` : c.rest ? tr`กลับมาเล่นเมื่อหมดเวลา` : c.breakIn == null ? tr`ไม่มีพักเบรกแล้ว` : tr`พักเบรกในอีก ${m} นาที`;
    }
    if (ref.sound) ref.sound.hidden = audioOn() && prefs.sound && prefs.sBlind;
    // เตือนครั้งเดียวก่อนขึ้น และอีกครั้งตอนขึ้น เฉพาะตอนเวลาเดินผ่านจริง ไม่ใช่ตอนกดข้าม
    const once = kind => { const k = kind + c.i, t0 = performance.now(), fresh = !(t0 - rang[k] < 20000); rang[k] = t0; return fresh; }; // เวลาที่ปรับตามเซิร์ฟเวอร์ถอยหลังนิดเดียวต้องไม่ทำให้ดังซ้ำ
    const loud = tv || mine() || tab === 'clock', next = s.cfg.levels[c.i + 1], limit = s.cfg.warn * 1000;
    if (prev?.on && c.on && loud) {
      if (c.i === prev.i && limit && next && prev.left > limit && c.left <= limit && prev.left - c.left < 5000 && once('soon')) { play('blindsoon'); flash(c.rest ? tr`ใกล้กลับมาเล่น` : next.r ? tr`ใกล้พักเบรก` : tr`Blind ใกล้ขึ้น`, tr`อีก ${limit < 60000 ? tr`${s.cfg.warn} วินาที` : tr`${s.cfg.warn / 60} นาที`}` + (next.r ? '' : ` → ${blindText(next)}`)); }
      if (c.i === prev.i + 1 && prev.left < 5000 && c.len - c.left < 5000 && once('up')) { play('blindup'); flash(c.rest ? tr`พักเบรก` : `Level ${c.no}`, c.rest ? tr`${c.row.m} นาที` : `Blinds ${blindText(c.blind)}` + (c.blind.a ? ` · Ante ${num(c.blind.a)}` : '')); }
    }
    prev = { i: c.i, left: c.left, on: c.on };
    if (ref.flash && !ref.flash.hidden && Date.now() > flashEnd) ref.flash.hidden = true;
  }
  setInterval(() => {
    if (!id) return;
    tick();
    const wait = tv ? 5000 : mine() ? 15000 : 30000;
    if (document.visibilityState === 'visible' && Date.now() - readAt > wait && !gone) { pull(); if (pending.length) flush(); }
    if (doc && !tv && !gone && s.qr && qr?.v !== s.qr && (qrTry !== s.qr || Date.now() - qrAt > 3e4)) readQr();
    if (!tv && doc?.kind === 'tour' && canEdit() && document.visibilityState === 'visible' && Date.now() - passAt > 60000) readPasses(); // มีคนเพิ่งโอนตั๋วให้กันก่อนวันงาน
    if (tv && doc?.kind === 'tour' && (!faceAt || document.visibilityState === 'visible' && !s.done && Date.now() - faceAt > 3e5)) readFaces();
    // รายชื่อสมัคร: คนเปิดงานเห็นคนใหม่ใน 1 นาที คนอื่น 2 นาที เริ่มเล่นแล้วคนอื่นไม่ต้องอ่านซ้ำ
    if (doc && !gone && stale || doc && s.cfg.join && !s.done && (!tv || s.draw) && !gone && (!signAt || document.visibilityState === 'visible' && Date.now() - signAt > (signs === false ? 3e5 : mine() && !tv ? 6e4 : s.clock?.begun ? Infinity : 12e4))) readSigns();
  }, 200);

  // แก้ตาราง: level ที่ผ่านแล้วและที่กำลังเล่นแก้ไม่ได้
  function editLevels() {
    const c = clockAt(s, cloud.now()), lock = c.begun ? c.i + 1 : 0, body = h('tbody'), error = h('p', { class: 'error', role: 'alert' });
    let list = s.cfg.levels.map(x => ({ ...x }));
    const read = v => { const m = v.replace(/[,\s]/g, '').match(/^(\d+(?:\.\d+)?)([km]?)$/i); return m ? Math.round(m[1] * ({ k: 1e3, m: 1e6 }[m[2].toLowerCase()] || 1)) : NaN; };
    // ช่องแคบ จึงย่อเป็น 80K ตอนไม่ได้แก้ แตะแล้วเห็นเลขเต็ม พิมพ์ 80k ก็ได้
    const cell = (x, k, label, min) => h('td', {}, h('input', { type: 'text', inputmode: 'numeric', maxlength: 11, value: short(x[k]), 'aria-label': label, onfocus: e => { e.target.value = x[k]; e.target.select(); }, onblur: e => { e.target.value = short(x[k]); }, onchange: e => { const old = x[k], v = read(e.target.value); x[k] = Number.isNaN(v) ? old : Math.min(k === 'm' ? 240 : 1e9, Math.max(min, v)); if (k === 's' && x.b === old * 2) { if (x.a === x.b) x.a = x.s * 2; x.b = x.s * 2; } draw(); } }));
    const draw = () => {
      let n = 0;
      body.replaceChildren(...list.map((x, i) => { const no = x.r ? '' : ++n; return i < lock ? h('tr', { class: 'past' }, x.r ? [h('td', { colspan: 4 }, tr`พักเบรก`), h('td', {}, String(x.m)), h('td')] : [no, num(x.s), num(x.b), x.a ? num(x.a) : '–', x.m, ''].map(v => h('td', {}, String(v))))
        : h('tr', {}, x.r ? h('td', { colspan: 4 }, tr`พักเบรก`) : [h('td', {}, String(no)), cell(x, 's', `Small blind level ${no}`, 1), cell(x, 'b', `Big blind level ${no}`, 1), cell(x, 'a', `Ante level ${no}`, 0)], cell(x, 'm', tr`นาที`, 1), h('td', {}, btn('✕', () => { list.splice(i, 1); draw(); }, 'small', { 'aria-label': tr`ลบแถวนี้`, disabled: list.filter(y => !y.r).length < 2 && !x.r }))); }));
      more.disabled = rest.disabled = list.length >= MAX_ROWS;
    };
    const more = btn(tr`+ level`, () => { const x = list.findLast(y => !y.r); list.push({ s: x.s * 2, b: x.b * 2, a: x.a * 2, m: x.m }); draw(); }, 'small'), rest = btn(tr`+ พักเบรก`, () => { list.push({ r: true, m: 10 }); draw(); }, 'small');
    const warn = pick(s.cfg.warn, WARNS.map(x => [x, !x ? tr`ไม่เตือน` : x < 60 ? tr`${x} วินาที` : tr`${x / 60} นาที`])), plan = !lock && planFields(() => { list = plan.read(); draw(); });
    openDialog(h('h2', {}, tr`ตาราง blind`), h('form', { class: 'stackv', onsubmit: e => {
      e.preventDefault();
      const at = list.findIndex((x, i) => i >= lock && !x.r && x.s > x.b);
      if (at >= 0) { error.textContent = tr`${`level ${list.slice(0, at + 1).filter(x => !x.r).length}`}: small blind มากกว่า big blind`; return; }
      saveCfg(cleanCfg('tour', { ...s.cfg, levels: list, warn: +warn.value })); closeDialog();
    } }, field(tr`เตือนก่อน blind ขึ้น`, warn), plan && h('details', {}, h('summary', {}, tr`สร้างจากชุดสำเร็จ`), plan.els), lock > 0 && h('p', { class: 'hint' }, tr`level ที่ผ่านแล้วและที่กำลังเล่นอยู่แก้ไม่ได้`),
    h('div', { class: 'scroll' }, h('table', { class: 'ltable edit' }, h('thead', {}, h('tr', {}, ['Lv', 'Small', 'Big', 'Ante', tr`นาที`, ''].map(x => h('th', {}, x)))), body)), h('div', { class: 'presets' }, more, rest), error, h('button', { class: 'btn primary wide' }, tr`บันทึก`)));
    draw();
  }

  // ---------- log และเมนู ----------

  function logPage() {
    const list = logNow().reverse();
    return [h('p', { class: 'hint' }, tr`ทุกการกดถูกบันทึกพร้อมชื่อคนกดและเวลา แก้หรือลบไม่ได้ กดผิดให้กดย้อนกลับ ระบบจะเก็บทั้งสองรายการไว้`), h('ul', { class: 'llog' }, list.map(o => logRow(o)))];
  }

  function editMain() {
    const cash = doc.kind === 'cash', name = h('input', { maxlength: 40, value: s.cfg.name }), about = aboutFields(s.cfg, s.qr && (qr?.v === s.qr ? qr.img : true)), f = cash ? cashFields(s.cfg, s.players.some(p => p.chips)) : tourFields(s.cfg), error = h('p', { class: 'error', role: 'alert' }), go = h('button', { class: 'btn primary wide' }, tr`บันทึก`);
    const send = async e => {
      e.preventDefault(); error.textContent = '';
      const at = id;
      let img, o;
      go.disabled = true;
      try { // รูปต้องถึงระบบก่อน เพื่อนถึงจะโหลดได้ ออฟไลน์จึงยังบันทึกไม่ได้
        img = await about.qr();
        if (at !== id) return;
        if (img !== undefined) await cloud.saveQr(id, img, o = op('qr', { v: img && newId() }), { name: s.cfg.name, done: s.done });
      } catch (err) { error.textContent = tr`บันทึกรูป QR ไม่ได้: ${err.message}`; go.disabled = false; return; }
      if (at !== id) return;
      if (o) {
        if (img) holdQr(o.v, img); else { qr = null; keep(QR, null); }
      }
      const l = [...cfgOps(cleanCfg(doc.kind, { ...s.cfg, ...about.read(), ...f.read(), name: name.value })), ...(o ? [o] : [])];
      if (l.length) act(...l);
      closeDialog();
    };
    openDialog(h('h2', {}, tr`ตั้งค่างาน`), h('form', { class: 'stackv', onsubmit: send }, field(tr`ชื่องาน`, name), about.els, f.els.filter(Boolean),
      !cash && h('p', { class: 'hint' }, tr`ราคาใหม่ใช้กับการซื้อครั้งต่อไป รายการที่จดไปแล้วไม่เปลี่ยน`), error, go));
  }
  function share() {
    const at = location.origin + location.pathname, row = (title, hint, url) => { const input = h('input', { readonly: true, value: url, 'aria-label': title, onfocus: () => input.select() }), b = btn(tr`คัดลอก`, async () => { try { await navigator.clipboard.writeText(url); b.textContent = tr`คัดลอกแล้ว`; } catch { input.select(); } }); return [h('h3', {}, title), h('p', { class: 'hint' }, hint), h('div', { class: 'joinrow' }, input, b)]; };
    openDialog(h('h2', {}, tr`แชร์ลิงก์`), ...row(s.cfg.join && !s.done ? tr`ลิงก์สมัครและดูงาน` : tr`ลิงก์ให้เพื่อนดู`, s.cfg.join && !s.done ? tr`เพื่อนเข้าสู่ระบบแล้วกดสมัครเองได้ คนที่ไม่มีบัญชีให้คุณเพิ่มชื่อเอง ใช้ลิงก์เดียวกันดูงานตอนแข่ง` : tr`เพื่อนต้องเข้าสู่ระบบก่อน ดูได้อย่างเดียว ข้อมูลอัปเดตเองทุกครึ่งนาที`, `${at}?${outside}=1#live-${id}`), ...(doc.kind === 'tour' ? row(tr`ลิงก์จอ TV / iPad`, tr`เปิดในเครื่องที่ต่อจอ แล้วสั่งนาฬิกาจากมือถือของคนเปิดงานได้ ตามกันภายในราว 5 วินาที`, at + '#tv-' + id) : []));
  }
  function menu() {
    openDialog(h('h2', {}, tr`เมนู`), h('div', { class: 'stackv' }, btn(tr`แชร์ลิงก์`, share, 'wide'), doc.kind === 'tour' && btn(tr`เปิดจอ TV / iPad`, () => { closeDialog(); goTv(true); }, 'wide'),
      canEdit() && btn(tr`ตั้งค่างาน`, editMain, 'wide'), canEdit() && doc.kind === 'tour' && btn(tr`Rake และรางวัล`, editPay, 'wide'), canEdit() && doc.kind === 'tour' && btn(tr`ตาราง blind`, editLevels, 'wide'), btn(tr`ตั้งค่าเสียง หน้าจอ และธีมโต๊ะ`, settings, 'wide'),
      canEdit() && btn(tr`จบงาน`, () => { closeDialog(); act(...(s.clock?.on ? [op('clk', { do: 'stop' })] : []), op('done', { v: true })); }, 'wide apart'),
      mine() && btn(tr`ลบงานนี้ถาวร`, askDrop, 'wide danger')));
  }
  function askDrop() {
    const error = h('p', { class: 'error', role: 'alert' }), go = btn(tr`ลบถาวร`, async () => {
      go.disabled = true;
      try { await cloud.dropLive(id); keep(SAVE + id, null); if (load(QR, null)?.id === id) keep(QR, null); const l = load(LIST, null); if (l) keep(LIST, { ...l, list: l.list.filter(x => x.id !== id) }); closeDialog(); leave(); } catch (e) { error.textContent = e.message; go.disabled = false; }
    }, 'wide danger');
    openDialog(h('h2', {}, tr`ลบงานนี้ถาวรไหม`), h('p', {}, tr`ยอดเงิน รายชื่อ และ log ทั้งหมดของงานนี้จะหายจากระบบ กู้คืนไม่ได้`), error, go);
  }

  return { drawHome, open, close, redraw: () => { if (id) { compute(); render(); } }, get on() { return !!id; } };
}

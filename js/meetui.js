// นัดวันเล่น: รายการบนหน้าแรก ฟอร์มตั้งนัด และหน้าของนัดที่เพื่อนเปิดจากลิงก์มากดว่ามาหรือไม่มา
import * as cloud from './cloud.js';
import { cleanMeet, tally, canAnswer, coming, goodTime, nextEvening, icsOf, googleOf, REMIND, AFTER, MAX_TITLE, MAX_PLACE, MAX_NOTE, MAX_WANT } from './meet.js';
import { isFinalMeet } from './final.js';
import { tr, locale } from './lang.js';

const PHONE = /Android|iPhone|iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const ANDROID = /Android/.test(navigator.userAgent);
const LIST_GAP = 30000, PAGE_GAP = 30000;

// onRoom(m) = เจ้าของนัดจะเปิดห้องหรือเปิดงาน, onJoin(code) = เข้าห้องออนไลน์ของนัด
export function meetUI({ h, root, openDialog, closeDialog, goHome, outside, onRoom, onJoin }) {
  const btn = (text, onclick, cls = '', more = {}) => h('button', { type: 'button', class: 'btn ' + cls, onclick, ...more }, text);
  const field = (label, input) => h('label', { class: 'field' }, label, input);
  const timeText = at => new Date(at).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
  const dayText = (at, long) => {
    const d = new Date(at), x = new Date();
    if (!long && d.toDateString() === x.toDateString()) return tr`วันนี้`;
    x.setDate(x.getDate() + 1);
    if (!long && d.toDateString() === x.toDateString()) return tr`พรุ่งนี้|นัด`;
    return d.toLocaleDateString(locale(), long ? { weekday: 'long', day: 'numeric', month: 'long' } : { weekday: 'short', day: 'numeric', month: 'short' });
  };
  const when = (at, long) => tr`${dayText(at, long)} ${timeText(at)} น.`;
  const kindText = m => m.kind === 'onsite' ? 'Onsite' : tr`ออนไลน์`;
  const nameOf = m => m.title || (m.kind === 'onsite' ? tr`เล่นไพ่ Onsite` : tr`เล่นไพ่ออนไลน์`);
  const countText = (m, t) => m.want ? t.short ? tr`มา ${t.yes.length}/${m.want} ขาดอีก ${t.short}` : tr`มา ${t.yes.length} คน ครบแล้ว` : tr`มา ${t.yes.length} คน`;

  // ---------- หน้าแรก ----------

  let list = [], owner = null, listAt = 0, asking = false, locked = false; // locked = ฐานข้อมูลยังไม่เปิดส่วนนี้
  const box = h('div', {});
  function drawList() {
    const l = coming(list, Date.now());
    box.hidden = locked;
    box.replaceChildren(l.length ? h('section', { class: 'sheet' }, h('h2', {}, tr`นัดเล่น`), h('div', { class: 'stackv' }, l.map(m => {
      if (isFinalMeet(m.id)) return h('a', { class: 'liveitem meetitem', href: '#season-final' }, h('div', {}, h('b', {}, nameOf(m)), h('small', {}, when(m.at))), h('span', {}, tr`ดูผู้เข้าชิง`));
      const t = tally(m, cloud.me?.pid);
      return h('a', { class: 'liveitem meetitem' + (t.mine ? '' : ' unanswered'), href: '#meet-' + m.id }, h('div', {}, h('b', {}, nameOf(m)), h('small', {}, `${when(m.at)} · ${kindText(m)}`), h('small', {}, countText(m, t))),
        h('span', {}, t.mine === 'yes' ? tr`คุณมา` : t.mine === 'no' ? tr`คุณไม่มา` : tr`ยังไม่ตอบ`));
    })), btn(tr`นัดวันเล่น`, () => form(), 'wide')) : btn(tr`นัดวันเล่น`, () => form(), 'wide'));
  }
  async function loadList(gap) {
    if (!cloud.me || asking || Date.now() - listAt < gap) return;
    const who = cloud.me.pid;
    asking = true; listAt = Date.now();
    try {
      const l = await cloud.meets(Date.now() - AFTER);
      if (cloud.me?.pid === who) { list = l; locked = false; }
    } catch (e) { if (e.code === 'denied') locked = true; else if (!e.code) console.error(e); } finally { asking = false; }
    drawList();
  }
  function card() {
    if (owner !== cloud.me?.pid) { owner = cloud.me?.pid; list = []; listAt = 0; locked = false; }
    drawList(); loadList(LIST_GAP);
    return box;
  }

  // ---------- ตั้งนัดและแก้นัด ----------

  function form(m = null) {
    let kind = m?.kind || 'online';
    const local = t => new Date(t - new Date(t).getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    const title = h('input', { maxlength: MAX_TITLE, value: m?.title || '', placeholder: tr`เช่น วันเสาร์บ้านต้น` }), at = h('input', { type: 'datetime-local', required: true, value: local(m?.at || nextEvening(Date.now())) });
    const place = h('input', { maxlength: MAX_PLACE, value: m?.place || '' }), want = h('input', { type: 'number', inputmode: 'numeric', min: 0, max: MAX_WANT, required: true, value: m?.want || 0 });
    const note = h('textarea', { rows: 3, maxlength: MAX_NOTE, placeholder: tr`เช่น buy-in 500 เล่นถึงเที่ยงคืน` });
    note.value = m?.note || '';
    const where = field(tr`สถานที่`, place), error = h('p', { class: 'error', role: 'alert' }), go = h('button', { class: 'btn primary wide' }, m ? tr`บันทึก` : tr`ตั้งนัด`);
    const show = k => { kind = k; where.hidden = k !== 'onsite'; };
    const mode = (k, name, text) => h('label', {}, h('input', { type: 'radio', name: 'meet-kind', checked: kind === k, onchange: () => show(k) }), h('span', {}, h('b', {}, name), text));
    show(kind);
    openDialog(h('form', { class: 'stackv meetform', onsubmit: async e => {
      e.preventDefault();
      const data = cleanMeet({ kind, title: title.value, at: +new Date(at.value), place: place.value, want: want.value, note: note.value });
      if (data.at !== m?.at && !goodTime(data.at, Date.now())) return void (error.textContent = tr`เลือกเวลาที่ยังมาไม่ถึง ล่วงหน้าได้ไม่เกิน 180 วัน`);
      error.textContent = ''; go.disabled = true;
      try {
        if (m) { await cloud.editMeet(m.id, data); closeDialog(); listAt = 0; if (id === m.id) await pull(); }
        else { const next = await cloud.newMeet(data); listAt = 0; cloud.used('meet'); closeDialog(); location.hash = '#meet-' + next; }
      } catch (err) { error.textContent = err.code === 'denied' ? tr`ฐานข้อมูลยังไม่ได้เปิดส่วนนัดเล่น ผู้ดูแลต้องวางกฎใหม่ใน Firebase ก่อน (ดู FIREBASE.md)` : err.message; }
      go.disabled = false;
    } }, h('h2', {}, m ? tr`แก้นัด` : tr`นัดวันเล่น`),
    h('fieldset', { class: 'modes' }, h('legend', { class: 'sr' }, tr`เล่นแบบไหน`), mode('online', 'Online', tr`เล่นในเว็บ`), mode('onsite', 'Onsite', tr`เจอกันเล่นไพ่จริง`)),
    field(tr`ชื่อนัด (ไม่ใส่ก็ได้)`, title), field(tr`วันและเวลา`, at), where, field(tr`อยากได้กี่คน (0 = ไม่ตั้ง)`, want), field(tr`รายละเอียด (ไม่ใส่ก็ได้)`, note),
    h('p', { class: 'hint' }, m ? tr`คำตอบเดิมของเพื่อนยังอยู่ ถ้าเปลี่ยนวันหรือเวลา แชร์ลิงก์บอกเพื่อนอีกครั้งด้วย` : tr`สมาชิกทุกคนในกลุ่มเห็นนัดนี้ที่หน้าแรก และเราถูกนับว่ามาให้เลย`), error, go));
  }

  // ---------- หน้าของนัด ----------

  let id = null, doc = null, members = null, trouble = '', busy = false, readAt = 0, turn = 0;
  const linkOf = () => `${location.origin}${location.pathname}?${outside}=1#meet-${id}`;
  // ข้อความที่ส่งไปกับลิงก์ อ่านในแชตแล้วรู้เรื่องโดยไม่ต้องเปิดเว็บ
  const shareText = () => [`♠️ ${nameOf(doc)}`, `📅 ${when(doc.at, true)}`, `📍 ${doc.place || kindText(doc)}`, tr`มาหรือไม่มา กดตอบในลิงก์นี้`].join('\n');

  function shareBox() {
    const url = linkOf(), input = h('input', { readonly: true, value: url, 'aria-label': tr`ลิงก์ของนัดนี้`, onfocus: () => input.select() });
    const copy = btn(tr`คัดลอกข้อความและลิงก์`, async () => { try { await navigator.clipboard.writeText(shareText() + '\n' + url); copy.textContent = tr`คัดลอกแล้ว`; } catch { input.select(); } }, 'wide' + (PHONE ? '' : ' primary'));
    openDialog(h('h2', {}, tr`แชร์นัด`), h('p', { class: 'hint' }, tr`เพื่อนกดลิงก์ เข้าสู่ระบบ แล้วกดว่ามาหรือไม่มา`),
      PHONE && h('a', { class: 'btn primary wide linkbtn', href: 'https://line.me/R/share?text=' + encodeURIComponent(shareText() + '\n' + url), target: '_blank', rel: 'noopener' }, tr`แชร์เข้า LINE`),
      copy, navigator.share && btn(tr`แชร์ไปแอปอื่น`, () => navigator.share({ title: nameOf(doc), text: shareText(), url }).catch(() => {}), 'wide'), input);
  }

  function calendar() {
    const x = { id, at: doc.at, title: nameOf(doc), place: doc.place || kindText(doc), text: [doc.note, linkOf()].filter(Boolean).join('\n\n'), now: Date.now() };
    const file = URL.createObjectURL(new Blob([icsOf(x)], { type: 'text/calendar;charset=utf-8' }));
    const ics = h('a', { class: 'btn wide linkbtn' + (ANDROID ? '' : ' primary'), href: file, download: 'poker.ics' }, tr`ปฏิทินของเครื่อง`), google = h('a', { class: 'btn wide linkbtn' + (ANDROID ? ' primary' : ''), href: googleOf(x), target: '_blank', rel: 'noopener' }, 'Google Calendar');
    openDialog(h('h2', {}, tr`เพิ่มลงปฏิทิน`), h('p', { class: 'hint' }, tr`ปฏิทินของเครื่องตั้งให้เตือนก่อน ${REMIND} ชั่วโมง ส่วน Google เตือนตามที่ตั้งไว้ในแอปนั้น`), ...(ANDROID ? [google, ics] : [ics, google]),
      h('p', { class: 'hint' }, tr`ถ้านัดเปลี่ยนเวลาหรือยกเลิก ปฏิทินไม่เปลี่ยนตาม ต้องแก้เอง`));
  }

  async function answer(v) {
    if (busy) return;
    const at = id;
    busy = true; trouble = ''; draw();
    try { await cloud.answerMeet(id, v); listAt = 0; cloud.used('meet'); if (at === id) { busy = false; await pull(); } } catch (e) { if (at === id) trouble = e.code === 'denied' ? tr`ตอบไม่ได้แล้ว นัดนี้อาจถูกยกเลิกหรือผ่านไปแล้ว` : e.message; } finally { busy = false; if (at === id) draw(); }
  }
  async function setOff(off) {
    try { await cloud.editMeet(id, { off }); listAt = 0; closeDialog(); await pull(); } catch (e) { openDialog(h('p', { class: 'error' }, e.message)); }
  }
  const askOff = () => openDialog(h('h2', {}, tr`ยกเลิกนัดนี้ไหม`), h('p', {}, tr`เพื่อนที่เปิดลิงก์จะเห็นว่ายกเลิกแล้ว เปิดกลับมาใหม่ได้`), btn(tr`ยกเลิกนัด`, () => setOff(true), 'primary wide'));

  const names = (title, l) => l.length > 0 && h('section', {}, h('h3', {}, tr`${title} ${l.length} คน`), h('ul', { class: 'meetnames' }, l.map(x => h('li', { class: x.id === cloud.me?.pid ? 'me' : '' }, x.name))));
  const rich = text => text.split(/(https?:\/\/[^\s]+)/).map(x => /^https?:/.test(x) ? h('a', { href: x, target: '_blank', rel: 'noopener noreferrer' }, x) : x);

  function draw() {
    if (!id) return;
    const head = h('header', { class: 'lhead' }, btn(tr`กลับ`, () => { close(); goHome(); }, 'small'), h('h1', {}, doc ? nameOf(doc) : tr`นัดเล่น`), doc && !doc.off && btn(tr`แชร์`, shareBox, 'small'));
    if (!doc) return root.replaceChildren(head, h('p', { class: 'loading', role: 'status' }, trouble || tr`กำลังโหลด…`));
    document.title = `${nameOf(doc)} · The Final Table`;
    const m = doc, t = tally(m, cloud.me?.pid), own = m.pid === cloud.me?.pid, open = canAnswer(m, Date.now()), focus = root.contains(document.activeElement) && document.activeElement.dataset.k;
    const pick = (v, text) => btn(text, () => answer(v), 'pick ' + v, { 'aria-pressed': String(t.mine === v), disabled: busy, 'data-k': v });
    const people = l => l.map(x => ({ id: x.pid, name: x.name })), silent = own && members ? members.filter(p => !m.list?.[p.id]) : [];
    root.replaceChildren(head, h('div', { class: 'lbody' }, ...[
      m.off && h('p', { class: 'warnbox', role: 'status' }, h('b', {}, tr`นัดนี้ยกเลิกแล้ว`)),
      h('div', { class: 'meetwhen' }, h('b', {}, dayText(m.at, true)), h('b', {}, tr`${timeText(m.at)} น.`), h('span', {}, [kindText(m), m.place].filter(Boolean).join(' · ')), h('small', {}, tr`นัดโดย ${m.by}`)),
      m.note && h('p', { class: 'meetnote' }, rich(m.note)),
      open && h('div', { class: 'meetpick', role: 'group', 'aria-label': tr`มาหรือไม่มา` }, pick('yes', tr`มา`), pick('no', tr`ไม่มา`)),
      open && t.mine !== 'no' && Date.now() < m.at && btn(tr`เพิ่มลงปฏิทิน`, calendar, 'wide'),
      trouble && h('p', { class: 'error', role: 'alert' }, trouble),
      !m.off && !open && h('p', { class: 'hint' }, tr`นัดนี้ผ่านไปแล้ว`),
      open && m.kind === 'online' && m.room && btn(tr`เข้าห้อง ${m.room}`, () => onJoin(m.room), 'primary wide'),
      open && m.kind === 'onsite' && m.live && h('a', { class: 'btn primary wide linkbtn', href: '#live-' + m.live }, tr`ไปที่งาน Onsite`),
      m.want > 0 && h('p', { class: 'meetcount' }, countText(m, t)),
      names(tr`มา`, people(t.yes)), names(tr`ไม่มา`, people(t.no)), names(tr`ยังไม่ตอบ`, silent),
      own && h('div', { class: 'stackv' }, ...[
        open && (m.kind === 'online' ? btn(m.room ? tr`เปิดห้องใหม่ให้นัดนี้` : tr`เปิดห้องของนัดนี้`, () => onRoom(m, t.yes), 'wide') : !m.live && btn(tr`เปิดงาน Onsite ของนัดนี้`, () => onRoom(m, t.yes), 'wide')),
        open && !(m.kind === 'online' ? m.room : m.live) && h('p', { class: 'hint' }, m.kind === 'online' ? tr`พอเปิดห้องแล้ว ปุ่มเข้าห้องจะขึ้นในหน้านี้ เพื่อนใช้ลิงก์เดิมได้เลย` : tr`ชื่อคนที่กดมาจะไปอยู่ในงานให้เลย และเพื่อนเข้างานจากลิงก์เดิมได้`),
        h('div', { class: 'acts' }, ...(m.off ? [canAnswer({ ...m, off: false }, Date.now()) && btn(tr`เปิดนัดกลับมา`, () => setOff(false))] : open ? [btn(tr`แก้นัด`, () => form(m)), btn(tr`ยกเลิกนัด`, askOff)] : []).filter(Boolean))].filter(Boolean)),
    ].filter(Boolean)));
    if (focus) root.querySelector(`[data-k="${focus}"]`)?.focus({ preventScroll: true });
  }

  async function pull() {
    const at = id, no = ++turn;
    readAt = Date.now();
    try {
      const d = await cloud.readMeet(at);
      if (at !== id || no !== turn) return;
      doc = d; trouble = '';
    } catch (e) {
      if (at !== id || no !== turn) return;
      if (e.code === 'missing' || !doc) trouble = e.code === 'missing' ? tr`ไม่เจอนัดนี้ ลิงก์อาจคัดลอกมาไม่ครบ` : e.message;
    }
    if (!busy) draw();
  }
  function open(next) {
    if (id === next) return;
    close();
    id = next; root.hidden = false; draw(); scrollTo(0, 0);
    pull().then(async () => {
      if (id !== next || doc?.pid !== cloud.me?.pid) return;
      const l = await cloud.players().catch(() => null); // เจ้าของนัดเห็นว่าใครยังไม่ตอบ
      if (id === next && l) { members = l; draw(); }
    });
  }
  function close() { id = doc = members = null; trouble = ''; busy = false; root.hidden = true; root.replaceChildren(); }
  setInterval(() => {
    if (document.hidden) return;
    if (id && !busy && Date.now() - readAt >= PAGE_GAP) pull();
    else if (!id && box.isConnected && box.getClientRects().length) loadList(120000);
  }, 5000);
  document.addEventListener('visibilitychange', () => { if (document.hidden) return; if (id && !busy) pull(); else if (!id && box.isConnected) loadList(5000); });

  return { get on() { return !!id; }, open, close, card, when, nameOf };
}

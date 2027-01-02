// หน้าจอ Season: การ์ดบนหน้าแรก ตารางคะแนนของเดือน Grand Final, Hall of Fame และตู้ถ้วยของแต่ละคน
// ทุกอย่างคิดจากใบผลเกมที่เซิร์ฟเวอร์เก็บ (final.js) ไม่มีใครกรอกผลเองได้
import * as cloud from './cloud.js';
import { tr, locale } from './lang.js';
import { FINAL, PAY_TABLE, payoutFor, monthAt, monthSpan } from './engine.js';
import { SEASON } from './rank.js';
import { KOS, QUIZ_DAYS } from './badges.js';
import { goodTime, canAnswer } from './meet.js';
import { saveActs } from './picture.js';
import { FIRST_MONTH, GAME_FIELDS, byPoints, cabinet, feeNote, feeOf, finalMeet, finalMonth, finalNight, finalists, finalsOf, holders, moveMonth, stackOf, standings } from './final.js';

const PHONE = /Android|iPhone|iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const KEY = 'poker-season' + (new URLSearchParams(location.search).get('p') || '');
const FRESH = 60000, HOME_GAP = 10 * 60000, MAX_FEE = 100000;
const fmt = n => n.toLocaleString('en-US'), baht = n => '\u0e3f' + fmt(n);
const mid = key => new Date(monthSpan(key).from + 15 * 864e5); // กลางเดือน อยู่เดือนเดียวกันทุกเขตเวลา
export const monthName = key => mid(key).toLocaleDateString(locale(), { month: 'long', year: 'numeric' });
const yearName = key => new Intl.DateTimeFormat(locale(), { year: 'numeric' }).formatToParts(mid(key)).find(x => x.type === 'year').value;
// มงกุฎบนรูปโปรไฟล์ แสงวิ่งผ่านและมีประกายสามจุด place = 1 ทอง 2 เงิน 3 ทองแดง
export const crown = (h, tap, place = 1) => h(tap ? 'button' : 'span', { ...(tap || { 'aria-hidden': 'true' }), class: `crown c${place}` + (tap ? ' peeks' : ''), style: { '--t': -(Date.now() % 3200) + 'ms' } }, // วาดโต๊ะใหม่ประกายไม่เริ่มใหม่
  h('img', { src: `trophy/crown${place > 1 ? place : ''}.webp`, alt: '' }), h('i'), h('u'), h('u'), h('u'));
const PLACE = ['แชมป์', 'รองแชมป์', 'อันดับ 3'], CUPS = ['gold', 'silver', 'bronze'];

// onOpen(เดือน, ค่าเข้า) = เปิดห้อง Grand Final คืนรหัสห้อง, onJoin(รหัส) = เข้าห้อง
export function seasonUI({ h, root, openDialog, closeDialog, goHome, outside, onJoin, onOpen, canOpen, okFace, initial }) {
  const btn = (text, onclick, cls = '', more = {}) => h('button', { type: 'button', class: 'btn ' + cls, onclick, ...more }, text);
  const go = (hash, text, cls = 'wide') => h('a', { class: 'btn linkbtn ' + cls, href: hash }, text);
  const cup = (kind, px, none) => h('img', { class: 'trophy' + (none ? ' none' : ''), src: `trophy/${kind}.webp`, alt: '', style: { height: px + 'px' } });
  const when = at => tr`${new Date(at).toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long' })} ${new Date(at).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })} น.`;
  const hint = text => h('p', { class: 'hint' }, text);
  const sheet = (...kids) => h('section', { class: 'sheet' }, ...kids);
  const split = (...kids) => h('div', { class: 'split' }, ...kids);
  const stats = list => h('div', { class: 'stats' }, list.map(([label, value]) => h('div', {}, h('small', {}, label), h('b', {}, value))));

  // ---------- ข้อมูล ----------

  const cache = new Map();
  function cached(key, load, gap = FRESH) {
    const c = cache.get(key);
    if (c && Date.now() - c.at < gap) return c.value;
    const value = load();
    cache.set(key, { at: Date.now(), value });
    value.catch(() => cache.delete(key));
    return value;
  }
  const monthRows = month => { const { from, to } = monthSpan(month); return cached('month ' + month, async () => standings(await cloud.gamesBetween(from, to, GAME_FIELDS), month)); };
  // แชมป์ทุกเดือน ใหม่สุดก่อน เดือนแรกที่ยังไม่มีคืนชิงใช้ตารางคะแนน
  const allFinals = () => cached('finals', async () => {
    const { from, to } = monthSpan(FIRST_MONTH), [games, first] = await Promise.all([cloud.finals(GAME_FIELDS), cached('first', () => cloud.gamesBetween(from, to, GAME_FIELDS), Infinity)]);
    return [...finalsOf(games), byPoints(first, FIRST_MONTH)].filter(x => x.podium.length);
  });
  const wears = (finals, pid) => holders(finals, Date.now())?.podium.find(p => p.place <= 3 && p.pid === pid)?.place || 0; // มงกุฎที่ครองอยู่ตอนนี้ 1 ทอง 2 เงิน 3 ทองแดง
  const readMeet = month => cloud.readMeet(finalMeet(month)).catch(e => { if (e.code === 'missing') return null; throw e; });

  let people = new Map(); // pid → { name, face, i }
  const loadPeople = () => cached('people', async () => { people = new Map((await cloud.roster()).map((p, i) => [p.id, { name: p.name, face: p.face, i }])); }, HOME_GAP);
  const nameOf = x => people.get(x.pid)?.name || x.name || '?';
  const face = (x, px, place) => { const p = people.get(x.pid) || x; return h('span', { class: 'avatar' + (place ? ' gold g' + place : ''), style: { '--f': px + 'px' } }, p.face && okFace(p.face) ? h('img', { class: 'face', src: p.face, alt: '' }) : initial(nameOf(x), p.i ?? 0), place > 0 && crown(h, null, place)); };

  // ---------- หน้าแรก ----------

  const box = h('div', { class: 'seasoncards' });
  let homeAt = 0, homeOf = null, home = null;
  const load = () => { try { const x = JSON.parse(localStorage.getItem(KEY)); return x?.pid === cloud.me?.pid && x.month === monthAt(Date.now()) ? x : null; } catch { return null; } };
  const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(home)); } catch { /* โหมดส่วนตัว */ } };
  function gap(rows, i) {
    const x = rows[i], at = k => rows[k]?.pts ?? 0;
    if (i >= FINAL.seats) return [tr`ตามที่ ${FINAL.seats} อยู่`, fmt(at(FINAL.seats - 1) - x.pts)];
    return i ? [tr`ตามที่ 1 อยู่`, fmt(at(0) - x.pts)] : [tr`นำที่ 2 อยู่`, fmt(x.pts - at(1))];
  }
  function drawHome() {
    if (!home) return box.replaceChildren();
    const { rows, champ, next } = home, i = rows.findIndex(x => x.pid === cloud.me?.pid), days = Math.ceil((monthSpan(home.month).to - Date.now()) / 864e5);
    box.replaceChildren(...[
      next && h('a', { class: 'sheet champnow', href: '#season-final' }, cup('gold', 64), h('div', {}, h('small', {}, tr`Grand Final ของ ${monthName(next.month)}`), h('b', {}, when(next.at)), h('small', {}, tr`ดูผู้เข้าชิงและกดว่ามาไหม`))),
      sheet(split(h('div', {}, h('small', {}, 'Season'), h('h2', {}, monthName(home.month))), h('div', { class: 'right' }, h('small', {}, tr`เหลือ`), h('h2', {}, tr`${days} วัน`))),
        i < 0 ? hint(tr`คุณยังไม่มีคะแนนเดือนนี้ เล่นทัวร์ที่มีตั้งแต่ ${SEASON.field} คนก็เริ่มนับ`) : stats([[tr`อันดับของคุณ`, rows[i].place], [tr`คะแนน`, fmt(rows[i].pts)], gap(rows, i)]),
        h('div', { class: 'two' }, go('#season', tr`ตารางคะแนน`, ''), go('#player-' + cloud.me.pid, tr`ตู้ถ้วยของฉัน`, ''))),
      champ && h('a', { class: 'sheet champnow', href: '#season-hall' }, cup('gold', 78), h('div', {}, h('small', {}, tr`แชมป์ปัจจุบัน`), h('b', { class: 'name' }, champ.name), h('small', {}, monthName(champ.month))), face(champ, 52, 1)),
    ].filter(Boolean));
  }
  async function loadHome() {
    const pid = cloud.me?.pid, now = Date.now(), month = monthAt(now);
    if (!pid || now - homeAt < HOME_GAP) return;
    homeAt = now;
    try {
      const [rows, finals] = await Promise.all([monthRows(month), allFinals()]), x = holders(finals, now), first = x?.podium[0], due = finalMonth(finals, now);
      const [who, meet] = await Promise.all([first && cloud.member(first.pid).catch(() => null), due !== month && readMeet(due).catch(() => null)]);
      if (cloud.me?.pid !== pid) return;
      home = { pid, at: now, month, rows: rows.map(({ pid, pts, place }) => ({ pid, pts, place })), next: due !== month && { month: due, at: meet?.at || finalNight(due) },
        champ: first && { pid: first.pid, month: x.month, name: who?.name || first.name, face: who?.face || '', i: Math.max(0, rows.findIndex(r => r.pid === first.pid)) } };
      keep(); drawHome();
    } catch (e) { homeAt = now - HOME_GAP + FRESH; if (!e.code) console.error(e); } // หน้าแรกใช้ได้โดยไม่มีการ์ดนี้ อีกหนึ่งนาทีค่อยลองใหม่
  }
  function card() {
    if (homeOf !== cloud.me?.pid) { homeOf = cloud.me?.pid; home = load(); homeAt = home?.at || 0; cache.clear(); }
    drawHome(); loadHome();
    return box;
  }

  // ---------- ตารางคะแนน ----------

  const player = (x, sub, mine) => h('a', { class: 'who', href: '#player-' + x.pid }, h('b', {}, nameOf(x), mine && ' ' + tr`(คุณ)`), h('small', {}, sub));
  async function tablePage(month) {
    const now = monthAt(Date.now()), [rows, finals] = await Promise.all([monthRows(month), allFinals(), loadPeople()]), me = rows.find(x => x.pid === cloud.me?.pid), live = month === now;
    const step = (label, text, n, off) => btn(text, () => { shown = moveMonth(month, n); draw(); }, 'small', { 'aria-label': label, disabled: off });
    const sub = x => tr`${x.n} ทัวร์` + (x.wins ? ' · ' + tr`ชนะ ${x.wins}` : '');
    return [
      h('div', { class: 'period' }, step(tr`เดือนก่อน`, '‹', -1, month <= FIRST_MONTH), h('b', {}, monthName(month)), step(tr`เดือนถัดไป`, '›', 1, live)),
      me && sheet(split(h('b', {}, tr`${SEASON.tours} ทัวร์ที่ดีที่สุดของคุณ`), h('b', {}, tr`${fmt(me.pts)} คะแนน`)),
        h('div', { class: 'slots' }, Array.from({ length: SEASON.tours }, (_, i) => h('div', { class: me.best[i] == null ? 'open' : i === SEASON.tours - 1 ? 'low' : '' }, me.best[i] ?? '–'))),
        live && hint(me.n < SEASON.tours ? tr`เล่นไป ${me.n} ทัวร์ ยังนับเพิ่มได้อีก ${SEASON.tours - me.n} ทัวร์` : tr`เล่นไป ${me.n} ทัวร์ ทัวร์หน้าได้เกิน ${me.best.at(-1)} คะแนน จะแทนช่องที่ต่ำสุดให้เอง`)),
      rows.length ? sheet(h('ol', { class: 'board' }, rows.flatMap((x, i) => [
        h('li', { class: x === me ? 'me' : '' }, h('i', {}, x.place), face(x, 34, wears(finals, x.pid)), player(x, sub(x), x === me), h('strong', {}, fmt(x.pts))),
        i === FINAL.seats - 1 && month >= FINAL.from && h('li', { class: 'line' }, tr`${FINAL.seats} อันดับแรกเข้า Grand Final`)].filter(Boolean)))) : sheet(h('p', {}, tr`เดือนนี้ยังไม่มีทัวร์ที่นับคะแนน`)),
      hint(tr`คะแนนเดือน = รวมแต้ม ${SEASON.tours} ทัวร์ที่ดีที่สุดของเดือน นับทัวร์ที่มีตั้งแต่ ${SEASON.field} คน`),
      hint(tr`คะแนนเท่ากัน คนชนะมากกว่าอยู่บน ถ้ายังเท่า ดูจำนวนครั้งที่ติดเงิน แล้วดูว่าใครเล่นน้อยทัวร์กว่า`),
    ];
  }

  // ---------- Grand Final ----------

  let busy = false;
  async function change(run) { // กดแล้วล็อกไว้จนเสร็จ พลาดก็บอก
    if (busy) return;
    busy = true; root.classList.add('busy');
    try { await run(); } catch (e) { if (!e.code && !e.status) console.error(e); openDialog(h('p', { class: 'error' }, e.code ? e.message : tr`ทำไม่สำเร็จ ลองใหม่อีกครั้ง`)); } finally { busy = false; root.classList.remove('busy'); }
    homeAt = 0; await draw(true);
  }
  function setup(month, meet) {
    const local = t => new Date(t - new Date(t).getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    const at = h('input', { type: 'datetime-local', required: true, value: local(meet?.at || Math.max(finalNight(month), Date.now() + 36e5)) }), fee = h('input', { type: 'number', inputmode: 'numeric', min: 0, max: MAX_FEE, required: true, value: meet ? feeOf(meet.note) : '' });
    const error = h('p', { class: 'error', role: 'alert' }), save = h('button', { class: 'btn primary wide' }, tr`บันทึก`);
    openDialog(h('form', { class: 'stackv meetform', onsubmit: async e => {
      e.preventDefault();
      const t = +new Date(at.value);
      if (t !== meet?.at && !goodTime(t, Date.now())) return void (error.textContent = tr`เลือกเวลาที่ยังมาไม่ถึง ล่วงหน้าได้ไม่เกิน 180 วัน`);
      if (t < monthSpan(month).to) return void (error.textContent = tr`ต้องหลังจบเดือน อันดับถึงจะนิ่ง`);
      error.textContent = ''; save.disabled = true;
      const data = { at: t, note: feeNote(Math.round(+fee.value)) };
      try {
        if (meet) await cloud.editMeet(meet.id, data); else await cloud.newMeet({ kind: 'online', title: 'Grand Final ' + month.split('-').reverse().join('/'), place: '', want: FINAL.seats, ...data }, finalMeet(month));
        closeDialog(); homeAt = 0; draw(true);
      } catch (err) { error.textContent = err.message; }
      save.disabled = false;
    } }, h('h2', {}, tr`ตั้งกติกาคืนชิง`), h('p', { class: 'hint' }, tr`Grand Final ของ ${monthName(month)}`),
    h('label', { class: 'field' }, tr`วันและเวลา`, at), h('label', { class: 'field' }, tr`ค่าเข้า (บาท) 0 = ไม่มี`, fee),
    hint(tr`ทุกคนจ่ายเท่ากัน ไม่มี rebuy และไม่หัก rake เว็บคิดยอดให้อย่างเดียว ไม่ได้รับหรือจ่ายเงิน`), error, save));
  }
  function shareBox(month, meet) {
    const url = `${location.origin}${location.pathname}?${outside}=1#season-final`, text = [`🏆 ${tr`Grand Final ของ ${monthName(month)}`}`, `📅 ${when(meet.at)}`, tr`ดูผู้เข้าชิงและกดว่ามาไหมในลิงก์นี้`].join('\n');
    const copy = btn(tr`คัดลอกข้อความและลิงก์`, async () => { try { await navigator.clipboard.writeText(text + '\n' + url); copy.textContent = tr`คัดลอกแล้ว`; } catch { input.select(); } }, 'wide' + (PHONE ? '' : ' primary')), input = h('input', { readonly: true, value: url, 'aria-label': tr`ลิงก์ของหน้านี้` });
    openDialog(h('h2', {}, tr`แชร์ Grand Final`), PHONE && h('a', { class: 'btn primary wide linkbtn', href: 'https://line.me/R/share?text=' + encodeURIComponent(text + '\n' + url), target: '_blank', rel: 'noopener' }, tr`แชร์เข้า LINE`), copy, input);
  }
  async function finalPage() {
    const now = Date.now(), finals = await allFinals(), month = finalMonth(finals, now), [rows, meet] = await Promise.all([monthRows(month), readMeet(month), loadPeople()]);
    const ended = now >= monthSpan(month).to, at = meet?.at || finalNight(month), fee = meet ? feeOf(meet.note) : 0, { in: list, out } = finalists(rows, meet?.list), pool = fee * list.length;
    const mine = rows.slice(0, FINAL.pool).some(x => x.pid === cloud.me?.pid), said = meet?.list?.[cloud.me?.pid]?.v, open = meet && canAnswer(meet, now), admin = !!cloud.me?.admin, own = meet?.pid === cloud.me?.pid;
    const spare = rows.slice(0, FINAL.pool).filter(x => !list.includes(x) && !out.includes(x) && meet?.list?.[x.pid]?.v !== 'no'), top = Math.max(1, ...list.map(x => stackOf(x.pts)));
    const pick = (v, text) => btn(text, () => change(() => cloud.answerMeet(meet.id, v)), 'pick ' + v, { 'aria-pressed': String(said === v) });
    const start = () => change(async () => {
      const code = await onOpen(month, fee).catch(e => { throw Object.assign(new Error(tr`เซิร์ฟเวอร์แจกไพ่ยังไม่ตอบ ลองใหม่อีกครั้ง`), { code: e.code || 'server' }); });
      if (own) await cloud.editMeet(meet.id, { room: code }).catch(() => {});
      onJoin(code);
    });
    return [
      sheet(split(h('div', {}, h('small', {}, tr`Grand Final ของ ${monthName(month)}`), h('h2', {}, when(at)), h('small', {}, meet ? tr`โต๊ะเดียว ${FINAL.seats} คน` : tr`วันที่วางไว้ เจ้าภาพยังไม่ยืนยัน`)), cup('gold', 78)),
        open && mine && h('div', { class: 'meetpick', role: 'group', 'aria-label': tr`มาหรือไม่มา` }, pick('yes', tr`ฉันมา`), pick('no', tr`ไม่มา`)),
        open && meet.room && btn(tr`เข้าห้อง ${meet.room}`, () => onJoin(meet.room), 'primary wide'),
        open && !meet.room && ended && !admin && hint(tr`ปุ่มเข้าห้องจะขึ้นตรงนี้เมื่อเจ้าภาพเปิดห้อง`),
        meet && btn(tr`แชร์ให้เพื่อน`, () => shareBox(month, meet), 'wide')),
      sheet(split(h('b', {}, tr`กติกาคืนชิง`), h('small', {}, tr`เจ้าภาพตั้งเองได้ทุกเดือน`)),
        stats([[tr`ค่าเข้า`, !meet ? tr`รอตั้ง` : fee ? baht(fee) : tr`ไม่มี`], ['Rebuy', tr`ไม่มี`], [tr`กองรางวัล`, meet && fee ? baht(pool) : '–']]),
        pool > 0 && h('div', { class: 'split pay' }, payoutFor({ payout: [], payTable: PAY_TABLE }, list.length).map((p, i) => h('span', {}, tr`ที่ ${i + 1}`, ' ', h('b', {}, baht(Math.round(pool * p / 100))))))),
      admin && h('section', { class: 'sheet' }, h('b', {}, tr`สำหรับผู้ดูแล`),
        (!meet || own) ? btn(meet ? tr`แก้วันและค่าเข้า` : tr`ตั้งวันและค่าเข้า`, () => setup(month, meet), meet ? 'wide' : 'primary wide') : hint(tr`ตั้งโดย ${meet.by} คนตั้งแก้ได้คนเดียว`),
        meet && canOpen && (ended ? btn(meet.room ? tr`เปิดห้องใหม่แทนห้องเดิม` : tr`เปิดห้อง Grand Final`, start, meet.room ? 'wide' : 'primary wide') : hint(tr`เปิดห้องได้หลังจบเดือน อันดับถึงจะนิ่ง`)),
        meet && ended && !own && hint(tr`ถ้าเปิดห้องเอง ต้องส่งลิงก์ให้เพื่อนในแชต ปุ่มเข้าห้องในหน้านี้ขึ้นเฉพาะห้องของคนตั้ง`)),
      sheet(split(h('b', {}, ended ? tr`ผู้เข้าชิง` : tr`ถ้าจบเดือนวันนี้`), h('small', {}, tr`ชิป = ${fmt(FINAL.stack)} + คะแนน × ${FINAL.per}`)),
        list.length ? h('ol', { class: 'board chips' }, list.map(x => { const v = meet?.list?.[x.pid]?.v, i = rows.indexOf(x); return h('li', { class: x.pid === cloud.me?.pid ? 'me' : '' }, h('i', {}, i + 1), face(x, 34, wears(finals, x.pid)), player(x, i >= FINAL.seats ? tr`ได้สิทธิ์แทน` : v === 'yes' ? tr`มา` : tr`${fmt(x.pts)} คะแนน`), h('em', { style: { '--w': stackOf(x.pts) / top * 100 + '%' } }), h('strong', {}, fmt(stackOf(x.pts)))); }))
          : h('p', {}, tr`เดือนนี้ยังไม่มีทัวร์ที่นับคะแนน`),
        out.length > 0 && hint(tr`ไม่มา: ${out.map(nameOf).join(', ')}`), spare.length > 0 && hint(tr`สำรองตามลำดับ: ${spare.map(nameOf).join(', ')}`)),
      hint(tr`ใครไม่มา คนถัดไปในตารางได้สิทธิ์แทน ถ้ากดเริ่มแล้วใครยังไม่อยู่ในห้อง สิทธิ์ไปที่คนถัดไปที่รออยู่`),
      hint(tr`คนชนะ Grand Final เป็นแชมป์ของเดือน ได้ถ้วย ชื่อขึ้น Hall of Fame และมงกุฎทองที่โต๊ะ ที่ 2 กับ 3 ได้มงกุฎเงินกับทองแดง`),
    ];
  }

  // ---------- Hall of Fame ----------

  // ภาพแชมป์ไว้ส่งในแชต
  async function champPicture(x) {
    const c = document.createElement('canvas'), g = c.getContext('2d'), img = new Image(), name = nameOf(x.podium[0]);
    c.width = 1080; c.height = 1350; img.src = 'trophy/gold.webp';
    await Promise.all([img.decode(), ...[600, 700].map(w => document.fonts.load(`${w} 40px "Bai Jamjuree"`, name + monthName(x.month)).catch(() => {}))]);
    const glow = g.createRadialGradient(540, 470, 40, 540, 470, 640);
    glow.addColorStop(0, '#7a5416'); glow.addColorStop(.55, '#2a1e0c'); glow.addColorStop(1, '#0b0c0e');
    g.fillStyle = glow; g.fillRect(0, 0, 1080, 1350);
    g.drawImage(img, 540 - 360 * img.width / img.height, 110, 720 * img.width / img.height, 720);
    g.textAlign = 'center';
    const text = (s, y, px, color, w = 600) => { g.font = `${w} ${px}px "Bai Jamjuree", sans-serif`; g.fillStyle = color; g.fillText(s, 540, y, 960); };
    text(tr`แชมป์ Season ${monthName(x.month)}`, 930, 48, '#f2bf45', 700); text(name, 1090, 150, '#fff', 700);
    text(x.points ? tr`แชมป์จากตารางคะแนน` : tr`ชนะ Grand Final จากผู้เข้าชิง ${x.entries} คน`, 1180, 38, '#d9d4c8'); text('The Final Table', 1285, 32, '#8f8a7e');
    const blob = await new Promise(ok => c.toBlob(ok, 'image/png')), url = URL.createObjectURL(blob);
    openDialog(h('h2', {}, tr`ภาพแชมป์`), h('img', { class: 'champpic', src: url, alt: '' }), ...saveActs(h, blob, `champion-${x.month}.png`));
  }
  const seedText = x => x.points ? tr`แชมป์จากตารางคะแนน` : x.podium[0].seed ? tr`ออกตัวอันดับ ${x.podium[0].seed}` : '';
  async function hallPage() {
    const [finals] = await Promise.all([allFinals(), loadPeople()]), years = [...new Set([yearName(monthAt(Date.now())), ...finals.map(x => yearName(x.month))])], last = finals[0];
    return [
      last && h('section', { class: 'hero' }, cup('gold', 170), h('div', {}, h('small', {}, tr`แชมป์คนล่าสุด`), h('p', { class: 'winner' }, nameOf(last.podium[0])), h('small', {}, monthName(last.month)), h('small', {}, seedText(last)), btn(tr`ภาพแชมป์`, () => champPicture(last).catch(console.error), 'small'))),
      ...years.flatMap((y, k) => {
        const list = finals.filter(x => yearName(x.month) === y), wins = {};
        for (const x of list) for (const p of x.podium) if (p.place === 1) wins[p.pid] = (wins[p.pid] || 0) + 1;
        const [most, n] = Object.entries(wins).sort((a, b) => b[1] - a[1])[0] || [];
        return [list.length > 0 && sheet(split(h('h2', {}, tr`ปี ${y}`), n > 1 && h('small', {}, tr`แชมป์มากที่สุด: ${nameOf({ pid: most })} ${n} สมัย`)),
          h('ol', { class: 'fame' }, list.map(x => { const first = x.podium.filter(p => p.place === 1), second = x.podium.filter(p => p.place === 2); return h('li', {}, cup('gold', 44), face(first[0], 42, 1),
            h('div', {}, first.map(p => h('a', { class: 'who', href: '#player-' + p.pid }, h('b', {}, nameOf(p)))), h('small', {}, second.length ? tr`รองแชมป์ ${second.map(nameOf).join(', ')}` : '')), h('div', { class: 'right' }, h('b', {}, mid(x.month).toLocaleDateString(locale(), { month: 'long' })), h('small', {}, seedText(x)))); }))),
        !k && h('section', { class: 'sheet yearcup' }, cup('year', 88, true), h('div', {}, h('b', {}, tr`แชมป์ปี ${y}`), h('p', {}, tr`ยังไม่มีเจ้าของ`), h('small', {}, tr`${SEASON.final} อันดับแรกของปีชิงกันปลายปี`)))];
      }),
    ];
  }

  // ---------- ตู้ถ้วย ----------

  const split3 = l => Array.from({ length: Math.ceil(l.length / 3) }, (_, i) => l.slice(i * 3, i * 3 + 3));
  const figure = ([kind, title, sub, none], px) => h('figure', { class: none ? 'none' : '' }, cup(kind, px, none), h('figcaption', {}, h('b', {}, title), h('small', {}, sub)));
  async function playerPage(pid) {
    const now = Date.now(), month = monthAt(now), year = month.slice(0, 4), from = monthSpan(year + '-01').from;
    const [finals, rows, games, quiz] = await Promise.all([allFinals(), monthRows(month), cached('games ' + pid, () => cloud.gamesOf(pid, from)), cached('quiz ' + pid, () => cloud.quizOfOne(pid)), loadPeople()]);
    const own = cabinet(finals, pid), i = rows.findIndex(x => x.pid === pid), me = rows[i], name = nameOf({ pid, name: me?.name }), held = wears(finals, pid);
    const cups = k => own[k].map(m => [CUPS[k - 1], tr(PLACE[k - 1]), monthName(m)]), none = k => [CUPS[k - 1], tr(PLACE[k - 1]), k === 1 ? tr`ชนะ Grand Final` : 'Grand Final', true];
    const small = [...cups(2), ...cups(3)], low = [...(small.length ? small : [none(2), none(3)]), ['year', tr`แชมป์ปี`, tr`ชิงปลายปี`, true]];
    const paid = games.filter(g => g.prizes), quizMonths = quiz.filter(x => Object.keys(x.d || {}).length >= QUIZ_DAYS).length, kos = games.filter(g => g.kos >= KOS).length, days = Object.keys(quiz.find(x => x.month === month)?.d || {}).length;
    const badges = [['quiz', tr`ขยันทำ Quiz`, quizMonths, tr`${quizMonths} เดือน`], ['ko', tr`นักน็อก`, kos, tr`${kos} ครั้ง`]].filter(x => x[2]);
    const goal = (text, left, part) => h('div', { class: 'goal' }, split(h('span', {}, text), h('b', {}, left)), h('div', { class: 'track' }, h('i', { style: { width: Math.min(100, part * 100) + '%' } })));
    const need = rows[FINAL.seats - 1]?.pts || 0, pts = me?.pts || 0;
    return [
      h('div', { class: 'profile' }, face({ pid, name }, 76, held), h('div', {}, h('p', { class: 'winner' }, name), h('p', { class: own[1].length ? 'title' : '' }, own[1].length ? tr`แชมป์ ${own[1].length} สมัย` : tr`ปีนี้เล่นมาแล้ว ${games.length} ทัวร์`))),
      h('div', { class: 'cabinet' }, [...split3(own[1].length ? cups(1) : [none(1)]).map(l => [l, 124]), ...split3(low).map(l => [l, 98])].map(([l, px]) => h('div', { class: 'shelf' }, l.map(x => figure(x, px))))),
      !own[1].length && sheet(h('b', {}, tr`ใกล้ที่สุดตอนนี้`),
        i >= 0 && i < FINAL.seats ? goal(tr`เข้า Grand Final เดือนนี้`, tr`อยู่ที่ ${i + 1}`, 1) : goal(tr`เข้า Grand Final เดือนนี้`, need ? tr`ขาด ${Math.max(1, need - pts + 1)} คะแนน` : tr`ยังมีที่ว่าง`, need ? pts / (need + 1) : 0),
        days < QUIZ_DAYS && goal(tr`เหรียญขยันทำ Quiz`, tr`${days}/${QUIZ_DAYS} วัน`, days / QUIZ_DAYS)),
      sheet(h('b', {}, tr`ปี ${yearName(month)}`), stats([[tr`ชนะทัวร์`, games.filter(g => g.place === 1).length], ['ITM', paid.length ? Math.round(paid.filter(g => g.itm).length * 100 / paid.length) + '%' : '–'], [tr`เข้าชิง`, own.finals]])),
      badges.length > 0 && sheet(h('b', {}, tr`เหรียญตราที่เคยได้`), h('ul', { class: 'coins-list' }, badges.map(([id, title, , n]) => h('li', {}, h('i', { class: 'coin b-' + id }), h('span', {}, title), h('b', {}, n))))),
    ];
  }

  // ---------- หน้า ----------

  let at = null, shown = null, run = 0;
  const TABS = [['table', 'ตารางคะแนน', '#season'], ['final', 'Grand Final', '#season-final'], ['hall', 'Hall of Fame', '#season-hall']];
  async function draw(quiet) {
    if (!at) return;
    const id = ++run, here = at, title = at.pid ? tr`ตู้ถ้วย` : 'Season', body = h('div', { class: 'seasonbody', 'aria-live': 'polite' }, h('p', { class: 'loading', role: 'status' }, tr`กำลังโหลด…`));
    const page = () => here.pid ? playerPage(here.pid) : here.tab === 'final' ? finalPage() : here.tab === 'hall' ? hallPage() : tablePage(shown ||= monthAt(Date.now()));
    document.title = `${title} · The Final Table`;
    if (!quiet) root.replaceChildren(h('header', { class: 'lhead' }, btn(tr`กลับ`, () => { close(); goHome(); }, 'small'), h('h1', {}, title), here.pid && go('#season-hall', 'Hall of Fame', 'small')),
      !here.pid && h('nav', { class: 'seg', 'aria-label': 'Season' }, TABS.map(([k, text, hash]) => h('a', { href: hash, 'aria-current': k === here.tab && 'page' }, tr(text)))) || '', body);
    const into = quiet ? root.querySelector('.seasonbody') : body;
    try { const out = await page(); if (id === run) into.replaceChildren(...out.flat().filter(Boolean)); } catch (e) {
      if (id !== run) return;
      if (!e.code) console.error(e);
      if (!cloud.me) { close(); return goHome(); }
      into.replaceChildren(h('p', { class: 'error' }, e.message), btn(tr`ลองใหม่`, () => draw()));
    }
  }
  function open(next) {
    if (at && at.tab === next.tab && at.pid === next.pid) return;
    at = next; shown = null; root.hidden = false; scrollTo(0, 0);
    cloud.used('rank'); draw();
  }
  function close() { at = null; run++; root.hidden = true; root.replaceChildren(); }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && at?.tab === 'final' && !busy) draw(true); });
  setInterval(() => { if (!document.hidden && at?.tab === 'final' && !busy) draw(true); }, 30000); // รอปุ่มเข้าห้อง

  return { open, close, card };
}

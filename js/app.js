/* global Peer */
import { bestHand, positions, MAX_SEATS, maxSeats, SPEEDS, MAX_LEVELS, levelsFor, antesFor, sbAt, anteAt, cleanConfig, cleanPay, pctOk, payoutFor, PAY_TABLE, PAY_ROWS, MAX_ENTRIES, estimate, estimateLeft, dealShares, envelopes, KO_MAX, CHAMP_FROM, FINAL } from './engine.js';
import { Host, Client, EMOJI, CHEERS, okFace, newCode, onServer, parseCode, savedRoom } from './net.js';
import { ServerClient, hasServer, myRooms, openRoom } from './server.js';
import { topOf, remember } from './top.js';
import * as cloud from './cloud.js';
import { ticketCard } from './passui.js';
import { accountUI } from './account.js';
import { usageNote } from './overview.js';
import { rankUI, pct as share } from './rank.js';
import { recapUI } from './recap.js';
import { liveUI, liveRoute } from './liveui.js';
import { trainUI } from './trainui.js';
import { meetRoute } from './meet.js';
import { meetUI } from './meetui.js';
import { seasonRoute } from './final.js';
import { crown, monthName, seasonUI } from './seasonui.js';
import { gateUI } from './gate.js';
import { coachUI } from './coachui.js';
import { fromRoom, handRoute, handUI } from './handview.js';
import { tableOdds } from './stats.js';
import { FEW } from './style.js';
import { GHOSTS, GHOSTS_EN } from './ghosts.js';
import { tr, trLine, lang, locale } from './lang.js';
import { prefs, setPref, applyPrefs, canTall, THEMES, DIGITS, GROUPS, play, buzz, soundsFor, awardAt, addonBuys, COIN_GAP, loadClips, KING_HIT, KING_SAY, ROYAL_HIT, ROYAL_SAY } from './prefs.js';
import { topThemes } from './popular.js';
import { crownOf, isChamp, isCrown, okBadges, royal, slain } from './badges.js';
import { closing, markAt } from './closing.js';
import { fullUI } from './full.js';

const $ = id => document.getElementById(id);
const fmt = n => Number(n).toLocaleString('en-US');
// จำนวนชิปบนโต๊ะ แสดงเป็น BB ได้ตามที่แต่ละคนตั้ง
const inBB = n => Math.round(n / view.bb * 100) / 100;
const amt = n => prefs.showBB && view?.bb ? (n < view.bb ? inBB(n) : Math.round(n / view.bb * 10) / 10).toLocaleString('en-US') + ' BB' : fmt(n); // ไม่ถึง 1 BB บอกสองตำแหน่ง ชิปน้อยๆ จะได้ไม่กลายเป็น 0
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* โหมดส่วนตัว */ } },
};

// สร้าง element โดยข้อความเป็น text เสมอ (ชื่อผู้เล่นแทรก HTML ไม่ได้)
function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'style') for (const [a, b] of Object.entries(v)) e.style.setProperty(a, b);
    else if (v !== false && v != null) e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.flat().filter(x => x != null && x !== false));
  return e;
}

// ?p=2 แยกตัวตนเมื่ออยากเปิดหลายแท็บในเครื่องเดียว
const profile = new URLSearchParams(location.search).get('p') || '';
const tokenKey = 'poker-token' + profile;
let token = store.get(tokenKey);
if (!token) {
  token = [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');
  store.set(tokenKey, token);
}

let net = null, view = null, turnEnd = 0, levelEnd = 0, restEnd = 0, keepEnd = 0, dealEnd = 0, startEnd = 0, goEnd = 0;
let warned = Infinity; // วินาทีล่าสุดที่เตือนไปแล้วในตานี้
let barKey = null, raiseTo = 0, keepRaise = 0;
let seen = { hand: 0, board: 0, board2: 0 };
let plan = null;   // สิ่งที่เลือกไว้ล่วงหน้า { key, kind: 'fold' | 'match', n }
let autoTurn = 0;  // ตาที่กำลังเล่นให้ตามที่เลือกไว้

// ---------- หน้าแรก ----------

const nameInput = $('name');
nameInput.value = store.get('poker-name' + profile) || '';

// ภาษา: ในห้องเปลี่ยนได้ทันที หน้าแรกโหลดใหม่ทั้งหน้า
const builtIn = lang, NOTE_KEY = 'poker-note' + profile;
function langPicker(name, after) {
  return h('fieldset', { class: 'seg langs', 'aria-label': 'ภาษา / Language' }, [['th', 'ไทย'], ['en', 'English']].map(([id, text]) => h('label', {},
    h('input', { type: 'radio', name, checked: lang === id, onchange: () => { setPref('lang', id); after(); } }), h('span', { lang: id }, text))));
}
const reloadHome = () => { store.set('poker-name' + profile, nameInput.value.trim()); location.reload(); };
$('langBox').append(langPicker('lang', reloadHome));

function getName() {
  if (cloud.me) return cloud.me.name;
  if (cloud.enabled) { ui.signIn(); return null; }
  const n = nameInput.value.trim();
  if (!n) { nameInput.focus(); nameInput.classList.add('need'); return null; }
  store.set('poker-name' + profile, n);
  return n;
}
nameInput.addEventListener('input', () => nameInput.classList.remove('need'));

// บัญชีบนหน้าแรก: login แล้วใช้ชื่อจากบัญชี ไม่ login ก็พิมพ์ชื่อเล่นได้ แต่ไม่เก็บสถิติ
const ui = accountUI({ h, openDialog, closeDialog: () => dlg.close(), onChange: () => { syncFace(); drawAccount(); checkAsks(); }, onWaiting: (list, gone) => { asks = list || asks.filter(p => p.id !== gone); drawAsks(); } });
// คนสมัครใหม่ที่รอผู้ดูแลอนุมัติ: ถามทุกนาที และตอนกลับมาที่หน้าเว็บ เฉพาะเครื่องของผู้ดูแลที่เปิดหน้าเว็บอยู่
let asks = [], askedAt = 0;
const askBox = h('div', {});
function drawAsks() {
  const n = cloud.me?.admin ? asks.length : 0;
  askBox.replaceChildren(n ? h('button', { class: 'btn wide askbtn', onclick: ui.approvals }, tr`มีคนรออนุมัติ ${n} คน`) : '');
  $('menuBtn').classList.toggle('dot', n > 0);
}
async function checkAsks(gap = 0) { // gap = ถามไปไม่เกินกี่ ms ที่แล้ว ไม่ต้องถามซ้ำ
  if (cloud.hold) return ui.checkWait().catch(() => {});
  if (!cloud.me?.admin) { asks = []; return drawAsks(); }
  if (Date.now() - askedAt < gap) return;
  askedAt = Date.now();
  try { asks = await cloud.waiting(); } catch { return; }
  drawAsks();
}
setInterval(() => { if (!document.hidden) { checkAsks(50000); cloud.markSeen(); } }, 30000); // คนที่รออนุมัติเช็กทุก 30 วิ ผู้ดูแลทุก 60 วิ
document.addEventListener('visibilitychange', () => { if (!document.hidden) { checkAsks(5000); cloud.markSeen(); } });
const showRank = rankUI({ h, openDialog, tiny: c => tiny(c), signed: n => signed(n), ownNet: n => ownNet(n), onSignedOut: () => { if (!net) drawAccount(); } });
const openRank = () => { cloud.used('rank'); showRank(); };
const showCoach = coachUI({ h, openDialog, tiny: c => tiny(c), share: x => hand.share(x), onSignedOut: () => { if (!net) drawAccount(); } });
const onRecap = recapUI({ h, openDialog, tiny: c => tiny(c), signed: n => signed(n), myId: () => view?.me });
const OUTSIDE = 'openExternalBrowser'; // พารามิเตอร์ที่ LINE ใช้เปิดลิงก์ในเบราว์เซอร์จริง
const live = liveUI({ h, root: $('live'), openDialog, closeDialog: () => dlg.close(), settings: () => settings(), goHome: m => showHome(m), outside: OUTSIDE,
  face: (name, i, img) => img && okFace(img) ? h('img', { class: 'face', src: img, alt: '' }) : initial(name, i) });
const hand = handUI({ h, root: $('hand'), card: c => card(c), pct: l => pct(l), openDialog, dlg: $('dlg'), langs: () => langPicker('hand-lang', reloadHome), goHome: () => { history.replaceState(null, '', location.pathname + location.search); showHome(); } });
const linkCode = () => liveRoute() || meetRoute() || seasonRoute() || handRoute() != null ? null : parseCode(location.hash);

// นัดที่กำลังจะเปิดห้องหรือเปิดงานให้ { id, title, note, names, kind } ห้องหรืองานที่เปิดจะไปขึ้นในหน้าของนัดนั้น
let meetFor = null;
const goHome = () => { history.replaceState(null, '', location.pathname + location.search); showHome(); };
const joinRoom = code => { meet.close(); season.close(); const s = savedRoom(); if (s?.code === code && s.token === token) resume(); else enter(code, cloud.me.name, null, false); };
// เจ้าภาพเปิดห้อง Grand Final: แจกบนเซิร์ฟเวอร์เท่านั้น ผลถึงจะเข้า Hall of Fame
const season = seasonUI({ h, root: $('season'), openDialog, closeDialog: () => dlg.close(), goHome, outside: OUTSIDE, onJoin: joinRoom, okFace, initial: (name, i) => initial(name, i),
  onOpen: (month, fee) => openRoom({ cfg: { mode: 'tournament', final: month, sb: 50, buyIn: fee, speed: 'normal' }, startAt: null, startMin: null }), canOpen: hasServer });
const meet = meetUI({ h, root: $('meet'), openDialog, closeDialog: () => dlg.close(), goHome, outside: OUTSIDE, onJoin: joinRoom,
  onRoom: (m, yes) => {
    meetFor = { id: m.id, kind: m.kind, title: meet.nameOf(m), when: meet.when(m.at), note: [`${meet.when(m.at, true)}${m.place ? ' · ' + m.place : ''}`, m.note].filter(Boolean).join('\n'), people: yes };
    store.set(TAB_KEY, m.kind); history.replaceState(null, '', location.pathname + location.search); showHome();
    (m.kind === 'online' ? $('createForm') : $('onsite').querySelector('form'))?.scrollIntoView();
  } });
function drawMeetFor() {
  const on = meetFor?.kind === 'online';
  $('meetFor').hidden = !on;
  if (on) $('meetFor').replaceChildren(h('span', {}, tr`ห้องนี้ของนัด ${meetFor.title} ${meetFor.when}`), h('button', { type: 'button', class: 'btn small', onclick: () => { meetFor = null; drawMeetFor(); } }, tr`ไม่ใช่`));
}
// ใส่ห้องหรืองานที่เพิ่งเปิดลงในนัด ไม่สำเร็จก็บอก เพื่อนจะได้ไม่รอปุ่มที่ไม่ขึ้น
function linkMeet(data) {
  const m = meetFor;
  meetFor = null;
  if (m) cloud.editMeet(m.id, data).catch(() => openDialog(h('p', {}, tr`เปิดได้แล้ว แต่ใส่ลิงก์ในหน้านัดไม่สำเร็จ ส่งลิงก์ให้เพื่อนเองก่อนนะ`)));
}

const train = trainUI({ h, card: c => card(c), tiny: c => tiny(c), openDialog, closeDialog: () => dlg.close() });
train.watch(() => !!net && !!view && me()?.seat != null);

// แท็บหน้าแรก: เล่นออนไลน์ จดงานที่เล่นไพ่จริง (ต้องมีระบบบัญชี) และฝึกคนเดียว (ไม่ต้อง login)
const TAB_KEY = 'poker-tab' + profile;
let onsite = false, training = false;
function drawTabs() {
  onsite = cloud.enabled && (!!liveRoute() || (!linkCode() && store.get(TAB_KEY) === 'onsite'));
  training = !liveRoute() && !linkCode() && store.get(TAB_KEY) === 'train';
  const tab = training ? 'train' : onsite ? 'onsite' : 'online';
  $('tabBox').hidden = false;
  $('tabBox').replaceChildren(h('fieldset', { class: 'seg', 'aria-label': tr`แบบการเล่น` }, [['online', 'Online'], cloud.enabled && ['onsite', 'Onsite'], ['train', tr`ฝึก`]].filter(Boolean).map(([v, text]) => h('label', {}, h('input', { type: 'radio', name: 'home-tab', checked: v === tab, onchange: () => {
    store.set(TAB_KEY, v); history.replaceState(null, '', location.pathname + location.search); drawAccount();
  } }), h('span', {}, text)))));
  $('neon').hidden = $('onsite').hidden = !onsite; $('online').hidden = $('lead').hidden = onsite || training;
  $('train').hidden = !training;
  if (training) train.draw($('train')); else train.close();
}
// บอกสมาชิกหนึ่งครั้งต่อเครื่องว่าผู้ดูแลเห็นอะไรบ้าง กดรับทราบแล้วไม่ขึ้นอีก (อ่านซ้ำได้ในบัญชีของฉัน)
const TOLD_KEY = 'poker-told' + profile;
const tellUsage = () => !store.get(TOLD_KEY) && h('div', { class: 'warnbox told' }, usageNote(), h('button', { class: 'btn small', onclick: e => { store.set(TOLD_KEY, '1'); e.currentTarget.parentNode.remove(); } }, tr`รับทราบ`));
function drawAccount() {
  const shared = handRoute(); // ลิงก์มือที่เพื่อนแชร์มา ดูได้เลยไม่ต้องเข้าสู่ระบบ
  if (shared != null) { train.close(); if (live.on) live.close(); $('home').hidden = true; return hand.open(shared); }
  hand.close();
  const fame = seasonRoute(); // หน้า Season และตู้ถ้วย เห็นเฉพาะสมาชิก
  if (fame && cloud.me) { train.close(); meet.close(); if (live.on) live.close(); $('home').hidden = true; return season.open(fame); }
  season.close();
  const date = meetRoute(); // ลิงก์นัดวันเล่น ต้องเข้าสู่ระบบก่อนถึงจะเห็น
  if (date && cloud.me) { train.close(); if (live.on) live.close(); $('home').hidden = true; return meet.open(date); }
  meet.close(); drawMeetFor();
  drawTabs();
  const at = liveRoute();
  if (at?.id && cloud.me) { cloud.used('live'); $('home').hidden = true; return live.open(at.id, at.tv); }
  if (live.on) live.close();
  $('home').hidden = false;
  if (onsite) live.drawHome($('onsite'), meetFor?.kind === 'onsite' ? { ...meetFor, done: id => linkMeet({ live: id }), drop: () => { meetFor = null; drawAccount(); } } : null);
  // เปิดระบบบัญชีไว้: ต้อง login ก่อนถึงจะเปิดหรือเข้าห้องได้ ไม่ได้เปิดไว้: ใช้แค่ชื่อเล่น
  const locked = cloud.enabled && !cloud.me, code = linkCode(), s = savedRoom(), mine = s && s.token === token;
  $('account').hidden = !cloud.enabled || training; $('nameBox').hidden = cloud.enabled;
  $('joinForm').hidden = locked;
  $('createForm').hidden = locked || !!code; // มาจากลิงก์เชิญ ให้เห็นแค่ปุ่มเข้าห้อง
  $('resume').hidden = locked || !mine;
  drawServer();
  if (mine) $('resume').textContent = tr`กลับไปเปิดห้อง ${s.code} ต่อ`;
  if (cloud.enabled) $('account').replaceChildren(cloud.me
    ? h('div', { class: 'stackv' }, h('div', { class: 'whoami' }, h('b', {}, cloud.me.name), h('button', { class: 'btn', onclick: ui.account }, tr`บัญชีของฉัน`)), tellUsage(), askBox, season.card(), meet.card(),
      h('button', { class: 'btn wide', onclick: openRank }, tr`อันดับของกลุ่ม`), h('button', { class: 'btn wide', onclick: () => showCoach() }, tr`วิเคราะห์มือของฉัน`))
    : cloud.hold ? ui.waitBox()
    : h('div', { class: 'stackv' }, forgetful(), h('p', {}, fame ? tr`เข้าสู่ระบบก่อน แล้วจะเห็นตาราง Season และ Hall of Fame` : date ? tr`เข้าสู่ระบบก่อน แล้วจะเห็นนัดและกดได้ว่ามาหรือไม่มา` : code ? tr`เข้าสู่ระบบก่อน แล้วค่อยเข้าห้อง ${code}` : onsite ? at?.id ? tr`เข้าสู่ระบบก่อน แล้วจะเห็นรายละเอียดงานและกดสมัครได้` : tr`เข้าสู่ระบบก่อนใช้ ใช้บัญชีเดียวกับที่เล่นออนไลน์` : tr`เข้าสู่ระบบก่อนเปิดหรือเข้าห้อง`), h('button', { class: 'btn primary wide', onclick: () => ui.signIn() }, tr`เข้าสู่ระบบ`),
      h('button', { class: 'btn wide', onclick: () => ui.signUp() }, tr`สมัครบัญชีใหม่`), h('p', { class: 'hint' }, tr`สมัครครั้งเดียว ใช้รหัสเชิญของกลุ่ม`)));
}

// ที่ที่จำการ login ไม่อยู่: เบราว์เซอร์ในแอปแชต และ Safari บน iPhone ที่ลบข้อมูลเว็บที่ไม่ได้เปิดเกิน 7 วัน
const UA = navigator.userAgent, IN_APP = /\bLine\//.test(UA) ? 'LINE' : /FBAN|FBAV|FB_IAB/.test(UA) ? 'Facebook/Messenger' : /Instagram/.test(UA) ? 'Instagram' : '';
function forgetful() {
  if (IN_APP) return h('p', { class: 'warnbox' }, tr`ตอนนี้เปิดอยู่ในแอป ${IN_APP} ซึ่งมักจำการเข้าสู่ระบบไม่ได้ กดเมนูมุมจอแล้วเลือกเปิดใน Safari หรือ Chrome แล้วเข้าสู่ระบบที่นั่นครั้งเดียว`);
  if (/iPhone|iPad/.test(UA) && !navigator.standalone) return h('p', { class: 'warnbox' }, tr`ไม่อยากเข้าสู่ระบบบ่อยๆ: กดแชร์ใน Safari แล้วเลือก "เพิ่มไปยังหน้าจอโฮม" จากนั้นเข้าสู่ระบบในไอคอนนั้น Safari ปกติจะลืมถ้าไม่ได้เปิดเว็บนี้นาน`);
  return null;
}

// ห้องบนเซิร์ฟเวอร์: ค่าเริ่มต้นของห้องใหม่ สมาชิกทุกคนเลือกให้เครื่องนี้แจกไพ่เองแบบเดิมได้
let serverRooms = [];
const useServer = () => hasServer && !!cloud.me && $('createForm').elements.dealer.value === 'server';
function drawServer() {
  const on = useServer();
  $('dealer').hidden = !hasServer || !cloud.me;
  createHost.desk.el.hidden = on;
  $('hostHint').textContent = on ? tr`ชิปสมมุติ ไม่มีเงินจริง เปิดห้องแล้วปิดเครื่องนี้ได้ เกมเดินต่อ` : tr`ชิปสมมุติ ไม่มีเงินจริง คนเปิดห้องควรใช้คอมพิวเตอร์ และเปิดหน้านี้ค้างไว้ตลอดเกม`;
  $('mine').hidden = !cloud.me || !serverRooms.length;
  $('mine').replaceChildren(...serverRooms.map(code => h('button', { type: 'button', class: 'btn primary wide', onclick: () => enter(code, cloud.me.name, null, false, false) }, tr`กลับเข้าห้อง ${code} ที่เปิดไว้บนเซิร์ฟเวอร์`)));
}
const checkServer = () => myRooms().then(list => { serverRooms = list; if (!net) drawServer(); }).catch(() => {}); // ต่อไม่ได้ก็ใช้หน้านี้ได้ตามปกติ

function showHome(message) {
  gate.close();
  if (net?.server) { serverRooms = []; checkServer(); }
  net = view = null;
  if (lang !== builtIn) { // เปลี่ยนภาษาไว้ในห้อง ฟอร์มหน้านี้สร้างเป็นภาษาเดิม โหลดใหม่ทั้งหน้า
    try { sessionStorage.setItem(NOTE_KEY, message || ''); } catch { /* โหมดส่วนตัว */ }
    return location.reload();
  }
  document.title = tr`The Final Table · Texas Hold'em กับเพื่อน`;
  $('room').hidden = true;
  const daily = location.hash === '#daily'; // ลิงก์ Daily Quiz ที่เพื่อนแชร์ เปิดแล้วเอาออกจากที่อยู่ กดกลับจะได้ไม่เด้งเข้ามาอีก
  if (daily) { store.set(TAB_KEY, 'train'); history.replaceState(null, '', location.pathname + location.search); }
  drawAccount();
  if (daily) train.daily();
  const code = linkCode();
  if (code) $('code').value = code;
  if (message) openDialog(h('p', {}, message));
}

const PAYOUTS = [['', 'ตามจำนวนคน'], ['100', 'ที่ 1 ได้หมด'], ['65/35', '65/35'], ['50/30/20', '50/30/20'], ['40/30/20/10', '40/30/20/10']];
const BOUNTY_NAME = { fixed: 'คงที่', pko: 'PKO', mystery: 'Mystery' };
const BOUNTY_HINT = {
  fixed: 'น็อกแล้วได้ค่าหัวเต็ม', pko: 'ได้ครึ่งหนึ่งทันที อีกครึ่งไปเพิ่มค่าหัวของคนน็อก', mystery: 'น็อกแล้วได้เลือกเปิดซอง 1 ใบ ซองสุดท้ายเป็นของแชมป์',
};

// ตารางแบ่งรางวัลตามจำนวนคน ชุดที่แก้ล่าสุดจำไว้ในเครื่องนี้
const PAY_KEY = 'poker-pay' + profile;
const savedPay = () => { try { return cleanPay(JSON.parse(store.get(PAY_KEY))); } catch { return PAY_TABLE; } };
const keepPay = c => { if (c.buyIn && !c.payout.length) store.set(PAY_KEY, JSON.stringify(c.payTable)); };
const pctText = a => a.length === 1 ? tr`ที่ 1 ได้หมด` : a.join('/');
const payParts = t => t.map(([n, a], i) => {
  const to = t[i + 1]?.[0] - 1;
  return tr`${!to ? (i ? tr`${n} คนขึ้นไป` : tr`ทุกจำนวนคน`) : !i ? tr`ไม่เกิน ${to} คน` : to === n ? tr`${n} คน` : tr`${n}-${to} คน`} ${pctText(a)}`;
}), payText = t => payParts(t).join(', ');
const percents = text => text.split(/[^0-9]+/).filter(Boolean).map(Number);
function payEditor(table) {
  const list = h('div', { class: 'payrows' }), about = h('p', { class: 'payabout' }), edit = h('details', {}, h('summary', {}, tr`แก้ตารางแบ่ง`)), el = h('fieldset', { class: 'pay' }, about, edit), rows = [];
  const read = () => rows.map(r => [+r.n.value, percents(r.p.value)]);
  const check = () => {
    const ns = rows.map(r => r.n.value);
    rows.forEach((r, i) => {
      const a = percents(r.p.value);
      r.n.setCustomValidity(ns.indexOf(r.n.value) < i ? tr`จำนวนคนนี้มีแถวอยู่แล้ว` : '');
      r.p.setCustomValidity(!pctOk(a) ? tr`ใส่เป็นเปอร์เซ็นต์รวมกันให้ได้ 100 เช่น 60/30/10` : a.length > +r.n.value ? tr`ลงแข่ง ${r.n.value} คน แบ่งได้ไม่เกิน ${r.n.value} อันดับ` : '');
    });
    about.replaceChildren(...(rows.some(r => r.n.validationMessage || r.p.validationMessage) ? [tr`ยังมีช่องที่ต้องแก้`] : payParts(cleanPay(read())).map(x => h('span', {}, x))));
    more.disabled = rows.length >= PAY_ROWS;
  };
  const add = ([n, a]) => {
    const r = { n: h('input', { type: 'number', inputmode: 'numeric', value: n, min: 2, max: MAX_ENTRIES, required: true, 'aria-label': tr`ตั้งแต่กี่คน` }), p: h('input', { value: a.join('/'), class: 'long', 'aria-label': tr`เปอร์เซ็นต์แต่ละอันดับ คั่นด้วย /` }) };
    const first = !rows.length;
    r.n.disabled = first; // แถวแรกใช้กับคนน้อยสุดเสมอ
    r.el = h('div', { class: 'payrow' }, h('label', {}, r.n, tr`คนขึ้นไป`), r.p, first ? h('span') : h('button', { type: 'button', class: 'btn small', 'aria-label': tr`ลบแถวนี้`, onclick: () => { rows.splice(rows.indexOf(r), 1); r.el.remove(); check(); } }, tr`ลบ`));
    for (const x of [r.n, r.p]) x.addEventListener('input', check);
    rows.push(r); list.append(r.el);
  };
  const set = t => { rows.length = 0; list.replaceChildren(); t.forEach((r, i) => add(i ? r : [2, r[1]])); check(); };
  const btn = (text, onclick) => h('button', { type: 'button', class: 'btn small', onclick }, text);
  const more = btn(tr`เพิ่มแถว`, () => { const l = Math.max(...rows.map(r => +r.n.value || 2)); add([Math.min(MAX_ENTRIES, l + 1), percents(rows.at(-1).p.value)]); check(); rows.at(-1).n.select(); });
  edit.append(list, h('div', { class: 'presets' }, more, btn(tr`คืนค่าเริ่มต้น`, () => set(PAY_TABLE))));
  edit.addEventListener('invalid', () => { edit.open = true; }, true); // ช่องที่ผิดซ่อนอยู่ เบราว์เซอร์จะชี้ไม่ได้
  set(table);
  return { el, read: () => cleanPay(read()) };
}

// สวิตช์เปิดปิดพร้อมช่องย่อยที่โผล่เมื่อเปิด
function ruleRow(title, hint, on, fields = [], only = null) {
  const box = h('input', { type: 'checkbox', role: 'switch', checked: !!on });
  const more = h('fieldset', { class: 'opts' }, fields);
  const sync = () => { more.hidden = more.disabled = !box.checked || !fields.length; }; // disabled: ช่องที่ซ่อนอยู่ต้องไม่กันการส่งฟอร์ม
  box.addEventListener('change', sync); sync();
  const el = h('fieldset', { class: 'rule' }, h('label', { class: 'switch' }, h('span', {}, h('b', {}, title), h('small', {}, hint)), box), more);
  return { el, only, box, get on() { return box.checked; } };
}

// ช่องเลือกวันเวลาเริ่ม ตามเวลาของเครื่องนี้
function whenInput(at) {
  if (!at) { const d = new Date(Date.now() + 30 * 60000); d.setHours(d.getHours() + 1, 0, 0, 0); at = +d; }
  const local = t => new Date(t - new Date(t).getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  const el = h('input', { type: 'datetime-local', class: 'when', required: true, value: local(at), 'aria-label': tr`วันและเวลาที่เริ่ม` });
  const read = () => +new Date(el.value);
  const check = () => { const t = read() - Date.now(); el.setCustomValidity(!el.value || (t > 0 && t < 30 * 86400000) ? '' : tr`เลือกเวลาที่ยังมาไม่ถึง ล่วงหน้าได้ไม่เกิน 30 วัน`); return el.reportValidity(); };
  el.addEventListener('input', () => el.setCustomValidity(''));
  return { el, read, check };
}
function whenText(at) {
  const d = new Date(at), day = new Date(), time = d.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
  const same = x => d.toDateString() === x.toDateString();
  if (same(day)) return tr`${time} น.`;
  day.setDate(day.getDate() + 1);
  return (same(day) ? tr`พรุ่งนี้` : d.toLocaleDateString(locale(), { weekday: 'short', day: 'numeric', month: 'short' })) + tr` ${time} น.`;
}

// ให้เกมเริ่มเอง ใช้ทั้งหน้าเปิดห้องและระหว่างรอ
function startForm(at, min, most) { // most() = ห้องนี้นั่งได้กี่คน
  const when = whenInput(at), count = h('input', { type: 'number', inputmode: 'numeric', value: min || 4, min: 2, max: MAX_SEATS, required: true });
  count.addEventListener('focus', () => { count.max = most(); });
  const full = ruleRow(tr`เริ่มเองเมื่อคนครบ`, tr`ครบแล้วนับถอยหลัง 30 วินาทีก่อนเริ่ม ถ้ามีคนหลุดจนไม่ครบจะหยุดนับ`, min, [h('label', {}, tr`ครบ`, count, tr`คน`)]);
  const time = ruleRow(tr`ตั้งเวลาเริ่ม`, tr`เพื่อนเข้ามารอได้ก่อน พอถึงเวลาเกมเริ่มเองถ้ามีอย่างน้อย 2 คน ถ้าเปิดคู่กับข้อบน ต้องครบตามจำนวนนั้นด้วย`, at, [when.el]);
  return {
    els: [full.el, time.el],
    check: () => (count.max = most(), !full.on || count.reportValidity()) && (!time.on || when.check()),
    read: () => ({ at: time.on ? when.read() : null, min: full.on ? +count.value : null }),
  };
}
const startText = v => v?.phase !== 'lobby' ? '' : v.startAt ? tr`เริ่ม ${whenText(v.startAt)}${v.startMin ? tr` ถ้าครบ ${v.startMin} คน` : ''}` : v.startMin ? tr`เริ่มเมื่อครบ ${v.startMin} คน` : '';

// ชุดตัวเลือกกติกา ใช้ทั้งหน้าเปิดห้องและเมนูของเจ้าห้อง
function rulesForm(cfg, cash, { locked = false, closed = false } = {}) { // locked = เริ่มแล้ว แก้เรื่องเงินไม่ได้
  const num = (value, min, max) => h('input', { type: 'number', inputmode: 'numeric', value, min, max, required: true });
  const val = i => Math.min(+i.max, Math.max(+i.min, Math.round(+i.value) || 0));
  const row = ruleRow;
  const inline = (a, input, b) => h('label', {}, a, input, b);
  const seven = num(cfg.sevenTwo || 3, 1, 50), every = num(cfg.bombEvery || 10, 1, 100), bombBB = num(cfg.bombBB || 5, 1, 50), bank = num(cfg.bankSec || 30, 5, 300);
  const lv = n => num(n, 1, MAX_LEVELS);
  const anteFrom = lv(cfg.anteFrom || 3), breakEvery = lv(cfg.breakEvery || 6), breakMin = num(cfg.breakMin || 5, 1, 60), lateUntil = lv(cfg.lateUntil || 4);
  const rebuyMax = num(cfg.rebuyMax || 1, 1, 20), rebuyUntil = lv(cfg.rebuyUntil || 4), addonAt = lv(cfg.addonAt || 4), addonStack = num(cfg.addonStack || 2000, 1, 10000000);
  addonStack.className = 'long';
  let ownAddon = !!cfg.addonAt;
  addonStack.addEventListener('input', () => { ownAddon = true; });
  const pick = (options, value) => h('select', {}, options.map(([v, text]) => h('option', { value: v, selected: v === value }, tr(text))));
  const asText = (cfg.payout || []).join('/'), known = PAYOUTS.some(x => x[0] === asText);
  const buyIn = num(cfg.buyIn || 100, 1, 10000000), addonCost = num(cfg.addonCost || cfg.buyIn || 100, 0, 10000000), bounty = num(cfg.bounty || 50, 1, 10000000);
  const payout = pick([...PAYOUTS, ['own', tr`กำหนดเอง`]], known ? asText : 'own'), own = h('input', { value: asText || '50/30/20', class: 'long', 'aria-label': tr`เปอร์เซ็นต์แต่ละอันดับ คั่นด้วย /` });
  const rake = num(cfg.rakePct || 5, .5, 20), rakeCap = num(cfg.rakeCap ?? 3, 0, 1000);
  const fee = num(cfg.feePct || 2, .5, 20);
  for (const x of [rake, fee]) { x.step = .5; x.setAttribute('inputmode', 'decimal'); }
  const percent = x => Math.min(20, Math.max(.5, +x.value || 0));
  const early = num(cfg.earlyPct || 20, 1, 100);
  const turn = num(cfg.shuffleEvery || 30, 1, 240), turnBy = pick([['min', tr`นาที`], ['level', 'level']], cfg.shuffleBy || 'min');
  const anteBy = pick([['bb', tr`Big blind จ่ายแทนทั้งโต๊ะ`], ['all', tr`ทุกคนจ่าย`]], cfg.anteBy || 'bb');
  const mode = pick(Object.entries(BOUNTY_NAME), cfg.bountyMode && cfg.bountyMode !== 'off' ? cfg.bountyMode : 'pko');
  const pay = payEditor(cfg.payTable || PAY_TABLE), tix = num(cfg.tix || 1, 1, 10), tixValue = num(cfg.tixValue || 1000, 1, 10000000), tixDays = num(cfg.tixDays || 90, 1, 365), tixHint = h('small', {});
  for (const x of [buyIn, addonCost, bounty, tixValue]) x.className = 'long';
  const payLabel = inline(tr`ค่า add-on`, addonCost, '');
  const r = {
    prize: row(tr`กองรางวัล`, tr`เว็บคิดยอดให้อย่างเดียว ไม่มีการรับจ่ายเงิน`, cfg.buyIn, [inline(tr`ค่าเข้า`, buyIn, ''), inline(tr`แบ่ง`, payout, ''), own, pay.el], 'tour'),
    tix: row(tr`Satellite ชิงตั๋ว Onsite`, tr`เล่นจนเหลือเท่าจำนวนตั๋ว แล้วทุกคนที่เหลือได้ตั๋วเข้างาน Onsite ของคุณคนละใบ`, cfg.tix, [inline(tr`แจกอย่างน้อย`, tix, tr`ใบ|ตั๋ว`), inline(tr`ใบละ`, tixValue, tr`บาท`), inline(tr`ใช้ได้ภายใน`, tixDays, tr`วัน`), tixHint], 'tour'),
    fee: row('Rake', tr`หักจากกองรางวัลเข้าระบบเป็นค่าดูแล ก่อนแบ่งรางวัล ไม่แตะค่าหัว`, cfg.feePct, [inline(tr`หัก`, fee, '%')], 'tour'),
    bounty: row('Bounty', tr`น็อกใครได้ค่าหัวคนนั้น ค่าหัวหักจากค่าเข้า`, cfg.bountyMode && cfg.bountyMode !== 'off', [inline(tr`แบบ`, mode, ''), inline(tr`ค่าหัว`, bounty, ''), h('small', {})], 'tour'),
    bubble: row('Bubble protection', tr`คนที่ตกรอบก่อนติดรางวัลพอดี ได้ค่าเข้าคืนจากกอง แต่ไม่เกินรางวัลต่ำสุด`, cfg.bubble, [], 'tour'),
    seven: row(tr`โหมด 7-2`, tr`ชนะด้วย 7-2 ต่างดอก ได้โบนัสจากทุกคนที่ได้ไพ่มือนั้น`, cfg.sevenTwo, [inline(tr`ได้จากคนละ`, seven, 'BB')], 'cash'),
    bomb: row('Bomb pot', tr`ทุกคนลงเท่ากันแล้วเปิด flop เลย`, cfg.bombEvery, [inline(tr`ทุก`, every, tr`มือ|ทุก`), inline(tr`ลงคนละ`, bombBB, 'BB')], 'cash'),
    twice: row('Run it twice', tr`all-in แล้วเปิดไพ่ที่เหลือสองรอบ ถ้าทุกคนในกองตกลง`, cfg.runTwice, [], 'cash'),
    rabbit: row('Rabbit', tr`ทุกคนหมอบก่อนเปิดไพ่ครบ กดดูใบที่จะออกต่อได้ เลือกดูคนเดียวหรือเปิดให้ทั้งโต๊ะ`, cfg.rabbit !== false, []),
    straddle: row('Straddle', tr`คนถัดจาก big blind ลง 2 BB ก่อนเห็นไพ่ได้`, cfg.straddle, [], 'cash'),
    hud: row(tr`ดูสถิติบนโต๊ะ`, tr`แตะรูปใครก็เห็น VPIP, PFR และจำนวนมือของเกมนี้ ทุกคนเห็นเท่ากัน`, cfg.hud, []),
    ante: row('Ante', tr`ชิปที่ลงกองทุกมือก่อนเริ่มเล่น`, cfg.anteFrom, [inline('', anteBy, ''), inline(tr`เริ่ม level`, anteFrom, ''), h('small', {})], 'tour'),
    rest: row(tr`พักเบรก`, tr`หยุดเกมและนาฬิกาให้เองเมื่อจบมือ`, cfg.breakEvery, [inline(tr`ทุก`, breakEvery, tr`level|ทุก`), inline(tr`พัก|นาน`, breakMin, tr`นาที`)], 'tour'),
    split: row(tr`แยกเป็น 2 โต๊ะ`, tr`คนเกิน 10 แล้วแยกให้เอง เหลือ 10 คนก็รวมกลับ ถ้าปิดไว้ คนที่ 11 ต้องต่อคิว`, cfg.split, [], 'tour'),
    early: row('Early bird', tr`คนที่อยู่ในห้องก่อนกดเริ่มได้ชิปเพิ่ม คนเข้าสายไม่ได้`, cfg.earlyPct, [inline(tr`ชิปเพิ่ม`, early, '%')], 'tour'),
    late: row(tr`เข้าสาย`, tr`คนที่มาทีหลังยังเข้าได้ ได้ชิปเริ่มต้นเท่ากัน`, cfg.lateUntil, [inline(tr`ถึงจบ level`, lateUntil, '')], 'tour'),
    rebuy: row('Rebuy', tr`ชิปหมดแล้วซื้อใหม่เท่าชิปเริ่มต้น`, cfg.rebuyMax, [inline(tr`คนละ`, rebuyMax, tr`ครั้ง`), inline(tr`ถึงจบ level`, rebuyUntil, '')], 'tour'),
    addon: row('Add-on', tr`ทุกคนซื้อชิปเพิ่มได้คนละหนึ่งครั้ง`, cfg.addonAt, [inline(tr`หลังจบ level`, addonAt, ''), inline(tr`ได้ชิป`, addonStack, ''), payLabel], 'tour'),
    shuffle: row(tr`สลับที่นั่ง`, tr`สุ่มที่นั่งใหม่ทั้งโต๊ะเมื่อจบมือ (ตอนเริ่มเกมสุ่มให้ทุกครั้งอยู่แล้ว)`, cfg.shuffleEvery, [inline(tr`ทุก`, turn, ''), inline('', turnBy, '')]),
    rake: row('Rake', tr`หักชิปจาก pot เข้าระบบเป็นค่าดูแล มือที่จบก่อน flop ไม่หัก`, cfg.rakePct, [inline(tr`หัก`, rake, '%'), inline(tr`ไม่เกิน`, rakeCap, tr`BB ต่อมือ (0 = ไม่จำกัด)`)], 'cash'),
    bank: row(tr`เวลาสำรอง`, tr`หมดเวลาคิดแล้วใช้ต่อให้เอง เติมคืนมือละ 2 วินาที`, cfg.bankSec, [inline(tr`คนละ`, bank, tr`วินาที`)]),
  };
  const setCash = on => { for (const x of Object.values(r)) if (x.only) x.el.hidden = x.el.disabled = (x.only === 'cash') !== on; isCash = on; sync(); };
  // ช่องเรื่องเงินโผล่เฉพาะเมื่อเปิดกองรางวัล
  let isCash = cash;
  const sync = () => {
    const off = isCash || !r.prize.on;
    const hide = (x, v) => { x.hidden = x.disabled = v; };
    hide(r.prize.el, isCash || locked); hide(r.early.el, isCash || locked); hide(r.fee.el, off || locked); hide(r.bounty.el, off || locked); hide(r.bubble.el, off || closed || r.tix.on); hide(r.tix.el, isCash || locked || !cloud.me);
    hide(payout.parentNode, r.tix.on);
    turnBy.disabled = isCash; if (isCash) turnBy.value = 'min';
    payLabel.hidden = off || locked; addonCost.disabled = payLabel.hidden;
    hide(own, r.tix.on || payout.value !== 'own'); hide(pay.el, r.tix.on || payout.value !== '');
    const each = Math.max(0, +buyIn.value - (r.bounty.on ? +bounty.value : 0)) * (1 - (r.fee.on ? percent(fee) / 100 : 0)), need = +tix.value * +tixValue.value;
    tixHint.textContent = off || !(each > 0) ? tr`ไม่เก็บค่าเข้า เจ้าของห้องออกค่าตั๋วเอง ${fmt(need)} บาท` : tr`ต้องมีคนซื้อเข้ารวมราว ${Math.ceil(need / each)} ครั้งกองถึงพอค่าตั๋ว ถ้าขาดเจ้าของห้องออกเพิ่มเอง ถ้าเหลือครบราคาตั๋วจะแจกเพิ่มอีกใบ ไม่ครบให้คนที่ตกรอบคนสุดท้าย`;
    own.setCustomValidity(own.disabled || pctOk(percents(own.value)) ? '' : tr`ใส่เป็นเปอร์เซ็นต์รวมกันให้ได้ 100 เช่น 50/30/20`);
    bounty.max = Math.max(1, +buyIn.value || 1);
    r.bounty.el.querySelector('.opts small').textContent = tr(BOUNTY_HINT[mode.value]);
    r.ante.el.querySelector('.opts small').textContent = anteBy.value === 'all' ? tr`จ่ายเท่ากันทุกคน ยอดแต่ละ level แก้ได้ในตาราง blind` : tr`มือละ 1 BB คนอื่นไม่ต้องจ่าย`;
  };
  for (const x of [r.prize.box, r.tix.box, r.bounty.box, r.fee.box, tix, tixValue, bounty, fee, payout, own, buyIn, mode, anteBy]) { x.addEventListener('input', sync); x.addEventListener('change', sync); }
  setCash(cash);
  const ante = () => ({ anteFrom: r.ante.on ? val(anteFrom) : 0, anteBy: anteBy.value });
  return {
    ante,
    setAnte: a => { r.ante.box.checked = a.anteFrom > 0; if (a.anteFrom) anteFrom.value = a.anteFrom; anteBy.value = a.anteBy; for (const x of [r.ante.box, anteBy]) x.dispatchEvent(new Event('change')); },
    onAnte: fn => { for (const x of [r.ante.box, anteFrom, anteBy]) x.addEventListener('change', fn); },
    el: h('div', { class: 'rules' }, Object.values(r).map(x => x.el)), setCash,
    valid: () => [...document.querySelectorAll('#dlgBody .rules input')].every(x => x.disabled || x.matches('fieldset:disabled *') || x.reportValidity()),
    stackIs: n => { if (!ownAddon) addonStack.value = n; },
    read: () => ({
      sevenTwo: r.seven.on ? val(seven) : 0, bankSec: r.bank.on ? val(bank) : 0, bombEvery: r.bomb.on ? val(every) : 0,
      rakePct: r.rake.on ? percent(rake) : 0, feePct: r.fee.on ? percent(fee) : 0, rakeCap: val(rakeCap), earlyPct: r.early.on ? val(early) : 0, shuffleEvery: r.shuffle.on ? val(turn) : 0, shuffleBy: turnBy.value,
      bombBB: val(bombBB), runTwice: r.twice.on, rabbit: r.rabbit.on, straddle: r.straddle.on, hud: r.hud.on,
      ...ante(), breakEvery: r.rest.on ? val(breakEvery) : 0, breakMin: val(breakMin), lateUntil: r.late.on ? val(lateUntil) : 0,
      rebuyMax: r.rebuy.on ? val(rebuyMax) : 0, rebuyUntil: val(rebuyUntil), addonAt: r.addon.on ? val(addonAt) : 0, addonStack: val(addonStack),
      buyIn: r.prize.on ? val(buyIn) : 0, addonCost: val(addonCost), payout: percents(payout.value === 'own' ? own.value : payout.value), payTable: pay.read(),
      bountyMode: r.bounty.on ? mode.value : 'off', bounty: r.bounty.on ? val(bounty) : 0, bubble: r.bubble.on, tix: r.tix.on && cloud.me ? val(tix) : 0, tixValue: val(tixValue), tixDays: val(tixDays), split: r.split.on,
    }),
  };
}
// ตัวเลือกของเครื่องที่เปิดห้อง
const createStart = startForm(0, 0, () => maxSeats({ mode: isTour() && 'tournament', split: createRules.read().split })), createHost = {
  desk: ruleRow(tr`ให้เครื่องนี้คุมโต๊ะอย่างเดียว`, tr`ไม่กินที่นั่ง คุณเข้าเล่นและสั่งเกมจากมือถือด้วยบัญชีเดิม ต้องเปิดเครื่องนี้ค้างไว้และตั้งไม่ให้ sleep`, false),
};
$('hostBox').append(h('div', { class: 'rules' }, cloud.enabled && createHost.desk.el, createStart.els));
$('dealer').addEventListener('change', drawServer);
const createRules = rulesForm({ split: true, bankSec: 30, anteFrom: 3, breakEvery: 6, lateUntil: 4, buyIn: 100, payTable: savedPay() }, true);

// ตาราง blind ที่แก้ได้ แถวที่ fixed ลงไปแก้ไม่ได้แล้ว anteOf() = กติกา ante ตอนนี้ ถ้าทุกคนจ่ายจะแก้ยอดแต่ละ level ได้
function blindTable(start, startAntes, fixed, onEdit, anteOf) {
  let levels = [...start], antes = [...startAntes || []];
  const body = h('tbody'), el = h('div', { class: 'blinds' });
  const cell = (value, label, set) => h('input', { type: 'number', inputmode: 'numeric', value, 'aria-label': label, onchange: e => { set(Math.max(0, Math.min(1e9, Math.round(+e.target.value) || 0))); draw(); onEdit(); } });
  const draw = () => {
    const rule = anteOf();
    body.replaceChildren(...levels.map((sb, i) => {
      const ante = anteAt({ ...rule, levels, antes }, i);
      return h('tr', { class: fixed && i === fixed ? 'now' : '' }, h('td', {}, String(i + 1)),
        h('td', {}, i > fixed ? cell(sb, `Small blind level ${i + 1}`, n => {
          levels[i] = Math.max(levels[i - 1], n);
          for (let j = i + 1; j < levels.length; j++) levels[j] = Math.max(levels[j], levels[j - 1]); // blind ห้ามลดลง
        }) : fmt(sb)), h('td', {}, fmt(sb * 2)),
        h('td', {}, ante && rule.anteBy === 'all' && i >= fixed ? cell(ante, `Ante level ${i + 1}`, n => { antes[i] = n; }) : ante ? fmt(ante) : '–'));
    }));
    more.disabled = levels.length >= MAX_LEVELS; less.disabled = levels.length <= fixed + 1;
  };
  const step = (text, fn) => h('button', { type: 'button', class: 'btn small', onclick: () => { fn(); draw(); onEdit(); } }, text);
  const more = step(tr`เพิ่ม level`, () => levels.push(levels.at(-1) * 2)), less = step(tr`ลบ level ท้าย`, () => { levels.pop(); antes.length = Math.min(antes.length, levels.length); });
  el.append(h('table', {}, h('thead', {}, h('tr', {}, ['Level', 'Small', 'Big', 'Ante'].map(x => h('th', {}, x)))), body), h('div', { class: 'presets' }, more, less),
    h('p', { class: 'hint' }, tr`ถ้าเล่นเกิน level สุดท้าย blind จะเพิ่มเท่าตัวไปเรื่อยๆ`));
  draw();
  return { el, draw, get: () => levels, antes: () => levels.map((_, i) => antes[i] || 0), set: (list, extra = []) => { levels = [...list]; antes = [...extra]; draw(); } };
}
const levelInput = value => h('input', { type: 'number', inputmode: 'numeric', value, min: 1, max: 120, required: true });

// เวลาจบโดยประมาณ ตามจำนวนคน เปลี่ยนทันทีที่แก้ตาราง
const spanParts = min => { const m = Math.max(5, Math.round(min / 5) * 5), hr = Math.floor(m / 60); return [hr && tr`${hr} ชม.`, m % 60 && tr`${m % 60} นาที`].filter(Boolean); };
const span = min => spanParts(min).join(' ');
function etaBox() {
  const cells = h('div', { class: 'cells' }), el = h('div', { class: 'eta' }, h('b', {}, tr`น่าจะจบในราว`), cells, h('small', {}, tr`รวมพักเบรกแล้ว เป็นค่าประมาณ คลาดได้ราว 20%`));
  return { el, draw: c => {
    if (!(c.stack >= 1 && c.levelMin >= 1)) return; // กำลังพิมพ์อยู่
    cells.replaceChildren(...[4, 6, 8, 10].map(n => { const e = estimate(c, n); return h('div', {}, h('small', {}, tr`${n} คน`), h('b', {}, spanParts(e.min).map(x => h('span', {}, x))), h('small', {}, `level ${e.level}`)); }));
  } };
}
const allChips = v => v.players.reduce((a, p) => a + p.stack + p.total, 0) + (v.loose || 0); // ทุกโต๊ะ
// บรรทัดเดียวสำหรับห้องที่เปิดอยู่: ก่อนเริ่มใช้จำนวนคนตอนนี้ ระหว่างเล่นใช้ชิปและ level จริง
function etaText(c) {
  const v = view, on = v.phase === 'playing', at = min => new Date((on ? Date.now() : v.startAt) + min * 60000).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
  if (v.phase === 'finished') return '';
  if (!on) {
    const n = v.players.filter(p => p.conn).length;
    if (n < 2) return '';
    const e = estimate(c, n);
    return tr`ตอนนี้มา ${n} คน น่าจะจบในราว ${span(e.min)}${v.startAt ? tr` (ประมาณ ${at(e.min)} น.)` : ''} แถว level ${e.level}`;
  }
  const n = v.players.filter(p => p.stack + p.total > 0).length, chips = allChips(v);
  if (n < 2) return '';
  const e = estimateLeft(c, n, chips, v.level, v.levelLeft == null ? c.levelMin * 60000 : v.paused ? v.levelLeft : Math.max(0, levelEnd - performance.now())), min = e.min + (v.rest?.left ?? 0) / 60000;
  return min < 10 ? tr`ใกล้จบแล้ว` : tr`น่าจะจบในอีกราว ${span(min)} (ประมาณ ${at(min)} น.) แถว level ${e.level}`;
}

// ความเร็วทัวร์ในหน้าเปิดห้อง แก้ตัวเลขไหนเองก็กลายเป็น "กำหนดเอง"
const SPEED_NAME = { turbo: 'Turbo', normal: 'ปกติ', deep: 'Deep stack', mtt: 'MTT Deep', custom: 'กำหนดเอง' };
const createTour = (() => {
  const levelMin = levelInput(SPEEDS.normal.min), eta = etaBox(), radios = {}, mine = h('div', { class: 'slots' });
  let speed = 'normal', lastSb = 10, used = -1; // used = preset ของฉันช่องที่กำลังใช้
  let before = null; // blind และ ante ก่อนเลือกชุดที่มีค่าของตัวเอง ไว้คืนเมื่อกลับไปเลือกความเร็วธรรมดา
  const mark = (id, slot = -1) => { speed = id; radios[id].checked = true; used = slot; drawSlots(); };
  const put = ({ sb, ...ante }) => { lastSb = sb; $('sb').value = sb; createRules.setAnte(ante); };
  const fill = () => {
    const p = SPEEDS[speed];
    levelMin.value = p.min; $('stack').value = Math.min(1e7, p.bbs * lastSb * 2);
    table.set(levelsFor(speed, lastSb), antesFor(speed, lastSb));
  };
  const choose = id => {
    mark(id);
    if (id === 'custom') { details.open = true; return; }
    const { sb, ant } = SPEEDS[id];
    if (sb) { before ??= { sb: lastSb, ...createRules.ante() }; put({ sb, anteBy: 'all', anteFrom: ant.findIndex(Boolean) + 1 }); }
    else if (before) { put(before); before = null; }
    fill();
  };
  const own = () => { mark('custom'); syncForm(); };
  const table = blindTable(levelsFor('normal', 10), [], 0, own, createRules.ante);
  createRules.onAnte(table.draw);
  const details = h('details', {}, h('summary', {}, tr`ตาราง blind (แก้ได้)`), table.el);
  levelMin.addEventListener('input', own);

  // preset ของฉัน เก็บในเครื่องนี้ 3 ช่อง
  const KEY = 'poker-blinds' + profile;
  const slots = () => { let x; try { x = JSON.parse(store.get(KEY)); } catch { /* ข้อมูลเสีย */ } return [0, 1, 2].map(i => x?.[i]?.levels ? { ...x[i], ...cleanConfig({ ...x[i], mode: 'tournament' }) } : null); };
  const write = (i, v) => { store.set(KEY, JSON.stringify(slots().map((x, k) => k === i ? v : x))); drawSlots(); };
  const about = x => tr`${fmt(x.sb)}/${fmt(x.bb)} · ${fmt(x.stack)} ชิป · ทุก ${x.levelMin} นาที · ${x.levels.length} level` + (x.anteFrom ? ` · ante ${x.anteBy === 'all' ? tr`ทุกคน` : 'BB'}` : '');
  const read = () => ({ speed, levelMin: +levelMin.value, levels: table.get(), antes: table.antes() });
  function load(i) {
    const x = slots()[i];
    before ??= { sb: lastSb, ...createRules.ante() };
    put(x);
    levelMin.value = x.levelMin; $('stack').value = x.stack;
    table.set(x.levels, x.antes);
    mark('custom', i); syncForm();
  }
  function save(i) {
    const old = slots()[i], c = cleanConfig({ mode: 'tournament', sb: +$('sb').value, stack: +$('stack').value, ...read(), ...createRules.ante() });
    const name = h('input', { maxlength: 20, required: true, value: old?.name || `Preset ${i + 1}`, onfocus: () => name.select() });
    openDialog(h('h2', {}, old ? tr`บันทึกทับ "${old.name}"` : tr`บันทึก preset`), h('p', {}, about(c)),
      h('p', { class: 'hint' }, tr`เก็บ blind, ante, เวลาต่อ level และชิปเริ่มต้นไว้ในเครื่องนี้`),
      h('form', { class: 'stackv', onsubmit: e => {
        e.preventDefault();
        const { sb, stack, levelMin, levels, antes, anteFrom, anteBy } = c;
        used = i; write(i, { name: name.value.trim() || `Preset ${i + 1}`, sb, stack, levelMin, levels, antes, anteFrom, anteBy }); dlg.close();
      } }, h('label', { class: 'field' }, tr`ชื่อ preset`, name), h('button', { class: 'btn primary wide' }, tr`บันทึก`)));
  }
  function drawSlots() {
    const b = (text, cls, onclick, more) => h('button', { type: 'button', class: 'btn ' + cls, onclick, ...more }, text);
    mine.replaceChildren(...slots().map((x, i) => x
      ? h('div', { class: 'slot' }, b([h('b', {}, x.name), h('small', {}, about(x))], used === i ? 'on' : '', () => load(i), { 'aria-pressed': String(used === i) }),
        b(tr`บันทึกทับ`, 'small', () => save(i)), b(tr`ลบ`, 'small danger', () => { if (confirm(tr`ลบ preset "${x.name}" ไหม`)) { if (used === i) used = -1; write(i, null); } }, { 'aria-label': tr`ลบ ${x.name}` }))
      : b(tr`+ บันทึกค่าที่ตั้งอยู่ไว้ช่อง ${i + 1}`, 'wide free', () => save(i))));
  }

  const hint = { turbo: tr`5 นาที 75 BB`, normal: tr`10 นาที 100 BB`, deep: tr`15 นาที 200 BB`, mtt: tr`10 นาที 200 BB เริ่ม 50/100 ทุกคนจ่าย ante`, custom: tr`ตั้งเองทุกอย่าง` };
  $('tourBox').append(h('h3', {}, tr`ความเร็ว`),
    h('fieldset', { class: 'modes speeds' }, h('legend', { class: 'sr' }, tr`ความเร็ว`), Object.keys(SPEED_NAME).map(id => h('label', {},
      radios[id] = h('input', { type: 'radio', name: 'speed', value: id, checked: id === speed, oninput: () => choose(id) }), h('span', {}, h('b', {}, tr(SPEED_NAME[id])), hint[id])))),
    h('h3', {}, tr`Preset ของฉัน`), mine,
    h('label', { class: 'field' }, tr`Blind ขึ้นทุก (นาที)`, levelMin), h('div', { class: 'timing' }, eta.el, details));
  drawSlots();
  return {
    own, levelMin, read, eta,
    refill: () => { if (speed !== 'custom') fill(); },
    setSb: sb => {
      const by = sb / lastSb;
      lastSb = sb;
      if (before) before.sb = sb;
      if (speed === 'custom') table.set(table.get().map(x => Math.round(x * by)), table.antes().map(x => Math.round(x * by))); else fill();
    },
  };
})();
$('rulesBox').append(h('h3', {}, tr`กติกาเสริม`), createRules.el);

// สรุปกติกาเสริมที่เปิดอยู่
const ruleLines = c => [
  c.final && tr`Grand Final ของ ${monthName(c.final)}: คนที่อันดับดีสุด ${FINAL.seats} คนในห้องตอนเริ่มได้เล่น`,
  c.final && tr`ชิปตั้งต้น = ${fmt(FINAL.stack)} + คะแนนของเดือน × ${FINAL.per} ไม่มี rebuy`,
  c.sevenTwo && tr`ชนะด้วย 7-2 ต่างดอก ได้จากทุกคนในมือ คนละ ${c.sevenTwo} BB`,
  c.bombEvery && tr`Bomb pot ทุก ${c.bombEvery} มือ ลงคนละ ${c.bombBB} BB`,
  c.runTwice && tr`Run it twice: all-in แล้วเปิดสองรอบได้ ถ้าทุกคนในกองตกลง`,
  c.rabbit && tr`Rabbit: จบมือก่อนเปิดไพ่ครบ กดดูใบที่จะออกต่อได้`,
  c.rakePct && tr`Rake ${c.rakePct}% ของ pot${c.rakeCap ? tr` ไม่เกิน ${c.rakeCap} BB ต่อมือ` : ''} (จบก่อน flop ไม่หัก)`,
  c.straddle && tr`Straddle 2 BB: เปิดใช้ที่เมนูของแต่ละคน`,
  c.buyIn && tr`ค่าเข้า ${fmt(c.buyIn)}` + (c.bountyMode !== 'off' ? tr` (เป็นค่าหัว ${fmt(c.bounty)} แบบ ${tr(BOUNTY_NAME[c.bountyMode])})` : '') + (c.tix ? '' : tr` แบ่งรางวัล${c.payout.length ? ' ' + c.payout.join('/') : tr`ตามจำนวนคน` + (c.payTable ? ': ' + payText(c.payTable) : '')}`),
  c.tix && tr`Satellite: แจกตั๋วเข้างาน Onsite ใบละ ${fmt(c.tixValue)} บาท อย่างน้อย ${c.tix} ใบ เหลือคนเท่าจำนวนตั๋วแล้วจบเลย ได้คนละใบ ไม่ดูชิป`,
  c.tix && tr`เงินในกองครบราคาตั๋วอีกใบ แจกเพิ่มอีกใบ ที่เหลือให้คนที่ตกรอบคนสุดท้าย`,
  c.tix && tr`ตั๋วใช้ได้ ${c.tixDays} วัน กับงาน Onsite ของเจ้าของห้องนี้ โอนให้เพื่อนได้`,
  c.buyIn && c.bountyMode !== 'off' && `Bounty: ${tr(BOUNTY_HINT[c.bountyMode])}`,
  c.feePct && tr`Rake ${c.feePct}% หักจากกองรางวัลก่อนแบ่ง`,
  c.bubble && tr`Bubble protection: คนที่ตกรอบก่อนติดรางวัลพอดีได้ค่าเข้าคืน ไม่เกินรางวัลต่ำสุด`,
  c.anteFrom && (c.anteBy === 'all' ? tr`Ante ทุกคนจ่ายทุกมือ ตั้งแต่ level ${c.anteFrom} เริ่มที่คนละ ${fmt(anteAt(c, c.anteFrom - 1))}` : tr`Ante 1 BB จากคนที่เป็น big blind ตั้งแต่ level ${c.anteFrom}`),
  c.breakEvery && tr`พักเบรก ${c.breakMin} นาที ทุก ${c.breakEvery} level`,
  c.earlyPct && tr`Early bird: มาก่อนเริ่มได้ชิปเพิ่ม ${c.earlyPct}% (${fmt(Math.round(c.stack * c.earlyPct / 100))})`,
  c.split && tr`คนเกิน 10 แยกเป็น 2 โต๊ะ เหลือ 10 คนรวมกลับโต๊ะเดียว`,
  c.lateUntil && tr`เข้าสายได้ถึงจบ level ${c.lateUntil}`,
  c.rebuyMax && tr`ชิปหมดซื้อใหม่ได้คนละ ${c.rebuyMax} ครั้ง ถึงจบ level ${c.rebuyUntil}`,
  c.addonAt && tr`Add-on ${fmt(c.addonStack)} ชิป คนละครั้ง หลังจบ level ${c.addonAt}` + (c.buyIn ? tr` จ่าย ${fmt(c.addonCost)}` : ''),
  c.shuffleEvery && tr`สลับที่นั่งทุก ${c.shuffleEvery} ${c.shuffleBy === 'level' ? 'level' : tr`นาที`}`,
  c.bankSec && tr`เวลาสำรองคนละ ${c.bankSec} วินาที`,
  c.hud && tr`ดูสถิติบนโต๊ะ: แตะรูปใครก็เห็น VPIP และ PFR ของเกมนี้`,
].filter(Boolean);

const isTour = () => $('createForm').elements.mode.value === 'tournament';
for (const r of $('createForm').elements.mode) r.addEventListener('input', () => { if (isTour()) createTour.refill(); });
$('sb').addEventListener('input', () => { if (+$('sb').value >= 1) { const was = $('stack').value; createTour.setSb(Math.round(+$('sb').value)); if (!isTour()) $('stack').value = was; } });
$('stack').addEventListener('input', () => { if (isTour()) createTour.own(); });

function syncForm() {
  const tour = $('createForm').elements.mode.value === 'tournament', sb = Math.max(1, +$('sb').value || 1);
  $('tourBox').hidden = !tour; createTour.levelMin.disabled = !tour;
  createRules.stackIs($('stack').value);
  createRules.setCash(!tour);
  $('stackLabel').textContent = tour ? tr`ชิปเริ่มต้น` : tr`ชิปต่อการซื้อหนึ่งครั้ง`;
  $('stack').min = sb * 20;
  $('createHint').textContent = tr`Blind ${fmt(sb)}/${fmt(sb * 2)} เริ่มที่ ${fmt(Math.floor($('stack').value / sb / 2))} big blind`;
  if (tour) createTour.eta.draw({ stack: +$('stack').value, ...createTour.read(), ...createRules.read() });
}
$('createForm').addEventListener('input', syncForm);
$('createForm').addEventListener('submit', e => {
  e.preventDefault();
  const name = getName();
  if (!name) return;
  if (!createStart.check()) return;
  const v = id => +$(id).value;
  const { at, min } = createStart.read(), cfg = { mode: e.target.elements.mode.value, stack: v('stack'), sb: v('sb'), turnSec: v('turnSec'), ...createTour.read(), ...createRules.read() };
  if (isTour()) keepPay(cfg);
  const info = { cfg, startAt: at, startMin: min };
  if (useServer()) openOnServer(name, info, e.target.querySelector('button:not([type=button])')); else openHere(name, info);
});
// เครื่องนี้แจกไพ่เอง เก็บได้ทีละห้อง
function openHere(name, info) {
  const old = savedRoom();
  if (old && !confirm(tr`ห้อง ${old.code} ที่เปิดค้างไว้จะหายไป เปิดห้องใหม่เลยไหม`)) return;
  const code = newCode();
  if (meetFor?.kind === 'online') linkMeet({ room: code });
  enter(code, name, { desk: !createHost.desk.el.hidden && createHost.desk.on, ...info });
}
async function openOnServer(name, info, btn) {
  btn.disabled = true;
  try {
    const code = await openRoom(info);
    if (meetFor?.kind === 'online') linkMeet({ room: code });
    enter(code, name, null, false, false);
  } catch (e) {
    if (!e.status && !e.code) console.warn(e);
    openDialog(h('h2', {}, tr`เซิร์ฟเวอร์แจกไพ่ยังไม่ตอบ`), h('p', {}, tr`ลองเปิดห้องอีกครั้ง หรือให้เครื่องนี้แจกไพ่แทน ต้องเปิดหน้าเว็บนี้ค้างไว้จนเลิกเล่น และห้องนั้นไม่เก็บสถิติและอันดับ`),
      h('button', { class: 'btn primary wide', onclick: () => { dlg.close(); openHere(name, info); } }, tr`ให้เครื่องนี้แจกไพ่แทน`));
  } finally { btn.disabled = false; }
}
$('joinForm').addEventListener('submit', e => {
  e.preventDefault();
  const code = parseCode($('code').value);
  if (!code) return openDialog(h('p', {}, tr`รหัสห้องต้องมี 6 ตัว ลองดูจากลิงก์ที่เพื่อนส่งมา`));
  const name = getName();
  if (name) enter(code, name, null, false);
});
$('resume').addEventListener('click', resume);

function resume() {
  const saved = savedRoom();
  if (!saved) return showHome();
  if (cloud.enabled && !cloud.me) return showHome(tr`เข้าสู่ระบบก่อน แล้วกดกลับไปเปิดห้องต่อ เกมยังอยู่ครบ`);
  const mine = saved.state.players.find(p => p.token === token);
  enter(saved.code, cloud.me?.name || mine?.name || nameInput.value.trim() || tr`เจ้าห้อง`, { saved });
}

function enter(code, name, host, take = false, ask = !take) { // take = ย้ายที่นั่งจากเครื่องที่เปิดห้องมาเครื่องนี้ ask = ให้เลือกก่อนว่าจะเล่นหรือดู
  const Guest = onServer(code) ? ServerClient : Client;
  if (typeof Peer === 'undefined' && Guest === Client) { showHome(); return openDialog(h('p', {}, tr`โหลดระบบเชื่อมต่อไม่สำเร็จ เช็กอินเทอร์เน็ตแล้วรีเฟรชหน้านี้`)); }
  history.replaceState(null, '', location.pathname + location.search + '#' + code);
  $('home').hidden = true; $('room').hidden = false;
  closeScene(); hideClosing(); closingSaid = ''; onChat([]); faces.clear();
  view = null; barKey = null; plan = null; autoTurn = 0; seen = { hand: 0, board: 0, board2: 0 };
  for (const id of ['seats', 'ghosts', 'board', 'board2', 'potText', 'say', 'bar', 'bubbles', 'fly']) $(id).replaceChildren();
  $('crowd').hidden = true;
  buyers = []; buyersTill = 0;
  clearPot(); setPile(0);
  $('info').textContent = tr`ห้อง ${code}`;
  const opts = { code, token, name, onView, onStatus, onSay, onHistory, onSeason, onRecap, onChat, onFace, face: myFace(), theme: prefs.theme };
  onStatus('connecting');
  net = host ? new Host({ ...opts, ...host }) : new Guest({ ...opts, take, ask, onGate: g => { $('room').hidden = true; gate.show(g, code); } });
  keepAwake();
}

// ยังไม่มีที่ในห้องนี้: เลือกก่อนว่าจะเล่นหรือดู พร้อมอ่านกติกาของห้อง
const gate = gateUI({ h, root: $('gate'), lines: c => ruleLines(c), table: (c, level) => levelTable(c, level), prize: g => prizeText(g), start: g => startText(g), onBack: () => exit(),
  onPick: watch => { closeGate(); onStatus('connecting'); net.choose(watch); } });
function closeGate() { if (gate.on) { gate.close(); $('room').hidden = false; } }

async function keepAwake() {
  try { await navigator.wakeLock?.request('screen'); } catch { /* ไม่รองรับก็ข้าม */ }
}
document.addEventListener('visibilitychange', () => { if (net && document.visibilityState === 'visible') keepAwake(); });

const NOTICE = {
  connecting: 'กำลังเชื่อมต่อ…',
  relay: 'ต่อตรงไม่ได้ กำลังลองทางสำรอง…',
  slow: 'ยังต่อไม่ติด กำลังลองใหม่… ถ้านานเกินไปลองสลับ Wi-Fi กับเน็ตมือถือ',
  lost: 'หลุดจากห้อง กำลังต่อใหม่…',
  weak: 'สัญญาณสะดุด กำลังเช็กว่าฝั่งไหน…',
  weakme: 'เน็ตเครื่องนี้สะดุด กำลังรอสัญญาณ…',
  weakhost: 'เน็ตเครื่องนี้ปกติ แต่เจ้าห้องยังไม่ตอบ กำลังรอ…',
  allquiet: 'เพื่อนเงียบพร้อมกันทุกคน เน็ตของเครื่องเจ้าห้องนี้อาจสะดุด',
  notfound: 'ยังไม่เจอห้องนี้ เจ้าห้องอาจปิดหน้าเว็บอยู่ กำลังลองใหม่เรื่อยๆ',
  silent: 'เน็ตเครื่องนี้ปกติ แต่เซิร์ฟเวอร์ยังไม่ตอบ กำลังรอ…',
  dup: 'ห้องนี้ถูกเปิดอยู่ในแท็บอื่น ปิดแท็บนั้นแล้วรีเฟรชหน้านี้',
};
const BYE = {
  needlogin: 'ห้องนี้ต้องเข้าสู่ระบบก่อน แล้วกดเข้าห้องอีกครั้ง',
  verify: 'ตรวจบัญชีไม่สำเร็จ ลองเข้าห้องอีกครั้ง ถ้ายังไม่ได้ให้ออกจากระบบแล้วเข้าใหม่',
  watchfull: 'ผู้ชมเต็มแล้ว ลองใหม่อีกครั้งภายหลัง หรือกดเข้าห้องเพื่อเล่น',
  closed: 'เจ้าห้องปิดห้องแล้ว',
  gone: 'ไม่มีห้องนี้แล้ว เจ้าห้องอาจปิดไปแล้ว หรือรหัสไม่ถูก',
  kicked: 'เจ้าห้องเชิญคุณออกจากห้อง',
  rest: 'ห้องนี้ไม่มีใครเล่นมาพักใหญ่ เลยหยุดพักไว้ให้ กดเข้าห้องเมื่อพร้อม เกมยังอยู่ครบ',
  replaced: 'คุณเปิดห้องนี้ในอีกแท็บหรืออีกเครื่องแล้ว หน้านี้จึงหยุดทำงาน',
  same: 'แท็บนี้ใช้ตัวตนเดียวกับเจ้าห้อง ถ้าอยากเล่นอีกคนในเครื่องเดียวกัน ให้เติม ?p=2 ก่อนเครื่องหมาย # ในลิงก์',
};
// เจ้าห้องเปิดลิงก์จากอีกเครื่อง
function askTake(code) {
  history.replaceState(null, '', location.pathname + location.search);
  showHome();
  openDialog(h('h2', {}, tr`ย้ายมาเล่นที่เครื่องนี้ไหม`), h('p', {}, tr`บัญชีนี้เปิดห้องอยู่ที่อีกเครื่องหนึ่ง ถ้าย้ายมา ที่นั่ง ชิป และไพ่จะมาอยู่ที่นี่ ส่วนเครื่องนั้นจะคุมโต๊ะอย่างเดียว ต้องเปิดหน้าเว็บค้างไว้เหมือนเดิม`),
    h('button', { class: 'btn primary wide', onclick: () => { dlg.close(); enter(code, cloud.me?.name || getName(), null, true); } }, tr`ย้ายมาเล่นที่นี่`));
}
function onStatus(s) {
  if (s === 'sameuser') return askTake(net.code);
  if (s === 'ended') return exit(tr`คุณสั่งปิดห้องจากอีกเครื่องแล้ว`);
  if (s === 'weakhost' && net?.server) s = 'silent';
  if (BYE[s]) { if (s !== 'rest') history.replaceState(null, '', location.pathname + location.search); return showHome(tr(BYE[s])); } // ห้องที่พักไว้ยังอยู่ หน้าแรกจึงเหลือรหัสกับปุ่มเข้าห้อง
  $('notice').hidden = !NOTICE[s];
  $('notice').textContent = tr(NOTICE[s] || '');
  gate.note(tr(NOTICE[s] || ''));
}

// ---------- วาดโต๊ะ ----------

// ตำแหน่ง % ของช่อง 0-5 (0 = เรา) ช่อง 6-9 สะท้อนซ้ายขวา: [แนวตั้ง x,y, แนวนอน x,y]
const SEAT = [[50, 90, 50, 87], [11.5, 75.5, 26, 87], [11, 57.5, 8, 65], [11, 39.5, 8, 35], [12.5, 21.5, 26, 13], [50, 10.5, 50, 12]];
const BET = [[57, 74, 53, 69], [32, 76, 30, 69], [32, 60.5, 20, 62], [31, 34.5, 20, 40], [34, 26.5, 30, 31], [55, 20.5, 53, 28.5]];
const GHOST = [[50, 90, 50, 89], [7, 76, 26, 96], [7, 58, 3.5, 66], [7, 40, 3.5, 35], [7, 22, 26, 4], [50, 4, 50, 4]]; // นอกขอบโต๊ะ
const up = slot => slot > 5 ? 10 - slot : slot; // 0 = ล่างสุด 5 = บนสุด
function pos(list, slot) {
  const m = slot > 5, [a, b, c, d] = list[up(slot)];
  return { '--px': (m ? 100 - a : a) + '%', '--py': b + '%', '--lx': (m ? 100 - c : c) + '%', '--ly': d + '%' };
}

const SUIT = { s: ['♠', 'โพดำ'], h: ['♥', 'โพแดง'], d: ['♦', 'ข้าวหลามตัด'], c: ['♣', 'ดอกจิก'] };
function card(c, cls = '') {
  if (!c) return h('div', { class: 'card back ' + cls });
  const r = c[0] === 'T' ? '10' : c[0];
  return h('div', { class: `card ${c[1]} ${cls}`, role: 'img', 'aria-label': r + ' ' + tr(SUIT[c[1]][1]) },
    h('b', {}, r), h('i', {}, SUIT[c[1]][0] + '\uFE0E'));
}

let placed = new Set(); // คนที่เพิ่งลงเงินในภาพนี้ กองชิปหน้าเขารอให้ชิปวิ่งมาถึงก่อน
function onView(v) {
  // สลับไปดูอีกโต๊ะ หรือแยก/ย้าย/รวมโต๊ะ: เป็นคนละภาพกัน ไม่ต้องต่อท่าจากภาพเดิม
  const old = view, jump = !!old && old.tb !== v.tb, prev = jump ? null : old, t = performance.now();
  view = v;
  closeGate(); // หลุดตอนเลือกอยู่ แล้วกลับมาพบว่ามีที่นั่งแล้ว
  if (v.watch) cloud.used('watch');
  if (jump) { seen = { hand: v.handNo, board: v.board.length + (v.rabbit?.cards?.length || 0), board2: v.board2?.length || 0 }; $('fly').replaceChildren(); for (const el of $('bubbles').querySelectorAll('.bubble')) el.remove(); closeScene(); }
  turnEnd = t + (v.turnLeft ?? 0);
  levelEnd = t + (v.levelLeft ?? 0);
  startEnd = t + (v.startLeft ?? 0); goEnd = t + (v.goLeft ?? 0);
  dealEnd = t + (v.deal?.left ?? 0);
  keepEnd = t + (v.keepLeft ?? 0);
  restEnd = t + (v.rest?.left ?? v.waitLeft ?? 0);
  if (me()?.seat != null && !old?.players.some(p => p.id === old.me && p.seat != null)) train.sat();
  const auto = planned(v);
  if (v.players.some(isChamp)) loadClips();
  for (const [name, wait] of soundsFor(prev, v)) if (!auto || name !== 'turn') play(name, wait);
  if (jump && v.opts && !auto) play('turn');
  if (v.opts && (prev?.turnNo !== v.turnNo || prev.bankOn !== v.bankOn)) warned = Infinity;
  if (v.opts && !auto && prev?.turnNo !== v.turnNo) buzz();
  if (auto) playPlan(auto, v.turnNo);
  const same = prev?.handNo === v.handNo, bets = same ? prev.players.filter(p => p.bet && p.seat != null).map(p => ({ at: betSpot(p), n: chipsIn(p.bet, BET_CHIPS) })) : [];
  const put = prev && prefs.anim && !still.matches && !document.hidden ? v.players.filter(p => p.seat != null && p.bet > (same && prev.players.find(q => q.id === p.id)?.bet || 0)) : [];
  if (!same) $('fly').replaceChildren(); // หน้าต่างที่ถูกบังไว้อาจมีชิปของมือก่อนค้างอยู่
  placed = new Set(put.map(p => p.id));
  const bought = addonBuys(prev, v);
  if (bought.length) { buyersTill = t + 3500; setTimeout(() => view && drawBuyers(), 3550); }
  render();
  bought.filter(p => p.seat != null).forEach((p, i) => coins(p, i * COIN_GAP));
  placed.clear();
  for (const p of put) fly(Math.min(5, chipsIn(p.bet, BET_CHIPS)), BET_HIGH, [[spot(SEAT, p.seat), 0], [betSpot(p), 260]]);
  moveChips(prev, v, bets);
  scenes(prev, v);
  if (old) moved(old, v);
}

// ---------- add-on ----------

// เหรียญเด้งขึ้นจากหัวคนที่เพิ่งซื้อ อยู่ใน #bubbles เพราะ #fly ถูกล้างตอนแจกมือใหม่
function coins(p, wait) {
  if (!prefs.anim || still.matches || document.hidden) return;
  const el = h('div', { class: 'coins', style: { ...pos(SEAT, (p.seat - (me()?.seat ?? 0) + MAX_SEATS) % MAX_SEATS), '--wait': wait + 'ms' }, 'aria-hidden': 'true' },
    [0, 1, 2].map(i => h('i', { style: { '--i': i } }, h('u'))), h('b', {}, '+' + amt(view.cfg.addonStack)));
  $('bubbles').append(el);
  setTimeout(() => el.remove(), 2200 + wait);
}

// กลางโต๊ะบอกว่าใครซื้อแล้วบ้าง คนล่าสุดอยู่หน้า ขึ้นตลอดช่วงซื้อ และค้างต่ออีกนิดหลังคนสุดท้ายซื้อถ้ายังไม่เปิดไพ่กลาง
const BUYERS = 6;
let buyers = [], buyersTill = 0;
function drawBuyers() {
  const v = view, box = $('buyers'), ids = v.players.filter(p => p.addon).map(p => p.id);
  buyers = [...ids.filter(id => !buyers.includes(id)).reverse(), ...buyers.filter(id => ids.includes(id))];
  const on = v.phase === 'playing' && !v.paused && !v.deal && (v.rest ? !!v.rest.addon : !v.board.length && performance.now() < buyersTill);
  box.hidden = !on;
  $('say').hidden = on;
  const key = on ? 'on,' + buyers.join() : '';
  if (on && key === box.dataset.key) return; // รายชื่อเดิม ไม่วาดซ้ำ ไม่งั้นชื่อเด้งใหม่ทุกครั้งที่วาดโต๊ะ
  const had = (box.dataset.key || '').split(',');
  box.dataset.key = key;
  box.replaceChildren(...(on ? [h('b', {}, buyers.length ? tr`ซื้อ add-on แล้ว ${buyers.length} คน` : tr`ช่วงซื้อ add-on`),
    ...(buyers.length ? [h('div', {}, buyers.slice(0, BUYERS).map(id => h('span', { class: had.includes(id) ? '' : 'new' }, h('u'), h('span', {}, player(id).name))), buyers.length > BUYERS && h('em', {}, `+${buyers.length - BUYERS}`))] : [])] : []));
}

// ---------- กองชิป ----------

const still = matchMedia('(prefers-reduced-motion: reduce)');
const middle = el => { const r = el.getBoundingClientRect(), t = $('table').getBoundingClientRect(); return [r.x + r.width / 2 - t.x, r.y + r.height / 2 - t.y]; };
const chipSize = () => parseFloat(getComputedStyle($('table')).getPropertyValue('--c')) || 15;
const BET_CHIPS = 12, BET_HIGH = 4, POT_CHIPS = 30, POT_HIGH = 6; // กองใหญ่สุดกี่เหรียญ และตั้งสูงได้กี่เหรียญ
// จำนวนเหรียญโตตามยอดเทียบกับ big blind: 1 BB = 3, 6 BB = 7, 20 BB = 11, 100 BB = 16
const chipsIn = (n, most) => n > 0 ? Math.min(most, Math.max(1, Math.round(.4 + 2.4 * Math.log2(1 + n / view.bb)))) : 0;

function pile(n, high) {
  return h('span', { class: 'pile', 'aria-hidden': 'true' }, Array.from({ length: Math.ceil(n / high) }, (_, c) =>
    h('span', {}, Array.from({ length: Math.min(high, n - c * high) }, () => h('i', { class: 'chip c' + c % 5 })))));
}
// จุดบนโต๊ะ (px) ของตำแหน่งใน SEAT หรือ BET
function spot(list, seat) {
  const p = pos(list, (seat - (me()?.seat ?? 0) + MAX_SEATS) % MAX_SEATS), l = document.documentElement.classList.contains('wide'), t = $('table');
  return [parseFloat(p[l ? '--lx' : '--px']) * t.clientWidth / 100, parseFloat(p[l ? '--ly' : '--py']) * t.clientHeight / 100];
}
const betSpot = p => { const el = document.querySelector(`[data-bet="${p.id}"] .pile`); return el ? middle(el) : spot(BET, p.seat); };
const potSpot = () => { const el = $('pile').firstChild || $('potText'); return el.getClientRects().length ? middle(el) : middle($('center')); };

// กองชิปเคลื่อนตามเส้นทาง [[จุด, เวลา ms], …] เหรียญบนสุดออกก่อน แล้วไปตั้งเป็นกองที่ปลายทาง
function fly(n, high, path, wait = 0) {
  const c = chipSize(), cols = Math.ceil(n / high);
  for (let k = 0; k < n; k++) {
    const col = Math.floor(k / high), late = (n - 1 - k) * Math.min(24, 260 / n), end = path.at(-1)[1] + late;
    const x = (col - (cols - 1) / 2) * c * .86, y = -(k % high) * c * .2 + c * .3;
    const at = ([a, b], more) => ({ transform: `translate(${a + x}px, ${b + y}px)`, opacity: 1, easing: 'cubic-bezier(.4, 0, .2, 1)', ...more });
    const el = h('i', { class: 'chip c' + col % 5 });
    $('fly').append(el);
    el.animate([at(path[0][0], { offset: 0 }), at(path[0][0], { offset: late / end }), ...path.slice(1).map(([p, ms], i) => at(p, { offset: Math.min(1, (ms + late) / end), ...(path.length > 2 && i === path.length - 2 && { opacity: 0 }) }))],
      { duration: end, delay: wait }).onfinish = () => el.remove();
  }
}

// กองกลาง = ชิปที่เข้ากองแล้ว ไม่รวมที่ยังวางหน้าแต่ละคน
const collected = v => v.street && v.street !== 'end' ? v.pots.reduce((a, b) => a + b, 0) : 0;
function setPile(n) { if (+$('pile').dataset.n !== n) { $('pile').dataset.n = n; $('pile').replaceChildren(...(n ? [pile(n, POT_HIGH)] : [])); } }
let potKey = '', potSteps = [];
const potStep = (ms, fn) => potSteps.push(setTimeout(fn, ms));
function clearPot() { potSteps.forEach(clearTimeout); potSteps = []; potKey = ''; }

// ลงเงิน: ชิปวิ่งจากที่นั่งไปวางหน้าตัวเอง จบรอบ: ไหลเข้ากองกลาง จบมือ: กองกลางวิ่งไปหาคนชนะ
function moveChips(prev, v, bets) {
  const key = v.handNo + v.street, live = prefs.anim && !still.matches && !document.hidden && !!prev && !!v.street;
  if (live && key === potKey) return; // ภาพเดิมของช่วงนี้ ปล่อยให้ที่กำลังวิ่งอยู่จบก่อน
  clearPot();
  const n = chipsIn(collected(v), POT_CHIPS), seated = v.players.filter(p => p.seat != null);
  if (!live || (prev.handNo === v.handNo && !prev.street)) return setPile(n);
  if (prev.handNo !== v.handNo) { // มือใหม่: ante และ bomb pot เข้ากองกลางเลย
    const all = seated.filter(p => p.inHand && p.total > p.bet), from = all.length ? all : n ? seated.filter(p => p.last === 'BB') : [];
    if (from.length) { for (const p of from) fly(2, 2, [[spot(SEAT, p.seat), 0], [potSpot(), 420]]); potStep(400, () => setPile(n)); } else setPile(n);
    potKey = key;
    return;
  }
  const ended = v.street === 'end' && prev.street !== 'end', swept = bets.length > 0 && !v.players.some(p => p.bet);
  if (!ended && !swept) return setPile(v.street === 'end' ? 0 : n);
  potKey = key;
  const pot = potSpot();
  if (swept) { for (const b of bets) fly(b.n, BET_HIGH, [[b.at, 0], [pot, 400]]); potStep(430, () => setPile(ended ? chipsIn(v.result?.pot, POT_CHIPS) : n)); }
  if (!ended) return;
  const won = {}, wait = awardAt(v);
  for (const w of v.result?.wins || []) won[w.id] = (won[w.id] || 0) + (w.amount || 0);
  potStep(wait, () => {
    setPile(0);
    const total = Object.values(won).reduce((a, b) => a + b, 0), chips = chipsIn(v.result?.pot, POT_CHIPS);
    for (const [id, got] of Object.entries(won)) {
      const p = player(id);
      if (p?.seat != null) fly(Math.max(2, Math.round(chips * got / total)), POT_HIGH, [[pot, 0], [spot(BET, p.seat), 480], [spot(BET, p.seat), 1250], [spot(SEAT, p.seat), 1600]]);
    }
  });
}

// ---------- เลือกล่วงหน้า ----------

const planKey = v => v.handNo + v.street;
const owed = (v, my) => Math.min(my.stack, Math.max(0, v.curBet - my.bet));

// ถึงตาแล้วและสิ่งที่เลือกไว้ยังใช้ได้ คืนคำสั่งที่ต้องเล่น ถ้ามีคน raise เพิ่ม แผน call/check เดิมจะถูกยกเลิก
function planned(v) {
  const my = v.players.find(p => p.id === v.me);
  if (!plan || my?.tb != null) return null; // กำลังดูอีกโต๊ะ แผนของโต๊ะตัวเองยังอยู่
  if (!prefs.preAct || plan.key !== planKey(v) || !my?.inHand || my.folded || (plan.kind === 'match' && owed(v, my) > plan.n)) { plan = null; return null; }
  if (!v.opts || v.paused) return null;
  const { kind } = plan;
  plan = null;
  return !v.opts.toCall ? 'check' : kind === 'fold' ? 'fold' : 'call';
}

function playPlan(a, turnNo) {
  autoTurn = turnNo;
  setTimeout(() => net?.do({ t: 'act', a, turnNo }), 350);
  // ส่งไม่ถึงเจ้าห้อง: คืนปุ่มให้กดเอง
  setTimeout(() => { if (autoTurn === turnNo) { autoTurn = 0; if (view) { barKey = null; render(); } } }, 2500);
}

function planButtons(v, my) {
  const n = owed(v, my), key = planKey(v);
  const pick = (kind, text) => {
    const on = plan?.kind === kind;
    return h('button', { class: 'btn plan' + (on ? ' on' : ''), 'aria-pressed': String(on), onclick: () => { plan = on ? null : { key, kind, n }; drawBar(); } }, text);
  };
  return h('div', { class: 'acts' }, pick('fold', n ? 'Fold' : 'Check/Fold'), pick('match', n ? `Call ${amt(n)}` : 'Check'));
}

const player = id => view.players.find(p => p.id === id);
const me = () => player(view.me);

// ---------- เลือกใบที่จะโชว์ ----------

const EYE = '👁\uFE0F';
const canPick = my => !!view.street && my.inHand && !my.show && my.cards.length === 2;
function pick(i) {
  const my = me();
  if (!my || !canPick(my) || (view.street === 'end' && my.pick[i])) return;
  const on = !my.pick[i];
  my.pick = my.pick.map((x, k) => k === i ? on : x); // ขึ้นทันที ไม่รอเจ้าห้องตอบ
  net.do({ t: 'show', i, on });
  if (!net.isHost) render();
}
const pickLabel = (my, i) => `${view.street === 'end' ? tr`โชว์` : tr`เลือกโชว์ตอนจบมือ`} ${tiny(my.cards[i]).textContent}`;
// แตะไพ่ตัวเองบนโต๊ะเพื่อเลือก ใบที่เลือกมีรูปตาติดมุม
function pickable(el, my, i) {
  if (my.pick?.[i] || my.show) el.append(h('span', { class: 'eye', title: view.street === 'end' ? tr`เพื่อนเห็นใบนี้` : tr`จะโชว์ใบนี้ตอนจบมือ` }, EYE));
  if (!canPick(my)) return;
  el.classList.add('pick');
  for (const [k, v] of Object.entries({ role: 'button', tabindex: 0, 'aria-pressed': String(!!my.pick[i]), 'aria-label': pickLabel(my, i) })) el.setAttribute(k, v);
  el.addEventListener('click', () => pick(i));
  el.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(i); } });
}
function pickRow(my) {
  const end = view.street === 'end';
  return h('div', { class: 'pickrow' }, h('span', {}, end ? tr`โชว์ให้เพื่อนดู` : tr`โชว์ตอนจบมือ`),
    my.cards.map((c, i) => h('button', { class: 'btn small' + (my.pick[i] ? ' on' : ''), 'aria-pressed': String(my.pick[i]), 'aria-label': pickLabel(my, i), disabled: end && my.pick[i], onclick: () => pick(i) }, tiny(c), my.pick[i] && ' ' + EYE)));
}

let peek = null; // กำลังดูสถิติของใคร { id, stay } stay = แตะค้างไว้ ไม่ใช่แค่ชี้

// โอกาสชนะของแต่ละคน ตัวเลขเปลี่ยนหลังไพ่กลางพลิกเสร็จ ไม่งั้นรู้ผลก่อนเห็นไพ่
let odds = {};
function oddsFor(v) {
  const n = v.board.length + (v.board2?.length || 0), key = `${v.handNo}/${[...v.board, ...(v.board2 || [])]}`;
  if (key !== odds.key || !odds.list) {
    const list = prefs.odds ? tableOdds(v) : null;
    if (!list) return (odds = {}).list;
    if (prefs.anim && odds.list && odds.hand === v.handNo && n > odds.n) {
      odds.at ??= Date.now() + (n - odds.n > 1 ? 700 : 480);
      const left = odds.at - Date.now();
      if (left > 0) { clearTimeout(odds.timer); odds.timer = setTimeout(() => view && render(), left + 10); return odds.list; }
    }
    odds = { key, list, n, hand: v.handNo };
  }
  return prefs.odds ? odds.list : null;
}
const sum = list => list.reduce((a, x) => a + x, 0);
const pct = list => list.map(x => x > 0 && x < .005 ? '<1' : x < 1 && x >= .995 ? '>99' : Math.round(x * 100)).join(' / ') + '%';

function render() {
  const v = view, my = me(), offset = my?.seat ?? 0;
  const dealt = v.handNo !== seen.hand && v.street;
  if (dealt) seen = { hand: v.handNo, board: 0, board2: 0 };

  document.title = v.opts ? tr`● ตาคุณแล้ว · The Final Table` : tr`ห้อง ${net.code} · The Final Table`;
  drawInfo();
  drawTables();

  // ที่นั่ง
  const nodes = [], bets = [], gone = [], winners = new Map((v.street === 'end' && v.result?.wins || []).map(w => [w.id, w]));
  const runs = v.street === 'end' && v.result ? v.result.runs || [v.result.wins] : [], bounty = v.street === 'end' ? v.result?.bounty : null;
  const marker = ws => { const hits = new Set(ws.flatMap(w => w.cards)); return c => hits.size && c ? (hits.has(c) ? 'hit' : 'dim') : ''; };
  const mark = marker(runs.flat());
  const ended = v.street === 'end', medals = chipRanks(v), spot = v.street ? positions(v.players, v.btn)[v.me] : null;
  const chance = oddsFor(v), best = chance && Math.max(...Object.values(chance).map(c => sum(c)));
  const canSit = v.canSeat && my?.seat == null && my?.tb == null && (v.cfg.mode === 'cash' || v.phase === 'lobby' || !my);
  for (let seat = 0; seat < MAX_SEATS; seat++) {
    const slot = (seat - offset + MAX_SEATS) % MAX_SEATS, p = v.players.find(x => x.seat === seat);
    if (p && haunts(v, p)) { if (prefs.ghosts) gone.push({ p, slot }); continue; }
    if (!p) {
      if (!canSit && v.cfg.mode !== 'cash' && v.phase !== 'lobby') continue; // ทัวร์ปิดรับแล้ว ไม่ต้องมีวงที่ว่างให้รก
      nodes.push(h('button', {
        class: 'seat empty', style: pos(SEAT, slot), disabled: !canSit, 'aria-label': canSit ? tr`นั่งเล่น ระบบสุ่มที่ให้` : tr`ที่ว่าง`,
        onclick: () => net.do({ t: 'sit' }),
      }, canSit ? tr`นั่ง` : ''));
      nodes.at(-1).up = -1;
      continue;
    }
    const win = winners.get(p.id), medal = medals[p.id];
    const cls = ['seat', slot > 5 && 'flip', up(slot) === 1 && 'low', slot === 5 && 'top', p === my && 'me', p.folded && 'folded', (p.show || (ended && (p === my ? p.pick?.some(Boolean) : p.cards.some(Boolean)))) && 'shown', v.turn === p.id && 'turn', win && 'win', p.cards.some(Boolean) && 'open',
      (p.place > 1 || (v.street ? !p.inHand : !p.conn || p.sitOut)) && 'away'].filter(Boolean).join(' '); // folded, away = ไม่ได้ลุ้นมือนี้ ป้ายจาง
    const muck = p.folded && p !== my && !p.show && !p.cards.some(Boolean), buys = 1 + (p.buys || 0); // muck = ไม่มีไพ่ให้เห็น มีตรา FOLD แทน
    const tag = win ? '+' + amt(win.amount + (bounty?.id === p.id ? bounty.total : 0))
      : bounty?.paid[p.id] ? '−' + amt(bounty.paid[p.id])
      : p.place ? (p.place > 1 && v.rebuyOpen ? tr`ชิปหมด` : tr`อันดับ ${p.place}`)
      : !p.conn ? tr`หลุด` : p.sitOut ? tr`พัก`
      : chance?.[p.id] ? '' : p.allIn && p.inHand ? 'All-in' : v.street && !p.inHand ? (p.stack ? tr`รอแจก` : tr`ชิปหมด`) : muck ? '' : p.last;
    nodes.push(h('div', { class: cls, style: pos(SEAT, slot), 'data-id': p.id },
      h('div', { class: 'hole' }, muck ? h('span', { class: 'muck' }, 'FOLD') : p.cards.map((c, i) => {
        const el = card(c, (dealt ? 'new ' : '') + mark(c));
        if (p === my) pickable(el, my, i);
        return el;
      })),
      h('div', { class: 'pw' }, v.turn === p.id && h('i', { id: 'timer', class: 'ring' + (v.bankOn ? ' bank' : '') }), faceOf(p), crownOf(p) > 0 && fallen !== v.handNo + p.id && crown(h, { 'aria-label': badgeText(p), 'aria-expanded': String(peek?.id === p.id) }, crownOf(p)), v.turn === p.id && h('b', { id: 'secs', class: v.bankOn ? 'bank' : '', 'aria-hidden': 'true' }), p.hud && h('button', { class: 'peekbtn peeks', 'aria-label': tr`สถิติของ ${p.name}`, 'aria-expanded': String(peek?.id === p.id) }), h('div', { class: 'plate' },
        h('span', { class: 'nm' }, medal && h('b', { class: 'medal m' + medal, title: tr`ชิปมากเป็นที่ ${medal}` }, String(medal)), p.name), h('span', { class: 'st', title: prefs.showBB ? tr`แตะเพื่อดูเป็นจำนวนชิป` : tr`แตะเพื่อดูเป็น BB`, style: { '--len': amt(p.stack).length } }, amt(p.stack))),
        v.money && ['fixed', 'pko'].includes(v.cfg.bountyMode) && p.head > 0 && h('span', { class: 'head', title: tr`ค่าหัว` }, fmt(p.head)),
        v.btn === seat && h('span', { class: 'dealer', title: tr`ปุ่มเจ้ามือ` }, 'D'),
        badgesOf(p),
        p === my && h('span', { class: 'mine-info' }, spot && h('span', { class: 'spot', title: tr`ตำแหน่งของคุณ` }, spot),
          v.phase === 'playing' && v.cfg.bankSec > 0 && p.place == null && h('span', { id: 'bank', title: tr`เวลาสำรองของคุณ (วินาที)` }))),
      (tag || buys > 1 || chance?.[p.id]) && h('div', { class: 'under' },
        chance?.[p.id] && !tag && h('span', { class: 'odds' + (sum(chance[p.id]) > best - 1e-9 ? ' lead' : ''), title: tr`โอกาสชนะ` }, pct(chance[p.id])), tag && h('span', { class: 'tag' + (win ? ' good' : '') }, tag),
        buys > 1 && !win && h('span', { class: 'buys', title: tr`ซื้อไป ${buys} ครั้ง รวม ${fmt(p.bought)} ชิป` }, tr`ซื้อ ${buys}`))));
    nodes.at(-1).up = up(slot);
    if (p.bet) bets[up(slot) * 2 + (slot > 5)] = h('div', { 'data-bet': p.id, class: 'bet' + (slot % 5 ? '' : ' side') + (p === my ? ' own' : '') + (placed.has(p.id) ? ' new' : ''), style: pos(BET, slot) }, pile(chipsIn(p.bet, BET_CHIPS), BET_HIGH), amt(p.bet));
  }
  drawGhosts(gone);
  nodes.sort((a, b) => a.up - b.up); // ที่นั่งแถวบนทับแถวล่าง ป้ายใต้ชื่อจึงไม่โดนไพ่ของคนถัดไปบัง
  $('seats').replaceChildren(...nodes, ...bets.filter(Boolean)); // แถวบนทับกองชิปของแถวล่าง ยอดจึงอ่านออกเสมอ
  drawPeek();

  // กลางโต๊ะ
  const row = (id, cards, m) => {
    const key = cards.map(c => c + m(c)).join();
    if (key === $(id).dataset.key && seen[id] === cards.length) return; // ไพ่เดิม ไม่วาดซ้ำ ไม่งั้นจังหวะพลิกไพ่ขาดตอน
    $(id).dataset.key = key;
    $(id).replaceChildren(...cards.map((c, i) => card(c, (i >= seen[id] ? 'new ' : '') + m(c))));
    seen[id] = cards.length;
  };
  const extra = v.rabbit?.cards || [], base = v.board.length;
  row('board', [...v.board, ...extra], marker(runs[0] || []));
  if (extra.length) [...$('board').children].slice(base).forEach(el => el.classList.add('rabbit'));
  row('board2', v.board2 || [], marker(runs[1] || []));
  $('table').classList.toggle('twice', !!v.board2);
  const total = v.street === 'end' ? v.result?.pot : v.pot;
  const more = [v.pots.length > 1 && `(${v.pots.map(amt).join(' + ')})`, v.street === 'end' && v.result?.rake && `· rake ${amt(v.result.rake)}`].filter(Boolean).join(' ');
  $('potText').replaceChildren(...(total ? [`Pot ${amt(total)} `, more && h('span', { class: prefs.digits || (amt(total) + more).length > 20 ? 'low' : '' }, more)] : []).filter(Boolean));
  const named = prefs.handName && my?.cards[0] && v.board.length >= 3 && !v.board2 && v.street !== 'end';
  $('made').hidden = !named;
  $('made').textContent = named ? bestHand([...my.cards, ...v.board]).name : '';
  $('say').textContent = centerText();
  drawBuyers();
  $('inviteBtn').classList.toggle('late', v.phase !== 'lobby');

  $('crowd').hidden = !v.watchers?.length;
  $('crowd').textContent = `👀 ${v.watchers?.length}`;
  $('crowd').setAttribute('aria-label', tr`ผู้ชม ${v.watchers?.length} คน`);

  drawBar();
  tickClock();
}

// ---------- คนตกรอบกลายเป็นผี ----------

// ตกรอบทัวร์แล้วและไม่มีไพ่ในมือที่กำลังดูผลอยู่
const haunts = (v, p) => p.place > 1 && (!v.street || !p.inHand || (v.street === 'end' && !!(v.rest || v.deal || v.waitLeft != null)));
const ghostName = p => (lang === 'en' ? GHOSTS_EN : GHOSTS)[p.boo ?? p.place % GHOSTS.length]; // [ชื่อผี, ผวนกลับ]
const EYES = '<ellipse cx="14.5" cy="18" rx="2.5" ry="3.3"/><ellipse cx="25.5" cy="18" rx="2.5" ry="3.3"/><g fill="#fff"><circle cx="15.4" cy="16.7" r=".95"/><circle cx="26.4" cy="16.7" r=".95"/></g>';
const MOODS = [
  EYES + '<path d="M17 24q3 3.2 6 0" fill="none" stroke="#2b3040" stroke-width="1.6" stroke-linecap="round"/>',
  EYES + '<ellipse cx="20" cy="25.4" rx="2.3" ry="2.9"/><path d="M18.4 26.4q1.6-1.5 3.2 0a2 2 0 0 1-3.2 0" fill="#ff8fa3"/>',
  '<g fill="none" stroke="#2b3040" stroke-width="1.8" stroke-linecap="round"><path d="M12 18.6q2.5-3.4 5 0M23 18.6q2.5-3.4 5 0M17 23.6q3 3.6 6 0"/></g>',
].map(face => `<svg viewBox="0 0 40 46" aria-hidden="true"><path d="M6 27c-3-.6-4.6 1.5-3.6 4 .8 1.8 2.6 1.6 3.6.6M34 27c3-.6 4.6 1.5 3.6 4-.8 1.8-2.6 1.6-3.6.6" fill="#fff" stroke="#98a2b8"/><path d="M6 42V19a14 14 0 0 1 28 0v23q-2.3 3-4.7 0t-4.7 0-4.6 0-4.7 0-4.6 0-4.7 0z" fill="#fff" stroke="#98a2b8"/><g fill="#ffb3c1"><ellipse cx="10.6" cy="23.4" rx="2.3" ry="1.5"/><ellipse cx="29.4" cy="23.4" rx="2.3" ry="1.5"/></g><g fill="#2b3040">${face}</g></svg>`);
// ใช้ element เดิมจนกว่าจะซื้อใหม่หรือเริ่มรอบใหม่ จะได้ลอยต่อเนื่องไม่กระตุกทุกครั้งที่วาดโต๊ะ
function drawGhosts(list) {
  const box = $('ghosts'), old = new Map([...box.children].map(e => [e.dataset.id, e]));
  for (const { p, slot } of list) {
    let el = old.get(String(p.id));
    old.delete(String(p.id));
    if (!el) {
      const n = [...String(p.id)].reduce((a, c) => a + c.charCodeAt(), 0), body = h('span', { style: { 'animation-delay': -(n % 7) * .9 + 's' } });
      body.innerHTML = MOODS[n % MOODS.length]; // ข้อความคงที่ในไฟล์นี้ ไม่มีอะไรจากผู้เล่น
      box.append(el = h('div', { 'data-id': p.id }, body, h('b'), h('small')));
    }
    el.className = 'ghost' + (p.id === view.me ? ' me' : '');
    for (const [k, x] of Object.entries(pos(GHOST, slot))) el.style.setProperty(k, x);
    const [boo, back] = ghostName(p);
    el.children[1].textContent = boo;
    el.children[2].textContent = p.name;
    el.title = `${boo} (${back}) · ${p.name} ${view.rebuyOpen ? tr`ชิปหมด` : tr`จบอันดับ ${p.place}`}`;
  }
  for (const el of old.values()) el.remove();
}

// เหรียญ 1-3 ของคนชิปมากสุด เสมอกันได้เลขเดียวกัน คนที่ชิปน้อยสุดไม่ได้ (ตอนเริ่มเท่ากันหมดจึงยังไม่มีใครได้)
function chipRanks(v) {
  if (v.phase !== 'playing') return {};
  const chips = p => p.stack + p.total, live = v.players.filter(p => (p.seat != null || p.tb != null) && chips(p) > 0), out = {}, low = Math.min(...live.map(chips));
  for (const p of live) {
    const rank = 1 + live.filter(x => chips(x) > chips(p)).length;
    if (rank <= 3 && chips(p) > low && live.filter(x => chips(x) >= chips(p)).length <= 3) out[p.id] = rank;
  }
  return out;
}

// ---------- เหรียญตรา ----------

// โชว์ข้างป้ายชื่อตลอด แตะแล้วบอกว่าได้มาจากอะไร
const coin = id => h('i', { class: 'coin b-' + id, 'aria-hidden': 'true' });
function badgesOf(p) {
  const own = okBadges(p.badges).filter(([id]) => !isCrown(id)); // มงกุฎสวมบนรูปแทน
  return own.length > 0 && h('button', { class: 'badges peeks', 'aria-label': badgeText(p), 'aria-expanded': String(peek?.id === p.id) }, own.map(([id]) => coin(id)));
}

// ---------- รูปโปรไฟล์ ----------

const badgeText = p => tr`เหรียญตราของ ${p.name}` + ': ' + okBadges(p.badges).map(([, name]) => tr(name)).join(', ');
// เก็บเป็น element เดิมไว้ใช้ซ้ำ วาดโต๊ะใหม่กี่ครั้งรูปก็ไม่กะพริบ
const faces = new Map(), FACE_KEY = 'poker-face' + profile;
// ไม่ได้ใส่รูป: วงสีกับตัวแรกของชื่อ สีตามลำดับที่เข้าห้องจึงไม่ซ้ำกันบนโต๊ะเดียว
const HUE = [208, 14, 150, 268, 34, 186, 330, 96, 232, 300, 58, 170, 250, 346, 118, 196, 284, 24, 220, 314];
const initial = (name, i) => h('span', { class: 'face ini', 'aria-hidden': 'true', style: { '--hue': HUE[i % HUE.length] } }, ([...name.replace(/^[เแโใไ\s]+/, '')][0] || '?').toUpperCase());
const faceOf = p => faces.get(p.id) || initial(p.name, parseInt(p.id.slice(1)) - 1);
function myFace() { const x = store.get(FACE_KEY) || ''; return okFace(x) ? x : ''; }
function setFace(x) { store.set(FACE_KEY, x); net?.do({ t: 'face', img: x }); }
// รูปอยู่กับบัญชี เปลี่ยนเครื่องแล้วตามมาเอง UP_KEY = รูปในเครื่องนี้ตรงกับของบัญชีไหน, 'new:บัญชี' = เปลี่ยนแล้วยังส่งไม่ถึง, ว่าง = เลือกรูปไว้ก่อนมีระบบนี้ ส่งขึ้นให้ครั้งเดียว
const UP_KEY = 'poker-face-up' + profile;
async function syncFace() {
  const { me, face } = cloud, at = store.get(UP_KEY) || '', x = myFace();
  if (!me || face === undefined) return;
  if (at === 'new:' + me.pid || (!at && x && !face)) { try { await cloud.saveFace(x); } catch { return; } if (myFace() !== x) return; } // ส่งไม่ผ่าน เปิดเว็บครั้งหน้าลองใหม่
  else if (face !== x) setFace(face);
  store.set(UP_KEY, me.pid);
}
function onFace(id, img) {
  if (img) faces.set(id, h('img', { class: 'face', src: img, alt: '' })); else faces.delete(id);
  if (view) render();
}
async function shrink(file) {
  const img = new Image(), url = URL.createObjectURL(file), c = document.createElement('canvas');
  try {
    img.src = url;
    await img.decode();
    const w = img.naturalWidth, t = img.naturalHeight, side = Math.min(w, t), g = c.getContext('2d');
    c.width = c.height = 112;
    g.fillStyle = '#fff'; g.fillRect(0, 0, 112, 112);
    g.drawImage(img, (w - side) / 2, (t - side) / 2, side, side, 0, 0, 112, 112);
    for (const q of [.85, .7, .5, .3]) { const out = c.toDataURL('image/jpeg', q); if (okFace(out)) return out; }
    throw new Error(tr`รูปใหญ่เกินไป`);
  } finally { URL.revokeObjectURL(url); }
}
function facePicker() {
  const box = h('div', { class: 'picker' }), error = h('p', { class: 'error', role: 'alert' });
  const save = x => { setFace(x); if (cloud.me) store.set(UP_KEY, 'new:' + cloud.me.pid); syncFace(); draw(); };
  const file = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: async () => {
    error.textContent = '';
    const f = file.files[0];
    file.value = '';
    if (f) try { save(await shrink(f)); } catch { error.textContent = tr`เปิดรูปนี้ไม่ได้ ลองรูปอื่น`; }
  } });
  const draw = () => {
    const x = myFace();
    box.replaceChildren(x ? h('img', { src: x, alt: tr`รูปของคุณ` }) : h('span', { class: 'noface' }, tr`ไม่มีรูป`),
      h('button', { class: 'btn', onclick: () => file.click() }, x ? tr`เปลี่ยนรูป` : tr`เลือกรูป`), ...(x ? [h('button', { class: 'btn', onclick: () => save('') }, tr`ลบรูป`)] : []));
  };
  draw();
  return h('div', {}, box, file, error, h('p', { class: 'hint' }, cloud.enabled ? tr`สมาชิกทุกคนเห็นรูปนี้ ทั้งที่โต๊ะและบนจอ TV ของงาน Onsite รูปอยู่กับบัญชี เปลี่ยนเครื่องแล้วตามมาเอง` : tr`ทุกคนในห้องเห็นรูปนี้ ตัวรูปเก็บในเครื่องคุณ ถ้าเปลี่ยนเครื่องต้องเลือกใหม่`));
}

const winners = v => v.players.filter(p => p.place <= v.money.tix); // satellite: ทุกคนที่ได้ตั๋ว
function centerText() {
  const v = view;
  if (v.phase === 'lobby') {
    const c = v.cfg, extra = [c.sevenTwo && tr`7-2 ได้คนละ ${c.sevenTwo} BB`, c.bombEvery && tr`Bomb pot ทุก ${c.bombEvery} มือ`, c.runTwice && 'Run it twice', c.straddle && 'Straddle', c.hud && tr`ดูสถิติบนโต๊ะได้`];
    if (c.mode !== 'cash') extra.push(tr`${tr(SPEED_NAME[c.speed])} ขึ้นทุก ${c.levelMin} นาที`, c.lateUntil && tr`เข้าสายได้ถึง level ${c.lateUntil}`, c.rebuyMax && tr`Rebuy ${c.rebuyMax} ครั้ง`, v.money?.tix && tr`Satellite: ตั๋ว Onsite ${v.money.tix} ใบ`, v.money?.short > 0 && c.buyIn > 0 && tr`กองยังขาดค่าตั๋ว ${fmt(v.money.short)} บาท`, v.money && !v.money.tix && tr`กองรางวัล ${fmt(v.money.pool)} ${prizePct(v).length > 1 ? tr`แบ่ง ` : ''}${pctText(prizePct(v))}`, v.money && c.bountyMode !== 'off' && `Bounty ${tr(BOUNTY_NAME[c.bountyMode])} ${fmt(c.bounty)}`);
    if (v.money && c.bountyMode === 'mystery') { const n = v.players.filter(p => p.conn).length; if (n > 1) extra.push(tr`ซอง: ${envText(envelopes(n, n * c.bounty, c.bounty))}`); }
    return [c.mode === 'cash' ? 'Cash game' : 'Tournament', tr`สุ่มที่นั่งตอนเริ่ม`, ...extra.filter(Boolean)].join('\n');
  }
  if (v.phase === 'finished') {
    if (v.dealt) return tr`ตกลงแบ่งรางวัลกันแล้ว`;
    if (v.money?.tix) return tr`จบ Satellite แล้ว\nได้ตั๋ว: ${winners(v).map(p => p.name).join(', ')}`;
    const top = v.players.find(p => p.place === 1);
    return tr`${top?.name} ชนะทัวร์นี้` + (v.money ? tr`\nได้ ${fmt(top.prize + top.won)}` : '');
  }
  if (v.paused) return tr`พักเกมอยู่`;
  if (v.deal) return tr`ตกลงแบ่งรางวัล`;
  if (v.calm != null) return v.tb == null ? tr`รวมเป็นโต๊ะเดียว\nสุ่มที่นั่งใหม่` : v.mine == null ? tr`แยกเป็น 2 โต๊ะ` : tr`แยกเป็น 2 โต๊ะ\nคุณอยู่โต๊ะ ${v.mine + 1}`;
  if (v.street === 'end' && v.result) {
    const { wins, runs, bounty, kos } = v.result, line = w => player(w.id).name + (w.hand ? ` · ${w.hand}` : tr` ชนะ`);
    const text = runs ? runs.map((r, i) => tr`รอบ ${i + 1}: ` + r.map(line).join(', ')) : wins.map(line);
    if (bounty) text.push(tr`ชนะด้วย 7-2! ได้เพิ่ม ${amt(bounty.total)}`);
    for (const k of kos || []) text.push(tr`น็อก ${player(k.id).name} ` + (v.cfg.bountyMode === 'mystery' ? tr`เปิดซองได้ ${fmt(k.total)}!` : tr`ได้ค่าหัว ${k.by.map(b => fmt(b.cash)).join(' + ')}`));
    if (v.rabbit?.cards) text.push(v.rabbit.by == null ? tr`🐰 คุณเห็นคนเดียว` : tr`🐰 ${player(v.rabbit.by).name} เปิดไพ่ที่เหลือ`);
    if (v.result.picks?.length) text.push(tr`${player(v.result.picks[0].who).name} กำลังเลือกซอง`);
    return text.join('\n');
  }
  if (v.vote) return 'All-in!';
  if (v.dealAsk) return tr`จบมือนี้คุยเรื่องแบ่งรางวัล`;
  if (v.bomb && v.street === 'pre') return tr`Bomb pot! ลงคนละ ${v.cfg.bombBB} BB`;
  if (v.shuffled && v.street === 'pre') return v.handNo === 1 ? tr`สุ่มที่นั่งแล้ว` : tr`สลับที่นั่งใหม่`;
  if (v.rest) return v.rest.addonOnly ? tr`ช่วงซื้อ add-on` : tr`พักเบรก`;
  if (v.waitLeft != null) return tr`รอตัดสินใจซื้อใหม่`;
  if (v.hold) return v.bubble ? tr`ใกล้ได้เงินแล้ว\nแจกพร้อมกันสองโต๊ะ` : tr`รออีกโต๊ะเล่นมือนี้จบ`;
  if (!v.street) return tr`รอผู้เล่นให้ครบ 2 คน`;
  return '';
}

// แถบสถานะทัวร์: อันดับชิปของเรา คนที่เหลือ ชิปเฉลี่ย และอีกกี่คนถึงเงินรางวัล
function drawStat() {
  const v = view, on = v.cfg.mode === 'tournament' && v.phase === 'playing';
  $('stat').hidden = !on;
  if (!on) return;
  const home = document.documentElement.classList.contains('wide') ? document.querySelector('#room > header') : $('table'); // จอตั้งอยู่บนผ้าโต๊ะ จอกว้างอยู่หัวจอ
  if ($('stat').parentNode !== home) home.append($('stat'));
  const chips = p => p.stack + p.total, live = v.players.filter(p => chips(p) > 0), my = me(), mine = my ? chips(my) : 0;
  const avg = Math.round(allChips(v) / live.length);
  const paid = v.money?.prizes.length, left = live.length - paid;
  $('stat').replaceChildren(...[
    [tr`เหลือ`, tr`${live.length}/${v.players.length} คน`],
    mine > 0 && [tr`อันดับชิป`, `${1 + live.filter(p => chips(p) > mine).length}/${live.length}`],
    [tr`เฉลี่ย`, prefs.showBB ? amt(avg) : `${fmt(avg)} (${Math.round(avg / v.bb)} BB)`],
    v.money?.tix && (!v.money.closed ? [tr`ตั๋วอย่างน้อย`, tr`${v.money.tix} ใบ`] : [tr`ถึงตั๋วอีก`, tr`${live.length - v.money.tix} คน|ถึงเงิน`]),
    paid && !v.money.tix && (!v.money.closed ? [tr`กองรางวัล`, fmt(v.money.pool)] : left > 0 ? [tr`ถึงเงินอีก`, tr`${left} คน|ถึงเงิน`] : [tr`ติดเงินแล้ว`, tr`ต่ำสุด ${fmt(v.money.prizes[live.length - 1])}`]),
  ].filter(Boolean).map(([k, x], i) => h('span', { class: i ? '' : 'left' }, k + ' ', h('b', {}, x))));
}

// ---------- ฉากตกรอบและแชมป์ ----------

let sceneTimer = 0;
function closeScene() { clearTimeout(sceneTimer); $('scene').hidden = true; $('scene').replaceChildren(); }
$('scene').addEventListener('click', () => { if (!$('scene').classList.contains('myst')) closeScene(); });
function showScene(cls, ms, ...body) {
  $('scene').className = cls; $('scene').hidden = false; $('scene').replaceChildren(h('div', { class: 'card-in' }, body.flat()));
  clearTimeout(sceneTimer);
  if (ms) sceneTimer = setTimeout(closeScene, ms);
}

function scenes(prev, v) {
  if (v.env && v.phase === 'playing') { if (prev?.phase === 'lobby') return envIntro(v); if (mystery(prev, v)) return; }
  if (!prev) return;
  if (v.phase === 'finished' && prev.phase === 'playing') { clearTimeout(envTimer); return champion(v); }
  if (v.phase !== 'finished' && prev.phase === 'finished') return closeScene();
  if (v.street !== 'end' || prev.street === 'end' || !v.result?.out) return;
  // รอให้เห็นไพ่ที่ชนะก่อน แล้วค่อยขึ้นฉาก
  const { out, kos } = v.result, name = id => v.players.find(p => p.id === id)?.name;
  clearTimeout(sceneTimer);
  sceneTimer = setTimeout(() => {
    if (view?.handNo !== v.handNo) return;
    const king = slain(v), kill = royal(v);
    showScene(king ? 'ko king' : kill ? 'ko royal' : 'ko', king ? 4300 : 3800, king ? kingBody() : kill ? royalBody(v.players.find(p => p.id === kill.id)) : h('b', { class: 'shout' }, 'KO!'), out.map(o => {
      const p = v.players.find(x => x.id === o.id), k = kos?.find(x => x.id === o.id);
      const won = k && (v.cfg.bountyMode === 'mystery' ? tr`เปิดซองได้ ${fmt(k.total)}` : tr`ค่าหัว ${fmt(k.by.reduce((a, b) => a + b.cash, 0))}`);
      return h('p', {}, h('b', {}, o.by.map(name).join(tr` และ `)), isChamp(p) ? tr` โค่นแชมป์ ` : tr` น็อก `, h('b', {}, p.name),
        h('small', {}, [o.again ? tr`ยังซื้อใหม่ได้` : tr`จบอันดับ ${p.place}`, p.prize > 0 && tr`ได้รางวัล ${fmt(p.prize)}`, won].filter(Boolean).join(' · ')), !o.again && prefs.ghosts && h('small', {}, tr`กลายเป็น${ghostName(p)[0]}`));
    }));
    if (king) dethrone(v, king.id);
    if (kill) crush(v, kill);
  }, awardAt(v) + 1700);
}

// มงกุฎหลุดจากรูปแชมป์ ลอยมากลางจอช้าๆ ตอนจอเป็นขาวดำ โดนฟาดแตกสองซีก แล้วคำว่า KING SLAYER กระแทกทีละคำตามเสียงพากย์
function kingBody() {
  const rnd = (a, b) => a + Math.random() * (b - a), half = side => h('img', { class: 'half ' + side, src: 'trophy/crown.webp', alt: '' });
  return [h('i', { class: 'slash', 'aria-hidden': 'true' }), h('div', { class: 'perch', 'aria-hidden': 'true' }, crown(h), half('l'), half('r'),
    Array.from({ length: 18 }, () => h('i', { class: 'shard', style: { '--x': rnd(-190, 190) + 'px', '--y': rnd(-190, 60) + 'px', '--r': rnd(-700, 700) + 'deg', '--s': rnd(5, 13) + 'px' } }))),
  h('b', { class: 'shout' }, h('span', {}, 'KING'), ' ', h('span', {}, 'SLAYER'))];
}
let fallen = ''; // มือกับคนที่มงกุฎหลุดไปแล้ว ไม่วาดซ้ำที่ที่นั่งจนกว่าจะขึ้นมือใหม่
function dethrone(v, id) {
  const seat = $('seats').querySelector(`[data-id="${id}"] .pw`), old = seat?.querySelector('.crown'), from = old?.getBoundingClientRect(), el = $('scene').querySelector('.perch .crown'), to = el.getBoundingClientRect();
  fallen = v.handNo + id; old?.remove();
  if (!prefs.anim || still.matches) return;
  const at = (x, y, s, r = 0) => `translate(${x}px, ${y}px) scale(${s}) rotate(${r}deg)`, ms = KING_HIT * 1000;
  const start = from?.width ? at(from.left + from.width / 2 - to.left - to.width / 2, from.top + from.height / 2 - to.top - to.height / 2, from.width / to.width) : at(0, -90, .3);
  el.animate([{ transform: start, easing: 'cubic-bezier(.3, 0, .2, 1)' }, { transform: at(0, 0, 1.1), offset: .68 }, { transform: at(-3, 0, 1.14, -3), offset: .76 }, { transform: at(3, 0, 1.17, 3), offset: .84 }, { transform: at(-3, 0, 1.2, -3), offset: .92 }, { transform: at(0, 0, 1.25) }], { duration: ms });
  // กล้องซูมเข้าหาคนโดนน็อก แล้วกระชากกลับตอนฟาด
  const box = $('table').getBoundingClientRect(), r = seat?.getBoundingClientRect();
  if (r?.width) $('table').animate([{ transform: 'none', easing: 'cubic-bezier(.3, 0, .2, 1)' }, { transform: 'scale(1.35)', offset: .8, easing: 'cubic-bezier(.2, .9, .3, 1)' }, { transform: 'none' }].map(k => ({ ...k, transformOrigin: `${r.left + r.width / 2 - box.left}px ${r.top + r.height / 2 - box.top}px` })), { duration: ms / .8 });
  shake([KING_HIT, 15], [KING_SAY[0] + .04, 9], [KING_SAY[1] + .04, 13]);
}
// จอสั่นตามเสียง: [วินาที, แรง] ตอนฟาด แล้วทีละคำ
function shake(...list) {
  for (const [t, px] of list) $('scene').querySelector('.card-in').animate([1, -.8, .6, -.4, .2, 0].map((k, i) => ({ transform: `translate(${k * px}px, ${(i % 2 ? 1 : -1) * k * px * .6}px)` })), { duration: 380, delay: t * 1000 });
}

// แชมป์น็อกคนอื่น: มงกุฎลอยจากหัวแชมป์ ขยายเป็นยักษ์ แล้วหล่นทับรูปคนที่โดนน็อก
function royalBody(p) {
  return [h('div', { class: 'perch', 'aria-hidden': 'true' }, h('i', { class: 'wave' }), h('span', { class: 'prey' }, faceOf(p).cloneNode(true)), crown(h)), h('b', { class: 'shout' }, h('span', {}, 'ROYAL'), ' ', h('span', {}, 'KILL'))];
}
function crush(v, { by }) {
  if (!prefs.anim || still.matches) return;
  const id = by.find(x => isChamp(v.players.find(p => p.id === x))), from = $('seats').querySelector(`[data-id="${id}"] .crown`)?.getBoundingClientRect(), el = $('scene').querySelector('.perch .crown'), to = el.getBoundingClientRect();
  const at = (x, y, s, r = 0) => `translate(${x}px, ${y}px) scale(${s}) rotate(${r}deg)`, start = from?.width ? at(from.left + from.width / 2 - to.left - to.width / 2, from.top + from.height / 2 - to.top - to.height / 2, from.width / to.width) : at(0, -220, .3);
  el.animate([{ transform: start, easing: 'cubic-bezier(.2, .7, .3, 1)' }, { transform: at(0, -150, 1.5, -8), offset: .72, easing: 'cubic-bezier(.7, 0, 1, .6)' }, { transform: at(0, 0, 1) }], { duration: ROYAL_HIT * 1000 });
  shake([ROYAL_HIT, 14], [ROYAL_SAY[0] + .04, 6], [ROYAL_SAY[1] + .04, 9]);
}

// ---------- ซองค่าหัว (Mystery) ----------

const grouped = list => [...new Set(list)].map(x => [x, list.filter(y => y === x).length]);
const envText = list => grouped(list).map(([x, n]) => fmt(x) + (n > 1 ? `\u00A0×${n}` : '')).join(', ');
const envList = (left, gone = []) => h('ul', { class: 'vals' }, ...grouped(left).map(([x, n]) => h('li', {}, h('b', {}, fmt(x)), n > 1 && ` ×${n}`)), ...grouped(gone).map(([x, n]) => h('li', { class: 'gone' }, h('s', {}, fmt(x)), n > 1 && ` ×${n}`)));
// ใช้ในหน้าอันดับและหน้าโครงสร้างทัวร์
const envPart = v => v.env && v.phase === 'playing' && [h('h3', {}, tr`ซองค่าหัว เหลือ ${v.env.left.length} ใบ`), envList(v.env.left, v.env.gone), h('p', { class: 'hint' }, tr`น็อกใครได้เลือกซอง 1 ใบ ซองสุดท้ายเป็นของแชมป์ คน rebuy หรือเข้าสายเพิ่มซองละ ${fmt(v.cfg.bounty)}`)];

function envIntro(v) {
  play('bounty', 500);
  showScene('ko myst', 5500, h('small', {}, 'Mystery Bounty'), h('b', { class: 'shout' }, tr`${v.env.left.length} ซอง`), envList(v.env.left), h('small', {}, tr`น็อกใครได้เลือกซอง 1 ใบ ซองสุดท้ายเป็นของแชมป์`));
}

const ENV_ANIM = 3600; // สั้นกว่าเวลาที่ engine เว้นให้
let envHand = null, envSeen = new Set(), envFree = 0, envTimer = 0, envAsk = '';
// เปิดทีละซอง ภาพของซองก่อนหน้าต้องเล่นจบก่อน คืน true เมื่อฉากของมือนี้เป็นเรื่องซอง
function mystery(prev, v) {
  const kos = v.street === 'end' && v.result?.kos || [], picks = v.street === 'end' && v.result?.picks || [];
  if (!kos.length && !picks.length) {
    if (envHand != null) { envHand = null; envAsk = ''; clearTimeout(envTimer); if ($('scene').classList.contains('myst')) closeScene(); }
    return false;
  }
  if (envHand !== v.handNo) {
    envHand = v.handNo; envAsk = '';
    envSeen = new Set(prev ? [] : kos.map(k => k.id)); // เพิ่งเปิดหน้าหรือสลับโต๊ะมา ไม่ย้อนเล่นของที่เปิดไปแล้ว
    envFree = performance.now() + (prev ? awardAt(v) + 1700 : 0);
    clearTimeout(sceneTimer);
  }
  clearTimeout(envTimer);
  envTimer = setTimeout(envStep, Math.max(0, envFree - performance.now()));
  return true;
}
function envStep() {
  const v = view;
  if (envHand == null || v?.handNo !== envHand || !v.result) return;
  const k = v.result.kos?.find(x => !envSeen.has(x.id)), ask = v.result.picks?.[0];
  if (k) {
    envSeen.add(k.id); envAsk = ''; envFree = performance.now() + ENV_ANIM;
    openEnvelope(v, k);
    envTimer = setTimeout(envStep, ENV_ANIM);
  } else if (ask) askEnvelope(v, ask);
  else if ($('scene').classList.contains('myst')) closeScene();
}
const outLine = (v, id, by) => {
  const name = x => v.players.find(p => p.id === x)?.name, o = v.result.out?.find(x => x.id === id), p = v.players.find(x => x.id === id);
  return h('small', {}, [tr`${by.map(name).join(tr` และ `)} น็อก ${p?.name}`, o?.again ? tr`ยังซื้อใหม่ได้` : p?.place && tr`จบอันดับ ${p.place}`, p?.prize > 0 && tr`ได้รางวัล ${fmt(p.prize)}`].filter(Boolean).join(' · '));
};

// ซองที่ยังไม่เปิดทั้งหมด กดได้เฉพาะคนที่น็อก คนอื่นดูไปพร้อมกัน
function askEnvelope(v, k) {
  const key = k.id + ':' + v.env.shut.join();
  if (key === envAsk) return;
  envAsk = key;
  const mine = k.who === v.me, tag = mine ? 'button' : 'span';
  const pick = (slot, el) => { for (const b of el.parentNode.children) b.disabled = true; el.classList.add('sel'); net.do({ t: 'env', i: slot }); };
  if (mine) { play('turn'); buzz(); }
  showScene('myst' + (mine ? ' mine' : ''), 0, outLine(v, k.id, k.by), h('b', { class: 'shout' }, mine ? tr`เลือกซอง!` : tr`${v.players.find(p => p.id === k.who)?.name} กำลังเลือกซอง`),
    h('div', { class: 'envs' }, v.env.shut.map((slot, n) => h(tag, { class: 'env', 'data-slot': slot, style: { '--n': n }, ...(mine && { type: 'button', 'aria-label': tr`ซองที่ ${n + 1}`, onclick: e => pick(slot, e.currentTarget) }) }))),
    h('div', { class: 'fuse' }, h('i', { style: { 'animation-duration': Math.max(0, v.pickLeft ?? 0) + 'ms' } })), h('small', {}, tr`ในซองมี`), envList(v.env.left));
}

function openEnvelope(v, k) {
  const from = $('scene').querySelector(`.env[data-slot="${k.slot}"]`)?.getBoundingClientRect(), top = k.total > (v.env.left[0] ?? 0), move = prefs.anim && !still.matches;
  const name = x => v.players.find(p => p.id === x)?.name, wait = move ? 1250 : 0;
  showScene('myst open' + (top ? ' top' : ''), 0, outLine(v, k.id, k.by.map(b => b.id)),
    h('div', { class: 'big', 'aria-hidden': 'true' }, h('i', { class: 'paper' }, fmt(k.total)), h('i', { class: 'pocket' }), h('i', { class: 'flap' })),
    h('div', { class: 'got' }, top && h('small', {}, tr`ซองใหญ่สุดที่เหลืออยู่!`), k.by.map(b => h('p', {}, h('b', {}, name(b.id)), ' ', tr`ได้ ${fmt(b.cash)}`)), v.env.left.length > 0 && [h('small', {}, tr`ซองที่เหลือ`), envList(v.env.left)]));
  play('deal', move ? 350 : 0); play(top ? 'bounty' : 'call', wait);
  if (!move) return;
  const big = $('scene').querySelector('.big'), to = big.getBoundingClientRect();
  if (from?.width) big.animate([{ transform: `translate(${from.left + from.width / 2 - to.left - to.width / 2}px, ${from.top + from.height / 2 - to.top - to.height / 2}px) scale(${from.width / to.width})` }, { transform: 'none' }], { duration: 360, easing: 'cubic-bezier(.2, .8, .3, 1)' });
  if (top) setTimeout(() => { if ($('scene').classList.contains('top')) confetti(26); }, wait);
}

function confetti(n) {
  const rnd = x => Math.random() * x;
  $('scene').prepend(...Array.from({ length: n }, () => h('i', { class: 'bit', style: {
    left: rnd(100) + '%', background: ['#bf2c38', '#ffd34d', '#f4f4f5', '#3fa56f', '#4a82d8'][Math.floor(rnd(5))], 'animation-delay': rnd(n > 30 ? 2.5 : .6) + 's', 'animation-duration': 2.6 + rnd(2) + 's' } })));
}

// จบ satellite: คนที่ได้ตั๋วเห็นตั๋วของตัวเอง ทุกคนเห็นว่าใครได้บ้าง
function ticketEnd(v) {
  const won = winners(v), mine = won.some(p => p.id === v.me), next = v.players.find(p => p.place > v.money.tix && p.prize > 0), cash = p => p.won + v.money.each;
  showScene('champ', 0, h('small', {}, tr`จบ Satellite แล้ว`), mine ? ticketCard(h, { small: tr`คุณได้ตั๋ว`, title: tr`เข้างาน Onsite ของ ${v.giver || ''}`, foot: v.tixTill && tr`ใช้ได้ถึง ${new Date(v.tixTill).toLocaleDateString(locale(), { day: 'numeric', month: 'short', year: 'numeric' })}`, value: v.cfg.tixValue }) : h('b', { class: 'shout' }, tr`ได้ตั๋ว ${won.length} คน`),
    h('ul', { class: 'wons' }, won.map(p => h('li', {}, h('span', {}, p.name), h('b', {}, h('span', { class: 'tk' }, tr`ได้ตั๋ว`), cash(p) > 0 && ` +${fmt(cash(p))} `))), next && h('li', {}, h('span', {}, `${next.place}. ${next.name}`), h('b', {}, fmt(next.prize + next.won)))),
    mine && h('p', {}, tr`ดูตั๋วได้ที่หน้าแรก แท็บ Onsite`),
    h('div', { class: 'acts' }, v.recap && h('button', { class: 'btn primary', onclick: () => net.do({ t: 'recap' }) }, tr`ดูไฮไลต์`), h('button', { class: 'btn', onclick: closeScene }, tr`ดูโต๊ะ`)));
  if (prefs.anim && !still.matches) confetti(44);
}

function champion(v) {
  if (v.money?.tix) return ticketEnd(v);
  const top = v.players.filter(p => p.place <= 3).sort((a, b) => a.place - b.place), get = p => v.money ? ` ${fmt(p.prize + p.won)}` : '';
  const { final } = v.cfg, cups = ['gold', 'silver', 'bronze'];
  showScene('champ', 0, final ? h('img', { class: 'bigcup', src: 'trophy/gold.webp', alt: '' }) : h('span', { class: 'cup', 'aria-hidden': 'true' }, '🏆'), h('small', {}, final ? tr`แชมป์ Season ${monthName(final)}` : v.dealt ? tr`ตกลงแบ่งรางวัล ชิปนำ` : tr`แชมป์`), h('b', { class: 'shout' }, top[0].name),
    top[0].kos > 0 && h('p', {}, tr`น็อกไป ${top[0].kos} คน`), !v.dealt && v.env?.left.length > 0 && h('p', {}, tr`ซองสุดท้าย ${fmt(v.env.left.reduce((a, b) => a + b, 0))}`),
    h('ol', {}, top.map(p => h('li', {}, h('span', {}, final && h('img', { class: 'minicup', src: `trophy/${cups[p.place - 1]}.webp`, alt: '' }), p.name), h('b', {}, get(p))))),
    final && h('button', { class: 'btn primary wide', onclick: () => { exit(); location.hash = '#season-hall'; } }, tr`ดู Hall of Fame`),
    h('div', { class: 'acts' }, v.recap && h('button', { class: 'btn primary', onclick: () => net.do({ t: 'recap' }) }, tr`ดูไฮไลต์`), h('button', { class: 'btn', onclick: closeScene }, tr`ดูโต๊ะ`)));
  if (prefs.anim && !still.matches) confetti(44);
}

// ---------- คะแนนสะสม ----------

function onSeason({ no, rows }) {
  const me = rows.find(r => r.me), itm = rows.some(r => r.prized), head = ['#', tr`ชื่อ`, tr`แต้ม`, ...(itm ? ['%ITM'] : [])];
  openDialog(h('h2', {}, tr`คะแนนสะสม`), h('p', { class: 'hint' }, no ? tr`รวม ${no} ทัวร์ในห้องนี้` : tr`ยังไม่มีทัวร์ที่เล่นจบในห้องนี้`),
    no > 0 && h('table', { class: 'rank' }, h('thead', {}, h('tr', {}, head.map(x => h('th', {}, x)))),
      h('tbody', {}, rows.map((r, i) => h('tr', { class: r.me ? 'mine' : '' }, [String(i + 1), h('span', {}, r.name, h('small', {}, tr`${r.played} ทัวร์`)), h('b', {}, fmt(r.pts)), ...(itm ? [share(r.itm, r.prized) || '–'] : [])].map(x => h('td', {}, x)))))),
    me && (me.net || view?.money) && ownNet(me.net),
    h('p', { class: 'hint' }, tr`คนติดเงินกับ bubble ได้แต้มเท่าจำนวนคนที่จบอันดับไม่ดีกว่าเรา นับตัวเองด้วย ที่ 1 บวกอีก ${Date.now() < CHAMP_FROM ? 3 : 4} ที่ 2 บวก 2 ที่ 3 บวก 1 คนอื่นได้ทัวร์ละ 1 แต้ม ปิดห้องแล้วคะแนนหาย`),
    h('p', { class: 'hint' }, tr`ทัวร์ Bounty น็อกได้คนละ +1 แต้ม ไม่เกินทัวร์ละ ${KO_MAX} แต้ม`),
    no > 0 && isBoss() && h('button', { class: 'btn wide', onclick: () => { if (confirm(tr`ล้างคะแนนสะสมทั้งหมดไหม`)) askSeason('clearseason'); } }, tr`ล้างคะแนน`));
}
const isBoss = () => !!(net?.isHost || view?.boss); // สั่งเกมได้: เครื่องที่เปิดห้อง หรือบัญชีเดียวกันจากอีกเครื่อง
const isDesk = () => !!(net?.isHost && view?.desk); // เครื่องนี้คุมโต๊ะอย่างเดียว
const askSeason = (t = 'season') => net.do({ t });

function drawInfo() {
  const v = view;
  drawStat();
  $('info').replaceChildren(
    h('b', {}, `${v.ante || prefs.digits ? '' : 'Blind '}${fmt(v.sb)}/${fmt(v.bb)}${v.ante ? ` ante ${fmt(v.ante)}` : ''}`), // มี ante หรือตัวเลขใหญ่ ตัดคำนำหน้า ไม่ให้ล้นบนมือถือ
    h('span', { id: 'level' }, v.levelLeft != null || v.rest ? '' : v.breakDue ? tr`จบมือนี้แล้วพัก` : v.phase === 'playing' && v.bombIn ? (v.bombIn === 1 ? tr`มือหน้า Bomb pot` : tr`Bomb pot อีก ${v.bombIn} มือ`) : tr`ห้อง ${net.code}`));
}

// ---------- ทัวร์สองโต๊ะ ----------

const look = i => net.do({ t: 'look', tb: i === view.mine ? null : i });
// ใช้ปุ่มเดิมตลอด ไม่งั้นโต๊ะขยับระหว่างที่นิ้วกดอยู่แล้วการกดหาย
const tabs = [0, 1].map(i => h('button', { type: 'button', onclick: () => look(i) }, h('b'), h('small')));
$('tables').append(...tabs);
function drawTables() {
  const v = view;
  $('tables').hidden = v.tb == null;
  $('room').classList.toggle('twotab', v.tb != null);
  for (const id of ['room', 'tables']) $(id).classList.toggle('busy', !!v.opts);
  if (v.tb == null) return;
  $('tables').setAttribute('aria-label', tr`เลือกโต๊ะที่จะดู`);
  tabs.forEach((el, i) => {
    const [b, small] = el.children, mine = i === v.mine && !(me()?.place > 1);
    b.textContent = tr`โต๊ะ ${i + 1}`;
    small.textContent = tr`${v.tables[i]} คน` + (mine ? tr` มีคุณ` : '');
    el.setAttribute('aria-pressed', String(i === v.tb));
    el.disabled = !!v.opts && i !== v.tb; // ถึงตาเราแล้ว เล่นก่อน
  });
}
// บอกให้รู้ตัวเมื่อโต๊ะที่นั่งเปลี่ยน
function moved(a, v) {
  if (a.phase !== 'playing' || v.phase !== 'playing') return;
  const say = (big, text) => { play('blind'); showScene('ko', 3600, h('b', { class: 'shout' }, big), h('p', {}, text)); };
  if (a.tb != null && v.tb == null) say('Final Table!', tr`รวมเป็นโต๊ะเดียว\nสุ่มที่นั่งใหม่`);
  else if (v.mine == null || me().place > 1) return;
  else if (a.tb == null && v.tb != null) say(tr`โต๊ะ ${v.mine + 1}`, tr`แยกเป็น 2 โต๊ะ\nคุณอยู่โต๊ะ ${v.mine + 1}`);
  else if (a.mine != null && a.mine !== v.mine) say(tr`โต๊ะ ${v.mine + 1}`, tr`คุณย้ายมาโต๊ะนี้ ให้สองโต๊ะคนใกล้เคียงกัน`);
}

// ---------- แถบคำสั่งด้านล่าง ----------

const ended = my => tr`คุณจบอันดับ ${my.place}${my.prize > 0 ? tr` ได้รางวัล ${fmt(my.prize)}` : ''}`;

// คนที่ไม่ได้นั่ง: อยู่ในคิว ต่อคิว แตะที่ว่าง หรือแค่ดู
function watching(v, my, note, btn) {
  if (isDesk()) return [note(tr`เครื่องนี้คุมโต๊ะอยู่ ห้ามปิดหน้านี้ และอย่าให้เครื่อง sleep`)];
  const { pos, n } = v.queue, full = n > 0 || v.players.filter(p => p.seat != null || p.tb != null).length >= MAX_SEATS * (v.tables?.length || 1);
  if (pos) return [note(v.soon ? tr`จบมือนี้จะแยกเป็น 2 โต๊ะ แล้วคุณได้นั่งเลย` : tr`คุณอยู่คิวที่ ${pos} จาก ${n} พอมีที่ว่างจะได้นั่งเลย`), btn(tr`ออกจากคิว`, { t: 'queue', on: false }, '')];
  if (v.canRebuy) return [note(full ? tr`คืนที่นั่งไปแล้ว ถ้าซื้อใหม่จะได้ต่อคิวรอที่` : tr`ยังซื้อใหม่ได้`), btn(tr`ซื้อใหม่ ${fmt(v.cfg.stack)}`, { t: 'rebuy' })];
  if (v.canQueue && full) return [note(n ? tr`โต๊ะเต็ม มีคนรออยู่ ${n} คน` : tr`โต๊ะเต็มแล้ว ต่อคิวไว้ พอมีที่ว่างจะได้นั่งเลย`), btn(tr`ต่อคิว`, { t: 'queue', on: true })];
  if (v.canSeat && v.canQueue) return [note(tr`คุณดูอยู่ แตะที่ว่างเพื่อนั่งเล่น ระบบจะสุ่มที่ให้`)];
  return [note(my?.place > 1 ? ended(my) : tr`คุณดูอยู่ ทัวร์นี้ปิดรับแล้ว รอรอบหน้า`)];
}

// วาดทั้งโต๊ะใหม่หลังเปลี่ยนค่าที่ตั้งเอง ถ้ากำลังเลือกยอด raise อยู่ ยอดนั้นไม่หาย
function redraw() {
  if (!view) return;
  const mine = barKey && view.opts, open = mine && $('room').classList.contains('raising');
  keepRaise = mine ? raiseTo : 0;
  barKey = null; render();
  keepRaise = 0;
  if (open) $('room').classList.add('raising');
}
// แตะป้ายใต้รูปใครก็ได้ สลับจำนวนชิปกับ BB ทั้งโต๊ะ (ค่าเดียวกับในหน้าตั้งค่า)
$('seats').addEventListener('click', e => { if (e.target.closest('.plate')) { setPref('showBB', !prefs.showBB); redraw(); } });

// สถิติของเกมนี้: ชี้เมาส์หรือแตะที่รูป เห็นเมื่อเจ้าห้องเปิดในกติกา ทุกคนได้ตัวเลขเดียวกัน
function drawPeek() {
  const box = $('peek'), p = peek && view?.players.find(x => x.id === peek.id), own = okBadges(p?.badges), at = (p?.hud || own.length) && $('seats').querySelector(`[data-id="${p.id}"] .pw`);
  box.hidden = !at;
  if (!at) { peek = null; return; }
  const [n, ...x] = p.hud || [], line = (k, name, about) => h('p', {}, h('b', {}, name), ' ', h('strong', {}, n ? Math.round(x[k] * 100 / n) + '%' : '–'), h('small', {}, about));
  box.replaceChildren(h('b', {}, p.name), ...(p.hud ? [h('div', {}, line(0, 'VPIP', tr`ลงเงินเล่นเอง`), line(1, 'PFR', tr`raise ก่อน flop`)),
    h('small', {}, n ? tr`${n} มือในเกมนี้` + (n < FEW ? tr` ยังน้อยไป` : '') : tr`ยังไม่มีมือที่เล่นจบในเกมนี้`)] : []),
    ...own.map(([id, name, why]) => h('p', { class: 'won' }, coin(id), h('span', {}, h('b', {}, tr(name)), h('small', {}, tr(why))))));
  // กล่องอยู่ใต้ป้ายของคนแถวบน และเหนือรูปของคนแถวล่าง ไม่เลยขอบโต๊ะ
  const t = $('table').getBoundingClientRect(), r = at.getBoundingClientRect(), w = box.offsetWidth, high = r.top + r.height / 2 < t.top + t.height / 2;
  box.style.left = Math.max(4, Math.min(t.width - w - 4, r.left + r.width / 2 - t.left - w / 2)) + 'px';
  box.style.top = (high ? r.bottom - t.top + 4 : r.top - t.top - box.offsetHeight - 8) + 'px';
}
function setPeek(to) { if (peek?.id === to?.id && peek?.stay === to?.stay) return; peek = to; for (const b of document.querySelectorAll('.peeks')) b.setAttribute('aria-expanded', String(b.closest('.seat').dataset.id === to?.id)); drawPeek(); }
const peekAt = e => e.target.closest?.('.peeks')?.closest('.seat').dataset.id;
document.addEventListener('pointerover', e => { if (e.pointerType !== 'mouse' || peek?.stay) return; const id = peekAt(e); setPeek(id ? { id } : null); });
document.addEventListener('click', e => { const id = peekAt(e); setPeek(id && !(peek?.stay && peek.id === id) ? { id, stay: true } : null); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') setPeek(null); });

function drawBar() {
  const v = view, my = me(), bar = $('bar');
  // ระหว่างตาเราไม่วาดใหม่ ตัวเลขที่กำลังเลื่อนจะได้ไม่หาย
  const key = v.opts && !v.paused && autoTurn !== v.turnNo ? `turn${v.turnNo}-${JSON.stringify(v.opts)}` : null;
  if (key && key === barKey) return;
  barKey = key;
  $('room').classList.remove('raising');
  if (key) return bar.replaceChildren(...turnControls(v.opts));

  const btn = (text, msg, cls = 'primary') => h('button', { class: 'btn ' + cls, onclick: () => net.do(msg) }, text);
  const note = t => h('p', {}, t);
  const out = [];
  const between = my && !(my.inHand && v.street && v.street !== 'end');
  if (v.phase === 'lobby') {
    const n = v.players.filter(p => p.conn).length, auto = v.startAt || v.startMin, going = v.goLeft != null;
    if (auto) out.push(h('p', { id: 'startNote' }));
    if (isDesk()) out.push(note(tr`เครื่องนี้คุมโต๊ะอย่างเดียว ห้ามปิดหน้านี้ และอย่าให้เครื่อง sleep ถ้าจะเล่น ให้เข้าห้อง ${net.code} จากมือถือด้วยบัญชี ${cloud.me?.name}`));
    if (isBoss() && net.server) out.push(h('p', { class: 'hint' }, tr`เซิร์ฟเวอร์เป็นคนแจกไพ่ ปิดหน้านี้ได้ เกมเดินต่อ`));
    if (v.cfg.final) out.push(h('p', { class: 'hint' }, tr`เข้ามารอได้ถึงอันดับ ${FINAL.pool} ของเดือน กดเริ่มแล้ว ${FINAL.seats} คนที่อันดับดีสุดได้เล่น ที่เหลือดูสดได้`));
    if (isBoss()) out.push(note(n < 2 ? tr`ส่งลิงก์ชวนเพื่อนก่อน ต้องมีอย่างน้อย 2 คน` : tr`พร้อมแล้ว ${n} คน`),
      h('div', { class: 'acts vote' }, going ? btn(tr`หยุดนับ`, { t: 'startat', at: null, min: null }, '') : h('button', { class: 'btn', onclick: startDialog }, auto ? tr`แก้การเริ่มเอง` : tr`ตั้งให้เริ่มเอง`),
        n < 2 ? h('button', { class: 'btn primary', onclick: invite }, tr`ชวนเพื่อน`) : btn(auto ? tr`เริ่มเลย` : tr`เริ่มเกม`, { t: 'start' })));
    else if (my) out.push(note(tr`มากันแล้ว ${n} คน${auto ? tr` เปิดหน้านี้รอไว้ได้เลย` : tr` รอเจ้าห้องกดเริ่ม`}`));
    else out.push(...watching(v, my, note, btn));
    if (v.stats) out.push(h('p', { class: 'hint' }, !v.stats.on ? tr`เครื่องของเจ้าห้องแจกไพ่เอง ห้องนี้จึงไม่เก็บสถิติและอันดับ` : tr`เก็บสถิติให้ ${v.stats.n} คนที่ login${v.stats.n < 2 ? tr` (ต้องมีอย่างน้อย 2 คน)` : ''}${v.stats.mine || isDesk() ? '' : tr` ไม่รวมคุณ`}`));
    if (v.queue.n && my) out.push(note(tr`รอคิว: ${v.queue.names.join(', ')}`));
  } else if (v.phase === 'finished') {
    out.push(h('div', { class: 'acts' }, h('button', { class: 'btn', onclick: scores }, tr`ดูอันดับ`), v.recap && h('button', { class: 'btn', onclick: () => net.do({ t: 'recap' }) }, tr`ไฮไลต์`), h('button', { class: 'btn', onclick: () => askSeason() }, tr`คะแนนสะสม`)));
    if (cloud.me && v.stats?.id && v.stats.mine) out.push(h('button', { class: 'btn', onclick: () => showCoach(v.stats.id) }, tr`ดูมือที่พลาดสุดของฉัน`));
    out.push(isBoss() ? btn(tr`เล่นอีกรอบ`, { t: 'reset' }) : note(tr`รอเจ้าห้องเริ่มรอบใหม่`));
  } else if (v.paused) {
    out.push(note(tr`เจ้าห้องพักเกมไว้`));
    if (isBoss()) out.push(btn(tr`เล่นต่อ`, { t: 'pause', on: false }));
  } else if (v.deal) {
    const { shares, yes, mine } = v.deal;
    out.push(note(tr`${player(v.deal.by).name} ขอแบ่งรางวัล${tr(DEAL_NAME[v.deal.method])}`), h('p', { class: 'shares' }, Object.entries(shares).map(([id, n]) => h('span', {}, `${yes.includes(id) ? '✓ ' : ''}${player(id).name} `, h('b', {}, fmt(n))))),
      h('p', { id: 'dealNote' }));
    if (mine === null) out.push(h('div', { class: 'acts vote' }, btn(tr`ไม่ตกลง`, { t: 'deal', yes: false }, ''), btn(tr`ตกลง`, { t: 'deal', yes: true })));
  } else if (my?.tb != null && (!(my.place > 1) || v.canRebuy)) {
    out.push(note(tr`กำลังดูโต๊ะ ${v.tb + 1} ถึงตาคุณจะกลับเอง`), h('button', { class: 'btn', onclick: () => look(v.mine) }, tr`กลับโต๊ะ ${v.mine + 1}`));
  } else if (!my || my.seat == null) {
    out.push(...watching(v, my, note, btn));
  } else if (v.canRebuy && !my.noRebuy) {
    out.push(note(tr`ชิปหมดแล้ว ซื้อใหม่ได้อีก ${v.cfg.rebuyMax - my.buys} ครั้ง`), v.keepLeft != null && h('p', { id: 'keepNote' }),
      h('div', { class: 'acts vote' }, btn(tr`ไม่ซื้อ`, { t: 'norebuy' }, ''), btn(tr`ซื้อใหม่ ${fmt(v.cfg.stack)}`, { t: 'rebuy' })));
  } else if (v.canRebuy) out.push(note(tr`คุณดูอยู่ ยังเปลี่ยนใจได้`), btn(tr`ซื้อใหม่ ${fmt(v.cfg.stack)}`, { t: 'rebuy' }, ''));
  else if (my.place > 1) out.push(note(ended(my)));
  else if (v.rest || v.waitLeft != null) {
    out.push(h('p', { id: 'restNote' }));
    if (v.canAddon) out.push(note(tr`เพิ่มได้ ${fmt(v.cfg.addonStack)} ชิป ครั้งเดียว`),
      h('div', { class: 'acts vote' }, btn(tr`ไม่เอา`, { t: 'addon', yes: false }, ''), btn(tr`ซื้อ add-on`, { t: 'addon', yes: true })));
    else if (v.canSwap) { // ปุ่มอยู่ที่เดิม กดซ้ำไม่มีผล กดอีกปุ่มคือเปลี่ยนใจ
      const pick = (text, yes) => { const on = my.addon === yes, b = btn(on ? '✓ ' + text : text, { t: 'addon', yes }, on ? 'primary' : ''); b.setAttribute('aria-pressed', on); return b; };
      out.push(note(my.addon ? tr`ซื้อ add-on แล้ว เปลี่ยนใจได้จนกว่าจะเริ่มเล่นต่อ` : tr`ไม่ซื้อ add-on เปลี่ยนใจได้จนกว่าจะเริ่มเล่นต่อ`), h('div', { class: 'acts vote' }, pick(tr`ไม่เอา`, false), pick(tr`ซื้อ add-on`, true)));
    }
    if (my.sitOut) out.push(btn(tr`กลับมาเล่น`, { t: 'sitout', on: false }));
    if (isBoss() && v.rest) out.push(btn(tr`เล่นต่อเลย`, { t: 'endbreak' }, ''));
  }
  else if (v.cfg.mode === 'cash' && my.stack === 0 && between) {
    out.push(note(tr`ชิปหมดแล้ว`), btn(tr`ซื้อชิป ${fmt(v.cfg.stack)}`, { t: 'rebuy' }));
  } else if (my.sitOut) {
    out.push(note(v.cfg.mode === 'cash' ? tr`คุณพักอยู่ มือต่อไปจะไม่ได้ไพ่` : tr`คุณไม่อยู่ ระบบเล่น check/fold ให้`), btn(tr`กลับมาเล่น`, { t: 'sitout', on: false }));
  } else {
    // ระหว่างมือมีแถวเดียว ใครกำลังคิดดูจากวงเวลารอบรูป ส่วนไพ่ที่จะโชว์แตะบนโต๊ะได้ตลอด
    if (v.vote && my.inHand && !my.folded) {
      if (v.vote.yes.includes(my.id)) out.push(note(tr`ตอบแล้ว รอคนอื่นตกลง`));
      else out.push(note(tr`All-in แล้ว เปิดไพ่ที่เหลือกี่รอบดี`), h('div', { class: 'acts vote' }, btn(tr`รอบเดียว`, { t: 'vote', yes: false }, ''), btn(tr`สองรอบ`, { t: 'vote', yes: true })));
    } else if (v.vote) out.push(note(tr`รอตกลงว่าจะเปิดไพ่กี่รอบ`));
    else if (v.street === 'end' && my.show) out.push(note(tr`เพื่อนเห็นไพ่คุณแล้ว`));
    else if (v.turn && v.turn === my.id) out.push(note(tr`เล่นให้ตามที่เลือกไว้`));
    else if (v.turn && prefs.preAct && my.inHand && !my.folded && !my.allIn && (!my.acted || owed(v, my))) out.push(planButtons(v, my));
    else if (canPick(my) && (v.street === 'end' || my.folded || my.allIn)) out.push(pickRow(my)); // ยังมีตาเล่นอยู่ไม่ขึ้นแถวนี้ กันกดโดนตอนปุ่มสลับ
    else if (v.turn) out.push(note(tr`รอ ${player(v.turn).name}`));
    else if (v.street && !my.inHand) out.push(note(tr`รอมือถัดไป`));
    else if (v.hold) out.push(note(tr`รออีกโต๊ะเล่นมือนี้จบ`), h('button', { class: 'btn', onclick: () => look(1 - v.tb) }, tr`ไปดูโต๊ะ ${2 - v.tb}`));
    else if (my.allIn && v.street !== 'end') out.push(note(tr`รอเปิดไพ่กลาง`));
  }
  if (v.rabbit?.can && !v.paused && !v.deal && v.phase === 'playing') out.push(h('div', { class: 'pickrow rabbits' }, h('span', {}, tr`🐰 ไพ่ที่เหลือ`),
    h('button', { class: 'btn small', disabled: !!v.rabbit.cards, onclick: () => net.do({ t: 'rabbit' }) }, tr`ดูคนเดียว`), h('button', { class: 'btn small', onclick: () => net.do({ t: 'rabbit', all: true }) }, tr`ให้ทุกคนดู`)));
  if (v.rest && isBoss() && !v.paused && (!my || my.place > 1 || v.canRebuy || my.tb != null)) out.push(btn(tr`เล่นต่อเลย`, { t: 'endbreak' }, ''));
  if (cheering() && prefs.emotes && !isDesk()) out.push(h('div', { class: 'cheers' }, QUICK.map(x => h('button', { class: 'btn', onclick: () => net.do({ t: 'say', text: x }) }, x)),
    h('button', { class: 'btn', 'aria-label': tr`อีโมจิทั้งหมด`, onclick: () => sayPanel(true) }, '＋')));
  bar.replaceChildren(h('div', { class: 'idle' }, out));
  tickClock();
}

function turnControls(o) {
  const v = view, my = me(), turnNo = v.turnNo;
  const act = (a, amt) => net.do({ t: 'act', a, amt, turnNo });
  const rows = [], main = h('div', { class: 'acts' });

  if (o.toCall) {
    main.append(h('button', { class: 'btn fold', onclick: () => act('fold') }, 'Fold'),
      h('button', { class: 'btn call', onclick: () => act('call') }, o.toCall === my.stack ? 'All-in' : 'Call', h('small', {}, amt(o.toCall))));
  } else main.append(h('button', { class: 'btn call', onclick: () => act('check') }, 'Check'));

  if (o.canRaise) {
    const word = h('span'), label = h('small');
    const go = h('button', { class: 'btn primary go', onclick: () => act('raise', raiseTo) }, word, label);
    const range = h('input', { type: 'range', min: 0, max: 1000, 'aria-label': tr`เลื่อนจำนวนที่ลง` });
    const num = h('input', { type: 'number', inputmode: 'decimal', step: 'any', min: 0, 'aria-label': prefs.showBB ? tr`พิมพ์จำนวน BB ที่ลง` : tr`พิมพ์จำนวนที่ลง` });
    const span = o.maxTo - o.minTo, quick = [];
    const set = (n, from) => {
      raiseTo = Math.min(o.maxTo, Math.max(o.minTo, Math.round(n) || 0));
      word.textContent = raiseTo === o.maxTo ? 'All-in' : v.curBet ? tr`Raise เป็น` : 'Bet';
      label.textContent = amt(raiseTo);
      if (from !== range) range.value = span ? Math.sqrt((raiseTo - o.minTo) / span) * 1000 : 1000;
      range.style.setProperty('--v', range.value / 10 + '%');
      for (const b of quick) b.classList.toggle('on', b.to === raiseTo);
      if (from !== num) num.value = prefs.showBB ? inBB(raiseTo) : raiseTo;
    };
    // ช่วงล่างเลื่อนละเอียดกว่า เพราะเดิมพันส่วนใหญ่อยู่แถวนั้น
    range.addEventListener('input', () => {
      const x = (range.value / 1000) ** 2;
      set(x === 1 ? o.maxTo : Math.round((o.minTo + span * x) / v.sb) * v.sb, range);
    });
    num.addEventListener('input', () => set(prefs.showBB ? num.value * v.bb : +num.value, num));
    num.addEventListener('change', () => set(raiseTo));
    num.addEventListener('keydown', e => { if (e.key === 'Enter') num.blur(); });
    const pot = f => v.curBet + f * (v.pot + o.toCall);
    const preset = (t, n) => Object.assign(h('button', { class: 'btn small', onclick: () => set(n) }, t), { to: Math.round(n) });
    // มีคนลงก่อนแล้ว (รวม blind) เลือกเป็นเท่าของยอดนั้น ยังไม่มีใครลงเลือกตามกอง ยอดที่ลงไม่ได้ไม่ต้องโชว์
    const sizes = v.curBet ? [2, 3, 4, 5, 6].map(x => [x + 'x', v.curBet * x]) : [[tr`ต่ำสุด`, o.minTo], ['⅓', pot(1 / 3)], ['½', pot(.5)], ['¾', pot(.75)]];
    if (span) quick.push(...[...sizes, ['Pot', pot(1)]].filter(([t, n]) => t === tr`ต่ำสุด` || (n >= o.minTo && n < o.maxTo)).map(([t, n]) => preset(t, n)), preset('All-in', o.maxTo));
    set(keepRaise || o.minTo);
    // แถบบาง: กด Raise ก่อนแล้วแถวเลือกยอดค่อยขึ้น ลงได้ยอดเดียว (all-in) ไม่มีอะไรให้เลือก กดแล้วลงเลย
    if (span) {
      const open = (on, to) => { $('room').classList.toggle('raising', on); to.focus({ preventScroll: true }); };
      const more = h('button', { class: 'btn primary more', onclick: () => open(true, range) }, v.curBet ? 'Raise' : 'Bet');
      main.prepend(h('button', { class: 'btn back', 'aria-label': tr`ไม่ raise แล้ว`, onclick: () => open(false, more) }, '✕'));
      main.append(more);
      rows.push(h('div', { class: 'presets' }, quick), h('div', { class: 'slide' }, range, num));
    }
    main.append(go);
  }
  rows.push(main);
  return rows;
}

// ---------- นาฬิกาและเสียง ----------

const clock = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

let startBeep = 0;
function tickClock() {
  if (!view || !net) return;
  const t = performance.now(), bar = $('timer'), lv = $('level');
  if (bar && (!view.paused || !bar.style.cssText)) {
    const f = Math.max(0, Math.min(1, (view.paused ? view.turnLeft : turnEnd - t) / view.turnMs));
    bar.style.setProperty('--t', f);
    bar.classList.toggle('low', f < .3);
    const secs = $('secs'), left = Math.max(0, Math.ceil((view.paused ? view.turnLeft : turnEnd - t) / 1000));
    secs.textContent = left;
    secs.classList.toggle('long', left > 99);
    secs.classList.toggle('low', !view.bankOn && f < .3);
  }
  // นาฬิกาเดินเบาๆ ทุกวินาที เตือนตอนเหลือ 10 วิ (ถ้าเวลาต่อตายาวพอ) แล้วนับดังใน 5 วิสุดท้าย
  if (view.opts && !view.paused) {
    const s = Math.ceil((turnEnd - t) / 1000);
    if (s > 0 && s < warned) {
      const first = warned === Infinity, ten = s <= 10 && warned > 10 && view.turnMs >= 20000;
      warned = s;
      if (s <= 5) play('tick'); else if (ten) play('warn'); else if (!first) play('tock');
    }
  }
  // เวลาสำรองของเรา: อยู่ข้างป้ายชื่อตลอด และบอกเป็นคำตอนถึงตา
  const my = me(), using = view.bankOn && view.turn === view.me, bank = $('bank');
  const sec = Math.max(0, Math.ceil((!using ? my?.bank ?? 0 : view.paused ? view.turnLeft : turnEnd - t) / 1000));
  if (bank) { bank.textContent = `⏱\uFE0E ${sec}`; bank.classList.toggle('on', using); }
  if (lv && view.levelLeft != null) {
    const s = Math.max(0, Math.ceil((view.paused ? view.levelLeft : levelEnd - t) / 1000));
    const { cfg, level, next } = view;
    const then = cfg.breakEvery && (level + 1) % cfg.breakEvery === 0 ? tr`พักเบรก` : cfg.addonAt === level + 1 ? tr`ช่วง add-on` : `→ ${fmt(next.sb)}/${fmt(next.bb)}` + (next.ante && !view.ante ? tr` เริ่มมี ante` : '');
    lv.textContent = tr`Lv ${level + 1} อีก ${clock(s)} ${then}`;
  }
  tellClosing(t);
  const startNote = $('startNote');
  if (startNote) {
    const go = view.goLeft != null, min = view.startMin, here = view.players.filter(p => p.conn && (p.seat != null || p.tb != null)).length;
    const s = Math.max(0, Math.ceil(((go ? goEnd : startEnd) - t) / 1000)), days = Math.floor(s / 86400), hours = Math.floor(s / 3600) % 24;
    startNote.textContent = go ? tr`ครบ ${min || 2} คนแล้ว เริ่มใน ${clock(s)}`
      : view.startLate ? tr`ถึงเวลาเริ่มแล้ว รอให้ครบ ${min || 2} คน ตอนนี้ ${here} คน`
      : view.startAt ? tr`เริ่มเอง ${whenText(view.startAt)}${min ? tr` ถ้าครบ ${min} คน` : ''} อีก ${days ? tr`${days} วัน ${hours} ชม.` : s >= 3600 ? `${hours}:${clock(s % 3600).padStart(5, '0')}` : clock(s)}`
      : tr`เริ่มเองเมื่อครบ ${min} คน ตอนนี้ ${here} คน`;
    const beep = go ? 30 : view.startAt && !view.startLate ? 60 : 0; // เตือนตอนเริ่มนับ แล้วนับดังใน 5 วิสุดท้าย
    if (beep && s !== startBeep && (s === beep || (s <= 5 && s > 0))) play(s === beep ? 'warn' : 'tick');
    startBeep = beep && s;
  }
  const dealNote = $('dealNote');
  if (view.deal) {
    if (dealNote) dealNote.textContent = tr`ต้องตกลงครบทุกคนใน ${clock(Math.max(0, Math.ceil((view.paused ? view.deal.left : dealEnd - t) / 1000)))}`;
    if (lv) lv.textContent = tr`นาฬิกาหยุดอยู่`;
  }
  const keepNote = $('keepNote');
  if (keepNote) keepNote.textContent = tr`มีคนรอที่นั่ง เก็บที่ไว้ให้อีก ${clock(Math.max(0, Math.ceil((view.paused ? view.keepLeft : keepEnd - t) / 1000)))}`;
  const wait = view.rest?.left ?? view.waitLeft, restNote = $('restNote');
  if (wait != null) {
    const s = clock(Math.max(0, Math.ceil((view.paused ? wait : restEnd - t) / 1000)));
    if (lv && view.rest) lv.textContent = tr`${view.rest.addonOnly ? tr`ช่วง add-on` : tr`พักเบรก`} เหลือ ${s}`;
    if (restNote) restNote.textContent = view.rest ? view.rest.all ? tr`เลือกครบแล้ว เริ่มเล่นต่อใน ${s}` : tr`เริ่มเล่นต่อใน ${s}` : tr`รอ ${view.players.filter(p => p.place > 1 && !p.noRebuy && p.conn && p.buys < view.cfg.rebuyMax).map(p => p.name).join(', ')} ตัดสินใจ ${s}`;
  }
}
setInterval(tickClock, 200);

// ป้ายใหญ่บนหัวโต๊ะ ไม่บังไพ่กลางและปุ่ม เพิ่งเข้ามาระหว่าง level สุดท้ายก็ได้เห็นหนึ่งครั้ง
let closingSaid = '', closingTimer = 0;
function hideClosing() { clearTimeout(closingTimer); $('closing').hidden = true; }
function tellClosing(t) {
  const c = view.phase === 'playing' && view.levelLeft != null && !view.deal && closing(view);
  if (!c) return hideClosing();
  if (view.paused) return;
  const s = Math.max(0, Math.ceil((levelEnd - t) / 1000)), mark = markAt(s, view.cfg.levelMin), key = [c.level, c.late, c.rebuy, mark].join();
  if (key === closingSaid || !s) return;
  closingSaid = key;
  const what = c.late && c.rebuy ? tr`จบ level นี้ ปิด buy-in เข้าสาย และ rebuy` : c.late ? tr`จบ level นี้ ปิด buy-in เข้าสาย` : tr`จบ level นี้ ปิด rebuy`;
  const left = mark && mark - s < 5 ? tr`เหลือ ${mark / 60} นาที` : tr`เหลือ ${clock(s)}`;
  $('closing').className = mark === 60 ? 'last' : '';
  $('closing').replaceChildren(h('div', { class: 'card-in' }, h('b', { class: 'shout' }, mark ? left : tr`Level สุดท้าย!`), h('p', {}, what, !mark && [' · ', h('span', {}, left)]),
    c.addon && h('p', { class: 'more' }, tr`ยังมี add-on ${fmt(c.addon.chips)} ชิป หลังจบ level ${c.addon.at}`)));
  $('closing').hidden = false;
  play('closing');
  clearTimeout(closingTimer);
  closingTimer = setTimeout(hideClosing, 7000);
}

// ---------- หน้าต่างย่อย ----------

const dlg = $('dlg');
function openDialog(...body) { $('dlgBody').replaceChildren(...body.filter(x => x != null && x !== false)); if (!dlg.open) dlg.showModal(); }
$('dlgClose').addEventListener('click', () => dlg.close());
dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });

function invite() {
  const url = `${location.origin}${location.pathname}?${OUTSIDE}=1#${net.code}`;
  const at = startText(view);
  const input = h('input', { readonly: true, value: url, 'aria-label': tr`ลิงก์ห้อง`, onfocus: () => input.select() });
  const copy = h('button', { class: 'btn primary wide', onclick: async () => {
    try { await navigator.clipboard.writeText(url); copy.textContent = tr`คัดลอกแล้ว`; } catch { input.select(); }
  } }, tr`คัดลอกลิงก์`);
  openDialog(h('h2', {}, tr`ชวนเพื่อน`), h('p', {}, tr`ส่งลิงก์นี้ หรือบอกรหัสห้อง` + (at ? tr` เกม${at}` : '')), h('p', { class: 'bigcode' }, net.code), input, copy,
    navigator.share ? h('button', { class: 'btn wide', onclick: () => navigator.share({ title: tr`มาเล่นไพ่กัน`, ...(at && { text: tr`มาเล่นไพ่กัน ${at}` }), url }).catch(() => {}) }, tr`แชร์ไปแอปอื่น`) : '');
}
$('inviteBtn').addEventListener('click', invite);

function startDialog() {
  const form = startForm(view.startAt > Date.now() ? view.startAt : 0, view.startMin, () => maxSeats(view.cfg));
  openDialog(h('h2', {}, tr`ให้เกมเริ่มเอง`), h('p', { class: 'hint' }, tr`คนที่ไม่ได้เปิดหน้าเว็บอยู่ตอนเริ่มจะไม่ได้นั่งในทัวร์ ต้องเข้าสายแทน ปิดทั้งสองข้อถ้าจะกดเริ่มเอง`),
    h('div', { class: 'rules' }, form.els),
    h('button', { class: 'btn primary wide', onclick: () => { if (form.check()) { net.do({ t: 'startat', ...form.read() }); dlg.close(); } } }, tr`บันทึก`));
}

const prizePct = v => payoutFor({ payTable: PAY_TABLE, ...v.cfg }, v.players.filter(p => p.conn).length);
const DEAL_NAME = { icm: 'แบบ ICM', chip: 'ตามชิป' };
const ticketText = ({ money: m, cfg: c }) => tr`Satellite: ${m.closed ? '' : tr`ตอนนี้ `}ตั๋ว ${m.tix} ใบ ใบละ ${fmt(c.tixValue)} บาท` + (m.each ? tr` และเงินคนละ ${fmt(m.each)}` : '') + (m.prizes.length > m.tix ? tr` ที่ ${m.tix + 1} ได้ ${fmt(m.prizes[m.tix])}` : '')
  + (m.short && c.buyIn ? tr` กองมี ${fmt(m.pool)} ยังขาดค่าตั๋ว ${fmt(m.short)} ถ้าไม่ครบเจ้าของห้องออกเพิ่มเอง` : '');
const prizeText = v => v.money.tix ? ticketText(v) : tr`กองรางวัล ${fmt(v.money.pool)}${v.money.closed ? '' : tr` (ยังไม่ปิดรับ)`}${v.money.fee ? tr` หัก rake ${fmt(v.money.fee)} แล้ว` : ''}: ` + v.money.prizes.map((n, i) => tr`ที่ ${i + 1} ${fmt(n)}`).join(', ');

function dealDialog() {
  const v = view, live = v.players.filter(p => p.place == null), stacks = live.map(p => p.stack + p.total);
  const [icm, chip] = ['icm', 'chip'].map(k => dealShares(stacks, v.money.prizes, k));
  const ask = method => h('button', { class: 'btn primary', onclick: () => { net.do({ t: 'askdeal', method }); dlg.close(); } }, tr`ขอแบ่ง${tr(DEAL_NAME[method])}`);
  openDialog(h('h2', {}, tr`ตกลงแบ่งรางวัล`), h('p', { class: 'hint' }, tr`ICM คิดจากโอกาสจบแต่ละอันดับ ส่วนตามชิปแบ่งตามสัดส่วนชิป ระบบจะถามทุกคนหลังจบมือ และใช้ชิปตอนนั้นคิดยอดจริง`),
    h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, [tr`ชื่อ`, tr`ชิป`, 'ICM', tr`ตามชิป`].map(x => h('th', {}, x)))),
      h('tbody', {}, live.map((p, i) => h('tr', {}, [p.name, fmt(stacks[i]), fmt(icm[i]), fmt(chip[i])].map(x => h('td', {}, x))))))),
    h('div', { class: 'acts' }, ask('icm'), ask('chip')));
}

function scores() {
  if (!view) return;
  const cash = view.cfg.mode === 'cash', chips = p => p.stack + p.total, gain = p => chips(p) - p.bought;
  const list = [...view.players].sort((a, b) => cash ? gain(b) - gain(a) : (a.place ?? 0) - (b.place ?? 0) || chips(b) - chips(a));
  const { cfg, money: m } = view, done = m && view.phase === 'finished', ko = m && cfg.bountyMode !== 'off';
  const paid = p => (1 + p.buys) * cfg.buyIn + (p.addon ? cfg.addonCost : 0);
  const head = cash ? [tr`ชื่อ`, tr`ซื้อ`, tr`มีอยู่`, tr`ได้เสีย`] : done ? [tr`ชื่อ`, tr`ที่`, tr`จ่าย`, tr`รางวัล`, ...(ko ? [tr`ค่าหัว`] : []), tr`สุทธิ`]
    : [tr`ชื่อ`, tr`ซื้อ`, tr`ชิป`, tr`อันดับ`, ...(ko ? [tr`ค่าหัว`] : [])];
  const row = p => {
    const g = gain(p), at = view.tb != null && !(p.place > 1) ? p.tb ?? view.tb : null, name = cash || at == null ? p.name + (cash && p.seat == null ? tr` (ลุกแล้ว)` : '') : [p.name, h('small', {}, tr`โต๊ะ ${at + 1}`)];
    const times = tr`${1 + p.buys} ครั้ง`, small = x => h('small', {}, x);
    return cash ? [name, [times, small(tr`รวม ${fmt(p.bought)}`), p.tops > 0 && small(tr`เติม ${p.tops} ครั้ง`)], fmt(chips(p)), h('b', { class: g > 0 ? 'up' : g < 0 ? 'down' : '' }, (g > 0 ? '+' : '') + fmt(g))]
      : done ? [name, m.tix > 1 && p.place <= m.tix ? '–' : String(p.place), [fmt(paid(p)), p.buys > 0 && small(tr`ซื้อ ${times}|สรุป`)], m.tix && p.place <= m.tix ? [h('span', { class: 'tk' }, tr`ตั๋ว`), m.each > 0 && ` +${fmt(m.each)}`] : fmt(p.prize), ...(ko ? [fmt(p.won)] : []), signed(p.prize + p.won - paid(p))]
      : [name, [times, p.addon && small('+ add-on')], fmt(chips(p)), (p.place ? String(p.place) : tr`ยังเล่น`) + (p.prize ? tr` ได้ ${fmt(p.prize)}` : ''), ...(ko ? [fmt(p.won)] : [])];
  };
  openDialog(h('h2', {}, cash ? tr`สรุปได้เสีย` : tr`อันดับ (ลงแข่ง ${list.length} คน)`),
    h('div', { class: 'scroll sums' }, h('table', {}, h('thead', {}, h('tr', {}, head.map(x => h('th', {}, x)))),
      h('tbody', {}, list.map(p => h('tr', {}, row(p).map(x => h('td', {}, x))))))),
    m && !done && h('p', {}, prizeText(view)), ...(envPart(view) || []),
    view.rake > 0 && h('p', {}, tr`Rake เข้าระบบแล้ว `, h('b', {}, fmt(view.rake)), tr` ชิป`),
    done && m.fee > 0 && h('p', {}, tr`กองรางวัล ${fmt(m.pool + m.fee)} หัก rake ${cfg.feePct}% = `, h('b', {}, fmt(m.fee)), tr` เหลือแบ่ง ${fmt(m.pool)}`),
    done && m.tix > 0 && h('p', { class: 'hint' }, tr`สุทธิรวมมูลค่าตั๋ว ${fmt(cfg.tixValue)} แล้ว`),
    done && view.dealt && h('p', {}, tr`แบ่งรางวัลกัน${tr(DEAL_NAME[view.dealt])} อันดับเรียงตามชิป`),
    view.queue.n > 0 && h('p', {}, tr`รอคิว ${view.queue.n} คน: ${view.queue.names.join(', ')}`),
    h('button', { class: 'btn wide', onclick: () => net.do({ t: 'history' }) }, tr`ดูมือย้อนหลัง`),
    h('h3', {}, tr`เหตุการณ์ล่าสุด`), h('ul', { class: 'log' }, [...view.log].reverse().map(x => h('li', {}, trLine(x)))));
}
$('scoreBtn').addEventListener('click', scores);

// ---------- มือย้อนหลัง ----------

const STREET = ['Preflop', 'Flop', 'Turn', 'River'];
const tiny = c => h('span', { class: 'tiny ' + c[1] }, (c[0] === 'T' ? '10' : c[0]) + SUIT[c[1]][0] + '\uFE0E');
const ownNet = n => h('p', { class: 'mypts' }, tr`เงินสุทธิของคุณ `, signed(n), ' ', h('small', { class: 'only' }, tr`เห็นคนเดียว`));
const signed = n => h('b', { class: n > 0 ? 'up' : n < 0 ? 'down' : '' }, (n > 0 ? '+' : n < 0 ? '−' : '') + fmt(Math.abs(n)));

function onHistory(list) {
  const past = (g, i) => {
    const link = fromRoom(g), name = id => g.rows.find(r => r.id === id)?.name, won = g.rows.filter(r => r.net > 0), mine = g.rows.find(r => r.me);
    const steps = STREET.map((s, k) => [s, g.acts.filter(a => a[0] === k)]).filter(x => x[1].length);
    return h('details', { class: 'past', open: i === 0 },
      h('summary', {}, h('span', {}, h('b', {}, `#${g.no}`), g.tb != null && h('small', {}, ' ' + tr`โต๊ะ ${g.tb + 1}`), g.bomb && ' Bomb pot', ' ', won.map(r => r.name).join(', ') || tr`เสมอ`, g.bounty > 0 && ' (7-2)', g.rake > 0 && h('small', {}, ` rake ${fmt(g.rake)}`)), mine && signed(mine.net)),
      g.board.length > 0 && h('p', {}, g.board.map(tiny)), g.board2 && h('p', {}, g.board2.map(tiny)),
      h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, [tr`ชื่อ`, tr`ไพ่`, tr`ลง`, tr`ได้เสีย`].map(x => h('th', {}, x)))),
        h('tbody', {}, [...g.rows].sort((a, b) => b.net - a.net).map(r => h('tr', {},
          h('td', {}, r.name, r.hand && h('small', {}, r.hand)), h('td', {}, r.cards ? r.cards.map(c => c ? tiny(c) : h('span', { class: 'tiny hid', title: tr`ไม่เปิด` }, '?')) : r.folded ? 'Fold' : tr`ไม่เปิด`), h('td', {}, fmt(r.put)), h('td', {}, signed(r.net))))))),
      steps.map(([s, acts], k) => h('p', { class: 'steps' }, h('b', {}, s + ' '), !k && g.each > 0 && tr`Ante คนละ ${fmt(g.each)}, `, acts.map(([, id, a, n]) => `${name(id)} ${a}${n ? ' ' + fmt(n) : ''}`).join(', '))),
      link && h('button', { class: 'btn small', onclick: () => hand.share(link) }, tr`แชร์มือนี้`));
  };
  openDialog(h('h2', {}, tr`มือย้อนหลัง`), list.length ? h('p', { class: 'hint' }, tr`${list.length} มือล่าสุด ไพ่ที่ไม่ได้เปิดจะเห็นแค่ของตัวเอง`) : h('p', {}, tr`ยังไม่มีมือที่เล่นจบ`),
    h('div', {}, list.map(past)));
  dlg.scrollTop = 0;
}

// ---------- อีโมจิและข้อความสั้น ----------

const QUICK = ['👏', '😂', '😱', '🔥', '🍿']; // ปุ่มลัดในแถบล่างของผู้ชม
const cheering = () => !!view && (view.watch || !me()); // ไม่ได้เล่น ส่งได้แค่อีโมจิ
// ประโยคสำเร็จรูปส่งเป็นภาษาไทยเสมอ แต่ละเครื่องแสดงเป็นภาษาของตัวเอง
const sayText = x => PHRASES.includes(x) ? tr(x) : x;
const PHRASES = ['โชคดีนะ', 'มือสวย!', 'คิดนานจัง', 'อีกมือ!', 'ขอบคุณสำหรับชิป',
  'สิ่งศักดิ์สิทธิ์ๆๆ', 'ไม่เชื่อหรอก', 'เหลือจะเชื่อ !', 'หมอบก็ได้...', 'River ช่วยชีวิต', 'ดวงล้วนๆ', 'โดนอีกแล้ว', 'รอดหวุดหวิด!', 'ขอเอาคืนนะ', 'จ่ายค่าเรียนไปก่อน'];

// ข้อความย้อนหลัง เจ้าห้องเก็บให้ ต่อกลับเข้ามาก็ยังอ่านได้
const KEEP = 40;
let chat = [], unread = 0, chatBox = null;
function onChat(list) {
  const now = Date.now();
  chat = list.map(({ id, name, text, ago }) => ({ id, name, text, at: now - ago }));
  drawChat();
}
function drawChat() {
  if (chatBox?.isConnected && dlg.open) {
    chatBox.replaceChildren(...(chat.length ? chat.map(m => h('li', { class: m.id === view?.me ? 'me' : '' },
      h('small', {}, new Date(m.at).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })), h('span', {}, h('b', {}, m.name), ' ', sayText(m.text)))) : [h('li', {}, tr`ยังไม่มีข้อความ`)]));
    chatBox.scrollTop = chatBox.scrollHeight;
    unread = 0;
  }
  $('unread').hidden = !unread;
  $('unread').textContent = unread > 9 ? '9+' : unread;
}

// โชว์ 5 ปุ่มที่ใช้บ่อย ปุ่ม + เปิดที่เหลือต่อท้าย เปิดได้ทีละชุด กล่องข้อความย้อนหลังจึงได้ที่เหลือทั้งหมด
const usedOf = key => { try { const x = JSON.parse(store.get(key)); return Array.isArray(x) ? x : []; } catch { return []; } };
function picker({ key, list, base, cls, small, label, all, send }) {
  const top = topOf(list, base, usedOf(key)), rest = list.filter(x => !top.includes(x));
  const pick = x => h('button', { class: 'btn' + (small ? ' small' : ''), onclick: () => { store.set(key, JSON.stringify(remember(usedOf(key), x))); send(x); } }, label(x));
  const more = h('button', { class: 'btn more' + (small ? ' small' : ''), 'aria-label': all }), box = h('div', { class: cls });
  const open = on => {
    more.textContent = on ? '−' : '＋'; more.setAttribute('aria-expanded', on);
    box.replaceChildren(...top.map(pick), more, ...(on ? rest.map(pick) : []));
  };
  open(false);
  return { box, more, open };
}

function sayPanel(full = false) {
  const send = text => { if (text.trim()) net.do({ t: 'say', text }); dlg.close(); };
  const face = { cls: 'emoji', label: x => x, all: tr`อีโมจิทั้งหมด`, send }, watching = cheering();
  const sets = watching ? [picker({ ...face, key: 'poker-top-cheer', list: CHEERS, base: QUICK })]
    : [picker({ ...face, key: 'poker-top-emoji', list: EMOJI, base: ['😂', '😭', '👏', '🔥', '👍'] }),
      picker({ key: 'poker-top-phrase', list: PHRASES, base: PHRASES.slice(0, 5), cls: 'phrases', small: true, label: x => tr(x), all: tr`ข้อความด่วนทั้งหมด`, send })];
  const show = set => { for (const x of sets) x.open(x === set); chatBox.scrollTop = chatBox.scrollHeight; };
  for (const x of sets) x.more.addEventListener('click', () => { show(x.more.getAttribute('aria-expanded') === 'true' ? null : x); x.more.focus(); });
  chatBox = h('ul', { class: 'chat', 'aria-label': tr`ข้อความย้อนหลัง`, tabindex: 0 });
  const input = h('input', { maxlength: 40, placeholder: tr`พิมพ์เอง ไม่เกิน 40 ตัว`, 'aria-label': tr`ข้อความ`, autocomplete: 'off' });
  openDialog(h('div', { class: 'say' }, h('h2', {}, watching ? tr`ส่งอีโมจิ` : tr`ข้อความ`), chatBox, sets.map(x => x.box),
    watching ? h('p', { class: 'hint' }, tr`ผู้ชมส่งได้แค่อีโมจิ ถ้าอยากพิมพ์คุยต้องลงเล่น`)
      : h('form', { class: 'joinrow', onsubmit: e => { e.preventDefault(); send(input.value); } }, input, h('button', { class: 'btn primary' }, tr`ส่ง`))));
  drawChat();
  if (full) show(sets[0]);
}
$('sayBtn').addEventListener('click', () => sayPanel());

// อีโมจิของผู้ชมลอยขึ้นจากมุมล่างซ้าย ไม่ทับไพ่ใคร ไม่มีเสียง และไม่เข้าข้อความย้อนหลัง
function cheer(text, name) {
  if (!prefs.emotes || !view) return;
  const box = $('bubbles'), old = box.querySelectorAll('.cheer');
  if (old.length >= 8) old[0].remove();
  const el = h('div', { class: 'cheer', style: { '--dx': Math.round(Math.random() * 10) + 'px' }, 'aria-hidden': 'true' }, text, h('small', {}, name));
  box.append(el);
  setTimeout(() => el.remove(), 3200);
}

function crowd() {
  const { watchers } = view;
  openDialog(h('h2', {}, tr`ผู้ชม ${watchers.length} คน`), h('p', { class: 'hint' }, tr`ผู้ชมเห็นแค่ไพ่กลางกับไพ่ที่เปิดแล้ว และส่งได้แค่อีโมจิ`),
    h('ul', { class: 'crowd' }, watchers.map(w => h('li', {}, h('b', {}, w.name), isBoss() && h('button', { class: 'btn small', 'aria-label': tr`เชิญ ${w.name} ออก`, onclick: () => { if (confirm(tr`เชิญ ${w.name} ออกจากห้องไหม`)) { net.do({ t: 'kick', id: w.id }); dlg.close(); } } }, tr`เชิญออก`)))));
}
$('crowd').addEventListener('click', crowd);

function onSay(id, text, name) {
  if (name != null) return cheer(text, name);
  const p = view && player(id);
  if (p) {
    chat = [...chat, { id, name: p.name, text, at: Date.now() }].slice(-KEEP);
    if (id !== view.me) unread++;
    drawChat();
  }
  if (!prefs.emotes || !p) return;
  const ghost = haunts(view, p), slot = p.seat == null || (ghost && !prefs.ghosts) ? -1 : (p.seat - (me()?.seat ?? 0) + MAX_SEATS) % MAX_SEATS, big = /^\p{Extended_Pictographic}/u.test(text) && [...text].length < 4;
  const box = $('bubbles'), put = el => { box.append(el); setTimeout(() => el.remove(), big ? 4500 : 8000); };
  for (const el of box.querySelectorAll(`.bubble[data-id="${id}"]`)) el.remove();
  // ข้างป้ายมีแค่อีโมจิหรือ 💬 ตัวข้อความไปอยู่มุมบนซ้ายขวาที่ไม่มีไพ่ใคร
  if (slot >= 0) put(h('div', { class: ['bubble', !big && 'dots', ghost && 'boo', slot === 0 ? 'mine' : slot > 5 && 'right'].filter(Boolean).join(' '), style: pos(ghost ? GHOST : SEAT, slot), 'data-id': id, 'aria-hidden': !big && 'true' }, big ? text : '💬'));
  if (!big || slot < 0) {
    const at = side => box.querySelector('.says.' + side), near = slot > 5 ? ['right', 'left'] : ['left', 'right'];
    const side = near.find(s => at(s)?.dataset.id === String(id)) || near.find(s => !at(s)) || near.sort((a, b) => at(a).dataset.at - at(b).dataset.at)[0]; // เต็มทั้งสองมุมก็แทนอันเก่ากว่า
    at(side)?.remove();
    put(h('div', { class: 'says ' + side, 'data-id': id, 'data-at': performance.now() }, h('span', {}, h('b', {}, (p.place > 1 && prefs.ghosts ? '👻 ' : '') + p.name), ' ', sayText(text))));
  }
  play('say');
}

function rulesDialog() {
  const v = view, cfg = { ...v.cfg, ...v.newRules }, lines = ruleLines(cfg), tour = cfg.mode === 'tournament';
  if (!isBoss()) return openDialog(h('h2', {}, tr`กติกาของห้องนี้`), lines.length ? h('ul', { class: 'lines' }, lines.map(x => h('li', {}, x))) : h('p', {}, tr`ไม่ได้เปิดกติกาเสริมไว้`));
  const form = rulesForm(cfg, !tour, { locked: v.phase !== 'lobby', closed: !!v.money?.closed && v.phase !== 'lobby' }), levelMin = tour && levelInput(cfg.levelMin);
  let speed = cfg.speed;
  const eta = etaBox(), line = h('p', {}), guess = () => {
    const c = { ...cfg, ...form.read(), levelMin: +levelMin.value, levels: table.get() };
    if (c.levelMin < 1) return;
    eta.draw(c); eta.el.hidden = v.phase !== 'lobby'; line.textContent = etaText(c);
  };
  const own = () => { speed = 'custom'; guess(); }, table = tour && blindTable(cfg.levels, cfg.antes, v.level, own, form.ante);
  if (tour) { levelMin.addEventListener('input', own); form.onAnte(table.draw); for (const e of ['input', 'change']) form.el.addEventListener(e, guess); guess(); }
  const save = () => {
    if (!form.valid()) return;
    const rules = form.read();
    if (tour && v.phase === 'lobby') keepPay(rules);
    net.do({ t: 'rules', rules: { ...rules, ...(tour && { speed, levelMin: +levelMin.value || cfg.levelMin, levels: table.get(), antes: table.antes() }) } });
    dlg.close();
  };
  openDialog(h('h2', {}, tr`กติกาของห้องนี้`), h('p', { class: 'hint' }, tr`ถ้าแก้ระหว่างเล่น จะมีผลตั้งแต่มือถัดไป`), cfg.final && h('p', { class: 'hint' }, tr`Grand Final ล็อกชิปตั้งต้นไว้ และเปิด rebuy, add-on, bounty หรือ rake ไม่ได้`), form.el,
    tour && h('label', { class: 'field' }, tr`Blind ขึ้นทุก (นาที) เริ่มใช้ level ถัดไป`, levelMin),
    tour && h('div', { class: 'timing' }, eta.el, line, h('details', {}, h('summary', {}, tr`ตาราง blind (แก้ได้)`), table.el)),
    h('button', { class: 'btn primary wide', onclick: save }, tr`บันทึก`));
}

// ตาราง blind ของทัวร์ ทุกคนเปิดดูได้
function levelTable(c, level) { // level = ตอนนี้อยู่ level ไหน (นับจาก 0) ยังไม่เริ่มเป็น null
  const rows = [];
  for (let i = 0; i < Math.max(c.levels.length, (level ?? 0) + 2); i++) {
    const sb = sbAt(c.levels, i), now = i === level;
    rows.push(h('tr', { class: now ? 'now' : level != null && i < level ? 'gone' : '', 'aria-current': now }, [i + 1, sb, sb * 2, anteAt(c, i)].map((x, k) => h('td', {}, k === 3 && !x ? '–' : fmt(x)))));
    const stop = [c.addonAt === i + 1 && tr`ซื้อ add-on`, c.breakEvery && (i + 1) % c.breakEvery === 0 && tr`พักเบรก ${c.breakMin} นาที`].filter(Boolean).join(tr` และ `);
    if (stop) rows.push(h('tr', { class: 'rest' }, h('td', { colspan: 4 }, stop)));
  }
  return h('table', { class: 'levels' }, h('thead', {}, h('tr', {}, ['Level', 'Small', 'Big', 'Ante'].map(x => h('th', {}, x)))), h('tbody', {}, rows));
}
function structure() {
  const v = view, c = { ...v.cfg, ...v.newRules };
  openDialog(h('h2', {}, tr`โครงสร้างทัวร์`), h('p', {}, tr`${tr(SPEED_NAME[c.speed])} · ขึ้นทุก ${c.levelMin} นาที · ชิปเริ่มต้น ${fmt(c.stack)}`),
    etaText(c) && h('p', {}, etaText(c)),
    v.money && h('p', {}, prizeText(v)), ...(envPart(v) || []),
    h('ul', { class: 'lines' }, ruleLines(c).map(x => h('li', {}, x))),
    isBoss() && v.phase !== 'finished' && h('button', { class: 'btn wide', onclick: rulesDialog }, tr`แก้กติกาและตาราง blind`),
    levelTable(c, v.phase === 'playing' ? v.level : null));
  dlg.scrollTop = 0;
}
$('info').addEventListener('click', () => { if (view) view.cfg.mode === 'tournament' ? structure() : rulesDialog(); });

$('menuBtn').addEventListener('click', () => {
  const v = view, my = v && me(), items = [];
  const add = (text, fn, cls = '') => items.push(h('button', { class: 'btn wide ' + cls, onclick: () => { dlg.close(); fn(); } }, text));
  if (cloud.me?.admin && asks.length) add(tr`มีคนรออนุมัติ ${asks.length} คน`, ui.approvals, 'askbtn');
  if (v && my?.seat != null && v.phase === 'playing' && !my.place) {
    const between = !(my.inHand && v.street && v.street !== 'end');
    if (v.cfg.mode === 'cash' && my.stack < v.cfg.stack && between) add(tr`เติมชิปให้ครบ ${fmt(v.cfg.stack)}`, () => net.do({ t: 'rebuy' }));
    add(my.sitOut ? tr`กลับมาเล่น` : tr`พักสักครู่`, () => net.do({ t: 'sitout', on: !my.sitOut }));
    if (v.cfg.straddle) add(my.straddle ? tr`เลิก Straddle` : tr`Straddle ทุกครั้งที่ถึงคิว (2 BB)`, () => net.do({ t: 'straddle', on: !my.straddle }));
    if (v.cfg.mode === 'cash') add(tr`ลุกจากโต๊ะ (ดูต่อได้)`, () => net.do({ t: 'leave' }));
  }
  if (v?.phase === 'lobby' && !net.isHost && my && !v.watch) add(tr`ดูอย่างเดียว ไม่เล่น`, () => net.do({ t: 'watch' }));
  if (v?.canDeal) add(tr`ขอตกลงแบ่งรางวัล`, dealDialog);
  if (v && isBoss() && v.phase === 'playing' && v.cfg.mode === 'cash') add(v.bombNext ? tr`ยกเลิก Bomb pot มือหน้า` : tr`มือหน้าเป็น Bomb pot (ลงคนละ ${v.cfg.bombBB} BB)`, () => net.do({ t: 'bomb', on: !v.bombNext }));
  if (v && v.phase !== 'lobby') add(tr`ชวนเพื่อน`, invite);
  if (v) add(tr`มือย้อนหลัง`, () => net.do({ t: 'history' }));
  if (v?.recap) add(tr`ไฮไลต์ทัวร์ล่าสุด`, () => net.do({ t: 'recap' }));
  if (v?.cfg.mode === 'tournament') add(tr`คะแนนสะสมของห้องนี้`, () => askSeason());
  if (v && cloud.me) add(tr`อันดับของกลุ่ม`, openRank);
  if (v?.cfg.mode === 'tournament') add(tr`โครงสร้างทัวร์และตาราง blind`, structure);
  if (v) add(isBoss() ? tr`แก้กติกา` : tr`กติกา`, rulesDialog);
  if (full.way) add(full.label(), full.toggle);
  add(tr`ตั้งค่าเสียง หน้าจอ และธีมโต๊ะ`, settings);
  if (!net.isHost) add(tr`ออกจากห้อง`, () => {
    if (!confirm(tr`ออกจากห้องไหม`)) return;
    if (view?.queue.pos) net.do({ t: 'queue', on: false });
    if (my) net.do({ t: 'leave' });
    setTimeout(() => exit(), 300);
  }, 'danger');
  if (v && isBoss()) {
    if (v.phase === 'playing') add(v.paused ? tr`เล่นต่อ` : tr`พักเกมทั้งโต๊ะ`, () => net.do({ t: 'pause', on: !v.paused }));
    for (const p of v.players) if (p !== my && (p.seat != null || p.tb != null) && !p.place) add(tr`เชิญ ${p.name} ออก`, () => { if (confirm(tr`เชิญ ${p.name} ออกจากโต๊ะไหม`)) net.do({ t: 'kick', id: p.id }); });
    if (net.isHost && cloud.me) add(v.desk ? tr`กลับมาเล่นที่เครื่องนี้` : tr`ให้เครื่องนี้คุมโต๊ะอย่างเดียว`, () => net.do({ t: 'desk', on: !v.desk }));
    add(tr`ปิดห้อง`, closeRoom, 'danger apart');
  }
  openDialog(h('h2', {}, tr`ห้อง ${net.code}`), h('div', { class: 'stackv' }, items));
});

// ถามสองครั้ง ปุ่มยืนยันครั้งที่สองอยู่คนละตำแหน่งและกดได้หลังหนึ่งวินาที กันกดรัว
function closeRoom() {
  const n = view.players.filter(p => p !== me() && p.conn).length;
  const keep = cls => h('button', { class: 'btn wide ' + cls, onclick: () => dlg.close() }, tr`ไม่ปิด เล่นต่อ`);
  openDialog(h('h2', {}, tr`ปิดห้องไหม`), h('p', {}, tr`เกมจะจบทันที${n ? tr` และเพื่อน ${n} คนจะหลุดออก` : ''} กลับมาเล่นต่อไม่ได้${net.isHost || net.server ? '' : tr` ถ้าจะเปิดห้องใหม่ที่คอม ต้องกลับไปกดที่เครื่องนั้น`}`),
    h('button', { class: 'btn wide danger', onclick: () => {
      const yes = h('button', { class: 'btn wide danger', disabled: true, onclick: exitRoom }, tr`ยืนยันปิดห้อง`);
      openDialog(h('h2', {}, tr`แน่ใจนะ ปิดห้องจริงๆ`), keep('primary'), yes);
      setTimeout(() => { yes.disabled = false; }, 1000);
    } }, tr`ปิดห้อง`), keep('primary'));
}
function exitRoom() { dlg.close(); if (net.isHost) exit(); else net.do({ t: 'close' }); }

// ธีมยอดนิยมของกลุ่ม จำไว้ในเครื่อง ถามใหม่ไม่เกินวันละสองครั้ง
const TOP_KEY = 'poker-top-themes' + profile;
function topCache() { try { return JSON.parse(store.get(TOP_KEY)) || {}; } catch { return {}; } }
const popular = () => { const { top } = topCache(); return cloud.me && Array.isArray(top) ? THEMES.map(t => t[0]).filter(id => top.includes(id)).sort((a, b) => top.indexOf(a) - top.indexOf(b)) : []; };
async function loadPopular() { // true = อันดับเปลี่ยน
  if (!cloud.me || Date.now() - (topCache().at || 0) < 12 * 36e5) return false;
  try {
    const was = popular().join(), top = topThemes(await cloud.themeUse(Date.now() - 60 * 864e5), THEMES.map(t => t[0]));
    store.set(TOP_KEY, JSON.stringify({ at: Date.now(), top }));
    return top.join() !== was;
  } catch (e) { if (!e.code) console.error(e); return false; } // ไม่มีเน็ตก็เลือกธีมได้ตามปกติ
}

function settings() {
  const change = (k, v) => {
    setPref(k, v);
    $('sayBtn').hidden = !prefs.emotes;
    redraw();
  };
  const swatch = (id, rank) => h('label', { class: 'swatch' },
    h('input', { type: 'radio', name: 'theme', checked: prefs.theme === id, onchange: () => { change('theme', id); net?.do({ t: 'theme', id }); } }),
    h('span', { class: 'mini', 'data-theme': id }, h('i'), h('b'), rank && h('em', { 'aria-label': tr`อันดับ ${rank}` }, rank)), tr(THEMES.find(t => t[0] === id)[1]));
  const themes = h('div', { class: 'stackv' }), drawThemes = top => themes.replaceChildren(...[
    top.length && h('p', { class: 'hint' }, tr`ใช้บ่อยสุดในกลุ่ม (60 วันล่าสุด)`), top.length && h('div', { class: 'swatches top' }, top.map((id, i) => swatch(id, i + 1))),
    top.length && h('p', { class: 'hint' }, tr`ธีมอื่น`), h('div', { class: 'swatches' }, THEMES.filter(([id]) => !top.includes(id)).map(([id]) => swatch(id))),
  ].filter(Boolean));
  drawThemes(popular());
  loadPopular().then(changed => { if (changed && !themes.contains(document.activeElement)) drawThemes(popular()); });
  const switches = list => list.filter(([k]) => k === 'tall' ? canTall() : k !== 'vibrate' || navigator.vibrate).map(([k, label, demo]) => h('label', { class: 'switch' }, tr(label),
    h('input', { type: 'checkbox', role: 'switch', checked: prefs[k], onchange: e => {
      change(k, e.target.checked);
      if (k === 'sound') subs.disabled = !e.target.checked;
      if (e.target.checked) play(demo || (k === 'sound' ? 'turn' : ''));
    } })));
  const digits = h('fieldset', { class: 'seg digits', 'aria-label': tr`ขนาดตัวเลขและหน้าไพ่` }, DIGITS.map(([name, z], i) => h('label', {},
    h('input', { type: 'radio', name: 'digits', checked: prefs.digits === i, onchange: () => change('digits', i) }), h('span', {}, h('b', { style: { 'font-size': z + 'rem' } }, '2,350'), tr(name)))));
  const [[soundName, [master, ...rest]], [screenName, screen]] = GROUPS;
  const volume = h('label', { class: 'volume' }, tr`ความดัง`,
    h('input', { type: 'range', min: 5, max: 100, value: prefs.volume, onchange: e => { change('volume', +e.target.value); play('turn') || play('call'); } }));
  const subs = h('fieldset', { class: 'subs', disabled: !prefs.sound }, volume, switches(rest));
  openDialog(h('h2', {}, tr`ตั้งค่า`), h('p', { class: 'hint' }, tr`มีผลเฉพาะเครื่องคุณ เพื่อนไม่เห็น`),
    h('h3', {}, 'ภาษา / Language'), langPicker('lang2', () => { if (live.on) { live.redraw(); return settings(); } if (!net) return reloadHome(); if (view) { barKey = null; render(); } settings(); }),
    h('h3', {}, tr`รูปโปรไฟล์`), facePicker(),
    h('h3', {}, tr`ธีมโต๊ะ`), themes,
    h('h3', {}, tr(screenName)), h('p', {}, tr`ขนาดตัวเลขและหน้าไพ่`), digits, h('div', {}, switches(screen)),
    h('h3', {}, tr(soundName)), h('div', {}, switches([master]), subs));
}
$('homeSettings').addEventListener('click', settings);
const full = fullUI({ h, inApp: IN_APP, room: () => net?.code, openDialog });

function exit(message) {
  net?.close();
  history.replaceState(null, '', location.pathname + location.search);
  showHome(message);
}

addEventListener('beforeunload', e => { if (net?.isHost && (view?.desk || view?.startAt || view?.startMin) || net?.isHost && view?.players.some(p => p !== me() && p.conn)) e.preventDefault(); });
addEventListener('hashchange', () => { if (!net) showHome(); });

// ---------- เริ่ม ----------

if (IN_APP === 'LINE' && cloud.enabled && !cloud.me && handRoute() == null && !new URLSearchParams(location.search).has(OUTSIDE)) {
  const u = new URL(location.href);
  u.searchParams.set(OUTSIDE, '1');
  location.replace(u);
}
addEventListener('storage', () => { if (!net) drawAccount(); }); // login หรือออกจากระบบในอีกแท็บ
applyPrefs();
$('sayBtn').hidden = !prefs.emotes;
syncForm();
const saved = savedRoom();
if (saved && saved.token === token && linkCode() === saved.code) resume(); // เจ้าห้องรีเฟรช
else { let note = ''; try { note = sessionStorage.getItem(NOTE_KEY); sessionStorage.removeItem(NOTE_KEY); } catch { /* โหมดส่วนตัว */ } showHome(note); }
cloud.sync().then(() => { syncFace(); if (!net) drawAccount(); }).catch(() => { if (!net) drawAccount(); }).finally(() => { checkAsks(); checkServer(); cloud.markSeen(); });

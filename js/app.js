/* global Peer */
import { bestHand, positions, MAX_SEATS, SPEEDS, MAX_LEVELS, levelsFor, estimateMin, dealShares } from './engine.js';
import { Host, Client, okFace, newCode, parseCode, savedRoom } from './net.js';
import * as cloud from './cloud.js';
import { accountUI } from './account.js';
import { rankUI } from './rank.js';
import { recapUI } from './recap.js';
import { prefs, setPref, applyPrefs, canTall, THEMES, GROUPS, play, buzz, soundsFor } from './prefs.js';

const $ = id => document.getElementById(id);
const fmt = n => Number(n).toLocaleString('en-US');
// จำนวนชิปบนโต๊ะ แสดงเป็น BB ได้ตามที่แต่ละคนตั้ง
const inBB = n => Math.round(n / view.bb * 100) / 100;
const amt = n => prefs.showBB && view?.bb ? (Math.round(n / view.bb * 10) / 10).toLocaleString('en-US') + ' BB' : fmt(n);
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

let net = null, view = null, turnEnd = 0, levelEnd = 0, restEnd = 0, keepEnd = 0, dealEnd = 0;
let warned = Infinity; // วินาทีล่าสุดที่เตือนไปแล้วในตานี้
let barKey = null, raiseTo = 0;
let seen = { hand: 0, board: 0, board2: 0 };
let plan = null;   // สิ่งที่เลือกไว้ล่วงหน้า { key, kind: 'fold' | 'match', n }
let autoTurn = 0;  // ตาที่กำลังเล่นให้ตามที่เลือกไว้

// ---------- หน้าแรก ----------

const nameInput = $('name');
nameInput.value = store.get('poker-name' + profile) || '';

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
const ui = accountUI({ h, openDialog, closeDialog: () => dlg.close(), onChange: drawAccount });
const showRank = rankUI({ h, openDialog, tiny: c => tiny(c), signed: n => signed(n), onSignedOut: () => { if (!net) drawAccount(); } });
const onRecap = recapUI({ h, openDialog, tiny: c => tiny(c), signed: n => signed(n), myId: () => view?.me });
function drawAccount() {
  // เปิดระบบบัญชีไว้: ต้อง login ก่อนถึงจะเปิดหรือเข้าห้องได้ ไม่ได้เปิดไว้: ใช้แค่ชื่อเล่น
  const locked = cloud.enabled && !cloud.me, code = parseCode(location.hash), s = savedRoom(), mine = s && s.token === token;
  $('account').hidden = !cloud.enabled; $('nameBox').hidden = cloud.enabled;
  $('joinForm').hidden = locked;
  $('createForm').hidden = locked || !!code; // มาจากลิงก์เชิญ ให้เห็นแค่ปุ่มเข้าห้อง
  $('resume').hidden = locked || !mine;
  if (mine) $('resume').textContent = `กลับไปเปิดห้อง ${s.code} ต่อ`;
  if (cloud.enabled) $('account').replaceChildren(cloud.me
    ? h('div', { class: 'stackv' }, h('div', { class: 'whoami' }, h('b', {}, cloud.me.name), h('button', { class: 'btn', onclick: ui.account }, 'บัญชีของฉัน')),
      h('button', { class: 'btn wide', onclick: showRank }, 'อันดับของกลุ่ม'))
    : h('div', { class: 'stackv' }, h('p', {}, code ? `เข้าสู่ระบบก่อน แล้วค่อยเข้าห้อง ${code}` : 'เข้าสู่ระบบก่อนเปิดหรือเข้าห้อง'), h('button', { class: 'btn primary wide', onclick: () => ui.signIn() }, 'เข้าสู่ระบบ'),
      h('button', { class: 'btn wide', onclick: () => ui.signUp() }, 'สมัครบัญชีใหม่'), h('p', { class: 'hint' }, 'สมัครครั้งเดียว ใช้รหัสเชิญของกลุ่ม')));
}

function showHome(message) {
  drawAccount();
  net = view = null;
  document.title = "The Final Table · Texas Hold'em กับเพื่อน";
  $('room').hidden = true; $('home').hidden = false;
  const code = parseCode(location.hash);
  if (code) $('code').value = code;
  if (message) openDialog(h('p', {}, message));
}

const PAYOUTS = [['', 'ตามจำนวนคน'], ['100', 'ที่ 1 ได้หมด'], ['65/35', '65/35'], ['50/30/20', '50/30/20'], ['40/30/20/10', '40/30/20/10']];
const BOUNTY_NAME = { fixed: 'คงที่', pko: 'PKO', mystery: 'Mystery' };
const BOUNTY_HINT = {
  fixed: 'น็อกแล้วได้ค่าหัวเต็ม', pko: 'ได้ครึ่งหนึ่งทันที อีกครึ่งไปเพิ่มค่าหัวของคนน็อก', mystery: 'น็อกแล้วเปิดซองสุ่มรางวัล ซองสุดท้ายเป็นของแชมป์',
};

// ชุดตัวเลือกกติกา ใช้ทั้งหน้าเปิดห้องและเมนูของเจ้าห้อง
function rulesForm(cfg, cash, { locked = false, closed = false } = {}) { // locked = เริ่มแล้ว แก้เรื่องเงินไม่ได้
  const num = (value, min, max) => h('input', { type: 'number', inputmode: 'numeric', value, min, max, required: true });
  const val = i => Math.min(+i.max, Math.max(+i.min, Math.round(+i.value) || 0));
  const row = (title, hint, on, fields = [], only = null) => {
    const box = h('input', { type: 'checkbox', role: 'switch', checked: !!on });
    const more = h('fieldset', { class: 'opts' }, fields);
    const sync = () => { more.hidden = more.disabled = !box.checked || !fields.length; }; // disabled: ช่องที่ซ่อนอยู่ต้องไม่กันการส่งฟอร์ม
    box.addEventListener('change', sync); sync();
    const el = h('fieldset', { class: 'rule' }, h('label', { class: 'switch' }, h('span', {}, h('b', {}, title), h('small', {}, hint)), box), more);
    return { el, only, box, get on() { return box.checked; } };
  };
  const inline = (a, input, b) => h('label', {}, a, input, b);
  const seven = num(cfg.sevenTwo || 3, 1, 50), every = num(cfg.bombEvery || 10, 1, 100), bombBB = num(cfg.bombBB || 5, 1, 50), bank = num(cfg.bankSec || 30, 5, 300);
  const lv = n => num(n, 1, MAX_LEVELS);
  const anteFrom = lv(cfg.anteFrom || 3), breakEvery = lv(cfg.breakEvery || 6), breakMin = num(cfg.breakMin || 5, 1, 60), lateUntil = lv(cfg.lateUntil || 4);
  const rebuyMax = num(cfg.rebuyMax || 1, 1, 20), rebuyUntil = lv(cfg.rebuyUntil || 4), addonAt = lv(cfg.addonAt || 4), addonStack = num(cfg.addonStack || 2000, 1, 10000000);
  addonStack.className = 'long';
  let ownAddon = !!cfg.addonAt;
  addonStack.addEventListener('input', () => { ownAddon = true; });
  const pick = (options, value) => h('select', {}, options.map(([v, text]) => h('option', { value: v, selected: v === value }, text)));
  const asText = (cfg.payout || []).join('/'), known = PAYOUTS.some(x => x[0] === asText);
  const buyIn = num(cfg.buyIn || 100, 1, 10000000), addonCost = num(cfg.addonCost || cfg.buyIn || 100, 0, 10000000), bounty = num(cfg.bounty || 50, 1, 10000000);
  const payout = pick([...PAYOUTS, ['own', 'กำหนดเอง']], known ? asText : 'own'), own = h('input', { value: asText || '50/30/20', class: 'long', 'aria-label': 'เปอร์เซ็นต์แต่ละอันดับ คั่นด้วย /' });
  const rake = num(cfg.rakePct || 5, .5, 20), rakeCap = num(cfg.rakeCap ?? 3, 0, 1000);
  const fee = num(cfg.feePct || 2, .5, 20);
  for (const x of [rake, fee]) { x.step = .5; x.setAttribute('inputmode', 'decimal'); }
  const percent = x => Math.min(20, Math.max(.5, +x.value || 0));
  const early = num(cfg.earlyPct || 20, 1, 100);
  const turn = num(cfg.shuffleEvery || 30, 1, 240), turnBy = pick([['min', 'นาที'], ['level', 'level']], cfg.shuffleBy || 'min');
  const mode = pick(Object.entries(BOUNTY_NAME), cfg.bountyMode && cfg.bountyMode !== 'off' ? cfg.bountyMode : 'pko');
  const percents = () => own.value.split(/[^0-9]+/).filter(Boolean).map(Number);
  for (const x of [buyIn, addonCost, bounty]) x.className = 'long';
  const payLabel = inline('ค่า add-on', addonCost, '');
  const r = {
    prize: row('กองรางวัล', 'เว็บคิดยอดให้อย่างเดียว ไม่มีการรับจ่ายเงิน', cfg.buyIn, [inline('ค่าเข้า', buyIn, ''), inline('แบ่ง', payout, ''), own], 'tour'),
    fee: row('Rake', 'หักจากกองรางวัลเข้าระบบเป็นค่าดูแล ก่อนแบ่งรางวัล ไม่แตะค่าหัว', cfg.feePct, [inline('หัก', fee, '%')], 'tour'),
    bounty: row('Bounty', 'น็อกใครได้ค่าหัวคนนั้น ค่าหัวหักจากค่าเข้า', cfg.bountyMode && cfg.bountyMode !== 'off', [inline('แบบ', mode, ''), inline('ค่าหัว', bounty, ''), h('small', {})], 'tour'),
    bubble: row('Bubble protection', 'คนที่ตกรอบก่อนติดรางวัลพอดี ได้ค่าเข้าคืนจากกอง แต่ไม่เกินรางวัลต่ำสุด', cfg.bubble, [], 'tour'),
    seven: row('โหมด 7-2', 'ชนะด้วย 7-2 ต่างดอก ได้โบนัสจากทุกคนที่ได้ไพ่มือนั้น', cfg.sevenTwo, [inline('ได้จากคนละ', seven, 'BB')], 'cash'),
    bomb: row('Bomb pot', 'ทุกคนลงเท่ากันแล้วเปิด flop เลย', cfg.bombEvery, [inline('ทุก', every, 'มือ'), inline('ลงคนละ', bombBB, 'BB')], 'cash'),
    twice: row('Run it twice', 'all-in แล้วเปิดไพ่ที่เหลือสองรอบ ถ้าทุกคนในกองตกลง', cfg.runTwice, [], 'cash'),
    straddle: row('Straddle', 'คนถัดจาก big blind ลง 2 BB ก่อนเห็นไพ่ได้', cfg.straddle, [], 'cash'),
    ante: row('Ante', 'คนที่เป็น big blind จ่ายแทนทั้งโต๊ะ มือละ 1 BB', cfg.anteFrom, [inline('เริ่ม level', anteFrom, '')], 'tour'),
    rest: row('พักเบรก', 'หยุดเกมและนาฬิกาให้เองเมื่อจบมือ', cfg.breakEvery, [inline('ทุก', breakEvery, 'level'), inline('พัก', breakMin, 'นาที')], 'tour'),
    early: row('Early bird', 'คนที่อยู่ในห้องก่อนกดเริ่มได้ชิปเพิ่ม คนเข้าสายไม่ได้', cfg.earlyPct, [inline('ชิปเพิ่ม', early, '%')], 'tour'),
    late: row('เข้าสาย', 'คนที่มาทีหลังยังเข้าได้ ได้ชิปเริ่มต้นเท่ากัน', cfg.lateUntil, [inline('ถึงจบ level', lateUntil, '')], 'tour'),
    rebuy: row('Rebuy', 'ชิปหมดแล้วซื้อใหม่เท่าชิปเริ่มต้น', cfg.rebuyMax, [inline('คนละ', rebuyMax, 'ครั้ง'), inline('ถึงจบ level', rebuyUntil, '')], 'tour'),
    addon: row('Add-on', 'ทุกคนซื้อชิปเพิ่มได้คนละหนึ่งครั้ง', cfg.addonAt, [inline('หลังจบ level', addonAt, ''), inline('ได้ชิป', addonStack, ''), payLabel], 'tour'),
    shuffle: row('สลับที่นั่ง', 'สุ่มที่นั่งใหม่ทั้งโต๊ะเมื่อจบมือ (ตอนเริ่มเกมสุ่มให้ทุกครั้งอยู่แล้ว)', cfg.shuffleEvery, [inline('ทุก', turn, ''), inline('', turnBy, '')]),
    rake: row('Rake', 'หักชิปจาก pot เข้าระบบเป็นค่าดูแล มือที่จบก่อน flop ไม่หัก', cfg.rakePct, [inline('หัก', rake, '%'), inline('ไม่เกิน', rakeCap, 'BB ต่อมือ (0 = ไม่จำกัด)')], 'cash'),
    bank: row('เวลาสำรอง', 'หมดเวลาคิดแล้วใช้ต่อให้เอง เติมคืนมือละ 2 วินาที', cfg.bankSec, [inline('คนละ', bank, 'วินาที')]),
  };
  const setCash = on => { for (const x of Object.values(r)) if (x.only) x.el.hidden = x.el.disabled = (x.only === 'cash') !== on; isCash = on; sync(); };
  // ช่องเรื่องเงินโผล่เฉพาะเมื่อเปิดกองรางวัล
  let isCash = cash;
  const sync = () => {
    const off = isCash || !r.prize.on;
    const hide = (x, v) => { x.hidden = x.disabled = v; };
    hide(r.prize.el, isCash || locked); hide(r.early.el, isCash || locked); hide(r.fee.el, off || locked); hide(r.bounty.el, off || locked); hide(r.bubble.el, off || closed);
    turnBy.disabled = isCash; if (isCash) turnBy.value = 'min';
    payLabel.hidden = off || locked; addonCost.disabled = payLabel.hidden;
    own.hidden = own.disabled = payout.value !== 'own';
    own.setCustomValidity(own.disabled || percents().reduce((a, b) => a + b, 0) === 100 ? '' : 'ใส่เป็นเปอร์เซ็นต์รวมกันให้ได้ 100 เช่น 50/30/20');
    bounty.max = Math.max(1, +buyIn.value || 1);
    r.bounty.el.querySelector('.opts small').textContent = BOUNTY_HINT[mode.value];
  };
  for (const x of [r.prize.box, payout, own, buyIn, mode]) { x.addEventListener('input', sync); x.addEventListener('change', sync); }
  setCash(cash);
  return {
    el: h('div', { class: 'rules' }, Object.values(r).map(x => x.el)), setCash,
    valid: () => [...document.querySelectorAll('#dlgBody .rules input')].every(x => x.disabled || x.matches('fieldset:disabled *') || x.reportValidity()),
    stackIs: n => { if (!ownAddon) addonStack.value = n; },
    read: () => ({
      sevenTwo: r.seven.on ? val(seven) : 0, bankSec: r.bank.on ? val(bank) : 0, bombEvery: r.bomb.on ? val(every) : 0,
      rakePct: r.rake.on ? percent(rake) : 0, feePct: r.fee.on ? percent(fee) : 0, rakeCap: val(rakeCap), earlyPct: r.early.on ? val(early) : 0, shuffleEvery: r.shuffle.on ? val(turn) : 0, shuffleBy: turnBy.value,
      bombBB: val(bombBB), runTwice: r.twice.on, straddle: r.straddle.on,
      anteFrom: r.ante.on ? val(anteFrom) : 0, breakEvery: r.rest.on ? val(breakEvery) : 0, breakMin: val(breakMin), lateUntil: r.late.on ? val(lateUntil) : 0,
      rebuyMax: r.rebuy.on ? val(rebuyMax) : 0, rebuyUntil: val(rebuyUntil), addonAt: r.addon.on ? val(addonAt) : 0, addonStack: val(addonStack),
      buyIn: r.prize.on ? val(buyIn) : 0, addonCost: val(addonCost), payout: payout.value === 'own' ? percents() : payout.value.split('/').filter(Boolean).map(Number),
      bountyMode: r.bounty.on ? mode.value : 'off', bounty: r.bounty.on ? val(bounty) : 0, bubble: r.bubble.on,
    }),
  };
}
const createRules = rulesForm({ bankSec: 30, anteFrom: 3, breakEvery: 6, lateUntil: 4, buyIn: 100 }, true);

// ตาราง blind ที่แก้ได้ แถวที่ fixed ลงไปแก้ไม่ได้แล้ว
function blindTable(start, fixed, onEdit = () => {}) {
  let levels = [...start];
  const body = h('tbody'), el = h('div', { class: 'blinds' });
  const draw = () => {
    body.replaceChildren(...levels.map((sb, i) => {
      const input = h('input', { type: 'number', inputmode: 'numeric', value: sb, 'aria-label': `Small blind level ${i + 1}`, onchange: () => {
        levels[i] = Math.max(levels[i - 1], Math.min(1e9, Math.round(+input.value) || 0));
        for (let j = i + 1; j < levels.length; j++) levels[j] = Math.max(levels[j], levels[j - 1]); // blind ห้ามลดลง
        draw(); onEdit();
      } });
      return h('tr', { class: fixed && i === fixed ? 'now' : '' }, h('td', {}, String(i + 1)), h('td', {}, i > fixed ? input : fmt(sb)), h('td', {}, fmt(sb * 2)));
    }));
    more.disabled = levels.length >= MAX_LEVELS; less.disabled = levels.length <= fixed + 1;
  };
  const step = (text, fn) => h('button', { type: 'button', class: 'btn small', onclick: () => { fn(); draw(); onEdit(); } }, text);
  const more = step('เพิ่ม level', () => levels.push(levels.at(-1) * 2)), less = step('ลบ level ท้าย', () => levels.pop());
  el.append(h('table', {}, h('thead', {}, h('tr', {}, ['Level', 'Small', 'Big'].map(x => h('th', {}, x)))), body), h('div', { class: 'presets' }, more, less),
    h('p', { class: 'hint' }, 'ถ้าเล่นเกิน level สุดท้าย blind จะเพิ่มเท่าตัวไปเรื่อยๆ'));
  draw();
  return { el, get: () => levels, set: list => { levels = [...list]; draw(); } };
}
const levelInput = value => h('input', { type: 'number', inputmode: 'numeric', value, min: 1, max: 120, required: true });

// ความเร็วทัวร์ในหน้าเปิดห้อง แก้ตัวเลขไหนเองก็กลายเป็น "กำหนดเอง"
const SPEED_NAME = { turbo: 'Turbo', normal: 'ปกติ', deep: 'Deep stack', custom: 'กำหนดเอง' };
const createTour = (() => {
  const levelMin = levelInput(SPEEDS.normal.min), radios = {};
  let speed = 'normal', lastSb = 10;
  const pick = (id, fill = true) => {
    speed = id; radios[id].checked = true;
    if (id === 'custom') { details.open ||= fill; return; }
    const sb = lastSb, p = SPEEDS[id];
    levelMin.value = p.min; $('stack').value = Math.min(1e7, p.bbs * sb * 2);
    table.set(levelsFor(id, sb));
  };
  const own = () => { pick('custom', false); syncForm(); };
  const table = blindTable(levelsFor('normal', 10), 0, own);
  const details = h('details', {}, h('summary', {}, 'ตาราง blind (แก้ได้)'), table.el);
  levelMin.addEventListener('input', own);
  const about = { turbo: '5 นาที 75 BB', normal: '10 นาที 100 BB', deep: '15 นาที 200 BB', custom: 'ตั้งเองทุกอย่าง' };
  $('tourBox').append(h('h3', {}, 'ความเร็ว'),
    h('fieldset', { class: 'modes speeds' }, h('legend', { class: 'sr' }, 'ความเร็ว'), Object.keys(SPEED_NAME).map(id => h('label', {},
      radios[id] = h('input', { type: 'radio', name: 'speed', value: id, checked: id === speed, oninput: () => pick(id) }), h('span', {}, h('b', {}, SPEED_NAME[id]), about[id])))),
    h('label', { class: 'field' }, 'Blind ขึ้นทุก (นาที)', levelMin), details);
  return {
    own, levelMin,
    refill: () => { if (speed !== 'custom') pick(speed); },
    setSb: sb => {
      const old = lastSb;
      lastSb = sb;
      if (speed === 'custom') table.set(table.get().map(x => Math.round(x * sb / old))); else pick(speed);
    },
    read: () => ({ speed, levelMin: +levelMin.value, levels: table.get() }),
  };
})();
$('rulesBox').append(h('h3', {}, 'กติกาเสริม'), createRules.el);

// สรุปกติกาเสริมที่เปิดอยู่
const ruleLines = c => [
  c.sevenTwo && `ชนะด้วย 7-2 ต่างดอก ได้จากทุกคนในมือ คนละ ${c.sevenTwo} BB`,
  c.bombEvery && `Bomb pot ทุก ${c.bombEvery} มือ ลงคนละ ${c.bombBB} BB`,
  c.runTwice && 'Run it twice: all-in แล้วเปิดสองรอบได้ ถ้าทุกคนในกองตกลง',
  c.rakePct && `Rake ${c.rakePct}% ของ pot${c.rakeCap ? ` ไม่เกิน ${c.rakeCap} BB ต่อมือ` : ''} (จบก่อน flop ไม่หัก)`,
  c.straddle && 'Straddle 2 BB: เปิดใช้ที่เมนูของแต่ละคน',
  c.buyIn && `ค่าเข้า ${fmt(c.buyIn)}` + (c.bountyMode !== 'off' ? ` (เป็นค่าหัว ${fmt(c.bounty)} แบบ ${BOUNTY_NAME[c.bountyMode]})` : '') + ` แบ่งรางวัล ${c.payout.length ? c.payout.join('/') : 'ตามจำนวนคน'}`,
  c.buyIn && c.bountyMode !== 'off' && `Bounty: ${BOUNTY_HINT[c.bountyMode]}`,
  c.feePct && `Rake ${c.feePct}% หักจากกองรางวัลก่อนแบ่ง`,
  c.bubble && 'Bubble protection: คนที่ตกรอบก่อนติดรางวัลพอดีได้ค่าเข้าคืน ไม่เกินรางวัลต่ำสุด',
  c.anteFrom && `Ante 1 BB จากคนที่เป็น big blind ตั้งแต่ level ${c.anteFrom}`,
  c.breakEvery && `พักเบรก ${c.breakMin} นาที ทุก ${c.breakEvery} level`,
  c.earlyPct && `Early bird: มาก่อนเริ่มได้ชิปเพิ่ม ${c.earlyPct}% (${fmt(Math.round(c.stack * c.earlyPct / 100))})`,
  c.lateUntil && `เข้าสายได้ถึงจบ level ${c.lateUntil}`,
  c.rebuyMax && `ชิปหมดซื้อใหม่ได้คนละ ${c.rebuyMax} ครั้ง ถึงจบ level ${c.rebuyUntil}`,
  c.addonAt && `Add-on ${fmt(c.addonStack)} ชิป คนละครั้ง หลังจบ level ${c.addonAt}` + (c.buyIn ? ` จ่าย ${fmt(c.addonCost)}` : ''),
  c.shuffleEvery && `สลับที่นั่งทุก ${c.shuffleEvery} ${c.shuffleBy === 'level' ? 'level' : 'นาที'}`,
  c.bankSec && `เวลาสำรองคนละ ${c.bankSec} วินาที`,
].filter(Boolean);

const span = min => { const m = Math.round(min / 5) * 5, hr = Math.floor(m / 60); return [hr && `${hr} ชม.`, m % 60 && `${m % 60} นาที`].filter(Boolean).join(' ') || '5 นาที'; };
const isTour = () => $('createForm').elements.mode.value === 'tournament';
for (const r of $('createForm').elements.mode) r.addEventListener('input', () => { if (isTour()) createTour.refill(); });
$('sb').addEventListener('input', () => { if (+$('sb').value >= 1) { const was = $('stack').value; createTour.setSb(Math.round(+$('sb').value)); if (!isTour()) $('stack').value = was; } });
$('stack').addEventListener('input', () => { if (isTour()) createTour.own(); });

function syncForm() {
  const tour = $('createForm').elements.mode.value === 'tournament', sb = Math.max(1, +$('sb').value || 1);
  $('tourBox').hidden = !tour; createTour.levelMin.disabled = !tour;
  createRules.stackIs($('stack').value);
  createRules.setCash(!tour);
  $('stackLabel').textContent = tour ? 'ชิปเริ่มต้น' : 'ชิปต่อการซื้อหนึ่งครั้ง';
  $('stack').min = sb * 20;
  $('createHint').textContent = `Blind ${fmt(sb)}/${fmt(sb * 2)} เริ่มที่ ${fmt(Math.floor($('stack').value / sb / 2))} big blind`
    + (tour ? ` ถ้ามา 6 คน น่าจะจบในราว ${span(estimateMin({ stack: +$('stack').value, ...createTour.read(), ...createRules.read() }, 6))}` : '');
}
$('createForm').addEventListener('input', syncForm);
$('createForm').addEventListener('submit', e => {
  e.preventDefault();
  const name = getName();
  if (!name) return;
  const old = savedRoom();
  if (old && !confirm(`ห้อง ${old.code} ที่เปิดค้างไว้จะหายไป เปิดห้องใหม่เลยไหม`)) return;
  const v = id => +$(id).value;
  enter(newCode(), name, { cfg: { mode: e.target.elements.mode.value, stack: v('stack'), sb: v('sb'), turnSec: v('turnSec'), ...createTour.read(), ...createRules.read() } });
});
$('joinForm').addEventListener('submit', e => {
  e.preventDefault();
  const code = parseCode($('code').value);
  if (!code) return openDialog(h('p', {}, 'รหัสห้องต้องมี 6 ตัว ลองดูจากลิงก์ที่เพื่อนส่งมา'));
  const name = getName();
  if (name) enter(code, name);
});
$('resume').addEventListener('click', resume);

function resume() {
  const saved = savedRoom();
  if (!saved) return showHome();
  if (cloud.enabled && !cloud.me) return showHome('เข้าสู่ระบบก่อน แล้วกดกลับไปเปิดห้องต่อ เกมยังอยู่ครบ');
  const mine = saved.state.players.find(p => p.token === token);
  enter(saved.code, cloud.me?.name || mine?.name || nameInput.value.trim() || 'เจ้าห้อง', { saved });
}

function enter(code, name, host) {
  if (typeof Peer === 'undefined') { showHome(); return openDialog(h('p', {}, 'โหลดระบบเชื่อมต่อไม่สำเร็จ เช็กอินเทอร์เน็ตแล้วรีเฟรชหน้านี้')); }
  history.replaceState(null, '', location.pathname + location.search + '#' + code);
  $('home').hidden = true; $('room').hidden = false;
  closeScene(); onChat([]); faces.clear();
  view = null; barKey = null; plan = null; autoTurn = 0; seen = { hand: 0, board: 0, board2: 0 };
  for (const id of ['seats', 'board', 'board2', 'pot', 'say', 'bar', 'bubbles']) $(id).replaceChildren();
  $('info').textContent = `ห้อง ${code}`;
  const opts = { code, token, name, onView, onStatus, onSay, onHistory, onSeason, onRecap, onChat, onFace, face: myFace() };
  onStatus('connecting');
  net = host ? new Host({ ...opts, ...host }) : new Client(opts);
  keepAwake();
}

async function keepAwake() {
  try { await navigator.wakeLock?.request('screen'); } catch { /* ไม่รองรับก็ข้าม */ }
}
document.addEventListener('visibilitychange', () => { if (net && document.visibilityState === 'visible') keepAwake(); });

const NOTICE = {
  connecting: 'กำลังเชื่อมต่อ…',
  relay: 'ต่อตรงไม่ได้ กำลังลองทางสำรอง…',
  slow: 'ยังต่อไม่ติด กำลังลองใหม่… ถ้านานเกินไปลองสลับ Wi-Fi กับเน็ตมือถือ',
  lost: 'หลุดจากห้อง กำลังต่อใหม่…',
  notfound: 'ยังไม่เจอห้องนี้ เจ้าห้องอาจปิดหน้าเว็บอยู่ กำลังลองใหม่เรื่อยๆ',
  dup: 'ห้องนี้ถูกเปิดอยู่ในแท็บอื่น ปิดแท็บนั้นแล้วรีเฟรชหน้านี้',
};
const BYE = {
  needlogin: 'ห้องนี้ต้องเข้าสู่ระบบก่อน แล้วกดเข้าห้องอีกครั้ง',
  verify: 'ตรวจบัญชีไม่สำเร็จ ลองเข้าห้องอีกครั้ง ถ้ายังไม่ได้ให้ออกจากระบบแล้วเข้าใหม่',
  closed: 'เจ้าห้องปิดห้องแล้ว',
  sameuser: 'บัญชีนี้เป็นเจ้าห้องอยู่ในอีกเครื่องหนึ่ง เข้าจากเครื่องนี้ด้วยบัญชีเดียวกันไม่ได้',
  kicked: 'เจ้าห้องเชิญคุณออกจากห้อง',
  replaced: 'คุณเปิดห้องนี้ในอีกแท็บหรืออีกเครื่องแล้ว หน้านี้จึงหยุดทำงาน',
  same: 'แท็บนี้ใช้ตัวตนเดียวกับเจ้าห้อง ถ้าอยากเล่นอีกคนในเครื่องเดียวกัน ให้เติม ?p=2 ก่อนเครื่องหมาย # ในลิงก์',
};
function onStatus(s) {
  if (BYE[s]) { history.replaceState(null, '', location.pathname + location.search); return showHome(BYE[s]); }
  $('notice').hidden = !NOTICE[s];
  $('notice').textContent = NOTICE[s] || '';
}

// ---------- วาดโต๊ะ ----------

// ตำแหน่ง % ของช่อง 0-5 (0 = เรา) ช่อง 6-9 สะท้อนซ้ายขวา: [แนวตั้ง x,y, แนวนอน x,y]
const SEAT = [[50, 89, 50, 86], [13, 81, 26, 86], [12, 61.5, 8, 65], [12, 42, 8, 34], [13, 22.5, 26, 14], [50, 12, 50, 13]];
const BET = [[50, 70, 50, 66], [30, 75, 30, 67], [33, 62, 20, 60], [33, 38, 20, 38], [31, 30, 30, 33], [50, 24.5, 50, 31]];
function pos(list, slot) {
  const m = slot > 5, [a, b, c, d] = list[m ? 10 - slot : slot];
  return { '--px': (m ? 100 - a : a) + '%', '--py': b + '%', '--lx': (m ? 100 - c : c) + '%', '--ly': d + '%' };
}

const SUIT = { s: ['♠', 'โพดำ'], h: ['♥', 'โพแดง'], d: ['♦', 'ข้าวหลามตัด'], c: ['♣', 'ดอกจิก'] };
function card(c, cls = '') {
  if (!c) return h('div', { class: 'card back ' + cls });
  const r = c[0] === 'T' ? '10' : c[0];
  return h('div', { class: `card ${c[1]} ${cls}`, role: 'img', 'aria-label': r + ' ' + SUIT[c[1]][1] },
    h('b', {}, r), h('i', {}, SUIT[c[1]][0] + '\uFE0E'));
}

function onView(v) {
  const prev = view, t = performance.now();
  view = v;
  turnEnd = t + (v.turnLeft ?? 0);
  levelEnd = t + (v.levelLeft ?? 0);
  dealEnd = t + (v.deal?.left ?? 0);
  keepEnd = t + (v.keepLeft ?? 0);
  restEnd = t + (v.rest?.left ?? v.waitLeft ?? 0);
  const auto = planned(v);
  for (const [name, wait] of soundsFor(prev, v)) if (!auto || name !== 'turn') play(name, wait);
  if (v.opts && (prev?.turnNo !== v.turnNo || prev.bankOn !== v.bankOn)) warned = Infinity;
  if (v.opts && !auto && prev?.turnNo !== v.turnNo) buzz();
  if (auto) playPlan(auto, v.turnNo);
  const bets = [...document.querySelectorAll('#seats .bet')].map(middle);
  render();
  moveChips(prev, v, bets);
  scenes(prev, v);
}

// ---------- ชิปเคลื่อนที่ ----------

const middle = el => { const r = el.getBoundingClientRect(), t = $('table').getBoundingClientRect(); return [r.x + r.width / 2 - t.x, r.y + r.height / 2 - t.y]; };
const still = matchMedia('(prefers-reduced-motion: reduce)');

function fly(from, to, n, wait) {
  for (let i = 0; i < n; i++) {
    const el = h('i', { class: 'chip c' + i % 4 }), x = Math.random() * 22 - 11, y = Math.random() * 16 - 8;
    $('fly').append(el);
    const at = ([a, b], s) => `translate(${a + x}px, ${b + y}px) scale(${s})`;
    el.animate([{ transform: at(from, .7), opacity: 0 }, { transform: at(from, 1), opacity: 1, offset: .15 }, { transform: at(to, 1), opacity: 1, offset: .88 }, { transform: at(to, .6), opacity: 0 }],
      { duration: 620, delay: wait + i * 38, easing: 'cubic-bezier(.45, .05, .3, 1)', fill: 'both' }).onfinish = () => el.remove();
  }
}

// จบรอบเดิมพัน: ชิปหน้าแต่ละคนไหลเข้ากอง จบมือ: ชิปจากกองไหลไปหาคนชนะ
function moveChips(prev, v, bets) {
  if (!prefs.anim || still.matches || document.hidden || !prev?.street || prev.handNo !== v.handNo) return;
  const pot = middle($('pot')), ended = v.street === 'end' && prev.street !== 'end', swept = bets.length > 0 && !v.players.some(p => p.bet);
  if (swept) for (const b of bets) fly(b, pot, 3, 0);
  if (ended) for (const id of new Set((v.result?.wins || []).map(w => w.id))) {
    const seat = document.querySelector(`#seats [data-id="${id}"] .plate`), won = v.result.wins.filter(w => w.id === id).reduce((a, w) => a + (w.amount || 0), 0);
    if (seat) fly(pot, middle(seat), Math.min(16, 6 + Math.round(Math.log2(1 + won / v.bb) * 1.6)), swept ? 450 : 200);
  }
}

// ---------- เลือกล่วงหน้า ----------

const planKey = v => v.handNo + v.street;
const owed = (v, my) => Math.min(my.stack, Math.max(0, v.curBet - my.bet));

// ถึงตาแล้วและสิ่งที่เลือกไว้ยังใช้ได้ คืนคำสั่งที่ต้องเล่น ถ้ามีคน raise เพิ่ม แผน call/check เดิมจะถูกยกเลิก
function planned(v) {
  const my = v.players.find(p => p.id === v.me);
  if (!plan) return null;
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
const pickLabel = (my, i) => `${view.street === 'end' ? 'โชว์' : 'เลือกโชว์ตอนจบมือ'} ${tiny(my.cards[i]).textContent}`;
// แตะไพ่ตัวเองบนโต๊ะเพื่อเลือก ใบที่เลือกมีรูปตาติดมุม
function pickable(el, my, i) {
  if (my.pick?.[i] || my.show) el.append(h('span', { class: 'eye', title: view.street === 'end' ? 'เพื่อนเห็นใบนี้' : 'จะโชว์ใบนี้ตอนจบมือ' }, EYE));
  if (!canPick(my)) return;
  el.classList.add('pick');
  for (const [k, v] of Object.entries({ role: 'button', tabindex: 0, 'aria-pressed': String(!!my.pick[i]), 'aria-label': pickLabel(my, i) })) el.setAttribute(k, v);
  el.addEventListener('click', () => pick(i));
  el.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(i); } });
}
function pickRow(my) {
  const end = view.street === 'end';
  return h('div', { class: 'pickrow' }, h('span', {}, end ? 'โชว์ให้เพื่อนดู' : 'โชว์ตอนจบมือ'),
    my.cards.map((c, i) => h('button', { class: 'btn small' + (my.pick[i] ? ' on' : ''), 'aria-pressed': String(my.pick[i]), 'aria-label': pickLabel(my, i), disabled: end && my.pick[i], onclick: () => pick(i) }, tiny(c), my.pick[i] && ' ' + EYE)));
}

function render() {
  const v = view, my = me(), offset = my?.seat ?? 0;
  const dealt = v.handNo !== seen.hand && v.street;
  if (dealt) seen = { hand: v.handNo, board: 0, board2: 0 };

  document.title = v.opts ? '● ตาคุณแล้ว · The Final Table' : `ห้อง ${net.code} · The Final Table`;
  drawInfo();

  // ที่นั่ง
  const nodes = [], winners = new Map((v.street === 'end' && v.result?.wins || []).map(w => [w.id, w]));
  const runs = v.street === 'end' && v.result ? v.result.runs || [v.result.wins] : [], bounty = v.street === 'end' ? v.result?.bounty : null;
  const marker = ws => { const hits = new Set(ws.flatMap(w => w.cards)); return c => hits.size && c ? (hits.has(c) ? 'hit' : 'dim') : ''; };
  const mark = marker(runs.flat());
  const ended = v.street === 'end', medals = chipRanks(v), spot = v.street ? positions(v.players, v.btn)[v.me] : null;
  const canSit = v.canSeat && my?.seat == null && (v.cfg.mode === 'cash' || v.phase === 'lobby' || !my);
  for (let seat = 0; seat < MAX_SEATS; seat++) {
    const slot = (seat - offset + MAX_SEATS) % MAX_SEATS, p = v.players.find(x => x.seat === seat);
    if (!p) {
      nodes.push(h('button', {
        class: 'seat empty', style: pos(SEAT, slot), disabled: !canSit, 'aria-label': canSit ? 'นั่งเล่น ระบบสุ่มที่ให้' : 'ที่ว่าง',
        onclick: () => net.do({ t: 'sit' }),
      }, canSit ? 'นั่ง' : ''));
      continue;
    }
    const win = winners.get(p.id), face = faces.get(p.id), medal = medals[p.id];
    const cls = ['seat', slot > 5 && 'flip', p === my && 'me', p.folded && 'folded', (p.show || (ended && (p === my ? p.pick?.some(Boolean) : p.cards.some(Boolean)))) && 'shown', v.turn === p.id && 'turn', win && 'win', p.cards.some(Boolean) && 'open', face && 'faced',
      (!p.conn || p.sitOut || p.place > 1) && 'away'].filter(Boolean).join(' ');
    const tag = win ? '+' + amt(win.amount + (bounty?.id === p.id ? bounty.total : 0))
      : bounty?.paid[p.id] ? '−' + amt(bounty.paid[p.id])
      : p.place ? (p.place > 1 && v.rebuyOpen ? 'ชิปหมด' : `อันดับ ${p.place}`)
      : !p.conn ? 'หลุด' : p.sitOut ? 'พัก'
      : p.allIn && p.inHand ? 'All-in' : p.last;
    nodes.push(h('div', { class: cls, style: pos(SEAT, slot), 'data-id': p.id },
      h('div', { class: 'hole' }, (!p.folded || p === my || p.show || p.cards.some(Boolean)) && p.cards.map((c, i) => {
        const el = card(c, (dealt ? 'new ' : '') + mark(c));
        if (p === my) pickable(el, my, i);
        return el;
      })),
      h('div', { class: 'pw' }, face, h('div', { class: 'plate' },
        h('span', { class: 'nm' }, medal && h('b', { class: 'medal m' + medal, title: `ชิปมากเป็นที่ ${medal}` }, String(medal)), p.name), h('span', { class: 'st' }, amt(p.stack)),
        v.turn === p.id && h('span', { class: 'timer' + (v.bankOn ? ' bank' : '') }, h('i', { id: 'timer' }))),
        v.money && ['fixed', 'pko'].includes(v.cfg.bountyMode) && p.head > 0 && h('span', { class: 'head', title: 'ค่าหัว' }, fmt(p.head)),
        v.btn === seat && h('span', { class: 'dealer', title: 'ปุ่มเจ้ามือ' }, 'D'),
        p === my && spot && h('span', { class: 'spot', title: 'ตำแหน่งของคุณ' }, spot)),
      tag && h('span', { class: 'tag' + (win ? ' good' : '') }, tag)));
    if (p.bet) nodes.push(h('div', { class: 'bet', style: pos(BET, slot) }, amt(p.bet)));
  }
  $('seats').replaceChildren(...nodes);

  // กลางโต๊ะ
  const row = (id, cards, m) => {
    const key = cards.map(c => c + m(c)).join();
    if (key === $(id).dataset.key && seen[id] === cards.length) return; // ไพ่เดิม ไม่วาดซ้ำ ไม่งั้นจังหวะพลิกไพ่ขาดตอน
    $(id).dataset.key = key;
    $(id).replaceChildren(...cards.map((c, i) => card(c, (i >= seen[id] ? 'new ' : '') + m(c))));
    seen[id] = cards.length;
  };
  row('board', v.board, marker(runs[0] || []));
  row('board2', v.board2 || [], marker(runs[1] || []));
  $('table').classList.toggle('twice', !!v.board2);
  const total = v.street === 'end' ? v.result?.pot : v.pot;
  $('pot').textContent = total ? `Pot ${amt(total)}` + (v.pots.length > 1 ? ` (${v.pots.map(amt).join(' + ')})` : '') + (v.street === 'end' && v.result?.rake ? ` · rake ${amt(v.result.rake)}` : '') : '';
  $('say').textContent = centerText();

  drawBar();
  tickClock();
}

// เหรียญ 1-3 ของคนชิปมากสุด เสมอกันได้เลขเดียวกัน คนที่ชิปน้อยสุดไม่ได้ (ตอนเริ่มเท่ากันหมดจึงยังไม่มีใครได้)
function chipRanks(v) {
  if (v.phase !== 'playing') return {};
  const chips = p => p.stack + p.total, live = v.players.filter(p => p.seat != null && chips(p) > 0), out = {}, low = Math.min(...live.map(chips));
  for (const p of live) {
    const rank = 1 + live.filter(x => chips(x) > chips(p)).length;
    if (rank <= 3 && chips(p) > low && live.filter(x => chips(x) >= chips(p)).length <= 3) out[p.id] = rank;
  }
  return out;
}

// ---------- รูปโปรไฟล์ ----------

// เก็บเป็น element เดิมไว้ใช้ซ้ำ วาดโต๊ะใหม่กี่ครั้งรูปก็ไม่กะพริบ
const faces = new Map(), FACE_KEY = 'poker-face' + profile;
function myFace() { const x = store.get(FACE_KEY) || ''; return okFace(x) ? x : ''; }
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
    throw new Error('รูปใหญ่เกินไป');
  } finally { URL.revokeObjectURL(url); }
}
function facePicker() {
  const box = h('div', { class: 'picker' }), error = h('p', { class: 'error', role: 'alert' });
  const save = x => { store.set(FACE_KEY, x); net?.do({ t: 'face', img: x }); draw(); };
  const file = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: async () => {
    error.textContent = '';
    const f = file.files[0];
    file.value = '';
    if (f) try { save(await shrink(f)); } catch { error.textContent = 'เปิดรูปนี้ไม่ได้ ลองรูปอื่น'; }
  } });
  const draw = () => {
    const x = myFace();
    box.replaceChildren(x ? h('img', { src: x, alt: 'รูปของคุณ' }) : h('span', { class: 'noface' }, 'ไม่มีรูป'),
      h('button', { class: 'btn', onclick: () => file.click() }, x ? 'เปลี่ยนรูป' : 'เลือกรูป'), ...(x ? [h('button', { class: 'btn', onclick: () => save('') }, 'ลบรูป')] : []));
  };
  draw();
  return h('div', {}, box, file, error, h('p', { class: 'hint' }, 'ทุกคนในห้องเห็นรูปนี้ ตัวรูปเก็บในเครื่องคุณ ถ้าเปลี่ยนเครื่องต้องเลือกใหม่'));
}

function centerText() {
  const v = view;
  if (v.phase === 'lobby') {
    const c = v.cfg, extra = [c.sevenTwo && `7-2 ได้คนละ ${c.sevenTwo} BB`, c.bombEvery && `Bomb pot ทุก ${c.bombEvery} มือ`, c.runTwice && 'Run it twice', c.straddle && 'Straddle'];
    if (c.mode !== 'cash') extra.push(`${SPEED_NAME[c.speed]} ขึ้นทุก ${c.levelMin} นาที`, c.lateUntil && `เข้าสายได้ถึง level ${c.lateUntil}`, c.rebuyMax && `Rebuy ${c.rebuyMax} ครั้ง`, v.money && `กองรางวัล ${fmt(v.money.pool)}`, v.money && c.bountyMode !== 'off' && `Bounty ${BOUNTY_NAME[c.bountyMode]} ${fmt(c.bounty)}`);
    return [c.mode === 'cash' ? 'Cash game' : 'Tournament', 'สุ่มที่นั่งตอนเริ่ม', ...extra.filter(Boolean)].join('\n');
  }
  if (v.phase === 'finished') {
    if (v.dealt) return 'ตกลงแบ่งรางวัลกันแล้ว';
    const top = v.players.find(p => p.place === 1);
    return `${top?.name} ชนะทัวร์นี้` + (v.money ? `\nได้ ${fmt(top.prize + top.won)}` : '');
  }
  if (v.paused) return 'พักเกมอยู่';
  if (v.deal) return 'ตกลงแบ่งรางวัล';
  if (v.street === 'end' && v.result) {
    const { wins, runs, bounty, kos } = v.result, line = w => player(w.id).name + (w.hand ? ` · ${w.hand}` : ' ชนะ');
    const text = runs ? runs.map((r, i) => `รอบ ${i + 1}: ` + r.map(line).join(', ')) : wins.map(line);
    if (bounty) text.push(`ชนะด้วย 7-2! ได้เพิ่ม ${amt(bounty.total)}`);
    for (const k of kos || []) text.push(`น็อก ${player(k.id).name} ` + (v.cfg.bountyMode === 'mystery' ? `เปิดซองได้ ${fmt(k.total)}!` : `ได้ค่าหัว ${k.by.map(b => fmt(b.cash)).join(' + ')}`));
    return text.join('\n');
  }
  if (v.vote) return 'All-in!';
  if (v.dealAsk) return 'จบมือนี้คุยเรื่องแบ่งรางวัล';
  if (v.bomb && v.street === 'pre') return `Bomb pot! ลงคนละ ${v.cfg.bombBB} BB`;
  if (v.shuffled && v.street === 'pre') return v.handNo === 1 ? 'สุ่มที่นั่งแล้ว' : 'สลับที่นั่งใหม่';
  if (v.rest) return v.rest.addonOnly ? 'ช่วงซื้อ add-on' : 'พักเบรก';
  if (v.waitLeft != null) return 'รอตัดสินใจซื้อใหม่';
  if (!v.street) return 'รอผู้เล่นให้ครบ 2 คน';
  return '';
}

// แถบสถานะทัวร์: อันดับชิปของเรา คนที่เหลือ ชิปเฉลี่ย และอีกกี่คนถึงเงินรางวัล
function drawStat() {
  const v = view, on = v.cfg.mode === 'tournament' && v.phase === 'playing';
  $('stat').hidden = !on;
  if (!on) return;
  const chips = p => p.stack + p.total, live = v.players.filter(p => chips(p) > 0), my = me(), mine = my ? chips(my) : 0;
  const avg = Math.round((v.players.reduce((a, p) => a + chips(p), 0) + (v.street && v.street !== 'end' ? v.pot - v.players.reduce((a, p) => a + p.total, 0) : 0)) / live.length);
  const paid = v.money?.prizes.length, left = live.length - paid;
  $('stat').replaceChildren(...[
    mine > 0 && ['อันดับชิป', `${1 + live.filter(p => chips(p) > mine).length}/${live.length}`],
    ['เหลือ', `${live.length}/${v.players.length} คน`],
    ['เฉลี่ย', prefs.showBB ? amt(avg) : `${fmt(avg)} (${Math.round(avg / v.bb)} BB)`],
    paid && (!v.money.closed ? ['กองรางวัล', fmt(v.money.pool)] : left > 0 ? ['ถึงเงินอีก', `${left} คน`] : ['ติดเงินแล้ว', `ต่ำสุด ${fmt(v.money.prizes[live.length - 1])}`]),
  ].filter(Boolean).map(([k, x]) => h('span', {}, k + ' ', h('b', {}, x))));
}

// ---------- ฉากตกรอบและแชมป์ ----------

let sceneTimer = 0;
function closeScene() { clearTimeout(sceneTimer); $('scene').hidden = true; $('scene').replaceChildren(); }
$('scene').addEventListener('click', closeScene);
function showScene(cls, ms, ...body) {
  $('scene').className = cls; $('scene').hidden = false; $('scene').replaceChildren(h('div', { class: 'card-in' }, body.flat()));
  clearTimeout(sceneTimer);
  if (ms) sceneTimer = setTimeout(closeScene, ms);
}

function scenes(prev, v) {
  if (!prev) return;
  if (v.phase === 'finished' && prev.phase === 'playing') return champion(v);
  if (v.phase !== 'finished' && prev.phase === 'finished') return closeScene();
  if (v.street !== 'end' || prev.street === 'end' || !v.result?.out) return;
  // รอให้เห็นไพ่ที่ชนะก่อน แล้วค่อยขึ้นฉาก
  const { out, kos } = v.result, name = id => v.players.find(p => p.id === id)?.name;
  clearTimeout(sceneTimer);
  sceneTimer = setTimeout(() => {
    if (view?.handNo !== v.handNo) return;
    showScene('ko', 3800, h('b', { class: 'shout' }, 'KO!'), out.map(o => {
      const p = v.players.find(x => x.id === o.id), k = kos?.find(x => x.id === o.id);
      const won = k && (v.cfg.bountyMode === 'mystery' ? `เปิดซองได้ ${fmt(k.total)}` : `ค่าหัว ${fmt(k.by.reduce((a, b) => a + b.cash, 0))}`);
      return h('p', {}, h('b', {}, o.by.map(name).join(' และ ')), ' น็อก ', h('b', {}, p.name),
        h('small', {}, [o.again ? 'ยังซื้อใหม่ได้' : `จบอันดับ ${p.place}`, p.prize > 0 && `ได้รางวัล ${fmt(p.prize)}`, won].filter(Boolean).join(' · ')));
    }));
  }, 1300);
}

function champion(v) {
  const top = v.players.filter(p => p.place <= 3).sort((a, b) => a.place - b.place), get = p => v.money ? ` ${fmt(p.prize + p.won)}` : '';
  const still = !prefs.anim || matchMedia('(prefers-reduced-motion: reduce)').matches, rnd = n => Math.random() * n;
  showScene('champ', 0, h('span', { class: 'cup', 'aria-hidden': 'true' }, '🏆'), h('small', {}, v.dealt ? 'ตกลงแบ่งรางวัล ชิปนำ' : 'แชมป์'), h('b', { class: 'shout' }, top[0].name),
    top[0].kos > 0 && h('p', {}, `น็อกไป ${top[0].kos} คน`),
    h('ol', {}, top.map(p => h('li', {}, h('span', {}, p.name), h('b', {}, get(p))))),
    h('div', { class: 'acts' }, v.recap && h('button', { class: 'btn primary', onclick: () => net.do({ t: 'recap' }) }, 'ดูไฮไลต์'), h('button', { class: 'btn', onclick: closeScene }, 'ดูโต๊ะ')));
  if (!still) $('scene').prepend(...Array.from({ length: 44 }, () => h('i', { class: 'bit', style: {
    left: rnd(100) + '%', background: ['#bf2c38', '#ffd34d', '#f4f4f5', '#3fa56f', '#4a82d8'][Math.floor(rnd(5))], 'animation-delay': rnd(2.5) + 's', 'animation-duration': 2.6 + rnd(2) + 's' } })));
}

// ---------- คะแนนสะสม ----------

function onSeason({ no, rows }) {
  const net = rows.some(r => r.net), head = ['ชื่อ', 'แต้ม', 'แชมป์', 'เล่น', 'น็อก', ...(net ? ['สุทธิ'] : [])];
  openDialog(h('h2', {}, 'คะแนนสะสม'), h('p', { class: 'hint' }, no ? `รวม ${no} ทัวร์ในห้องนี้` : 'ยังไม่มีทัวร์ที่เล่นจบในห้องนี้'),
    no > 0 && h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, head.map(x => h('th', {}, x)))),
      h('tbody', {}, rows.map((r, i) => h('tr', { class: r.me ? 'mine' : '' }, [`${i + 1}. ${r.name}`, h('b', {}, fmt(r.pts)), r.wins, r.played, r.kos, ...(net ? [signed(r.net)] : [])].map(x => h('td', {}, typeof x === 'number' ? String(x) : x))))))),
    h('p', { class: 'hint' }, 'ได้แต้มเท่าจำนวนคนที่จบอันดับไม่ดีกว่าเรา นับตัวเองด้วย ที่ 1 บวกอีก 3 ที่ 2 บวก 2 ที่ 3 บวก 1 ปิดห้องแล้วคะแนนหาย'),
    no > 0 && isHost() && h('button', { class: 'btn wide', onclick: () => { if (confirm('ล้างคะแนนสะสมทั้งหมดไหม')) askSeason('clearseason'); } }, 'ล้างคะแนน'));
}
const isHost = () => !!net?.isHost;
const askSeason = (t = 'season') => net.do({ t });

function drawInfo() {
  const v = view;
  drawStat();
  $('info').replaceChildren(
    h('b', {}, `${v.ante ? '' : 'Blind '}${fmt(v.sb)}/${fmt(v.bb)}${v.ante ? ` ante ${fmt(v.ante)}` : ''}`), // มี ante แล้วตัดคำนำหน้า ไม่ให้ล้นบนมือถือ
    h('span', { id: 'level' }, v.levelLeft != null || v.rest ? '' : v.breakDue ? 'จบมือนี้แล้วพัก' : v.phase === 'playing' && v.bombIn ? (v.bombIn === 1 ? 'มือหน้า Bomb pot' : `Bomb pot อีก ${v.bombIn} มือ`) : `ห้อง ${net.code}`));
}

// ---------- แถบคำสั่งด้านล่าง ----------

const ended = my => `คุณจบอันดับ ${my.place}${my.prize > 0 ? ` ได้รางวัล ${fmt(my.prize)}` : ''}`;

// คนที่ไม่ได้นั่ง: อยู่ในคิว ต่อคิว แตะที่ว่าง หรือแค่ดู
function watching(v, my, note, btn) {
  const { pos, n } = v.queue, full = n > 0 || v.players.filter(p => p.seat != null).length >= MAX_SEATS;
  if (pos) return [note(`คุณอยู่คิวที่ ${pos} จาก ${n} พอมีที่ว่างจะได้นั่งเลย`), btn('ออกจากคิว', { t: 'queue', on: false }, '')];
  if (v.canRebuy) return [note(full ? 'คืนที่นั่งไปแล้ว ถ้าซื้อใหม่จะได้ต่อคิวรอที่' : 'ยังซื้อใหม่ได้'), btn(`ซื้อใหม่ ${fmt(v.cfg.stack)}`, { t: 'rebuy' })];
  if (v.canQueue && full) return [note(n ? `โต๊ะเต็ม มีคนรออยู่ ${n} คน` : 'โต๊ะเต็มแล้ว ต่อคิวไว้ พอมีที่ว่างจะได้นั่งเลย'), btn('ต่อคิว', { t: 'queue', on: true })];
  if (v.canSeat && v.canQueue) return [note('คุณดูอยู่ แตะที่ว่างเพื่อนั่งเล่น ระบบจะสุ่มที่ให้')];
  return [note(my?.place > 1 ? ended(my) : 'คุณดูอยู่ ทัวร์นี้ปิดรับแล้ว รอรอบหน้า')];
}

function drawBar() {
  const v = view, my = me(), bar = $('bar');
  // ระหว่างตาเราไม่วาดใหม่ ตัวเลขที่กำลังเลื่อนจะได้ไม่หาย
  const key = v.opts && !v.paused && autoTurn !== v.turnNo ? `turn${v.turnNo}-${JSON.stringify(v.opts)}` : null;
  if (key && key === barKey) return;
  barKey = key;
  if (key) return bar.replaceChildren(...turnControls(v.opts));

  const btn = (text, msg, cls = 'primary') => h('button', { class: 'btn ' + cls, onclick: () => net.do(msg) }, text);
  const note = t => h('p', {}, t);
  const out = [];
  const between = my && !(my.inHand && v.street && v.street !== 'end');
  if (v.phase === 'lobby') {
    const n = v.players.filter(p => p.conn).length;
    if (net.isHost) out.push(note(n < 2 ? 'ส่งลิงก์ชวนเพื่อนก่อน ต้องมีอย่างน้อย 2 คน' : `พร้อมแล้ว ${n} คน`),
      n < 2 ? h('button', { class: 'btn primary', onclick: invite }, 'ชวนเพื่อน') : btn('เริ่มเกม', { t: 'start' }));
    else if (my) out.push(note(`มากันแล้ว ${n} คน รอเจ้าห้องกดเริ่ม`));
    else out.push(...watching(v, my, note, btn));
    if (v.stats) out.push(h('p', { class: 'hint' }, !v.stats.on ? 'เจ้าห้องยังไม่ได้ login ห้องนี้จะไม่เก็บสถิติ' : `เก็บสถิติให้ ${v.stats.n} คนที่ login${v.stats.n < 2 ? ' (ต้องมีอย่างน้อย 2 คน)' : ''}${v.stats.mine ? '' : ' ไม่รวมคุณ'}`));
    if (v.queue.n && my) out.push(note(`รอคิว: ${v.queue.names.join(', ')}`));
  } else if (v.phase === 'finished') {
    out.push(h('div', { class: 'acts' }, h('button', { class: 'btn', onclick: scores }, 'ดูอันดับ'), v.recap && h('button', { class: 'btn', onclick: () => net.do({ t: 'recap' }) }, 'ไฮไลต์'), h('button', { class: 'btn', onclick: () => askSeason() }, 'คะแนนสะสม')));
    out.push(net.isHost ? btn('เล่นอีกรอบ', { t: 'reset' }) : note('รอเจ้าห้องเริ่มรอบใหม่'));
  } else if (v.paused) {
    out.push(note('เจ้าห้องพักเกมไว้'));
    if (net.isHost) out.push(btn('เล่นต่อ', { t: 'pause', on: false }));
  } else if (v.deal) {
    const { shares, yes, mine } = v.deal;
    out.push(note(`${player(v.deal.by).name} ขอแบ่งรางวัล${DEAL_NAME[v.deal.method]}`), h('p', { class: 'shares' }, Object.entries(shares).map(([id, n]) => h('span', {}, `${yes.includes(id) ? '✓ ' : ''}${player(id).name} `, h('b', {}, fmt(n))))),
      h('p', { id: 'dealNote' }));
    if (mine === null) out.push(h('div', { class: 'acts vote' }, btn('ไม่ตกลง', { t: 'deal', yes: false }, ''), btn('ตกลง', { t: 'deal', yes: true })));
  } else if (!my || my.seat == null) {
    out.push(...watching(v, my, note, btn));
  } else if (v.canRebuy && !my.noRebuy) {
    out.push(note(`ชิปหมดแล้ว ซื้อใหม่ได้อีก ${v.cfg.rebuyMax - my.buys} ครั้ง`), v.keepLeft != null && h('p', { id: 'keepNote' }),
      h('div', { class: 'acts vote' }, btn('ไม่ซื้อ', { t: 'norebuy' }, ''), btn(`ซื้อใหม่ ${fmt(v.cfg.stack)}`, { t: 'rebuy' })));
  } else if (v.canRebuy) out.push(note('คุณดูอยู่ ยังเปลี่ยนใจได้'), btn(`ซื้อใหม่ ${fmt(v.cfg.stack)}`, { t: 'rebuy' }, ''));
  else if (my.place > 1) out.push(note(ended(my)));
  else if (v.rest || v.waitLeft != null) {
    out.push(h('p', { id: 'restNote' }));
    if (v.canAddon) out.push(note(`เพิ่มได้ ${fmt(v.cfg.addonStack)} ชิป ครั้งเดียว`),
      h('div', { class: 'acts vote' }, btn('ไม่เอา', { t: 'addon', yes: false }, ''), btn('ซื้อ add-on', { t: 'addon', yes: true })));
    else if (my.addon != null && v.rest?.addonOnly) out.push(note(my.addon ? 'ซื้อ add-on แล้ว' : 'ไม่ซื้อ add-on'));
    if (my.sitOut) out.push(btn('กลับมาเล่น', { t: 'sitout', on: false }));
    if (net.isHost && v.rest) out.push(btn('เล่นต่อเลย', { t: 'endbreak' }, ''));
  }
  else if (v.cfg.mode === 'cash' && my.stack === 0 && between) {
    out.push(note('ชิปหมดแล้ว'), btn(`ซื้อชิป ${fmt(v.cfg.stack)}`, { t: 'rebuy' }));
  } else if (my.sitOut) {
    out.push(note(v.cfg.mode === 'cash' ? 'คุณพักอยู่ มือต่อไปจะไม่ได้ไพ่' : 'คุณไม่อยู่ ระบบเล่น check/fold ให้'), btn('กลับมาเล่น', { t: 'sitout', on: false }));
  } else {
    if (prefs.handName && my.cards[0] && v.board.length >= 3) out.push(note(`มือคุณ: ${bestHand([...my.cards, ...v.board]).name}`));
    if (v.vote && my.inHand && !my.folded) {
      if (v.vote.yes.includes(my.id)) out.push(note('ตอบแล้ว รอคนอื่นตกลง'));
      else out.push(note('All-in แล้ว เปิดไพ่ที่เหลือกี่รอบดี'), h('div', { class: 'acts vote' }, btn('รอบเดียว', { t: 'vote', yes: false }, ''), btn('สองรอบ', { t: 'vote', yes: true })));
    } else if (v.vote) out.push(note('รอตกลงว่าจะเปิดไพ่กี่รอบ'));
    if (v.street === 'end' && my.show) out.push(note('เพื่อนเห็นไพ่คุณแล้ว'));
    if (v.street === 'end' && my.inHand) { /* ปุ่มเลือกโชว์อยู่ท้ายแถบ */ }
    else if (v.turn === my.id) out.push(note('เล่นให้ตามที่เลือกไว้'));
    else if (v.turn) {
      out.push(note(`รอ ${player(v.turn).name}`));
      if (prefs.preAct && my.inHand && !my.folded && !my.allIn && (!my.acted || owed(v, my))) out.push(planButtons(v, my));
    }
    else if (v.street && !my.inHand) out.push(note('รอมือถัดไป'));
    if (canPick(my)) out.push(pickRow(my));
  }
  if (v.rest && net.isHost && !v.paused && (!my || my.place > 1 || v.canRebuy)) out.push(btn('เล่นต่อเลย', { t: 'endbreak' }, ''));
  bar.replaceChildren(h('div', { class: 'idle' }, out));
  tickClock();
}

function turnControls(o) {
  const v = view, my = me(), turnNo = v.turnNo;
  const act = (a, amt) => net.do({ t: 'act', a, amt, turnNo });
  const rows = [h('p', { class: 'hand' }, prefs.handName && v.board.length >= 3 ? `มือคุณ: ${bestHand([...my.cards, ...v.board]).name}` : 'ตาคุณแล้ว', h('span', { id: 'bankNote' }))];
  const main = h('div', { class: 'acts' });

  if (o.toCall) {
    main.append(h('button', { class: 'btn fold', onclick: () => act('fold') }, 'Fold'),
      h('button', { class: 'btn call', onclick: () => act('call') }, o.toCall === my.stack ? 'All-in' : 'Call', h('small', {}, amt(o.toCall))));
  } else main.append(h('button', { class: 'btn call', onclick: () => act('check') }, 'Check'));

  if (o.canRaise) {
    const word = h('span'), label = h('small');
    const go = h('button', { class: 'btn primary', onclick: () => act('raise', raiseTo) }, word, label);
    const range = h('input', { type: 'range', min: 0, max: 1000, 'aria-label': 'เลื่อนจำนวนที่ลง' });
    const num = h('input', { type: 'number', inputmode: 'decimal', step: 'any', min: 0, 'aria-label': prefs.showBB ? 'พิมพ์จำนวน BB ที่ลง' : 'พิมพ์จำนวนที่ลง' });
    const span = o.maxTo - o.minTo, quick = [];
    const set = (n, from) => {
      raiseTo = Math.min(o.maxTo, Math.max(o.minTo, Math.round(n) || 0));
      word.textContent = raiseTo === o.maxTo ? 'All-in' : v.curBet ? 'Raise เป็น' : 'Bet';
      label.textContent = amt(raiseTo);
      if (from !== range) range.value = span ? Math.sqrt((raiseTo - o.minTo) / span) * 1000 : 1000;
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
    const sizes = v.curBet ? [2, 3, 4, 5, 6].map(x => [x + 'x', v.curBet * x]) : [['ต่ำสุด', o.minTo], ['⅓', pot(1 / 3)], ['½', pot(.5)], ['¾', pot(.75)]];
    if (span) quick.push(...[...sizes, ['Pot', pot(1)]].filter(([t, n]) => t === 'ต่ำสุด' || (n >= o.minTo && n < o.maxTo)).map(([t, n]) => preset(t, n)), preset('All-in', o.maxTo));
    if (span) rows.push(
      h('div', { class: 'presets' }, quick),
      h('div', { class: 'slide' }, range, num));
    set(o.minTo);
    main.append(go);
  }
  rows.push(main);
  return rows;
}

// ---------- นาฬิกาและเสียง ----------

const clock = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

function tickClock() {
  if (!view || !net) return;
  const t = performance.now(), bar = $('timer'), lv = $('level');
  if (bar && (!view.paused || !bar.style.width)) {
    const f = Math.max(0, Math.min(1, (view.paused ? view.turnLeft : turnEnd - t) / view.turnMs));
    bar.style.width = f * 100 + '%';
    bar.classList.toggle('low', f < .3);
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
  const bankNote = $('bankNote');
  if (bankNote) bankNote.textContent = view.bankOn && !view.paused ? ` · ใช้เวลาสำรอง ${Math.max(0, Math.ceil((turnEnd - t) / 1000))}` : '';
  if (lv && view.levelLeft != null) {
    const s = Math.max(0, Math.ceil((view.paused ? view.levelLeft : levelEnd - t) / 1000));
    const { cfg, level, next } = view;
    const then = cfg.breakEvery && (level + 1) % cfg.breakEvery === 0 ? 'พักเบรก' : cfg.addonAt === level + 1 ? 'ช่วง add-on' : `→ ${fmt(next.sb)}/${fmt(next.bb)}` + (next.ante && !view.ante ? ' เริ่มมี ante' : '');
    lv.textContent = `Lv ${level + 1} อีก ${clock(s)} ${then}`;
  }
  const dealNote = $('dealNote');
  if (view.deal) {
    if (dealNote) dealNote.textContent = `ต้องตกลงครบทุกคนใน ${clock(Math.max(0, Math.ceil((view.paused ? view.deal.left : dealEnd - t) / 1000)))}`;
    if (lv) lv.textContent = 'นาฬิกาหยุดอยู่';
  }
  const keepNote = $('keepNote');
  if (keepNote) keepNote.textContent = `มีคนรอที่นั่ง เก็บที่ไว้ให้อีก ${clock(Math.max(0, Math.ceil((view.paused ? view.keepLeft : keepEnd - t) / 1000)))}`;
  const wait = view.rest?.left ?? view.waitLeft, restNote = $('restNote');
  if (wait != null) {
    const s = clock(Math.max(0, Math.ceil((view.paused ? wait : restEnd - t) / 1000)));
    if (lv && view.rest) lv.textContent = `${view.rest.addonOnly ? 'ช่วง add-on' : 'พักเบรก'} เหลือ ${s}`;
    if (restNote) restNote.textContent = view.rest ? `เริ่มเล่นต่อใน ${s}` : `รอ ${view.players.filter(p => p.place > 1 && !p.noRebuy && p.conn && p.buys < view.cfg.rebuyMax).map(p => p.name).join(', ')} ตัดสินใจ ${s}`;
  }
}
setInterval(tickClock, 200);

// ---------- หน้าต่างย่อย ----------

const dlg = $('dlg');
function openDialog(...body) { $('dlgBody').replaceChildren(...body.filter(x => x != null && x !== false)); if (!dlg.open) dlg.showModal(); }
$('dlgClose').addEventListener('click', () => dlg.close());
dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });

function invite() {
  const url = location.origin + location.pathname + '#' + net.code;
  const input = h('input', { readonly: true, value: url, 'aria-label': 'ลิงก์ห้อง', onfocus: () => input.select() });
  const copy = h('button', { class: 'btn primary wide', onclick: async () => {
    try { await navigator.clipboard.writeText(url); copy.textContent = 'คัดลอกแล้ว'; } catch { input.select(); }
  } }, 'คัดลอกลิงก์');
  openDialog(h('h2', {}, 'ชวนเพื่อน'), h('p', {}, 'ส่งลิงก์นี้ หรือบอกรหัสห้อง'), h('p', { class: 'bigcode' }, net.code), input, copy,
    navigator.share ? h('button', { class: 'btn wide', onclick: () => navigator.share({ title: 'มาเล่นไพ่กัน', url }).catch(() => {}) }, 'แชร์ไปแอปอื่น') : '');
}
$('inviteBtn').addEventListener('click', invite);

const DEAL_NAME = { icm: 'แบบ ICM', chip: 'ตามชิป' };
const prizeText = v => `กองรางวัล ${fmt(v.money.pool)}${v.money.closed ? '' : ' (ยังไม่ปิดรับ)'}${v.money.fee ? ` หัก rake ${fmt(v.money.fee)} แล้ว` : ''}: ` + v.money.prizes.map((n, i) => `ที่ ${i + 1} ${fmt(n)}`).join(', ');

function dealDialog() {
  const v = view, live = v.players.filter(p => p.place == null), stacks = live.map(p => p.stack + p.total);
  const [icm, chip] = ['icm', 'chip'].map(k => dealShares(stacks, v.money.prizes, k));
  const ask = method => h('button', { class: 'btn primary', onclick: () => { net.do({ t: 'askdeal', method }); dlg.close(); } }, `ขอแบ่ง${DEAL_NAME[method]}`);
  openDialog(h('h2', {}, 'ตกลงแบ่งรางวัล'), h('p', { class: 'hint' }, 'ICM คิดจากโอกาสจบแต่ละอันดับ ส่วนตามชิปแบ่งตามสัดส่วนชิป ระบบจะถามทุกคนหลังจบมือ และใช้ชิปตอนนั้นคิดยอดจริง'),
    h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, ['ชื่อ', 'ชิป', 'ICM', 'ตามชิป'].map(x => h('th', {}, x)))),
      h('tbody', {}, live.map((p, i) => h('tr', {}, [p.name, fmt(stacks[i]), fmt(icm[i]), fmt(chip[i])].map(x => h('td', {}, x))))))),
    h('div', { class: 'acts' }, ask('icm'), ask('chip')));
}

function scores() {
  if (!view) return;
  const cash = view.cfg.mode === 'cash', chips = p => p.stack + p.total, gain = p => chips(p) - p.bought;
  const list = [...view.players].sort((a, b) => cash ? gain(b) - gain(a) : (a.place ?? 0) - (b.place ?? 0) || chips(b) - chips(a));
  const { cfg, money: m } = view, done = m && view.phase === 'finished', ko = m && cfg.bountyMode !== 'off';
  const paid = p => (1 + p.buys) * cfg.buyIn + (p.addon ? cfg.addonCost : 0);
  const head = cash ? ['ชื่อ', 'ซื้อไป', 'มีอยู่', 'ได้เสีย'] : done ? ['ชื่อ', 'ที่', 'จ่าย', 'รางวัล', ...(ko ? ['ค่าหัว'] : []), 'สุทธิ']
    : ['ชื่อ', 'ซื้อ', 'ชิป', 'อันดับ', ...(ko ? ['ค่าหัวที่ได้'] : [])];
  const row = p => {
    const g = gain(p), name = p.name + (cash && p.seat == null ? ' (ลุกแล้ว)' : '');
    return cash ? [name, fmt(p.bought), fmt(chips(p)), h('b', { class: g > 0 ? 'up' : g < 0 ? 'down' : '' }, (g > 0 ? '+' : '') + fmt(g))]
      : done ? [name, String(p.place), fmt(paid(p)), fmt(p.prize), ...(ko ? [fmt(p.won)] : []), signed(p.prize + p.won - paid(p))]
      : [name, `${1 + p.buys}${p.addon ? ' + add-on' : ''}`, fmt(chips(p)), (p.place ? String(p.place) : 'ยังเล่นอยู่') + (p.prize ? ` ได้ ${fmt(p.prize)}` : ''), ...(ko ? [fmt(p.won)] : [])];
  };
  openDialog(h('h2', {}, cash ? 'สรุปได้เสีย' : `อันดับ (ลงแข่ง ${list.length} คน)`),
    h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, head.map(x => h('th', {}, x)))),
      h('tbody', {}, list.map(p => h('tr', {}, row(p).map(x => h('td', {}, x))))))),
    m && !done && h('p', {}, prizeText(view)),
    view.rake > 0 && h('p', {}, 'Rake เข้าระบบแล้ว ', h('b', {}, fmt(view.rake)), ' ชิป'),
    done && m.fee > 0 && h('p', {}, `กองรางวัล ${fmt(m.pool + m.fee)} หัก rake ${cfg.feePct}% = `, h('b', {}, fmt(m.fee)), ` เหลือแบ่ง ${fmt(m.pool)}`),
    done && view.dealt && h('p', {}, `แบ่งรางวัลกัน${DEAL_NAME[view.dealt]} อันดับเรียงตามชิป`),
    view.queue.n > 0 && h('p', {}, `รอคิว ${view.queue.n} คน: ${view.queue.names.join(', ')}`),
    h('button', { class: 'btn wide', onclick: () => net.do({ t: 'history' }) }, 'ดูมือย้อนหลัง'),
    h('h3', {}, 'เหตุการณ์ล่าสุด'), h('ul', { class: 'log' }, [...view.log].reverse().map(x => h('li', {}, x))));
}
$('scoreBtn').addEventListener('click', scores);

// ---------- มือย้อนหลัง ----------

const STREET = ['Preflop', 'Flop', 'Turn', 'River'];
const tiny = c => h('span', { class: 'tiny ' + c[1] }, (c[0] === 'T' ? '10' : c[0]) + SUIT[c[1]][0] + '\uFE0E');
const signed = n => h('b', { class: n > 0 ? 'up' : n < 0 ? 'down' : '' }, (n > 0 ? '+' : n < 0 ? '−' : '') + fmt(Math.abs(n)));

function onHistory(list) {
  const hand = (g, i) => {
    const name = id => g.rows.find(r => r.id === id)?.name, won = g.rows.filter(r => r.net > 0), mine = g.rows.find(r => r.me);
    const steps = STREET.map((s, k) => [s, g.acts.filter(a => a[0] === k)]).filter(x => x[1].length);
    return h('details', { class: 'past', open: i === 0 },
      h('summary', {}, h('span', {}, h('b', {}, `#${g.no}`), g.bomb && ' Bomb pot', ' ', won.map(r => r.name).join(', ') || 'เสมอ', g.bounty > 0 && ' (7-2)', g.rake > 0 && h('small', {}, ` rake ${fmt(g.rake)}`)), mine && signed(mine.net)),
      g.board.length > 0 && h('p', {}, g.board.map(tiny)), g.board2 && h('p', {}, g.board2.map(tiny)),
      h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, ['ชื่อ', 'ไพ่', 'ลง', 'ได้เสีย'].map(x => h('th', {}, x)))),
        h('tbody', {}, [...g.rows].sort((a, b) => b.net - a.net).map(r => h('tr', {},
          h('td', {}, r.name, r.hand && h('small', {}, r.hand)), h('td', {}, r.cards ? r.cards.map(c => c ? tiny(c) : h('span', { class: 'tiny hid', title: 'ไม่เปิด' }, '?')) : r.folded ? 'Fold' : 'ไม่เปิด'), h('td', {}, fmt(r.put)), h('td', {}, signed(r.net))))))),
      steps.map(([s, acts]) => h('p', { class: 'steps' }, h('b', {}, s + ' '), acts.map(([, id, a, n]) => `${name(id)} ${a}${n ? ' ' + fmt(n) : ''}`).join(', '))));
  };
  openDialog(h('h2', {}, 'มือย้อนหลัง'), list.length ? h('p', { class: 'hint' }, `${list.length} มือล่าสุด ไพ่ที่ไม่ได้เปิดจะเห็นแค่ของตัวเอง`) : h('p', {}, 'ยังไม่มีมือที่เล่นจบ'),
    h('div', {}, list.map(hand)));
  dlg.scrollTop = 0;
}

// ---------- อีโมจิและข้อความสั้น ----------

const EMOJI = ['😂', '😎', '😭', '😡', '🤔', '😱', '👏', '🔥', '🐟', '💰', '🙏', '👍'];
const PHRASES = ['โชคดีนะ', 'มือสวย!', 'คิดนานจัง', 'บลัฟแน่ๆ', '7-2 แน่ๆ', 'ยอมแล้ว', 'อีกมือ!', 'ขอบคุณสำหรับชิป'];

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
      h('small', {}, new Date(m.at).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })), h('span', {}, h('b', {}, m.name), ' ', m.text))) : [h('li', {}, 'ยังไม่มีข้อความ')]));
    chatBox.scrollTop = chatBox.scrollHeight;
    unread = 0;
  }
  $('unread').hidden = !unread;
  $('unread').textContent = unread > 9 ? '9+' : unread;
}

function sayPanel() {
  const send = text => { if (text.trim()) net.do({ t: 'say', text }); dlg.close(); };
  const input = h('input', { maxlength: 40, placeholder: 'พิมพ์เอง ไม่เกิน 40 ตัว', 'aria-label': 'ข้อความ', autocomplete: 'off' });
  chatBox = h('ul', { class: 'chat', 'aria-label': 'ข้อความย้อนหลัง', tabindex: 0 });
  openDialog(h('h2', {}, 'ข้อความ'), chatBox,
    h('div', { class: 'emoji' }, EMOJI.map(x => h('button', { class: 'btn', onclick: () => send(x) }, x))),
    h('div', { class: 'phrases' }, PHRASES.map(x => h('button', { class: 'btn small', onclick: () => send(x) }, x))),
    h('form', { class: 'joinrow', onsubmit: e => { e.preventDefault(); send(input.value); } }, input, h('button', { class: 'btn primary' }, 'ส่ง')));
  drawChat();
}
$('sayBtn').addEventListener('click', sayPanel);

function onSay(id, text) {
  const p = view && player(id);
  if (p) {
    chat = [...chat, { id, name: p.name, text, at: Date.now() }].slice(-KEEP);
    if (id !== view.me) unread++;
    drawChat();
  }
  if (!prefs.emotes || p?.seat == null) return;
  const slot = (p.seat - (me()?.seat ?? 0) + MAX_SEATS) % MAX_SEATS, big = /^\p{Extended_Pictographic}/u.test(text) && [...text].length < 4;
  const el = h('div', { class: ['bubble', big && 'big', slot === 0 ? 'mine' : slot === 5 ? '' : slot < 5 ? 'left' : 'right'].filter(Boolean).join(' '), style: pos(SEAT, slot), 'data-id': id }, text);
  $('bubbles').querySelector(`[data-id="${id}"]`)?.remove();
  $('bubbles').append(el);
  setTimeout(() => el.remove(), big ? 4500 : 8000);
  play('say');
}

function rulesDialog() {
  const v = view, cfg = { ...v.cfg, ...v.newRules }, lines = ruleLines(cfg), tour = cfg.mode === 'tournament';
  if (!net.isHost) return openDialog(h('h2', {}, 'กติกาของห้องนี้'), lines.length ? h('ul', { class: 'lines' }, lines.map(x => h('li', {}, x))) : h('p', {}, 'ไม่ได้เปิดกติกาเสริมไว้'));
  const form = rulesForm(cfg, !tour, { locked: v.phase !== 'lobby', closed: !!v.money?.closed && v.phase !== 'lobby' }), levelMin = tour && levelInput(cfg.levelMin);
  let speed = cfg.speed;
  const own = () => { speed = 'custom'; }, table = tour && blindTable(cfg.levels, v.level, own);
  if (tour) levelMin.addEventListener('input', own);
  const save = () => {
    if (!form.valid()) return;
    net.do({ t: 'rules', rules: { ...form.read(), ...(tour && { speed, levelMin: +levelMin.value || cfg.levelMin, levels: table.get() }) } });
    dlg.close();
  };
  openDialog(h('h2', {}, 'กติกาของห้องนี้'), h('p', { class: 'hint' }, 'ถ้าแก้ระหว่างเล่น จะมีผลตั้งแต่มือถัดไป'), form.el,
    tour && h('label', { class: 'field' }, 'Blind ขึ้นทุก (นาที) เริ่มใช้ level ถัดไป', levelMin),
    tour && h('details', {}, h('summary', {}, 'ตาราง blind (แก้ได้)'), table.el),
    h('button', { class: 'btn primary wide', onclick: save }, 'บันทึก'));
}

// ตาราง blind ของทัวร์ ทุกคนเปิดดูได้
function structure() {
  const v = view, c = { ...v.cfg, ...v.newRules }, on = v.phase === 'playing', rows = [];
  const at = i => c.levels[i] ?? c.levels.at(-1) * 2 ** (i - c.levels.length + 1);
  for (let i = 0; i < Math.max(c.levels.length, v.level + 2); i++) {
    const bb = at(i) * 2, now = on && i === v.level;
    rows.push(h('tr', { class: now ? 'now' : on && i < v.level ? 'gone' : '', 'aria-current': now }, [i + 1, at(i), bb, c.anteFrom && i + 1 >= c.anteFrom ? bb : 0].map((x, k) => h('td', {}, k === 3 && !x ? '–' : fmt(x)))));
    const stop = [c.addonAt === i + 1 && 'ซื้อ add-on', c.breakEvery && (i + 1) % c.breakEvery === 0 && `พักเบรก ${c.breakMin} นาที`].filter(Boolean).join(' และ ');
    if (stop) rows.push(h('tr', { class: 'rest' }, h('td', { colspan: 4 }, stop)));
  }
  openDialog(h('h2', {}, 'โครงสร้างทัวร์'), h('p', {}, `${SPEED_NAME[c.speed]} · ขึ้นทุก ${c.levelMin} นาที · ชิปเริ่มต้น ${fmt(c.stack)}`),
    !on && v.players.length > 1 && h('p', {}, `มา ${v.players.length} คน น่าจะจบในราว ${span(estimateMin(c, v.players.length))}`),
    v.money && h('p', {}, prizeText(v)),
    h('ul', { class: 'lines' }, ruleLines(c).map(x => h('li', {}, x))),
    net.isHost && v.phase !== 'finished' && h('button', { class: 'btn wide', onclick: rulesDialog }, 'แก้กติกาและตาราง blind'),
    h('table', { class: 'levels' }, h('thead', {}, h('tr', {}, ['Level', 'Small', 'Big', 'Ante'].map(x => h('th', {}, x)))), h('tbody', {}, rows)));
  dlg.scrollTop = 0;
}
$('info').addEventListener('click', () => { if (view) view.cfg.mode === 'tournament' ? structure() : rulesDialog(); });

$('menuBtn').addEventListener('click', () => {
  const v = view, my = v && me(), items = [];
  const add = (text, fn, cls = '') => items.push(h('button', { class: 'btn wide ' + cls, onclick: () => { dlg.close(); fn(); } }, text));
  if (v && my?.seat != null && v.phase === 'playing' && !my.place) {
    const between = !(my.inHand && v.street && v.street !== 'end');
    if (v.cfg.mode === 'cash' && my.stack < v.cfg.stack && between) add(`เติมชิปให้ครบ ${fmt(v.cfg.stack)}`, () => net.do({ t: 'rebuy' }));
    add(my.sitOut ? 'กลับมาเล่น' : 'พักสักครู่', () => net.do({ t: 'sitout', on: !my.sitOut }));
    if (v.cfg.straddle) add(my.straddle ? 'เลิก Straddle' : 'Straddle ทุกครั้งที่ถึงคิว (2 BB)', () => net.do({ t: 'straddle', on: !my.straddle }));
    if (v.cfg.mode === 'cash') add('ลุกจากโต๊ะ (ดูต่อได้)', () => net.do({ t: 'leave' }));
  }
  if (v?.canDeal) add('ขอตกลงแบ่งรางวัล', dealDialog);
  if (v && net.isHost && v.phase === 'playing' && v.cfg.mode === 'cash') add(v.bombNext ? 'ยกเลิก Bomb pot มือหน้า' : `มือหน้าเป็น Bomb pot (ลงคนละ ${v.cfg.bombBB} BB)`, () => net.do({ t: 'bomb', on: !v.bombNext }));
  if (v) add('มือย้อนหลัง', () => net.do({ t: 'history' }));
  if (v?.recap) add('ไฮไลต์ทัวร์ล่าสุด', () => net.do({ t: 'recap' }));
  if (v?.cfg.mode === 'tournament') add('คะแนนสะสมของห้องนี้', () => askSeason());
  if (v && cloud.me) add('อันดับของกลุ่ม', showRank);
  if (v?.cfg.mode === 'tournament') add('โครงสร้างทัวร์และตาราง blind', structure);
  if (v) add(net.isHost ? 'แก้กติกา' : 'กติกา', rulesDialog);
  add('ตั้งค่าเสียง หน้าจอ และธีมโต๊ะ', settings);
  if (net.isHost) {
    if (v.phase === 'playing') add(v.paused ? 'เล่นต่อ' : 'พักเกมทั้งโต๊ะ', () => net.do({ t: 'pause', on: !v.paused }));
    for (const p of v.players) if (p !== my && p.seat != null && !p.place) add(`เชิญ ${p.name} ออก`, () => { if (confirm(`เชิญ ${p.name} ออกจากโต๊ะไหม`)) net.do({ t: 'kick', id: p.id }); });
    add('ปิดห้อง', closeRoom, 'danger apart');
  } else add('ออกจากห้อง', () => {
    if (!confirm('ออกจากห้องไหม')) return;
    if (view?.queue.pos) net.do({ t: 'queue', on: false });
    if (my) net.do({ t: 'leave' });
    setTimeout(exit, 300);
  }, 'danger');
  openDialog(h('h2', {}, `ห้อง ${net.code}`), h('div', { class: 'stackv' }, items));
});

// ถามสองครั้ง ปุ่มยืนยันครั้งที่สองอยู่คนละตำแหน่งและกดได้หลังหนึ่งวินาที กันกดรัว
function closeRoom() {
  const n = view.players.filter(p => p !== me() && p.conn).length;
  const keep = cls => h('button', { class: 'btn wide ' + cls, onclick: () => dlg.close() }, 'ไม่ปิด เล่นต่อ');
  openDialog(h('h2', {}, 'ปิดห้องไหม'), h('p', {}, `เกมจะจบทันที${n ? ` และเพื่อน ${n} คนจะหลุดออก` : ''} กลับมาเล่นต่อไม่ได้`),
    h('button', { class: 'btn wide danger', onclick: () => {
      const yes = h('button', { class: 'btn wide danger', disabled: true, onclick: exitRoom }, 'ยืนยันปิดห้อง');
      openDialog(h('h2', {}, 'แน่ใจนะ ปิดห้องจริงๆ'), keep('primary'), yes);
      setTimeout(() => { yes.disabled = false; }, 1000);
    } }, 'ปิดห้อง'), keep('primary'));
}
function exitRoom() { dlg.close(); exit(); }

function settings() {
  const change = (k, v) => {
    setPref(k, v);
    $('sayBtn').hidden = !prefs.emotes;
    if (view) { barKey = null; render(); }
  };
  const swatches = THEMES.map(([id, name]) => h('label', { class: 'swatch' },
    h('input', { type: 'radio', name: 'theme', checked: prefs.theme === id, onchange: () => change('theme', id) }),
    h('span', { class: 'mini', 'data-theme': id }, h('i'), h('b')), name));
  const switches = list => list.filter(([k]) => k === 'tall' ? canTall() : k !== 'vibrate' || navigator.vibrate).map(([k, label, demo]) => h('label', { class: 'switch' }, label,
    h('input', { type: 'checkbox', role: 'switch', checked: prefs[k], onchange: e => {
      change(k, e.target.checked);
      if (k === 'sound') subs.disabled = !e.target.checked;
      if (e.target.checked) play(demo || (k === 'sound' ? 'turn' : ''));
    } })));
  const [[soundName, [master, ...rest]], [screenName, screen]] = GROUPS;
  const volume = h('label', { class: 'volume' }, 'ความดัง',
    h('input', { type: 'range', min: 5, max: 100, value: prefs.volume, onchange: e => { change('volume', +e.target.value); play('turn') || play('call'); } }));
  const subs = h('fieldset', { class: 'subs', disabled: !prefs.sound }, volume, switches(rest));
  openDialog(h('h2', {}, 'ตั้งค่า'), h('p', { class: 'hint' }, 'มีผลเฉพาะเครื่องคุณ เพื่อนไม่เห็น'),
    h('h3', {}, 'รูปโปรไฟล์'), facePicker(),
    h('h3', {}, 'ธีมโต๊ะ'), h('div', { class: 'swatches' }, swatches),
    h('h3', {}, screenName), h('div', {}, switches(screen)),
    h('h3', {}, soundName), h('div', {}, switches([master]), subs));
}
$('homeSettings').addEventListener('click', settings);

function exit() {
  net?.close();
  history.replaceState(null, '', location.pathname + location.search);
  showHome();
}

addEventListener('beforeunload', e => { if (net?.isHost && view?.players.some(p => p !== me() && p.conn)) e.preventDefault(); });
addEventListener('hashchange', () => { if (!net) showHome(); });

// ---------- เริ่ม ----------

applyPrefs();
$('sayBtn').hidden = !prefs.emotes;
syncForm();
const saved = savedRoom();
if (saved && saved.token === token && parseCode(location.hash) === saved.code) resume(); // เจ้าห้องรีเฟรช
else showHome();
cloud.sync().then(() => { if (!net) drawAccount(); }).catch(() => { if (!net) drawAccount(); });

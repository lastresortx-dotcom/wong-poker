/* global Peer */
import { bestHand, MAX_SEATS } from './engine.js';
import { Host, Client, newCode, parseCode, savedRoom } from './net.js';
import { prefs, setPref, applyPrefs, THEMES, GROUPS, play, buzz, soundsFor } from './prefs.js';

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

let net = null, view = null, turnEnd = 0, levelEnd = 0;
let warned = Infinity; // วินาทีล่าสุดที่เตือนไปแล้วในตานี้
let barKey = null, raiseTo = 0;
let seen = { hand: 0, board: 0, board2: 0 };
let plan = null;   // สิ่งที่เลือกไว้ล่วงหน้า { key, kind: 'fold' | 'match', n }
let autoTurn = 0;  // ตาที่กำลังเล่นให้ตามที่เลือกไว้

// ---------- หน้าแรก ----------

const nameInput = $('name');
nameInput.value = store.get('poker-name' + profile) || '';

function getName() {
  const n = nameInput.value.trim();
  if (!n) { nameInput.focus(); nameInput.classList.add('need'); return null; }
  store.set('poker-name' + profile, n);
  return n;
}
nameInput.addEventListener('input', () => nameInput.classList.remove('need'));

function showHome(message) {
  net = view = null;
  document.title = "วงไพ่ · Texas Hold'em กับเพื่อน";
  $('room').hidden = true; $('home').hidden = false;
  const code = parseCode(location.hash);
  if (code) $('code').value = code;
  $('createForm').hidden = !!code; // มาจากลิงก์เชิญ ให้เห็นแค่ปุ่มเข้าห้อง
  const s = savedRoom(), mine = s && s.token === token;
  $('resume').hidden = !mine;
  if (mine) $('resume').textContent = `กลับไปเปิดห้อง ${s.code} ต่อ`;
  if (message) openDialog(h('p', {}, message));
}

// ชุดตัวเลือกกติกาเสริม ใช้ทั้งหน้าเปิดห้องและเมนูของเจ้าห้อง
function rulesForm(cfg, cash) {
  const num = (value, min, max) => h('input', { type: 'number', inputmode: 'numeric', value, min, max, required: true });
  const val = i => Math.min(+i.max, Math.max(+i.min, Math.round(+i.value) || 0));
  const row = (title, hint, on, fields = [], cashOnly = false) => {
    const box = h('input', { type: 'checkbox', role: 'switch', checked: !!on });
    const more = h('fieldset', { class: 'opts' }, fields);
    const sync = () => { more.hidden = more.disabled = !box.checked || !fields.length; }; // disabled: ช่องที่ซ่อนอยู่ต้องไม่กันการส่งฟอร์ม
    box.addEventListener('change', sync); sync();
    const el = h('fieldset', { class: 'rule' }, h('label', { class: 'switch' }, h('span', {}, h('b', {}, title), h('small', {}, hint)), box), more);
    return { el, cashOnly, get on() { return box.checked; } };
  };
  const inline = (a, input, b) => h('label', {}, a, input, b);
  const seven = num(cfg.sevenTwo || 3, 1, 50), every = num(cfg.bombEvery || 10, 1, 100), ante = num(cfg.bombBB || 5, 1, 50), bank = num(cfg.bankSec || 30, 5, 300);
  const r = {
    seven: row('โหมด 7-2', 'ชนะด้วย 7-2 ต่างดอก ได้โบนัสจากทุกคนที่ได้ไพ่มือนั้น', cfg.sevenTwo, [inline('ได้จากคนละ', seven, 'BB')]),
    bomb: row('Bomb pot', 'ทุกคนลงเท่ากันแล้วเปิด flop เลย', cfg.bombEvery, [inline('ทุก', every, 'มือ'), inline('ลงคนละ', ante, 'BB')], true),
    twice: row('Run it twice', 'all-in แล้วเปิดไพ่ที่เหลือสองรอบ ถ้าทุกคนในกองตกลง', cfg.runTwice, [], true),
    straddle: row('Straddle', 'คนถัดจาก big blind ลง 2 BB ก่อนเห็นไพ่ได้', cfg.straddle, [], true),
    bank: row('เวลาสำรอง', 'หมดเวลาคิดแล้วใช้ต่อให้เอง เติมคืนมือละ 2 วินาที', cfg.bankSec, [inline('คนละ', bank, 'วินาที')]),
  };
  const setCash = on => { for (const x of Object.values(r)) if (x.cashOnly) x.el.hidden = x.el.disabled = !on; };
  setCash(cash);
  return {
    el: h('div', { class: 'rules' }, Object.values(r).map(x => x.el)), setCash,
    read: () => ({
      sevenTwo: r.seven.on ? val(seven) : 0, bankSec: r.bank.on ? val(bank) : 0, bombEvery: r.bomb.on ? val(every) : 0,
      bombBB: val(ante), runTwice: r.twice.on, straddle: r.straddle.on,
    }),
  };
}
const createRules = rulesForm({ bankSec: 30 }, true);
$('rulesBox').append(h('h3', {}, 'กติกาเสริม'), createRules.el);

// สรุปกติกาเสริมที่เปิดอยู่
const ruleLines = c => [
  c.sevenTwo && `ชนะด้วย 7-2 ต่างดอก ได้จากทุกคนในมือ คนละ ${c.sevenTwo} BB`,
  c.bombEvery && `Bomb pot ทุก ${c.bombEvery} มือ ลงคนละ ${c.bombBB} BB`,
  c.runTwice && 'Run it twice: all-in แล้วเปิดสองรอบได้ ถ้าทุกคนในกองตกลง',
  c.straddle && 'Straddle 2 BB: เปิดใช้ที่เมนูของแต่ละคน',
  c.bankSec && `เวลาสำรองคนละ ${c.bankSec} วินาที`,
].filter(Boolean);

function syncForm() {
  const tour = $('createForm').elements.mode.value === 'tournament', sb = Math.max(1, +$('sb').value || 1);
  $('levelField').hidden = !tour;
  createRules.setCash(!tour);
  $('stackLabel').textContent = tour ? 'ชิปเริ่มต้น' : 'ชิปต่อการซื้อหนึ่งครั้ง';
  $('stack').min = sb * 20;
  $('createHint').textContent = `Blind ${fmt(sb)}/${fmt(sb * 2)} เริ่มที่ ${fmt(Math.floor($('stack').value / sb / 2))} big blind`;
}
$('createForm').addEventListener('input', syncForm);
$('createForm').addEventListener('submit', e => {
  e.preventDefault();
  const name = getName();
  if (!name) return;
  const old = savedRoom();
  if (old && !confirm(`ห้อง ${old.code} ที่เปิดค้างไว้จะหายไป เปิดห้องใหม่เลยไหม`)) return;
  const v = id => +$(id).value;
  enter(newCode(), name, { cfg: { mode: e.target.elements.mode.value, stack: v('stack'), sb: v('sb'), turnSec: v('turnSec'), levelMin: v('levelMin'), ...createRules.read() } });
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
  const mine = saved.state.players.find(p => p.token === token);
  enter(saved.code, mine?.name || nameInput.value.trim() || 'เจ้าห้อง', { saved });
}

function enter(code, name, host) {
  if (typeof Peer === 'undefined') { showHome(); return openDialog(h('p', {}, 'โหลดระบบเชื่อมต่อไม่สำเร็จ เช็กอินเทอร์เน็ตแล้วรีเฟรชหน้านี้')); }
  history.replaceState(null, '', location.pathname + location.search + '#' + code);
  $('home').hidden = true; $('room').hidden = false;
  view = null; barKey = null; plan = null; autoTurn = 0; seen = { hand: 0, board: 0, board2: 0 };
  for (const id of ['seats', 'board', 'board2', 'pot', 'say', 'bar', 'bubbles']) $(id).replaceChildren();
  $('info').textContent = `ห้อง ${code}`;
  const opts = { code, token, name, onView, onStatus, onSay, onHistory };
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
  closed: 'เจ้าห้องปิดห้องแล้ว',
  kicked: 'เจ้าห้องเชิญคุณออกจากห้อง',
  replaced: 'คุณเปิดห้องนี้ในอีกแท็บหนึ่งแล้ว แท็บนี้จึงหยุดทำงาน',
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
  const auto = planned(v);
  for (const [name, wait] of soundsFor(prev, v)) if (!auto || name !== 'turn') play(name, wait);
  if (v.opts && (prev?.turnNo !== v.turnNo || prev.bankOn !== v.bankOn)) warned = Infinity;
  if (v.opts && !auto && prev?.turnNo !== v.turnNo) buzz();
  if (auto) playPlan(auto, v.turnNo);
  render();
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

function render() {
  const v = view, my = me(), offset = my?.seat ?? 0;
  const dealt = v.handNo !== seen.hand && v.street;
  if (dealt) seen = { hand: v.handNo, board: 0, board2: 0 };

  document.title = v.opts ? '● ตาคุณแล้ว · วงไพ่' : `ห้อง ${net.code} · วงไพ่`;
  drawInfo();

  // ที่นั่ง
  const nodes = [], winners = new Map((v.street === 'end' && v.result?.wins || []).map(w => [w.id, w]));
  const runs = v.street === 'end' && v.result ? v.result.runs || [v.result.wins] : [], bounty = v.street === 'end' ? v.result?.bounty : null;
  const marker = ws => { const hits = new Set(ws.flatMap(w => w.cards)); return c => hits.size && c ? (hits.has(c) ? 'hit' : 'dim') : ''; };
  const mark = marker(runs.flat());
  const canMove = v.canSeat && !(my?.inHand && v.street);
  for (let seat = 0; seat < MAX_SEATS; seat++) {
    const slot = (seat - offset + MAX_SEATS) % MAX_SEATS, p = v.players.find(x => x.seat === seat);
    if (!p) {
      nodes.push(h('button', {
        class: 'seat empty', style: pos(SEAT, slot), disabled: !canMove, 'aria-label': `ที่ว่าง ${seat + 1}`,
        onclick: () => net.do({ t: 'sit', seat }),
      }, canMove ? (my?.seat != null ? 'ว่าง' : 'นั่ง') : ''));
      continue;
    }
    const win = winners.get(p.id);
    const cls = ['seat', p === my && 'me', p.folded && 'folded', v.turn === p.id && 'turn', win && 'win', p.cards[0] && 'open',
      (!p.conn || p.sitOut || p.place > 1) && 'away'].filter(Boolean).join(' ');
    const tag = win ? '+' + amt(win.amount + (bounty?.id === p.id ? bounty.total : 0))
      : bounty?.paid[p.id] ? '−' + amt(bounty.paid[p.id])
      : p.place ? `อันดับ ${p.place}`
      : !p.conn ? 'หลุด' : p.sitOut ? 'พัก'
      : p.allIn && p.inHand ? 'All-in' : p.last;
    nodes.push(h('div', { class: cls, style: pos(SEAT, slot) },
      h('div', { class: 'hole' }, (!p.folded || p === my) && p.cards.map(c => card(c, (dealt ? 'new ' : '') + mark(c)))),
      h('div', { class: 'pw' }, h('div', { class: 'plate' },
        h('span', { class: 'nm' }, p.name), h('span', { class: 'st' }, amt(p.stack)),
        v.turn === p.id && h('span', { class: 'timer' + (v.bankOn ? ' bank' : '') }, h('i', { id: 'timer' }))),
        v.btn === seat && h('span', { class: 'dealer', title: 'ปุ่มเจ้ามือ' }, 'D')),
      tag && h('span', { class: 'tag' + (win ? ' good' : '') }, tag)));
    if (p.bet) nodes.push(h('div', { class: 'bet', style: pos(BET, slot) }, amt(p.bet)));
  }
  $('seats').replaceChildren(...nodes);

  // กลางโต๊ะ
  const row = (id, cards, m) => {
    $(id).replaceChildren(...cards.map((c, i) => card(c, (i >= seen[id] ? 'new ' : '') + m(c))));
    seen[id] = cards.length;
  };
  row('board', v.board, marker(runs[0] || []));
  row('board2', v.board2 || [], marker(runs[1] || []));
  $('table').classList.toggle('twice', !!v.board2);
  const total = v.street === 'end' ? v.result?.pot : v.pot;
  $('pot').textContent = total ? `Pot ${amt(total)}` + (v.pots.length > 1 ? ` (${v.pots.map(amt).join(' + ')})` : '') : '';
  $('say').textContent = centerText();

  drawBar();
  tickClock();
}

function centerText() {
  const v = view;
  if (v.phase === 'lobby') {
    const c = v.cfg, extra = [c.sevenTwo && `7-2 ได้คนละ ${c.sevenTwo} BB`, c.bombEvery && `Bomb pot ทุก ${c.bombEvery} มือ`, c.runTwice && 'Run it twice', c.straddle && 'Straddle'];
    return [c.mode === 'cash' ? 'Cash game' : 'Tournament', ...extra.filter(Boolean)].join('\n');
  }
  if (v.phase === 'finished') return `${v.players.find(p => p.place === 1)?.name} ชนะทัวร์นี้`;
  if (v.paused) return 'พักเกมอยู่';
  if (v.street === 'end' && v.result) {
    const { wins, runs, bounty } = v.result, line = w => player(w.id).name + (w.hand ? ` · ${w.hand}` : ' ชนะ');
    const text = runs ? runs.map((r, i) => `รอบ ${i + 1}: ` + r.map(line).join(', ')) : wins.map(line);
    if (bounty) text.push(`ชนะด้วย 7-2! ได้เพิ่ม ${amt(bounty.total)}`);
    return text.join('\n');
  }
  if (v.vote) return 'All-in!';
  if (v.bomb && v.street === 'pre') return `Bomb pot! ลงคนละ ${v.cfg.bombBB} BB`;
  if (!v.street) return 'รอผู้เล่นให้ครบ 2 คน';
  return '';
}

function drawInfo() {
  const v = view;
  $('info').replaceChildren(
    h('b', {}, `Blind ${fmt(v.sb)}/${fmt(v.bb)}`),
    h('span', { id: 'level' }, v.levelLeft != null ? '' : v.phase === 'playing' && v.bombIn ? (v.bombIn === 1 ? 'มือหน้า Bomb pot' : `Bomb pot อีก ${v.bombIn} มือ`) : `ห้อง ${net.code}`));
}

// ---------- แถบคำสั่งด้านล่าง ----------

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
    else out.push(note(my ? `มากันแล้ว ${n} คน รอเจ้าห้องกดเริ่ม` : v.players.length >= MAX_SEATS ? 'โต๊ะเต็มแล้ว คุณดูอยู่ข้างโต๊ะได้' : 'แตะที่ว่างเพื่อนั่งเล่น'));
  } else if (v.phase === 'finished') {
    out.push(h('button', { class: 'btn', onclick: scores }, 'ดูอันดับ'));
    out.push(net.isHost ? btn('เล่นอีกรอบ', { t: 'reset' }) : note('รอเจ้าห้องเริ่มรอบใหม่'));
  } else if (v.paused) {
    out.push(note('เจ้าห้องพักเกมไว้'));
    if (net.isHost) out.push(btn('เล่นต่อ', { t: 'pause', on: false }));
  } else if (!my || my.seat == null) {
    out.push(note(v.canSeat ? 'คุณดูอยู่ แตะที่ว่างเพื่อนั่งเล่น' : 'คุณดูอยู่ ทัวร์นี้เริ่มไปแล้ว รอรอบหน้า'));
  } else if (my.place > 1) out.push(note(`คุณจบอันดับ ${my.place}`));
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
    if (v.street === 'end' && my.inHand && !my.show) out.push(btn('โชว์ไพ่ให้ดู', { t: 'show' }, ''));
    else if (v.turn === my.id) out.push(note('เล่นให้ตามที่เลือกไว้'));
    else if (v.turn) {
      out.push(note(`รอ ${player(v.turn).name}`));
      if (prefs.preAct && my.inHand && !my.folded && !my.allIn && (!my.acted || owed(v, my))) out.push(planButtons(v, my));
    }
    else if (v.street && !my.inHand) out.push(note('รอมือถัดไป'));
  }
  bar.replaceChildren(h('div', { class: 'idle' }, out));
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
    const span = o.maxTo - o.minTo;
    const set = (n, from) => {
      raiseTo = Math.min(o.maxTo, Math.max(o.minTo, Math.round(n) || 0));
      word.textContent = raiseTo === o.maxTo ? 'All-in' : v.curBet ? 'Raise เป็น' : 'Bet';
      label.textContent = amt(raiseTo);
      if (from !== range) range.value = span ? Math.sqrt((raiseTo - o.minTo) / span) * 1000 : 1000;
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
    const preset = (t, n) => h('button', { class: 'btn small', onclick: () => set(n) }, t);
    if (span) rows.push(
      h('div', { class: 'presets' }, preset('ต่ำสุด', o.minTo), preset('½ pot', pot(.5)), preset('¾ pot', pot(.75)), preset('Pot', pot(1)), preset('All-in', o.maxTo)),
      h('div', { class: 'slide' }, range, num));
    set(o.minTo);
    main.append(go);
  }
  rows.push(main);
  return rows;
}

// ---------- นาฬิกาและเสียง ----------

function tickClock() {
  if (!view || !net) return;
  const t = performance.now(), bar = $('timer'), lv = $('level');
  if (bar && (!view.paused || !bar.style.width)) {
    const f = Math.max(0, Math.min(1, (view.paused ? view.turnLeft : turnEnd - t) / view.turnMs));
    bar.style.width = f * 100 + '%';
    bar.classList.toggle('low', f < .3);
  }
  // เตือนครั้งแรกตอนเหลือ 10 วิ (ถ้าเวลาต่อตายาวพอ) แล้วนับทีละวินาทีใน 5 วิสุดท้าย
  if (view.opts && !view.paused) {
    const s = Math.ceil((turnEnd - t) / 1000);
    if (s > 0 && s < warned && (s <= 5 || (s <= 10 && warned === Infinity && view.turnMs >= 20000))) {
      warned = s;
      play(s <= 5 ? 'tick' : 'warn');
    }
  }
  const bankNote = $('bankNote');
  if (bankNote) bankNote.textContent = view.bankOn && !view.paused ? ` · ใช้เวลาสำรอง ${Math.max(0, Math.ceil((turnEnd - t) / 1000))}` : '';
  if (lv && view.levelLeft != null) {
    const s = Math.max(0, Math.ceil((view.paused ? view.levelLeft : levelEnd - t) / 1000));
    lv.textContent = `อีก ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} เป็น ${fmt(view.next.sb)}/${fmt(view.next.bb)}`;
  }
}
setInterval(tickClock, 200);

// ---------- หน้าต่างย่อย ----------

const dlg = $('dlg');
function openDialog(...body) { $('dlgBody').replaceChildren(...body); if (!dlg.open) dlg.showModal(); }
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

function scores() {
  if (!view) return;
  const cash = view.cfg.mode === 'cash', chips = p => p.stack + p.total, gain = p => chips(p) - p.bought;
  const list = [...view.players].sort((a, b) => cash ? gain(b) - gain(a) : (a.place ?? 0) - (b.place ?? 0) || chips(b) - chips(a));
  const head = cash ? ['ชื่อ', 'ซื้อไป', 'มีอยู่', 'ได้เสีย'] : ['ชื่อ', 'ชิป', 'อันดับ'];
  const row = p => {
    const g = gain(p), name = p.name + (p.seat == null ? ' (ลุกแล้ว)' : '');
    return cash ? [name, fmt(p.bought), fmt(chips(p)), h('b', { class: g > 0 ? 'up' : g < 0 ? 'down' : '' }, (g > 0 ? '+' : '') + fmt(g))]
      : [name, fmt(chips(p)), p.place ? String(p.place) : 'ยังเล่นอยู่'];
  };
  openDialog(h('h2', {}, cash ? 'สรุปได้เสีย' : 'อันดับ'),
    h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, head.map(x => h('th', {}, x)))),
      h('tbody', {}, list.map(p => h('tr', {}, row(p).map(x => h('td', {}, x))))))),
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
      h('summary', {}, h('span', {}, h('b', {}, `#${g.no}`), g.bomb && ' Bomb pot', ' ', won.map(r => r.name).join(', ') || 'เสมอ', g.bounty > 0 && ' (7-2)'), mine && signed(mine.net)),
      g.board.length > 0 && h('p', {}, g.board.map(tiny)), g.board2 && h('p', {}, g.board2.map(tiny)),
      h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, ['ชื่อ', 'ไพ่', 'ลง', 'ได้เสีย'].map(x => h('th', {}, x)))),
        h('tbody', {}, [...g.rows].sort((a, b) => b.net - a.net).map(r => h('tr', {},
          h('td', {}, r.name, r.hand && h('small', {}, r.hand)), h('td', {}, r.cards ? r.cards.map(tiny) : r.folded ? 'Fold' : 'ไม่เปิด'), h('td', {}, fmt(r.put)), h('td', {}, signed(r.net))))))),
      steps.map(([s, acts]) => h('p', { class: 'steps' }, h('b', {}, s + ' '), acts.map(([, id, a, n]) => `${name(id)} ${a}${n ? ' ' + fmt(n) : ''}`).join(', '))));
  };
  openDialog(h('h2', {}, 'มือย้อนหลัง'), list.length ? h('p', { class: 'hint' }, `${list.length} มือล่าสุด ไพ่ที่ไม่ได้เปิดจะเห็นแค่ของตัวเอง`) : h('p', {}, 'ยังไม่มีมือที่เล่นจบ'),
    h('div', {}, list.map(hand)));
  dlg.scrollTop = 0;
}

// ---------- อีโมจิและข้อความสั้น ----------

const EMOJI = ['😂', '😎', '😭', '😡', '🤔', '😱', '👏', '🔥', '🐟', '💰', '🙏', '👍'];
const PHRASES = ['โชคดีนะ', 'มือสวย!', 'คิดนานจัง', 'บลัฟแน่ๆ', '7-2 แน่ๆ', 'ยอมแล้ว', 'อีกมือ!', 'ขอบคุณสำหรับชิป'];

function sayPanel() {
  const send = text => { if (text.trim()) net.do({ t: 'say', text }); dlg.close(); };
  const input = h('input', { maxlength: 40, placeholder: 'พิมพ์เอง ไม่เกิน 40 ตัว', 'aria-label': 'ข้อความ', autocomplete: 'off' });
  openDialog(h('h2', {}, 'ส่งให้ทั้งโต๊ะ'),
    h('div', { class: 'emoji' }, EMOJI.map(x => h('button', { class: 'btn', onclick: () => send(x) }, x))),
    h('div', { class: 'phrases' }, PHRASES.map(x => h('button', { class: 'btn small', onclick: () => send(x) }, x))),
    h('form', { class: 'joinrow', onsubmit: e => { e.preventDefault(); send(input.value); } }, input, h('button', { class: 'btn primary' }, 'ส่ง')));
}
$('sayBtn').addEventListener('click', sayPanel);

function onSay(id, text) {
  const p = view && player(id);
  if (!prefs.emotes || p?.seat == null) return;
  const slot = (p.seat - (me()?.seat ?? 0) + MAX_SEATS) % MAX_SEATS, big = /^\p{Extended_Pictographic}/u.test(text) && [...text].length < 4;
  const el = h('div', { class: ['bubble', big && 'big', slot === 0 ? 'mine' : slot === 5 ? '' : slot < 5 ? 'left' : 'right'].filter(Boolean).join(' '), style: pos(SEAT, slot), 'data-id': id }, text);
  $('bubbles').querySelector(`[data-id="${id}"]`)?.remove();
  $('bubbles').append(el);
  setTimeout(() => el.remove(), 4500);
  play('say');
}

function rulesDialog() {
  const v = view, cfg = { ...v.cfg, ...v.newRules }, lines = ruleLines(cfg);
  if (!net.isHost) return openDialog(h('h2', {}, 'กติกาเสริมของห้องนี้'), lines.length ? h('ul', { class: 'lines' }, lines.map(x => h('li', {}, x))) : h('p', {}, 'ไม่ได้เปิดกติกาเสริมไว้'));
  const form = rulesForm(cfg, v.cfg.mode === 'cash');
  openDialog(h('h2', {}, 'กติกาเสริมของห้องนี้'), h('p', { class: 'hint' }, 'ถ้าแก้ระหว่างเล่น จะมีผลตั้งแต่มือถัดไป'), form.el,
    h('button', { class: 'btn primary wide', onclick: () => { net.do({ t: 'rules', rules: form.read() }); dlg.close(); } }, 'บันทึก'));
}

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
  if (v && net.isHost && v.phase === 'playing' && v.cfg.mode === 'cash') add(v.bombNext ? 'ยกเลิก Bomb pot มือหน้า' : `มือหน้าเป็น Bomb pot (ลงคนละ ${v.cfg.bombBB} BB)`, () => net.do({ t: 'bomb', on: !v.bombNext }));
  if (v) add('มือย้อนหลัง', () => net.do({ t: 'history' }));
  if (v) add('กติกาเสริม', rulesDialog);
  add('ตั้งค่าเสียง หน้าจอ และธีมโต๊ะ', settings);
  if (net.isHost) {
    if (v.phase === 'playing') add(v.paused ? 'เล่นต่อ' : 'พักเกมทั้งโต๊ะ', () => net.do({ t: 'pause', on: !v.paused }));
    for (const p of v.players) if (p !== my && p.seat != null && !p.place) add(`เชิญ ${p.name} ออก`, () => { if (confirm(`เชิญ ${p.name} ออกจากโต๊ะไหม`)) net.do({ t: 'kick', id: p.id }); });
    add('ปิดห้อง', () => { if (confirm('ปิดห้องแล้วเกมจะจบทันที ปิดเลยไหม')) exit(); }, 'danger');
  } else add('ออกจากห้อง', () => {
    if (!confirm('ออกจากห้องไหม')) return;
    if (my) net.do({ t: 'leave' });
    setTimeout(exit, 300);
  }, 'danger');
  openDialog(h('h2', {}, `ห้อง ${net.code}`), h('div', { class: 'stackv' }, items));
});

function settings() {
  const change = (k, v) => {
    setPref(k, v);
    $('sayBtn').hidden = !prefs.emotes;
    if (view) { barKey = null; render(); }
  };
  const swatches = THEMES.map(([id, name]) => h('label', { class: 'swatch' },
    h('input', { type: 'radio', name: 'theme', checked: prefs.theme === id, onchange: () => change('theme', id) }),
    h('span', { class: 'mini', 'data-theme': id }, h('i'), h('b')), name));
  const switches = list => list.filter(([k]) => k !== 'vibrate' || navigator.vibrate).map(([k, label, demo]) => h('label', { class: 'switch' }, label,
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

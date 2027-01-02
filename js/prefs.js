// ค่าที่แต่ละคนตั้งเอง เก็บในเครื่องตัวเอง (ส่งให้เจ้าห้องแค่ชื่อธีม ไว้นับธีมยอดนิยม) และเสียงทั้งหมด (สังเคราะห์สด ไม่มีไฟล์เสียง)

import { setLang } from './lang.js';
import { royal, slain } from './badges.js';

const KEY = 'poker-prefs' + (new URLSearchParams(location.search).get('p') || '');

export const THEMES = [
  ['dark', 'ดำเทา'], ['leather', 'หนังหมุดทอง'], ['marble', 'หินอ่อน'], ['mat', 'เสื่อสาน'], ['casino', 'คาสิโน'], ['noir', 'ดำทอง'], ['sea', 'ทะเลใต้'], ['neon', 'นีออน'],
  ['sakura', 'ซากุระ'], ['jungle', 'ป่าฝน'], ['space', 'อวกาศ'], ['lunar', 'ตรุษจีน'], ['plain', 'เรียบ'],
];

export const GROUPS = [
  ['เสียง', [
    ['sound', 'เปิดเสียงทั้งหมด'],
    ['sTurn', 'ถึงตาคุณ', 'turn'],
    ['sSoon', 'ใกล้ถึงตา (คนก่อนหน้าคุณกำลังคิด)', 'soon'],
    ['sClock', 'เสียงนาฬิกาเดินระหว่างตาคุณ', 'tock'],
    ['sTime', 'นับถอยหลังตอนใกล้หมดเวลา', 'tick'],
    ['sAction', 'ลงชิป Fold และ Check', 'call'],
    ['sCards', 'แจกไพ่และเปิดไพ่กลาง', 'deal'],
    ['sWin', 'จบมือและเก็บ pot', 'win'],
    ['sSay', 'มีคนส่งอีโมจิหรือข้อความ', 'say'],
    ['sBlind', 'นาฬิกางาน onsite: ใกล้ขึ้น blind และตอนขึ้น', 'blindup'],
    ['vibrate', 'สั่นเมื่อถึงตา'],
  ]],
  ['หน้าจอ', [
    ['tall', 'โต๊ะแนวตั้ง'],
    ['showBB', 'แสดงชิปเป็น big blind (BB)'],
    ['fourColor', 'ไพ่ 4 สี (♦ น้ำเงิน ♣ เขียว)'],
    ['handName', 'บอกชื่อมือที่คุณมี'],
    ['odds', 'บอกโอกาสชนะ (%) ตอน all-in เปิดไพ่'],
    ['preAct', 'ปุ่มเลือกล่วงหน้าก่อนถึงตา'],
    ['emotes', 'อีโมจิและข้อความบนโต๊ะ'],
    ['ghosts', 'ผีลอยข้างโต๊ะของคนที่ตกรอบ'],
    ['anim', 'ไพ่และชิปเคลื่อนไหว'],
  ]],
];

export const DIGITS = [['ปกติ', 1], ['ใหญ่', 1.2], ['ใหญ่มาก', 1.42]]; // ขนาดตัวเลข ตัวคูณตรงกับ --z ใน style.css

const DEFAULTS = {
  look: 2, lang: 'th', digits: 0, theme: 'dark', volume: 70, sound: true, sTurn: true, sSoon: true, sClock: true, sTime: true, sAction: true, sCards: true, sWin: true, sSay: true, sBlind: true,
  vibrate: true, tall: false, showBB: false, fourColor: true, handName: true, odds: true, preAct: true, emotes: true, ghosts: true, anim: true,
};

function load() {
  try {
    const old = localStorage.getItem('poker-muted') === '1' ? { sound: false } : {};
    const got = { ...old, ...JSON.parse(localStorage.getItem(KEY) || '{}') }, out = { ...DEFAULTS };
    for (const k in DEFAULTS) if (typeof got[k] === typeof DEFAULTS[k]) out[k] = got[k];
    if (got.look !== 2 && got.theme === 'mat') out.theme = DEFAULTS.theme; // ค่าเดิมก่อนเปลี่ยนธีมเริ่มต้น ไม่ได้แปลว่าเลือกเอง
    out.look = 2;
    if (!THEMES.some(t => t[0] === out.theme)) out.theme = DEFAULTS.theme;
    if (!DIGITS[out.digits]) out.digits = 0;
    if (out.lang !== 'en') out.lang = 'th';
    return out;
  } catch { return { ...DEFAULTS }; }
}

export const prefs = load();
setLang(prefs.lang); // ก่อนไฟล์อื่นเริ่มสร้างหน้าแรก

// จอกว้างใช้โต๊ะแนวนอน ยกเว้นเลือกแนวตั้งเอง จอเตี้ย (มือถือแนวนอน) โต๊ะแนวตั้งไม่พอที่ จึงไม่มีให้เลือก
const WIDE = matchMedia('(min-width: 560px) and (min-aspect-ratio: 1/1)'), HIGH = matchMedia('(min-height: 600px)');
export const canTall = () => WIDE.matches && HIGH.matches;
for (const m of [WIDE, HIGH]) m.addEventListener('change', () => applyPrefs());

export function applyPrefs() {
  setLang(prefs.lang);
  const r = document.documentElement;
  r.dataset.theme = prefs.theme;
  r.dataset.digits = prefs.digits;
  r.classList.toggle('wide', WIDE.matches && !(prefs.tall && HIGH.matches));
  r.classList.toggle('two-color', !prefs.fourColor);
  r.classList.toggle('no-anim', !prefs.anim);
  const meta = document.querySelector('meta[name=theme-color]');
  if (meta) meta.content = getComputedStyle(r).getPropertyValue('--mat').trim();
}

export function setPref(k, v) {
  prefs[k] = v;
  try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch { /* โหมดส่วนตัว */ }
  applyPrefs();
}

// ---------- เสียง ----------

let ctx, noiseBuf;
// เบราว์เซอร์ยอมให้มีเสียงหลังผู้ใช้แตะหน้าจอแล้วเท่านั้น (iOS นับตอนปล่อยนิ้ว)
function unlock() {
  ctx ??= new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state !== 'running') ctx.resume().catch(() => {});
}
for (const ev of ['pointerdown', 'pointerup', 'click', 'keydown']) addEventListener(ev, unlock, { passive: true, capture: true });

function out(at, dur, peak) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(peak * prefs.volume / 100 + 0.0001, at + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  g.connect(ctx.destination);
  return g;
}
function tone(delay, freq, dur, peak = .25, type = 'sine', to = freq) {
  const at = ctx.currentTime + delay, o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(freq, at);
  o.frequency.exponentialRampToValueAtTime(to, at + dur);
  o.connect(out(at, dur, peak)); o.start(at); o.stop(at + dur);
}
function noise(delay, freq, dur, peak = .3, q = 1) {
  if (!noiseBuf) {
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate / 2, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const at = ctx.currentTime + delay, s = ctx.createBufferSource(), f = ctx.createBiquadFilter();
  s.buffer = noiseBuf; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
  s.connect(f).connect(out(at, dur, peak)); s.start(at); s.stop(at + dur);
}
// ชิปกระทบกัน: เสียงแหลมสั้นสองโน้ตทับกับเสียงกระแทกทุ้ม
const chip = (d, p = .5) => { const f = 2500 + Math.random() * 700; tone(d, f, .07, p * .55, 'triangle'); tone(d, f * 1.52, .045, p * .3); noise(d, 4600, .04, p, 2); noise(d, 900, .03, p * .5); };
const rake = d => { noise(d, 1900, .5, .35, .5); for (let i = 0; i < 11; i++) chip(d + .04 + i * .042 + Math.random() * .015, .28 + i * .025); }; // กวาด pot เข้าตัว
const swish = d => noise(d, 2600, .11, .4, .7);
const knock = d => { tone(d, 190, .09, .6, 'sine', 90); noise(d, 700, .03, .3); };

// King Slayer กับ Royal Kill: เสียงพากย์กับเสียงกระแทกผสมไว้เป็นไฟล์เดียว โหลดเมื่อมีแชมป์นั่งที่โต๊ะเท่านั้น
export const KING_HIT = .9, KING_SAY = [1.2, 1.75]; // วินาทีในไฟล์ที่มงกุฎโดนฟาด และที่พูด KING กับ SLAYER
export const ROYAL_HIT = .7, ROYAL_SAY = [1, 1.62]; // มงกุฎหล่นทับ และที่พูด ROYAL กับ KILL
const clips = {};
export function loadClips() {
  if (ctx?.state !== 'running' || !prefs.sound) return;
  for (const name of ['king', 'royal']) if (!clips[name]) {
    clips[name] = {};
    fetch(`sound/${name}.mp3`).then(r => r.ok ? r.arrayBuffer() : Promise.reject()).then(x => ctx.decodeAudioData(x)).then(x => { clips[name] = x; }).catch(() => { clips[name] = null; });
  }
}
function clip(name) { // ไฟล์ยังไม่มาก็ใช้เสียง KO
  if (!clips[name]?.duration) return SOUNDS.ko();
  const s = ctx.createBufferSource(), g = ctx.createGain();
  s.buffer = clips[name]; g.gain.value = prefs.volume / 100; s.connect(g).connect(ctx.destination); s.start(ctx.currentTime);
}
const SOUNDS = {
  turn: () => { tone(0, 660, .22, .35, 'triangle'); tone(.13, 880, .3, .35, 'triangle'); },
  soon: () => tone(0, 523, .16, .16, 'triangle'),
  warn: () => { tone(0, 988, .12, .3, 'triangle'); tone(.16, 988, .12, .3, 'triangle'); },
  tock: () => { tone(0, 1250, .03, .14, 'triangle', 900); noise(0, 2400, .02, .16, 2); },
  tick: () => { tone(0, 1175, .1, .4, 'square', 1100); tone(0, 587, .1, .3, 'triangle'); },
  fold: () => noise(0, 1300, .16, .35, .6),
  check: () => { knock(0); knock(.12); },
  blind: () => { chip(0, .4); chip(.09, .35); },
  call: () => { chip(0); chip(.07); chip(.13, .4); },
  raise: () => [0, .06, .12, .17, .22].forEach((d, i) => chip(d, .42 + i * .04)),
  allin: () => { for (let i = 0; i < 9; i++) chip(i * .045, .5); tone(.1, 330, .4, .22, 'sawtooth', 660); },
  deal: () => { swish(0); swish(.12); },
  card: () => swish(0),
  win: () => { rake(0); [523, 659, 784, 1047].forEach((f, i) => tone(.45 + i * .09, f, .32, .28, 'triangle')); },
  bounty: () => [784, 988, 1175, 1568, 1175, 1568].forEach((f, i) => tone(i * .08, f, .26, .28, 'triangle')),
  ko: () => { tone(0, 220, .35, .5, 'square', 60); noise(0, 500, .25, .5); tone(.18, 880, .25, .2, 'triangle', 440); },
  king: () => clip('king'), royal: () => clip('royal'),
  champ: () => [[0, 523], [.14, 523], [.28, 523], [.42, 698], [.7, 587], [.84, 698], [1, 880]].forEach(([d, f]) => { tone(d, f, .4, .28, 'triangle'); tone(d, f / 2, .4, .16, 'sawtooth'); }),
  // เหรียญ add-on: สามโน้ตไล่ขึ้นแบบเกมตู้ แต่งเองไม่ได้ยกมาจากเกมไหน ปิดท้ายด้วยเหรียญตกกระทบ
  coin: () => { tone(0, 1047, .07, .15, 'square'); tone(.06, 1568, .07, .15, 'square'); tone(.12, 2093, .4, .15, 'square'); tone(.12, 4186, .3, .08); chip(.62, .3); },
  say: () => { tone(0, 620, .07, .18, 'sine', 900); tone(.07, 900, .09, .16); },
  end: () => rake(0),
  closing: () => [0, .7].forEach(d => { tone(d, 1319, .4, .32, 'triangle'); tone(d + .24, 988, .5, .32, 'triangle'); }), // กริ่งเตือนก่อนปิด rebuy
  // นาฬิกางาน onsite ต้องได้ยินทั้งห้อง: ก่อนขึ้นเป็นกริ่งติ๊งต่องสองครั้ง ตอนขึ้นเป็นแตรไล่ขึ้น
  blindsoon: () => [0, .9].forEach(d => { tone(d, 1319, .5, .5, 'triangle'); tone(d + .28, 988, .7, .5, 'triangle'); }),
  blindup: () => [[0, 392, .2], [.2, 523, .2], [.4, 659, .2], [.6, 784, .9]].forEach(([d, f, l]) => { tone(d, f, l + .12, .42, 'sawtooth'); tone(d, f * 2, l + .12, .3, 'triangle'); tone(d, f / 2, l + .12, .3, 'square'); }),
};
export const audioOn = () => ctx?.state === 'running';
const SWITCH = { turn: 'sTurn', soon: 'sSoon', warn: 'sTime', tock: 'sClock', tick: 'sTime', closing: 'sTime', deal: 'sCards', card: 'sCards', win: 'sWin', end: 'sWin', bounty: 'sWin', ko: 'sWin', king: 'sWin', royal: 'sWin', champ: 'sWin', say: 'sSay', blindsoon: 'sBlind', blindup: 'sBlind' };

export function play(name, delay = 0) {
  if (!SOUNDS[name] || !prefs.sound || !prefs[SWITCH[name] || 'sAction'] || ctx?.state !== 'running') return false;
  if (delay) setTimeout(() => SOUNDS[name](), delay); else SOUNDS[name]();
  return true;
}

export function buzz() { if (prefs.vibrate && navigator.userActivation?.hasBeenActive !== false) navigator.vibrate?.(120); }

// จบมือแล้วรอกี่ ms ก่อนกองกลางวิ่งไปหาคนชนะ: เปิดไพ่ต้องให้ดูไพ่ก่อน ไม่ได้เปิดรอแค่ชิปรอบสุดท้ายเข้ากอง
export const awardAt = v => v.result?.showdown ? 1000 : 480;

const ACTION = { Fold: 'fold', Check: 'check', Call: 'call', Bet: 'raise', Raise: 'raise', 'All-in': 'allin' };

// ใครเพิ่งซื้อ add-on ระหว่างภาพก่อนกับภาพนี้ เหรียญของแต่ละคนห่างกัน COIN_GAP ms
export const COIN_GAP = 220;
export const addonBuys = (a, b) => !a || b.phase !== 'playing' ? [] : b.players.filter(p => p.addon && a.players.some(q => q.id === p.id && !q.addon));

// เทียบภาพโต๊ะก่อน/หลัง แล้วบอกว่าเกิดอะไรขึ้นบ้าง: [ชื่อเสียง, หน่วงเวลา ms]
export function soundsFor(a, b) {
  const list = [];
  if (a?.phase === 'playing' && b.phase === 'finished') return [['champ', 0]];
  if (!a || b.phase !== 'playing') return list;
  if (b.result?.out && b.street === 'end' && a.street !== 'end') list.push([slain(b) ? 'king' : royal(b) ? 'royal' : 'ko', awardAt(b) + 1700]);
  if ((b.canRebuy && !a.canRebuy) || (b.canAddon && !a.canAddon) || (b.deal?.mine === null && !a.deal) || (a.rest && !b.rest) || (a.queue?.pos && !b.queue.pos && b.players.some(p => p.id === b.me && p.seat != null))) list.push(['turn', 400]);
  addonBuys(a, b).forEach((_, i) => list.push(['coin', i * COIN_GAP]));
  if (b.street && a.handNo !== b.handNo) list.push(['deal', 0], ['blind', 320]);
  else for (const p of b.players) {
    const q = a.players.find(x => x.id === p.id);
    if (p.inHand && q && ACTION[p.last] && (p.last !== q.last || p.bet > q.bet)) list.push([ACTION[p.last], 0]);
  }
  const dealt = a.handNo === b.handNo ? b.board.length - a.board.length : 0;
  for (let i = 0; i < dealt; i++) list.push(['card', (dealt > 1 ? 420 : 330) + i * 110]); // ตรงกับตอนไพ่พลิกหงาย
  if (b.board2 && b.board2.length > (a.board2 || b.board2).length) list.push(['card', 0]);
  if (b.vote && !a.vote && b.players.some(p => p.id === b.me && p.inHand && !p.folded)) list.push(['turn', 200]);
  if (b.street === 'end' && a.street !== 'end') list.push([b.result?.bounty ? 'bounty' : b.result?.wins.some(w => w.id === b.me) ? 'win' : 'end', awardAt(b)]);

  if (b.turn && b.turnNo !== a.turnNo) {
    if (b.turn === b.me) list.push(['turn', list.length ? 180 : 0]);
    else if (nextToAct(b)) list.push(['soon', list.length ? 220 : 0]);
  }
  return list;
}

// เราเป็นคนถัดไปหรือเปล่า (เหลือสองคนไม่เตือน เพราะสลับกันเล่นอยู่แล้ว)
function nextToAct(v) {
  const live = v.players.filter(p => p.inHand && !p.folded && !p.allIn).sort((x, y) => x.seat - y.seat);
  const i = live.findIndex(p => p.id === v.turn), n = live[(i + 1) % live.length];
  if (i < 0 || live.length < 3 || n.id !== v.me) return false;
  return n.bet < v.curBet || !n.acted;
}

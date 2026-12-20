// ค่าที่แต่ละคนตั้งเอง เก็บในเครื่องตัวเอง ไม่ส่งให้ใคร และเสียงทั้งหมด (สังเคราะห์สด ไม่มีไฟล์เสียง)

const KEY = 'poker-prefs' + (new URLSearchParams(location.search).get('p') || '');

export const THEMES = [
  ['dark', 'ดำเทา'], ['mat', 'เสื่อสาน'], ['casino', 'คาสิโน'], ['noir', 'ดำทอง'], ['sea', 'ทะเลใต้'], ['neon', 'นีออน'],
  ['sakura', 'ซากุระ'], ['jungle', 'ป่าฝน'], ['space', 'อวกาศ'], ['lunar', 'ตรุษจีน'], ['plain', 'เรียบ'],
];

export const GROUPS = [
  ['เสียง', [
    ['sound', 'เปิดเสียงทั้งหมด'],
    ['sTurn', 'ถึงตาคุณ', 'turn'],
    ['sSoon', 'ใกล้ถึงตา (คนก่อนหน้าคุณกำลังคิด)', 'soon'],
    ['sTime', 'ใกล้หมดเวลาคิด', 'tick'],
    ['sAction', 'Fold, Check, Call, Raise, All-in', 'call'],
    ['sCards', 'แจกไพ่และเปิดไพ่กลาง', 'deal'],
    ['sWin', 'จบมือ', 'win'],
    ['sSay', 'มีคนส่งอีโมจิหรือข้อความ', 'say'],
    ['vibrate', 'สั่นเมื่อถึงตา'],
  ]],
  ['หน้าจอ', [
    ['tall', 'โต๊ะแนวตั้ง'],
    ['showBB', 'แสดงชิปเป็น big blind (BB)'],
    ['fourColor', 'ไพ่ 4 สี (♦ น้ำเงิน ♣ เขียว)'],
    ['handName', 'บอกชื่อมือที่คุณมี'],
    ['preAct', 'ปุ่มเลือกล่วงหน้าก่อนถึงตา'],
    ['emotes', 'อีโมจิและข้อความบนโต๊ะ'],
    ['anim', 'ไพ่เคลื่อนไหว'],
  ]],
];

const DEFAULTS = {
  look: 2, theme: 'dark', volume: 70, sound: true, sTurn: true, sSoon: true, sTime: true, sAction: true, sCards: true, sWin: true, sSay: true,
  vibrate: true, tall: false, showBB: false, fourColor: true, handName: true, preAct: true, emotes: true, anim: true,
};

function load() {
  try {
    const old = localStorage.getItem('poker-muted') === '1' ? { sound: false } : {};
    const got = { ...old, ...JSON.parse(localStorage.getItem(KEY) || '{}') }, out = { ...DEFAULTS };
    for (const k in DEFAULTS) if (typeof got[k] === typeof DEFAULTS[k]) out[k] = got[k];
    if (got.look !== 2 && got.theme === 'mat') out.theme = DEFAULTS.theme; // ค่าเดิมก่อนเปลี่ยนธีมเริ่มต้น ไม่ได้แปลว่าเลือกเอง
    out.look = 2;
    if (!THEMES.some(t => t[0] === out.theme)) out.theme = DEFAULTS.theme;
    return out;
  } catch { return { ...DEFAULTS }; }
}

export const prefs = load();

// จอกว้างใช้โต๊ะแนวนอน ยกเว้นเลือกแนวตั้งเอง จอเตี้ย (มือถือแนวนอน) โต๊ะแนวตั้งไม่พอที่ จึงไม่มีให้เลือก
const WIDE = matchMedia('(min-width: 560px) and (min-aspect-ratio: 1/1)'), HIGH = matchMedia('(min-height: 600px)');
export const canTall = () => WIDE.matches && HIGH.matches;
for (const m of [WIDE, HIGH]) m.addEventListener('change', () => applyPrefs());

export function applyPrefs() {
  const r = document.documentElement;
  r.dataset.theme = prefs.theme;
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
const chip = (d, p = .3) => { tone(d, 3100 + Math.random() * 500, .05, p * .5, 'triangle'); noise(d, 5200, .035, p, 3); };
const swish = d => noise(d, 2600, .11, .4, .7);
const knock = d => { tone(d, 190, .09, .6, 'sine', 90); noise(d, 700, .03, .3); };

const SOUNDS = {
  turn: () => { tone(0, 660, .22, .35, 'triangle'); tone(.13, 880, .3, .35, 'triangle'); },
  soon: () => tone(0, 523, .16, .16, 'triangle'),
  warn: () => { tone(0, 988, .12, .3, 'triangle'); tone(.16, 988, .12, .3, 'triangle'); },
  tick: () => tone(0, 1175, .07, .3, 'square', 1100),
  fold: () => noise(0, 1300, .16, .35, .6),
  check: () => { knock(0); knock(.12); },
  call: () => { chip(0); chip(.07); },
  raise: () => [0, .06, .12, .17].forEach((d, i) => chip(d, .25 + i * .04)),
  allin: () => { for (let i = 0; i < 9; i++) chip(i * .045, .35); tone(.1, 330, .4, .22, 'sawtooth', 660); },
  deal: () => { swish(0); swish(.12); },
  card: () => swish(0),
  win: () => [523, 659, 784, 1047].forEach((f, i) => tone(i * .09, f, .32, .28, 'triangle')),
  bounty: () => [784, 988, 1175, 1568, 1175, 1568].forEach((f, i) => tone(i * .08, f, .26, .28, 'triangle')),
  ko: () => { tone(0, 220, .35, .5, 'square', 60); noise(0, 500, .25, .5); tone(.18, 880, .25, .2, 'triangle', 440); },
  champ: () => [[0, 523], [.14, 523], [.28, 523], [.42, 698], [.7, 587], [.84, 698], [1, 880]].forEach(([d, f]) => { tone(d, f, .4, .28, 'triangle'); tone(d, f / 2, .4, .16, 'sawtooth'); }),
  say: () => { tone(0, 620, .07, .18, 'sine', 900); tone(.07, 900, .09, .16); },
  end: () => { for (let i = 0; i < 5; i++) chip(i * .05, .22); },
};
const SWITCH = { turn: 'sTurn', soon: 'sSoon', warn: 'sTime', tick: 'sTime', deal: 'sCards', card: 'sCards', win: 'sWin', end: 'sWin', bounty: 'sWin', ko: 'sWin', champ: 'sWin', say: 'sSay' };

export function play(name, delay = 0) {
  if (!SOUNDS[name] || !prefs.sound || !prefs[SWITCH[name] || 'sAction'] || ctx?.state !== 'running') return false;
  if (delay) setTimeout(() => SOUNDS[name](), delay); else SOUNDS[name]();
  return true;
}

export function buzz() { if (prefs.vibrate && navigator.userActivation?.hasBeenActive !== false) navigator.vibrate?.(120); }

const ACTION = { Fold: 'fold', Check: 'check', Call: 'call', Bet: 'raise', Raise: 'raise', 'All-in': 'allin' };

// เทียบภาพโต๊ะก่อน/หลัง แล้วบอกว่าเกิดอะไรขึ้นบ้าง: [ชื่อเสียง, หน่วงเวลา ms]
export function soundsFor(a, b) {
  const list = [];
  if (a?.phase === 'playing' && b.phase === 'finished') return [['champ', 0]];
  if (!a || b.phase !== 'playing') return list;
  if (b.result?.out && b.street === 'end' && a.street !== 'end') list.push(['ko', 1300]);
  if ((b.canRebuy && !a.canRebuy) || (b.canAddon && !a.canAddon) || (b.deal?.mine === null && !a.deal) || (a.rest && !b.rest) || (a.queue?.pos && !b.queue.pos && b.players.some(p => p.id === b.me && p.seat != null))) list.push(['turn', 400]);
  if (b.street && a.handNo !== b.handNo) list.push(['deal', 0]);
  else for (const p of b.players) {
    const q = a.players.find(x => x.id === p.id);
    if (p.inHand && q && ACTION[p.last] && (p.last !== q.last || p.bet > q.bet)) list.push([ACTION[p.last], 0]);
  }
  const dealt = a.handNo === b.handNo ? b.board.length - a.board.length : 0;
  for (let i = 0; i < dealt; i++) list.push(['card', i * 90]);
  if (b.board2 && b.board2.length > (a.board2 || b.board2).length) list.push(['card', 0]);
  if (b.vote && !a.vote && b.players.some(p => p.id === b.me && p.inHand && !p.folded)) list.push(['turn', 200]);
  if (b.street === 'end' && a.street !== 'end') list.push([b.result?.bounty ? 'bounty' : b.result?.wins.some(w => w.id === b.me) ? 'win' : 'end', 250]);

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

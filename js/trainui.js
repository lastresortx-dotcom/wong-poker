// หน้าจอโหมดฝึก: แท็บ "ฝึก" ในหน้าแรก โจทย์กับคำตอบมาจาก train.js เล่นคนเดียวในเครื่อง ไม่ใช้ฐานข้อมูล (นอกจากนับว่าวันนี้มีคนใช้)
import { locale, tr } from './lang.js';
import * as cloud from './cloud.js';
import { HANDS, EDGE, JAM, OPENOPT, ODDS, percent, verdict, jamTable, jamSpot, openSpot, oddsSpot, outsOf, shortcut, addScore, blankScore, whereOf, weak } from './train.js';
import { RIVER, riverJob } from './river.js';
import { CHECK, PLAN, dailyAdd, dailySpot, dailyResult, dailyState, dayOf, monthBefore, monthBoard, monthOf, BOARD, grid as squares } from './daily.js';

const SET_KEY = 'poker-train-set', SCORE_KEY = 'poker-train-score', DAILY_KEY = 'poker-daily', SENT_KEY = 'poker-daily-sent';
const load = k => { try { return JSON.parse(localStorage.getItem(k)) || {}; } catch { return {}; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* โหมดส่วนตัว */ } };
const num = n => (Math.round(n * 100) / 100).toLocaleString('en-US');
const about = n => Math.max(.1, Math.abs(n)).toFixed(1); // ตารางคลาดได้ราว 0.1 BB จึงบอกแค่ทศนิยมเดียว

const DRILLS = {
  jam: ['All-in หรือ Fold', 'ชิปเหลือน้อย ควรลงหมดหรือทิ้ง รู้ทันทีว่าเสียไปกี่ BB', JAM],
  odds: ['อ่าน odds', 'ทายโอกาสชนะ นับ outs และดูว่า call คุ้มไหม', ODDS],
  open: ['เปิดไพ่ก่อน flop', 'ชิปลึก ยังไม่มีใครเข้า ตำแหน่งไหน raise มืออะไรได้บ้าง', OPENOPT],
  river: ['River 2 คน', 'ไพ่กลางครบ 5 ใบ เหลือคุณกับคู่แข่ง ควร check, bet, call หรือ fold', RIVER],
};
// ตัวเลือกของแต่ละแบบฝึก [ชื่อ, key, [[ค่า, ข้อความ]]]
const CHOICES = {
  jam: () => [
    [tr`ผู้เล่นบนโต๊ะ`, 'seats', [[9, '9'], [6, '6'], [3, '3'], [2, '2']]],
    [tr`ชิปของทุกคน (BB)`, 'stack', [['any', tr`คละกัน`], ['low', '5-6'], ['mid', '7-9'], ['high', '10-12']]],
    [tr`Ante รวมทั้งโต๊ะ 1 BB`, 'ante', [[true, tr`มี`], [false, tr`ไม่มี`]]],
    [tr`โจทย์`, 'kind', [['both', tr`คละกัน`], ['push', tr`ยังไม่มีใครเข้า`], ['call', tr`มีคน all-in มา`]]],
  ],
  odds: () => [[tr`โจทย์`, 'kind', [['both', tr`คละกัน`], ['chance', tr`โอกาสชนะ`], ['outs', tr`นับ outs`], ['price', tr`Call หรือ fold`]]]],
  open: () => [
    [tr`ผู้เล่นบนโต๊ะ`, 'seats', [[9, '9'], [6, '6']]],
    [tr`เกม`, 'game', [['tour', tr`ทัวร์ 40 BB มี ante`], ['cash', tr`Cash 100 BB`]]],
  ],
  river: () => [
    [tr`โจทย์`, 'kind', [['both', tr`คละกัน`], ['act', 'Bet/check'], ['face', tr`โดน bet`]]],
    [tr`เกม`, 'game', [['tour', tr`ทัวร์ 40 BB มี ante`], ['cash', tr`Cash 100 BB`]]],
  ],
};

export function trainUI({ h, card, tiny, openDialog, closeDialog }) {
  const seat = 'BroadcastChannel' in window ? new BroadcastChannel('poker-seat') : null;
  let root = null, drill = null, spot = null, done = null, table = null, blocked = false, pushed = false, picked = null, cook = null, side = 'mine';
  let quiz = null, dayRiver = null; // quiz = Daily Quiz ที่เปิดอยู่ { s: คำตอบที่จำไว้, at: ข้อที่โชว์, look: ย้อนดูข้อเก่า, end: อยู่หน้าผล }
  const all = load(SET_KEY), scores = load(SCORE_KEY);
  // ค่าที่เก็บไว้อาจมาจากเวอร์ชันก่อน เอาเฉพาะตัวเลือกที่ยังมี
  const setOf = d => Object.fromEntries(CHOICES[d]().map(([, k, list]) => [k, list.some(([v]) => v === all[d]?.[k]) ? all[d][k] : DRILLS[d][2][k]]));
  const btn = (text, onclick, cls = '') => h('button', { type: 'button', class: 'btn ' + cls, onclick }, text);

  // ---------- เลือกแบบฝึก ----------

  const scoreLine = d => { const s = scores[d]; return s?.n ? tr`ทำไป ${s.n} ข้อ ถูก ${Math.round(s.ok / s.n * 100)}%` : tr`ยังไม่เคยทำ`; };
  function menu() {
    root.replaceChildren(h('div', { class: 'stackv trainmenu' },
      h('p', { class: 'lead' }, tr`ฝึกคนเดียวเมื่อไรก็ได้ ไม่ต้องเปิดห้อง`),
      dailyCard(),
      cloud.enabled && btn(tr`ตารางคะแนน Daily Quiz`, () => openDialog(boardBox()), 'wide'),
      Object.entries(DRILLS).map(([d, [title, about]]) => h('button', { type: 'button', class: 'btn drillbtn', onclick: () => start(d) }, h('b', {}, tr(title)), h('span', {}, tr(about)), h('small', {}, scoreLine(d)))),
      h('a', { class: 'btn drillbtn', href: 'level/' }, h('b', {}, tr`แบบประเมินระดับ`), h('span', {}, tr`20 ข้อ ราว 8 นาที รู้ว่าอยู่ระดับไหนใน 5 ระดับ`)),
      btn(tr`ผลของฉัน`, results, 'wide'),
      h('p', { class: 'hint' }, tr`ผลเก็บในเครื่องนี้เครื่องเดียว`)));
  }

  async function start(d, day = null) {
    drill = d; quiz = day; spot = done = picked = null;
    if (!pushed) { history.pushState({ train: 1 }, ''); pushed = true; }
    document.getElementById('home').classList.add('training');
    scrollTo(0, 0);
    if (d === 'jam' && !table) {
      const gone = () => drill !== d || quiz !== day;
      root.replaceChildren(h('p', { class: 'hint' }, tr`กำลังโหลดตาราง`));
      try { table = jamTable((await import('./jam.js')).default); } catch { if (gone()) return; return root.replaceChildren(top(), h('p', { class: 'error' }, tr`โหลดตารางไม่สำเร็จ เช็กอินเทอร์เน็ตแล้วลองใหม่`), btn(tr`ลองใหม่`, () => start(d, day), 'primary')); }
      if (gone()) return;
    }
    next();
  }
  function leave() {
    drill = quiz = null; blocked = false;
    clearTimeout(cook?.timer); cook = null;
    document.getElementById('home').classList.remove('training');
    if (root) { menu(); scrollTo(0, 0); }
  }
  const back = () => { if (pushed) history.back(); else leave(); };
  addEventListener('popstate', () => { if (!pushed) return; pushed = false; if (drill) { closeDialog(); leave(); } });

  // กำลังนั่งเล่นอยู่ในอีกแท็บของเครื่องนี้: ไม่ให้เปิดตารางดูระหว่างเล่น
  seat?.addEventListener('message', e => { if (e.data === 'here' && drill) { blocked = true; draw(); } });

  // โจทย์ river คำนวณสด: ทำข้อต่อไปรอไว้ทีละนิดระหว่างที่ยังคิดข้อนี้อยู่ หน้าจอไม่ค้าง
  function bake(key, make) {
    if (cook?.key === key) return cook;
    clearTimeout(cook?.timer);
    const c = cook = { key, spot: null, then: null }, job = make(), go = () => {
      const end = performance.now() + (c.then ? 24 : 8); // มีคนรออยู่ รีบหน่อย
      while (performance.now() < end) {
        const r = job.next();
        if (r.done) { c.spot = r.value; return c.then?.(); }
      }
      c.timer = setTimeout(go);
    };
    c.timer = setTimeout(go, 60);
    return c;
  }
  const mix = o => bake(JSON.stringify(o), () => riverJob(o));
  function nextRiver(o) {
    const c = mix(o), serve = () => { cook = null; spot = c.spot; side = 'mine'; draw(); mix(o); };
    done = picked = null;
    seat?.postMessage('who');
    if (c.spot) return serve();
    c.then = serve;
    root.replaceChildren(top(), h('p', { class: 'hint' }, tr`กำลังคิดโจทย์`));
  }

  function next() {
    if (quiz) return nextDaily();
    const o = setOf(drill);
    if (drill === 'river') return nextRiver(o);
    spot = drill === 'jam' ? jamSpot(table, o) : drill === 'open' ? openSpot(o) : oddsSpot(o);
    done = picked = null;
    seat?.postMessage('who');
    draw();
  }
  function answer(a) {
    if (done) return;
    const r = CHECK[drill](spot, a);
    if (quiz && !keep(a, r)) return next();
    cloud.used(quiz ? 'quiz' : 'train');
    done = { ...r, at: Date.now() };
    if (!quiz) { scores[drill] = addScore(scores[drill], whereOf(spot), r); save(SCORE_KEY, scores); }
    draw();
    root.querySelector('.trainacts .next')?.focus({ preventScroll: true });
  }

  // ---------- Daily Quiz ----------

  const today = () => dailyState(load(DAILY_KEY), dayOf(Date.now()));
  const dayText = day => new Date(day).toLocaleDateString(locale(), { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const right = s => s.ok.reduce((t, x) => t + x, 0);
  const marks = (s, at = -1) => h('span', { class: 'daymarks', 'aria-hidden': 'true' }, PLAN.map((_, i) => h('i', { class: s.ok[i] == null ? i === at ? 'now' : '' : s.ok[i] ? 'ok' : 'no' })));
  function dailyCard() {
    const s = today(), n = s.a.length, full = n === PLAN.length;
    return h('button', { type: 'button', class: 'btn drillbtn daily' + (full ? '' : ' primary'), onclick: () => daily() }, h('b', {}, 'Daily Quiz'),
      h('span', {}, tr`${PLAN.length} ข้อ ทุกคนได้ชุดเดียวกัน ทำได้วันละครั้ง แล้วเทียบกับเพื่อน`), n > 0 && marks(s),
      h('small', {}, [dayText(s.day), full ? tr`ถูก ${right(s)}/${n}` : n ? tr`ทำต่อข้อ ${n + 1}` : tr`ยังไม่ได้ทำ`, s.run > 1 && tr`ทำครบติดกัน ${s.run} วัน`].filter(Boolean).join(' · ')));
  }
  function daily() { start('jam', { s: today(), at: 0, look: false, end: false }); } // โหลดตาราง all-in ไว้ก่อนเสมอ
  // จำคำตอบ คืน false ถ้าอีกแท็บทำข้อนี้ไปแล้ว
  function keep(a, r) {
    const kept = dailyState(load(DAILY_KEY), quiz.s.day);
    if (kept.a.length > quiz.s.a.length) { quiz.s = kept; return false; }
    save(DAILY_KEY, quiz.s = dailyAdd(quiz.s, a, r.result !== 'wrong'));
    return true;
  }
  function nextDaily() {
    const at = quiz.s.a.length;
    if (at < PLAN.length) serveDaily(at); else dayEnd();
    if (quiz.s.a[PLAN.length - 1] == null && dayRiver?.day !== quiz.s.day) bakeDaily(); // ข้อ river คิดรอไว้ตั้งแต่ข้อแรก
  }
  function bakeDaily() {
    const { day } = quiz.s, i = PLAN.length - 1, c = bake('daily ' + day, () => dailySpot(day, i));
    if (c.spot) dayRiver = { day, spot: c.spot };
    return c;
  }
  function serveDaily(at, look = false) {
    const q = quiz, { day, a } = q.s;
    Object.assign(q, { at, look, end: false });
    drill = PLAN[at]; spot = done = picked = null; side = 'mine';
    seat?.postMessage('who');
    const serve = x => {
      if (quiz !== q || q.at !== at || q.end) return;
      spot = x;
      if (look) done = { ...CHECK[drill](spot, a[at]), at: 0 };
      draw(); scrollTo(0, 0);
    };
    if (drill !== 'river') return serve(dailySpot(day, at, table));
    if (dayRiver?.day !== day) {
      const c = bakeDaily();
      if (!c.spot) { c.then = () => { dayRiver = { day, spot: c.spot }; serve(c.spot); }; return root.replaceChildren(top(), h('p', { class: 'hint' }, tr`กำลังคิดโจทย์`)); }
    }
    serve(dayRiver.spot);
  }
  function dayEnd() {
    const { s } = quiz, n = right(s), url = location.origin + location.pathname + '#daily';
    Object.assign(quiz, { end: true, look: false });
    const text = [`The Final Table Daily Quiz ${dayText(s.day)}`, [tr`ถูก ${n}/${PLAN.length}`, s.run > 1 && tr`ทำครบติดกัน ${s.run} วัน`].filter(Boolean).join(' · '), squares(s.ok)].join('\n');
    const copy = btn(tr`คัดลอกผล`, async () => { try { await navigator.clipboard.writeText(text + '\n' + url); copy.textContent = tr`คัดลอกแล้ว`; } catch { openDialog(h('h2', {}, tr`คัดลอกผล`), h('textarea', { rows: 5, readonly: true, onfocus: e => e.target.select() }, text + '\n' + url)); } }, 'wide' + (navigator.share ? '' : ' primary'));
    root.replaceChildren(top(), h('div', { class: 'dayend' },
      h('section', { class: 'sheet' }, h('p', { class: 'dayscore' }, tr`ถูก ${n}/${PLAN.length}`), marks(s), s.run > 1 && h('p', {}, tr`ทำครบติดกัน ${s.run} วัน`),
        navigator.share && btn(tr`แชร์ผล`, () => navigator.share({ text, url }).catch(() => {}), 'primary wide'), copy, h('p', { class: 'hint' }, tr`ผลที่แชร์ไม่บอกเฉลย`)),
      h('section', { class: 'sheet' }, h('h3', {}, tr`ดูเฉลยอีกครั้ง`), h('div', { class: 'daylist' }, PLAN.map((d, i) => h('button', { type: 'button', onclick: () => serveDaily(i, true) }, h('i', {}, i + 1), h('span', {}, tr(DRILLS[d][0])), h('b', { class: s.ok[i] ? 'ok' : 'no' }, s.ok[i] ? tr`ถูก` : tr`พลาด`)))),
        h('p', { class: 'hint' }, tr`ชุดใหม่มาทุกเที่ยงคืนเวลาไทย`))));
    if (cloud.enabled) root.querySelector('.dayend > section').after(boardBox());
    scrollTo(0, 0);
  }

  // ส่งผลที่ทำครบแล้วขึ้นตาราง ผลหนึ่งวันในเครื่องนี้เป็นของบัญชีเดียว login อีกบัญชีแล้วไม่ส่งซ้ำให้
  let sending = null;
  function sendDaily() {
    const r = dailyResult(load(DAILY_KEY), dayOf(Date.now())), sent = load(SENT_KEY);
    if (!r || !cloud.me || sent.day >= r.day) return sending;
    const { pid } = cloud.me;
    return sending ??= cloud.sendQuiz(r.day, r.n).then(() => save(SENT_KEY, { day: r.day, pid }), async e => {
      if (e.code !== 'denied') return;
      // ไม่ผ่านเพราะบัญชีนี้ส่งของวันนั้นจากเครื่องอื่นไปแล้ว (ครั้งแรกนับ) หรือเพราะยังไม่ได้วางกฎใหม่ อย่างหลังลองใหม่ครั้งหน้า
      const own = (await cloud.quizMonth(monthOf(r.day)).catch(() => [])).find(x => x.pid === pid);
      if (own?.d?.[+r.day.slice(8)] != null) save(SENT_KEY, { day: r.day, pid });
    }).finally(() => { sending = null; });
  }
  function boardBox() {
    const box = h('section', { class: 'sheet quizboard' }), name = m => new Date(m + '-01').toLocaleDateString(locale(), { month: 'long', year: 'numeric', timeZone: 'UTC' });
    const now = monthOf(dayOf(Date.now()));
    let turn = 0;
    async function show(month) {
      const mine = ++turn, put = (...x) => { if (mine === turn) box.replaceChildren(h('h3', {}, tr`ตารางคะแนน`), h('p', { class: 'hint' }, name(month)), ...x.filter(Boolean)); };
      if (!cloud.me) return put(h('p', {}, tr`login แล้วผลของคุณจะขึ้นตารางของกลุ่ม`));
      put(h('p', { class: 'hint' }, tr`กำลังโหลด…`));
      try {
        await sendDaily();
        const days = x => x.full ? tr`${x.n} วัน` : `${x.n}/${BOARD.days}`, list = monthBoard(await cloud.quizMonth(month)), top = list.filter(x => x.rank <= BOARD.top).slice(0, BOARD.top), me = list.find(x => x.pid === cloud.me?.pid);
        put(top.length ? h('ol', {}, top.flatMap((x, i) => [!x.full && (!i || top[i - 1].full) && h('li', { class: 'part' }, tr`ยังไม่ครบ ${BOARD.days} วัน คะแนนยังไม่มีผล`),
            h('li', { class: (x === me ? 'me' : '') + (x.full ? '' : ' wait') }, h('i', {}, x.rank), h('span', {}, x.name), h('small', {}, days(x)), h('b', {}, x.avg.toFixed(1)))]).filter(Boolean)) : h('p', {}, tr`ยังไม่มีคะแนนของเดือนนี้`),
          me && !top.includes(me) && h('p', {}, tr`ของคุณ: เฉลี่ย ${me.avg.toFixed(1)} (${days(me)})`),
          h('p', { class: 'hint' }, tr`คะแนนมีผลเมื่อเล่นครบ ${BOARD.days} วันในเดือนนั้น เล่นเกิน ${BOARD.days} วันคิดเฉลี่ยจาก ${BOARD.days} วันที่ดีที่สุด`),
          btn(month === now ? tr`ดูเดือนก่อน` : tr`ดูเดือนนี้`, () => show(month === now ? monthBefore(now) : now), 'small'));
      } catch (e) {
        if (!e.code) console.error(e);
        put(h('p', { class: 'hint' }, e.code !== 'denied' ? e.message : cloud.me?.admin ? tr`ยังไม่ได้เปิดส่วนนี้ในฐานข้อมูล วางไฟล์ firestore.rules ล่าสุดใน Firebase → Firestore Database → Rules แล้วกด Publish` : tr`ตารางคะแนนยังไม่เปิด`));
      }
    }
    show(now);
    return box;
  }

  // ---------- โจทย์ ----------

  function top() {
    if (quiz) return h('header', { class: 'traintop' }, h('button', { type: 'button', class: 'btn small', onclick: () => quiz?.look ? dayEnd() : back(), 'aria-label': tr`กลับ` }, '‹'),
      h('div', {}, h('h2', {}, 'Daily Quiz'), h('small', {}, quiz.end ? dayText(quiz.s.day) : tr`ข้อ ${quiz.at + 1}/${PLAN.length} · ${tr(DRILLS[drill][0])}`)), !quiz.end && marks(quiz.s, quiz.at));
    const s = scores[drill] || blankScore();
    return h('header', { class: 'traintop' }, h('button', { type: 'button', class: 'btn small', onclick: back, 'aria-label': tr`กลับ` }, '‹'),
      h('div', {}, h('h2', {}, tr(DRILLS[drill][0])), h('small', {}, s.n ? tr`ถูก ${s.ok}/${s.n} · ติดกัน ${s.run}` : tr`ข้อแรก`)),
      btn(tr`ตั้งค่า`, options, 'small'));
  }
  function draw() {
    if (!root || !drill || quiz?.end) return;
    if (blocked) return root.replaceChildren(top(), h('div', { class: 'sheet' }, h('p', {}, tr`คุณกำลังนั่งโต๊ะ online อยู่ในอีกแท็บ ระหว่างเล่นเปิดโหมดฝึกไม่ได้ จะได้แฟร์กับทุกคน`), btn(tr`เล่นเสร็จแล้ว ฝึกต่อ`, () => { blocked = false; next(); }, 'primary wide')));
    if (drill === 'river' && !spot) return; // ยังคิดโจทย์อยู่
    const chart = drill !== 'odds', river = drill === 'river';
    root.replaceChildren(top(), h('div', { class: 'trainbody ' + (river ? 'pair river' : chart ? 'pair' : 'k-' + spot.kind) },
      h('div', { class: 'stackv' }, river ? riverScene() : chart ? tableScene() : headsUp(), h('div', { class: 'trainsay ' + (done?.result || ''), 'aria-live': 'polite' }, done ? told() : asks()), acts()),
      chart && h('div', { class: 'trainchart' }, done ? river ? riverGrid() : grid() : h('p', { class: 'hint later' }, tr`ตอบแล้วจะเห็นตารางของตำแหน่งนี้ตรงนี้`))));
  }
  function acts() {
    if (quiz?.look) return h('div', { class: 'trainacts' }, btn(tr`กลับไปหน้าผล`, dayEnd, 'next'));
    if (done && quiz?.at === PLAN.length - 1) return h('div', { class: 'trainacts' }, btn(tr`ดูผลวันนี้`, () => { if (Date.now() - done.at > 350) next(); }, 'primary next'));
    if (done) return h('div', { class: 'trainacts' }, btn(tr`ข้อต่อไป`, () => { if (Date.now() - done.at > 350) next(); }, 'primary next'));
    if (drill === 'river') return h('div', { class: 'trainacts sizes' }, spot.acts.map((a, i) => { const [word, n] = play(a); return h('button', { type: 'button', class: 'btn ' + ({ call: 'call', bet: 'primary', raise: 'primary' }[a.name] || ''), onclick: () => answer(i) }, word, n && h('small', {}, n + ' BB')); }));
    if (spot.choices) return h('div', { class: 'trainacts four' }, spot.choices.map(c => btn(spot.kind === 'outs' ? String(c) : c + '%', () => answer(c))));
    const left = drill === 'odds' ? 0 : stackLeft(spot.me);
    const go = drill === 'odds' ? tr`Call ${num(spot.bet)}` : drill === 'open' ? tr`Raise` : spot.kind === 'push' ? tr`All-in ${num(left)} BB` : tr`Call ${num(left)} BB`;
    return h('div', { class: 'trainacts' }, btn(tr`Fold`, () => answer(false)), btn(go, () => answer(true), spot.kind === 'push' || drill === 'open' ? 'primary' : 'call'));
  }

  // โต๊ะ: เรานั่งล่างสุดเสมอ คนอื่นเรียงตามเข็มนาฬิกา
  const role = i => spot.seats.length - 1 - i; // 0 = BB, 1 = SB
  const posted = i => role(i) === 0 ? 1 : role(i) === 1 ? .5 : 0;
  const stackLeft = i => spot.stack - posted(i) - (role(i) === 0 && spot.ante ? 1 : 0);
  function tableScene() {
    const n = spot.seats.length, { me, shover } = spot, opened = shover ?? n;
    const pot = 1.5 + (spot.ante ? 1 : 0) + (shover != null ? spot.stack - posted(shover) : 0);
    return h('div', { class: 'tscene', role: 'img', 'aria-label': tr`คุณอยู่ ${spot.seats[me]} ถือ ${HANDS[spot.hand]}` }, h('div', { class: 'tfelt' }),
      h('div', { class: 'tpot' }, h('b', {}, tr`Pot ${num(pot)} BB`), h('small', {}, spot.ante ? tr`รวม ante 1 BB` : tr`ไม่มี ante`)),
      ...spot.seats.map((name, i) => {
        const a = ((i - me + n) % n) / n * 2 * Math.PI, folded = i !== me && i !== shover && i < me, jam = i === shover, bet = !jam && posted(i);
        const near = Math.cos(a) > .6; // ที่นั่งข้างเรา: เลี่ยงไม่ให้ชิปอยู่ใต้ไพ่
        const d = a + (near && a > Math.PI ? -.34 : .34), at = (rx, ry) => ({ '--x': 50 - Math.sin(a) * rx + '%', '--y': 50 + Math.cos(a) * ry + '%' });
        return [h('div', { class: `tseat${i === me ? ' me' : ''}${folded ? ' out' : ''}${jam ? ' jam' : ''}`, style: at(42, 42) }, h('b', {}, name), h('small', {}, folded ? tr`fold` : jam ? tr`All-in` : num(stackLeft(i)))),
          (bet || jam) && h('span', { class: 'tbet' + (jam ? ' jam' : ''), style: i === me ? at(0, 8) : at(near ? 32 : 25, 25) }, num(jam ? spot.stack : bet)),
          (role(i) === 2 || (n === 2 && i === 0)) && h('span', { class: 'tbtn', style: { '--x': 50 - Math.sin(d) * (i === me ? 42 : 33) + '%', '--y': 50 + Math.cos(d) * (i === me ? 42 : 33) + '%' }, 'aria-hidden': 'true' }, 'D')];
      }),
      h('div', { class: 'tcards' }, spot.cards.map(c => card(c))));
  }
  function headsUp() {
    const { cards, other, board, kind } = spot, win = done && kind !== 'chance' ? outsOf(cards, other, board).win : [];
    return h('div', { class: 'odscene' }, h('div', { class: 'tfelt' }),
      h('div', { class: 'odrow' }, h('span', {}, tr`คู่แข่ง`), h('div', { class: 'odcards' }, other.map(c => card(c))), kind === 'price' && h('b', { class: 'tbet jam' }, tr`All-in ${num(spot.bet)}`)),
      h('div', { class: 'odboard' }, board.length ? [...board.map(c => card(c)), ...Array.from({ length: 5 - board.length }, () => h('i', { class: 'slotcard' }))] : h('span', {}, tr`ยังไม่เปิดไพ่กลาง`)),
      h('div', { class: 'odrow' }, h('span', {}, tr`คุณ`), h('div', { class: 'odcards' }, cards.map(c => card(c))), kind === 'price' && h('b', { class: 'tbet' }, tr`Pot ${num(spot.pot)}`)),
      kind === 'outs' && h('p', { class: 'odouts' }, win.map(c => tiny(c))));
  }

  // ---------- river ----------

  const play = a => a.name === 'check' ? ['Check'] : a.name === 'fold' ? ['Fold'] : a.name === 'call' ? ['Call', num(spot.owe)] : a.allIn ? ['All-in', num(a.to)] : a.name === 'bet' ? ['Bet', num(a.to)] : ['Raise', num(a.to)];
  const seatName = i => i ? spot.opener : 'BB';
  function riverScene() {
    const { me, paid, path } = spot, his = path.filter(x => !x.me).at(-1), mine = path.filter(x => x.me).at(-1);
    const chip = (i, last) => last && h('b', { class: 'tbet' + (paid[i] ? ' jam' : '') }, paid[i] ? (last.allIn ? 'All-in ' : '') + num(paid[i]) + ' BB' : 'Check');
    return h('div', { class: 'odscene rvscene' }, h('div', { class: 'tfelt' }),
      h('div', { class: 'odrow his' }, h('span', {}, tr`คู่แข่ง`, h('small', {}, seatName(1 - me))), h('div', { class: 'odcards' }, card(null), card(null)), chip(1 - me, his)),
      h('div', { class: 'odboard' }, spot.board.map(c => card(c))),
      h('p', { class: 'rvpot' }, h('b', {}, tr`Pot ${num(spot.pot)} BB`)),
      h('div', { class: 'odrow' }, h('span', {}, tr`คุณ`, h('small', {}, seatName(me))), h('div', { class: 'odcards' }, spot.cards.map(c => card(c))), chip(me, mine)));
  }
  function riverAsk() {
    const { me, path, steps, stack } = spot, last = path.at(-1), before = path.at(-2);
    const now = !last ? tr`คุณพูดก่อน` : last.name === 'check' ? tr`คู่แข่ง check มา` : before?.me && before.name !== 'check' ? tr`คุณลง ${num(before.to)} แล้วคู่แข่ง raise เป็น ${num(last.to)} BB` : last.allIn ? tr`คู่แข่ง all-in ${num(last.to)} BB` : tr`คู่แข่ง bet ${num(last.to)} BB`;
    const street = ({ by, bet }) => by ? `${by === 'bb' ? 'BB' : spot.opener} bet ${num(bet)}, ${by === 'bb' ? spot.opener : 'BB'} call` : tr`check ทั้งคู่`;
    return [h('p', {}, h('b', {}, now)), h('small', {}, tr`ก่อน flop: ${spot.opener} raise ${num(steps[0].to)}, BB call`), h('small', {}, 'Flop: ', street(steps[1])), h('small', {}, 'Turn: ', street(steps[2])),
      h('small', {}, me || !last ? tr`ก่อน river ชิปเหลือคนละ ${num(stack)} BB` : tr`คุณ check ไปแล้ว ก่อน river ชิปเหลือคนละ ${num(stack)} BB`)];
  }
  // สีของแต่ละทาง: check กับ fold เทา call เขียว ลงเงินยิ่งมากยิ่งเข้ม
  const paint = list => { let n = 0; return list.map(a => a.name === 'check' || a.name === 'fold' ? '#59606e' : a.name === 'call' ? '#1d7547' : ['#cc5a35', '#a8263a', '#64205c'][n++]); };
  function riverTold() {
    const { acts } = spot, color = paint(acts);
    return [h('div', { class: 'rvacts' }, h('i'), h('i', {}, 'GTO'), h('i', {}, 'EV'), ...acts.flatMap((a, i) => {
      const [word, n] = play(a), p = Math.round(a.freq * 100);
      return [h('span', { class: i === done.chose ? 'chose' : '' }, word, n && ' ' + n, done.fine[i] && ' ✓'), h('span', { class: 'rvbar' }, h('i', { style: { width: p + '%', background: color[i] } }), h('em', {}, p + '%')), h('span', {}, a.ev.toFixed(1).replace('-0.0', '0.0'))];
    })), ...riverWhy().map(t => h('p', {}, t))];
  }
  function riverWhy() {
    const { acts, win, need } = spot, pc = x => Math.round(x * 100) + '%', best = acts[done.best], out = [];
    const chose = acts[done.chose], word = a => play(a).filter(Boolean).join(' '), size = best.name === 'bet' && chose.name === 'bet' && !done.fine[done.chose] && best.wins != null && chose.wins != null && Math.sign(chose.to - best.to);
    if (spot.owe) out.push(tr`ต้องชนะอย่างน้อย ${pc(need)} ถึงคุ้ม call มือนี้ชนะราว ${pc(win)}`);
    if (best.name === 'bet' || best.name === 'raise') {
      const what = best.name === 'bet' ? 'Bet' : 'Raise';
      out.push(size > 0 && chose.wins < best.wins - .01 ? tr`${word(best)} ดีกว่า: ถ้าเขาตาม คุณชนะราว ${pc(best.wins)} แต่ถ้า ${word(chose)} เหลือราว ${pc(chose.wins)}`
        : size < 0 && best.wins >= .5 ? tr`${word(best)} ดีกว่า: ลงได้มากกว่านี้ ถ้าเขาตาม คุณยังชนะราว ${pc(best.wins)}`
        : size < 0 && best.folds > chose.folds + .01 ? tr`${word(best)} ดีกว่า: เขาทิ้งราว ${pc(best.folds)} แต่ ${word(chose)} เขาทิ้งแค่ราว ${pc(chose.folds)}`
        : best.wins == null ? tr`${what} แล้วคู่แข่งทิ้งแทบทุกมือ` : best.wins >= .5 ? tr`${what} ให้มือที่แพ้เราจ่าย: ถ้าเขาตาม คุณยังชนะราว ${pc(best.wins)}` : win < .35 ? tr`${what} แบบ bluff: เปิดไพ่ชนะแค่ราว ${pc(win)} แต่เขาทิ้งราว ${pc(best.folds)}` : tr`${what} แล้วเขาทิ้งราว ${pc(best.folds)} ถ้าตาม คุณชนะราว ${pc(best.wins)}`);
    } else if (best.name === 'check') {
      const bet = acts[done.chose].name === 'bet' ? acts[done.chose] : acts.find(a => a.name === 'bet');
      out.push(bet.wins == null || win < .35 ? tr`Check ดีกว่า: เปิดไพ่ชนะราว ${pc(win)} และถ้า bet เขาทิ้งราว ${pc(bet.folds)} ยังไม่คุ้มที่จะ bluff`
        : bet.wins < .5 ? tr`Check ดีกว่า: มือนี้ชนะราว ${pc(win)} แต่ถ้า bet แล้วเขาตาม เหลือราว ${pc(bet.wins)}`
        : spot.me ? tr`Check ดีกว่า: ถ้า bet แล้วเขาตาม คุณชนะราว ${pc(bet.wins)} แต่เสี่ยงโดน raise` : tr`Check ดีกว่า: มือแข็งพอให้เขา bet เข้ามาเอง`);
    }
    return out;
  }
  // ตารางมือของเรา (เล่นยังไง) กับมือที่คู่แข่งน่าจะถือ (ใครชนะ) ช่องเต็มแค่ไหน = มือนั้นมาถึงตรงนี้บ่อยแค่ไหน
  function riverGrid() {
    const mine = side === 'mine', cells = spot[side], color = mine ? paint(spot.acts) : ['#1d7547', '#a8263a'];
    const names = mine ? spot.acts.map(a => play(a).filter(Boolean).join(' ')) : [tr`คุณชนะ`, tr`คู่แข่งชนะ`], all = names.map((_, a) => cells.reduce((t, x) => t + (x ? x.share * x.mix[a] : 0), 0));
    const at = picked ?? (mine ? spot.hand : null), cell = at != null && cells[at], pc = x => Math.round(x * 100) + '%';
    const fillOf = x => { let p = 0; return `linear-gradient(90deg, ${x.mix.map((m, a) => { const from = p; p += m * 100; return `${color[a]} ${from}% ${p}%`; }).join(', ')}) 0 100% / 100% ${Math.round(25 + 75 * Math.sqrt(x.fill))}% no-repeat`; };
    const tab = (v, text) => h('label', {}, h('input', { type: 'radio', name: 'rvside', checked: side === v, onchange: () => { side = v; picked = null; draw(); } }), h('span', {}, text));
    return [h('fieldset', { class: 'seg', 'aria-label': tr`ตารางของใคร` }, tab('mine', tr`มือของคุณ`), tab('theirs', tr`มือที่คู่แข่งน่าจะถือ`)),
      h('div', { class: 'tgrid rvgrid', onclick: e => { const k = e.target.dataset.k; if (k) { picked = +k; draw(); } } }, HANDS.map((name, k) => h('span', { class: (cells[k] ? '' : 'none') + (mine && k === spot.hand ? ' mine' : '') + (k === picked ? ' picked' : ''), 'data-k': k, style: cells[k] ? { background: fillOf(cells[k]) + ', #0007' } : {} }, name))),
      h('p', { class: 'tkey' }, names.map((t, a) => h('span', { style: { background: color[a], color: '#fff' } }, `${t} ${pc(all[a])}`))),
      h('p', { class: 'tinfo' }, at == null ? tr`แตะช่องเพื่อดูทีละมือ` : !cell ? tr`${HANDS[at]} แทบไม่มาถึงตรงนี้` : `${HANDS[at]}: ` + names.map((t, a) => [t, cell.mix[a]]).filter(x => x[1] > .005).map(([t, x]) => `${t} ${pc(x)}`).join(', ')),
      h('p', { class: 'hint' }, mine ? tr`ช่องเป็นค่าเฉลี่ยของทุกดอก มือคุณจริงดูที่ตารางคำตอบ` : tr`คิดจากที่เขาเล่นมาตั้งแต่ก่อน flop ช่องยิ่งเต็ม ยิ่งเจอบ่อย`),
      h('p', { class: 'hint' }, tr`EV = ได้เฉลี่ยกี่ BB เทียบกับทิ้งไพ่ตอนนี้ ✓ = ดีเท่ากันหรือเกือบเท่า`),
      h('p', { class: 'hint' }, tr`River คำนวณแบบ GTO สดในเครื่อง แต่มือที่แต่ละคนถือมาถึง river เป็นการประมาณ ไม่คิดเงินรางวัล (ICM)`)];
  }

  function asks() {
    if (drill === 'river') return riverAsk();
    if (drill === 'odds') return [h('p', {}, spot.kind === 'chance' ? tr`คุณมีโอกาสชนะเท่าไร` : spot.kind === 'outs' ? tr`เหลือไพ่อีกใบเดียว มีกี่ใบที่ทำให้คุณชนะ` : tr`Pot มี ${num(spot.pot)} คู่แข่ง all-in ${num(spot.bet)} คุณ call ไหม`)];
    const where = spot.seats[spot.me];
    return [h('p', {}, h('b', {}, tr`คุณอยู่ ${where}`), ' ', spot.shover != null ? tr`${spot.seats[spot.shover]} all-in มา` : spot.me ? tr`ทุกคนก่อนหน้า fold` : tr`คุณพูดคนแรก`), h('small', {}, tr`ทุกคนเริ่มมือนี้ด้วย ${spot.stack} BB`)];
  }

  // ---------- คำตอบ ----------

  function told() {
    const head = { right: tr`ถูก`, wrong: done.lost ? tr`พลาด เสียไปราว ${about(done.lost)} BB` : tr`พลาด`, edge: tr`ก้ำกึ่ง เล่นได้ทั้งสองแบบ` }[done.result];
    if (drill === 'river') return [h('p', {}, h('b', {}, head)), ...riverTold()];
    return [h('p', {}, h('b', {}, head)), ...(drill === 'jam' ? jamWhy() : drill === 'open' ? openWhy() : oddsWhy()).filter(Boolean).map(t => h('p', {}, t))];
  }
  const doing = () => spot.kind === 'call' ? 'Call' : spot.kind === 'open' ? 'Raise' : 'All-in';
  const compare = (name, ev) => verdict(ev) === 'edge' ? tr`${name} ${doing()} กับ fold ต่างกันไม่ถึง ${EDGE} BB` : ev > 0 ? tr`${name} ${doing()} ดีกว่า fold ราว ${about(ev)} BB` : tr`${name} ${doing()} แย่กว่า fold ราว ${about(ev)} BB`;
  const jamWhy = () => [done.result !== 'edge' && compare(HANDS[spot.hand], done.ev)];
  const openWhy = () => [done.result !== 'edge' && (done.best === 'play' ? tr`${HANDS[spot.hand]} จาก ${spot.seats[spot.me]} เปิดได้` : tr`${HANDS[spot.hand]} จาก ${spot.seats[spot.me]} ยังอ่อนไป`)];
  function oddsWhy() {
    const { kind, chance, board } = spot, pc = x => (x * 100).toFixed(1) + '%', s = shortcut(spot);
    const quick = s && (s.add ? tr`สูตรลัด: outs ${s.outs} ใบ (เกิน 9) คูณ ${s.times} บวก ${s.add} ได้ราว ${s.guess}%` : tr`สูตรลัด: outs ${s.outs} ใบ คูณ ${s.times} ได้ราว ${s.guess}%`);
    if (kind === 'outs') return [tr`${spot.right} ใบ จากที่เหลือ 44 ใบ คือ ${pc(chance)}`, quick];
    if (kind === 'chance') return [board.length ? tr`คุณชนะ ${pc(chance)}` : tr`คุณชนะราว ${Math.round(chance * 100)}%`, quick];
    return [tr`จ่าย ${num(spot.bet)} ลุ้นกองรวม ${num(spot.pot + 2 * spot.bet)} ต้องชนะอย่างน้อย ${pc(spot.need)}`, tr`มือนี้ชนะ ${pc(chance)}`,
      spot.ev > 0 ? tr`Call ได้กำไรเฉลี่ย ${num(Math.round(spot.ev))} ชิปต่อครั้ง` : tr`Call ขาดทุนเฉลี่ย ${num(Math.round(-spot.ev))} ชิปต่อครั้ง`, quick];
  }

  // ตาราง 13x13 ของสถานการณ์นี้ แตะช่องเพื่อดูทีละมือ
  function grid() {
    const kindOf = spot.evs ? k => verdict(spot.evs[k]) : k => spot.list[k], share = percent(k => kindOf(k) === 'play' ? 1 : kindOf(k) === 'edge' ? .5 : 0), at = picked ?? spot.hand;
    const what = spot.evs ? compare(HANDS[at], spot.evs[at]) : { play: tr`${HANDS[at]} เปิดได้`, edge: tr`${HANDS[at]} ก้ำกึ่ง`, fold: tr`${HANDS[at]} fold` }[spot.list[at]];
    return [h('p', {}, h('b', {}, tr`${spot.seats[spot.me]} ${doing()} ราว ${Math.round(share)}% ของมือ`)),
      h('div', { class: 'tgrid', onclick: e => { const k = e.target.dataset.k; if (k) { picked = +k; draw(); } } }, HANDS.map((name, k) => h('span', { class: `g-${kindOf(k)}${k === spot.hand ? ' mine' : ''}${k === picked ? ' picked' : ''}`, 'data-k': k }, name))),
      h('p', { class: 'tkey' }, h('span', { class: 'g-play' }, doing()), h('span', { class: 'g-edge' }, tr`ก้ำกึ่ง`), h('span', { class: 'g-fold' }, tr`fold`)),
      h('p', { class: 'tinfo' }, what), h('p', { class: 'hint' }, tr`s = ดอกเดียวกัน o = ต่างดอก แตะช่องเพื่อดูมืออื่น`),
      h('p', { class: 'hint' }, spot.evs ? spot.seats.length === 2 ? tr`คำนวณแบบ GTO โดยเปิดได้แค่ all-in หรือ fold คิดเป็นชิป ยังไม่คิดเงินรางวัล (ICM)` : tr`คำนวณแบบ GTO โดยเปิดได้แค่ all-in หรือ fold คลาดได้ราว 0.1 BB คิดเป็นชิป ยังไม่คิดเงินรางวัล (ICM)` : tr`ตารางนี้เป็นแนวทางทั่วไป ไม่ใช่ GTO แท้ เจอคนเล่นแน่นหรือหลวมปรับได้`),
      spot.kind === 'push' && spot.stack >= 8 && h('p', { class: 'hint' }, tr`เทียบกับโปรแกรม GTO ที่ raise เล็กได้ด้วย ตารางจะไม่เหมือนกัน: ราว 10 BB มือแรงอย่าง AA-QQ มัก raise เล็กล่อ และมือริมเส้นบางมือเปลี่ยนเป็น fold`)];
  }

  // ---------- ตั้งค่าและผล ----------

  function options() {
    const now = setOf(drill);
    openDialog(h('h2', {}, tr`ตั้งค่า`), h('div', { class: 'stackv gap' }, CHOICES[drill]().map(([title, key, list]) => h('div', {}, h('p', {}, h('b', {}, title)),
      h('fieldset', { class: 'seg' + (list.length > 3 && key === 'kind' ? ' wrap' : ''), 'aria-label': title }, list.map(([v, text]) => h('label', {}, h('input', { type: 'radio', name: 'train-' + key, checked: v === now[key], onchange: () => {
        all[drill] = { ...setOf(drill), [key]: v }; save(SET_KEY, all); if (!blocked) next();
      } }), h('span', {}, text))))))));
  }
  const whereText = k => { const [kind, at] = k.split(':'); return { chance: tr`โอกาสชนะ`, outs: tr`นับ outs`, price: tr`Call หรือ fold`, push: tr`${at} ยังไม่มีใครเข้า`, call: tr`${at} มีคน all-in มา`, open: tr`เปิดจาก ${at}`,
    act: at === 'first' ? tr`พูดก่อน: bet หรือ check` : tr`คู่แข่ง check มา: bet หรือ check`, face: at === 'first' ? tr`โดน bet ตอนคุณพูดก่อน` : tr`โดน bet ตอนคุณพูดทีหลัง` }[kind] || k; };
  function results() {
    const rows = Object.keys(DRILLS).filter(d => scores[d]?.n).map(d => {
      const s = scores[d], bad = weak(s).slice(0, 4);
      return h('section', { class: 'trainres' }, h('h3', {}, tr(DRILLS[d][0])), h('p', {}, tr`ถูก ${s.ok}/${s.n} (${Math.round(s.ok / s.n * 100)}%) · ติดกันมากสุด ${s.best}`),
        (d === 'jam' || d === 'river') && h('p', {}, tr`เสียไปเฉลี่ย ${(s.lost / s.n).toFixed(2)} BB ต่อข้อ`),
        bad.length > 0 && [h('p', { class: 'hint' }, tr`พลาดบ่อย`), h('ul', {}, bad.map(x => h('li', {}, h('span', {}, whereText(x.k)), h('b', {}, tr`ถูก ${x.ok}/${x.n}`))))]);
    });
    openDialog(h('h2', {}, tr`ผลของฉัน`), ...(rows.length ? rows : [h('p', { class: 'stackv gap' }, tr`ยังไม่มีผล ลองทำสักข้อก่อน`)]), rows.length > 0 && btn(tr`ล้างผล`, () => openDialog(h('p', {}, tr`ล้างผลการฝึกทั้งหมดในเครื่องนี้ใช่ไหม`), btn(tr`ล้างเลย`, () => {
      for (const d of Object.keys(scores)) delete scores[d];
      save(SCORE_KEY, scores); closeDialog(); if (root) menu();
    }, 'danger wide')), 'wide apart'));
  }

  return {
    draw(el) { root = el; if (!el.firstChild) menu(); },
    daily() { if (root && !quiz) daily(); }, // มาจากลิงก์ #daily ที่เพื่อนแชร์
    // ออกจากแท็บฝึก หรือเข้าห้องเล่นจริง
    close() { if (!root) return; const el = root; root = null; if (drill) { pushed = false; leave(); } el.replaceChildren(); },
    // บอกแท็บอื่นว่าเครื่องนี้กำลังนั่งเล่นอยู่
    watch(seated) { seat?.addEventListener('message', e => { if (e.data === 'who' && seated()) seat.postMessage('here'); }); },
    sat() { seat?.postMessage('here'); },
  };
}

// หน้าจอโหมดฝึก: แท็บ "ฝึก" ในหน้าแรก โจทย์กับคำตอบมาจาก train.js เล่นคนเดียวในเครื่อง ไม่ใช้ฐานข้อมูล
import { tr } from './lang.js';
import { HANDS, EDGE, JAM, OPENOPT, ODDS, percent, verdict, jamTable, jamSpot, jamCheck, openSpot, openCheck, oddsSpot, oddsCheck, outsOf, shortcut, addScore, blankScore, whereOf, weak } from './train.js';

const SET_KEY = 'poker-train-set', SCORE_KEY = 'poker-train-score';
const load = k => { try { return JSON.parse(localStorage.getItem(k)) || {}; } catch { return {}; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* โหมดส่วนตัว */ } };
const num = n => (Math.round(n * 100) / 100).toLocaleString('en-US');
const about = n => Math.max(.1, Math.abs(n)).toFixed(1); // ตารางคลาดได้ราว 0.1 BB จึงบอกแค่ทศนิยมเดียว

const DRILLS = {
  jam: ['All-in หรือ Fold', 'ชิปเหลือน้อย ควรลงหมดหรือทิ้ง รู้ทันทีว่าเสียไปกี่ BB', JAM],
  odds: ['อ่าน odds', 'ทายโอกาสชนะ นับ outs และดูว่า call คุ้มไหม', ODDS],
  open: ['เปิดไพ่ก่อน flop', 'ชิปลึก ยังไม่มีใครเข้า ตำแหน่งไหน raise มืออะไรได้บ้าง', OPENOPT],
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
};

export function trainUI({ h, card, tiny, openDialog, closeDialog }) {
  const seat = 'BroadcastChannel' in window ? new BroadcastChannel('poker-seat') : null;
  let root = null, drill = null, spot = null, done = null, table = null, blocked = false, pushed = false, picked = null;
  const all = load(SET_KEY), scores = load(SCORE_KEY);
  // ค่าที่เก็บไว้อาจมาจากเวอร์ชันก่อน เอาเฉพาะตัวเลือกที่ยังมี
  const setOf = d => Object.fromEntries(CHOICES[d]().map(([, k, list]) => [k, list.some(([v]) => v === all[d]?.[k]) ? all[d][k] : DRILLS[d][2][k]]));
  const btn = (text, onclick, cls = '') => h('button', { type: 'button', class: 'btn ' + cls, onclick }, text);

  // ---------- เลือกแบบฝึก ----------

  const scoreLine = d => { const s = scores[d]; return s?.n ? tr`ทำไป ${s.n} ข้อ ถูก ${Math.round(s.ok / s.n * 100)}%` : tr`ยังไม่เคยทำ`; };
  function menu() {
    root.replaceChildren(h('div', { class: 'stackv trainmenu' },
      h('p', { class: 'lead' }, tr`ฝึกคนเดียวเมื่อไรก็ได้ ไม่ต้องเปิดห้อง`),
      Object.entries(DRILLS).map(([d, [title, about]]) => h('button', { type: 'button', class: 'btn drillbtn', onclick: () => start(d) }, h('b', {}, tr(title)), h('span', {}, tr(about)), h('small', {}, scoreLine(d)))),
      btn(tr`ผลของฉัน`, results, 'wide'),
      h('p', { class: 'hint' }, tr`ผลเก็บในเครื่องนี้เครื่องเดียว`)));
  }

  async function start(d) {
    drill = d; spot = done = picked = null;
    if (!pushed) { history.pushState({ train: 1 }, ''); pushed = true; }
    document.getElementById('home').classList.add('training');
    scrollTo(0, 0);
    if (d === 'jam' && !table) {
      root.replaceChildren(h('p', { class: 'hint' }, tr`กำลังโหลดตาราง`));
      try { table = jamTable((await import('./jam.js')).default); } catch { if (drill !== d) return; return root.replaceChildren(top(), h('p', { class: 'error' }, tr`โหลดตารางไม่สำเร็จ เช็กอินเทอร์เน็ตแล้วลองใหม่`), btn(tr`ลองใหม่`, () => start(d), 'primary')); }
      if (drill !== d) return;
    }
    next();
  }
  function leave() {
    drill = null; blocked = false;
    document.getElementById('home').classList.remove('training');
    if (root) { menu(); scrollTo(0, 0); }
  }
  const back = () => { if (pushed) history.back(); else leave(); };
  addEventListener('popstate', () => { if (!pushed) return; pushed = false; if (drill) { closeDialog(); leave(); } });

  // กำลังนั่งเล่นอยู่ในอีกแท็บของเครื่องนี้: ไม่ให้เปิดตารางดูระหว่างเล่น
  seat?.addEventListener('message', e => { if (e.data === 'here' && drill) { blocked = true; draw(); } });

  function next() {
    const o = setOf(drill);
    spot = drill === 'jam' ? jamSpot(table, o) : drill === 'open' ? openSpot(o) : oddsSpot(o);
    done = picked = null;
    seat?.postMessage('who');
    draw();
  }
  function answer(a) {
    if (done) return;
    const r = (drill === 'jam' ? jamCheck : drill === 'open' ? openCheck : oddsCheck)(spot, a);
    done = { ...r, at: Date.now() };
    scores[drill] = addScore(scores[drill], whereOf(spot), r); save(SCORE_KEY, scores);
    draw();
    root.querySelector('.trainacts .next')?.focus({ preventScroll: true });
  }

  // ---------- โจทย์ ----------

  function top() {
    const s = scores[drill] || blankScore();
    return h('header', { class: 'traintop' }, h('button', { type: 'button', class: 'btn small', onclick: back, 'aria-label': tr`กลับ` }, '‹'),
      h('div', {}, h('h2', {}, tr(DRILLS[drill][0])), h('small', {}, s.n ? tr`ถูก ${s.ok}/${s.n} · ติดกัน ${s.run}` : tr`ข้อแรก`)),
      btn(tr`ตั้งค่า`, options, 'small'));
  }
  function draw() {
    if (!root || !drill) return;
    if (blocked) return root.replaceChildren(top(), h('div', { class: 'sheet' }, h('p', {}, tr`คุณกำลังนั่งโต๊ะ online อยู่ในอีกแท็บ ระหว่างเล่นเปิดโหมดฝึกไม่ได้ จะได้แฟร์กับทุกคน`), btn(tr`เล่นเสร็จแล้ว ฝึกต่อ`, () => { blocked = false; next(); }, 'primary wide')));
    const chart = drill !== 'odds';
    root.replaceChildren(top(), h('div', { class: 'trainbody ' + (chart ? 'pair' : 'k-' + spot.kind) },
      h('div', { class: 'stackv' }, chart ? tableScene() : headsUp(), h('div', { class: 'trainsay ' + (done?.result || ''), 'aria-live': 'polite' }, done ? told() : asks()), acts()),
      chart && h('div', { class: 'trainchart' }, done ? grid() : h('p', { class: 'hint later' }, tr`ตอบแล้วจะเห็นตารางของตำแหน่งนี้ตรงนี้`))));
  }
  function acts() {
    if (done) return h('div', { class: 'trainacts' }, btn(tr`ข้อต่อไป`, () => { if (Date.now() - done.at > 350) next(); }, 'primary next'));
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

  function asks() {
    if (drill === 'odds') return [h('p', {}, spot.kind === 'chance' ? tr`คุณมีโอกาสชนะเท่าไร` : spot.kind === 'outs' ? tr`เหลือไพ่อีกใบเดียว มีกี่ใบที่ทำให้คุณชนะ` : tr`Pot มี ${num(spot.pot)} คู่แข่ง all-in ${num(spot.bet)} คุณ call ไหม`)];
    const where = spot.seats[spot.me];
    return [h('p', {}, h('b', {}, tr`คุณอยู่ ${where}`), ' ', spot.shover != null ? tr`${spot.seats[spot.shover]} all-in มา` : spot.me ? tr`ทุกคนก่อนหน้า fold` : tr`คุณพูดคนแรก`), h('small', {}, tr`ทุกคนเริ่มมือนี้ด้วย ${spot.stack} BB`)];
  }

  // ---------- คำตอบ ----------

  function told() {
    const head = { right: tr`ถูก`, wrong: done.lost ? tr`พลาด เสียไปราว ${about(done.lost)} BB` : tr`พลาด`, edge: tr`ก้ำกึ่ง เล่นได้ทั้งสองแบบ` }[done.result];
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
      h('p', { class: 'hint' }, spot.evs ? spot.seats.length === 2 ? tr`คำนวณแบบ GTO คิดเป็นชิป ยังไม่คิดเงินรางวัล (ICM)` : tr`คำนวณแบบ GTO คลาดได้ราว 0.1 BB คิดเป็นชิป ยังไม่คิดเงินรางวัล (ICM)` : tr`ตารางนี้เป็นแนวทางทั่วไป ไม่ใช่ GTO แท้ เจอคนเล่นแน่นหรือหลวมปรับได้`)];
  }

  // ---------- ตั้งค่าและผล ----------

  function options() {
    const now = setOf(drill);
    openDialog(h('h2', {}, tr`ตั้งค่า`), h('div', { class: 'stackv gap' }, CHOICES[drill]().map(([title, key, list]) => h('div', {}, h('p', {}, h('b', {}, title)),
      h('fieldset', { class: 'seg' + (list.length > 3 && key === 'kind' ? ' wrap' : ''), 'aria-label': title }, list.map(([v, text]) => h('label', {}, h('input', { type: 'radio', name: 'train-' + key, checked: v === now[key], onchange: () => {
        all[drill] = { ...setOf(drill), [key]: v }; save(SET_KEY, all); if (!blocked) next();
      } }), h('span', {}, text))))))));
  }
  const whereText = k => { const [kind, at] = k.split(':'); return { chance: tr`โอกาสชนะ`, outs: tr`นับ outs`, price: tr`Call หรือ fold`, push: tr`${at} ยังไม่มีใครเข้า`, call: tr`${at} มีคน all-in มา`, open: tr`เปิดจาก ${at}` }[kind] || k; };
  function results() {
    const rows = Object.keys(DRILLS).filter(d => scores[d]?.n).map(d => {
      const s = scores[d], bad = weak(s).slice(0, 4);
      return h('section', { class: 'trainres' }, h('h3', {}, tr(DRILLS[d][0])), h('p', {}, tr`ถูก ${s.ok}/${s.n} (${Math.round(s.ok / s.n * 100)}%) · ติดกันมากสุด ${s.best}`),
        d === 'jam' && h('p', {}, tr`เสียไปเฉลี่ย ${(s.lost / s.n).toFixed(2)} BB ต่อข้อ`),
        bad.length > 0 && [h('p', { class: 'hint' }, tr`พลาดบ่อย`), h('ul', {}, bad.map(x => h('li', {}, h('span', {}, whereText(x.k)), h('b', {}, tr`ถูก ${x.ok}/${x.n}`))))]);
    });
    openDialog(h('h2', {}, tr`ผลของฉัน`), ...(rows.length ? rows : [h('p', { class: 'stackv gap' }, tr`ยังไม่มีผล ลองทำสักข้อก่อน`)]), rows.length > 0 && btn(tr`ล้างผล`, () => openDialog(h('p', {}, tr`ล้างผลการฝึกทั้งหมดในเครื่องนี้ใช่ไหม`), btn(tr`ล้างเลย`, () => {
      for (const d of Object.keys(scores)) delete scores[d];
      save(SCORE_KEY, scores); closeDialog(); if (root) menu();
    }, 'danger wide')), 'wide apart'));
  }

  return {
    draw(el) { root = el; if (!el.firstChild) menu(); },
    // ออกจากแท็บฝึก หรือเข้าห้องเล่นจริง
    close() { if (!root) return; const el = root; root = null; if (drill) { pushed = false; leave(); } el.replaceChildren(); },
    // บอกแท็บอื่นว่าเครื่องนี้กำลังนั่งเล่นอยู่
    watch(seated) { seat?.addEventListener('message', e => { if (e.data === 'who' && seated()) seat.postMessage('here'); }); },
    sat() { seat?.postMessage('here'); },
  };
}

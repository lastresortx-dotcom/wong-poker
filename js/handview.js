// หน้าดูมือที่เพื่อนแชร์มา (ลิงก์ #h=…) และหน้าต่างแชร์มือ ไม่ต้องเข้าสู่ระบบ ไม่ใช้เซิร์ฟเวอร์ ข้อมูลทั้งมืออยู่ในลิงก์ (อ่านเขียนลิงก์อยู่ใน handlink.js)
import { bestHand } from './engine.js';
import { decodeHand, encodeHand, frames, hide } from './handlink.js';
import { tableOdds } from './stats.js';
import { prefs } from './prefs.js';
import { tr } from './lang.js';
import { used } from './cloud.js';

export { fromRoom, handRoute } from './handlink.js';

// เวทีวาดที่ขนาดคงที่แล้วย่อขยายทั้งแผ่น ตำแหน่งจึงตายตัวทุกจอ ช่อง 0 = คนแชร์ (ล่างสุด) วนตามเข็ม
const W = 360, H = 470, CENTER = [180, 216], POT = [180, 262];
const SEAT = [[180, 436], [41, 356], [41, 272], [41, 188], [45, 104], [180, 58]];
const BET = [[180, 350], [84, 322], [84, 286], [84, 157], [90, 129], [180, 101]]; // ช่อง 1-4 นับจากขอบซ้ายของยอด
const slotOf = (i, me, n) => Math.round((i - Math.max(0, me) + n) % n * 10 / n);
const place = (list, slot) => { const m = slot > 5, [x, y] = list[m ? 10 - slot : slot]; return [m ? W - x : x, y]; };
const WAIT = { deal: 1300, act: 1050, show: 1600, street: 1400 }, SPEEDS = [1, 2, .5];
const STREET = ['Preflop', 'Flop', 'Turn', 'River'];
const ICON = { play: 'M7 4.5v15l12.5-7.5z', pause: 'M6 5h4.2v14H6zM13.8 5H18v14h-4.2z', again: 'M12 5V1.5L6.5 6.5 12 11.5V8a5 5 0 1 1-5 5H4a8 8 0 1 0 8-8z', prev: 'M17 4.5v15L6.5 12z', next: 'M7 4.5v15L17.5 12z' };
const calm = matchMedia('(prefers-reduced-motion: reduce)');

export function handUI({ h, root, card, pct, openDialog, dlg, langs, goHome }) {
  const icon = k => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); p.setAttribute('d', ICON[k]); s.append(p); return s; };
  const fmt = n => n.toLocaleString('en-US');

  // โต๊ะพร้อมปุ่มเล่น: คืน { el, start, stop }
  function player(hand) {
    const list = frames(hand), n = hand.seats.length, odds = new Map(), seats = hand.seats.map((s, i) => ({ ...s, i, slot: slotOf(i, hand.me, n), label: s.name || (i === hand.me ? tr`คนแชร์` : s.pos) }));
    const amt = x => prefs.showBB ? (Math.round(x / hand.bb * 10) / 10).toLocaleString('en-US') + ' BB' : fmt(x);
    const shown = (s, f) => s.cards && (s.i === hand.me || f.open === 2 || (f.open === 1 && !f.folded[s.i]));
    let at = 0, speed = 1, timer = 0, on = false;

    const stage = h('div', { class: 'hs-stage' }), box = h('div', { class: 'hs-box' }, stage), say = h('p', { class: 'hs-say', 'aria-live': 'polite' });
    const btn = (label, k, onclick) => h('button', { type: 'button', class: 'btn', 'aria-label': label, onclick }, icon(k));
    const seek = h('input', { type: 'range', min: 0, max: list.length - 1, step: 1, 'aria-label': tr`จังหวะในมือ`, oninput: () => { stop(); show(+seek.value); } });
    const main = btn('', 'play', () => on ? stop() : start()), rate = h('button', { type: 'button', class: 'btn hs-rate', 'aria-label': tr`ความเร็ว`, onclick: () => { speed = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]; rate.textContent = speed + 'x'; if (on) next(); } }, '1x');
    const el = h('div', { class: 'hs' }, box, h('div', { class: 'hs-ctl' }, say, seek,
      h('div', { class: 'hs-btns' }, btn(tr`ย้อนหนึ่งจังหวะ`, 'prev', () => { stop(); show(at - 1); }), main, btn(tr`ไปหนึ่งจังหวะ`, 'next', () => { stop(); show(at + 1); }), rate)));
    const fit = () => { const w = box.clientWidth; if (w) stage.style.transform = `scale(${w / W})`; };
    new ResizeObserver(fit).observe(box);

    const spot = ([x, y], cls = '', ...kids) => h('div', { class: 'hs-at ' + cls, style: { left: x + 'px', top: y + 'px' } }, ...kids);
    const chips = (s, x) => { const side = s.slot % 5; return spot(place(BET, s.slot), 'hs-bet' + (side ? s.slot > 5 ? ' right' : ' left' : ''), h('i', { class: 'chip c' + Math.min(4, Math.max(0, Math.floor(Math.log10(x / hand.bb + .1) * 2 + 1))) }), h('b', {}, amt(x))); };
    const from = (e, [x, y], [a, b], ms, delay = 0) => e.animate([{ transform: `translate(${a - x}px, ${b - y}px)`, opacity: .2 }, { transform: 'none', opacity: 1 }], { duration: ms / Math.max(1, speed), delay: delay / speed, easing: 'ease-out', fill: 'backwards' });
    const flip = (e, k) => e.animate([{ transform: 'perspective(400px) rotateY(90deg)', opacity: .3 }, { transform: 'none', opacity: 1 }], { duration: 260, delay: k * 110, easing: 'ease-out', fill: 'backwards' });

    function chances(f, k) {
      if (!prefs.odds || f.open !== 1) return null;
      if (!odds.has(k)) odds.set(k, tableOdds({ street: 'run', board: f.board, board2: f.board2, players: seats.map(s => ({ id: s.i, inHand: true, folded: f.folded[s.i], show: true, cards: s.cards || [] })) }));
      return odds.get(k);
    }
    const made = (s, f) => { // ชนะเพราะคนอื่น fold ไม่บอกชื่อมือ เปิดสองรอบได้มือแบบเดียวกันบอกครั้งเดียว
      if (f.folded.filter(x => !x).length < 2 || f.folded[s.i] || !s.cards?.every(Boolean) || f.board.length < 5) return '';
      return [...new Set([f.board, f.board2].filter(Boolean).map(b => bestHand([...s.cards, ...b]).name))].join(' / ');
    };

    function text(f) {
      if (f.kind === 'deal') return [hand.bomb ? 'Bomb pot' : `Blind ${amt(hand.sb)}/${amt(hand.bb)}`, (hand.ante || hand.each) > 0 && `Ante ${amt(hand.ante || hand.each)}`, tr`${n} คน`].filter(Boolean).join(' · ');
      if (f.kind === 'act') return `${seats[f.who].label} ${f.name}${f.to ? ' ' + amt(f.to) : ''}${f.auto ? ` (${tr`หมดเวลา`})` : ''}`;
      if (f.kind === 'show') return tr`All-in แล้ว เปิดไพ่ดูกัน`;
      if (f.kind === 'street') return STREET[f.street] + (f.second ? ' · ' + tr`รอบที่สอง` : '');
      return seats.filter(s => f.won[s.i]).map(s => tr`${s.label} ได้ ${amt(f.won[s.i])}${made(s, f) && ' · ' + made(s, f)}`).join(', ');
    }

    // วาดใหม่ทั้งแผ่นทุกจังหวะ move = เพิ่งเดินหน้ามาหนึ่งจังหวะ ให้ชิปกับไพ่วิ่ง
    function show(k, move = k === at + 1) {
      k = Math.min(list.length - 1, Math.max(0, k));
      const f = list[k], old = list[k - 1], live = move && k && prefs.anim && !calm.matches, two = !!f.board2, run = chances(f, k), lead = run && Math.max(...Object.values(run).map(l => l[0] + (l[1] || 0)));
      at = k;
      const row = (b, y, was) => { const e = spot([CENTER[0], y], 'hs-board' + (two ? ' twice' : ''), b.map(c => card(c))); if (live) [...e.children].slice(was).forEach(flip); return e; };
      const kids = [h('div', { class: 'hs-felt' }),
        f.board.length > 0 && row(f.board, two ? CENTER[1] - 24 : CENTER[1], old?.board.length), two && row(f.board2, CENTER[1] + 24, old?.board2?.length ?? list.find(x => x.open === 1)?.board.length ?? 0),
        f.pot > 0 && spot(two ? [POT[0], POT[1] + 15] : POT, 'hs-pot', `Pot ${amt(f.pot)}`)];
      for (const s of seats) {
        const [x, y] = place(SEAT, s.slot), i = s.i, out = f.folded[i], face = shown(s, f), was = old && shown(s, old), won = f.kind === 'end' && f.won[i] > 0;
        const tag = won ? '+' + amt(f.won[i]) : f.kind === 'end' && !out ? face ? made(s, f) : '' : run?.[i] ? pct(run[i]) : ['SB', 'BB'].includes(f.tag[i]) ? '' : f.tag[i];
        const cards = out && !face ? null : h('div', { class: 'hs-cards' }, [0, 1].map(j => card(face ? s.cards[j] : null)));
        if (live && face && !was && cards) [...cards.children].forEach((c, j) => s.cards[j] && flip(c, j));
        kids.push(spot([x, y], 'hs-seat' + (s.slot % 5 ? s.slot > 5 ? ' right' : ' left' : '') + (i === hand.me ? ' me' : '') + (out ? ' out' : '') + (f.who === i ? ' now' : '') + (won ? ' won' : ''), cards,
          h('div', { class: 'hs-plate' }, h('span', {}, s.label), h('b', {}, f.left[i] || f.tag[i] !== 'All-in' ? amt(f.left[i]) : 'All-in')),
          h('div', { class: 'hs-tags' }, h('span', { class: i ? '' : 'btn-pos' }, s.pos), tag && !(tag === 'All-in' && !f.left[i]) && h('span', { class: won || (run?.[i] && run[i][0] + (run[i][1] || 0) === lead) ? 'good' : 'does' }, tag))));
        if (f.bet[i]) { const b = chips(s, f.bet[i]); if (live && f.who === i && f.bet[i] > old.bet[i]) from(b, place(BET, s.slot), [x, y], 260); kids.push(b); }
        // ชิปที่ลงไว้วิ่งเข้ากอง หรือกองวิ่งไปหาคนชนะ แล้วหายไป
        const [a, b] = live && !f.bet[i] && old.bet[i] ? [BET, POT] : live && won ? [null, [x, y]] : [];
        if (b) { const c = chips(s, a ? old.bet[i] : f.won[i]), here = a ? place(a, s.slot) : POT, p = place(BET, s.slot); kids.push(c); c.classList.add('fly'); c.animate([{ transform: `translate(${here[0] - p[0]}px, ${here[1] - p[1]}px)` }, { transform: `translate(${b[0] - p[0]}px, ${b[1] - p[1]}px)`, opacity: .3 }], { duration: a ? 320 : 600, easing: 'ease-in', fill: 'both' }).finished.then(() => c.remove(), () => {}); }
      }
      stage.replaceChildren(...kids.filter(Boolean));
      say.textContent = text(f);
      seek.value = k; seek.style.setProperty('--v', (list.length > 1 ? k / (list.length - 1) * 100 : 100) + '%'); seek.setAttribute('aria-valuetext', say.textContent);
      mark();
    }
    function mark() {
      const k = on ? 'pause' : at === list.length - 1 ? 'again' : 'play';
      if (main.dataset.k === k) return;
      main.dataset.k = k; main.replaceChildren(icon(k)); main.setAttribute('aria-label', k === 'pause' ? tr`หยุดชั่วคราว` : k === 'again' ? tr`ดูซ้ำ` : tr`เล่น|ปุ่ม`);
    }
    function next() {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (!el.isConnected || !el.getClientRects().length) return stop(); // ปิดหน้าต่างไปแล้ว
        show(at + 1);
        if (at === list.length - 1) stop(); else next();
      }, WAIT[list[at].kind] / speed);
    }
    function start() { if (at === list.length - 1) show(0); on = true; mark(); next(); }
    function stop() { clearTimeout(timer); on = false; mark(); }
    show(0);
    return { el, start, stop };
  }

  const title = x => tr`มือ #${x.no}`;
  const linkOf = x => `${location.origin}${location.pathname}#h=${encodeHand(x)}`;
  const copyBtn = (cls, url, input) => { const b = h('button', { type: 'button', class: 'btn wide ' + cls, onclick: async () => { try { await navigator.clipboard.writeText(url()); used('share'); b.textContent = tr`คัดลอกแล้ว`; } catch { input?.select(); } } }, tr`คัดลอกลิงก์`); return b; };
  const sendBtn = (cls, url, x) => navigator.share && h('button', { type: 'button', class: 'btn wide ' + cls, onclick: () => navigator.share({ title: title(x), text: tr`ดูมือนี้หน่อย Pot ${fmt(x.pot)}`, url: url() }).then(() => used('share')).catch(() => {}) }, tr`แชร์ไปแอปอื่น`);

  // หน้าต่างแชร์: เลือกได้ว่าจะใส่ชื่อเพื่อนกับไพ่ของเราไหม และกางดูก่อนได้ว่าเพื่อนจะเห็นอะไร
  function share(hand) {
    const back = dlg.open ? [...dlg.querySelector('#dlgBody').childNodes] : [], y = dlg.scrollTop, opt = { names: false, mine: false };
    let cut = hand, view = null;
    const input = h('input', { readonly: true, 'aria-label': tr`ลิงก์ของมือนี้`, onfocus: () => input.select() }), copy = copyBtn(navigator.share ? '' : 'primary', () => linkOf(cut), input), box = h('div', {});
    const look = h('details', { class: 'hs-look', ontoggle: () => draw() }, h('summary', {}, tr`ดูแบบที่เพื่อนจะเห็น`), box);
    const draw = () => {
      cut = hide(hand, opt); input.value = linkOf(cut); copy.textContent = tr`คัดลอกลิงก์`;
      view?.stop(); view = look.open ? player(cut) : null;
      box.replaceChildren(view?.el || '');
      if (!calm.matches) view?.start();
    };
    const toggle = (k, label) => h('label', { class: 'switch' }, label, h('input', { type: 'checkbox', role: 'switch', onchange: e => { opt[k] = e.target.checked; draw(); } }));
    draw();
    openDialog(h('h2', {}, tr`แชร์${title(hand)}`), h('p', { class: 'hint' }, hand.me < 0 ? tr`ใครมีลิงก์ก็เปิดดูได้โดยไม่ต้องเข้าสู่ระบบ ไพ่ที่ไม่ได้เปิดบนโต๊ะไม่อยู่ในลิงก์` : tr`ใครมีลิงก์ก็เปิดดูได้โดยไม่ต้องเข้าสู่ระบบ เห็นไพ่ของคุณ ส่วนไพ่คนอื่นที่ไม่ได้เปิดบนโต๊ะไม่อยู่ในลิงก์`),
      h('div', {}, toggle('names', tr`ซ่อนชื่อเพื่อน`), hand.me >= 0 && toggle('mine', tr`ซ่อนไพ่ของฉัน`)), input, sendBtn('primary', () => linkOf(cut), hand), copy, look,
      back.length > 0 && h('button', { type: 'button', class: 'btn wide', onclick: () => { view?.stop(); openDialog(...back); dlg.scrollTop = y; } }, tr`กลับไปดูมืออื่น`));
    dlg.scrollTop = 0;
  }

  let code = null, now = null;
  function close() { now?.stop(); code = now = null; root.hidden = true; root.replaceChildren(); }
  // เปิดหน้าจากลิงก์ ถูกเรียกซ้ำได้ ลิงก์เดิมไม่เริ่มใหม่
  function open(text) {
    if (code === text) return;
    close();
    code = text; root.hidden = false;
    const hand = decodeHand(text), home = h('button', { type: 'button', class: 'btn wide', onclick: goHome }, tr`เล่นไพ่กับเพื่อนที่ The Final Table`);
    if (!hand) return root.replaceChildren(h('div', { class: 'stackv' }, h('h2', {}, tr`เปิดมือนี้ไม่ได้`), h('p', {}, tr`ลิงก์อาจถูกตัดหรือคัดลอกมาไม่ครบ ขอลิงก์จากเพื่อนใหม่อีกครั้ง`), home));
    document.title = `${title(hand)} · The Final Table`;
    now = player(hand);
    root.replaceChildren(h('header', {}, h('h2', {}, title(hand)), langs()), now.el, h('div', { class: 'stackv hs-more' }, sendBtn('', () => linkOf(hand), hand) || copyBtn('', () => linkOf(hand)), home));
    if (!calm.matches) now.start();
  }
  return { open, close, share };
}

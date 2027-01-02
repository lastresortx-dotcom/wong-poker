// หน้าก่อนเข้าห้อง: เลือกว่าจะเล่นหรือดูอย่างเดียว ถ้าจะเล่นได้อ่านกติกาของห้องนั้นก่อนกดตกลง
import { tr } from './lang.js';

const fmt = n => Number(n).toLocaleString('en-US');

// lines(cfg) = รายการกติกา, table(cfg, level) = ตาราง blind, prize(g), start(g) = ข้อความเงินรางวัลและเวลาเริ่ม
export function gateUI({ h, root, lines, table, prize, start, onPick, onBack }) {
  let g = null, pick = null, key = '';

  function facts(c) {
    const tour = c.mode === 'tournament', rake = tour ? c.feePct : c.rakePct;
    return h('dl', { class: 'facts' }, [
      [tour ? tr`ชิปเริ่มต้น` : tr`ชิปต่อการซื้อหนึ่งครั้ง`, fmt(c.stack)],
      [tour ? tr`Blind เริ่มที่` : 'Blind', `${fmt(c.sb)}/${fmt(c.sb * 2)}`],
      tour && [tr`Blind ขึ้นทุก`, tr`${c.levelMin} นาที`],
      [tr`เวลาคิดต่อตา`, tr`${c.turnSec} วินาที`],
      tour && c.buyIn > 0 && [tr`ค่าเข้า`, fmt(c.buyIn)],
      (!tour || c.buyIn > 0) && ['Rake', rake ? rake + '%' : tr`ไม่หัก`],
    ].filter(Boolean).map(([k, x]) => h('div', {}, h('dt', {}, k), h('dd', {}, x))));
  }

  function state() {
    const n = g.names.length, now = g.phase === 'playing', tour = g.cfg.mode === 'tournament';
    const at = g.phase === 'lobby' ? tr`ยังไม่เริ่ม` : g.phase === 'finished' ? tr`ทัวร์รอบนี้จบแล้ว` : tour ? tr`กำลังเล่น level ${g.level + 1} blind ${fmt(g.sb)}/${fmt(g.bb)}` : tr`กำลังเล่นอยู่`;
    return [h('p', {}, h('b', {}, at), start(g) && ` · ${start(g)}`), h('p', { class: 'hint' }, n ? tr`${now ? tr`เหลือในโต๊ะ` : tr`มาแล้ว`} ${n} คน: ${g.names.join(', ')}` : tr`ยังไม่มีคนนั่ง`)];
  }

  function draw() {
    const c = g.cfg, tour = c.mode === 'tournament', { canPlay, full, canWatch } = g;
    if (!pick || (pick === 'play' && !canPlay)) pick = canPlay ? 'play' : 'watch'; // ปิดรับไประหว่างที่อ่านอยู่
    const open = root.querySelector('details')?.open, focus = root.contains(document.activeElement) && document.activeElement.dataset.k;
    const option = (id, title, text, off) => h('label', {}, h('input', { type: 'radio', name: 'gate', 'data-k': id, checked: pick === id, disabled: off, onchange: () => { pick = id; draw(); } }), h('span', {}, h('b', {}, title), text));
    const list = lines(c), play = pick === 'play';
    root.replaceChildren(
      h('h1', {}, tr`ห้อง ${g.code}`), h('div', { class: 'gatenow' }, h('p', {}, tour ? 'Tournament' : 'Cash game'), state()),
      h('p', { id: 'gateNote', class: 'warnbox', role: 'status', hidden: true }),
      h('fieldset', { class: 'modes' }, h('legend', { class: 'sr' }, tr`จะเล่นหรือดู`),
        option('play', tr`เล่น|เลือกก่อนเข้าห้อง`, !canPlay ? g.phase === 'finished' ? tr`รอเจ้าห้องเริ่มรอบใหม่` : g.ranking ? tr`กำลังดูอันดับของเดือน รอสักครู่` : c.final && g.phase === 'lobby' ? tr`เฉพาะ 10 อันดับแรกของเดือน` : tr`ทัวร์นี้ปิดรับแล้ว` : full ? tr`โต๊ะเต็ม ต่อคิวรอที่ว่าง` : tr`ได้ที่นั่งและชิปเลย`, !canPlay),
        option('watch', tr`ดูอย่างเดียว`, canWatch ? tr`ไม่กินที่นั่ง ส่งอีโมจิเชียร์ได้` : tr`ผู้ชมเต็มแล้ว`, !canWatch)),
      play ? h('section', { class: 'sheet' }, h('h2', {}, tour ? tr`กติกาของทัวร์นี้` : tr`กติกาของห้องนี้`), facts(c), (g.money?.pool > 0 || g.money?.tix > 0) && h('p', {}, prize(g)),
        list.length > 0 && h('ul', { class: 'lines' }, list.map(x => h('li', {}, x))),
        tour && h('details', { open }, h('summary', {}, tr`ตาราง blind`), table(c, g.phase === 'playing' ? g.level : null)))
        : h('p', { class: 'hint' }, tr`เห็นไพ่กลางกับไพ่ที่เปิดแล้ว พิมพ์คุยไม่ได้`, canPlay && ' ' + tr`ถ้าเปลี่ยนใจ ลงเล่นทีหลังได้ตราบใดที่ยังเปิดรับ`),
      h('div', { class: 'gatego' }, h('button', { class: 'btn', 'data-k': 'back', onclick: onBack }, tr`กลับ`),
        h('button', { class: 'btn primary', 'data-k': 'go', disabled: play ? !canPlay : !canWatch, onclick: () => onPick(!play) }, !play ? tr`เข้าไปดู` : full ? tr`รับทราบกติกา ต่อคิว` : tr`รับทราบกติกา เข้าเล่น`)));
    if (focus) root.querySelector(`[data-k="${focus}"]`)?.focus({ preventScroll: true });
  }

  return {
    get on() { return !!g; },
    show(next, code) { // เจ้าห้องส่งข้อมูลใหม่มาเรื่อยๆ วาดใหม่เฉพาะตอนที่เปลี่ยน คนที่อ่านอยู่จะได้ไม่สะดุด
      const k = JSON.stringify(next);
      if (g && k === key) return;
      if (!g) { pick = null; root.replaceChildren(); scrollTo(0, 0); }
      if (g?.ranking && !next.ranking) pick = null; // เพิ่งรู้อันดับ เลือกให้ใหม่
      g = { ...next, code }; key = k;
      root.hidden = false;
      draw();
    },
    note(text) { const el = root.querySelector('#gateNote'); if (el) { el.textContent = text; el.hidden = !text; } },
    close() { g = null; root.hidden = true; root.replaceChildren(); },
  };
}

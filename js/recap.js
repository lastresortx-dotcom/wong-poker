// ไฮไลต์หลังจบทัวร์: มือเด่นอย่างละหนึ่งมือ และฉายาของแต่ละคน คิดบนเครื่องเจ้าห้อง แล้วส่งให้ดูทั้งโต๊ะ
import { bb, num } from './rank.js';
import { pictureDialog } from './picture.js';

// ---------- คิดตัวเลข (ไม่ยุ่งกับหน้าจอ) ----------

const FEW = 10; // เล่นไม่ถึงเท่านี้มือ ยังไม่ตัดสินสไตล์
const rate = (n, h) => h >= FEW ? n / h : 0;
const pc = (n, h) => Math.round(n * 100 / h) + '%';

// [ฉายา, ค่าที่ใช้เทียบ (0 = ไม่เข้าเกณฑ์), เหตุผล] เรียงตามความสำคัญ คนละหนึ่งฉายา และต้องเป็นที่หนึ่งของเรื่องนั้นจริง
const NICKS = [
  ['ราชา Bubble', p => p.bubble ? 1 : 0, () => 'ตกรอบก่อนถึงเงินแค่คนเดียว'],
  ['นักล่า', p => p.kos >= 2 ? p.kos : 0, p => `น็อกไป ${num(p.kos)} คน`],
  ['สายเปย์', p => p.buys >= 2 ? p.buys : 0, p => `ซื้อใหม่ ${num(p.buys)} ครั้ง`],
  ['ดีลเลอร์ไม่รัก', p => p.luck <= -2000 ? -p.luck : 0, p => `ตอน all-in ได้น้อยกว่าที่ควร ${bb(-p.luck)}`],
  ['ลูกรักดีลเลอร์', p => p.luck >= 2000 ? p.luck : 0, p => `ตอน all-in ได้มากกว่าที่ควร ${bb(p.luck)}`],
  ['เจ้าพ่อ All-in', p => p.a >= 3 ? p.a : 0, p => `all-in ${num(p.a)} ครั้ง`],
  ['เครื่องจักร Raise', p => rate(p.r, p.h) >= .25 ? p.r / p.h : 0, p => `raise ก่อน flop ${pc(p.r, p.h)} ของมือที่เล่น`],
  ['ขอเล่นด้วย', p => rate(p.v, p.h) >= .45 ? p.v / p.h : 0, p => `ลงเงินเล่น ${pc(p.v, p.h)} ของมือที่ได้`],
  ['สายหิน', p => p.h >= FEW && p.v / p.h <= .2 ? 1 - p.v / p.h : 0, p => `ลงเงินเล่นแค่ ${pc(p.v, p.h)} ของมือที่ได้`],
  ['เจ้าของโต๊ะ', p => p.h >= FEW ? p.w : 0, p => `ชนะมากสุด ${num(p.w)} มือ`],
  ['มาไวไปไว', (p, d) => d.entries >= 4 && p.place === d.entries ? 1 : 0, () => 'ตกรอบคนแรก'],
];

export function nicknames(doc) {
  const list = Object.entries(doc.players).map(([pid, p]) => ({ pid, ...p })), out = new Map();
  for (const [title, val, why] of NICKS) {
    const max = Math.max(...list.map(p => val(p, doc))), p = max > 0 && list.find(x => val(x, doc) === max && !out.has(x.pid));
    if (p) out.set(p.pid, { pid: p.pid, name: p.name, place: p.place, title, why: why(p) });
  }
  return [...out.values()].sort((a, b) => a.place - b.place);
}

// doc = ผลจาก gameDoc
export const recapOf = doc => ({
  at: doc.end, entries: doc.entries, hands: doc.hands, nicks: nicknames(doc),
  podium: Object.values(doc.players).filter(p => p.place <= 3).sort((a, b) => a.place - b.place).map(p => ({ name: p.name, place: p.place, ...(doc.prizes && { get: p.prize + p.won }) })),
  top: Object.fromEntries(Object.entries(doc.top).map(([k, l]) => [k, l[0] || null])),
});

// ---------- หน้าจอ ----------

const WHEN = { 0: 'ก่อน flop', 3: 'ตอน flop', 4: 'ตอน turn' };
const KINDS = [
  ['best', 'ไพ่ใหญ่สุด', x => x.hand],
  ['pot', 'Pot ใหญ่สุด', x => bb(x.pot), x => x.rows.find(r => r.name === x.name)?.hand ? '' : 'ชนะโดยไม่ต้องเปิดไพ่'],
  ['beat', 'Bad beat', x => `นำ ${Math.floor(x.val / 10)}% แล้วแพ้`, x => `นำอยู่${WHEN[x.at]}`],
  ['draw', 'Draw ไม่ติด', x => `พลาด ${x.outs[0]} outs`, x => `ตอน flop มีไพ่ช่วย ${x.outs[0]} ใบ ตอน turn ${x.outs[1]} ใบ แต่ไม่มาสักใบ`],
];

export function recapUI({ h, tiny, signed, openDialog, myId }) {
  const cards = text => text.split(' ').filter(Boolean).map(tiny);
  const hand = ([key, title, big, more], x) => h('section', { class: 'moment' },
    h('h3', {}, title), h('p', { class: 'what' }, h('b', {}, big(x)), ' ', h('span', {}, x.name)), more?.(x) && h('p', {}, more(x)),
    x.board && h('p', { class: 'flop' }, cards(x.board)),
    h('ul', {}, [...x.rows].sort((a, b) => b.net - a.net).slice(0, 4).map(r => h('li', { class: r.pid === x.pid && key !== 'pot' ? 'star' : '' },
      h('span', {}, r.name, r.hand && h('small', {}, r.hand)), h('span', {}, cards(r.cards)), signed(Math.round(r.net / 100))))),
    h('small', {}, `มือ #${x.no} · ได้เสียเป็น BB${key === 'pot' ? '' : ` · pot ${bb(x.pot)}`}`));

  // ข้อมูลชุดเดียวกับหน้าจอ จัดให้พอดีรูป (มือละไม่เกิน 3 คน เจ้าของเรื่องต้องอยู่ด้วย)
  const forPicture = r => ({
    sub: [r.at && new Date(r.at).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' }), `${num(r.entries)} คน`, `เล่นไป ${num(r.hands)} มือ`].filter(Boolean).join(' · '),
    podium: (r.podium || []).map(p => ({ ...p, get: p.get > 0 ? num(p.get) : '' })),
    moments: KINDS.filter(([k]) => r.top[k]).map(([key, title, big, more]) => {
      const x = r.top[key], rows = [...x.rows].sort((a, b) => b.net - a.net), three = rows.slice(0, 3), star = rows.find(p => p.pid === x.pid);
      if (star && !three.includes(star)) three[2] = star;
      return { title, big: big(x), name: x.name, more: more?.(x) || '', board: x.board ? x.board.split(' ').filter(Boolean) : [], foot: `มือ #${x.no} · ได้เสียเป็น BB${key === 'pot' ? '' : ` · pot ${bb(x.pot)}`}`,
        rows: three.map(p => ({ name: p.name, hand: p.hand || '', cards: p.cards.split(' ').filter(Boolean), net: Math.round(p.net / 100), star: p.pid === x.pid && key !== 'pot' })) };
    }),
    nicks: r.nicks, foot: location.host + location.pathname.replace(/\/$/, ''),
  });
  const saveBtn = r => {
    const b = h('button', { class: 'btn primary wide', onclick: async () => {
      b.disabled = true; b.textContent = 'กำลังทำรูป…';
      try { await pictureDialog({ h, openDialog }, forPicture(r), `final-table-${new Date(r.at || Date.now()).toLocaleDateString('sv')}.png`); }
      catch (e) { console.error(e); b.disabled = false; b.textContent = 'ทำรูปไม่ได้ ลองอีกครั้ง'; }
    } }, 'บันทึกเป็นรูป');
    return b;
  };

  return r => {
    const got = KINDS.filter(([k]) => r.top[k]), none = KINDS.filter(([k]) => !r.top[k]).map(k => k[1]);
    openDialog(h('h2', {}, 'ไฮไลต์ของทัวร์'), h('p', { class: 'hint' }, `${num(r.entries)} คน เล่นไป ${num(r.hands)} มือ`), saveBtn(r),
      ...got.map(k => hand(k, r.top[k[0]])),
      none.length > 0 && h('p', { class: 'hint' }, `ทัวร์นี้ไม่มี: ${none.join(', ')}`),
      r.nicks.length > 0 && h('section', { class: 'nicks' }, h('h3', {}, 'ฉายาประจำทัวร์'),
        h('ul', {}, r.nicks.map(x => h('li', { class: x.pid === myId() ? 'me' : '' }, h('b', {}, x.title), h('span', {}, x.name), h('small', {}, x.why))))));
    document.getElementById('dlg').scrollTop = 0;
  };
}

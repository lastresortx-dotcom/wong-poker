// หน้า "วิเคราะห์มือ": ดูมือของตัวเองหลังเลิกเล่น บอกว่าตรงไหนเล่นดี ตรงไหนพลาด เพราะอะไร (ตัวตัดสินอยู่ใน coach.js)
import * as cloud from './cloud.js';
import { readHands } from './hands.js';
import { flopSpot, replay, review } from './coach.js';
import { loadFlop } from './flop.js';
import { jamTable } from './train.js';
import { equityTable, prizesOf } from './icm.js';
import { FEW, readStyle, sumStyle, usualOf } from './style.js';
import { locale, tr } from './lang.js';

const DAYS = 90; // เลือกดูเกมย้อนหลังได้กี่วัน
const TOP = 3; // โชว์มือที่พลาดหนักสุดกี่มือ
const STREET = ['Preflop', 'Flop', 'Turn', 'River'];
const num = n => n.toLocaleString('en-US'), one = n => num(Math.round(n * 10) / 10), pct = x => Math.round(x * 100);
const GRADE = { miss: () => tr`พลาด`, soft: () => tr`พอได้`, good: () => tr`เล่นดี`, right: () => tr`ถูกแล้ว`, edge: () => tr`ก้ำกึ่ง` };

// พลาดแบบไหน ไว้นับรวมทั้งเกม
const KINDS = { tight: () => tr`fold แน่นไป`, loose: () => tr`จ่ายเงินตามหลวมไป`, passive: () => tr`ไม่ raise หรือ bet ทั้งที่ควร`, wild: () => tr`bet หรือ raise ทั้งที่ไม่ควร`, size: () => tr`ขนาด bet หรือ raise ไม่พอดี` };
export function kindOf(s, a) {
  if (s.small || s.big || s.huge || s.src === 'small' || s.sizing) return 'size';
  if (a.kind === 'fold') return 'tight';
  if (s.best === 'fold') return a.kind === 'raise' ? 'wild' : 'loose';
  return a.kind === 'raise' ? 'wild' : 'passive';
}

// สไตล์ของทั้งเกมเป็นประโยค (รหัสจาก readStyle)
const STYLE = {
  few: () => tr`เกมนี้ไม่ถึง ${FEW} มือ ยังน้อยไปที่จะบอกสไตล์`, fine: () => tr`ลงเงินเล่นและ raise อยู่ในช่วงทั่วไป`,
  loose: () => tr`ลงเงินเล่นบ่อยกว่าทั่วไป ลองทิ้งมืออ่อนเพิ่ม โดยเฉพาะตอนนั่งต้นๆ`, tight: () => tr`ลงเงินเล่นน้อยกว่าทั่วไป ตอนนั่งท้ายๆ เปิดได้กว้างกว่านี้`,
  wild: () => tr`raise ก่อน flop บ่อยกว่าทั่วไป คนที่จับทางได้จะสู้กลับบ่อยขึ้น`, passive: () => tr`ส่วนใหญ่ call มากกว่า raise มือที่ดีพอจะเล่น มักควร raise`,
};

// เหตุผลเป็นประโยค: a = สิ่งที่เราทำ, s = ผลตัดสินของตานั้น
export function why(s, a) {
  const out = [], went = a.kind !== 'fold', ok = s.k === 'good' || s.k === 'right', x = s.stack && one(s.stack);
  const did = { fold: 'fold', check: 'check', call: 'call', raise: a.top ? 'raise' : 'bet' }[a.kind];
  if (s.src === 'free') out.push(tr`ไม่มีใครลงเงิน check ดูต่อได้ฟรี ไม่ต้อง fold`);
  else if (s.src === 'small' && s.street === 3) out.push(tr`bet แค่ ${pct(s.mine)}% ของ pot เล็กไป ถ้าไพ่ดีก็ได้เงินน้อย ถ้า bluff เขาก็ไม่ fold ควรอย่างน้อย 1 ใน 3 ของ pot`);
  else if (s.src === 'small') out.push(tr`bet แค่ ${pct(s.mine)}% ของ pot เล็กไป คนที่ลุ้นไพ่อยู่ตามได้สบาย ควรอย่างน้อย 1 ใน 3 ของ pot`);
  else if (s.src === 'jam') {
    out.push(s.call ? tr`เขา all-in โดยมีชิปลุ้นกัน ${x} BB` : tr`ชิป ${x} BB มีคนข้างหลังอีก ${s.behind} คน`);
    if (s.k === 'edge') out.push(tr`มือนี้เล่นหรือ fold ก็ใกล้เคียงกัน`);
    else if (s.ev == null) out.push(s.best === 'fold' ? tr`มือนี้อ่อนไป ควร fold` : tr`มือนี้ควร all-in ไปเลย ดีกว่าลงเบาๆ`);
    else if (s.best === 'play') out.push(s.call ? went ? tr`call ถูกแล้ว ดีกว่า fold ราว ${one(s.ev)} BB` : tr`ควร call ดีกว่า fold ราว ${one(s.ev)} BB` : went ? tr`all-in ถูกแล้ว ดีกว่า fold ราว ${one(s.ev)} BB` : tr`ควร all-in ดีกว่า fold ราว ${one(s.ev)} BB`);
    else out.push(went ? tr`ควร fold มือนี้ลงเงินแล้วเสียเฉลี่ย ${one(-s.ev)} BB` : tr`fold ถูกแล้ว`);
  } else if (s.src === 'open') {
    if (s.big) out.push(tr`เปิดถึง ${one(s.big)} BB ใหญ่ไป ปกติ 2–3 BB ก็พอ`);
    else if (s.limp) out.push(s.best === 'fold' ? tr`มือนี้อ่อนไปสำหรับตำแหน่งนี้ ควร fold` : s.k === 'edge' ? tr`ลงเบาจาก small blind ทำได้` : tr`ถ้าจะเล่นมือนี้ ควร raise เปิด แทนการ call เข้าไปเฉยๆ`);
    else if (s.k === 'edge') out.push(tr`มือนี้อยู่ขอบตาราง เปิดหรือ fold ก็ได้`);
    else if (ok) out.push(went ? tr`เปิดมือนี้จากตำแหน่งนี้ถูกแล้ว` : tr`มือนี้อ่อนไปสำหรับตำแหน่งนี้ fold ถูกแล้ว`);
    else out.push(went ? tr`มือนี้อ่อนไปสำหรับตำแหน่งนี้ ควร fold` : tr`มือนี้แข็งพอจะ raise เปิดจากตำแหน่งนี้`);
  } else if (s.src === 'limp') {
    if (s.best === 'check') out.push(tr`มือนี้อ่อนไปที่จะ raise check ดู flop ฟรีดีกว่า`);
    else if (s.small) out.push(tr`มีคนลงเบามาก่อน ${s.limps} คน raise ${one(s.small)} BB เล็กไป ควรราว ${s.want} BB`);
    else if (ok) out.push(a.kind === 'check' ? tr`check ดู flop ฟรี ถูกแล้ว` : went ? tr`raise ใส่คนที่ลงเบามา ถูกแล้ว` : tr`มือนี้อ่อนไป fold ถูกแล้ว`);
    else out.push(s.best === 'fold' ? tr`มือนี้อ่อนไป ถึงจะลงถูกก็ควร fold` : tr`มือแข็งแบบนี้ควร raise ราว ${s.want} BB`);
  } else if (s.src === 'pre') {
    if (s.small) out.push(tr`raise กลับแค่ ${one(s.small)} เท่า เล็กไป เขาตามได้สบาย ควรราว 3 เท่า`);
    else if (ok) out.push(went ? tr`raise กลับด้วยมือแข็ง ถูกแล้ว` : s.raises > 1 ? tr`raise ซ้อนกันแล้ว fold ถูกแล้ว` : tr`มือนี้อ่อนไปที่จะสู้ raise fold ถูกแล้ว`);
    else if (s.k === 'soft' && s.best === 'fold') out.push(tr`raise ซ้อนกันแล้ว มือแบบนี้ส่วนใหญ่ fold ดีกว่า`);
    else if (s.best === 'fold') out.push(s.raises > 1 ? tr`raise ซ้อนกันแล้ว มือนี้อ่อนไป ควร fold` : tr`มือนี้อ่อนไปที่จะสู้ raise ควร fold`);
    else out.push(tr`มือแข็งแบบนี้ไม่ควร fold ควร raise กลับ`);
  } else if (s.src === 'rfi') {
    out.push(tr`${s.from} raise เปิดมา คุณอยู่ ${s.seat}`);
    if (s.open) out.push(tr`เขาเปิดใหญ่ (${one(s.open)} BB) ต้องเล่นแน่นขึ้น`);
    if (s.huge) out.push(tr`all-in ${one(s.huge)} BB ใหญ่ไป มือที่แย่กว่าจะทิ้งหมด ควร raise กลับราว 3 เท่า`);
    else if (s.small) out.push(tr`raise กลับแค่ ${one(s.small)} เท่า เล็กไป เขาตามได้สบาย ควรราว 3 เท่า`);
    else if (s.best === 'fold') out.push(went ? s.near ? tr`มือนี้อ่อนไปนิดสำหรับตำแหน่งนี้ ส่วนใหญ่ควร fold` : tr`มือนี้อ่อนไปที่จะสู้ raise ควร fold`
      : s.k === 'good' ? tr`มือนี้เปิดเองได้ แต่ไม่พอเมื่อมีคน raise ก่อน fold ถูกแล้ว` : tr`มือนี้อ่อนไปที่จะสู้ raise fold ถูกแล้ว`);
    else if (s.best === 'any') out.push(tr`มือนี้อยู่ขอบตาราง เล่นหรือ fold ก็ได้`);
    else if (!went) out.push(s.best === 'call' ? s.k === 'edge' ? tr`มือนี้ call ได้ แต่ fold ก็ไม่เสียมาก` : tr`มือนี้ call ได้ ไม่ต้อง fold` : s.best === 'raise' ? tr`มือแข็งแบบนี้ไม่ควร fold ควร raise กลับ` : tr`มือนี้แข็งพอจะ call หรือ raise กลับ ไม่ควร fold`);
    else if (a.kind === 'raise') out.push(s.best === 'call' ? tr`มือนี้ส่วนใหญ่ call ดีกว่า raise กลับได้บ้าง` : tr`raise กลับด้วยมือนี้ถูกแล้ว`);
    else out.push(s.best === 'raise' ? tr`มือนี้ raise กลับดีกว่า call เฉยๆ` : tr`call ด้วยมือนี้ถูกแล้ว`);
  } else if (s.src === 'odds') {
    out.push(tr`จ่าย ${one(s.cost)} BB ลุ้นกอง ${one(s.prize)} BB ต้องชนะ ${pct(s.need)}% มือนี้ชนะราว ${span(s.eq)}`);
    if (s.k === 'edge') out.push(tr`ใกล้เส้นคุ้ม ขึ้นกับว่าเขาเล่นแน่นแค่ไหน`);
    else out.push(ok ? went ? tr`ลงเงินถูกแล้ว` : tr`fold ถูกแล้ว` : s.best === 'fold' ? tr`ไม่คุ้ม ควร fold` : tr`คุ้ม ไม่ควร fold`);
  } else if (s.src === 'river' || s.src === 'turn') {
    const best = s.best === 'bet' ? s.allIn ? tr`all-in` : tr`bet ราว ${pct(s.part)}% ของ pot` : s.best === 'raise' ? s.allIn ? tr`raise all-in` : tr`raise เป็นราว ${one(s.to)} BB` : s.best;
    const turn = s.src === 'turn', pick = ok ? s.chose : s.best;
    if (turn) out.push(s.need ? tr`ต้องชนะ ${pct(s.need)}% ถ้าเปิดไพ่ถึง river มือนี้ชนะราว ${span(s.eq)}` : tr`ถ้าเปิดไพ่ถึง river มือนี้ชนะราว ${span(s.eq)}`);
    else out.push(s.need ? tr`ต้องชนะ ${pct(s.need)}% มือนี้ชนะราว ${span(s.eq)}` : tr`มือนี้ชนะราว ${span(s.eq)}`);
    if (turn && s.k !== 'edge' && pick === 'call' && s.eq[1] < s.need) out.push(tr`ยังไม่ถึงราคา แต่ถ้าไพ่มาจะได้เงินเพิ่มที่ river`);
    if (turn && s.k !== 'edge' && pick === 'fold' && s.eq[0] > s.need) out.push(tr`ดูเหมือนถึงราคา แต่ยังต้องเจอ bet ต่อที่ river`);
    if (s.k === 'edge') out.push(tr`แต่ละทางใกล้เคียงกัน`);
    else if (ok) out.push(tr`${did} ถูกแล้ว`);
    else if (s.bluff) out.push(turn ? tr`ไพ่ยังเป็นรอง แต่ตรงนี้เป็นจังหวะ bluff ที่ดี (${best}) ถ้าคิดว่าเขายอม fold` : tr`เปิดไพ่น่าจะแพ้ แต่ตรงนี้เป็นจังหวะ bluff ที่ดี (${best}) ถ้าคิดว่าเขายอม fold`);
    else out.push(s.sizing && a.kind === 'raise' ? s.part > s.mine ? tr`ลงเล็กไป ควร ${best}` : tr`ลงใหญ่ไป ควร ${best}` : tr`ควร ${best} แทนการ ${did}`);
  }
  else if (s.src === 'flop') {
    out.push(tr`ถ้าเปิดไพ่ถึง river มือนี้ชนะราว ${span(s.eq)}`);
    if (s.k === 'edge') out.push(tr`check หรือ bet ใกล้เคียงกัน`);
    else if (ok) out.push(tr`${did} ถูกแล้ว`);
    else if (s.bluff) out.push(tr`ไพ่ยังเป็นรอง แต่ตรงนี้เป็นจังหวะ bluff ที่ดี (${s.best}) ถ้าคิดว่าเขายอม fold`);
    else out.push(tr`ควร ${s.best} แทนการ ${did}`);
  }
  if (s.src === 'jam' && s.money) out.push(tr`คิดจากเงินรางวัลและชิปจริงของทุกคน`);
  if (s.src === 'odds' && s.money && s.need - s.chip >= .02) out.push(tr`ถ้านับแค่ชิป ชนะ ${pct(s.chip)}% ก็พอ แต่ชิปที่เสียมีค่ากว่าชิปที่ได้เมื่อคิดเป็นเงินรางวัล`);
  if (s.src === 'odds' && s.money && s.chip - s.need >= .02) out.push(s.heads ? tr`ถ้านับแค่ชิปต้องชนะ ${pct(s.chip)}% แต่มีค่าหัวให้ จึงตามได้หลวมขึ้น` : tr`ถ้านับแค่ชิปต้องชนะ ${pct(s.chip)}% แต่ถ้ามีคนตกรอบ อันดับคุณขยับขึ้นด้วย`);
  if (s.icm) out.push(tr`ใกล้ได้เงินรางวัล fold แน่นกว่าปกติได้`);
  if (s.ko) out.push(tr`มีค่าหัวให้ลุ้น call หลวมกว่าปกติได้`);
  return out;
}
const span = ([a, b]) => pct(a) === pct(b) ? pct(a) + '%' : `${pct(a)}–${pct(b)}%`;

export function coachUI({ h, tiny, openDialog, share, onSignedOut }) {
  let run = 0, table = null, eq = null;
  const done = new Map(); // เกมที่วิเคราะห์แล้ว เปิดซ้ำไม่ต้องคิดใหม่
  const none = text => h('p', { class: 'hint' }, text), wait = ms => new Promise(r => setTimeout(r, ms));
  const when = g => new Date(g.at).toLocaleDateString(locale(), { day: 'numeric', month: 'short' }) + ' ' + new Date(g.at).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
  const signed = (n, bb) => { const x = Math.round(n / bb * 10) / 10; return h('b', { class: x > 0 ? 'up' : x < 0 ? 'down' : '' }, (x > 0 ? '+' : x < 0 ? '−' : '') + num(Math.abs(x)) + ' BB'); };

  // คิดทีละนิดระหว่างที่หน้าต่างยังเปิดอยู่
  async function analyse(id, hands, info, alive, tell) {
    if (done.has(id)) return done.get(id);
    table ??= jamTable((await import('./jam.js')).default);
    eq ??= equityTable((await import('./eq2.js')).default);
    const out = [], cards = hand => hand.board.slice(0, 3).map(c => '23456789TJQKA'.indexOf(c[0]) * 4 + 'shdc'.indexOf(c[1]));
    const flops = hands.map(hand => { try { return flopSpot(hand) && loadFlop(cards(hand)).catch(() => null); } catch (e) { console.error(e); return null; } }); // โหลดพร้อมกันไว้ก่อน โหลดไม่ได้ก็แค่ไม่ตัดสินจุดนั้น
    for (const [i, hand] of hands.entries()) {
      const flop = await flops[i];
      if (!alive()) return null;
      const job = review(hand, { jam: table, eq, ...info, flop });
      let r = null;
      try {
        for (let end = performance.now() + 20; ;) {
          const x = job.next();
          if (x.done) { r = x.value; break; }
          if (performance.now() > end) { tell(i); await wait(0); if (!alive()) return null; end = performance.now() + 20; }
        }
      } catch (e) { console.error(e); r = { spots: [], k: null, lost: 0 }; } // มือเดียวพังต้องไม่ทำให้ทั้งเกมดูไม่ได้
      out.push({ h: hand, line: replay(hand), ...r });
    }
    done.set(id, out);
    return out;
  }

  const badge = k => h('i', { class: 'grade is-' + (k || 'none') }, k ? GRADE[k]() : '–');
  // จุดที่หนักสุดของมือนั้นในบรรทัดเดียว
  const heavy = s => s.k === 'miss' ? 100 + (s.lost ?? 1) * 10 : s.k === 'soft' ? 1 + (s.lost ?? .1) : 0;
  function worst(x) {
    const s = [...x.spots].sort((a, b) => heavy(b) - heavy(a))[0], a = x.line.find(y => y.at === s.at);
    return h('span', { class: 'worst' }, h('b', {}, STREET[a.street]), ' ', KINDS[kindOf(s, a)](), s.lost > .05 && ' · ' + tr`เสียราว ${one(s.lost)} BB`);
  }
  function handCard(x, open, brief) {
    const { h: g, line, spots } = x, me = g.seats[g.me], bb = n => one(n / g.bb), at = i => g.seats[i], board = [[], g.board.slice(0, 3), g.board.slice(3, 4), g.board.slice(4, 5)];
    const act = a => { const to = a.kind === 'fold' || a.kind === 'check' ? '' : ' ' + bb(a.to), name = { fold: 'fold', check: 'check', call: 'call', raise: a.top ? 'raise' : 'bet' }[a.kind]; return name + to + (a.allIn ? ' (all-in)' : ''); };
    const streets = STREET.map((name, k) => {
      const acts = line.filter(a => a.street === k);
      if (!acts.length && !board[k].length) return null;
      const parts = [];
      let run_ = [];
      const flush = () => { if (run_.length) parts.push(h('p', { class: 'others' }, run_.join(', '))); run_ = []; };
      for (const a of acts) {
        if (a.who !== g.me) { run_.push(`${at(a.who).name} (${at(a.who).pos}) ${act(a)}`); continue; }
        flush();
        const s = spots.find(y => y.at === a.at);
        parts.push(h('div', { class: 'mine-act' }, h('p', {}, h('b', {}, tr`คุณ` + ' ' + act(a)), ' ', a.auto ? h('small', {}, tr`หมดเวลา`) : s?.k ? badge(s.k) : null, ' ', s?.lost > .05 && h('small', {}, tr`เสียราว ${one(s.lost)} BB`)),
          s?.k && h('p', {}, why(s, a).join(' · '))));
      }
      flush();
      return h('section', {}, h('h4', {}, name, ' ', board[k].map(tiny), acts.length > 0 && h('small', {}, tr`Pot ${bb(acts[0].pot)} BB`)), parts);
    });
    const shown = g.seats.filter((s, i) => i !== g.me && s.cards), fine = ['good', 'right'].includes(x.k) && me.net < -5 * g.bb;
    return h('details', { class: 'past coached', open }, h('summary', {}, badge(x.k), h('span', { class: 'pair' }, me.cards.map(tiny)), h('small', {}, me.pos, ' #' + g.no), signed(me.net, g.bb), brief && worst(x)),
      fine && h('p', { class: 'cheer' }, tr`ตัดสินใจถูกแล้ว แค่ไพ่ไม่เข้าข้าง`),
      !x.k && none(tr`มือนี้ยังตัดสินให้ไม่ได้`),
      streets, shown.length > 0 && h('p', { class: 'others' }, tr`ไพ่ที่เปิด: `, shown.map(s => h('span', { class: 'shown' }, s.name + ' ', s.cards.map(c => c ? tiny(c) : h('span', { class: 'tiny hid' }, '?')), ' '))),
      h('button', { class: 'btn small', onclick: () => share(g) }, tr`แชร์มือนี้`));
  }

  // ของตัวเองเท่านั้น: เกมนี้เทียบกับ 90 วันของเรา และช่วงทั่วไปตามจำนวนคนบนโต๊ะ
  function styleBox(id, list, games) {
    const now = games.find(g => g.id === id) || sumStyle([]), all = sumStyle(games), usual = usualOf(list.map(x => x.h));
    const part = (a, b) => b ? pct(a / b) + '%' : '–', range = ([a, b]) => `${pct(a)}–${pct(b)}%`;
    const row = (name, hint, f, u) => h('tr', {}, h('td', {}, name, h('small', {}, hint)), h('td', {}, h('b', {}, f(now))), h('td', {}, f(all)), h('td', {}, u ? range(u) : '–'));
    return h('section', { class: 'mystyle' }, h('table', { class: 'rank' }, h('thead', {}, h('tr', {}, ['', tr`เกมนี้`, tr`${DAYS} วัน`, tr`ทั่วไป`].map(x => h('th', {}, x)))), h('tbody', {},
        row('VPIP', tr`ลงเงินเล่นเองก่อน flop`, x => part(x.v, x.h), usual?.v), row('PFR', tr`raise ก่อน flop`, x => part(x.r, x.h), usual?.r), row(tr`ชนะตอนเปิดไพ่`, tr`จากมือที่เล่นจนเปิดไพ่`, x => part(x.sw, x.s)))),
      h('p', {}, readStyle(now, usual).map(k => STYLE[k]()).join(' · ')), none(tr`${DAYS} วันล่าสุดรวม ${num(all.h)} มือ ช่วงทั่วไปคิดตามจำนวนคนบนโต๊ะ ทัวร์ช่วงชิปน้อยต่างจากนี้ได้`));
  }

  function result(id, list, box, games) {
    const spots = list.flatMap(x => x.spots.filter(s => s.k).map(s => [s, x.line.find(a => a.at === s.at)])), n = k => spots.filter(([s]) => s.k === k).length;
    const bad = spots.filter(([s]) => ['miss', 'soft'].includes(s.k)), by = {}, lost = list.reduce((t, x) => t + x.lost, 0);
    for (const [s, a] of bad) { const k = kindOf(s, a); by[k] = (by[k] || 0) + 1; }
    const [often, times] = Object.entries(by).sort((a, b) => b[1] - a[1])[0] || [];
    const weigh = x => x.spots.reduce((t, s) => t + heavy(s), 0);
    const tabs = { fix: list.filter(x => ['miss', 'soft'].includes(x.k)).sort((a, b) => weigh(b) - weigh(a)), good: list.filter(x => x.spots.some(s => s.k === 'good')).sort((a, b) => Math.abs(b.h.seats[b.h.me].net) / b.h.bb - Math.abs(a.h.seats[a.h.me].net) / a.h.bb), all: [...list].reverse() };
    const missed = tabs.fix.filter(x => x.k === 'miss'), first = (missed.length ? missed : tabs.fix).slice(0, TOP), others = tabs.fix.filter(x => !first.includes(x));
    // แท็บควรดู: มือที่พลาดหนักสุดก่อน ที่เหลือกดดูเพิ่ม
    const fix = () => [h('h3', {}, missed.length ? tr`${first.length} มือที่พลาดสุด` : tr`มือที่เล่นได้ดีกว่านี้`), ...first.map(x => handCard(x, false, true)),
      ...(others.length ? [h('button', { class: 'btn wide', onclick: e => e.target.replaceWith(...others.map(x => handCard(x, false, true))) }, tr`ดูมือที่ควรดูอีก ${num(others.length)} มือ`)] : [])];
    const style = async () => {
      body.replaceChildren(none(tr`กำลังโหลด…`));
      let out;
      try { out = styleBox(id, list, await games()); } catch (e) { if (!e.code) console.error(e); out = h('p', { class: 'error' }, e.code ? e.message : tr`เปิดไม่ได้ ลองใหม่อีกครั้ง`); }
      if (tab === 'style') body.replaceChildren(out);
    };
    const body = h('div', { 'aria-live': 'polite' }), draw = t => t === 'style' ? style() : body.replaceChildren(...(tabs[t].length ? t === 'fix' ? fix() : tabs[t].map((x, i) => handCard(x, i === 0 && t !== 'all')) : [none(t === 'fix' ? tr`ไม่เจอจุดที่พลาดชัด เล่นได้ดีมาก` : t === 'good' ? tr`เกมนี้ยังไม่มีจังหวะตัดสินใจยากให้ชม` : tr`ยังไม่มีมือที่เล่นจบ`)]));
    let tab = tabs.fix.length ? 'fix' : tabs.good.length ? 'good' : 'all';
    draw(tab);
    box.replaceChildren(
      h('div', { class: 'tally' }, ['good', 'right', 'edge', 'soft', 'miss'].map(k => h('div', {}, h('b', {}, num(n(k))), badge(k)))),
      h('p', {}, tr`จาก ${num(list.length)} มือ ตัดสินได้ ${num(spots.length)} ครั้งที่ต้องเลือก`, lost >= .1 && [' · ', tr`จุดที่คำนวณได้เสียรวมราว ${one(lost)} BB`]),
      times > 1 ? h('p', { class: 'leak' }, tr`พลาดบ่อยสุด: `, h('b', {}, KINDS[often]()), ' ', tr`${num(times)} ครั้ง`) : '',
      h('fieldset', { class: 'seg four' }, h('legend', { class: 'sr' }, tr`แบบ`), [['fix', tr`ควรดู ${num(tabs.fix.length)}`], ['good', tr`เล่นดี ${num(tabs.good.length)}`], ['all', tr`ทุกมือ`], ['style', tr`สถิติ`]].map(([id, text]) => h('label', {}, h('input', { type: 'radio', name: 'coach-tab', checked: id === tab, onchange: () => draw(tab = id) }), h('span', {}, text)))),
      body, none(tr`ตัดสินจากสิ่งที่คุณรู้ตอนนั้น ไม่ใช่ผลแพ้ชนะ ไพ่ของคู่แข่งเป็นการประมาณ turn ตัวต่อตัวคำนวณแบบย่อ (คิดไพ่ river ทุกใบ แต่ให้ bet ที่ river ได้ขนาดเดียว) flop ตัวต่อตัวเทียบกับตารางที่คำนวณไว้ ส่วนมือที่มีหลายคน บอกแค่จุดที่พลาดชัด`));
  }

  // id = เกมที่เพิ่งจบ เปิดจากหน้าจบทัวร์ เครื่องเจ้าห้องอาจกำลังส่งมืออยู่
  return async function show(id = null) {
    cloud.used('coach');
    const me = ++run, box = h('div', { class: 'stackv coach' }, none(tr`กำลังโหลด…`)), pick = h('div', {}), alive = () => me === run && box.isConnected && box.closest('dialog')?.open !== false;
    openDialog(h('div', { class: 'dhead coachtop' }, h('h2', {}, tr`วิเคราะห์มือของฉัน`), h('small', { class: 'only' }, tr`เห็นคนเดียว`)), h('p', { class: 'hint trial' }, tr`ช่วงทดลองใช้ฟรี เปิดรับข้อเสนอแนะ`), pick, box);
    try {
      let games = await cloud.myGames(Date.now() - DAYS * 864e5);
      for (let i = 0; id && !games.some(g => g.id === id) && i < 5 && alive(); i++) { box.replaceChildren(none(tr`รอเครื่องเจ้าห้องส่งมือมาให้…`)); await wait(2500); games = await cloud.myGames(Date.now() - DAYS * 864e5); }
      if (!alive()) return;
      if (!games.length) return box.replaceChildren(h('p', {}, tr`ยังไม่มีมือให้ดู`), none(tr`เล่น Online แล้วเข้าสู่ระบบไว้ มือของคุณจะมาอยู่ที่นี่หลังจบทัวร์หรือปิดห้อง`));
      let turn = 0;
      let got = null;
      const styles = () => got ??= cloud.myStyle(Date.now() - DAYS * 864e5).catch(e => { got = null; throw e; }); // โหลดเมื่อเปิดแท็บสถิติ
      const open = async g => {
        const now = ++turn, on = () => alive() && now === turn;
        box.replaceChildren(none(tr`กำลังโหลด…`));
        try {
          const doc = done.has(g.id) ? null : await cloud.myHands(g.id);
          if (!on()) return;
          const hands = doc ? readHands(doc.list) : [], say = none(tr`กำลังวิเคราะห์…`), bar = h('i', {});
          if (doc) box.replaceChildren(say, h('div', { class: 'bar' }, bar));
          const old = doc?.mode === 'tournament' && doc.paid && !hands[0]?.pay, prizes = old ? prizesOf(await cloud.gameSheet(g.id).catch(() => null), doc.paid) : null; // เกมก่อนมีเงินรางวัลเก็บไว้กับมือ
          if (!on()) return;
          const list = await analyse(g.id, hands, { mode: doc?.mode, paid: doc?.paid, ko: doc?.ko, prizes }, on, i => { bar.style.width = (i + 1) / hands.length * 100 + '%'; say.textContent = tr`กำลังวิเคราะห์ ${num(i + 1)}/${num(hands.length)} มือ`; });
          if (list && on()) result(g.id, list, box, styles);
        } catch (e) { if (on()) failed(e, () => open(g)); }
      };
      const first = games.find(g => g.id === id) || games[0];
      pick.replaceChildren(h('select', { 'aria-label': tr`เลือกเกม`, onchange: e => open(games[e.target.value]) }, games.map((g, i) => h('option', { value: i, selected: g === first }, `${when(g)} · ${g.mode === 'cash' ? 'Cash' : 'Tournament'} · ` + tr`${num(g.n)} มือ`))));
      open(first);
    } catch (e) { if (alive()) failed(e, () => show(id)); }
    function failed(e, again) {
      box.replaceChildren(h('p', { class: 'error' }, e.code === 'denied' ? tr`หน้านี้ยังไม่เปิดใช้ รอเจ้าของเว็บวางกฎใหม่ใน Firebase` : e.code ? e.message : tr`เปิดไม่ได้ ลองใหม่อีกครั้ง`), h('button', { class: 'btn', onclick: again }, tr`ลองใหม่`));
      if (!cloud.me) onSignedOut(); else if (!e.code) console.error(e);
    }
  };
}

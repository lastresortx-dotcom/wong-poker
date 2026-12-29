// ตั๋วเข้างาน onsite ที่ได้จาก satellite: ตั๋วของฉัน ตั๋วที่ฉันแจก และหน้าโอนตั๋ว
import * as cloud from './cloud.js';
import { tr, locale } from './lang.js';

const baht = n => '\u0E3F' + Number(n).toLocaleString('en-US');
const day = (at, year) => new Date(at).toLocaleDateString(locale(), { day: 'numeric', month: 'short', ...(year && { year: 'numeric' }) });
const OLD = 3; // ใบที่ใช้แล้วหรือหมดอายุ โชว์แค่ล่าสุดไม่กี่ใบ

export const stateOf = (x, now = Date.now()) => x.used ? 'used' : +x.till <= now ? 'late' : 'ok';
// ใบที่ยังใช้ได้มาก่อน ใกล้หมดอายุขึ้นก่อน
export const sortPasses = (list, now) => { const ok = x => stateOf(x, now) === 'ok'; return [...list.filter(ok).sort((a, b) => a.till - b.till), ...list.filter(x => !ok(x)).slice(0, OLD)]; };
// ตั๋วของคนนี้ที่ใช้กับงานของเราได้ เทียบจากบัญชี คนที่พิมพ์ชื่อไว้เองเทียบจากชื่อ
export const passOf = (list, p, now = Date.now()) => sortPasses(list || [], now).find(x => stateOf(x, now) === 'ok' && (p.pid || p.u ? x.to === (p.pid || p.u) : x.toName.toLowerCase() === p.name.toLowerCase())) || null;

export const ticketCard = (h, { small, title, foot, value, off }) => h('div', { class: 'ticket' + (off ? ' off' : '') },
  h('div', {}, h('small', {}, small), h('b', {}, title), foot && h('small', {}, foot)), h('div', { class: 'stub' }, h('small', {}, tr`มูลค่า`), h('b', {}, baht(value))));

export function passUI({ h, openDialog, closeDialog }) {
  const btn = (text, onclick, cls = '') => h('button', { type: 'button', class: 'btn ' + cls, onclick }, text);

  function giveDialog(x, done) {
    const pick = h('select', { required: true, disabled: true, 'aria-label': tr`โอนให้ใคร` }), error = h('p', { class: 'error', role: 'alert' }), go = h('button', { class: 'btn primary wide', disabled: true }, tr`โอนตั๋ว`), names = new Map();
    openDialog(h('h2', {}, tr`โอนตั๋วให้คนอื่น`), h('p', {}, tr`ตั๋ว ${baht(x.value)} เข้างาน Onsite ของ ${x.fromName} ใช้ได้ถึง ${day(x.till, true)}`),
      h('form', { class: 'stackv', onsubmit: async e => {
        e.preventDefault(); error.textContent = ''; go.disabled = true;
        try { await cloud.givePass(x.id, pick.value, names.get(pick.value)); closeDialog(); done(); } catch (err) { error.textContent = err.code === 'denied' ? tr`โอนใบนี้ไม่ได้แล้ว อาจถูกใช้หรือโอนไปก่อน` : err.message; go.disabled = false; }
      } }, h('label', { class: 'field' }, tr`โอนให้ใคร`, pick), h('p', { class: 'hint' }, x.to === cloud.me.pid ? tr`โอนแล้วตั๋วเป็นของเพื่อนทันที ดึงกลับเองไม่ได้` : tr`โอนแล้วตั๋วเป็นของคนใหม่ทันที`), error, go));
    cloud.players().then(l => {
      for (const p of l) if (p.id !== x.to) names.set(p.id, p.name);
      pick.replaceChildren(h('option', { value: '' }, tr`เลือกสมาชิก`), ...[...names].map(([id, name]) => h('option', { value: id }, name)));
      pick.disabled = go.disabled = false;
    }).catch(e => { error.textContent = e.message; });
  }

  // กล่องในแท็บ Onsite ไม่มีตั๋วเลยก็ไม่ขึ้นอะไร
  function box() {
    const el = h('div', { class: 'passes', hidden: true });
    const draw = async () => {
      let to, from;
      try { [to, from] = await Promise.all([cloud.passesTo(), cloud.passesFrom()]); } catch (e) { if (!e.code) console.error(e); return; } // ยังไม่ได้วางกฎใหม่ หรือต่อเน็ตไม่ได้
      const mine = sortPasses(to), gave = sortPasses(from.filter(x => x.to !== cloud.me.pid)), wait = cloud.unsentPasses();
      const card = x => {
        const s = stateOf(x), c = ticketCard(h, { off: s !== 'ok', value: x.value, title: s === 'used' ? x.event || 'Onsite' : tr`เข้างาน Onsite ของ ${x.fromName}`,
          small: s === 'used' ? tr`ใช้แล้ว ${day(x.usedAt)}` : s === 'late' ? tr`หมดอายุแล้ว` : tr`ยังไม่ได้ใช้`, foot: s === 'used' ? '' : tr`ใช้ได้ถึง ${day(x.till, true)}` });
        return s === 'ok' ? h('div', { class: 'stackv' }, c, btn(tr`โอนให้เพื่อน`, () => giveDialog(x, draw), 'small')) : c;
      };
      el.replaceChildren(...[mine.length > 0 && h('section', { class: 'sheet' }, h('h2', {}, tr`ตั๋วของฉัน`), mine.map(card), h('p', { class: 'hint' }, tr`วันงานบอกเจ้าของงานว่าใช้ตั๋ว เขาเป็นคนกดให้`)),
        (gave.length > 0 || wait > 0) && h('section', { class: 'sheet' }, h('h2', {}, tr`ตั๋วที่ฉันแจก`), wait > 0 && h('p', { class: 'warnbox' }, tr`มีตั๋ว ${wait} ใบยังส่งไม่ถึงบัญชีเพื่อน จะลองส่งใหม่เองเมื่อเปิดเว็บ`),
          h('ul', { class: 'people' }, gave.map(x => { const s = stateOf(x); return h('li', {}, h('span', {}, h('b', {}, x.toName), h('small', { class: 'sub' }, `${baht(x.value)} · ` + (s === 'used' ? tr`ใช้แล้ว ${day(x.usedAt)}` : tr`ใช้ได้ถึง ${day(x.till, true)}`))),
            s === 'ok' ? btn(tr`โอนให้คนอื่น`, () => giveDialog(x, draw), 'small') : h('span', { class: 'pill' }, s === 'used' ? tr`ใช้แล้ว|ตั๋ว` : tr`หมดอายุแล้ว`)); })))].filter(Boolean));
      el.hidden = !el.children.length;
    };
    draw(); // ใบที่ค้างส่งอยู่ ลองส่งแล้ววาดใหม่
    if (cloud.unsentPasses()) cloud.flushPasses().then(draw);
    return el;
  }
  return { box };
}

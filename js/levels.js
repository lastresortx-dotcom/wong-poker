// ผลแบบประเมิน (หน้า /level/) ของสมาชิก ผู้ดูแลอ่านได้คนเดียว
import * as cloud from './cloud.js';
import { tr, locale } from './lang.js';

const TOPIC = () => ({
  rank: tr`ใครชนะ`, price: 'Pot odds', outs: 'Outs', chance: tr`กฎ 2 กับ 4`, implied: 'Implied odds',
  dominated: tr`มือที่โดนครอบ`, reverse: 'Reverse implied odds', cbet: 'C-bet', open: tr`เปิดไพ่ก่อน flop`, setMine: tr`โอกาสติดเซ็ต`,
  nash: tr`All-in หรือ Fold`, combos: tr`นับ combo`, rangeAdv: 'Range advantage', nutAdv: 'Nut advantage', nashMeans: 'Nash equilibrium',
  bluffWorks: tr`จุดเท่าทุนของ bluff`, mdf: 'MDF', checkRaise: 'Check-raise', probe: 'Probe bet', wwsf: 'WWSF',
  share: tr`สัดส่วน bluff`, akq: 'AKQ game', exploit: tr`จับ overbluff`, spew: 'Spew',
});
// list = [{ level, miss: 'outs,akq' }] → แต่ละระดับมีกี่ครั้ง และหัวข้อที่พลาดบ่อยสุด 5 อันดับ
export function sumLevels(list) {
  const at = [0, 0, 0, 0, 0, 0], miss = {};
  for (const x of list) { at[x.level]++; for (const t of new Set(x.miss.split(',').filter(Boolean))) miss[t] = (miss[t] || 0) + 1; }
  return { at, miss: Object.entries(miss).sort((a, b) => b[1] - a[1]).slice(0, 5) };
}

export function levelsUI({ h, openDialog }) {
  const url = () => new URL('level/', location.origin + location.pathname.replace(/[^/]*$/, '')).href;
  const when = at => new Date(at).toLocaleString(locale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok' });
  const table = (heads, rows) => h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, heads.map(x => h('th', {}, x)))), h('tbody', {}, rows.map(r => h('tr', {}, r.map(x => h('td', {}, typeof x === 'number' ? String(x) : x)))))));
  const name = n => n ? tr`ระดับ ${n}` : tr`ก่อนระดับ 1`;
  return async function show() {
    const box = h('div', { class: 'stackv' }, h('p', { class: 'hint' }, tr`กำลังโหลด…`)), link = h('input', { readonly: true, value: url(), 'aria-label': tr`ลิงก์แบบประเมิน`, onfocus: () => link.select() });
    const copy = h('button', { type: 'button', class: 'btn wide primary', onclick: async () => { try { await navigator.clipboard.writeText(url()); copy.textContent = tr`คัดลอกแล้ว`; } catch { link.select(); } } }, tr`คัดลอกลิงก์แบบประเมิน`);
    openDialog(h('h2', {}, tr`ผลแบบประเมิน`), h('p', { class: 'hint' }, tr`หน้านี้เห็นเฉพาะผู้ดูแล ส่วนอันดับอยู่ในหน้าแบบประเมิน สมาชิกทุกคนเห็น`), link, copy, box);
    let list;
    const draw = () => {
      if (!list.length) return box.replaceChildren(h('p', { class: 'hint' }, tr`ยังไม่มีคนทำ`));
      const s = sumLevels(list), topic = TOPIC();
      const drop = x => { const b = h('button', { type: 'button', class: 'btn', onclick: async () => {
        if (!confirm(tr`ลบผลของ ${x.name} ไหม ถ้าเป็นครั้งที่ขึ้นอันดับอยู่ จะหลุดจากอันดับจนกว่าจะทำใหม่`)) return;
        b.disabled = true;
        try { await cloud.dropLevel(x); list = list.filter(y => y !== x); draw(); } catch (e) { b.disabled = false; b.textContent = e.message; }
      } }, tr`ลบ`); return b; };
      box.replaceChildren(
        table([tr`ระดับที่ได้`, tr`กี่ครั้ง`], s.at.map((n, i) => [name(i), n])),
        ...(s.miss.length ? [h('h3', {}, tr`หัวข้อที่พลาดบ่อย`), table([tr`หัวข้อ`, tr`กี่ครั้ง`], s.miss.map(([t, n]) => [topic[t] || t, n]))] : []),
        h('h3', {}, tr`ทุกครั้งที่มีคนทำ`),
        ...list.map(x => h('details', { class: 'lvrow' }, h('summary', {}, h('b', {}, x.name), ` · ${name(x.level)} · ${when(x.at)}`),
          h('p', {}, tr`ถูก ${x.by.reduce((a, b) => a + b, 0)}/20 ระดับ 1 ถึง 5 ถูก ${x.by.join(', ')} จากระดับละ 4 ข้อ ใช้เวลา ${Math.max(1, Math.round(x.secs / 60))} นาที`),
          x.miss && h('p', {}, tr`พลาด: ${x.miss.split(',').map(t => topic[t] || t).join(', ')}`), drop(x))),
        ...(list.length >= 300 ? [h('p', { class: 'hint' }, tr`แสดง 300 ครั้งล่าสุด`)] : []));
    };
    try { list = await cloud.levelResults(); draw(); } catch (e) {
      box.replaceChildren(h('p', { class: 'warnbox' }, e.code === 'denied' ? tr`ยังไม่ได้เปิดส่วนนี้ในฐานข้อมูล วางไฟล์ firestore.rules ล่าสุดใน Firebase → Firestore Database → Rules แล้วกด Publish` : e.message)); if (!e.code) console.error(e);
    }
  };
}

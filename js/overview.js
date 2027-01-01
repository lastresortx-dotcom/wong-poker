// หน้าต่าง "ภาพรวมกลุ่ม" เห็นเฉพาะผู้ดูแล และข้อความบอกสมาชิกว่าเก็บอะไร
import * as cloud from './cloud.js';
import { tr, locale } from './lang.js';
import { features, gameCount, startOf, visits } from './usage.js';

const NAME = () => ({ quiz: 'Daily Quiz', train: tr`ฝึก (นอกจาก Daily Quiz)`, coach: tr`วิเคราะห์มือของฉัน`, rank: tr`อันดับของกลุ่ม`, share: tr`แชร์มือเป็นลิงก์`, watch: tr`โหมดผู้ชม`, live: tr`งาน Onsite`, meet: tr`นัดวันเล่น` });
export const usageNote = () => tr`ผู้ดูแลกลุ่มเห็นว่าคุณเข้าเว็บล่าสุดเมื่อไร ส่วนการใช้ฟีเจอร์นับเป็นยอดรวมของกลุ่ม ไม่มีชื่อว่าใครใช้`;

export function overviewUI({ h, openDialog }) {
  const when = at => new Date(at).toLocaleString(locale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok' });
  const table = (heads, rows) => h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, heads.map(x => h('th', {}, x)))), h('tbody', {}, rows.map(r => h('tr', {}, r.map(x => h('td', {}, String(x))))))));

  return async function show() {
    const box = h('div', { class: 'stackv' }, h('p', { class: 'hint' }, tr`กำลังโหลด…`)), now = Date.now();
    openDialog(h('h2', {}, tr`ภาพรวมกลุ่ม`), h('p', { class: 'hint' }, tr`เห็นเฉพาะผู้ดูแล เวลาไทย`), box);
    // กฎใหม่ยังไม่ได้วางใน Firebase: ส่วนที่อ่านไม่ได้เป็น null ที่เหลือยังดูได้
    const locked = p => p.catch(e => { if (e.code === 'denied') return null; throw e; });
    try {
      const [players, games, seen, days] = await Promise.all([cloud.players(), cloud.gameTimes(startOf(7, now)), locked(cloud.lastSeen()), locked(cloud.usageSince(startOf(30, now)))]);
      const g = gameCount(games, now), v = visits(players, seen || [], now);
      box.replaceChildren(...[
        !(seen && days) && h('p', { class: 'warnbox' }, tr`ยังไม่ได้เปิดส่วนนี้ในฐานข้อมูล วางไฟล์ firestore.rules ล่าสุดใน Firebase → Firestore Database → Rules แล้วกด Publish`),
        table(['', tr`วันนี้`, tr`7 วัน`], [seen && [tr`คนเข้าเว็บ`, v.today, v.week], [tr`เกมที่เล่น`, g.today, g.week]].filter(Boolean)),
        h('p', { class: 'hint' }, tr`7 วันนับรวมวันนี้ เกมนับเฉพาะที่เก็บสถิติ คือห้องที่เซิร์ฟเวอร์แจกไพ่ และมีคน login เล่นด้วยกันอย่างน้อย 2 คน`),
        days && h('h3', {}, tr`ฟีเจอร์ที่มีคนใช้`),
        days && table([tr`ฟีเจอร์`, tr`7 วัน`, tr`30 วัน`], features(days, now).map(f => [NAME()[f.what], f.week, f.month])),
        days && h('p', { class: 'hint' }, tr`หนึ่งคนนับวันละครั้งต่อฟีเจอร์ต่อเครื่อง เป็นยอดรวม ไม่มีชื่อว่าใครใช้`),
        seen && h('h3', {}, tr`เข้าเว็บล่าสุด`),
        seen && table([tr`ชื่อ`, tr`เมื่อไร`], v.list.map(p => [p.name, p.at == null ? tr`ยังไม่มีข้อมูล` : when(p.at)])),
        seen && h('p', { class: 'hint' }, tr`คลาดได้ราวครึ่งชั่วโมง คนที่ยังไม่มีข้อมูลคือยังไม่ได้เข้าเว็บตั้งแต่เริ่มเก็บ`),
      ].filter(Boolean));
    } catch (e) { box.replaceChildren(h('p', { class: 'error' }, e.message)); if (!e.code) console.error(e); }
  };
}

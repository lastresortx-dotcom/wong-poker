// เหรียญตราข้างป้ายชื่อที่โต๊ะ เครื่องเจ้าห้องคิดจากผลเกมกับคะแนน Daily Quiz ที่กลุ่มเห็นอยู่แล้ว แล้วส่งให้ทุกจอ ไม่ยุ่งกับหน้าจอ (หน้าจออยู่ใน app.js)
// ทุกเหรียญใช้กฎเดียวกัน: ได้ในเดือนไหน โชว์ถึงสิ้นเดือนถัดไป แชมป์รู้ผลตอนจบเดือน จึงโชว์ตลอดเดือนถัดไป
import { ranked, rangeOf, season } from './rank.js';
import { dayOf, monthBefore, monthOf } from './daily.js';

export const QUIZ_DAYS = 10, KOS = 3;
// [รหัส, ชื่อ, ได้มาจากอะไร] เรียงตามที่โชว์
export const BADGES = [
  ['champ', 'แชมป์เดือน', 'คะแนน Tournament อันดับ 1 ของเดือนที่แล้ว'],
  ['quiz', 'ขยันทำ Quiz', 'ทำ Daily Quiz ครบ 10 วันในเดือนเดียว'],
  ['ko', 'นักน็อก', 'น็อก 3 ครั้งขึ้นไปในทัวร์เดียว'],
];
export const okBadges = list => BADGES.filter(([id]) => Array.isArray(list) && list.includes(id)); // จากเครื่องอื่น รหัสที่ไม่รู้จักไม่โชว์

// ข้อมูลที่ต้องอ่าน: เกมตั้งแต่ต้นเดือนที่แล้ว และใบคะแนน Quiz ของสองเดือน
export const badgeSpan = now => { const month = monthOf(dayOf(now)); return { from: rangeOf('month', 1, now).from, months: [monthBefore(month), month] }; };

// games = ใบผลเกม, quiz = ใบคะแนน [{ pid, d }] → { pid: [รหัส] }
export function badgesFor(games, quiz, now) {
  const out = new Map(), give = (pid, id) => out.set(pid, [...new Set([...(out.get(pid) || []), id])]), last = rangeOf('month', 1, now);
  const table = Object.entries(season(games.filter(g => g.at >= last.from && g.at < last.to))).map(([pid, x]) => ({ pid, name: pid, ...x }));
  for (const x of ranked(table, x => x.pts, x => x.wins, x => x.itm)) if (x.place === 1 && x.pts > 0) give(x.pid, 'champ'); // เท่ากันทุกอย่างได้ทั้งคู่ เหมือนหน้าอันดับ
  for (const x of quiz) if (Object.keys(x.d || {}).length >= QUIZ_DAYS) give(x.pid, 'quiz');
  for (const g of games) if (g.at >= last.from && g.mode === 'tournament') for (const [pid, p] of Object.entries(g.players)) if (p.place && p.kos >= KOS) give(pid, 'ko');
  return out;
}

// เหรียญตราข้างป้ายชื่อที่โต๊ะ เครื่องเจ้าห้องคิดจากผลเกมกับคะแนน Daily Quiz ที่กลุ่มเห็นอยู่แล้ว แล้วส่งให้ทุกจอ ไม่ยุ่งกับหน้าจอ (หน้าจออยู่ใน app.js)
// ได้ในเดือนไหน โชว์ถึงสิ้นเดือนถัดไป ส่วนมงกุฎอยู่กับแชมป์ Season จนกว่า Grand Final ครั้งถัดไปจะจบ
import { reigning } from './final.js';
import { monthSpan } from './engine.js';
import { dayOf, monthBefore, monthOf } from './daily.js';

export const QUIZ_DAYS = 10, KOS = 3;
// [รหัส, ชื่อ, ได้มาจากอะไร] เรียงตามที่โชว์
export const BADGES = [
  ['champ', 'แชมป์เดือน', 'แชมป์ Season คนล่าสุด'],
  ['quiz', 'ขยันทำ Quiz', 'ทำ Daily Quiz ครบ 10 วันในเดือนเดียว'],
  ['ko', 'นักน็อก', 'น็อก 3 ครั้งขึ้นไปในทัวร์เดียว'],
];
export const okBadges = list => BADGES.filter(([id]) => Array.isArray(list) && list.includes(id)); // จากเครื่องอื่น รหัสที่ไม่รู้จักไม่โชว์

export const isChamp = p => okBadges(p?.badges).some(([id]) => id === 'champ'); // แชมป์ Season สวมมงกุฎบนรูป
// แชมป์ที่ตกรอบในมือนี้ = มีคนได้เป็น King Slayer (ซอง Mystery มีฉากของตัวเองอยู่แล้ว เวลาไม่พอเล่นสองฉาก)
export const slain = v => v.result?.kos?.[0]?.slot == null && !v.result?.picks && v.result?.out?.find(o => isChamp(v.players.find(p => p.id === o.id))) || null;

// ข้อมูลที่ต้องอ่าน: เกมตั้งแต่ต้นเดือนก่อนเดือนที่แล้ว (แชมป์คนเดิมครองต่อจนชิงครั้งใหม่จบ) และใบคะแนน Quiz ของสองเดือน
export const badgeSpan = now => { const month = monthOf(dayOf(now)); const last = monthBefore(month); return { from: monthSpan(monthBefore(last)).from, months: [last, month] }; };

// games = ใบผลเกม, quiz = ใบคะแนน [{ pid, d }] → { pid: [รหัส] }
export function badgesFor(games, quiz, now) {
  const out = new Map(), give = (pid, id) => out.set(pid, [...new Set([...(out.get(pid) || []), id])]), last = monthSpan(monthBefore(monthOf(dayOf(now))));
  for (const pid of reigning(games, now)) give(pid, 'champ');
  for (const x of quiz) if (Object.keys(x.d || {}).length >= QUIZ_DAYS) give(x.pid, 'quiz');
  for (const g of games) if (g.at >= last.from && g.mode === 'tournament') for (const [pid, p] of Object.entries(g.players)) if (p.place && p.kos >= KOS) give(pid, 'ko');
  return out;
}

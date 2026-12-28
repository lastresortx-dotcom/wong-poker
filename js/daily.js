// โจทย์ประจำวัน: ทุกคนได้ 10 ข้อเดียวกันในวันเดียวกัน (นับวันตามเวลาไทย) โจทย์สุ่มจากวันที่ จึงไม่ต้องมีเซิร์ฟเวอร์ ไม่ยุ่งกับหน้าจอ (หน้าจออยู่ใน trainui.js)
import { DEPTH, jamCheck, jamSpot, oddsCheck, oddsSpot, openCheck, openSpot } from './train.js';
import { riverCheck, riverJob } from './river.js';

const DAY = 86400000, THAI = 7 * 3600000;
const CLEAR = .2; // ข้อ all-in ต้องดีหรือแย่กว่า fold อย่างน้อยเท่านี้ (BB) จะได้มีถูกกับผิดชัดๆ
export const PLAN = ['jam', 'odds', 'open', 'jam', 'odds', 'open', 'jam', 'odds', 'open', 'river']; // river คิดนาน ไว้ท้ายสุด คิดรอระหว่างทำข้ออื่น

export const dayOf = now => new Date(now + THAI).toISOString().slice(0, 10);
export const dayBefore = day => new Date(Date.parse(day) - DAY).toISOString().slice(0, 10);

// ลำดับสุ่มที่ได้จากข้อความ: ข้อความเดียวกันได้ลำดับเดียวกันทุกเครื่อง
export function dice(text) {
  let a = 2166136261;
  for (let i = 0; i < text.length; i++) a = Math.imul(a ^ text.charCodeAt(i), 16777619);
  return () => {
    a = a + 0x6d2b79f5 | 0;
    let x = Math.imul(a ^ a >>> 15, 1 | a);
    x = x + Math.imul(x ^ x >>> 7, 61 | x) ^ x;
    return ((x ^ x >>> 14) >>> 0) / 2 ** 32;
  };
}

// ข้อที่ i ของวันนั้น (table = ตาราง all-in) ข้อ river คืนงานที่ต้องคิดต่อทีละนิดแทน
export function dailySpot(day, i, table) {
  const rand = dice(`${day}/${i}`), pick = l => l[Math.floor(rand() * l.length)], drill = PLAN[i], games = Object.keys(DEPTH);
  if (drill === 'river') return riverJob({ kind: 'both', game: pick(games) }, rand);
  if (drill === 'odds') return oddsSpot({ kind: pick(['outs', 'price']) }, rand); // ไม่ถามโอกาสชนะก่อน flop เพราะคิดจากการสุ่ม แต่ละเครื่องได้ไม่เท่ากัน
  for (;;) {
    const s = drill === 'jam' ? jamSpot(table, { seats: pick([9, 6, 3, 2]), stack: 'any', ante: rand() < .7, kind: 'both' }, rand) : openSpot({ seats: pick([9, 6]), game: pick(games) }, rand);
    if (drill === 'jam' ? Math.abs(s.evs[s.hand]) >= CLEAR : s.list[s.hand] !== 'edge') return s;
  }
}
export const CHECK = { jam: jamCheck, open: openCheck, odds: oddsCheck, river: riverCheck };

// สิ่งที่จำไว้ในเครื่อง: { day, a: คำตอบ, ok: ถูกไหม (1/0), last: วันล่าสุดที่ทำครบ, run: ทำครบติดกันกี่วัน }
export function dailyState(old, day) {
  const s = old && typeof old === 'object' ? old : {}, run = [day, dayBefore(day)].includes(s.last) && s.run > 0 ? s.run : 0, same = s.day === day && Array.isArray(s.a) && Array.isArray(s.ok) && s.a.length === s.ok.length && s.a.length <= PLAN.length;
  return { day, a: same ? s.a : [], ok: same ? s.ok : [], last: run ? s.last : null, run };
}
export function dailyAdd(s, answer, ok) {
  const next = { ...s, a: [...s.a, answer], ok: [...s.ok, ok ? 1 : 0] };
  return next.a.length === PLAN.length && s.last !== s.day ? { ...next, last: s.day, run: s.last === dayBefore(s.day) ? s.run + 1 : 1 } : next;
}
export const grid = ok => ok.map(x => x ? '🟩' : '🟥').join('');

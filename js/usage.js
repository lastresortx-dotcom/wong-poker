// ภาพรวมกลุ่มสำหรับผู้ดูแล: ส่วนคิดเลข ไม่ยุ่งกับหน้าจอหรือเน็ต (หน้าจออยู่ใน overview.js)
// เก็บสองอย่าง: แต่ละคนเข้าเว็บล่าสุดเมื่อไร และยอดรวมรายวันว่าแต่ละฟีเจอร์มีคนใช้กี่คน (ในยอดรวมไม่มีว่าใครใช้)
import { dayOf } from './daily.js';

const DAY = 864e5, THAI = 7 * 36e5;
// ต้องตรงกับรายการใน firestore.rules (usage)
export const FEATURES = ['quiz', 'train', 'coach', 'rank', 'share', 'watch', 'live', 'meet'];

// เที่ยงคืนเวลาไทยของวันแรกในช่วง n วันล่าสุดที่นับวันนี้ด้วย (n = 1 คือวันนี้)
export const startOf = (n, now) => Date.parse(dayOf(now)) - THAI - (n - 1) * DAY;

// ใช้ฟีเจอร์นี้ครั้งแรกของวันไหม คืนสิ่งที่ต้องจำไว้ในเครื่อง หรือ null ถ้านับไปแล้ว
export function firstUse(old, pid, day, what) {
  const list = old?.pid === pid && old.day === day && Array.isArray(old.list) ? old.list : [];
  return !FEATURES.includes(what) || list.includes(what) ? null : { pid, day, list: [...list, what] };
}

// players = [{ id, name }], seen = [{ id, at }] → เข้าล่าสุดขึ้นก่อน คนที่ยังไม่มีข้อมูล (at = null) อยู่ท้าย
export function visits(players, seen, now) {
  const at = new Map(seen.map(x => [x.id, +x.at])), list = players.map(p => ({ id: p.id, name: p.name, at: at.get(p.id) ?? null })).sort((a, b) => (b.at ?? 0) - (a.at ?? 0));
  const since = n => list.filter(p => p.at != null && p.at >= startOf(n, now)).length;
  return { list, today: since(1), week: since(7) };
}
export function gameCount(games, now) {
  const since = n => games.filter(g => g.at >= startOf(n, now)).length;
  return { today: since(1), week: since(7) };
}
// days = [{ id: '2026-12-28', quiz: 3, … }] → [{ what, week, month }] ใช้บ่อยสุดขึ้นก่อน
export function features(days, now) {
  const from = dayOf(startOf(7, now)), sum = (list, what) => list.reduce((t, d) => t + (d[what] || 0), 0), week = days.filter(d => d.id >= from);
  return FEATURES.map(what => ({ what, week: sum(week, what), month: sum(days, what) })).sort((a, b) => b.week - a.week || b.month - a.month);
}

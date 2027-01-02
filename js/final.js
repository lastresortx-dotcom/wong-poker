// Season รายเดือน, Grand Final และ Hall of Fame: ส่วนคิดเลข ไม่ยุ่งกับหน้าจอหรือเน็ต (หน้าจออยู่ใน seasonui.js)
// คะแนนของเดือนใช้สูตรเดียวกับหน้าอันดับ (rank.js) เดือนนับตามเวลาไทยเสมอ
import { FINAL, monthAt, monthSpan } from './engine.js';
import { ranked, season } from './rank.js';

export const GAME_FIELDS = ['at', 'mode', 'done', 'final', 'entries', 'prizes', 'bounty', 'players']; // ช่องของใบผลเกมที่ใช้คิดอันดับ
export const moveMonth = (key, n) => { const [y, m] = key.split('-').map(Number); return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7); };
export const FIRST_MONTH = '2026-12'; // เดือนแรกที่มีผลเกม ก่อน FINAL.from แชมป์มาจากตารางคะแนน

// ตารางคะแนนของเดือน [{ pid, name, place, pts, wins, itm, best, n }] เท่ากันทุกอย่าง คนที่เล่นน้อยทัวร์กว่าอยู่บน
export function standings(games, month) {
  const { from, to } = monthSpan(month), names = {}, list = games.filter(g => g.at >= from && g.at < to);
  for (const g of [...list].sort((a, b) => a.at - b.at)) for (const [pid, p] of Object.entries(g.players)) if (p.name) names[pid] = p.name;
  const rows = Object.entries(season(list, from)).map(([pid, { months: [m], ...x }]) => ({ ...x, pid, name: pid, best: m.best, n: m.n }));
  return ranked(rows, x => x.pts, x => x.wins, x => x.itm, x => -x.n).map(x => ({ ...x, name: names[x.pid] || '?' }));
}
// ใครเข้าห้อง Grand Final ได้ { pid: { n: อันดับ, pts } } n ไม่ซ้ำกันแม้คะแนนเท่ากัน
export const seedsOf = (games, month) => Object.fromEntries(standings(games, month).slice(0, FINAL.pool).map((x, i) => [x.pid, { n: i + 1, pts: x.pts }]));
export const stackOf = pts => FINAL.stack + pts * FINAL.per;

// ใบผลของ Grand Final ที่เล่นจบ → เดือนละหนึ่งรายการ ใหม่สุดก่อน เปิดซ้ำหลายห้องนับห้องแรกที่จบ
export function finalsOf(games) {
  const out = new Map();
  for (const g of [...games].sort((a, b) => a.at - b.at)) {
    if (!g.final || !g.done || out.has(g.final)) continue;
    const podium = Object.entries(g.players).filter(([, p]) => p.place).map(([pid, p]) => ({ pid, name: p.name, place: p.place, seed: p.seed || 0 })).sort((a, b) => a.place - b.place);
    if (podium[0]?.place === 1) out.set(g.final, { month: g.final, at: g.at, entries: g.entries, podium });
  }
  return [...out.values()].sort((a, b) => b.month < a.month ? -1 : 1);
}
// เดือนก่อนมี Grand Final: ที่ 1 ถึง 3 ของตารางคะแนน
export const byPoints = (games, month) => ({ month, points: true, podium: standings(games, month).filter(x => x.pts > 0 && x.place <= 3).map(x => ({ pid: x.pid, name: x.name, place: x.place })) });

// แชมป์ที่ครองมงกุฎอยู่ตอนนี้: คนชนะ Grand Final ของเดือนที่แล้ว ระหว่างที่ยังไม่ได้ชิง แชมป์เดือนก่อนหน้ายังครองต่อ
export const reigning = (games, now) => podiumNow(games, now).filter(x => x.place === 1).map(x => x.pid);
// ที่ 1 ถึง 3 ของครั้งเดียวกัน สวมมงกุฎทอง เงิน ทองแดง
export function podiumNow(games, now) {
  const last = moveMonth(monthAt(now), -1);
  return holders([...finalsOf(games), ...[last, moveMonth(last, -1)].filter(m => m < FINAL.from).map(m => byPoints(games, m))], now)?.podium.filter(x => x.place <= 3) || [];
}
// รายการที่แชมป์ยังครองมงกุฎอยู่ finals = รายการของทุกเดือน
export const holders = (finals, now) => { const last = moveMonth(monthAt(now), -1); return [last, moveMonth(last, -1)].map(m => finals.find(x => x.month === m && x.podium.length)).find(Boolean) || null; };

// ตู้ถ้วย: finals = รายการของทุกเดือน → { 1: [เดือน], 2: [...], 3: [...], finals: เข้าชิงกี่ครั้ง }
export function cabinet(finals, pid) {
  const out = { 1: [], 2: [], 3: [], finals: 0 };
  for (const f of finals) {
    const x = f.podium.find(p => p.pid === pid);
    if (!x) continue;
    if (!f.points) out.finals++;
    out[x.place]?.push(f.month);
  }
  return out;
}

// ---------- นัดของคืนชิง ----------

// ใช้ระบบนัดวันเล่นเดิม หนึ่งเดือนมีนัดเดียวเพราะชื่อเอกสารมาจากเดือน ค่าเข้าอยู่ในรายละเอียดของนัด
export const finalMeet = month => 'grandfinal' + month.replace('-', '');
export const isFinalMeet = id => /^grandfinal\d{6}$/.test(id);
export const feeNote = fee => `Buy-in ${fee || 0} · no rebuy`; // เก็บไว้ในฐานข้อมูล ไม่ได้โชว์ตรงๆ
export const feeOf = note => +(/^Buy-in (\d+)/.exec(note || '')?.[1] || 0);
// คืนวันอาทิตย์แรกของเดือนถัดไป สองทุ่มเวลาไทย
export function finalNight(month) {
  const { to } = monthSpan(month), day = new Date(to + 7 * 36e5).getUTCDay();
  return to + ((7 - day) % 7) * 864e5 + 20 * 36e5;
}
// ใครจะได้ชิง: เรียงตามอันดับ ข้ามคนที่ตอบว่าไม่มา { in: [...], out: [คนที่ไม่มาและอยู่เหนือคนสุดท้ายที่ได้ชิง] }
export function finalists(rows, answers = {}) {
  const list = [], out = [];
  for (const x of rows.slice(0, FINAL.pool)) {
    if (list.length === FINAL.seats) break;
    (answers[x.pid]?.v === 'no' ? out : list).push(x);
  }
  return { in: list, out };
}
// ที่อยู่ของหน้า Season: #season, #season-final, #season-hall และตู้ถ้วยของแต่ละคน #player-รหัสบัญชี
export function seasonRoute(hash = location.hash) {
  const m = /^#(?:season(?:-(final|hall))?|player-([a-z0-9]{12}))$/.exec(hash);
  return m && (m[2] ? { pid: m[2] } : { tab: m[1] || 'table' });
}
// เดือนที่แท็บ Grand Final ควรโชว์: เดือนที่แล้วจนกว่าจะชิงจบหรือผ่านไปสามสัปดาห์ จากนั้นเดือนนี้
export function finalMonth(finals, now) {
  const month = monthAt(now), last = moveMonth(month, -1);
  return last >= FINAL.from && !finals.some(f => f.month === last) && now < monthSpan(last).to + 21 * 864e5 ? last : month;
}

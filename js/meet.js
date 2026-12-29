// นัดวันเล่น: ส่วนคิดเลขและข้อความ ไม่ยุ่งกับหน้าจอหรือเน็ต (หน้าจออยู่ใน meetui.js)
// ตัวเลขต้องตรงกับใน firestore.rules (meets)
export const MAX_TITLE = 40, MAX_PLACE = 80, MAX_NOTE = 500, MAX_WANT = 100;
export const AHEAD = 180 * 864e5, AFTER = 12 * 36e5; // นัดล่วงหน้าได้ไม่เกิน 180 วัน และยังโชว์กับตอบได้อีก 12 ชั่วโมงหลังเวลานัด

export const meetRoute = (hash = location.hash) => /^#meet-([a-z0-9]{16})$/.exec(hash)?.[1] || null;

const line = (x, n) => String(x ?? '').replace(/\s+/g, ' ').trim().slice(0, n).trim();
export function cleanMeet(x) {
  const kind = x.kind === 'onsite' ? 'onsite' : 'online', want = Math.round(+x.want) || 0;
  return {
    kind, title: line(x.title, MAX_TITLE), at: Math.round(+x.at) || 0, place: kind === 'onsite' ? line(x.place, MAX_PLACE) : '',
    note: String(x.note ?? '').replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim().slice(0, MAX_NOTE), want: Math.min(MAX_WANT, Math.max(0, want)),
  };
}
export const goodTime = (at, now) => at > now && at < now + AHEAD;

// ใครมา ใครไม่มา เรียงตามเวลาที่ตอบ short = ยังขาดอีกกี่คน (null = ไม่ได้ตั้งจำนวนไว้)
export function tally(m, pid) {
  const all = Object.entries(m.list || {}).map(([id, x]) => ({ pid: id, name: x.name, v: x.v, at: +x.at })).sort((a, b) => a.at - b.at);
  const yes = all.filter(x => x.v === 'yes'), no = all.filter(x => x.v === 'no');
  return { yes, no, mine: m.list?.[pid]?.v || null, short: m.want ? Math.max(0, m.want - yes.length) : null };
}
export const canAnswer = (m, now) => !m.off && now < m.at + AFTER;
// นัดที่ยังไม่ผ่าน ใกล้สุดขึ้นก่อน ไม่รวมที่ยกเลิก
export const coming = (list, now) => list.filter(m => canAnswer(m, now)).sort((a, b) => a.at - b.at);
// ค่าเริ่มต้นตอนตั้งนัดใหม่: สองทุ่มวันนี้ ถ้าเหลือไม่ถึง 2 ชั่วโมงเป็นพรุ่งนี้
export function nextEvening(now) {
  const d = new Date(now); d.setHours(20, 0, 0, 0);
  if (d - now < 2 * 36e5) d.setDate(d.getDate() + 1);
  return +d;
}

// ---------- ปฏิทิน ----------

const LONG = 4 * 36e5; // นัดไม่ได้บอกเวลาเลิก ลงปฏิทินไว้ 4 ชั่วโมง
export const REMIND = 2; // เตือนก่อนกี่ชั่วโมง
const utc = t => new Date(t).toISOString().replace(/[-:]|\.\d+/g, '');
const safe = x => String(x).replace(/[\\;,]/g, '\\$&').replace(/\n/g, '\\n');
// ไฟล์ปฏิทินห้ามเกินบรรทัดละ 75 byte ตัดไม่ให้กลางตัวอักษร
function wrap(row) {
  const out = [''], size = new TextEncoder();
  let n = 0;
  for (const c of row) { const k = size.encode(c).length; if (n + k > 74) { out.push(' '); n = 1; } out[out.length - 1] += c; n += k; }
  return out.join('\r\n');
}
// x = { id, at, title, place, text, now }
export const icsOf = x => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//The Final Table//Meet//TH', 'BEGIN:VEVENT', `UID:${x.id}@thefinaltable`, `DTSTAMP:${utc(x.now)}`, `DTSTART:${utc(x.at)}`, `DTEND:${utc(x.at + LONG)}`,
  `SUMMARY:${safe(x.title)}`, `LOCATION:${safe(x.place)}`, `DESCRIPTION:${safe(x.text)}`, 'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${safe(x.title)}`, `TRIGGER:-PT${REMIND}H`, 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].map(wrap).join('\r\n') + '\r\n';
export const googleOf = x => 'https://calendar.google.com/calendar/render?' + new URLSearchParams({ action: 'TEMPLATE', text: x.title, dates: `${utc(x.at)}/${utc(x.at + LONG)}`, location: x.place, details: x.text });

// ใบผลแบบประเมินที่ส่งให้ผู้ดูแล (กฎ levels ใน firestore.rules)

// t = ผลจาก exam, secs = ใช้เวลากี่วินาที
export const sheet = (t, secs) => ({ level: t.level, by: t.by, miss: t.qs.filter((q, i) => t.got[i] !== q.right).map(q => q.type).join(','), secs: Math.min(86400, Math.round(secs)) });
// เรียกซ้ำได้ ใบเดิมไม่เข้าซ้ำ: ถ้าครั้งก่อนเน็ตหลุดหลังเซิร์ฟเวอร์รับไปแล้ว ครั้งนี้จะถูกปฏิเสธเพราะมีใบอยู่แล้ว
export function sender(save) {
  let unsure = false;
  return async () => {
    try { await save(); } catch (e) { if (unsure && ['denied', 'exists'].includes(e.code)) return; if (e.code === 'offline') unsure = true; throw e; }
  };
}

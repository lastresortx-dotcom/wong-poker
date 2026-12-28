// เตือนก่อนปิดรับเข้าสายและ rebuy: ตอนเริ่ม level สุดท้าย แล้วอีกทีเมื่อเหลือ 3 นาทีกับ 1 นาที

export const MARKS = [180, 60];

// level ที่นาฬิกาเดินอยู่เป็น level สุดท้ายก่อนปิดอะไรบ้าง (view.level นับจาก 0) คืน null ถ้าไม่มีอะไรปิด
export function closing({ cfg, level }) {
  const lv = level + 1, late = cfg.lateUntil === lv, rebuy = cfg.rebuyMax > 0 && cfg.rebuyUntil === lv;
  if (cfg.mode === 'cash' || !(late || rebuy)) return null;
  return { level: lv, late, rebuy, addon: cfg.addonAt >= lv ? { chips: cfg.addonStack, at: cfg.addonAt } : null };
}

// เหลือ s วินาที ถึงขั้นไหนแล้ว: 0 = เริ่ม level, 180, 60 ถ้า level สั้นไม่เกินขั้นนั้นก็ข้ามไป ไม่เตือนซ้อนกับตอนเริ่ม
export const markAt = (s, levelMin) => MARKS.filter(m => m < levelMin * 60 && s <= m).at(-1) || 0;

// สถิติส่วนตัว: ลงเงินเล่นบ่อยแค่ไหน raise บ่อยแค่ไหน เทียบกับช่วงทั่วไป ไม่ยุ่งกับหน้าจอ (หน้าจออยู่ใน coachui.js)
// ตัวเลขมาจากที่จดไว้ในใบผลเกม (stats.js): h มือที่เล่น, v ลงเงินเองก่อน flop, r raise ก่อน flop, s ถึงเปิดไพ่, sw ชนะตอนเปิดไพ่

export const FEW = 30; // น้อยกว่านี้มือ ยังไม่บอกสไตล์

export const sumStyle = list => list.reduce((t, x) => { for (const k in t) t[k] += x[k] || 0; return t; }, { h: 0, v: 0, r: 0, s: 0, sw: 0 });

// VPIP ทั่วไปตามจำนวนคนที่ได้ไพ่ (%) คนยิ่งน้อยยิ่งต้องเล่นกว้าง 9 คน 6 คน และ 2 คน เทียบกับตัวเลขที่เว็บสอนโป๊กเกอร์แนะนำ ที่เหลือไล่ระดับระหว่างนั้น
const VPIP = { 2: [40, 70], 3: [30, 48], 4: [25, 40], 5: [22, 34], 6: [20, 30], 7: [18, 27], 8: [16, 24], 9: [15, 22], 10: [14, 21] };
const SHARE = [.6, .9]; // PFR ควรเป็นกี่ส่วนของ VPIP

// ช่วงทั่วไปของเกมนี้ เฉลี่ยตามจำนวนคนจริงของแต่ละมือ (hands จาก readHands) bomb pot ไม่มีก่อน flop จึงไม่นับ
export function usualOf(hands) {
  const l = hands.filter(x => !x.bomb).map(x => VPIP[Math.min(10, Math.max(2, x.seats.length))]);
  if (!l.length) return null;
  const v = [0, 1].map(i => l.reduce((t, x) => t + x[i], 0) / l.length / 100);
  return { v, r: v.map((x, i) => x * SHARE[i]) };
}

// อ่านสไตล์: few มือน้อยไป, loose / tight เล่นเยอะหรือน้อยไป, wild raise บ่อยไป, passive ไม่ค่อย raise, fine อยู่ในช่วง
// ออกนอกช่วงไม่เกินความคลาดจากจำนวนมือ ยังไม่นับว่าหลุด
export function readStyle({ h, v, r }, usual) {
  if (h < FEW || !usual) return ['few'];
  const slack = (p, n) => Math.sqrt(p * (1 - p) / n), out = [], [lo, hi] = usual.v, top = usual.r[1];
  if (v / h > hi + slack(hi, h)) out.push('loose'); else if (v / h < lo - slack(lo, h)) out.push('tight');
  if (r / h > top + slack(top, h)) out.push('wild'); else if (v && r / v < .5 - slack(.5, v)) out.push('passive');
  return out.length ? out : ['fine'];
}

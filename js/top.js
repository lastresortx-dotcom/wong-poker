// ปุ่มที่คนใช้เครื่องนี้ส่งบ่อย: จำไว้ในเครื่องเท่านั้น ไม่ส่งไปไหน
const LAST = 40; // ดูแค่ที่ส่งช่วงหลัง ของที่เลิกใช้แล้วจะหลุดไปเอง

export const remember = (used, x) => [...used, x].slice(-LAST);

// n อันที่ใช้บ่อยสุด ที่ยังไม่พอเติมจาก base แล้วคืนตามลำดับใน list ปุ่มจึงไม่สลับที่กันทุกครั้งที่ส่ง
export function topOf(list, base, used, n = 5) {
  const times = x => used.filter(y => y === x).length;
  const best = [...new Set([...base, ...list])].map(x => [x, times(x)]).sort((a, b) => b[1] - a[1]).slice(0, n).map(([x]) => x);
  return list.filter(x => best.includes(x));
}

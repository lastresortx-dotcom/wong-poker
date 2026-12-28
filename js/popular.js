// ธีมโต๊ะยอดนิยมของกลุ่ม นับจากใบผลเกม: หนึ่งคนหนึ่งเกมนับหนึ่งครั้ง ในใบมีแค่ยอดรวมของแต่ละธีม ไม่มีว่าใครใช้

export const okTheme = x => typeof x === 'string' && /^[a-z]{2,16}$/.test(x);

// themes = { pid: ธีม }, played = pid ของคนที่ได้เล่นในเกมนั้น → { ธีม: กี่คน }
export function countThemes(themes = {}, played) {
  const n = {};
  for (const pid of played) if (okTheme(themes[pid])) n[themes[pid]] = (n[themes[pid]] || 0) + 1;
  return n;
}

// เรียงจากใช้บ่อยสุด เท่ากันเรียงตาม ids (ลำดับในหน้าตั้งค่า) ธีมที่ไม่มีคนใช้หรือเลิกมีแล้วไม่นับ
export function topThemes(games, ids, size = 3) {
  const sum = {};
  for (const g of games) for (const [id, n] of Object.entries(g.themes || {})) if (n > 0) sum[id] = (sum[id] || 0) + n;
  return ids.filter(id => sum[id]).sort((a, b) => sum[b] - sum[a]).slice(0, size);
}

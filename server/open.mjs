// เปิดห้องติดๆ กันหลายห้อง ดูว่ามีครั้งไหนเปิดไม่ได้ไหม: node open.mjs https://... กุญแจ 30
const [base, key, n = 30] = process.argv.slice(2), took = [], bad = [];
for (let i = 0; i < +n; i++) {
  const at = performance.now();
  const r = await fetch(`${base}/room`, { method: 'POST', headers: { 'X-Trial-Key': key }, body: JSON.stringify({ cfg: { mode: 'cash', sb: 5, stack: 1000 }, owner: 'a'.repeat(20) }) });
  took.push(performance.now() - at);
  if (!r.ok) bad.push(`ครั้งที่ ${i + 1}: ${r.status}`);
  await r.arrayBuffer();
}
took.sort((x, y) => x - y);
console.log(`เปิด ${n} ห้อง พลาด ${bad.length}`, bad, `ms กลาง ${Math.round(took[n >> 1])} ช้าสุด ${Math.round(took.at(-1))}`);
process.exit(bad.length ? 1 : 0);

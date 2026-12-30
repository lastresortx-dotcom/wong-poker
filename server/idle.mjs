// ตรวจว่าห้องที่ทุกคนออกไปหยุดรอไว้ แล้วกลับมาเล่นมือเดิมต่อได้ และปิดห้องแล้วหายจริง
// เปิดเซิร์ฟเวอร์ด้วย npx wrangler dev --var EMPTY_MS:2000 แล้ว node idle.mjs http://localhost:8787 กุญแจ
const [base, key] = process.argv.slice(2), A = 'a'.repeat(20), B = 'b'.repeat(20), wait = ms => new Promise(r => setTimeout(r, ms));
const { code } = await (await fetch(`${base}/room`, { method: 'POST', headers: { 'X-Trial-Key': key }, body: JSON.stringify({ cfg: { mode: 'cash', sb: 5, stack: 1000, turnSec: 30 }, owner: A }) })).json();
const join = async token => {
  const ws = new WebSocket(`${base.replace(/^http/, 'ws')}/room/${code}`), got = { ws, do: m => ws.send(JSON.stringify(m)) };
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.t === 'view') got.v = m.v; if (m.t === 'bye') got.bye = m.why; };
  ws.onopen = () => got.do({ t: 'hello', token, name: token[0] });
  await wait(1500);
  return got;
};
const must = (ok, why) => { if (!ok) { console.error('พลาด:', why); process.exit(1); } };
let a = await join(A), b = await join(B);
a.do({ t: 'start' }); await wait(1500);
const cards = x => JSON.stringify(x.v.players.map(p => p.cards)), was = [a.v.handNo, a.v.turn, cards(a), cards(b)];
must(a.v.phase === 'playing', 'เกมไม่เริ่ม');
a.ws.close(); b.ws.close();
await wait(8000);
a = await join(A); b = await join(B); await wait(1500);
must(JSON.stringify([a.v.handNo, a.v.turn, cards(a), cards(b)]) === JSON.stringify(was), 'กลับมาแล้วไม่ใช่มือเดิม');
must(a.v.turnLeft > 38000, `เวลาเดินตอนไม่มีคน เหลือ ${a.v.turnLeft}`); // ห้องที่หยุดแล้วเปิดใหม่ให้เวลา 45 วินาที
a.do({ t: 'close' }); await wait(1500);
must(b.bye === 'closed', 'เพื่อนไม่รู้ว่าปิดห้อง');
must((await join(B)).bye === 'notfound', 'ห้องที่ปิดแล้วยังอยู่');
console.log('ผ่าน'); process.exit(0);

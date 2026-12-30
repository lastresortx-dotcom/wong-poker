// ให้บอทเข้าไปเล่นในเซิร์ฟเวอร์จริงหรือเซิร์ฟเวอร์จำลองในเครื่อง แล้วตรวจว่าไพ่คนอื่นไม่รั่วและชิปไม่หาย
// node server/bots.mjs http://localhost:8787 --key=กุญแจ --bots=10 --mode=cash --sec=30 [--drop] [--push]
const [base, ...rest] = process.argv.slice(2);
const opt = { key: process.env.TRIAL_KEY || '', bots: 10, mode: 'cash', sec: 30, drop: false, think: 60, ...Object.fromEntries(rest.map(x => { const [k, v = true] = x.replace(/^--/, '').split('='); return [k, v]; })) };
const N = +opt.bots, wait = ms => new Promise(r => setTimeout(r, ms));
const token = i => `bot${String(i).padStart(2, '0')}-${run}`, run = Math.random().toString(36).slice(2).padEnd(16, '0');
const cfg = opt.mode === 'cash' ? { mode: 'cash', sb: 5, stack: 1000, turnSec: 10 }
  : { mode: 'tournament', sb: 25, stack: 1500, turnSec: 10, levelMin: 1, split: N > 10, buyIn: 100 };

const r = await fetch(`${base}/room`, { method: 'POST', headers: { 'X-Trial-Key': opt.key }, body: JSON.stringify({ cfg, owner: token(0) }) });
if (!r.ok) throw new Error(`เปิดห้องไม่ได้: ${r.status} ${await r.text()}`);
const { code } = await r.json(), errors = new Set(), rtt = [], count = { views: 0, acts: 0, reconnects: 0, bytes: 0, maxGap: 0 };
let top = 0, champion = false;

class Bot {
  constructor(i) { this.i = i; this.dial(); this.timer = setInterval(() => this.beat(), 2000); }
  dial() {
    const ws = this.ws = new WebSocket(`${base.replace(/^http/, 'ws')}/room/${code}`);
    ws.onopen = () => { ws.send(JSON.stringify({ t: 'hello', token: token(this.i), name: 'Bot' + this.i, anon: true })); };
    ws.onmessage = e => { count.bytes += e.data.length; this.hear(JSON.parse(e.data)); };
    ws.onclose = () => { if (this.over || ws !== this.ws) return; this.did = null; count.reconnects++; setTimeout(() => this.dial(), 500); };
    ws.onerror = () => {};
  }
  send(m) { if (this.ws.readyState === 1) this.ws.send(JSON.stringify(m)); }
  beat() { this.pinged = performance.now(); this.send({ t: 'ping', n: this.n || 0 }); }
  hear(m) {
    if (m.t === 'pong' && this.pinged) { rtt.push(performance.now() - this.pinged); this.pinged = 0; }
    if (m.t === 'bye' && !this.over) errors.add(`บอท ${this.i} ถูกตัด: ${m.why}`);
    if (m.t !== 'view') return;
    const now = performance.now(); if (this.at) count.maxGap = Math.max(count.maxGap, now - this.at); this.at = now;
    const { v } = m; this.v = v; this.n = m.n; count.views++; top = Math.max(top, v.handNo);
    this.check(v);
    if (v.phase === 'finished') champion = true;
    if (v.opts && v.turnNo !== this.did) { this.did = v.turnNo; setTimeout(() => this.act(v), Math.random() * opt.think); }
    const me = v.players.find(p => p.id === v.me);
    if (opt.mode === 'cash' && me?.stack === 0 && !me.inHand) this.send({ t: 'rebuy' });
  }
  act(v) {
    const { opts: o } = v, x = Math.random();
    count.acts++;
    if (opt.push) return this.send({ t: 'act', turnNo: v.turnNo, ...(o.canRaise ? { a: 'raise', amt: o.maxTo } : { a: o.toCall ? 'call' : 'check' }) });
    this.send({ t: 'act', turnNo: v.turnNo, ...(o.canRaise && x > .9 ? { a: 'raise', amt: x > .97 ? o.maxTo : o.minTo } : { a: o.toCall ? (x < .4 ? 'fold' : 'call') : 'check' }) });
    setTimeout(() => { if (this.v.turnNo === v.turnNo && this.v.opts) this.send({ t: 'act', turnNo: v.turnNo, a: 'fold' }); }, 400);
  }
  // ไพ่คนอื่นต้องเป็น null เว้นแต่เปิดแล้ว และต้องไม่มีสำรับหรือ token หลุดมา
  check(v) {
    for (const p of v.players) if (p.id !== v.me && !p.show && v.street !== 'end' && p.cards?.some(Boolean)) errors.add('เห็นไพ่ของคนอื่น');
    const text = JSON.stringify(v);
    if (/"(deck|token|accounts|owner)"/.test(text)) errors.add('มีข้อมูลลับในภาพที่ส่ง');
    for (let i = 0; i < N; i++) if (text.includes(token(i))) errors.add('token หลุด');
    if (opt.mode === 'cash' && v.players.length === N && !v.rake) {
      const chips = v.players.reduce((n, p) => n + p.stack + (p.total || 0), 0), bought = v.players.reduce((n, p) => n + p.bought, 0);
      if (v.street && v.street !== 'end' && chips !== bought) errors.add(`ชิปไม่ตรง: มี ${chips} ซื้อ ${bought}`);
    }
  }
}

const bots = Array.from({ length: N }, (_, i) => new Bot(i));
for (let i = 0; i < 100 && !bots.every(b => b.v?.players.length >= N); i++) await wait(100);
bots[0].send({ t: 'start' });
await wait(1000);
bots[1].send({ t: 'pause', on: true }); // ไม่ใช่เจ้าห้อง สั่งแล้วต้องไม่มีผล
console.log(`ห้อง ${code} บอท ${N} ตัว โหมด ${opt.mode}`);
const until = Date.now() + opt.sec * 1000;
while (Date.now() < until && !champion) {
  await wait(1000);
  if (opt.drop) bots[Math.floor(Math.random() * N)].ws.close();
}
if (bots.some(b => b.v?.paused)) errors.add('คนที่ไม่ใช่เจ้าห้องสั่งพักได้');
if (!champion && bots.some(b => !(performance.now() - b.at < 15000))) errors.add('มีบอทที่ต่อไม่ได้หรือไม่ได้รับภาพล่าสุด');
if (!top) errors.add('เกมไม่เริ่ม');
for (const b of bots) { b.over = true; clearInterval(b.timer); if (b.i) b.ws.close(); }
bots[0].send({ t: 'close' }); await wait(500); bots[0].ws.close();
rtt.sort((a, b) => a - b);
const pick = q => rtt.length ? Math.round(rtt[Math.floor(rtt.length * q)] * 10) / 10 : null;
console.log({ hands: top, champion, ...count, maxGap: Math.round(count.maxGap), pingMs: { p50: pick(.5), p95: pick(.95) } });
if (errors.size) { console.error('พลาด:', [...errors]); process.exit(1); }
console.log('ผ่าน');
process.exit(0);

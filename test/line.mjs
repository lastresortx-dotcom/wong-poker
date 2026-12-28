// สายเชื่อมต่อจำลองในหน้าเดียว ไว้ทดสอบเน็ตสะดุดโดยไม่ต้องใช้เน็ตจริง ไม่แตะห้องที่เซฟไว้ และไม่ส่งอะไรออกไปข้างนอก
import { Host, Client } from '../js/net.js';

const wait = ms => new Promise(r => setTimeout(r, ms));
export async function until(fn, ms) {
  const t = performance.now();
  while (!fn()) { if (performance.now() - t > ms) return Infinity; await wait(10); }
  return performance.now() - t;
}

const line = { rooms: new Map(), lose: null }; // lose(from, msg, conn) = true แล้วข้อความหายเงียบๆ
class Conn {
  constructor(side, line) { Object.assign(this, { side, line, open: false, on_: {} }); }
  on(ev, fn) { (this.on_[ev] ||= []).push(fn); }
  emit(ev, x) { for (const f of this.on_[ev] || []) f(x); }
  send(m) { const s = JSON.stringify(m); if (!this.line.lose?.(this.side, m, this)) setTimeout(() => this.other.open && this.other.emit('data', JSON.parse(s)), 2); }
  close() { if (this.shut) return; this.shut = true; this.open = false; this.emit('close'); if (!this.line.lose?.(this.side, { t: 'close' }, this)) setTimeout(() => this.other.close(), 2); }
}
const fakePeer = net => class {
  constructor(id) { this.on_ = {}; if (typeof id === 'string') net.rooms.set(id, this); setTimeout(() => this.emit('open'), 1); }
  on(ev, fn) { (this.on_[ev] ||= []).push(fn); }
  emit(ev, x) { for (const f of this.on_[ev] || []) f(x); }
  connect(id) {
    const a = new Conn('client', net), b = new Conn('host', net);
    a.other = b; b.other = a; net.made = (net.made || 0) + 1;
    setTimeout(() => { net.rooms.get(id).emit('connection', b); a.open = b.open = true; b.emit('open'); a.emit('open'); }, 5);
    return a;
  }
  destroy() {}
};

class QuietHost extends Host {
  openRelay() { this.onStatus('ok'); }
  save() {}
  record() {}
  admit(conn, info, m) { this.table.s.accounts[m.token] ??= { pid: m.token, name: m.name }; super.admit(conn, info, { ...m, anon: false }, null); }
  close() { this.closed = true; this.stopLoop(); clearInterval(this.beat); }
}
class QuietClient extends Client {
  constructor(o) { super(o); this.ticket = Promise.resolve(null); }
  tryRelay() {}
}

// เจ้าห้องหนึ่งคนกับเพื่อนหนึ่งคน เริ่มเล่นแล้ว
export async function room(cfg = {}) {
  const net = { ...line, rooms: new Map() }, old = globalThis.Peer, none = () => {}, code = 'TEST' + Math.random().toString(36).slice(2, 8), seen = { views: [], status: [], says: [] };
  globalThis.Peer = fakePeer(net);
  const cb = { onStatus: none, onSay: (...x) => seen.says.push(x), onHistory: none, onSeason: none, onRecap: none, onChat: none, onFace: none };
  const host = new QuietHost({ ...cb, code, cfg: { mode: 'cash', sb: 5, stack: 1000, turnSec: 30, ...cfg }, token: 'h'.repeat(20), name: 'Host', onView: v => { seen.host = v; } });
  const client = new QuietClient({ ...cb, code, token: 'c'.repeat(20), name: 'Friend', onView: v => { seen.v = v; seen.views.push(v); }, onStatus: s => seen.status.push(s) });
  // เพื่อนอีกคนเข้าห้องเดียวกัน
  const others = [], join = (letter, opts) => {
    const got = { status: [], says: [] };
    const c = new QuietClient({ ...cb, code, token: letter.repeat(20), name: letter, onView: v => { got.v = v; }, onStatus: x => got.status.push(x), onSay: (...x) => got.says.push(x), onChat: x => { got.chat = x; }, onHistory: x => { got.hist = x; }, ...opts });
    others.push(c); got.do = m => c.do(m); got.client = c;
    return got;
  };
  const must = async fn => { if (await until(fn, 9000) === Infinity) throw new Error('ห้องจำลองไม่เริ่ม'); };
  await must(() => seen.v && host.table.s.players.length === 2);
  host.do({ t: 'start' });
  await must(() => seen.v?.phase === 'playing');
  const stop = () => { host.close(); client.close(); for (const c of others) c.close(); globalThis.Peer = old; };
  return { host, client, seen, net, stop, join, me: () => seen.v.me };
}

// ห้องที่เซิร์ฟเวอร์เป็นคนแจกไพ่ ใช้ Host และกติกาตัวเดียวกับเว็บ ต่างแค่ไม่มีใครนั่งอยู่ที่เครื่องนี้ และเก็บเกมใน storage
import './browser.js';
import { Host } from '../js/net.js';
import { Table } from '../js/engine.js';

const none = () => {};
const MAX_TEXT = 16384; // ข้อความจากผู้เล่นยาวสุด (รูปโปรไฟล์ราว 9 KB)
const SOON = 3600000; // มารอก่อนเวลานัดได้นานเท่านี้
const PER_SEC = 30; // ส่งถี่กว่านี้ถือว่าแกล้ง ปกติราววินาทีละครั้ง
export const okToken = t => typeof t === 'string' && t.length >= 16 && t.length <= 64;
const randomToken = () => Array.from(crypto.getRandomValues(new Uint8Array(24)), b => b.toString(16).padStart(2, '0')).join('');

// ข้อมูลตั้งต้นของห้องใหม่ คนเปิดห้องได้ปุ่มเจ้าห้อง ห้องที่ใช้บัญชีรู้จากบัญชี ตัวทดลองไม่มีบัญชี รู้จาก owner = token ของเขา
export function newRoom({ code, cfg, owner, startAt, startMin }, now = Date.now()) {
  const t = Table.create({ ...cfg, ...(owner && { tix: 0 }) }); // ตั๋ว satellite ต้องมีบัญชี
  t.s.desk = true;
  t.setStart(startAt, now, startMin);
  return { code, owner, savedAt: now, state: t.s };
}

// WebSocket ฝั่งเซิร์ฟเวอร์ หน้าตาเหมือนสายของ PeerJS ที่ Host รู้จัก
export class Line {
  constructor(ws) {
    Object.assign(this, { ws, open: true, on_: {}, sec: 0, n: 0 });
    ws.addEventListener('message', e => this.receive(e.data));
    const end = () => this.end();
    ws.addEventListener('close', end); ws.addEventListener('error', end);
  }
  on(ev, fn) { (this.on_[ev] ||= []).push(fn); if (ev === 'open' && this.open) fn(); }
  emit(ev, x) { for (const f of this.on_[ev] || []) f(x); }
  receive(text) {
    if (!this.open) return;
    const sec = Math.floor(Date.now() / 1000);
    if (sec !== this.sec) { this.sec = sec; this.n = 0; }
    if (typeof text !== 'string' || text.length > MAX_TEXT || ++this.n > PER_SEC) return this.close();
    let m;
    try { m = JSON.parse(text); } catch { return; }
    // ข้อความแปลกๆ จากคนเดียวต้องไม่ทำให้ห้องของทุกคนล้ม
    try { this.emit('data', m); } catch (e) { console.error(e); }
  }
  send(m) { if (this.open) this.ws.send(JSON.stringify(m)); }
  end() { if (!this.open) return; this.open = false; this.emit('close'); }
  close() { try { this.ws.close(1000); } catch { /* ปิดไปแล้ว */ } this.end(); }
}

export class Room extends Host {
  // keep(ข้อมูลห้อง) = เก็บลง storage, onEnd = เจ้าห้องกดปิดห้อง, cloud = บัญชีและการส่งผลของห้องนี้ (cloud.js) ตัวทดลองไม่มี
  constructor(saved, { keep, onEnd = none, cloud = { enabled: false, me: null } }) {
    super({ code: saved.code, saved, cloud, token: randomToken(), name: '', onView: none, onSay: none, onHistory: none, onSeason: none, onRecap: none, onChat: none, onFace: none,
      onStatus: s => { if (s === 'ended') this.end(); } });
    Object.assign(this, { owner: saved.owner, keep, onEnd });
    cloud.onNeed = () => { for (const [c, i] of this.conns) if (i.token && this.isBoss(i.token)) this.send(c, { t: 'auth' }); };
    clearInterval(this.beat); // เก็บทุกครั้งที่เกมเปลี่ยนอยู่แล้ว ไม่ต้องเก็บซ้ำทุก 2 วินาที
  }
  openPeer() {}
  accept(line) { this.movedAt = Date.now(); super.accept(line); }
  // นานเท่าไรแล้วที่ไม่มีมือใหม่ ไม่มีใครกดอะไร และไม่มีใครเข้ามา ใกล้เวลาที่นัดเริ่มไม่นับว่าเงียบ
  idleFor(now = Date.now()) {
    const { phase, startAt } = this.table.s, hands = this.table.tables.reduce((n, t) => n + t.s.handNo, 0);
    if (hands !== this.hands || (phase === 'lobby' && startAt > now && startAt < now + SOON)) { this.hands = hands; this.movedAt = now; }
    return now - this.movedAt;
  }
  isBoss(token) { return this.owner ? token === this.owner : super.isBoss(token); }
  command(token, m, name) {
    if (m.t === 'auth') { if (this.isBoss(token) && typeof m.pass === 'string') this.cloud.readTicket?.(m.pass).catch(() => {}); return; } // เครื่องตอบเอง ไม่ใช่คนกด
    this.movedAt = Date.now();
    if (m.t === 'rules' && this.owner) m = { ...m, rules: { ...m.rules, tix: 0 } };
    return super.command(token, m, name);
  }
  // เจ้าห้องยังไม่เข้ามาก็ยังอ่านไม่ได้ รอไว้ก่อน ไม่งั้นต้องรออีกชั่วโมง
  async loadBadges(now) { if (this.cloud.ready) await super.loadBadges(now); }
  save() { if (!this.closed) this.keep?.({ code: this.code, owner: this.owner, savedAt: Date.now(), state: this.table.s }); }
  // เลิกเล่นแล้ว: ส่งผลรอบสุดท้ายพร้อมมือของแต่ละคน
  finish() { this.upload(this.table.cash, true); }
  // หยุดนับเวลาและเก็บเกมไว้ เปิดกลับมาเล่นต่อได้
  rest() { this.upload(false); this.save(); this.stop(); }
  end() {
    if (this.closed) return;
    this.finish();
    this.part('closed'); this.stop(); this.onEnd();
  }
  // บอกทุกคนว่าทำไมแล้วตัดสาย
  part(why) { for (const c of [...this.conns.keys()]) { this.send(c, { t: 'bye', why }); setTimeout(() => c.close(), 300); } }
  stop() { this.closed = true; this.stopLoop(); clearInterval(this.beat); }
  close() { this.end(); }
}

// ห้องที่เซิร์ฟเวอร์เป็นคนแจกไพ่ ใช้ Host และกติกาตัวเดียวกับเว็บ ต่างแค่ไม่มีใครนั่งอยู่ที่เครื่องนี้ และเก็บเกมใน storage
import './browser.js';
import { Host } from '../js/net.js';
import { Table } from '../js/engine.js';

const none = () => {};
const MAX_TEXT = 16384; // ข้อความจากผู้เล่นยาวสุด (รูปโปรไฟล์ราว 9 KB)
const PER_SEC = 30; // ส่งถี่กว่านี้ถือว่าแกล้ง ปกติราววินาทีละครั้ง
export const okToken = t => typeof t === 'string' && t.length >= 16 && t.length <= 64;
const randomToken = () => Array.from(crypto.getRandomValues(new Uint8Array(24)), b => b.toString(16).padStart(2, '0')).join('');

// ข้อมูลตั้งต้นของห้องใหม่ owner = token ของคนเปิดห้อง ซึ่งได้ปุ่มเจ้าห้อง
export function newRoom({ code, cfg, owner, startAt, startMin }, now = Date.now()) {
  const t = Table.create({ ...cfg, tix: 0 }); // ตั๋ว satellite ต้องมีบัญชี ตัวทดลองยังไม่มี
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
  // keep(ข้อมูลห้อง) = เก็บลง storage, onEnd = เจ้าห้องกดปิดห้อง
  constructor(saved, { keep, onEnd = none }) {
    super({ code: saved.code, saved, token: randomToken(), name: '', onView: none, onSay: none, onHistory: none, onSeason: none, onRecap: none, onChat: none, onFace: none,
      onStatus: s => { if (s === 'ended') this.end(); } });
    Object.assign(this, { owner: saved.owner, keep, onEnd });
    clearInterval(this.beat); // เก็บทุกครั้งที่เกมเปลี่ยนอยู่แล้ว ไม่ต้องเก็บซ้ำทุก 2 วินาที
  }
  openPeer() {}
  isBoss(token) { return token === this.owner; }
  command(token, m, name) {
    if (m.t === 'rules') m = { ...m, rules: { ...m.rules, tix: 0 } };
    return super.command(token, m, name);
  }
  save() { if (!this.closed) this.keep?.({ code: this.code, owner: this.owner, savedAt: Date.now(), state: this.table.s }); }
  // หยุดนับเวลาและเก็บเกมไว้ เปิดกลับมาเล่นต่อได้
  rest() { this.save(); this.stop(); }
  end() { for (const c of [...this.conns.keys()]) { this.send(c, { t: 'bye', why: 'closed' }); setTimeout(() => c.close(), 300); } this.stop(); this.onEnd(); }
  stop() { this.closed = true; this.stopLoop(); clearInterval(this.beat); }
  close() { this.end(); }
}

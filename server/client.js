// ฝั่งผู้เล่น: ใช้ Client ตัวเดิม เปลี่ยนแค่ทางเชื่อมต่อเป็น WebSocket ไปเซิร์ฟเวอร์ (เว็บจริงยังไม่เรียกไฟล์นี้)
import { Client } from '../js/net.js';

class Link {
  constructor(url) {
    this.on_ = {}; this.open = false;
    const ws = this.ws = new WebSocket(url);
    ws.addEventListener('open', () => { if (this.over) return ws.close(); this.open = true; this.emit('open'); });
    ws.addEventListener('message', e => { if (this.open) this.emit('data', JSON.parse(e.data)); });
    const end = () => this.end();
    ws.addEventListener('close', end); ws.addEventListener('error', end);
  }
  on(ev, fn) { (this.on_[ev] ||= []).push(fn); }
  emit(ev, x) { for (const f of this.on_[ev] || []) f(x); }
  send(m) { if (this.open) this.ws.send(JSON.stringify(m)); }
  end() { if (this.over) return; this.over = true; this.open = false; this.emit('close'); }
  close() { this.end(); this.ws.close(); }
}

// server เช่น wss://ชื่อ.workers.dev
export const clientFor = server => class extends Client {
  tryDirect(round) {
    const link = round.link = new Link(`${server}/room/${this.code}`);
    this.use(round, link, false);
    link.on('close', () => { if (round === this.round && !this.conn) { this.hangUp(); this.retry(); } }); // ต่อไม่ติดตั้งแต่แรก
  }
  tryRelay() {}
  hangUp() { const link = this.round?.link; super.hangUp(); link?.close(); }
};

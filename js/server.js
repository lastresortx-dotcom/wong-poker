// ห้องที่เซิร์ฟเวอร์เป็นคนแจกไพ่: เปิดห้อง ต่อเข้าห้อง และตามผลที่ยังค้างอยู่ คนเปิดห้องเป็นผู้เล่นคนหนึ่งที่สั่งเกมได้ ปิดเครื่องไปเกมก็เดินต่อ
import { Client } from './net.js';
import * as cloud from './cloud.js';
import cfg from './server-config.js';

export const hasServer = !!cfg.url;
const KEY = 'poker-server-rooms' + (new URLSearchParams(location.search).get('p') || '');
const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; } };
const keep = list => { try { if (list.length) localStorage.setItem(KEY, JSON.stringify(list)); else localStorage.removeItem(KEY); } catch { /* โหมดส่วนตัว */ } };

// ส่งเป็นข้อความธรรมดา เบราว์เซอร์จึงไม่ต้องถามเซิร์ฟเวอร์ก่อนทุกครั้ง
async function post(path, data) {
  const r = await fetch(cfg.url + path, { method: 'POST', body: JSON.stringify({ ...data, pass: await cloud.pass() }), signal: AbortSignal.timeout?.(15000) });
  if (!r.ok) throw Object.assign(new Error(`server ${r.status}`), { status: r.status });
  return r.json();
}

// เปิดห้องใหม่ คืนรหัสห้อง และจำไว้ว่าเราเปิด
export async function openRoom(info) {
  const { code } = await post('/room', info);
  keep([...load().filter(x => x.code !== code), { code, pid: cloud.me.pid }]);
  return code;
}
// ห้องของเราที่ยังเปิดอยู่ ใหม่สุดก่อน ถามแล้วเซิร์ฟเวอร์ส่งผลที่ค้างไปด้วย ห้องที่ปิดและส่งครบแล้วเลิกจำ
export async function myRooms() {
  const open = [];
  for (const { code, pid } of load().reverse()) {
    if (!cloud.me || pid !== cloud.me.pid) continue;
    const r = await post('/room/' + code).catch(e => { if (e.status === 403) return { open: false, left: 0 }; throw e; });
    if (r.open) open.push(code); else if (!r.left) keep(load().filter(x => x.code !== code));
  }
  return open;
}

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

export class ServerClient extends Client {
  get server() { return true; }
  tryDirect(round) {
    const link = round.link = new Link(`${cfg.url.replace(/^http/, 'ws')}/room/${this.code}`);
    this.use(round, link, false);
    // ผลเกมส่งในชื่อเจ้าห้อง บัตรผ่านหมดอายุทุกชั่วโมง เซิร์ฟเวอร์จึงขอใบใหม่ได้ ขอได้เฉพาะเซิร์ฟเวอร์ ห้องแบบเดิมไม่มีทางนี้
    link.on('data', m => { if (m?.t === 'auth') this.proof().then(pass => { if (pass) link.send({ t: 'auth', pass }); }); });
    link.on('close', () => { if (round === this.round && !this.conn) { this.hangUp(); this.retry(); } }); // ต่อไม่ติดตั้งแต่แรก
  }
  tryRelay() {}
  proof() { return cloud.pass().catch(() => null); }
  hangUp() { const link = this.round?.link; super.hangUp(); link?.close(); }
}

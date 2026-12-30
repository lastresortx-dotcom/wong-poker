// ทางเข้าของเซิร์ฟเวอร์บน Cloudflare: หนึ่งห้องคือหนึ่ง Durable Object
import { DurableObject } from 'cloudflare:workers';
import { Room, Line, newRoom, okToken } from './room.js';
import { newCode } from '../js/net.js';

const EMPTY = 60000; // มิลลิวินาที (ตั้ง EMPTY_MS ให้สั้นลงตอนทดสอบได้) ไม่มีใครต่ออยู่นานเท่านี้ หยุดห้องไว้ก่อน จะได้ไม่กินโควตา
const FORGET = 24 * 3600000; // ไม่มีใครกลับมานานเท่านี้ ลบห้อง
const LOCATION = 'apac-se';

export class PokerRoom extends DurableObject {
  get empty() { return +this.env.EMPTY_MS || EMPTY; }

  create(info) {
    const { kv } = this.ctx.storage;
    if (kv.get('room')) return false;
    kv.put('room', JSON.stringify(newRoom(info)));
    this.ctx.storage.setAlarm(Date.now() + FORGET);
    return true;
  }

  wake() {
    if (this.room) return this.room;
    const text = this.ctx.storage.kv.get('room');
    if (!text) return null;
    this.ctx.storage.deleteAlarm();
    this.room = new Room(JSON.parse(text), {
      keep: x => this.ctx.storage.kv.put('room', JSON.stringify(x)),
      onEnd: () => { this.forget(); },
    });
    this.watch = setInterval(() => this.idle(), Math.min(15000, this.empty));
    this.busyAt = Date.now();
    return this.room;
  }

  idle() {
    if (this.room.conns.size) { this.busyAt = Date.now(); return; }
    if (Date.now() - this.busyAt < this.empty) return;
    this.room.rest();
    this.sleep();
    this.ctx.storage.setAlarm(Date.now() + FORGET);
  }
  sleep() { clearInterval(this.watch); this.room = null; }
  async forget() { this.sleep(); await this.ctx.storage.deleteAlarm(); await this.ctx.storage.deleteAll(); }
  async alarm() { if (!this.room) await this.forget(); }

  // วัดชั่วคราว: ห้องหนึ่งห้องยิงออกไปข้างนอกได้กี่ครั้ง
  probe() {
    const [client, ws] = Object.values(new WebSocketPair());
    ws.accept();
    const burst = async n => { let ok = 0; try { for (; ok < n; ok++) await (await fetch('https://firestore.googleapis.com/$discovery/rest?version=none')).arrayBuffer(); } catch (e) { return { ok, err: String(e) }; } return { ok }; };
    ws.addEventListener('message', async e => {
      const { how, n } = JSON.parse(e.data);
      if (how === 'msg') return ws.send(JSON.stringify({ how, ...await burst(n) }));
      let left = n, ok = 0; const t = setInterval(async () => { if (left-- <= 0) return; const r = await burst(1); ok += r.ok; if (r.err || !left) { clearInterval(t); ws.send(JSON.stringify({ how, ok, err: r.err })); } }, 100);
    });
    return new Response(null, { status: 101, webSocket: client });
  }

  fetch(req) {
    if (new URL(req.url).pathname.endsWith('/probe')) return this.probe();
    const [client, ws] = Object.values(new WebSocketPair()), room = this.wake();
    ws.accept();
    if (room) room.accept(new Line(ws));
    else { ws.send(JSON.stringify({ t: 'bye', why: 'notfound' })); ws.close(1000); }
    return new Response(null, { status: 101, webSocket: client });
  }
}

const roomOf = (env, code) => env.ROOM.get(env.ROOM.idFromName(code), { locationHint: LOCATION });
const same = async (a, b) => {
  const [x, y] = await Promise.all([a, b].map(s => crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))));
  return crypto.subtle.timingSafeEqual(x, y);
};

export default {
  async fetch(req, env) {
    const { pathname } = new URL(req.url), code = pathname.match(/^\/room\/([A-Z2-9]{6})$/)?.[1];
    if (pathname === `/${env.TRIAL_KEY}/probe`) return roomOf(env, 'PROBE2').fetch(req);
    if (code) return req.headers.get('Upgrade') === 'websocket' ? roomOf(env, code).fetch(req) : new Response('ต้องต่อด้วย WebSocket', { status: 426 });
    if (pathname === '/room' && req.method === 'POST') {
      // ตัวทดลองยังไม่มีบัญชี ใช้กุญแจกันคนนอกมาเปิดห้อง ไม่ได้ตั้งกุญแจ = เปิดห้องไม่ได้
      const key = req.headers.get('X-Trial-Key') || '';
      if (!env.TRIAL_KEY || !await same(key, env.TRIAL_KEY)) return new Response('เปิดห้องไม่ได้', { status: 403 });
      const text = await req.text();
      if (text.length > 20000) return new Response('ข้อมูลยาวเกินไป', { status: 413 });
      let m;
      try { m = JSON.parse(text); } catch { /* ตอบด้านล่าง */ }
      if (!okToken(m?.owner)) return new Response('ข้อมูลไม่ครบ', { status: 400 });
      for (let i = 0; i < 5; i++) {
        const next = newCode();
        if (await roomOf(env, next).create({ code: next, cfg: m.cfg, owner: m.owner, startAt: m.startAt, startMin: m.startMin })) return Response.json({ code: next });
      }
      return new Response('ลองใหม่อีกครั้ง', { status: 503 });
    }
    return new Response('ไม่พบหน้านี้', { status: 404 });
  },
};

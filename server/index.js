// ทางเข้าของเซิร์ฟเวอร์บน Cloudflare: หนึ่งห้องคือหนึ่ง Durable Object
import { DurableObject } from 'cloudflare:workers';
import { Room, Line, newRoom, okToken } from './room.js';
import { Login, RoomCloud, isAdmin, whoIs } from './cloud.js';
import { newCode } from '../js/net.js';
import { CloudError } from '../js/store.js';
import firebase from '../js/cloud-config.js';

const EMPTY = 60000; // มิลลิวินาที (ตั้ง EMPTY_MS ให้สั้นลงตอนทดสอบได้) ไม่มีใครต่ออยู่นานเท่านี้ หยุดห้องไว้ก่อน จะได้ไม่กินโควตา
const STILL = 30 * 60000; // (STILL_MS) มีคนเปิดหน้าค้างไว้แต่ไม่มีใครเล่นนานเท่านี้ ก็หยุดห้องเหมือนกัน แท็บที่ลืมปิดทั้งวันกินโควตาฟรีเกือบหมด
const FORGET = 24 * 3600000; // ไม่มีใครกลับมานานเท่านี้ ปิดห้อง
const KEEP = 30 * FORGET; // ผลที่ยังส่งไม่ถึง Firebase ตอนปิดห้อง ลองส่งใหม่ไปเรื่อยๆ นานเท่านี้
const AGAIN = [10 * 60000, 6 * 3600000]; // เว้นช่วงลองใหม่สั้นสุดและยาวสุด (AGAIN_MS = สั้นสุดตอนทดสอบ)
const LOCATION = 'apac-se';
const setup = env => { if (env.STORE_URL) Object.assign(firebase, { storeUrl: env.STORE_URL, authUrl: env.AUTH_URL }); }; // Firebase จำลองตอนทดสอบ

// ตัวตนของเซิร์ฟเวอร์ใน Firebase ทุกห้องมาขอบัตรผ่านจากที่นี่ที่เดียว
export class Account extends DurableObject {
  constructor(ctx, env) { super(ctx, env); setup(env); this.login = new Login(ctx.storage.kv); }
  async pass() { try { return await this.login.pass(); } catch (e) { if (!e.code) console.error(e); return { why: e.code || 'failed' }; } }
}
const account = async env => {
  const r = await env.ACCOUNT.get(env.ACCOUNT.idFromName('server')).pass();
  if (r.why) throw new CloudError(r.why);
  return r;
};

export class PokerRoom extends DurableObject {
  constructor(ctx, env) { super(ctx, env); setup(env); }
  get kv() { return this.ctx.storage.kv; }
  get empty() { return +this.env.EMPTY_MS || EMPTY; }
  get still() { return +this.env.STILL_MS || STILL; }
  get cloud() { return this.account ??= this.kv.get('boss') ? new RoomCloud(this.kv, () => account(this.env)) : undefined; } // ตัวทดลองไม่มีบัญชี

  create({ boss, ...info }) {
    if (this.kv.get('room') || this.kv.get('boss')) return false;
    if (boss) this.kv.put('boss', boss);
    this.kv.put('room', JSON.stringify(newRoom(info)));
    this.ctx.storage.setAlarm(Date.now() + FORGET);
    return true;
  }

  wake() {
    if (this.room) return this.room;
    const text = this.kv.get('room');
    if (!text) return null;
    this.ctx.storage.deleteAlarm();
    this.room = new Room(JSON.parse(text), {
      cloud: this.cloud,
      keep: x => this.kv.put('room', JSON.stringify(x)),
      onEnd: () => { this.forget(); },
    });
    this.watch = setInterval(() => this.idle(), Math.min(15000, this.empty, this.still));
    this.busyAt = Date.now();
    return this.room;
  }

  idle() {
    this.cloud?.retry(); // ส่งไม่ผ่านรอบก่อน
    const some = this.room.conns.size > 0, still = this.room.idleFor() >= this.still;
    if (some && !still) { this.busyAt = Date.now(); return; }
    if (!some && Date.now() - this.busyAt < this.empty) return;
    if (some) this.room.part('rest');
    this.room.rest();
    this.sleep();
    this.ctx.storage.setAlarm(Date.now() + FORGET);
  }
  sleep() { clearInterval(this.watch); this.room = null; }

  // ห้องปิดแล้ว ผลที่ยังส่งไม่ถึงเก็บไว้ลองใหม่ ยิ่งนานยิ่งเว้นห่าง
  async forget() {
    this.sleep();
    this.kv.delete('room');
    await this.cloud?.flush();
    const at = this.kv.get('closed') || Date.now(), age = Date.now() - at;
    if (!this.cloud?.left || age > KEEP) return this.wipe();
    this.kv.put('closed', at);
    return this.ctx.storage.setAlarm(Date.now() + Math.min(Math.max(age, +this.env.AGAIN_MS || AGAIN[0]), AGAIN[1]));
  }
  async wipe() { this.account = undefined; await this.ctx.storage.deleteAlarm(); await this.ctx.storage.deleteAll(); }
  async alarm() {
    if (this.room) return;
    const room = this.wake();
    if (room) { room.finish(); room.stop(); }
    await this.forget();
  }

  // เจ้าห้องเปิดเว็บ: ส่งผลที่ค้างอยู่ แล้วบอกว่าห้องยังเปิดอยู่ไหม null = ไม่ใช่เจ้าห้อง
  async visit(pass) {
    if (!this.cloud) return { open: false, left: 0 };
    const who = await this.cloud.readTicket(pass);
    if (who?.pid !== this.cloud.me.pid) return null;
    await this.cloud.flush();
    const open = !!this.kv.get('room'), { left } = this.cloud;
    if (!open && !left) await this.wipe();
    return { open, left };
  }

  fetch() {
    const [client, ws] = Object.values(new WebSocketPair()), room = this.wake();
    ws.accept();
    if (room) room.accept(new Line(ws));
    else { ws.send(JSON.stringify({ t: 'bye', why: 'gone' })); ws.close(1000); }
    return new Response(null, { status: 101, webSocket: client });
  }
}

const roomOf = (env, code) => env.ROOM.get(env.ROOM.idFromName(code), { locationHint: LOCATION });
const same = async (a, b) => {
  const [x, y] = await Promise.all([a, b].map(s => crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))));
  return crypto.subtle.timingSafeEqual(x, y);
};
const say = (status, why) => Response.json({ why }, { status });

// ใครเปิดห้องได้: เว็บจริงต้องเป็นสมาชิกที่อนุมัติแล้ว ตัวทดลองไม่มีบัญชี ใช้กุญแจกันคนนอก ไม่ได้ตั้งกุญแจ = เปิดห้องไม่ได้
async function opener(req, env, m) {
  if (env.FIREBASE === 'on') {
    const who = await whoIs(m.pass);
    if (who && m.cfg?.final && !await isAdmin(m.pass, who.uid)) return null;
    return who ? { boss: { uid: who.uid, pid: who.pid, name: who.name } } : null;
  }
  return env.TRIAL_KEY && await same(req.headers.get('X-Trial-Key') || '', env.TRIAL_KEY) && okToken(m.owner) ? { owner: m.owner } : null;
}

async function answer(req, env) {
  const { pathname } = new URL(req.url), [, path, code] = pathname.match(/^\/(room)(?:\/([A-Z2-9]{6}))?$/) || [];
  if (pathname === '/account' && env.FIREBASE === 'on') return Response.json({ uid: (await account(env)).uid }); // ไม่ใช่ความลับ ใช้ใส่ใน firestore.rules
  if (!path) return say(404, 'path');
  if (code && req.headers.get('Upgrade') === 'websocket') return roomOf(env, code).fetch(req);
  if (req.method !== 'POST') return say(405, 'method');
  const text = await req.text();
  if (text.length > 20000) return say(413, 'long');
  let m;
  try { m = JSON.parse(text); } catch { /* ตอบด้านล่าง */ }
  if (!m || typeof m !== 'object') return say(400, 'json');
  if (code) {
    const r = await roomOf(env, code).visit(m.pass);
    return r ? Response.json(r) : say(403, 'boss');
  }
  const by = await opener(req, env, m);
  if (!by) return say(403, 'member');
  for (let i = 0; i < 5; i++) {
    const next = newCode(true);
    if (await roomOf(env, next).create({ ...by, code: next, cfg: m.cfg, startAt: m.startAt, startMin: m.startMin })) return Response.json({ code: next });
  }
  return say(503, 'busy');
}

export default {
  async fetch(req, env) {
    setup(env);
    let r;
    try { r = await answer(req, env); } catch (e) { if (!e.code) console.error(e); r = say(503, 'firebase'); } // ถาม Firebase ไม่ได้ตอนนี้
    if (r.status === 101) return r;
    r = new Response(r.body, r);
    r.headers.set('Access-Control-Allow-Origin', '*'); // ไม่มี cookie สิทธิ์อยู่ที่บัตรผ่านในข้อความ
    return r;
  },
};

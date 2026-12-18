// เชื่อมต่อผู้เล่นแบบ P2P: เบราว์เซอร์ของเจ้าห้องถือโต๊ะจริง คนอื่นได้เฉพาะ view ของตัวเอง
/* global Peer */
import { Table, randomInt } from './engine.js';

const PREFIX = 'wong-poker-v1-';
const ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const SAVE_KEY = 'poker-host';
const MAX_CONNS = 30;

export const newCode = () => Array.from({ length: 6 }, () => ALPHA[randomInt(ALPHA.length)]).join('');
export const parseCode = text => (String(text).toUpperCase().match(/[A-Z2-9]{6}(?=\s*$)/) || [])[0] || null;

export function savedRoom() {
  try { return JSON.parse(localStorage.getItem(SAVE_KEY)); } catch { return null; }
}

export class Host {
  constructor({ code, cfg, saved, token, name, onView, onStatus }) {
    Object.assign(this, { code, token, name, onView, onStatus, isHost: true });
    this.conns = new Map(); // conn -> { token, name, last }
    const now = Date.now();
    if (saved) {
      this.table = new Table(saved.state);
      this.table.shift(now - saved.savedAt); // เวลาไม่เดินระหว่างที่ปิดหน้าไป
      for (const p of this.table.s.players) p.conn = p.token === token;
      // ให้เวลาเพื่อนต่อกลับเข้ามาก่อนนับเวลาตานี้ใหม่
      const st = this.table.s;
      if (st.turn) { st.turnMs = st.cfg.turnSec * 1000 + 15000; st.deadline = (st.pausedAt ?? now) + st.turnMs; }
    } else {
      this.table = Table.create(cfg);
      this.table.join(token, name);
    }
    this.openPeer(0);
    this.timer = setInterval(() => this.loop(), 250);
    this.beat = setInterval(() => this.save(), 2000);
    queueMicrotask(() => this.publish());
  }

  openPeer(tries) {
    if (this.closed) return;
    const peer = this.peer = new Peer(PREFIX + this.code);
    peer.on('open', () => this.onStatus('ok'));
    peer.on('connection', c => this.accept(c));
    peer.on('disconnected', () => setTimeout(() => {
      if (!this.closed && !peer.destroyed && peer.disconnected) peer.reconnect();
    }, 2000));
    peer.on('error', e => {
      if (this.closed || peer !== this.peer) return;
      if (e.type === 'unavailable-id' && tries >= 20) return this.onStatus('dup');
      if (['unavailable-id', 'network', 'server-error', 'socket-error', 'socket-closed'].includes(e.type)) {
        this.onStatus('connecting');
        // ถ้ามีเพื่อนต่ออยู่แล้วอย่าทำลาย peer: 'disconnected' จะพยายามต่อให้เอง
        if (this.conns.size && e.type !== 'unavailable-id') return;
        peer.destroy();
        setTimeout(() => this.openPeer(tries + 1), 3000);
      }
    });
  }

  accept(conn) {
    if (this.conns.size >= MAX_CONNS) return conn.on('open', () => conn.close());
    const info = { token: null, last: Date.now() };
    this.conns.set(conn, info);
    conn.on('data', m => {
      if (!m || typeof m !== 'object') return;
      info.last = Date.now();
      if (m.t === 'ping') return this.send(conn, { t: 'pong' });
      if (m.t === 'hello') {
        if (info.token || typeof m.token !== 'string' || m.token.length < 16 || m.token.length > 64) return;
        // token ของเจ้าห้องใช้ได้จากแท็บเจ้าห้องเท่านั้น
        if (m.token === this.token) return this.drop(conn, 'same');
        for (const [c, i] of [...this.conns]) if (i.token === m.token) { i.token = null; this.drop(c, 'replaced'); }
        info.token = m.token; info.name = m.name;
        this.table.join(m.token, m.name);
        return this.publish();
      }
      if (info.token) this.command(info.token, m, info.name);
    });
    conn.on('close', () => this.gone(conn));
    conn.on('error', () => this.gone(conn));
  }

  send(conn, msg) { try { if (conn.open) conn.send(msg); } catch { /* loop จะเก็บกวาดเอง */ } }

  drop(conn, why) {
    this.send(conn, { t: 'bye', why });
    setTimeout(() => conn.close(), 500);
    this.gone(conn);
  }

  gone(conn) {
    const info = this.conns.get(conn);
    if (!info) return;
    this.conns.delete(conn);
    const p = info.token && this.table.byToken(info.token);
    if (p) { p.conn = false; this.publish(); }
  }

  // คำสั่งจากผู้เล่น (รวมเจ้าห้องเอง) engine เป็นคนตรวจว่าทำได้ไหม
  command(token, m, name = this.name) {
    const t = this.table, now = Date.now(), p = t.byToken(token), id = p?.id, host = token === this.token;
    let ok = false;
    if (m.t === 'sit') ok = t.sit(token, name, m.seat);
    else if (host && m.t === 'start') ok = t.start(now);
    else if (host && m.t === 'pause') ok = t.pause(!!m.on, now);
    else if (host && m.t === 'reset') { t.reset(); ok = true; }
    else if (host && m.t === 'kick') ok = this.kick(m.id, now);
    else if (!p) return;
    // turnNo กันกดซ้ำแล้วไปโดนตาถัดไป
    else if (m.t === 'act') ok = m.turnNo === t.s.turnNo && t.act(id, m.a, m.amt, now);
    else if (m.t === 'leave') ok = t.leave(id, now);
    else if (m.t === 'sitout') ok = t.sitOut(id, !!m.on, now);
    else if (m.t === 'rebuy') ok = t.rebuy(id);
    else if (m.t === 'show') ok = t.showCards(id);
    if (ok) this.publish();
  }

  kick(id, now) {
    const p = this.table.byId(id);
    if (!p || p.token === this.token) return false;
    this.table.leave(id, now);
    for (const [c, i] of [...this.conns]) if (i.token === p.token) this.drop(c, 'kicked');
    return true;
  }

  loop() {
    const now = Date.now();
    for (const [c, i] of [...this.conns]) if (now - i.last > 15000) { this.gone(c); c.close(); }
    if (this.table.tick(now)) this.publish();
  }

  publish() {
    if (this.closed) return;
    const now = Date.now(), t = this.table;
    for (const [c, i] of this.conns) if (i.token) this.send(c, { t: 'view', v: t.viewFor(t.byToken(i.token)?.id, now) });
    this.save();
    this.onView(t.viewFor(t.byToken(this.token)?.id, now));
  }

  save() {
    if (this.closed) return;
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify({ code: this.code, token: this.token, savedAt: Date.now(), state: this.table.s }));
    } catch { /* โหมดส่วนตัว */ }
  }

  do(msg) { this.command(this.token, msg); }

  close() {
    for (const c of this.conns.keys()) this.send(c, { t: 'bye', why: 'closed' });
    this.closed = true;
    clearInterval(this.timer); clearInterval(this.beat);
    localStorage.removeItem(SAVE_KEY);
    setTimeout(() => this.peer.destroy(), 500);
  }
}

export class Client {
  constructor({ code, token, name, onView, onStatus }) {
    Object.assign(this, { code, token, name, onView, onStatus, isHost: false });
    this.connect();
    this.timer = setInterval(() => this.loop(), 4000);
    this.wake = () => { if (document.visibilityState === 'visible') this.loop(); };
    document.addEventListener('visibilitychange', this.wake);
  }

  connect() {
    if (this.closed) return;
    const old = this.peer;
    const peer = this.peer = new Peer();
    old?.destroy();
    this.conn = null;
    this.last = Date.now();
    if (!this.missing) this.onStatus('connecting');
    peer.on('open', () => {
      if (peer !== this.peer) return;
      const conn = this.conn = peer.connect(PREFIX + this.code, { reliable: true, serialization: 'json' });
      conn.on('open', () => conn.send({ t: 'hello', token: this.token, name: this.name }));
      conn.on('data', m => {
        if (peer !== this.peer || this.closed) return;
        this.last = Date.now();
        if (m?.t === 'view') { this.missing = false; this.onStatus('ok'); this.onView(m.v); }
        else if (m?.t === 'bye') { this.close(); this.onStatus(m.why); }
      });
      conn.on('close', () => { if (peer === this.peer && !this.closed) { this.onStatus('lost'); this.retry(peer); } });
    });
    peer.on('error', e => {
      if (peer !== this.peer || this.closed) return;
      if (e.type === 'peer-unavailable') { this.missing = true; this.onStatus('notfound'); }
      this.retry(peer, 4000);
    });
  }

  retry(peer, ms = 1500) {
    if (this.closed || peer !== this.peer || this.pending) return;
    this.pending = setTimeout(() => { this.pending = null; this.connect(); }, ms);
  }

  loop() {
    if (this.closed || this.pending) return;
    if (Date.now() - this.last > 13000) return this.connect();
    this.do({ t: 'ping' });
  }

  do(msg) { try { if (this.conn?.open) this.conn.send(msg); } catch { this.retry(this.peer); } }

  close() {
    this.closed = true;
    clearInterval(this.timer); clearTimeout(this.pending);
    document.removeEventListener('visibilitychange', this.wake);
    this.peer?.destroy();
  }
}

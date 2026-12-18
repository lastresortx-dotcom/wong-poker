// เชื่อมต่อผู้เล่นแบบ P2P: เบราว์เซอร์ของเจ้าห้องถือโต๊ะจริง คนอื่นได้เฉพาะ view ของตัวเอง
/* global Peer */
import { Table, randomInt } from './engine.js';
import { RelayHost, relayConnect } from './relay.js';

const PREFIX = 'wong-poker-v1-';
const ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const SAVE_KEY = 'poker-host';
const MAX_CONNS = 60;

// STUN อย่างเดียว: TURN ฟรีของ PeerJS ใช้ไม่ได้แล้ว ถ้าต่อตรงไม่ได้ให้ไปทาง relay.js แทน
const PEER_OPTS = { config: { iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }] } };
const RELAY_ONLY = new URLSearchParams(location.search).has('relay'); // ?relay ไว้ทดสอบทางสำรอง

// แท็บที่ถูกซ่อนจะโดนหน่วง timer แต่ใน worker ไม่โดน เจ้าห้องสลับไปแอปอื่นเกมจึงไม่กระตุก
function steadyInterval(fn, ms) {
  try {
    const url = URL.createObjectURL(new Blob([`setInterval(() => postMessage(0), ${ms})`], { type: 'text/javascript' }));
    const w = new Worker(url);
    w.onmessage = fn;
    return () => { w.terminate(); URL.revokeObjectURL(url); };
  } catch { const t = setInterval(fn, ms); return () => clearInterval(t); }
}

export const newCode = () => Array.from({ length: 6 }, () => ALPHA[randomInt(ALPHA.length)]).join('');
export const parseCode = text => (String(text).toUpperCase().match(/[A-Z2-9]{6}(?=\s*$)/) || [])[0] || null;

export function savedRoom() {
  try { return JSON.parse(localStorage.getItem(SAVE_KEY)); } catch { return null; }
}

export class Host {
  constructor({ code, cfg, saved, token, name, onView, onStatus, onSay, onHistory }) {
    Object.assign(this, { code, token, name, onView, onStatus, onSay, onHistory, isHost: true });
    this.said = new Map(); // token -> เวลาที่ส่งข้อความล่าสุด
    this.conns = new Map(); // conn -> { token, name, last }
    const now = Date.now();
    if (saved) {
      this.table = new Table(saved.state);
      this.table.shift(now - saved.savedAt); // เวลาไม่เดินระหว่างที่ปิดหน้าไป
      for (const p of this.table.s.players) p.conn = p.token === token;
      // ให้เวลาเพื่อนต่อกลับเข้ามาก่อนนับเวลาตานี้ใหม่
      const st = this.table.s;
      if (st.turn) { st.bankOn = false; st.turnMs = st.cfg.turnSec * 1000 + 15000; st.deadline = (st.pausedAt ?? now) + st.turnMs; }
    } else {
      this.table = Table.create(cfg);
      this.table.join(token, name);
    }
    this.openPeer(0);
    this.stopLoop = steadyInterval(() => this.loop(), 250);
    this.beat = setInterval(() => this.save(), 2000);
    queueMicrotask(() => this.publish());
  }

  openPeer(tries) {
    if (this.closed) return;
    const peer = this.peer = new Peer(PREFIX + this.code, PEER_OPTS);
    peer.on('open', () => { this.onStatus('ok'); this.openRelay(); });
    peer.on('connection', c => this.accept(c));
    peer.on('disconnected', () => setTimeout(() => {
      if (!this.closed && !peer.destroyed && peer.disconnected) peer.reconnect();
    }, 2000));
    peer.on('error', e => {
      if (this.closed || peer !== this.peer) return;
      if (e.type === 'unavailable-id' && tries >= 20) return this.onStatus('dup');
      if (['unavailable-id', 'network', 'server-error', 'socket-error', 'socket-closed'].includes(e.type)) {
        if (e.type !== 'unavailable-id') this.openRelay();
        if (!this.relayUp) this.onStatus('connecting');
        // ถ้ามีเพื่อนต่ออยู่แล้วอย่าทำลาย peer: 'disconnected' จะพยายามต่อให้เอง
        if (this.conns.size && e.type !== 'unavailable-id') return;
        peer.destroy();
        setTimeout(() => this.openPeer(tries + 1), 3000);
      }
    });
  }

  openRelay() {
    this.relay ??= new RelayHost(this.code, c => this.accept(c), () => { this.relayUp = true; this.onStatus('ok'); });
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
    if (m.t === 'history') return this.sendHistory(token, t.historyFor(id));
    if (m.t === 'sit') ok = t.sit(token, name, m.seat);
    else if (host && m.t === 'start') ok = t.start(now);
    else if (host && m.t === 'pause') ok = t.pause(!!m.on, now);
    else if (host && m.t === 'reset') { t.reset(); ok = true; }
    else if (host && m.t === 'kick') ok = this.kick(m.id, now);
    else if (host && m.t === 'rules') ok = t.setRules(m.rules);
    else if (host && m.t === 'bomb') ok = t.callBomb(m.on);
    else if (!p) return;
    // turnNo กันกดซ้ำแล้วไปโดนตาถัดไป
    else if (m.t === 'act') ok = m.turnNo === t.s.turnNo && t.act(id, m.a, m.amt, now);
    else if (m.t === 'leave') ok = t.leave(id, now);
    else if (m.t === 'sitout') ok = t.sitOut(id, !!m.on, now);
    else if (m.t === 'rebuy') ok = t.rebuy(id);
    else if (m.t === 'show') ok = t.showCards(id);
    else if (m.t === 'vote') ok = t.voteTwice(id, !!m.yes, now);
    else if (m.t === 'straddle') ok = t.setStraddle(id, m.on);
    else if (m.t === 'say') return this.say(token, id, m.text, now);
    if (ok) this.publish();
  }

  // อีโมจิ/ข้อความสั้น ไม่เก็บไว้ในโต๊ะ ส่งผ่านแล้วจบ
  say(token, id, text, now) {
    text = typeof text === 'string' ? [...text.replace(/[\p{Cc}\s]+/gu, ' ').trim()].slice(0, 40).join('') : '';
    if (!text || now - (this.said.get(token) || 0) < 1000) return;
    this.said.set(token, now);
    for (const [c, i] of this.conns) if (i.token) this.send(c, { t: 'say', id, text });
    this.onSay(id, text);
  }

  // ส่งทีละมือ เพราะ PeerJS ส่งข้อความเกิน 16 KB ไม่ได้
  sendHistory(token, list) {
    if (token === this.token) return this.onHistory(list);
    for (const [c, i] of this.conns) if (i.token === token) {
      this.send(c, { t: 'hist', n: list.length });
      for (const hand of list) this.send(c, { t: 'hist', hand });
    }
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
    this.stopLoop(); clearInterval(this.beat);
    localStorage.removeItem(SAVE_KEY);
    setTimeout(() => { this.peer.destroy(); this.relay?.close(); }, 800);
  }
}

export class Client {
  constructor({ code, token, name, onView, onStatus, onSay, onHistory }) {
    Object.assign(this, { code, token, name, onView, onStatus, onSay, onHistory, isHost: false });
    this.connect();
    this.timer = setInterval(() => this.loop(), 4000);
    this.wake = () => { if (document.visibilityState === 'visible') this.loop(); };
    document.addEventListener('visibilitychange', this.wake);
  }

  // ลองต่อตรงก่อน ถ้า 4 วินาทียังไม่ติดก็ลองทางสำรองคู่กันไป ทางไหนติดก่อนใช้ทางนั้น
  connect() {
    if (this.closed) return;
    this.hangUp();
    const round = this.round = {};
    this.last = Date.now();
    if (!this.missing) this.onStatus(this.failed ? 'slow' : 'connecting');
    if (!RELAY_ONLY) this.tryDirect(round);
    round.timer = setTimeout(() => this.tryRelay(round), RELAY_ONLY || this.usedRelay ? 0 : 4000);
    round.giveUp = setTimeout(() => {
      if (round !== this.round || this.conn) return;
      this.failed = true;
      this.connect();
    }, 25000);
  }

  tryDirect(round) {
    const peer = round.peer = new Peer(PEER_OPTS);
    peer.on('open', () => {
      if (round === this.round && !this.conn) this.use(round, peer.connect(PREFIX + this.code, { reliable: true, serialization: 'json' }), false);
    });
    peer.on('error', e => {
      if (round !== this.round || this.conn) return;
      if (e.type === 'peer-unavailable') { this.missing = true; this.onStatus('notfound'); }
      this.tryRelay(round);
    });
  }

  tryRelay(round) {
    if (round !== this.round || this.conn || round.relay) return;
    if (!this.missing && !RELAY_ONLY && !this.usedRelay) this.onStatus('relay');
    round.relay = relayConnect(this.code);
    this.use(round, round.relay, true);
  }

  use(round, conn, relay) {
    conn.on('open', () => {
      if (round !== this.round || this.conn) return conn.close();
      this.conn = conn; this.usedRelay = relay;
      this.last = Date.now();
      clearTimeout(round.timer); clearTimeout(round.giveUp);
      if (relay) round.peer?.destroy(); else round.relay?.close();
      conn.send({ t: 'hello', token: this.token, name: this.name });
    });
    conn.on('data', m => {
      if (conn !== this.conn || this.closed) return;
      this.last = Date.now();
      if (m?.t === 'view') { this.missing = this.failed = false; this.onStatus('ok'); this.onView(m.v); }
      else if (m?.t === 'say') this.onSay(m.id, m.text);
      else if (m?.t === 'hist') {
        if (m.hand) this.hist?.list.push(m.hand); else this.hist = { n: m.n, list: [] };
        if (this.hist && this.hist.list.length === this.hist.n) { this.onHistory(this.hist.list); this.hist = null; }
      }
      else if (m?.t === 'bye') { this.close(); this.onStatus(m.why); }
    });
    conn.on('close', () => {
      if (conn !== this.conn || this.closed) return;
      this.hangUp();
      this.onStatus('lost');
      this.retry();
    });
  }

  hangUp() {
    const r = this.round, conn = this.conn;
    this.round = this.conn = null;
    if (!r) return;
    clearTimeout(r.timer); clearTimeout(r.giveUp);
    conn?.close(); r.relay?.close(); r.peer?.destroy();
  }

  retry(ms = 1500) {
    if (this.closed || this.pending) return;
    this.pending = setTimeout(() => { this.pending = null; this.connect(); }, ms);
  }

  loop() {
    if (this.closed || this.pending || !this.conn) return;
    if (Date.now() - this.last > 13000) return this.connect();
    this.do({ t: 'ping' });
  }

  do(msg) { try { if (this.conn?.open) this.conn.send(msg); } catch { this.connect(); } }

  close() {
    this.closed = true;
    clearInterval(this.timer); clearTimeout(this.pending);
    document.removeEventListener('visibilitychange', this.wake);
    this.hangUp();
  }
}

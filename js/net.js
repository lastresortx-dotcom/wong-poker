// เชื่อมต่อผู้เล่นแบบ P2P: เบราว์เซอร์ของเจ้าห้องถือโต๊ะจริง คนอื่นได้เฉพาะ view ของตัวเอง
/* global Peer */
import { Table, randomInt, cleanName, maxSeats, monthSpan } from './engine.js';
import { RelayHost, relayConnect } from './relay.js';
import * as cloud from './cloud.js';
import { newGame, recordHand, tallyHand, gameDoc } from './stats.js';
import { logHand } from './hands.js';
import { recapOf } from './recap.js';
import { GAME_FIELDS, seedsOf } from './final.js';
import { badgeSpan, badgesFor, KOS } from './badges.js';
import { okTheme } from './popular.js';

const PREFIX = 'wong-poker-v1-';
const ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const SAVE_KEY = 'poker-host';
const MAX_CONNS = 60;
const GAME_MS = 12 * 3600000; // cash ที่เล่นยาวกว่านี้ตัดเป็นเกมใหม่ สถิติรายสัปดาห์/เดือนจะได้ไม่เพี้ยน
// เช็กสาย (มิลลิวินาที): เพื่อนถามเจ้าห้องทุก ping เงียบเกิน weak บอกผู้เล่นว่าสายสะดุด เงียบเกิน dead ต่อใหม่
export const LINK = { ping: 2000, weak: 4500, dead: 8000 };
const CHAT = 40; // เก็บข้อความย้อนหลังกี่ข้อความ (ทั้งชุดต้องส่งได้ในข้อความเดียว ไม่เกิน 16 KB)
// อีโมจิที่ผู้เล่นส่งได้ และชุดของผู้ชมที่มีให้เลือกมากกว่า ผู้ชมส่งได้เฉพาะในชุดนี้ พิมพ์ข้อความไม่ได้
export const EMOJI = ['😂', '😎', '😭', '😡', '🤔', '😱', '👏', '🔥', '🐟', '💰', '🙏', '👍'];
export const CHEERS = [...EMOJI, '🎉', '🥳', '🤯', '😬', '🤣', '🥶', '😴', '🤡', '💀', '👻', '😤', '🤑', '😈', '🥲', '🙈', '👀', '💪', '🤞', '🍿', '🍻', '❤️', '💔', '🚀', '👑'];
const MAX_WATCH = 30; // ผู้ชมเต็มแล้วยังเหลือสายให้คนเล่น
const FACE = /^data:image\/jpeg;base64,[A-Za-z0-9+/=]{1,9000}$/; // รูปโปรไฟล์ย่อแล้ว เล็กพอจะส่งในข้อความเดียว
export const okFace = x => x === '' || (typeof x === 'string' && FACE.test(x));
const within = (ms, p) => Promise.race([p, new Promise(r => setTimeout(r, ms, null))]);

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

// ห้องที่เซิร์ฟเวอร์แจกไพ่ขึ้นต้นด้วย L ซึ่งรหัสที่เบราว์เซอร์สุ่มเองไม่เคยมี เห็นรหัสก็รู้ว่าต้องต่อไปไหน
export const onServer = code => code[0] === 'L';
export const newCode = server => (server ? 'L' : '') + Array.from({ length: server ? 5 : 6 }, () => ALPHA[randomInt(ALPHA.length)]).join('');
export const parseCode = text => (String(text).toUpperCase().match(/[A-Z2-9]{6}(?=\s*$)/) || [])[0] || null;

export function savedRoom() {
  try { return JSON.parse(localStorage.getItem(SAVE_KEY)); } catch { return null; }
}

export class Host {
  constructor({ code, cfg, saved, desk, startAt, startMin, token, name, face = '', theme = '', cloud: own = cloud, onView, onStatus, onSay, onHistory, onSeason, onRecap, onChat, onFace }) {
    Object.assign(this, { code, token, name, onView, onStatus, onSay, onHistory, onSeason, onRecap, onChat, onFace, isHost: true, cloud: own }); // cloud = บัญชีและที่ส่งผล บนเซิร์ฟเวอร์แต่ละห้องมีของตัวเอง
    this.looks = new Map(); // token -> โต๊ะที่กดดูอยู่ (ทัวร์สองโต๊ะ)
    this.wids = new Map(); // token -> รหัสผู้ชมที่คนอื่นเห็นได้ (token ห้ามหลุดไปหาใคร)
    this.said = new Map(); // token -> เวลาที่ส่งข้อความล่าสุด
    this.themes = new Map([[token, theme]]); // token -> ธีมโต๊ะที่ใช้อยู่ ไว้นับธีมยอดนิยม
    this.faces = new Map([[token, face]]); this.shownFaces = new Map(); // รูปโปรไฟล์ตาม token เก็บแค่ในแท็บนี้ ต่อกลับมาแล้วเครื่องเพื่อนส่งให้ใหม่
    this.conns = new Map(); // conn -> { token, name, last }
    const now = Date.now();
    if (saved) {
      this.table = new Table(saved.state);
      this.table.shift(now - saved.savedAt); // เวลาไม่เดินระหว่างที่ปิดหน้าไป
      for (const p of [...this.table.s.players, ...this.table.s.queue]) p.conn = p.token === token;
      // ให้เวลาเพื่อนต่อกลับเข้ามาก่อนนับเวลาตานี้ใหม่
      for (const { s: st } of this.table.tables) if (st.turn) { st.bankOn = false; st.turnMs = st.cfg.turnSec * 1000 + 15000; st.deadline = (st.pausedAt ?? now) + st.turnMs; }
    } else {
      this.table = Table.create(cfg);
      // desk = เครื่องนี้คุมโต๊ะอย่างเดียว ไม่นั่ง เจ้าของบัญชีเข้ามาเล่นและสั่งเกมจากอีกเครื่อง
      this.table.s.desk = !!desk && !!this.cloud.me;
      if (!this.table.s.desk) this.table.join(token, name, now);
      this.table.setStart(startAt, now, startMin);
    }
    const st = this.table.s;
    st.statsOn = this.cloud.enabled ? this.keeps : null;
    if (this.cloud.me && !st.desk) st.accounts[token] = { pid: this.cloud.me.pid, name: this.cloud.me.name }; else delete st.accounts[token];
    this.table.onHand = hand => { try { this.record(hand); } catch (e) { console.error(e); } }; // สถิติพังต้องไม่ทำให้เกมหยุด
    this.table.seedOf = k => st.seeds?.[st.accounts[k]?.pid];
    this.badges = new Map(); this.badgesAt = 0; // บัญชี -> เหรียญตรา
    this.openPeer(0);
    this.stopLoop = steadyInterval(() => this.loop(), 250);
    this.beat = setInterval(() => this.save(), 2000);
    queueMicrotask(() => { this.publish(); this.onChat(this.chatLog()); });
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
    const info = { token: null, faces: new Map(), last: Date.now() };
    this.conns.set(conn, info);
    conn.on('data', m => {
      if (!m || typeof m !== 'object') return;
      info.last = Date.now();
      if (m.t === 'ping') {
        if (info.token && Number.isInteger(m.n) && m.n !== info.n) this.show(conn, info); // ภาพล่าสุดหายกลางทาง ส่งซ้ำ
        if (info.gate && !info.token) this.send(conn, { t: 'gate', g: this.gateOf(info.gate) }); // ยังเลือกอยู่ ให้เห็นจำนวนคนและ level ล่าสุด
        return this.send(conn, { t: 'pong' });
      }
      if (m.t === 'hello') {
        if (info.token || info.busy || typeof m.token !== 'string' || m.token.length < 16 || m.token.length > 64) return;
        // token ของเจ้าห้องใช้ได้จากแท็บเจ้าห้องเท่านั้น
        if (m.token === this.token) return this.drop(conn, 'same');
        if (info.gate) return this.admit(conn, info, m, info.acc); // เลือกแล้วว่าจะเล่นหรือดู บัญชีตรวจไว้แล้วตอนเข้ามา
        if (!this.cloud.enabled || !this.cloud.me || typeof m.ticket !== 'string') return this.admit(conn, info, m, null);
        info.busy = true;
        within(5000, this.cloud.readTicket(m.ticket, this.code).catch(() => null)).then(acc => {
          info.busy = false;
          if (!this.closed && this.conns.has(conn)) this.admit(conn, info, m, acc);
        });
        return;
      }
      if (info.token) this.command(info.token, m, info.name);
    });
    conn.on('close', () => this.gone(conn));
    conn.on('error', () => this.gone(conn));
  }

  // acc = บัญชีที่ตรวจตั๋วแล้ว ถ้าบัญชีนี้เล่นอยู่จากเครื่องอื่น ให้ได้ที่นั่งเดิม
  admit(conn, info, m, acc) {
    const t = this.table, { accounts } = t.s;
    let { token } = m;
    if (acc) {
      if (accounts[this.token]?.pid === acc.pid) { // เจ้าห้องเข้าจากอีกเครื่อง: ย้ายที่นั่งมาเมื่อเจ้าตัวกดยืนยันแล้วเท่านั้น
        if (!m.take) return this.drop(conn, 'sameuser');
        this.setDesk(true);
      }
      for (const k of Object.keys(accounts)) if (accounts[k].pid === acc.pid && k !== token) {
        if (t.byToken(k) || t.s.queue.some(q => q.token === k)) token = k; else delete accounts[k];
      }
      accounts[token] = acc;
    } else if (this.cloud.enabled) {
      if (m.anon) return this.drop(conn, 'needlogin'); // ต้องมีบัญชีถึงจะเข้าห้องได้
      if (!accounts[token]) return this.drop(conn, 'verify'); // เคยตรวจผ่านในห้องนี้แล้วเท่านั้นที่ให้ต่อกลับโดยไม่มีตั๋ว
    }
    if (m.ask && this.isNew(token)) {
      info.gate = token; info.acc = acc;
      return this.send(conn, { t: 'gate', g: this.gateOf(token) });
    }
    for (const [c, i] of [...this.conns]) if (i.token === token) { i.token = null; this.drop(c, 'replaced'); }
    if (m.watch && [...this.conns.values()].filter(i => i.token && i.watch).length >= MAX_WATCH) return this.drop(conn, 'watchfull');
    info.gate = info.acc = null;
    info.token = token; info.name = accounts[token]?.name || m.name;
    if (okFace(m.face)) this.faces.set(token, m.face);
    if (okTheme(m.theme)) this.themes.set(token, m.theme);
    const now = Date.now(), p = t.byToken(token);
    info.watch = !!m.watch && this.standAside(token, now);
    if (!info.watch) {
      t.join(token, info.name, now);
      if (p) t.backInTurn(p.id, now);
      if (m.play && t.byToken(token)?.seat == null) t.sit(token, info.name, now) || t.enqueue(token, info.name, now); // กดเล่นแล้วโต๊ะเต็ม ต่อคิวให้เลย
    }
    this.publish();
    this.send(conn, { t: 'chat', list: this.chatLog() });
  }

  // ---------- ก่อนเข้าห้อง ----------

  // ยังไม่มีที่ในห้องนี้ ต้องเลือกก่อนว่าจะเล่นหรือดู คนที่หลุดแล้วกลับมา ต่อคิวอยู่ หรือลงทัวร์ไปแล้วไม่ต้องเลือกใหม่
  isNew(token) {
    const t = this.table, p = t.byToken(token);
    return !t.s.queue.some(q => q.token === token) && (!p || (t.cash && p.seat == null));
  }

  // สิ่งที่คนที่ยังไม่เข้าห้องเห็น: กติกาที่ตั้งไว้จริงกับสถานะของเกม ไม่มีไพ่และชิปของใคร
  gateOf(token) {
    const t = this.table, { s } = t, v = t.viewFor(undefined, Date.now(), token), sat = s.players.filter(p => p.seat != null && p.out == null);
    return {
      ...this.ticketInfo(), cfg: { ...s.cfg, ...s.newRules }, phase: v.phase, level: v.level, sb: v.sb, bb: v.bb, money: v.money, startAt: v.startAt, startMin: v.startMin,
      names: sat.map(p => p.name), canPlay: v.canQueue, ...(s.cfg.final && !s.seeds && { ranking: true }), full: v.queue.n > 0 || sat.length >= maxSeats(s.cfg),
      canWatch: [...this.conns.values()].filter(i => i.token && i.watch).length < MAX_WATCH,
    };
  }

  // ---------- ผู้ชม ----------

  // ขอดูอย่างเดียว: คืนที่นั่งและคิว แต่คนที่กำลังเล่นอยู่จากอีกเครื่อง หรือลงทัวร์ไปแล้ว ยังเป็นผู้เล่นเหมือนเดิม
  standAside(token, now) {
    const t = this.table, p = t.byToken(token), lobby = t.s.phase === 'lobby';
    if (p && !lobby && !t.cash) return false;
    if (p?.seat != null) { if (p.conn) return false; t.leave(p.id, now); }
    t.unqueue(token);
    return true;
  }

  infoOf(token) { return [...this.conns.values()].find(i => i.token === token); }

  // ไม่ได้เล่น: กดเข้ามาดู หรือเข้ามาแล้วไม่ได้ที่นั่งและไม่ได้ต่อคิว
  watchers() {
    const { queue } = this.table.s;
    return [...this.conns.values()].filter(i => i.token && (i.watch || (!this.table.byToken(i.token) && !queue.some(q => q.token === i.token))))
      .map(i => ({ id: this.wid(i.token), name: cleanName(i.name) }));
  }

  wid(token) { if (!this.wids.has(token)) this.wids.set(token, 'w' + (this.wids.size + 1)); return this.wids.get(token); }

  // อีโมจิจากคนดู: ไม่เก็บในข้อความย้อนหลัง จะได้ไม่ดันข้อความของผู้เล่นหาย
  cheer(token, name, text, now) {
    if (!CHEERS.includes(text) || now - (this.said.get(token) || 0) < 1000) return;
    this.said.set(token, now);
    const id = this.wid(token);
    name = cleanName(name);
    for (const [c, i] of this.conns) if (i.token) this.send(c, { t: 'say', id, text, name });
    this.onSay(id, text, name);
  }

  // คนที่สั่งเกมได้: เครื่องที่เปิดห้อง และบัญชีเดียวกันที่เข้ามาจากอีกเครื่อง
  isBoss(token) {
    const { desk, accounts } = this.table.s;
    return token === this.token || (desk && !!this.cloud.me && accounts[token]?.pid === this.cloud.me.pid);
  }

  // เปิด: ฝากที่นั่งไว้ให้เครื่องอื่นของบัญชีนี้มารับ ปิด: เอาที่นั่งกลับมาเล่นที่เครื่องนี้
  setDesk(on) {
    const t = this.table, { accounts, queue } = t.s;
    if (!this.cloud.me || on === t.s.desk) return false;
    if (on) {
      const spare = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
      t.retoken(this.token, spare); t.offline(spare);
      accounts[spare] = accounts[this.token]; delete accounts[this.token];
      this.faces.set(spare, this.faces.get(this.token) || '');
    } else {
      const mine = Object.keys(accounts).filter(k => accounts[k].pid === this.cloud.me.pid);
      for (const [c, i] of [...this.conns]) if (mine.includes(i.token)) { i.token = null; this.drop(c, 'replaced'); }
      const seat = mine.find(k => t.byToken(k) || queue.some(q => q.token === k));
      if (seat) t.retoken(seat, this.token);
      for (const k of mine) delete accounts[k];
      accounts[this.token] = { pid: this.cloud.me.pid, name: this.cloud.me.name };
      t.join(this.token, this.name, Date.now());
    }
    t.s.desk = on;
    return true;
  }

  // ส่งรูปเฉพาะของคนที่อยู่ในโต๊ะ และเฉพาะที่ปลายทางยังไม่มี
  syncFaces(sent, send) {
    for (const p of this.table.s.players) {
      const img = this.faces.get(p.token) || '';
      if (img !== (sent.get(p.id) || '')) { sent.set(p.id, img); send(p.id, img); }
    }
  }

  // ---------- สถิติ ----------

  // ฐานข้อมูลรับผลจากเซิร์ฟเวอร์แจกไพ่เท่านั้น เบราว์เซอร์แจกเองไม่มี saveGame ให้เรียก จึงไม่เก็บ
  get keeps() { return !!this.cloud.me && !!this.cloud.saveGame; }

  record(hand) {
    const s = this.table.s;
    tallyHand(s.tally, hand); // นับไว้เสมอ เปิดดูกลางเกมจะได้มีตัวเลขเลย
    if (!this.table.cash) recordHand(s.reel ??= newGame('', 0), hand, id => id); // ไฮไลต์นับทุกคน ไม่ต้อง login
    const now = Date.now(), pidOf = id => s.accounts[this.table.byId(id)?.token]?.pid;
    if (!this.keeps || (!s.rec && hand.rows.filter(r => pidOf(r.id)).length < 2)) return; // เก็บเมื่อมีคน login เล่นด้วยกันอย่างน้อย 2 คน
    if (s.rec && this.table.cash && now - s.rec.at > GAME_MS) { this.upload(true); s.rec = null; }
    s.rec ??= newGame(this.cloud.gameId(), now);
    recordHand(s.rec, hand, pidOf);
    logHand(s.rec, hand, pidOf);
    if (s.rec.hands % 10 === 0) this.upload(false);
  }

  // จบทัวร์แล้วสรุปไฮไลต์ครั้งเดียว เก็บไว้ดูได้จนกว่าทัวร์หน้าจะจบ
  wrapUp() {
    const { s } = this.table, g = s.reel;
    if (!g) return;
    s.reel = null;
    const accounts = Object.fromEntries(s.players.map(p => [p.token, { pid: p.id, name: p.name }]));
    try { s.recap = recapOf(gameDoc(g, this.table, { room: '', host: '', done: true, now: Date.now(), accounts })); } catch (e) { s.recap = null; console.error(e); }
  }

  // เหรียญตราของทุกคนในกลุ่ม อ่านใหม่ชั่วโมงละครั้ง อ่านไม่ได้ก็เล่นต่อได้ตามปกติ
  async loadBadges(now) {
    if (!this.cloud.me || now - this.badgesAt < 36e5) return;
    this.badgesAt = now;
    const { from, months } = badgeSpan(now), miss = e => { if (!e.code) console.error(e); return null; };
    const [games, ...quiz] = await Promise.all([this.cloud.gamesBetween(from, Infinity, GAME_FIELDS), ...months.map(this.cloud.quizMonth)].map(x => x.catch(miss)));
    if (this.closed || (!games && !quiz.some(Boolean))) return;
    this.badges = badgesFor(games || [], quiz.flatMap(x => x || []), now);
    this.publish();
  }

  // Grand Final: อันดับของเดือนจากผลเกมในฐานข้อมูล ไม่ใช่จากที่ใครส่งมา อ่านไม่ได้ลองใหม่ทุกครึ่งนาที ยังไม่ได้อันดับก็ยังไม่มีใครได้นั่ง
  async loadSeeds(now) {
    const { s } = this.table, { final } = s.cfg;
    if (!final || now < monthSpan(final).to || s.phase !== 'lobby' || s.seeds || !this.cloud.me || now - (this.seedsAt || 0) < 30000) return;
    this.seedsAt = now;
    const { from, to } = monthSpan(final), games = await this.cloud.gamesBetween(from, to, GAME_FIELDS).catch(e => { if (!e.code) console.error(e); return null; });
    if (!games || this.closed) return;
    s.seeds = seedsOf(games, final);
    for (const i of this.conns.values()) if (i.token && !i.watch) this.table.join(i.token, i.name, Date.now()); // คนที่เข้ามาก่อนรู้อันดับ
    this.publish();
  }

  // น็อกครบในทัวร์นี้ได้เหรียญทันที และจำไว้ให้ทัวร์ถัดไปในห้องเดียวกัน
  badgesOf(p) {
    const pid = this.table.s.accounts[p.token]?.pid, own = this.badges.get(pid) || [];
    if (this.table.cash || !(p.kos >= KOS) || own.includes('ko')) return own;
    const next = [...own, 'ko'];
    if (pid) this.badges.set(pid, next);
    return next;
  }

  // เก็บไว้กับเกม รีเฟรชหน้าแล้วธีมของคนที่ออกไปก่อนยังถูกนับ
  noteThemes(rec, accounts) {
    for (const [token, id] of this.themes) if (accounts[token]) (rec.themes ??= {})[accounts[token].pid] = id;
  }

  upload(done, ended = done) {
    const { rec, accounts } = this.table.s;
    if (!rec || rec.done || !this.keeps) return;
    rec.done = done;
    this.noteThemes(rec, accounts);
    this.cloud.saveGame(gameDoc(rec, this.table, { room: this.code, host: this.cloud.me.uid, done, ended, now: Date.now() }));
  }

  // satellite จบแล้ว ออกตั๋วเข้าบัญชีของคนที่ได้ ครั้งเดียวต่อทัวร์
  giveTickets(now) {
    const { s } = this.table, { cfg } = s;
    if (!cfg.tix || s.tixTill || !this.cloud.me) return;
    s.tixTill = now + cfg.tixDays * 864e5;
    const { tix } = this.table.money(), to = s.players.filter(p => p.place <= tix).map(p => s.accounts[p.token]).filter(Boolean);
    this.cloud.issuePasses(s.rec?.id || this.cloud.gameId(), cfg.tixDays, cfg.tixValue, to.map(a => ({ pid: a.pid, name: a.name })));
  }
  ticketInfo() { const { cfg, tixTill } = this.table.s; return cfg.tix ? { giver: this.cloud.me?.name || '', tixTill } : {}; }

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
    if (info.token) { this.table.offline(info.token); this.publish(); }
  }

  // คำสั่งจากผู้เล่น (รวมเจ้าห้องเอง) engine เป็นคนตรวจว่าทำได้ไหม
  command(token, m, name = this.name) {
    const t = this.table, now = Date.now(), p = t.byToken(token), id = p?.id, host = this.isBoss(token), here = token === this.token;
    let ok = false;
    if (m.t === 'look') { if (m.tb == null) this.looks.delete(token); else this.looks.set(token, +m.tb ? 1 : 0); return this.showTo(token, now); }
    if (m.t === 'history') return this.sendHistory(token, t.historyFor(id));
    if (host && m.t === 'clearseason') t.clearSeason();
    if (m.t === 'season' || (host && m.t === 'clearseason')) return this.sendSeason(token);
    if (m.t === 'recap') return this.sendRecap(token);
    if (m.t === 'face') { if (okFace(m.img)) { this.faces.set(token, m.img); this.publish(); } return; }
    if (m.t === 'theme') { if (okTheme(m.id)) this.themes.set(token, m.id); return; }
    if (m.t === 'say' && (!p || this.infoOf(token)?.watch)) return this.cheer(token, name, m.text, now);
    if (here && t.s.desk && (m.t === 'sit' || m.t === 'queue')) return;
    if (host && !here && m.t === 'close') return this.onStatus('ended');
    const join = m.t === 'sit' || (m.t === 'queue' && m.on), info = this.infoOf(token);
    if (join && p) p.conn = true; // เคยลุกไปแล้วกลับมาเป็นผู้ชม ตอนนี้ขอกลับมาเล่น
    if (m.t === 'sit') ok = t.sit(token, name, now);
    else if (m.t === 'queue') ok = m.on ? t.enqueue(token, name, now) : t.unqueue(token);
    else if (m.t === 'watch') { // ยังไม่เริ่มเล่น เปลี่ยนใจเป็นผู้ชม
      if (!info || t.s.phase !== 'lobby') return;
      if (p) t.leave(id, now);
      ok = info.watch = this.standAside(token, now);
    }
    else if (host && m.t === 'start') ok = t.start(now);
    else if (host && m.t === 'startat') ok = t.setStart(m.at, now, m.min);
    else if (here && m.t === 'desk') ok = this.setDesk(!!m.on);
    else if (host && m.t === 'pause') ok = t.pause(!!m.on, now);
    else if (host && m.t === 'reset') { t.reset(); ok = true; }
    else if (host && m.t === 'kick') ok = this.kick(m.id, now);
    else if (host && m.t === 'rules') ok = t.setRules(m.rules);
    else if (host && m.t === 'endbreak') ok = t.endBreak(now);
    else if (host && m.t === 'bomb') ok = t.callBomb(m.on);
    else if (!p) return;
    // turnNo กันกดซ้ำแล้วไปโดนตาถัดไป
    else if (m.t === 'act') ok = m.turnNo === t.at(p).s.turnNo && t.act(id, m.a, m.amt, now);
    else if (m.t === 'leave') ok = t.leave(id, now);
    else if (m.t === 'sitout') ok = t.sitOut(id, !!m.on, now);
    else if (m.t === 'rebuy') ok = t.rebuy(id, now);
    else if (m.t === 'askdeal') ok = t.askDeal(id, m.method);
    else if (m.t === 'deal') ok = t.answerDeal(id, !!m.yes, now);
    else if (m.t === 'norebuy') ok = t.skipRebuy(id);
    else if (m.t === 'addon') ok = t.takeAddon(id, !!m.yes, now);
    else if (m.t === 'show') ok = t.showCards(id, m.i, m.on !== false, now);
    else if (m.t === 'rabbit') ok = t.openRabbit(id, m.all === true, now);
    else if (m.t === 'env') ok = t.pickEnv(id, m.i, now);
    else if (m.t === 'vote') ok = t.voteTwice(id, !!m.yes, now);
    else if (m.t === 'straddle') ok = t.setStraddle(id, m.on);
    else if (m.t === 'say') return this.say(token, id, m.text, now);
    if (ok && join && info) info.watch = false;
    if (ok) this.publish();
  }

  // อีโมจิ/ข้อความสั้น เก็บไว้ให้คนที่หลุดหรือเข้าทีหลังอ่านย้อนได้
  say(token, id, text, now) {
    text = typeof text === 'string' ? [...text.replace(/[\p{Cc}\s]+/gu, ' ').trim()].slice(0, 40).join('') : '';
    if (!text || now - (this.said.get(token) || 0) < 1000) return;
    this.said.set(token, now);
    const { chat } = this.table.s;
    chat.push({ id, name: this.table.byId(id).name, text, at: now });
    if (chat.length > CHAT) chat.shift();
    for (const [c, i] of this.conns) if (i.token) this.send(c, { t: 'say', id, text });
    this.onSay(id, text);
  }

  chatLog() { const now = Date.now(); return this.table.s.chat.map(({ at, ...m }) => ({ ...m, ago: now - at })); }

  // ส่งทีละมือ เพราะ PeerJS ส่งข้อความเกิน 16 KB ไม่ได้
  sendHistory(token, list) {
    if (token === this.token) return this.onHistory(list);
    for (const [c, i] of this.conns) if (i.token === token) {
      this.send(c, { t: 'hist', n: list.length });
      for (const hand of list) this.send(c, { t: 'hist', hand });
    }
  }

  sendSeason(token) {
    const season = this.table.seasonFor(token);
    if (token === this.token) { this.save(); return this.onSeason(season); }
    for (const [c, i] of this.conns) if (i.token === token) this.send(c, { t: 'season', season });
  }

  sendRecap(token) {
    const { recap } = this.table.s;
    if (!recap) return;
    if (token === this.token) return this.onRecap(recap);
    for (const [c, i] of this.conns) if (i.token === token) this.send(c, { t: 'recap', recap });
  }

  kick(id, now) {
    const w = [...this.conns].find(([, i]) => i.token && this.wids.get(i.token) === id);
    if (w && this.watchers().some(x => x.id === id)) { this.drop(w[0], 'kicked'); return true; }
    const p = this.table.byId(id);
    if (!p || p.token === this.token) return false;
    this.table.leave(id, now);
    for (const [c, i] of [...this.conns]) if (i.token === p.token) this.drop(c, 'kicked');
    return true;
  }

  loop() {
    const now = Date.now();
    for (const [c, i] of [...this.conns]) if (now - i.last > 15000) { this.gone(c); c.close(); }
    this.loadBadges(now); this.loadSeeds(now);
    const seated = this.table.fill(now);
    if (this.table.tick(now) || seated) this.publish();
    // เพื่อนเงียบพร้อมกันทุกคน (อย่างน้อย 2 คน) แปลว่าน่าจะเป็นเน็ตฝั่งนี้
    const all = [...this.conns.values()].filter(i => i.token), was = !!this.quiet;
    const quiet = all.length ? (all.length > 1 || was) && all.every(i => now - i.last > LINK.weak * 1.5) : was;
    if (quiet !== was) { this.quiet = quiet; this.onStatus(quiet ? 'allquiet' : 'ok'); }
  }

  viewOf(token, now) {
    const t = this.table, p = t.byToken(token), { s } = t.at(p);
    if (p && (s.turn === p.id || (s.vote && p.inHand && !p.folded) || t.canAddon(p) || (t.canReenter(p) && !p.noRebuy))) this.looks.delete(token); // ต้องตัดสินใจแล้ว กลับมาโต๊ะตัวเอง
    const v = t.viewFor(p?.id, now, token, this.looks.get(token));
    for (const x of v.players) { const own = x.seat != null ? this.badgesOf(t.byId(x.id)) : []; if (own.length) x.badges = own; }
    return { ...v, ...this.ticketInfo(), watch: !!this.infoOf(token)?.watch, watchers: this.watchers(), boss: this.isBoss(token), ...(t.s.desk && token === this.token && { canSeat: false, canQueue: false }) };
  }

  show(conn, info, now = Date.now()) { this.send(conn, { t: 'view', v: this.viewOf(info.token, now), n: info.n }); }

  // ส่งภาพให้คนเดียว
  showTo(token, now) {
    if (token === this.token) return this.onView(this.viewOf(token, now));
    for (const [c, i] of this.conns) if (i.token === token) { i.n = (i.n || 0) + 1; this.show(c, i, now); }
  }

  publish() {
    if (this.closed) return;
    const now = Date.now(), t = this.table;
    if (t.s.phase === 'finished') { this.wrapUp(); this.upload(true); this.giveTickets(now); }
    for (const [c, i] of this.conns) if (i.token) { i.n = (i.n || 0) + 1; this.show(c, i, now); }
    for (const [c, i] of this.conns) if (i.token) this.syncFaces(i.faces, (id, img) => this.send(c, { t: 'face', id, img }));
    this.syncFaces(this.shownFaces, (id, img) => this.onFace(id, img));
    this.save();
    this.onView(this.viewOf(this.token, now));
  }

  save() {
    if (this.closed) return;
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify({ code: this.code, token: this.token, savedAt: Date.now(), state: this.table.s }));
    } catch { /* โหมดส่วนตัว */ }
  }

  do(msg) { this.command(this.token, msg); }

  close() {
    this.upload(this.table.cash, true);
    for (const c of this.conns.keys()) this.send(c, { t: 'bye', why: 'closed' });
    this.closed = true;
    this.stopLoop(); clearInterval(this.beat);
    localStorage.removeItem(SAVE_KEY);
    setTimeout(() => { this.peer.destroy(); this.relay?.close(); }, 800);
  }
}

export class Client {
  constructor({ code, token, name, take = false, watch = false, ask = false, face = '', theme = '', onGate, onView, onStatus, onSay, onHistory, onSeason, onRecap, onChat, onFace }) {
    Object.assign(this, { code, token, name, take, watch, ask, face, theme, onGate, onView, onStatus, onSay, onHistory, onSeason, onRecap, onChat, onFace, isHost: false });
    this.connect();
    this.timer = setInterval(() => this.loop(), LINK.ping);
    this.wake = () => { if (document.visibilityState === 'visible') this.loop(); };
    document.addEventListener('visibilitychange', this.wake);
    this.online = () => { if (!this.closed && !this.pending && (!this.conn || Date.now() - this.last > LINK.weak)) this.connect(); }; // เน็ตกลับมาแล้ว ไม่ต้องรอรอบถัดไป
    addEventListener('online', this.online);
  }

  // ลองต่อตรงก่อน ถ้า 4 วินาทียังไม่ติดก็ลองทางสำรองคู่กันไป ทางไหนติดก่อนใช้ทางนั้น
  connect() {
    if (this.closed) return;
    this.hangUp();
    const round = this.round = {};
    this.last = Date.now();
    this.live = this.weak = this.gated = false; this.n = 0; this.hello = null;
    if (!this.missing) this.onStatus(this.failed ? 'slow' : 'connecting');
    if (!RELAY_ONLY || this.server) this.tryDirect(round);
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
      // เคยนั่งในห้องนี้แล้ว แปลว่าเน็ตฝั่งใดฝั่งหนึ่งหลุด ลองต่อตรงซ้ำเรื่อยๆ คู่กับทางสำรอง
      if (this.seated && !round.again) round.again = setTimeout(() => {
        round.again = null;
        if (round === this.round && !this.conn) { peer.destroy(); this.tryDirect(round); }
      }, 3000);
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
      const hello = ticket => {
        this.hello = () => { if (conn === this.conn && conn.open) conn.send({ t: 'hello', token: this.token, name: this.name, face: this.face, theme: this.theme, ticket, take: this.take, watch: this.watch, ask: this.ask, play: this.play, anon: !cloud.me }); };
        this.hello();
      };
      if (!cloud.me) return hello(null);
      within(5000, this.proof()).then(hello);
    });
    conn.on('data', m => {
      if (conn !== this.conn || this.closed) return;
      this.last = Date.now();
      if (this.weak) { this.weak = false; this.onStatus('ok'); }
      if (m?.t === 'view') {
        const back = !this.live;
        this.missing = this.failed = this.take = this.ask = this.play = this.gated = false; this.live = this.seated = true; this.watch = !!m.v.watch; this.n = m.n || 0;
        if (this.want && (m.v.turnNo !== this.want.turnNo || !m.v.me || m.v.turn !== m.v.me)) this.want = null; // เจ้าห้องได้รับแล้ว หรือหมดตาไปแล้ว
        this.onStatus('ok'); this.onView(m.v);
        if (back && this.want) this.send(this.want);
      }
      else if (m?.t === 'gate') {
        if (!this.ask) return; // เลือกไปแล้ว ข้อความนี้มาช้า
        this.missing = this.failed = false; this.gated = this.seated = true;
        this.onStatus('ok'); this.onGate(m.g);
      }
      else if (m?.t === 'say') this.onSay(m.id, m.text, m.name);
      else if (m?.t === 'face') { if (okFace(m.img)) this.onFace(m.id, m.img); }
      else if (m?.t === 'chat') this.onChat(m.list);
      else if (m?.t === 'season') this.onSeason(m.season);
      else if (m?.t === 'recap') this.onRecap(m.recap);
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

  // ของที่ให้เจ้าห้องตรวจว่าเราเป็นเจ้าของบัญชีจริง พลาดแล้วลองใหม่ตอนต่อรอบหน้า
  proof() { return this.ticket ??= cloud.ticket(this.code).catch(() => { this.ticket = null; return null; }); }

  // เลือกในหน้าก่อนเข้าห้องแล้ว ถ้าสายหลุดอยู่ จะส่งเองตอนต่อติด
  choose(watch) {
    this.ask = this.gated = false; this.watch = watch; this.play = !watch;
    this.hello?.();
  }

  hangUp() {
    const r = this.round, conn = this.conn;
    this.round = this.conn = null;
    if (!r) return;
    clearTimeout(r.timer); clearTimeout(r.giveUp); clearTimeout(r.again);
    conn?.close(); r.relay?.close(); r.peer?.destroy();
  }

  retry(ms = 1500) {
    if (this.closed || this.pending) return;
    this.pending = setTimeout(() => { this.pending = null; this.connect(); }, ms);
  }

  loop() {
    if (this.closed || this.pending || !this.conn) return;
    const quiet = Date.now() - this.last;
    if (quiet > LINK.dead) return this.connect();
    if (quiet > LINK.weak && this.live && !this.weak) this.doubt();
    if (!this.live && !this.gated) this.hello?.(); // คำทักทายอาจหายกลางทาง เจ้าห้องที่รับแล้วจะไม่สนใจตัวซ้ำ
    if (this.want) this.send(this.want); // ปุ่มที่กดอาจหายกลางทาง turnNo กันไม่ให้โดนสองครั้ง
    this.send({ t: 'ping', n: this.n });
  }

  // สายเงียบ: ลองขอไฟล์เล็กๆ จากเว็บ จะได้บอกผู้เล่นว่าเป็นเน็ตเครื่องนี้หรือฝั่งเจ้าห้อง
  async doubt() {
    const at = this.last;
    this.weak = true; this.onStatus('weak');
    const fine = await within(3000, fetch('manifest.webmanifest?' + at, { method: 'HEAD', cache: 'no-store' }).then(() => true, () => false));
    if (this.weak && this.last === at && !this.closed) this.onStatus(fine ? 'weakhost' : 'weakme');
  }

  send(msg) { try { if (this.conn?.open) this.conn.send(msg); } catch { this.connect(); } }

  do(msg) {
    if (msg.t === 'face') this.face = msg.img;
    if (msg.t === 'theme') this.theme = msg.id;
    if (msg.t === 'act') this.want = msg;
    if (msg.t === 'sit' || (msg.t === 'queue' && msg.on)) this.watch = false; // สายหลุดก่อนได้คำตอบ ต่อใหม่แล้วต้องไม่กลับไปเป็นผู้ชม
    this.send(msg);
  }

  close() {
    this.closed = true;
    clearInterval(this.timer); clearTimeout(this.pending);
    document.removeEventListener('visibilitychange', this.wake); removeEventListener('online', this.online);
    this.hangUp();
  }
}

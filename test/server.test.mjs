import './env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Room, Line, newRoom, okToken } from '../server/room.js';
import { Login, RoomCloud, whoIs } from '../server/cloud.js';
import { newCode, onServer, parseCode } from '../js/net.js';
import { ServerClient } from '../js/server.js';
import { until } from './line.mjs';

const none = () => {}, A = 'a'.repeat(20), B = 'b'.repeat(20), W = 'w'.repeat(20);
const CFG = { mode: 'cash', sb: 5, stack: 1000, turnSec: 30 };

// WebSocket จำลองสองฝั่งที่ต่อถึงกัน
class Pipe extends EventTarget {
  send(text) { setTimeout(() => { if (!this.shut) this.other.dispatchEvent(Object.assign(new Event('message'), { data: text })); }, 1); }
  close() { if (this.shut) return; this.shut = this.other.shut = true; setTimeout(() => { this.dispatchEvent(new Event('close')); this.other.dispatchEvent(new Event('close')); }, 1); }
}

// เซิร์ฟเวอร์หนึ่งห้อง restart() = เครื่องล่มแล้วเปิดใหม่จากที่เก็บไว้
function server(cfg = CFG) {
  let disk = JSON.stringify(newRoom({ code: 'ABC234', cfg, owner: A })), room;
  const pipes = new Set(), people = [], s = {
    get room() { return room; }, get disk() { return JSON.parse(disk); },
    boot() { room = new Room(JSON.parse(disk), { keep: x => { disk = JSON.stringify(x); }, onEnd: () => { s.ended = true; } }); },
    crash() { room.stop?.(); room = null; for (const p of pipes) p.close(); pipes.clear(); },
    join(token, o = {}) {
      const got = { status: [], all: [] };
      const c = got.c = new ServerClient({ code: 'ABC234', token, name: token[0], onStatus: x => got.status.push(x), onView: v => { got.v = v; got.all.push(v); }, onSay: none, onHistory: h => { got.hist = h; }, onSeason: none, onRecap: none, onChat: none, onFace: none, ...o });
      people.push(c);
      return got;
    },
    stop() { for (const c of people) c.close(); room?.stop(); globalThis.WebSocket = real; },
  };
  const real = globalThis.WebSocket;
  globalThis.WebSocket = class extends Pipe {
    constructor() {
      super();
      this.other = new Pipe(); this.other.other = this;
      setTimeout(() => { if (!room) return this.close(); pipes.add(this); room.accept(new Line(this.other)); this.dispatchEvent(new Event('open')); }, 1);
    }
  };
  s.boot();
  return s;
}
const soon = async (fn, why) => assert.ok(await until(fn, 5000) < Infinity, why);
async function playing(s) {
  const a = s.join(A), b = s.join(B);
  await soon(() => a.v?.players.length === 2 && b.v?.players.length === 2, 'เข้าห้องไม่ได้');
  a.c.do({ t: 'start' });
  await soon(() => a.v.phase === 'playing' && b.v.phase === 'playing' && a.v.opts || b.v.opts, 'เกมไม่เริ่ม');
  return [a, b];
}
const run = fn => async () => { const s = server(); try { await fn(s); } finally { s.stop(); } };

test('เซิร์ฟเวอร์: แต่ละคนรวมถึงเจ้าห้องเห็นแค่ไพ่ตัวเอง ผู้ชมไม่เห็นไพ่ใคร', run(async s => {
  const [a, b] = await playing(s), w = s.join(W, { watch: true });
  await soon(() => w.v?.watch, 'ผู้ชมเข้าไม่ได้');
  const cards = x => x.v.players.map(p => p.cards.filter(Boolean).length);
  assert.deepEqual(cards(a), [2, 0]); assert.deepEqual(cards(b), [0, 2]); assert.deepEqual(cards(w), [0, 0]);
  const { deck } = s.room.table.s;
  for (const x of [a, b, w]) {
    const text = JSON.stringify(x.v);
    assert.ok(!/"(deck|token|accounts|owner)"/.test(text));
    for (const t of [A, B, W]) assert.ok(!text.includes(t));
    assert.ok(!text.includes(`"${deck[0]}"`) && !text.includes(`"${deck.at(-1)}"`), 'ไพ่ในสำรับหลุด');
  }
}));

test('เซิร์ฟเวอร์: เจ้าห้องสั่งเกมได้คนเดียว และปิดเครื่องแล้วเกมเดินต่อ', run(async s => {
  const a = s.join(A), b = s.join(B);
  await soon(() => b.v?.players.length === 2);
  b.c.do({ t: 'start' });
  await until(() => false, 60);
  assert.equal(b.v.phase, 'lobby'); assert.equal(a.v.boss, true); assert.equal(b.v.boss, false);
  a.c.do({ t: 'start' });
  await soon(() => b.v.phase === 'playing');
  a.c.close();
  await soon(() => b.v.players[0].conn === false, 'ไม่รู้ว่าเจ้าห้องหลุด');
  const t = s.room.table;
  if (t.s.turn === t.s.players[0].id) t.s.deadline = 0;
  await soon(() => { if (b.v.opts) b.c.do({ t: 'act', a: b.v.opts.toCall ? 'call' : 'check', turnNo: b.v.turnNo }); if (t.s.turn === t.s.players[0].id) { t.s.deadline = 0; t.s.players[0].bank = 0; } return t.s.street === 'end' || b.v.handNo > 1; }, 'เกมค้างเมื่อเจ้าห้องหลุด');
}));

test('เซิร์ฟเวอร์: รีสตาร์ตกลางมือ ทุกคนต่อกลับเอง ไพ่ ชิป และตาเดิม', run(async s => {
  const [a, b] = await playing(s), own = x => x.v.players.find(p => p.id === x.v.me);
  const was = [own(a).cards, own(b).cards, a.v.turn, a.v.handNo, a.v.pot, a.v.players.map(p => p.stack)], { deck } = s.room.table.s;
  s.crash();
  const n = [a.all.length, b.all.length];
  s.boot();
  await soon(() => a.all.length > n[0] && b.all.length > n[1] && a.v.players.every(p => p.conn), 'ต่อกลับไม่ได้');
  assert.deepEqual([own(a).cards, own(b).cards, a.v.turn, a.v.handNo, a.v.pot, a.v.players.map(p => p.stack)], was);
  assert.deepEqual(s.room.table.s.deck, deck); assert.equal(a.v.boss, true);
}));

test('เซิร์ฟเวอร์: หยุดห้องที่ไม่มีคน เวลาไม่เดิน เจ้าห้องปิดห้องแล้วทุกคนรู้', run(async s => {
  const [a, b] = await playing(s);
  s.room.rest();
  const before = s.disk.state.handNo;
  await until(() => false, 300);
  assert.equal(s.disk.state.handNo, before);
  const n = [a.all.length, b.all.length];
  s.crash(); s.boot();
  await soon(() => a.all.length > n[0] && b.all.length > n[1], 'ต่อกลับไม่ได้');
  a.c.do({ t: 'close' });
  await soon(() => s.ended && b.status.includes('closed'), 'เพื่อนไม่รู้ว่าปิดห้อง');
}));

test('เซิร์ฟเวอร์: เปิดหน้าค้างไว้แต่ไม่มีใครเล่น นับว่าเงียบ แล้วพักห้องโดยเกมยังอยู่', run(async s => {
  const [a, b] = await playing(s), { room } = s, t = room.table, later = min => room.idleFor(Date.now() + min * 60000);
  assert.ok(room.idleFor() < 1000 && later(30) >= 30 * 60000 - 1000);
  t.s.handNo++; assert.equal(later(30), 0); assert.ok(later(50) >= 20 * 60000 - 1000); // มือใหม่ = มีคนเล่น
  room.movedAt = 0; a.c.do({ t: 'say', text: 'รอแป๊บ' }); await soon(() => room.idleFor() < 1000);
  const no = t.s.handNo, phase = t.s.phase;
  Object.assign(t.s, { phase: 'lobby', startAt: Date.now() + 50 * 60000 }); assert.ok(room.idleFor() < 1000); // มารอก่อนเวลานัด
  room.movedAt = 0; t.s.startAt = Date.now() + 5 * 3600000; assert.ok(room.idleFor() > 1000); // นัดอีกนาน ไม่ต้องเปิดค้างไว้
  Object.assign(t.s, { phase, startAt: null });
  room.part('rest'); room.rest();
  await soon(() => a.status.includes('rest') && b.status.includes('rest'), 'ไม่มีใครรู้ว่าห้องพัก');
  assert.equal(s.disk.state.handNo, no); assert.ok(!s.ended);
  await soon(() => !room.conns.size, 'สายยังค้าง');
}));

test('เซิร์ฟเวอร์: ข้อความเสีย ยาวเกิน หรือถี่เกิน ไม่ทำให้ห้องล้ม', run(async s => {
  const [a] = await playing(s), hit = send => {
    const near = new Pipe(), far = new Pipe(); near.other = far; far.other = near;
    s.room.accept(new Line(far)); send(near); return near;
  };
  const odd = hit(p => { for (const x of ['{', 'null', '7', '[]', '{"t":{}}', '{"t":"hello"}', `{"t":"hello","token":"${'z'.repeat(20)}","name":{"a":1}}`, '{"t":"act","a":{},"amt":"x"}', '{"t":"rules","rules":null}']) p.send(x); });
  const long = hit(p => p.send(JSON.stringify({ t: 'x', x: 'x'.repeat(20000) }))), fast = hit(p => { for (let i = 0; i < 80; i++) p.send('{"t":"ping"}'); });
  await soon(() => long.shut && fast.shut, 'ไม่ตัดสายที่แกล้ง');
  assert.ok(!odd.shut); assert.equal(s.room.table.s.phase, 'playing');
  a.c.do({ t: 'rules', rules: { tix: 3 } }); await until(() => false, 30);
  assert.ok(!s.room.table.s.cfg.tix);
  assert.ok(okToken(A) && !okToken('สั้น') && !okToken(null));
}));

// ---------- บัญชีและการส่งผล ----------

// Firestore จำลอง: ตรวจเท่าที่กฎจริงตรวจในเรื่องที่ห้องใช้ บัตรผ่านปลอมหรือหมดอายุใช้ไม่ได้ ผลเกมรับจากตัวตนของเซิร์ฟเวอร์เท่านั้น
const SERVER = 'uid-server';
function firestore(people) {
  const real = globalThis.fetch, docs = new Map(), log = [], b64 = o => btoa(JSON.stringify(o)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
  const val = v => 'integerValue' in v ? +v.integerValue : 'mapValue' in v ? Object.fromEntries(Object.entries(v.mapValue.fields).map(([k, x]) => [k, val(x)])) : 'arrayValue' in v ? (v.arrayValue.values || []).map(val) : Object.values(v)[0];
  const pack = o => ({ fields: Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'boolean' ? { booleanValue: v } : { stringValue: v }])) });
  const db = {
    docs, log, logins: [], users: new Map(), down: false, old: false, refuse: () => false, // old = ยังไม่ได้วางกฎใหม่
    pass: (name, { exp = 3600, pid = people[name].pid, sig = 'good' } = {}) => `${pid} ${b64({ alg: 'RS256' })}.${b64({ sub: people[name].uid, exp: Math.floor(Date.now() / 1000) + exp })}.${sig}`,
    stop: () => { globalThis.fetch = real; },
  };
  for (const p of Object.values(people)) { docs.set('players/' + p.pid, { uid: p.uid, name: p.name, ...(p.wait && { wait: true }) }); if (p.admin) docs.set('admins/' + p.uid, { code: 'x' }); }
  globalThis.fetch = async (url, { body, headers = {} } = {}) => {
    if (db.down) throw new TypeError('ไม่มีเน็ต');
    const say = (status, x) => new Response(JSON.stringify(x), { status }), no = (status, code) => say(status, { error: { status: code, message: '' } });
    const what = /accounts:(\w+)/.exec(url)?.[1];
    if (what) { // บัญชีของเซิร์ฟเวอร์
      const { email, password } = JSON.parse(body), has = db.users.get(email);
      db.logins.push(what);
      if (what === 'signUp' ? has : has?.password !== password) return say(400, { error: { status: 'INVALID_ARGUMENT', message: has ? 'EMAIL_EXISTS' : 'INVALID_LOGIN_CREDENTIALS' } });
      if (!has) db.users.set(email, { password, uid: db.users.size ? SERVER + db.users.size : SERVER });
      if (db.lost) { db.lost = false; throw new TypeError('ตอบมาไม่ถึง'); }
      const { uid } = db.users.get(email);
      return say(200, { localId: uid, idToken: `${b64({ alg: 'RS256' })}.${b64({ sub: uid, exp: Math.floor(Date.now() / 1000) + 3600 })}.good`, expiresIn: '3600' });
    }
    const path = decodeURIComponent(new URL(url).pathname.split('/documents')[1]), [, claims, sig] = (headers.Authorization || '').replace('Bearer ', '').split('.');
    let me = null;
    try { const c = JSON.parse(atob(claims.replace(/-/g, '+').replace(/_/g, '/'))); if (sig === 'good' && c.exp * 1000 > Date.now()) me = c.sub; } catch { /* ไม่มีบัตร */ }
    if (!me) return no(401, 'UNAUTHENTICATED');
    const mine = Object.values(people).find(p => p.uid === me), server = me === SERVER && !db.old;
    if (!mine && !server) return no(403, 'PERMISSION_DENIED');
    if (path === ':runQuery') return say(200, [{}]);
    if (path === ':commit') {
      const { writes } = JSON.parse(body), next = writes.map(w => [w.update.name.split('/documents/')[1], val({ mapValue: { fields: w.update.fields } })]);
      log.push(next.map(x => x[0]));
      if (!server || next.some(([p]) => db.refuse(p) || p.startsWith('players/') && !docs.has('games/' + p.split('/')[3]))) return no(403, 'PERMISSION_DENIED');
      for (const [p, d] of next) docs.set(p, d);
      return say(200, {});
    }
    const [kind, id] = path.slice(1).split('/');
    if (kind === 'admins' && id !== me || kind === 'players' && (!mine || mine.wait && id !== mine.pid)) return no(403, 'PERMISSION_DENIED');
    return docs.has(`${kind}/${id}`) ? say(200, pack(docs.get(`${kind}/${id}`))) : no(404, 'NOT_FOUND');
  };
  return db;
}
const who = (name, letter, more) => ({ name, pid: letter.repeat(12), uid: 'uid-' + name, ...more });
const PEOPLE = () => ({ Boss: who('Boss', 'b', { admin: true }), Ann: who('Ann', 'a'), Cat: who('Cat', 'c'), New: who('New', 'n', { wait: true }) });
// storage ของ Durable Object เท่าที่ห้องใช้
class Kv extends Map {
  put(k, v) { this.set(k, structuredClone(v)); }
  list({ prefix }) { return [...this].filter(([k]) => k.startsWith(prefix)).sort(([a], [b]) => a < b ? -1 : 1); }
}
const withAccounts = fn => async () => {
  const people = PEOPLE(), db = firestore(people), kv = new Kv(), rooms = [], login = new Login(new Kv());
  kv.put('boss', { uid: people.Boss.uid, pid: people.Boss.pid, name: 'Boss' });
  const open = (cfg = CFG, saved = newRoom({ code: 'LAB234', cfg })) => { const r = new Room(JSON.parse(JSON.stringify(saved)), { cloud: new RoomCloud(kv, () => login.pass()), keep: x => { r.disk = x; }, onEnd: () => { r.over = true; } }); rooms.push(r); return r; };
  // คนเข้าห้อง pass = บัตรผ่านที่แสดงตอนเข้า
  const enter = async (room, name, { pass = db.pass(name), token = name.padEnd(20, '-') } = {}) => {
    const near = new Pipe(), far = new Pipe(), got = { do: m => near.send(JSON.stringify(m)), close: () => near.close() }; near.other = far; far.other = near;
    near.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.t === 'view') got.v = m.v; if (m.t === 'bye') got.bye = m.why; });
    room.accept(new Line(far));
    got.do({ t: 'hello', token, name, ticket: pass, anon: !pass });
    await soon(() => got.v || got.bye, name + ' ไม่ได้คำตอบ');
    return got;
  };
  try { await fn({ db, kv, open, enter, people, login }); } finally { for (const r of rooms) r.stop(); db.stop(); }
};
// เล่นมือเดียวจบ: ทุกคนหมอบให้คนสุดท้าย
async function oneHand(room, list) {
  const t = room.table, no = t.s.handNo;
  await soon(() => { for (const x of list) if (x.v.opts) x.do({ t: 'act', a: x.v.opts.toCall ? 'fold' : 'check', turnNo: x.v.turnNo }); return t.s.street === 'end' || t.s.handNo > no; }, 'มือไม่จบ');
}

test('เซิร์ฟเวอร์: เชื่อเฉพาะบัตรผ่านที่ Firebase รับ คนที่ยังไม่อนุมัติไม่ผ่าน', withAccounts(async ({ db, people }) => {
  const boss = await whoIs(db.pass('Boss')), ann = await whoIs(db.pass('Ann'));
  assert.equal(boss.name, 'Boss'); assert.equal(boss.uid, people.Boss.uid);
  assert.equal(ann.pid, people.Ann.pid);
  const bad = { 'ชื่อบัญชีคนอื่น': db.pass('Ann', { pid: people.Boss.pid }), 'ลายเซ็นปลอม': db.pass('Boss', { sig: 'fake' }), 'หมดอายุ': db.pass('Boss', { exp: -5 }), 'ยังไม่อนุมัติ': db.pass('New'),
    'บัญชีที่ไม่มี': db.pass('Ann', { pid: 'z'.repeat(12) }), 'แอบใส่ path': 'a/../../x ' + db.pass('Ann').split(' ')[1] };
  for (const [why, pass] of Object.entries(bad)) assert.equal(await whoIs(pass).catch(e => e.code === 'missing' ? null : e), null, why);
  for (const pass of [undefined, null, '', 'x', {}, 'b'.repeat(12) + ' a.b.c']) assert.equal(await whoIs(pass), null);
  db.down = true;
  await assert.rejects(whoIs(db.pass('Boss')), { code: 'offline' }); // ถามไม่ได้ ไม่ใช่ไม่ผ่าน
}));

test('เซิร์ฟเวอร์: ห้องที่ใช้บัญชีรู้ว่าใครเป็นใคร เจ้าห้องสั่งเกมได้จากทุกเครื่อง', withAccounts(async ({ db, open, enter, people }) => {
  const room = open(), a = await enter(room, 'Ann');
  assert.equal((await enter(room, 'Cat', { pass: null })).bye, 'needlogin');
  assert.equal((await enter(room, 'Cat', { pass: db.pass('Ann', { pid: people.Boss.pid }) })).bye, 'verify');
  const b = await enter(room, 'Boss');
  assert.equal(a.v.boss, false); assert.equal(b.v.boss, true);
  assert.deepEqual(room.table.s.players.map(p => p.name), ['Ann', 'Boss']); // ไม่มีที่นั่งของเครื่องเซิร์ฟเวอร์
  const phone = await enter(room, 'Boss', { token: 'phone'.repeat(4) });
  assert.equal(phone.v.boss, true); assert.equal(room.table.s.players.length, 2); // ได้ที่นั่งเดิม
  await soon(() => b.bye === 'replaced');
  phone.do({ t: 'desk', on: false }); a.do({ t: 'close' });
  await until(() => false, 50);
  assert.ok(room.table.s.desk && !room.over);
}));

test('เซิร์ฟเวอร์: ปิดห้องแล้วส่งใบผลก่อน ตามด้วยมือของแต่ละคน ในชื่อของเซิร์ฟเวอร์', withAccounts(async ({ db, kv, open, enter, people }) => {
  const room = open(), list = [await enter(room, 'Boss'), await enter(room, 'Ann'), await enter(room, 'Cat')];
  list[0].do({ t: 'start' });
  await soon(() => room.table.s.phase === 'playing');
  await oneHand(room, list);
  assert.equal(db.log.length, 0); // ยังไม่เลิกเล่น ไม่มีอะไรหลุดออกไป
  const own = JSON.stringify(room.table.s.rec.log);
  list[0].do({ t: 'close' });
  await soon(() => room.over && !room.cloud.left, 'ผลส่งไม่ครบ');
  const [id] = [...db.docs.keys()].filter(k => k.startsWith('games/')), game = db.docs.get(id);
  assert.equal(db.log[0][0], id); assert.equal(game.host, people.Boss.uid); assert.equal(game.done, true); assert.equal(game.hands, 1); assert.equal(game.room, 'LAB234');
  for (const n of ['Boss', 'Ann', 'Cat']) {
    const mine = JSON.parse(db.docs.get(`players/${people[n].pid}/hands/${id.slice(6)}`).list).hands[0];
    mine.s.forEach((s, i) => assert.equal(s[4].length, i === mine.i ? 4 : 0)); // ไม่มีใครเปิดไพ่ เห็นแค่ของตัวเอง
    assert.ok(own.includes(mine.s[mine.i][4]));
  }
  assert.equal(kv.has('room'), false);
}));

test('เซิร์ฟเวอร์: เจ้าห้องไม่อยู่ก็ส่งผลได้ บัตรผ่านของใครไม่ถูกเก็บ', withAccounts(async ({ db, kv, open, enter }) => {
  let room = open(), list = [await enter(room, 'Boss'), await enter(room, 'Ann')];
  list[0].do({ t: 'start' }); await soon(() => room.table.s.phase === 'playing');
  await oneHand(room, list);
  room.stop(); room = open(CFG, room.disk); // เครื่องล่ม
  await enter(room, 'Ann');
  assert.ok(!JSON.stringify([...kv, room.disk]).includes('.good'), 'บัตรผ่านถูกเก็บลง storage');
  room.finish();
  await soon(() => !room.cloud.left, 'ไม่ส่ง');
  assert.ok([...db.docs.keys()].some(k => k.startsWith('games/')));
}));

const sheet = (id, end) => ({ id, host: 'uid-Boss', at: 5, end, own: { ['a'.repeat(12)]: { n: 1 }, ['c'.repeat(12)]: { n: 1 } }, luck: { ['a'.repeat(12)]: { n: 1 } } });

test('เซิร์ฟเวอร์: เน็ตล่มลองใหม่ได้ ใบที่ไม่รับไม่พาใบอื่นหาย', withAccounts(async ({ db, open, people }) => {
  const c = open().cloud;
  await c.saveGame(sheet('g1', 1));
  assert.equal(c.left, 0); assert.ok(db.docs.has('games/g1'));
  db.down = true; await c.saveGame(sheet('g2', 1)); await c.saveGame(sheet('g2', 2));
  assert.equal(c.left, 4); // ผลใหม่ทับผลเก่าของเกมเดียวกัน
  db.down = false; db.refuse = p => p === `players/${'a'.repeat(12)}/hands/g2`;
  await c.flush();
  assert.equal(c.left, 0); assert.equal(db.docs.get('games/g2').end, 2);
  assert.ok(db.docs.has(`players/${'c'.repeat(12)}/hands/g2`) && db.docs.has(`players/${'a'.repeat(12)}/luck/g2`) && !db.docs.has(`players/${'a'.repeat(12)}/hands/g2`));
  c.saveGame(sheet('g3', 1)); await c.saveGame(sheet('g3', 2)); // ใบใหม่มาระหว่างที่ใบเก่ากำลังส่ง
  assert.equal(c.left, 0); assert.equal(db.docs.get('games/g3').end, 2);
  await c.issuePasses('t1', 30, 500, [{ pid: people.Ann.pid, name: 'Ann' }]);
  const p = db.docs.get(`passes/t1_${people.Ann.pid}`);
  assert.equal(p.from, people.Boss.pid); assert.equal(p.fromName, 'Boss'); assert.equal(p.value, 500);
  assert.deepEqual(await c.gamesBetween(0, Infinity, ['at']), []); assert.deepEqual(await c.quizMonth('2026-12'), []);
}));

test('เซิร์ฟเวอร์: ยังไม่ได้วางกฎใหม่ ผลรออยู่ครบ วางแล้วส่งเอง', withAccounts(async ({ db, open }) => {
  const c = open().cloud;
  db.old = true;
  await c.saveGame(sheet('g1', 1)); await c.issuePasses('g1', 30, 500, [{ pid: 'a'.repeat(12), name: 'Ann' }]);
  assert.equal(c.left, 5); assert.ok(c.fails >= 2 && c.nextAt > Date.now() + 15000); // ไม่ถามถี่
  db.docs.set('games/g1', {}); [...c.kv.keys()].filter(k => k.includes('games/')).forEach(k => c.kv.delete(k));
  await c.flush();
  assert.equal(c.left, 4, 'มือที่รออยู่โดยไม่มีใบผลหาย'); // ใบผลไปถึงแล้วตั้งแต่ก่อนเปลี่ยนกฎ
  db.old = false;
  c.retry(); assert.equal(c.flushing, null); // ยังไม่ถึงเวลา
  c.nextAt = 0; await c.retry();
  assert.equal(c.left, 0); assert.equal(c.fails, 0);
}));

test('เซิร์ฟเวอร์: สมัครตัวตนของตัวเองครั้งเดียว แล้วใช้ตัวเดิมตลอด', withAccounts(async ({ db }) => {
  const kv = new Kv(), first = new Login(kv);
  db.lost = true; // สมัครสำเร็จแต่คำตอบหายกลางทาง
  const all = await Promise.all([first.pass(), first.pass(), first.pass()]);
  assert.ok(all.every(x => x.uid === SERVER)); assert.equal(db.users.size, 1);
  const n = db.logins.length;
  await first.pass(); assert.equal(db.logins.length, n); // บัตรยังไม่หมดอายุ
  first.now.exp = Date.now() + 1000;
  assert.equal((await first.pass()).uid, SERVER);
  assert.equal((await new Login(kv).pass()).uid, SERVER); // เครื่องเริ่มใหม่
  assert.deepEqual(db.logins.slice(n), ['signInWithPassword', 'signInWithPassword']);
  db.users.clear();
  await assert.rejects(new Login(kv).pass(), { code: 'wrong' }); assert.equal(db.users.size, 0); // บัญชีหาย ไม่แอบสร้างใหม่
}));

test('กฎของฐานข้อมูล: ผลเกม ดวง และมือ เขียนได้เฉพาะตัวตนของเซิร์ฟเวอร์', async () => {
  const rules = await readFile(new URL('../firestore.rules', import.meta.url), 'utf8');
  assert.match(rules, /function server\(\) \{ return signed\(\) && uid\(\) == '[A-Za-z0-9]{28}'; \}/);
  for (const what of ['/games/{id}', '/players/{pid}/luck/{game}', '/players/{pid}/hands/{game}']) {
    const part = rules.split(`match ${what} {`)[1].split('\n    }')[0], writes = part.match(/allow (create|update)[^:]*: if [^\n]*/g);
    assert.ok(writes.length && writes.every(x => /: if server\(\) && /.test(x)), what);
  }
});

test('รหัสห้อง: ห้องบนเซิร์ฟเวอร์ขึ้นต้นด้วย L ห้องแบบเดิมไม่มีทางซ้ำ', () => {
  for (let i = 0; i < 300; i++) {
    const a = newCode(), b = newCode(true);
    assert.ok(!onServer(a) && !a.includes('L') && parseCode(a) === a);
    assert.ok(onServer(b) && parseCode('https://x/#' + b.toLowerCase()) === b);
  }
});

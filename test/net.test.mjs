import './env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { Host, LINK, EMOJI, CHEERS } from '../js/net.js';
import { room, until } from './line.mjs';

// ย่อเวลาให้ทดสอบเสร็จเร็ว สัดส่วนเดียวกับของจริง
async function quick(fn, cfg) {
  const real = { ...LINK };
  Object.assign(LINK, { ping: 100, weak: 260, dead: 600 });
  const web = globalThis.fetch; globalThis.fetch = async () => ({ ok: true }); // เน็ตเครื่องนี้ปกติเสมอ ผลจึงไม่ขึ้นกับว่าเครื่องที่ทดสอบช้าแค่ไหน
  const r = await room(cfg);
  try { await fn(r, r.host.table); } finally { r.stop(); Object.assign(LINK, real); globalThis.fetch = web; }
}
const hostActs = (r, a) => r.host.do({ t: 'act', a, turnNo: r.host.table.s.turnNo });
const friendActs = (r, a) => r.client.do({ t: 'act', a, turnNo: r.seen.v.turnNo });
// เล่นไปจนถึงตาของคนที่ต้องการ และเพื่อนเห็นตรงกันแล้ว
async function turnOf(r, i) {
  const s = () => r.host.table.s;
  assert.ok(await until(() => {
    if (s().turn === s().players[i].id && s().street === 'pre' && r.seen.v.turnNo === s().turnNo) return true;
    if (s().turn && s().turn === r.seen.v.turn && r.seen.v.turnNo === s().turnNo) s().turn === s().players[1].id ? friendActs(r, 'fold') : hostActs(r, 'fold');
    if (s().nextAt != null) s().nextAt = 0;
    return false;
  }, 9000) < Infinity, 'ไม่ถึงตา');
}

test('เน็ตสะดุด: ภาพที่หายกลางทางถูกส่งซ้ำ เพื่อนรู้ว่าถึงตาตัวเอง', () => quick(async (r, t) => {
  await turnOf(r, 0);
  let lost = 0;
  r.net.lose = (side, m) => side === 'host' && m.t === 'view' && !lost++;
  hostActs(r, 'call');
  assert.equal(t.s.turn, t.s.players[1].id);
  assert.ok(await until(() => r.seen.v.turn === r.me() && r.seen.v.opts, 3000) < Infinity, 'เพื่อนไม่รู้ว่าถึงตา');
  assert.ok(lost >= 1);
  const n = r.seen.views.length; await until(() => false, 350); assert.equal(r.seen.views.length, n); // ไม่มีอะไรหาย ต้องไม่ส่งซ้ำ
}));

test('เน็ตสะดุด: ปุ่มที่กดแล้วหายถูกส่งซ้ำ และไม่โดนสองครั้ง', () => quick(async (r, t) => {
  await turnOf(r, 1);
  let lost = 0; const no = t.s.turnNo, got = [], act = t.act;
  t.act = function (...a) { got.push(a[1]); return act.apply(this, a); };
  r.net.lose = (side, m) => side === 'client' && m.t === 'act' && !lost++;
  friendActs(r, 'call');
  assert.ok(await until(() => t.s.turnNo !== no, 3000) < Infinity, 'คำสั่งไม่ถึง');
  await until(() => false, 350);
  assert.deepEqual(got, ['call']); assert.equal(r.client.want, null);
}));

test('เน็ตสะดุด: สายตายแล้วต่อใหม่เอง บอกว่าฝั่งไหน ได้ปุ่มที่กดค้างไว้ และมีเวลาคิดคืน', () => quick(async (r, t) => {
  await turnOf(r, 1);
  const { players } = t.s, dead = r.client.conn, views = r.seen.views.length, no = t.s.turnNo;
  r.net.lose = (side, m, conn) => conn === dead || conn === dead.other;
  t.s.deadline = Date.now() + 6000; // เหลือเวลาน้อยแล้ว
  assert.ok(await until(() => r.seen.views.length > views, 6000) < Infinity, 'ไม่ต่อใหม่');
  assert.deepEqual(r.seen.status.filter(x => x.startsWith('weak')), ['weak', 'weakhost']); assert.equal(r.seen.status.at(-1), 'ok');
  assert.equal(players.length, 2); assert.equal(t.s.turnNo, no); assert.ok(r.seen.v.turnLeft > 11000, 'เวลาไม่ถูกคืน');
  t.s.deadline = Date.now() + 1500; t.backInTurn(players[1].id, Date.now()); assert.ok(t.s.deadline - Date.now() < 2000); // ตาละครั้ง
  const again = r.client.conn; r.net.lose = (side, m, conn) => conn === again || conn === again.other;
  friendActs(r, 'call'); assert.equal(t.s.turnNo, no); // กดตอนสายตาย
  assert.ok(await until(() => t.s.turnNo !== no, 6000) < Infinity, 'ต่อกลับมาแล้วปุ่มที่กดหาย');
}, { turnSec: 30 }));

test('เน็ตสะดุด: ต่อใหม่แล้วคำทักทายหรือภาพแรกหาย ก็ยังกลับเข้าห้องได้', () => quick(async (r, t) => {
  for (const [side, kind] of [['client', 'hello'], ['host', 'view']]) {
    const dead = r.client.conn; let lost = 0;
    r.net.lose = (from, m, conn) => conn === dead || conn === dead.other || (from === side && m.t === kind && !lost++);
    assert.ok(await until(() => r.client.conn !== dead, 6000) < Infinity, 'ไม่ต่อใหม่');
    const views = r.seen.views.length; // นับหลังเปลี่ยนสาย ภาพที่ค้างส่งจากสายเก่าไม่เกี่ยว
    assert.ok(await until(() => r.seen.views.length > views, 6000) < Infinity, 'ค้างเพราะ ' + kind + ' หาย');
    assert.ok(lost >= 1); assert.equal(r.seen.status.at(-1), 'ok'); assert.equal(t.s.players.length, 2);
  }
}));

test('สองโต๊ะผ่านสาย: กดดูอีกโต๊ะได้ ไม่เห็นไพ่ ถึงตาแล้วกลับเอง และคำสั่งไปถูกโต๊ะ', () => quick(async (r, t) => {
  for (let i = 0; i < 10; i++) t.join('bot' + i, 'B' + i, Date.now());
  assert.equal(t.s.queue.length + t.s.players.length, 12);
  const me = () => t.byToken('c'.repeat(20)), own = () => t.at(me()), other = () => t.tables[1 - me().tb];
  const step = x => { if (x.s.turn) x.act(x.s.turn, x.options(x.byId(x.s.turn)).toCall ? 'call' : 'check', 0, Date.now()); else if (x.s.nextAt != null) x.s.nextAt = 0; t.s.calm &&= 1; };
  assert.ok(await until(() => { for (const x of t.tables) if (t.tables.length < 2 || !x.midHand) step(x); return r.seen.v.tb != null && t.tables.every(x => x.midHand); }, 9000) < Infinity, 'ไม่แยกโต๊ะ');
  assert.equal(r.seen.v.tb, me().tb); assert.deepEqual(r.seen.v.tables, [6, 6]);
  assert.ok(await until(() => { if (own().s.turn === me().id) step(own()); return own().s.turn !== me().id; }, 3000) < Infinity);
  r.host.publish(); r.client.do({ t: 'look', tb: 1 - me().tb });
  assert.ok(await until(() => r.seen.v.tb === 1 - me().tb, 3000) < Infinity, 'กดดูแล้วไม่เปลี่ยน');
  assert.ok(r.seen.v.players.every(p => !p.cards.some(Boolean))); assert.equal(r.seen.v.mine, me().tb); assert.equal(r.seen.host.tb, t.byToken('h'.repeat(20)).tb); // คนอื่นไม่เปลี่ยนตาม
  assert.ok(await until(() => { if (own().s.turn !== me().id) { step(own()); if (own().s.turn === me().id) r.host.publish(); } return r.seen.v.opts; }, 6000) < Infinity, 'ถึงตาแล้วไม่กลับ');
  assert.equal(r.seen.v.tb, me().tb);
  t.s.addonOpen = true; r.client.do({ t: 'look', tb: 1 - me().tb }); await until(() => false, 60); assert.equal(r.seen.v.tb, me().tb); t.s.addonOpen = false; // ปุ่ม add-on อยู่ที่โต๊ะตัวเอง
  const no = own().s.turnNo, far = other().s.turnNo;
  r.client.do({ t: 'look', tb: 1 - me().tb }); await until(() => false, 60); assert.equal(r.seen.v.tb, me().tb); // ถึงตาอยู่ ยังไปไหนไม่ได้
  friendActs(r, r.seen.v.opts.toCall ? 'call' : 'check');
  assert.ok(await until(() => own().s.turnNo !== no, 3000) < Infinity, 'คำสั่งไม่ถึงโต๊ะ'); assert.equal(other().s.turnNo, far);
}, { mode: 'tournament', split: true, lateUntil: 5, levelMin: 60, stack: 10000 }));

const sees = async (fn, why) => assert.ok(await until(fn, 3000) < Infinity, why);

test('ผู้ชม: เข้ามาดูไม่กินที่นั่ง ไม่เห็นไพ่ที่ยังไม่เปิด และเห็นไพ่กลาง', () => quick(async (r, t) => {
  const w = r.join('w', { watch: true });
  await sees(() => w.v, 'เข้าไม่ได้');
  assert.equal(t.s.players.length, 2); assert.equal(w.v.me, null); assert.equal(w.v.watch, true); assert.equal(w.v.opts, null);
  await sees(() => r.seen.host.watchers.length === 1 && r.seen.v.watchers[0].name === 'w', 'ผู้เล่นไม่เห็นว่ามีผู้ชม');
  assert.ok(!JSON.stringify([w.v, r.seen.v]).includes('w'.repeat(20)), 'token หลุด');
  await turnOf(r, 0); await sees(() => w.v.turnNo === t.s.turnNo);
  const secret = t.s.players.flatMap(p => p.cards); assert.equal(secret.length, 4);
  assert.ok(w.v.players.every(p => p.cards.length === 2 && !p.cards.some(Boolean)));
  for (const c of secret) assert.ok(!JSON.stringify(w.v).includes(`"${c}"`), 'ไพ่หลุดไปหาผู้ชม');
  w.do({ t: 'act', a: 'fold', turnNo: w.v.turnNo }); w.do({ t: 'show', i: 0 }); w.do({ t: 'pause', on: true }); w.do({ t: 'kick', id: r.me() });
  await until(() => false, 80);
  assert.equal(t.s.street, 'pre'); assert.equal(t.s.pausedAt, null); assert.equal(t.s.players.length, 2);
  hostActs(r, 'call'); await sees(() => r.seen.v.turn === r.me()); friendActs(r, 'check');
  await sees(() => w.v.board.length === 3, 'ผู้ชมไม่เห็นไพ่กลาง');
}));

test('สถิติบนโต๊ะ: เจ้าห้องเปิดกลางเกมแล้วเพื่อนเห็นเลขที่นับไว้แล้ว เริ่มทัวร์ใหม่นับใหม่', () => quick(async (r, t) => {
  r.host.record = Host.prototype.record; // ห้องจำลองปิดการจดสถิติไว้
  await turnOf(r, 1); friendActs(r, 'fold');
  assert.ok(await until(() => t.s.street === 'end' || t.s.handNo > 1, 3000) < Infinity);
  const n = () => Math.max(...r.seen.v.players.map(p => p.hud?.[0] ?? -1)); assert.equal(n(), -1);
  r.client.do({ t: 'rules', rules: { hud: true } }); await until(() => false, 200); assert.ok(!t.s.cfg.hud && !t.s.newRules?.hud); // เพื่อนเปิดเองไม่ได้
  r.host.do({ t: 'rules', rules: { ...t.s.cfg, hud: true } });
  assert.ok(await until(() => { if (t.s.nextAt != null) t.s.nextAt = 0; return n() > 0; }, 4000) < Infinity, 'เพื่อนไม่เห็นตัวเลข');
  t.reset(); assert.deepEqual(t.s.tally, {});
}));

test('ผู้ชม: ส่งได้เฉพาะอีโมจิในชุด ข้อความไม่ผ่าน และไม่ดันข้อความของผู้เล่นหาย', () => quick(async (r, t) => {
  assert.equal(new Set(CHEERS).size, CHEERS.length); assert.ok(CHEERS.length > EMOJI.length * 2 && EMOJI.every(x => CHEERS.includes(x)));
  const w = r.join('w', { watch: true });
  await sees(() => w.v);
  for (const text of ['เขามี AA', '👍 เขามี AA', '🂡', '', null, ['👍'], { a: 1 }]) w.do({ t: 'say', text });
  await until(() => false, 80); assert.equal(r.seen.says.length, 0);
  w.do({ t: 'say', text: '🍿' }); w.do({ t: 'say', text: '👑' }); // อันที่สองเร็วเกินไป
  await sees(() => r.seen.says.length >= 2 && w.says.length, 'อีโมจิไม่ถึง'); // เจ้าห้องกับเพื่อน
  await until(() => false, 80);
  const { id } = w.v.watchers[0];
  assert.deepEqual(r.seen.says, [[id, '🍿', 'w'], [id, '🍿', 'w']]); assert.equal(t.s.chat.length, 0);
  r.client.do({ t: 'say', text: 'สวัสดี' }); // ผู้เล่นยังพิมพ์ได้ และผู้ชมอ่านได้
  await sees(() => w.says.some(x => x[1] === 'สวัสดี')); assert.equal(t.s.chat.length, 1);
}));

test('ผู้ชม: สายหลุดแล้วยังเป็นผู้ชม ขอลงเล่นได้ แล้วพิมพ์คุยได้', () => quick(async (r, t) => {
  const w = r.join('w', { watch: true });
  await sees(() => w.v);
  const dead = w.client.conn; dead.close();
  await sees(() => w.client.conn && w.client.conn !== dead && w.client.live, 'ไม่ต่อใหม่');
  assert.equal(t.s.players.length, 2); assert.equal(w.v.watch, true); assert.equal(w.v.watchers.length, 1);
  w.do({ t: 'sit' }); await sees(() => w.v.me && !w.v.watch, 'ลงเล่นไม่ได้');
  assert.equal(t.s.players.length, 3); assert.equal(w.v.watchers.length, 0); assert.equal(w.client.watch, false);
  w.do({ t: 'say', text: 'มาแล้ว' }); await sees(() => t.s.chat.length === 1);
  // ลุก ออกจากห้อง แล้วกลับมาดูอย่างเดียว จากนั้นกลับมานั่งต้องได้ไพ่ตามปกติ
  w.do({ t: 'leave' }); w.client.close(); await sees(() => !t.byToken('w'.repeat(20)).conn);
  const again = r.join('w', { watch: true }); await sees(() => again.v?.watch && t.byToken('w'.repeat(20)).seat == null);
  again.do({ t: 'say', text: 'คุย' }); await until(() => false, 60); assert.equal(t.s.chat.length, 1);
  again.do({ t: 'sit' }); await sees(() => !again.v.watch && t.byToken('w'.repeat(20)).seat != null && t.byToken('w'.repeat(20)).conn);
}));

test('ผู้ชม: ก่อนเริ่มเกมเปลี่ยนเป็นผู้ชมได้ เริ่มแล้วไม่ถูกจับลงเล่น และเจ้าห้องเชิญออกได้', () => quick(async (r, t) => {
  r.host.do({ t: 'pause', on: true }); t.reset(); r.host.publish();
  const w = r.join('w'); await sees(() => w.v?.me && w.v.phase === 'lobby');
  w.do({ t: 'watch' }); await sees(() => w.v.watch && !w.v.me); assert.equal(t.s.players.length, 2);
  r.host.do({ t: 'start' }); await sees(() => w.v.phase === 'playing'); assert.equal(t.s.players.length, 2);
  r.client.do({ t: 'kick', id: w.v.watchers[0].id }); await until(() => false, 60); assert.equal(w.v.watchers.length, 1); // ไม่ใช่เจ้าห้อง
  r.host.do({ t: 'kick', id: w.v.watchers[0].id }); await sees(() => w.status.at(-1) === 'kicked'); await sees(() => r.seen.v.watchers.length === 0);
}, { mode: 'tournament' }));

test('ผู้ชม: คนที่กำลังเล่นอยู่กดดูจากอีกหน้า ไม่เสียที่นั่ง', () => quick(async (r, t) => {
  const again = r.join('c', { watch: true });
  await sees(() => again.v?.me); assert.equal(again.v.watch, false); assert.ok(t.byToken('c'.repeat(20)).seat != null); assert.equal(t.s.players.length, 2);
}));

test('ธีมยอดนิยม: เจ้าห้องรู้ธีมล่าสุดของทุกคนที่มีบัญชี และไม่รับชื่อแปลกๆ', () => quick(async (r, t) => {
  const { host, client } = r, rec = {}, friend = t.s.players[1].token;
  t.s.accounts = { [friend]: { pid: 'p1', name: 'x' } };
  const see = id => until(() => host.themes.get(friend) === id, 3000);
  client.do({ t: 'theme', id: 'marble' }); assert.ok(await see('marble') < Infinity);
  client.do({ t: 'theme', id: '<b>' }); client.do({ t: 'theme', id: 'leather' }); assert.ok(await see('leather') < Infinity);
  host.do({ t: 'theme', id: 'sea' });
  host.noteThemes(rec, t.s.accounts);
  assert.deepEqual(rec.themes, { p1: 'leather' }); // เจ้าห้องไม่มีบัญชีในเทสต์นี้ จึงไม่ถูกนับ
}));

test('ก่อนเข้าห้อง: เห็นกติกาจริงของทัวร์ก่อน ยังไม่ได้ที่นั่งจนกว่าจะเลือกเล่น', () => quick(async (r, t) => {
  let g; const w = r.join('w', { ask: true, onGate: x => { g = x; } });
  await sees(() => w.client.gated, 'ไม่ได้เลือก'); g = null; await sees(() => g, 'ข้อมูลไม่อัปเดต');
  assert.equal(t.s.players.length, 2); assert.equal(w.v, undefined); assert.equal(r.host.watchers().length, 0);
  assert.equal(g.cfg.lateUntil, 3); assert.equal(g.cfg.rebuyMax, 2); assert.equal(g.canPlay, true); assert.equal(g.full, false); assert.deepEqual(g.names, ['Host', 'Friend']);
  await turnOf(r, 0); g = null; await sees(() => g);
  for (const c of t.s.players.flatMap(p => p.cards)) assert.ok(!JSON.stringify(g).includes(`"${c}"`), 'ไพ่หลุด');
  assert.ok(!JSON.stringify(g).includes('c'.repeat(20)), 'token หลุด');
  w.client.conn.close(); await sees(() => !w.client.gated); await sees(() => w.client.gated, 'หลุดแล้วไม่ได้เลือกต่อ'); assert.equal(t.s.players.length, 2);
  w.client.choose(false); await sees(() => w.v?.me && !w.v.watch, 'เลือกเล่นแล้วไม่ได้ที่นั่ง'); assert.equal(t.s.players.length, 3);
  w.client.conn.close(); w.v = null; const old = w.client.conn; await sees(() => w.client.live && w.client.conn !== old); assert.equal(w.client.gated, false); // มีที่นั่งแล้วไม่ถามซ้ำ
}, { mode: 'tournament', lateUntil: 3, rebuyMax: 2 }));

test('ก่อนเข้าห้อง: เลือกดูไม่กินที่นั่ง และทัวร์ปิดรับแล้วบอกว่าเล่นไม่ได้', () => quick(async (r, t) => {
  let g; const w = r.join('w', { ask: true, onGate: x => { g = x; } });
  await sees(() => g); assert.equal(g.canPlay, false); assert.equal(g.canWatch, true);
  w.client.choose(true); await sees(() => w.v?.watch); assert.equal(t.s.players.length, 2);
}, { mode: 'tournament', lateUntil: 0 }));

test('ก่อนเข้าห้อง: โต๊ะเต็มเลือกเล่นแล้วได้ต่อคิว คนที่ลุกไปแล้วเลือกใหม่ได้และได้ชิปเดิม', () => quick(async (r, t) => {
  for (const x of 'adefgijk') r.join(x);
  await sees(() => t.s.players.length === 10);
  let g; const opts = { ask: true, onGate: x => { g = x; } }, w = r.join('w', opts);
  await sees(() => g); assert.equal(g.full, true); assert.equal(g.canPlay, true);
  w.client.choose(false); await sees(() => w.v?.queue.pos === 1, 'ไม่ได้ต่อคิว');
  t.unqueue('w'.repeat(20)); w.client.close();
  const p = t.byToken('a'.repeat(20)); p.seat = null; p.stack = 777; g = null;
  const back = r.join('a', opts); await sees(() => g);
  back.client.choose(false); await sees(() => back.v?.me && p.seat != null); assert.equal(p.stack, 777); assert.equal(t.s.players.length, 10);
}));

test('rabbit: เพื่อนกดดูคนเดียว เจ้าห้องไม่เห็น เพื่อนเปิดให้ทุกคนแล้วเห็นตรงกัน', () => quick(async (r, t) => {
  await turnOf(r, 1); t.s.nextAt = null; friendActs(r, 'fold');
  assert.ok(await until(() => t.s.street === 'end' && r.seen.v.rabbit?.can, 3000) < Infinity, 'ไม่มีปุ่ม'); t.s.nextAt = Date.now() + 60000;
  const want = t.runout().slice(t.s.board.length); assert.ok(want.length);
  r.client.do({ t: 'rabbit' });
  assert.ok(await until(() => r.seen.v.rabbit?.cards, 3000) < Infinity, 'เพื่อนไม่เห็นไพ่');
  assert.deepEqual(r.seen.v.rabbit.cards, want); assert.equal(r.seen.host.rabbit.cards, null);
  r.client.do({ t: 'rabbit', all: true });
  assert.ok(await until(() => r.seen.host.rabbit?.cards, 3000) < Infinity, 'เจ้าห้องไม่เห็นไพ่');
  assert.deepEqual(r.seen.host.rabbit.cards, want);
}));

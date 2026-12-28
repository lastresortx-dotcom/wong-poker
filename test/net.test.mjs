import './env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { LINK } from '../js/net.js';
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

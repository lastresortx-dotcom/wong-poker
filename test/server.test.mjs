import './env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { Room, Line, newRoom, okToken } from '../server/room.js';
import { clientFor } from '../server/client.js';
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
      const got = { status: [], all: [] }, C = clientFor('ws://test');
      const c = got.c = new C({ code: 'ABC234', token, name: token[0], onStatus: x => got.status.push(x), onView: v => { got.v = v; got.all.push(v); }, onSay: none, onHistory: h => { got.hist = h; }, onSeason: none, onRecap: none, onChat: none, onFace: none, ...o });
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

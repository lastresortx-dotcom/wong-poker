// ลิงก์แชร์มือ: แปลงไปกลับได้ครบ ไม่มีไพ่ที่ไม่ได้เปิดหลุดไป ลิงก์ที่ถูกแก้ต้องเปิดไม่ได้ และภาพทีละจังหวะจบที่ยอดเดียวกับเกมจริง
import './env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { Table, randomInt } from '../js/engine.js';
import { parseCode } from '../js/net.js';
import { logHand, readHands, splitHands } from '../js/hands.js';
import { decodeHand, encodeHand, frames, fromRoom, handRoute, hide } from '../js/handlink.js';

const NAMES = ['ต้น', 'Bee ', 'น้ำผึ้ง🐝', 'A|b_c-d.e', 'ก'.repeat(16), 'Zoë', '<b>x</b>', 'สมชาย', 'J', 'มะนาว'];

// เล่นมั่วทั้งโต๊ะ เรียก seen ตอนจบแต่ละมือ
function play(cfg, seats, hands, seen) {
  const t = Table.create({ mode: 'cash', sb: 50, stack: 5000, turnSec: 30, ...cfg }), log = {};
  NAMES.slice(0, seats).forEach((x, i) => t.join('t' + i, x));
  t.onHand = x => logHand(log, x, id => 'u' + id);
  t.start(0);
  let now = 0, done = 0, last = 0;
  for (let i = 0; i < 20000 && done < hands; i++) {
    if (t.s.vote) for (const p of t.alive()) t.voteTwice(p.id, true, now);
    const q = t.byId(t.s.turn);
    if (q) {
      const o = t.options(q), r = randomInt(12);
      if (r === 0) t.act(q.id, 'fold', 0, now); else if (r < 4 && o.canRaise) t.act(q.id, 'raise', r === 1 ? o.maxTo : o.minTo, now); else if (r === 4 && o.toCall) now = t.s.deadline ?? now, t.tick(now); else t.act(q.id, o.toCall ? 'call' : 'check', 0, now);
      q.sitOut = false;
    } else { now = Math.max(now, t.s.nextAt ?? now + 1); t.tick(now); }
    if (t.s.street === 'end' && t.s.handNo !== last) {
      last = t.s.handNo; done++;
      if (randomInt(3) === 0) t.showCards('p2', randomInt(2), true, now);
      seen(t, log);
      for (const p of t.s.players) if (p.stack < 500) t.rebuy(p.id);
    }
  }
  assert.equal(done, hands);
}
const same = (h, x) => assert.deepEqual({ ...x, seats: x.seats.map(s => ({ ...s, name: '' })) }, { ...h, seats: h.seats.map(s => ({ ...s, name: '', cards: s.cards?.some(Boolean) ? s.cards : null })) });

test('ลิงก์แชร์มือ: ไปกลับได้ครบทุกแบบโต๊ะ และภาพสุดท้ายตรงกับชิปจริง', () => {
  let most = 0, twice = 0, runs = 0;
  for (const [cfg, seats] of [[{}, 2], [{}, 6], [{ runTwice: true }, 4], [{ bombEvery: 2, straddle: true }, 5], [{ sevenTwo: 5, rakePct: 5 }, 9], [{ sb: 50000, stack: 1e7, runTwice: true }, 10]]) play(cfg, seats, 40, (t, log) => {
    const g = t.historyFor('p1')[0], h = fromRoom(g);
    assert.ok(h);
    assert.equal(h.seats[h.me].name, t.byId('p1').name);
    const text = encodeHand(h), x = decodeHand(text);
    assert.ok(/^[\w.-]+$/.test(text) && /[A-Za-z0-9]$/.test(text), text); // ตัวท้ายเป็นเครื่องหมาย แอปแชตอาจตัดทิ้ง
    most = Math.max(most, text.length);
    same(h, x);
    assert.deepEqual(x.seats.map(s => s.name), h.seats.map(s => s.name));
    // มือเดียวกันจากหน้าวิเคราะห์มือได้ลิงก์เดียวกัน (ต่างได้แค่คนที่เลือกโชว์ไพ่ทีหลัง)
    const own = readHands(splitHands(log.log).up1.list).at(-1), clean = y => ({ ...y, left: undefined, seats: y.seats.map((s, i) => ({ ...s, cards: i === y.me ? s.cards : null })) });
    assert.deepEqual(clean(own), clean({ ...h, left: undefined }));
    const f = frames(x), end = f.at(-1);
    assert.equal(end.kind, 'end');
    assert.equal(end.pot, g.pot);
    assert.deepEqual(end.left, h.seats.map(s => t.byId(g.rows.find(r => r.name === s.name).id).stack));
    assert.deepEqual(end.board, g.board); assert.deepEqual(end.board2, g.board2);
    assert.deepEqual(end.folded, h.seats.map(s => g.rows.find(r => r.name === s.name).folded));
    for (const y of f.slice(0, -1)) assert.equal(y.pot + y.bet.reduce((a, b) => a + b) + y.left.reduce((a, b) => a + b), h.seats.reduce((a, s) => a + s.stack, 0));
    if (!g.bounty) assert.equal(end.won.reduce((a, b) => a + b), g.pot - g.rake);
    if (g.board2) twice++;
    if (f.some(y => y.kind === 'show')) { runs++; assert.ok(f.filter(y => y.kind === 'show').length === 1); }
  });
  console.log(`ลิงก์ยาวสุด ${most} ตัว`);
  assert.ok(twice > 3 && runs > 10 && most < 1500);
});

test('ลิงก์แชร์มือ: ไม่มีไพ่ที่ไม่ได้เปิด และซ่อนชื่อกับไพ่ตัวเองได้', () => {
  play({}, 6, 40, t => {
    const g = t.s.history.at(-1), h = fromRoom(t.historyFor('p1')[0]), out = decodeHand(encodeHand(h)), text = JSON.stringify(out);
    for (const r of g.rows) r.cards.forEach((c, i) => assert.equal(text.includes(`"${c}"`), r.id === 'p1' || r.show || r.pick[i], `${r.name} ${c}`));
    const x = decodeHand(encodeHand(hide(h, { names: true, mine: true })));
    assert.deepEqual(x.seats.map(s => s.name), h.seats.map((s, i) => i === h.me ? s.name : ''));
    assert.equal(x.seats[x.me].cards, null);
    assert.equal(h.seats[h.me].cards.length, 2); // ของเดิมไม่ถูกแก้
    // คนที่ไม่ได้นั่งในมือนั้นแชร์ได้ แต่ไม่มีมุมของใคร
    assert.equal(decodeHand(encodeHand(fromRoom({ ...g, rows: g.rows.map(({ show, pick, ...r }) => ({ ...r, me: false, cards: null })) }))).me, -1);
  });
});

const GOOD = '1.12_50_100_0_0_400_0_1_0.ABCDE.1000_1200_FG-1000_800_HI-1000_1000_.' + encodeHand({ seats: ['a', 'b', 'c'].map(name => ({ name, stack: 0, net: 0 })), board: [], acts: [], me: 0 }).split('.')[4] + '.BsCl100Ac100Bc100Cx-BxCxAb100Bc100Cf';

test('ลิงก์แชร์มือ: ลิงก์ที่พังหรือถูกแก้ให้ผิดรูปแบบเปิดไม่ได้', () => {
  const h = decodeHand(GOOD), edit = (i, x) => { const p = GOOD.split('.'); p[i] = x; return p.join('.'); };
  assert.equal(h.seats[0].name, 'a'); assert.deepEqual(h.seats.map(s => s.pos), ['BTN', 'SB', 'BB']);
  for (const x of ['', '1', 'ABCDEF', GOOD.slice(0, 40), GOOD + '.x', edit(0, '2'), edit(1, '12_50_100'), edit(1, '12_50_0_0_0_400_0_1_0'), edit(1, '12_50_100_0_0_400_0_9_0'), edit(1, '12_50_100_0_0_99999999999999_0_1_0'),
    edit(2, 'ABCD!'), edit(2, 'AACDE'), edit(2, 'FBCDE'), edit(2, 'AB'), edit(2, 'AB0DE'), edit(2, 'ABCDE_ABC'), edit(2, 'ABCDE_FBCDE'), edit(3, '1000_1200_FG'), edit(3, '1000_1200_FG-1000_800_FI-1000_1000_'), edit(3, '1000_1200_F-1000_800_HI-1000_1000_'), edit(3, '-1_2_FG-1000_800_HI-1000_1000_'),
    edit(4, '%%%'), edit(4, ''), edit(5, 'Zz100'), edit(5, 'Dc100'), edit(5, 'Aq100'), edit(5, 'Ax-Ax-Ax-Ax-Ax'), edit(5, 'Ax'.repeat(201)), edit(5, 'Ax'.repeat(3000)), null, undefined]) assert.equal(decodeHand(x), null, x);
  for (let i = 0; i < 3000; i++) { // แก้มั่วทีละตัว: ใช้ไม่ได้ หรือเปิดแล้วต้องเล่นได้จนจบ
    const at = randomInt(GOOD.length), x = decodeHand(GOOD.slice(0, at) + '0Aa9_-.~x'[randomInt(9)] + GOOD.slice(at + randomInt(2)));
    if (x) { const f = frames(x); assert.ok(f.at(-1).kind === 'end' && f.every(y => y.left.every(n => n >= 0) && y.pot >= 0)); }
  }
  // ตัวอักษรที่ใช้ปลอมหน้าตาชื่อถูกตัดออก ชื่อยาวไม่เกิน 16 ตัว
  const odd = decodeHand(encodeHand({ ...h, seats: h.seats.map((s, i) => ({ ...s, name: ['\u202Eabc\u200B', 'x'.repeat(40), '\u0007ok'][i] })) }));
  assert.deepEqual(odd.seats.map(s => s.name), ['abc', 'x'.repeat(16), 'ok']);
});

test('ลิงก์แชร์มือ: แยกจากลิงก์ห้องได้', () => {
  assert.equal(handRoute('#h=' + GOOD), GOOD); assert.equal(handRoute('#h='), '');
  assert.equal(handRoute('#ABCDEF'), null); assert.equal(handRoute(''), null); assert.equal(handRoute('#live'), null);
  assert.equal(parseCode('#ABCDEF'), 'ABCDEF');
  // เจ้าห้องเปิดเว็บรุ่นเก่าอยู่ ข้อมูลมือไม่ครบ: ไม่มีปุ่มแชร์
  assert.equal(fromRoom({ no: 1, bb: 100, board: [], acts: [], rows: [{ id: 'p1', name: 'a', net: 1 }, { id: 'p2', name: 'b', net: -1 }] }), null);
});

test('ลิงก์แชร์มือ: จังหวะเปิดไพ่ถูก', () => {
  const f = frames(decodeHand(GOOD));
  assert.deepEqual(f.map(x => x.kind), ['deal', 'act', 'act', 'act', 'street', 'act', 'act', 'act', 'act', 'act', 'show', 'street', 'street', 'end']);
  assert.deepEqual(f.map(x => x.open), [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 2]);
  assert.deepEqual(f.map(x => x.board.length), [0, 0, 0, 0, 3, 3, 3, 3, 3, 3, 3, 4, 5, 5]);
});

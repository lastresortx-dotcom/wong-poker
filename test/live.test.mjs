// งาน onsite: ยอดเงิน ชิปขาดเกิน รางวัล นาฬิกา และการย้อนรายการ
import './env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { okQr, MAX_QR, fold, clockAt, cashTotals, tourTotals, roster, memberOf, lateClosed, canUndo, cleanCfg, splitPool, suggestPay, payFor, pctOk, seating, drawSeats, lateSeats, buildLevels, cleanLevels, fromPreset, MAX_ITM } from '../js/live.js';

let n = 0;
const op = (t, more = {}, at = 0) => ({ id: 'o' + ++n, at, by: 'A', dev: 'pc', t, ...more });
const add = (...ids) => ids.map(p => op('add', { p, name: p }));
const buy = (p, baht = 500, chips = 1000) => op('buy', { p, baht, chips });
const cash = (...ops) => { const s = fold('cash', [op('new', { set: { baht: 500, chips: 1000 } }), ...ops.flat()]); return { s, t: cashTotals(s) }; };
const tour = (set, ...ops) => { const s = fold('tour', [op('new', { set }), ...ops.flat()]); return { s, t: tourTotals(s) }; };
const who = (t, p) => t.players.find(x => x.id === p);

test('onsite cash: ชิปขาด คิดเป็นเงิน และเงินที่เหลือในกองตรงกัน', () => {
  const { t } = cash(add('a', 'b'), Array.from({ length: 7 }, () => buy('a')), Array.from({ length: 3 }, () => buy('b')), op('out', { p: 'a', chips: 9000 }), op('out', { p: 'b', chips: 800 }));
  assert.deepEqual([t.sold, t.counted, t.left, t.leftBaht, t.counting, t.keep], [10000, 9800, 200, 100, false, 100]);
  assert.deepEqual([who(t, 'a').net, who(t, 'b').net, who(t, 'a').settle, who(t, 'b').settle], [1000, -1100, 1000, -1100]);
});

test('onsite cash: rake ไม่ถูกฟ้องว่าชิปหาย ชิปเกินติดลบ และยังนับไม่ครบ', () => {
  const base = [add('a', 'b'), buy('a'), buy('b')];
  assert.equal(cash(...base, op('rake', { baht: 60 }), op('rake', { baht: 40 }), op('out', { p: 'a', chips: 1800 }), op('out', { p: 'b', chips: 0 })).t.left, 0);
  const over = cash(...base, op('out', { p: 'a', chips: 1500 }), op('out', { p: 'b', chips: 600 })).t;
  assert.deepEqual([over.left, over.leftBaht], [-100, -50]);
  const half = cash(...base, op('out', { p: 'a', chips: 1500 })).t;
  assert.deepEqual([half.counting, half.playing, half.left], [true, 1, 500]);
});

test('onsite cash: จ่ายเงินแล้วไม่ต้องจ่ายซ้ำ ซื้อไม่เต็ม และกลับมาซื้อใหม่หลังคืนชิป', () => {
  const { t } = cash(add('a'), buy('a'), op('pay', { p: 'a', baht: 500 }), buy('a', 300, 600), op('out', { p: 'a', chips: 400 }), buy('a'), op('out', { p: 'a', chips: 1700 }));
  const a = who(t, 'a');
  assert.deepEqual([a.cost, a.due, a.back, a.net, a.settle, a.buys, a.playing], [1300, 800, 1050, -250, 250, 3, false]);
  assert.equal(t.left, 500);
});

test('onsite tournament: ตัวอย่าง 14 buy หัก rake 800 บาท ที่ 1 ซื้อ 2 buy', () => {
  const ids = [...'abcdefghijkl'], start = [add(...ids), ids.map(p => buy(p, 500, 20000)), buy('a', 500, 20000), buy('b', 500, 20000)];
  const { t } = tour({ rakeMode: 'baht', rakeBaht: 800 }, ...start, [...ids].reverse().slice(0, 11).map(p => op('bust', { p })));
  assert.deepEqual([t.n, t.buys, t.gross, t.rake, t.pool, t.prizes], [12, 14, 7000, 800, 6200, [3100, 1860, 1240]]);
  assert.deepEqual(['a', 'b', 'c', 'l'].map(p => [who(t, p).place, who(t, p).settle, who(t, p).net]), [[1, 2100, 2100], [2, 860, 860], [3, 740, 740], [12, -500, -500]]);
  assert.equal(t.players.reduce((a, p) => a + p.settle, 0), -800); // เงินที่เหลือในกองคือ rake
  assert.equal(tour({ rakeMode: 'pct', rakePct: 7.5 }, ...start).t.rake, 525);
  assert.equal(tour({ rakeMode: 'baht', rakeBaht: 99999 }, ...start).t.pool, 0);
});

test('onsite tournament: ซื้อใหม่หลังตกรอบ อันดับเลื่อนตาม และย้อนรายการได้', () => {
  const log = [op('new', { set: {} }), ...add('a', 'b', 'c'), buy('a'), buy('b'), buy('c')], out = op('bust', { p: 'a' }), back = buy('a');
  const see = (...more) => tourTotals(fold('tour', [...log, ...more])), at = (t, p) => who(t, p).place;
  assert.deepEqual([at(see(out), 'a'), see(out).alive], [3, 2]);
  assert.deepEqual([at(see(out, back), 'a'), see(out, back).alive], [null, 3]);
  const t = see(out, back, op('bust', { p: 'b' }), op('bust', { p: 'a' }));
  assert.deepEqual([at(t, 'c'), at(t, 'a'), at(t, 'b'), t.over], [1, 2, 3, true]);
  const undone = see(out, op('undo', { x: out.id }));
  assert.deepEqual([at(undone, 'a'), undone.alive], [null, 3]);
  const s = fold('tour', log);
  assert.equal(canUndo(s, log[1]), false); // ต้องย้อนการซื้อก่อนถึงจะเอาคนออกได้
  assert.equal(canUndo(s, log[4]), true);
  assert.equal(canUndo(s, log[0]), false);
});

test('onsite คิว: เรียงตามเวลาต่อ ไม่นับเป็นคนแข่ง ซื้อเข้าแล้วพ้นคิว และย้อนกลับได้ลำดับเดิม', () => {
  const log = [op('new', { set: { seats: 2 } }), ...add('a', 'b', 'c', 'd'), buy('a'), buy('b')], wait = p => op('wait', { p }), see = (...more) => tourTotals(fold('tour', [...log, ...more])), line = t => t.queue.map(p => p.id).join('');
  const c = wait('c'), d = wait('d'), out = op('bust', { p: 'a' }), inn = buy('c');
  assert.deepEqual([line(see(c, d)), see(c, d).n, see(c, d).gross, see(c, d).free], ['cd', 2, 1000, 0]);
  assert.deepEqual([line(see(c, d, c)), line(see(wait('a')))], ['cd', '']); // ต่อซ้ำหรือยังนั่งอยู่ไม่มีผล
  assert.deepEqual([see(c, d, out).free, line(see(c, d, out, inn)), see(c, d, out, inn).free, see(c, d, out, inn).n], [1, 'd', 0, 3]);
  assert.equal(line(see(c, d, out, inn, op('undo', { x: inn.id }))), 'cd');
  assert.deepEqual([line(see(c, d, out, wait('a'))), who(see(c, d, out, wait('a')), 'a').place], ['cda', 2]); // คนตกรอบต่อคิวกลับมาได้ อันดับเดิมยังอยู่
  const gone = op('leave', { p: 'c' }), s = fold('tour', [...log, c, d, gone]);
  assert.deepEqual([line(tourTotals(s)), s.players.some(p => p.id === 'c'), canUndo(s, gone), canUndo(s, c)], ['d', false, true, true]);
  assert.equal(line(see(c, d, gone, op('undo', { x: gone.id }))), 'cd');
  assert.equal(canUndo(fold('tour', [...log, c, gone, op('add', { p: 'c2', name: 'c' })]), gone), false); // ใส่ชื่อเดิมใหม่แล้ว ย้อนจะได้ชื่อซ้ำ
  assert.equal(who(see(c, out, wait('a'), op('leave', { p: 'a' })), 'a').wait, 0);
  assert.equal(tour({}, add('a'), buy('a')).t.free, null);
});

test('onsite รายชื่อสมัคร: มาก่อนได้ก่อน เกินเป็นสำรอง ถอนแล้วเลื่อนขึ้น ซื้อแล้วได้ที่แน่นอน และคนเดิมไม่ซ้ำ', () => {
  const sign = (name, at) => ({ pid: 'u' + name, name, at }), names = x => x.list.map(p => p.name + (p.spare || '')).join(' ');
  const see = (signs, ...ops) => roster(fold('tour', [op('new', { set: { max: 3, join: true } }), ...ops]), signs);
  const l = [sign('A', 10), sign('B', 20), sign('C', 30), sign('D', 40), sign('E', 50)];
  assert.deepEqual([names(see(l)), see(l).n, see(l).full, see(l).spares], ['A B C D1 E2', 5, true, 2]);
  assert.equal(names(see(l.filter(x => x.name !== 'B'))), 'A C D E1');
  const guest = op('add', { p: 'g', name: 'Guest' }, 25);
  assert.equal(names(see(l, guest)), 'A B Guest C1 D2 E3'); // คนไม่มีบัญชีที่เจ้าของงานใส่ให้ นับลำดับด้วยกัน
  const e = op('add', { p: 'e', name: 'E', u: 'uE' }, 90);
  assert.equal(names(see(l, e, buy('e'))), 'E A B C1 D2');
  assert.deepEqual(see(l, e, op('name', { p: 'e', name: 'Eve' })).list.map(p => [p.name, p.id, p.no]).at(-1), ['Eve', 'e', 5]); // เปลี่ยนชื่อแล้วยังเป็นคนเดิม ลำดับตามเวลาที่สมัคร
  assert.equal(names(see(l.slice(0, 4), e)), 'A B C D1'); // สมัครเองแล้วถอน ไม่ค้างในรายชื่อ
  assert.deepEqual([names(see(null, e)), names(see(l.slice(0, 4), e, buy('e')))], ['E', 'E A B C1 D2']); // ยังไม่รู้รายชื่อ หรือซื้อไปแล้ว ห้ามหาย
  assert.equal(names(see([sign('guest', 5)], guest)), 'Guest');
  assert.deepEqual([cleanCfg('tour', {}).join, cleanCfg('cash', { max: -4, note: ' a\r\n\n\n\nb ' }).max, cleanCfg('cash', { note: ' a\r\n\n\n\nb ' }).note, cleanCfg('tour', { note: 'x'.repeat(900) }).note.length], [false, 0, 'a\n\nb', 500]);
});

test('onsite early bird: ชิปแถมนับครั้งเดียวเมื่อซื้อเข้า ย้อนกลับได้ และเงินไม่เปลี่ยน', () => {
  const log = [op('new', { set: { stack: 1000, birdStack: 200 } }), ...add('a', 'b'), op('bird', { p: 'a' })], see = (...more) => tourTotals(fold('tour', [...log, ...more]));
  assert.deepEqual([see().chips, see(buy('a'), buy('b')).chips, see(buy('a'), op('bust', { p: 'a' }), buy('a')).chips], [0, 2200, 2200]);
  assert.deepEqual([see(buy('a')).gross, see(buy('a')).avg, who(see(), 'a').bird, who(see(), 'b').bird], [500, 1200, true, false]);
  const s = fold('tour', log);
  assert.deepEqual([canUndo(s, log[3]), canUndo(s, log[1]), who(see(op('undo', { x: log[3].id })), 'a').bird], [true, false, false]);
});

test('onsite โอนก่อนได้ early bird: จ่ายครบ ได้ที่แน่นอน ชิปแถมครั้งเดียว ซื้อหน้างานไม่ได้ และเอานกออกได้', () => {
  const log = [op('new', { set: { stack: 1000, birdStack: 200, max: 1 } }), ...add('a', 'b')], pre = op('buy', { p: 'b', baht: 500, chips: 1000, pre: true }), see = (...more) => { const s = fold('tour', [...log, ...more]); return { s, t: tourTotals(s), r: roster(s, null) }; };
  const x = see(pre, buy('a')), b = who(x.t, 'b'), a = who(x.t, 'a');
  assert.deepEqual([b.paid, b.due, b.bird, b.pre, a.due, a.bird, a.pre, x.t.chips, x.t.pool], [500, 0, true, true, 500, false, false, 2200, 1000]);
  assert.deepEqual(see(pre).r.list.map(p => [p.id, p.spare]), [['b', 0], ['a', 1]]); // คนโอนแล้วได้ที่ก่อนคนที่ยังไม่จ่าย
  assert.deepEqual([who(see(pre, op('undo', { x: pre.id })).t, 'b')].map(p => [p.paid, p.buys, p.bird]), [[0, 0, false]]);
  const off = op('bird', { p: 'b', v: false });
  assert.deepEqual([who(see(pre, off).t, 'b').bird, who(see(pre, off).t, 'b').paid, who(see(pre, off, op('bird', { p: 'b', v: true })).t, 'b').bird], [false, 500, true]);
});

test('onsite สุ่มที่นั่ง: โต๊ะต่างกันไม่เกิน 1 ไม่ซ้ำที่ ไม่เกินจำนวน และเกินที่คนซื้อแล้วได้ก่อน', () => {
  for (let i = 1; i <= 40; i++) for (const [tables, per] of [[1, 9], [2, 9], [3, 8], [4, 10]]) {
    const v = Object.values(drawSeats(Array.from({ length: i }, (_, k) => ({ id: 'p' + k, bought: k % 3 === 0 })), tables, per)), size = Array(tables).fill(0);
    for (const [t, k] of v) { size[t - 1]++; assert.ok(t >= 1 && t <= tables && k >= 1 && k <= per); }
    assert.deepEqual([v.length, new Set(v.map(String)).size, Math.max(...size) - Math.min(...size) <= 1], [Math.min(i, tables * per), v.length, true]);
  }
  const l = Array.from({ length: 12 }, (_, k) => ({ id: 'p' + k, bought: k > 5 })), got = drawSeats(l, 1, 9);
  assert.ok(l.slice(6).every(x => got[x.id]));
  const seen = new Set(); for (let i = 0; i < 300; i++) seen.add(String(drawSeats([{ id: 'a' }], 2, 5).a)); assert.equal(seen.size, 10); // ทุกที่มีโอกาสโดน
});

test('onsite ที่นั่ง: คนมาทีหลังได้ที่เอง ตกรอบแล้วที่ว่าง ลดโต๊ะแล้วได้ที่ใหม่ คนถอนชื่อไม่ค้างที่', () => {
  const sign = (name, at) => ({ pid: 'u' + name, name, at }), map = m => m.tables.map(t => t.seats.map(x => x?.name || '-').join('')).join(' ');
  const see = (signs, ...ops) => { const s = fold('tour', ops), r = roster(s, signs); return { s, r, m: seating(s, r) }; };
  const set = { tables: 2, per: 3 }, start = [op('new', { set }), ...add('A', 'B', 'C'), buy('A'), buy('B')], draw = op('draw', { who: 'all', v: { A: [1, 1], B: [2, 2], C: [1, 3], x: [9, 9] } });
  assert.deepEqual([see(null, ...start).m, see(null, ...start).s.cfg.seats, map(see(null, ...start, draw).m)], [null, 6, 'A-C -B-']);
  const late = see([sign('D', 9)], ...start, draw), [got] = lateSeats(late.m);
  assert.deepEqual([late.m.need.map(x => x.name), got.v[0], [1, 3].includes(got.v[1])], [['D'], 2, true]); // โต๊ะที่คนน้อยกว่า และไม่ทับใคร
  assert.equal(map(see(null, ...start, op('draw', { who: 'in', v: { A: [1, 1], B: [2, 2], C: [1, 3] } })).m), 'A-- -B-'); // สุ่มเฉพาะคนที่ซื้อแล้ว
  const out = op('bust', { p: 'A' });
  assert.equal(map(see(null, ...start, draw, out).m), '--C -B-');
  assert.equal(map(see(null, ...start, draw, out, op('undo', { x: out.id })).m), 'A-C -B-');
  assert.deepEqual(see(null, ...start, draw, out, buy('A')).m.need.map(x => x.name), ['A']); // ซื้อใหม่ต้องได้ที่ใหม่
  const one = see(null, ...start, draw, op('cfg', { set: { tables: 1 } }));
  assert.deepEqual([map(one.m), one.m.need.map(x => x.name), lateSeats(one.m)[0].v], ['A-C', ['B'], [1, 2]]);
  const u = op('add', { p: 'W', name: 'W', u: 'uW' }), w = [...start, u, draw, op('seat', { p: 'W', v: [2, 1], auto: true })];
  assert.deepEqual([map(see([sign('W', 1)], ...w).m), map(see([], ...w).m), map(see([], ...w, op('seat', { p: 'C', v: [2, 1], auto: false })).m)], ['A-C WB-', 'A-C -B-', 'A-- CB-']);
  const s = see(null, ...w).s;
  assert.deepEqual([canUndo(s, w.at(-1)), canUndo(s, u), canUndo(s, draw)], [false, true, true]);
});

test('onsite ที่นั่ง: จับให้เองไม่ไล่คนที่แข่งอยู่ ไม่ย้ายคนที่มีที่แล้ว และเต็มแล้วคนซื้อเข้าได้ที่ของคนที่ยังไม่จ่าย', () => {
  const log = [op('new', { set: { tables: 1, per: 2 } }), ...add('A', 'B', 'C'), buy('A'), op('draw', { who: 'all', v: { A: [1, 1], B: [1, 2] } })], at = (...ops) => fold('tour', [...log, ...ops]).players.map(p => p.seat ? p.seat[1] : 0).join('');
  const auto = (p, k) => op('seat', { p, v: [1, k], auto: true }), move = (p, k) => op('seat', { p, v: [1, k] });
  assert.deepEqual([at(auto('C', 1)), at(auto('C', 2)), at(auto('A', 2)), at(move('A', 2)), at(move('A', 7)), at(move('B', 1))], ['120', '102', '120', '200', '120', '010']);
  const s = fold('tour', [...log, buy('C')]), m = seating(s, roster(s, null));
  assert.deepEqual(lateSeats(m).map(o => [o.x.id, o.v]), [['C', [1, 2]]]);
  const f = fold('tour', [...log, buy('B'), buy('C')]);
  assert.deepEqual(lateSeats(seating(f, roster(f, null))), []);
});

test('onsite ปิดรับ: รับถึงพักเบรกหลัง level ที่ตั้ง แล้วปิดตอนขึ้น level ถัดไป', () => {
  const levels = [{ s: 1, b: 2, a: 0, m: 10 }, { r: true, m: 5 }, { s: 2, b: 4, a: 0, m: 10 }], at = (min, lateLv) => lateClosed(fold('tour', [op('new', { set: { levels, lateLv } }), op('clk', { do: 'go' }, 1e12)]), 1e12 + min * 60000);
  assert.deepEqual([at(5, 1), at(12, 1), at(16, 1), at(16, 2), at(16, 0)], [false, false, true, false, false]);
});

test('onsite tournament: % แนะนำรวมได้ 100 ทุกจำนวนคน และแบ่งกองครบทุกบาท', () => {
  for (let i = 1; i <= MAX_ITM; i++) assert.ok(pctOk(payFor(i)) && payFor(i).length === i);
  let last = 0;
  for (let i = 1; i <= 120; i++) { const p = suggestPay(i); assert.ok(pctOk(p) && p.length >= last && p.length <= Math.max(1, i)); last = p.length; }
  for (const pool of [0, 1, 999, 6200, 12345.5]) for (const step of [1, 10, 100, 500]) for (let i = 1; i <= 30; i++) {
    const l = splitPool(pool, suggestPay(i), i, step);
    assert.equal(Math.round(l.reduce((a, x) => a + x, 0) * 100), pool * 100);
    assert.ok(l.every((x, k) => x >= 0 && (!k || x <= l[k - 1])));
  }
  assert.deepEqual(splitPool(1000, [50, 30, 20], 2, 1), [625, 375]); // คนน้อยกว่าที่ตั้งไว้ แบ่งใหม่ตามสัดส่วน
  assert.deepEqual([cleanCfg('tour', { payMode: 'own', pct: [60, 30] }).payMode, cleanCfg('tour', { payMode: 'own', pct: [60, 40] }).pct], ['auto', [60, 40]]);
});

test('onsite นาฬิกา: เดินข้าม level เอง หยุด เพิ่มเวลา ข้าม และแก้ตารางระหว่างเล่น', () => {
  const levels = [{ s: 1, b: 2, a: 0, m: 10 }, { r: true, m: 5 }, { s: 2, b: 4, a: 4, m: 10 }], M = 60000, T = 1e12, c = (...ops) => now => clockAt(fold('tour', [op('new', { set: { levels } }), ...ops]), T + now * M);
  const clk = (what, at, v) => op('clk', { do: what, ...(v != null && { v }) }, T + at * M);
  assert.deepEqual([c()(99).left, c()(99).on, c()(99).begun], [10 * M, false, false]);
  const go = c(clk('go', 0));
  assert.deepEqual([go(3).left, go(3).breakIn, go(3).no], [7 * M, 7 * M, 1]);
  assert.deepEqual([go(12).rest, go(12).left, go(12).next.s, go(12).no], [true, 3 * M, 2, 1]);
  assert.deepEqual([go(16).no, go(16).blind.a, go(16).last, go(16).breakIn], [2, 4, true, null]);
  assert.deepEqual([go(500).i, go(500).left], [2, 0]);
  const stop = c(clk('go', 0), clk('stop', 4));
  assert.deepEqual([stop(100).left, stop(100).on], [6 * M, false]);
  assert.equal(c(clk('go', 0), clk('stop', 4), clk('go', 50))(51).left, 5 * M);
  assert.equal(c(clk('go', 0), clk('time', 2, 2 * M))(2).left, 10 * M);
  assert.equal(c(clk('go', 0), clk('time', 9.5, -M))(9.5).left, 1000);
  assert.deepEqual([c(clk('go', 0), clk('jump', 1, 2))(2).no, c(clk('go', 0), clk('jump', 1, 2))(2).left], [2, 9 * M]);
  const more = c(clk('go', 0), op('cfg', { set: { levels: [...levels, { s: 5, b: 10, a: 0, m: 20 }] } }, T + 3 * M));
  assert.deepEqual([more(3).left, more(26).no, more(26).left], [7 * M, 3, 19 * M]);
});

test('onsite รูปบนจอ TV: คนสมัครเองดูจากบัญชี คนที่พิมพ์ชื่อให้ดูจากชื่อ', () => {
  const l = [{ id: 'p1', key: 'บีม', face: 'x' }, { id: 'p2', key: 'max' }];
  assert.equal(memberOf({ name: 'บีม', u: null }, l).id, 'p1');
  assert.equal(memberOf({ name: 'MAX', u: null }, l).id, 'p2');
  assert.equal(memberOf({ name: 'ชื่อเก่า', u: 'p2' }, l).id, 'p2'); // เปลี่ยนชื่อหลังสมัคร
  assert.equal(memberOf({ name: 'บีม', u: 'p2' }, l).id, 'p2');
  assert.deepEqual([memberOf({ name: 'แขก', u: null }, l), memberOf({ name: 'บีม', u: null }, null)], [undefined, undefined]);
});

test('onsite QR โอนเงิน: ใส่ตอนเปิดงาน เปลี่ยน ลบ และไม่รับรูปแปลกๆ', () => {
  const see = (...log) => fold('tour', log).qr, start = op('new', { set: { name: 'x' }, qr: 'abc12345' });
  assert.deepEqual([see(op('new', { set: {} })), see(start), see(start, op('qr', { v: 'new1' })), see(start, op('qr', { v: '' }))], ['', 'abc12345', 'new1', '']);
  assert.equal(see(start, op('cfg', { set: { max: 9 } })), 'abc12345'); // แก้ค่าอื่นรูปไม่หาย
  assert.deepEqual([see(op('new', { set: {}, qr: { a: 1 } })), see(start, op('qr', { v: '<b>' })), see(start, op('qr'))], ['', '', '']);
  const o = op('qr', { v: 'new1' }); assert.ok(!canUndo(fold('tour', [start, o]), o)); // รูปเก่าไม่อยู่แล้ว ย้อนไม่ได้
  const J = 'data:image/jpeg;base64,';
  assert.deepEqual([J + '/9j/4AA=', J, J + 'A"onerror=x', 'https://x.test/a.jpg', 'data:image/svg+xml;base64,AAAA', J + 'A'.repeat(MAX_QR), null].map(okQr), [true, false, false, false, false, false, false]);
});

test('onsite ตาราง blind: ลงตัวกับชิป ไม่ลดลง มีพัก และใช้ preset จากห้องออนไลน์ได้', () => {
  for (const speed of ['turbo', 'normal', 'deep', 'mtt']) for (const sb of [5, 10, 25, 50, 100, 500]) {
    const l = buildLevels({ speed, sb }), p = l.filter(x => !x.r);
    assert.ok(p.every((x, i) => x.b === x.s * 2 && x.s % (sb % 100 ? sb : sb / 2) === 0 && (!i || x.s > p[i - 1].s)) && p.length > 8 && l.some(x => x.r) && !l.at(-1).r);
    assert.deepEqual(cleanLevels(l), l);
  }
  assert.deepEqual(fromPreset({ levels: [10, 20], antes: [0, 5], anteFrom: 2, anteBy: 'all', levelMin: 8, bb: 20 }), [{ s: 10, b: 20, a: 0, m: 8 }, { s: 20, b: 40, a: 5, m: 8 }]);
  assert.ok(cleanLevels('x').length > 5);
});

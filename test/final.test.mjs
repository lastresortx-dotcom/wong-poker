// Season, Grand Final และ Hall of Fame
import './env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { Table, cleanConfig, monthAt, monthSpan, FINAL } from '../js/engine.js';
import { standings, seedsOf, finalsOf, reigning, cabinet, finalNight, finalists, finalMonth, finalMeet, isFinalMeet, feeNote, feeOf, moveMonth, byPoints } from '../js/final.js';
import { totals, season } from '../js/rank.js';
import { newGame, gameDoc } from '../js/stats.js';
import { Room, newRoom } from '../server/room.js';
import { isAdmin } from '../server/cloud.js';
import { until } from './line.mjs';

const thai = (y, m, d, hour = 21) => Date.UTC(y, m - 1, d, hour - 7), IDS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
// order = ใครจบอันดับไหน
const tour = (at, order, more) => ({ at, mode: 'tournament', done: true, entries: order.length, prizes: false, bounty: 'off', ...more, players: Object.fromEntries(order.map((pid, i) => [pid, { name: pid.toUpperCase(), place: i + 1, pts: order.length - i + Math.max(0, 3 - i), kos: 0, ko: {} }])) });
const final = (month, at, order, more) => tour(at, order, { final: month, ...more });

test('Season: เดือนนับตามเวลาไทย ไม่ขึ้นกับเวลาของเครื่อง', () => {
  assert.equal(monthAt(thai(2027, 2, 1, 0)), '2027-02'); assert.equal(monthAt(thai(2027, 2, 1, 0) - 1), '2027-01');
  assert.deepEqual(monthSpan('2026-12'), { from: thai(2026, 12, 1, 0), to: thai(2027, 1, 1, 0) });
  assert.deepEqual([moveMonth('2027-01', -1), moveMonth('2026-12', 1)], ['2026-12', '2027-01']);
  const early = tour(thai(2027, 1, 1, 2), IDS), late = tour(thai(2027, 1, 31, 23), IDS), next = tour(thai(2027, 2, 1, 1), IDS);
  assert.equal(standings([early, late, next], '2027-01')[0].n, 2); // ตีสองของวันที่ 1 อยู่ในเดือนใหม่
});
test('Season: นับ 5 ทัวร์ที่ดีที่สุด ทัวร์เล็กและ Grand Final ไม่ให้คะแนน เท่ากันหมดคนเล่นน้อยกว่าอยู่บน', () => {
  const games = Array.from({ length: 7 }, (_, i) => tour(thai(2027, 1, i + 1), IDS));
  const [top] = standings(games, '2027-01');
  assert.deepEqual([top.name, top.pts, top.best, top.n], ['A', 60, [12, 12, 12, 12, 12], 7]);
  assert.equal(standings([...games, final('2026-12', thai(2027, 1, 3), IDS), tour(thai(2027, 1, 9), ['h', 'g'])], '2027-01')[0].pts, 60);
  assert.deepEqual([totals([final('2026-12', 1, IDS)])[0].pts, season([final('2026-12', 1, IDS)])], [0, {}]);
  const tie = standings([tour(thai(2027, 1, 1), ['x', 'y', 'p', 'q', 'r', 's']), tour(thai(2027, 1, 2), ['x', 'y', 'p', 'q', 'z', 'r'])], '2027-01').filter(x => x.pts === 1 || x.name === 'R');
  assert.deepEqual(tie.map(x => x.name), ['R', 'S', 'Z']);
  const seeds = seedsOf([tour(thai(2027, 1, 1), 'abcdefghijkl'.split(''))], '2027-01');
  assert.equal(Object.keys(seeds).length, FINAL.pool); assert.deepEqual(Object.values(seeds).map(s => s.n), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
});
test('Season: แชมป์มาจาก Grand Final ห้องแรกที่จบ และครองมงกุฎจนชิงครั้งใหม่', () => {
  const jan = tour(thai(2027, 1, 5), IDS), dec = tour(thai(2026, 12, 20), ['h', ...IDS.slice(0, 7)]), f = final('2027-01', thai(2027, 2, 7), ['c', 'a', 'b', 'd', 'e', 'f']);
  const again = final('2027-01', thai(2027, 2, 8), ['a', 'c', 'b', 'd', 'e', 'f']), broken = final('2027-01', thai(2027, 2, 6), ['f', 'e'], { done: false });
  assert.deepEqual(finalsOf([again, f, broken, jan]).map(x => [x.month, x.podium[0].pid]), [['2027-01', 'c']]);
  assert.deepEqual(reigning([dec, jan], thai(2027, 1, 20)), ['h']);
  assert.deepEqual(reigning([dec, jan], thai(2027, 2, 3)), ['h']); // ยังไม่ได้ชิง
  assert.deepEqual(reigning([dec, jan, f], thai(2027, 2, 9)), ['c']); assert.deepEqual(reigning([f], thai(2027, 3, 3)), ['c']);
  assert.deepEqual(reigning([f], thai(2027, 4, 3)), []); // สองเดือนไม่มีชิงเลย
  const all = [...finalsOf([f]), byPoints([dec], '2026-12')];
  assert.deepEqual(cabinet(all, 'a'), { 1: [], 2: ['2027-01', '2026-12'], 3: [], finals: 1 }); assert.deepEqual(cabinet(all, 'zz').finals, 0);
});
test('Grand Final: คืนวันอาทิตย์แรกของเดือนถัดไป ค่าเข้า และคนถัดไปแทนคนไม่มา', () => {
  for (const [m, d] of [['2027-01', thai(2027, 2, 7, 20)], ['2027-02', thai(2027, 3, 7, 20)], ['2027-07', thai(2027, 8, 1, 20)], ['2027-12', thai(2028, 1, 2, 20)]]) assert.equal(finalNight(m), d, m);
  assert.deepEqual([feeOf(feeNote(300)), feeOf(feeNote(0)), feeOf(undefined), feeOf('มาเร็วๆ')], [300, 0, 0, 0]);
  assert.ok(isFinalMeet(finalMeet('2027-01')) && /^[a-z0-9]{16}$/.test(finalMeet('2027-01')));
  const rows = IDS.map(pid => ({ pid })), r = finalists(rows, { b: { v: 'no' }, h: { v: 'no' }, a: { v: 'yes' } });
  assert.deepEqual([r.in.map(x => x.pid).join(''), r.out.map(x => x.pid).join('')], ['acdefg', 'b']);
  assert.equal(finalMonth([], thai(2027, 1, 20)), '2027-01'); assert.equal(finalMonth([], thai(2027, 2, 3)), '2027-01');
  assert.equal(finalMonth([{ month: '2027-01' }], thai(2027, 2, 8)), '2027-02'); assert.equal(finalMonth([], thai(2027, 2, 25)), '2027-02');
});

const CFG = { mode: 'tournament', sb: 50, buyIn: 300, final: '2027-01' }, OPEN = thai(2027, 2, 7);
test('Grand Final: ไม่มี rebuy, add-on, เข้าสาย, rake และแก้กติกากลับมาไม่ได้', () => {
  const bad = { rebuyMax: 3, addonAt: 2, lateUntil: 5, earlyPct: 50, feePct: 5, tix: 2, bountyMode: 'pko', bounty: 50, split: true, stack: 99999 };
  const c = cleanConfig({ ...CFG, ...bad });
  assert.deepEqual([c.final, c.stack, c.rebuyMax, c.addonAt, c.lateUntil, c.earlyPct, c.feePct, c.tix, c.bountyMode, c.split, c.buyIn], ['2027-01', 10000, 0, 0, 0, 0, 0, 0, 'off', false, 300]);
  for (const x of ['2027-13', '27-01', 5, null, {}]) assert.ok(!('final' in cleanConfig({ ...CFG, final: x })));
  const t = Table.create(CFG); t.setRules({ ...bad, final: '', buyIn: 500 });
  assert.deepEqual([t.s.cfg.final, t.s.cfg.rebuyMax, t.s.cfg.buyIn], ['2027-01', 0, 500]);
  const plain = Table.create({ ...CFG, final: '' }); plain.setRules({ final: '2027-01' }); assert.ok(!plain.s.cfg.final);
});
test('Grand Final: 6 อันดับดีสุดในห้องได้เล่น ชิปตามคะแนน คนนอกรายชื่อนั่งไม่ได้', () => {
  const t = Table.create(CFG), seed = Object.fromEntries(IDS.map((x, i) => [x, { n: i + 1, pts: 58 - i }]));
  t.join('a', 'A'); assert.equal(t.s.players.length, 0); // ยังไม่รู้อันดับ
  t.seedOf = k => seed[k];
  for (const x of ['h', 'guest', 'g', 'e', 'd', 'f', 'b', 'a']) t.join(x, x);
  assert.equal(t.byToken('guest'), undefined); assert.equal(t.sit('guest', 'guest', 0), false); assert.equal(t.enqueue('guest', 'guest', 0), false);
  assert.equal(t.start(thai(2027, 1, 31)), false); // เดือนยังไม่จบ
  assert.equal(t.start(OPEN), true);
  assert.deepEqual(t.s.players.map(p => p.token).sort().join(''), 'abdefg'); // c ไม่มา h อันดับต่ำสุด
  for (const p of t.s.players) { const { n, pts } = seed[p.token]; assert.deepEqual([p.seed, p.bought], [n, 10000 + pts * 50]); }
  const sum = () => t.s.players.reduce((a, p) => a + p.stack + p.total, 0), all = t.s.players.reduce((a, p) => a + p.bought, 0);
  assert.equal(sum(), all);
  assert.deepEqual([t.money().pool, t.money().prizes], [1800, [1080, 540, 180]]);
  let now = OPEN;
  for (let k = 0; t.s.phase === 'playing'; k++) {
    assert.ok(k < 20000); now += 1000;
    const p = t.byId(t.s.turn); if (p) { const o = t.options(p); if (o.canRaise) t.act(p.id, 'raise', o.maxTo, now); else t.act(p.id, o.toCall ? 'call' : 'check', 0, now); }
    for (const q of t.s.players) assert.equal(t.canReenter(q), false);
    t.tick(now);
  }
  const accounts = Object.fromEntries(IDS.map(x => [x, { pid: x, name: x }])), doc = gameDoc(newGame('g', OPEN), t, { room: 'R', host: 'h', done: true, now, accounts });
  assert.equal(doc.final, '2027-01'); assert.equal(doc.entries, 6);
  const [f] = finalsOf([doc]), win = t.s.players.find(p => p.place === 1);
  assert.deepEqual([f.podium[0].pid, f.podium[0].seed, f.podium.length], [win.token, win.seed, 6]);
  t.reset();
  assert.ok(!t.s.cfg.final && t.s.players.every(p => p.stack === 10000 && !p.seed)); // รอบต่อไปเป็นทัวร์ธรรมดา
  assert.ok(t.join('guest', 'guest'));
});
test('Grand Final บนเซิร์ฟเวอร์: อ่านอันดับจากฐานข้อมูลเอง คนที่เข้ามาก่อนได้นั่งเมื่อรู้อันดับ', async () => {
  const games = [tour(thai(2027, 1, 5), IDS)], asked = [];
  const cloud = { enabled: true, me: { uid: 'u', pid: 'a', name: 'A' }, gamesBetween: async (...x) => { asked.push(x); return asked.length < 2 ? Promise.reject(Object.assign(new Error('x'), { code: 'offline' })) : games; }, quizMonth: async () => [], saveGame: async () => {} };
  const room = new Room(JSON.parse(JSON.stringify(newRoom({ code: 'ABC234', cfg: CFG }))), { keep() {}, cloud });
  try {
    room.badgesAt = Infinity; room.stopLoop();
    const t = room.table;
    for (const pid of ['b', 'a', 'zz']) { const k = pid.repeat(20).slice(0, 20); t.s.accounts[k] = { pid, name: pid }; room.conns.set({ send() {}, open: true, close() {} }, { token: k, name: pid, faces: new Map(), last: Date.now() }); t.join(k, pid); }
    assert.equal(t.s.players.length, 0); assert.equal(room.gateOf('z'.repeat(20)).ranking, true);
    await room.loadSeeds(thai(2027, 1, 31)); assert.equal(asked.length, 0); // เดือนยังไม่จบ
    await room.loadSeeds(OPEN); assert.equal(t.s.seeds, undefined);
    await room.loadSeeds(OPEN + 1000); assert.equal(asked.length, 1); // ไม่ถามถี่
    await room.loadSeeds(OPEN + 30000);
    assert.deepEqual(asked[1].slice(0, 2), [thai(2027, 1, 1, 0), thai(2027, 2, 1, 0)]);
    assert.ok(await until(() => t.s.players.length === 2, 1000) < Infinity);
    assert.deepEqual(t.s.players.map(p => p.name).sort(), ['a', 'b']);
    for (const pid of ['h', 'c', 'd', 'e', 'f']) { const k = pid.repeat(20); t.s.accounts[k] = { pid, name: pid }; room.conns.set({ send() {}, open: true, close() {} }, { token: k, name: pid, faces: new Map(), last: Date.now() }); t.join(k, pid); }
    assert.equal(t.s.players.length, 7); assert.equal(room.gateOf('z'.repeat(20)).canPlay, false);
    assert.equal(t.start(OPEN), true); room.publish();
    assert.deepEqual(t.s.players.map(p => p.name).sort().join(''), 'abcdef');
    assert.deepEqual(room.watchers().map(x => x.name).sort(), ['h', 'zz']); // มีคนอันดับดีกว่าครบ 6 คน อันดับ 8 ได้ดูสด
    assert.equal(t.viewFor(undefined, OPEN, 'h'.repeat(20)).canSeat, false);
  } finally { room.stop(); }
});
test('Grand Final บนเซิร์ฟเวอร์: เปิดได้เฉพาะผู้ดูแลกลุ่ม', async () => {
  const real = globalThis.fetch;
  try {
    for (const [status, body, want] of [[200, { fields: {} }, true], [404, {}, false], [403, { error: { status: 'PERMISSION_DENIED' } }, false]]) {
      let url; globalThis.fetch = async (u, o) => { url = [u, o.headers.Authorization]; return new Response(JSON.stringify(body), { status }); };
      assert.equal(await isAdmin('pid000000000 aa.bb.cc', 'U1'), want);
      assert.ok(url[0].endsWith('/admins/U1') && url[1] === 'Bearer aa.bb.cc');
    }
  } finally { globalThis.fetch = real; }
});

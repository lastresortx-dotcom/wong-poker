import './env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { googleOf, icsOf, AFTER, canAnswer, cleanMeet, coming, goodTime, meetRoute, nextEvening, tally, MAX_NOTE, MAX_PLACE, MAX_TITLE, MAX_WANT, AHEAD } from '../js/meet.js';

const now = new Date(2026, 11, 29, 14, 0).getTime(), H = 36e5;

test('นัดวันเล่น: ลิงก์', () => {
  assert.equal(meetRoute('#meet-abcdefgh23456789'), 'abcdefgh23456789');
  for (const x of ['', '#meet-', '#meet-abc', '#live-abcdefgh23456789', '#meet-ABCDEFGH23456789', '#meet-abcdefgh234567890']) assert.equal(meetRoute(x), null);
});

test('นัดวันเล่น: ค่าที่กรอกถูกตัดให้พอดี ออนไลน์ไม่มีสถานที่', () => {
  const m = cleanMeet({ kind: 'onsite', title: '  บ้าน   ต้น ', at: '5', place: 'x'.repeat(200), note: ' ก\r\n\n\n\nข ', want: '8' });
  assert.deepEqual(m, { kind: 'onsite', title: 'บ้าน ต้น', at: 5, place: 'x'.repeat(MAX_PLACE), note: 'ก\n\nข', want: 8 });
  assert.equal(cleanMeet({ kind: 'online', place: 'บ้าน' }).place, '');
  assert.equal(cleanMeet({ kind: 'อื่น' }).kind, 'online');
  assert.deepEqual([-3, 'x', 1e9].map(want => cleanMeet({ want }).want), [0, 0, MAX_WANT]);
});

test('นัดวันเล่น: นับคนมา และขาดอีกกี่คน', () => {
  const at = n => new Date(now + n), list = { b: { name: 'B', v: 'yes', at: at(2) }, a: { name: 'A', v: 'yes', at: at(1) }, c: { name: 'C', v: 'no', at: at(3) } };
  const t = tally({ want: 4, list }, 'c');
  assert.deepEqual([t.yes.map(x => x.pid), t.no.map(x => x.pid), t.mine, t.short], [['a', 'b'], ['c'], 'no', 2]);
  assert.equal(tally({ want: 1, list }, 'z').short, 0);
  assert.equal(tally({ want: 0, list }, 'z').short, null);
  assert.equal(tally({ want: 0 }, 'z').mine, null);
});

test('นัดวันเล่น: หน้าแรกโชว์เฉพาะที่ยังไม่ผ่านและไม่ถูกยกเลิก ใกล้สุดก่อน', () => {
  const l = [{ id: 'far', at: now + 9 * H }, { id: 'off', at: now + H, off: true }, { id: 'near', at: now + H }, { id: 'late', at: now - H }, { id: 'gone', at: now - AFTER }];
  assert.deepEqual(coming(l, now).map(m => m.id), ['late', 'near', 'far']);
  assert.equal(canAnswer(l[4], now), false);
});

test('นัดวันเล่น: เวลาเริ่มต้นคือสองทุ่มที่ใกล้ที่สุดซึ่งยังเหลือเวลา', () => {
  assert.equal(nextEvening(now), new Date(2026, 11, 29, 20, 0).getTime());
  assert.equal(nextEvening(now + 5 * H), new Date(2026, 11, 30, 20, 0).getTime());
  assert.ok(goodTime(now + 1, now) && !goodTime(now, now) && !goodTime(now + AHEAD, now));
});

test('นัดวันเล่น: ขีดจำกัดตรงกับกฎของฐานข้อมูล', async () => {
  const rules = await (await fetch(new URL('../firestore.rules', import.meta.url))).text(), part = rules.slice(rules.indexOf('match /meets/'));
  for (const x of [`title.size() <= ${MAX_TITLE}`, `place.size() <= ${MAX_PLACE}`, `note.size() <= ${MAX_NOTE}`, `want <= ${MAX_WANT}`, `resource.data.at + ${AFTER}`]) assert.ok(part.includes(x), x);
  assert.ok(+/toMillis\(\) \+ (\d+)/.exec(part)[1] >= AHEAD);
});

test('นัดวันเล่น: ไฟล์ปฏิทินและลิงก์ Google', () => {
  const x = { id: 'abc', at: Date.parse('2027-01-02T13:00:00Z'), now, title: 'บ้านต้น, เสาร์; ' + 'ไพ่'.repeat(30), place: 'ลาดพร้าว 71', text: 'บรรทัดแรก\nhttps://x.test/?a=1#meet-abc' }, ics = icsOf(x);
  for (const row of ics.split('\r\n')) assert.ok(new TextEncoder().encode(row).length <= 75, row);
  const rows = ics.replaceAll('\r\n ', '').split('\r\n');
  for (const row of ['DTSTART:20270102T130000Z', 'DTEND:20270102T170000Z', 'TRIGGER:-PT2H', 'SUMMARY:' + x.title.replace(',', '\\,').replace(';', '\\;'), 'DESCRIPTION:บรรทัดแรก\\nhttps://x.test/?a=1#meet-abc']) assert.ok(rows.includes(row), row);
  const g = new URL(googleOf(x)).searchParams;
  assert.deepEqual([g.get('dates'), g.get('text'), g.get('details')], ['20270102T130000Z/20270102T170000Z', x.title, x.text]);
});

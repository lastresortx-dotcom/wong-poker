import './env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { countThemes, okTheme, topThemes } from '../js/popular.js';
import { Table } from '../js/engine.js';
import { newGame, gameDoc } from '../js/stats.js';

const IDS = ['dark', 'leather', 'marble', 'mat', 'casino', 'sea'];

test('ธีมยอดนิยม: รวมทุกเกม เรียงจากมากไปน้อย ไม่เกินสาม', () => {
  const games = [{ themes: { dark: 2, marble: 1 } }, { themes: { leather: 4, marble: 2 } }, {}, { themes: { sea: 1, gone: 9 } }];
  assert.deepEqual(topThemes(games, IDS), ['leather', 'marble', 'dark']);
  assert.deepEqual(topThemes([], IDS), []);
  assert.deepEqual(topThemes([{ themes: { sea: 1, dark: 1 } }], IDS), ['dark', 'sea']); // เท่ากัน เรียงตามหน้าตั้งค่า
});

test('ธีมยอดนิยม: นับเฉพาะคนที่ได้เล่น และชื่อธีมที่ถูกรูปแบบ', () => {
  assert.deepEqual(countThemes({ a: 'dark', b: 'dark', c: 'sea', d: '<b>' }, ['a', 'b', 'd', 'e']), { dark: 2 });
  assert.deepEqual(countThemes(undefined, ['a']), {});
  for (const id of IDS) assert.ok(okTheme(id), id);
  for (const x of ['', 'A', '__proto__', 5, null, 'x'.repeat(17)]) assert.ok(!okTheme(x));
});

test('ธีมยอดนิยม: ใบผลเกมมีแค่ยอดรวม ไม่บอกว่าใครใช้ธีมไหน', () => {
  const t = Table.create({ mode: 'cash' });
  t.s.accounts = { x: { pid: 'u0', name: 'a' }, y: { pid: 'u1', name: 'b' } };
  const g = { ...newGame('g', 0), players: { u0: { h: 3 }, u1: { h: 1 } }, themes: { u0: 'marble', u1: 'marble', u9: 'sea' } };
  const doc = gameDoc(g, t, { room: 'R', host: 'h', done: true, now: 1 });
  assert.deepEqual(doc.themes, { marble: 2 });
  assert.ok(!('themes' in gameDoc({ ...g, themes: undefined }, t, { room: 'R', host: 'h', done: true, now: 1 })));
});

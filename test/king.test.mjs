import './env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const { royal, slain } = await import('../js/badges.js');
const { soundsFor } = await import('../js/prefs.js');

const view = (street, out, badges, more = {}) => ({ phase: 'playing', street, handNo: 1, board: [], turn: null, me: 'a', result: out && { showdown: true, wins: [], out, ...more },
  players: [{ id: 'a', seat: 0 }, { id: 'b', seat: 1, badges }] });
const out = [{ id: 'b', by: ['a'] }], ko = v => soundsFor(view('river', null, v.players[1].badges), v).map(x => x[0]).filter(x => x === 'ko' || x === 'king' || x === 'royal');

test('King Slayer ขึ้นเฉพาะตอนแชมป์ Season ตกรอบ', () => {
  const king = view('end', out, ['champ']), plain = view('end', out, ['quiz', 'ko']);
  assert.equal(slain(king).id, 'b'); assert.deepEqual(ko(king), ['king']);
  assert.equal(slain(plain), null); assert.deepEqual(ko(plain), ['ko']);
  assert.equal(slain(view('end', [{ id: 'a', by: ['b'] }], ['champ'])), null); // แชมป์เป็นคนน็อก ไม่นับ
  assert.equal(slain(view('end', null, ['champ'])), null);
});

test('แชมป์น็อกคนอื่นขึ้น Royal Kill', () => {
  const kill = view('end', [{ id: 'a', by: ['b'] }], ['champ']);
  assert.equal(royal(kill).id, 'a'); assert.deepEqual(ko(kill), ['royal']);
  assert.equal(royal(view('end', [{ id: 'a', by: ['b'] }], [])), null);
  assert.equal(royal(view('end', out, ['champ'])), null); // แชมป์โดนน็อกเอง เป็น King Slayer
  assert.equal(royal(view('end', [{ id: 'a', by: ['b'] }], ['champ'], { picks: [{ id: 'a' }] })), null);
});

test('ทัวร์ซอง Mystery ใช้ฉากเปิดซองตามเดิม', () => {
  assert.equal(slain(view('end', out, ['champ'], { picks: [{ id: 'b' }] })), null);
  assert.equal(slain(view('end', out, ['champ'], { kos: [{ id: 'b', slot: 2, by: [] }] })), null);
  assert.equal(slain(view('end', out, ['champ'], { kos: [{ id: 'b', by: [] }] })).id, 'b'); // ค่าหัวแบบอื่นเล่นฉากนี้ได้
});

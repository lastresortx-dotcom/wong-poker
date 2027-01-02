// โจทย์วัดระดับและแบบฝึกหัด: คิดคำตอบใหม่ด้วยวิธีอื่นแล้วต้องตรงกัน
import test from 'node:test';
import assert from 'node:assert/strict';
import { LEVELS, STEPS, PASS, bluffShare, breakEven, defend, drill, grade, hitBoth, hitOne, make, need, quick, test as paper } from '../study/questions.js';
import { bestHand, newDeck } from '../js/engine.js';
import { equity } from '../js/stats.js';

const rng = seed => () => { seed = seed + 0x6d2b79f5 | 0; let x = Math.imul(seed ^ seed >>> 15, 1 | seed); x = x + Math.imul(x ^ x >>> 7, 61 | x) ^ x; return ((x ^ x >>> 14) >>> 0) / 2 ** 32; };
const nums = s => s.replace(/,/g, '').match(/\d+/g).map(Number), toInt = c => '23456789TJQKA'.indexOf(c[0]) * 4 + 'shdc'.indexOf(c[1]), said = q => q.choices[q.right];
const sane = q => {
  assert.ok(q.text && q.why && q.choices.length >= 2 && q.right >= 0 && q.right < q.choices.length, JSON.stringify(q));
  assert.equal(new Set(q.choices).size, q.choices.length, JSON.stringify(q));
  const seen = [...(q.cards || []), ...(q.other || []), ...(q.board || [])];
  assert.equal(new Set(seen).size, seen.length);
  assert.ok(!/NaN|undefined|Infinity|null/.test(JSON.stringify([q.text, q.why, q.choices])), JSON.stringify(q));
};

test('ทุกแบบของทุกระดับออกโจทย์ได้ และข้อถูกไม่อยู่ที่เดิมเสมอ', () => {
  const r = rng(1);
  LEVELS.forEach((l, i) => Object.keys(l).forEach(t => {
    const at = [0, 0, 0, 0];
    for (let k = 0; k < 80; k++) { const q = make(i, t, r); sane(q); at[q.right]++; }
    assert.ok(Math.max(...at) < 60, t + at);
  }));
});

test('outs และใครชนะ: เปิดไพ่จริงทุกใบ', () => {
  const r = rng(2);
  for (let k = 0; k < 40; k++) {
    const q = STEPS.outs(r), known = [...q.cards, ...q.other, ...q.board], win = newDeck().filter(c => !known.includes(c) && bestHand([...q.cards, ...q.board, c]).score > bestHand([...q.other, ...q.board, c]).score);
    assert.equal(nums(said(q))[0], win.length); assert.deepEqual([...q.outs].sort(), win.sort());
    const w = make(0, 'rank', r), a = bestHand([...w.cards, ...w.board]).score, b = bestHand([...w.other, ...w.board]).score;
    assert.equal(w.right, a > b ? 0 : a < b ? 1 : 2);
  }
});

test('pot odds: call ที่จุดเท่าทุนแล้วได้ศูนย์ และตัวอย่างที่รู้คำตอบ', () => {
  const r = rng(3);
  assert.equal(need(100, 50), .25); assert.equal(need(50, 50), 1 / 3);
  for (let k = 0; k < 60; k++) {
    const q = STEPS.price(r), [pot, bet] = nums(q.text), x = nums(said(q))[0] / 100;
    assert.ok(Math.abs(x * (pot + bet) - (1 - x) * bet) <= .0051 * (pot + 2 * bet));
  }
});

test('กฎ 2 กับ 4 ใกล้ค่าจริง', () => {
  for (const n of [3, 4, 5, 6, 8, 9, 12, 15]) { assert.ok(Math.abs(quick(n, true) / 100 - hitBoth(n)) < .025, n); assert.ok(Math.abs(quick(n, false) / 100 - hitOne(n)) < .03, n); }
  assert.ok(Math.abs(hitBoth(9) - .3497) < .001);
});

test('call หรือ fold: เทียบกับการเปิดไพ่ครบทุกแบบ', () => {
  const r = rng(4); let calls = 0;
  for (let k = 0; k < 40; k++) {
    const q = STEPS.decide(r), [pot, bet] = nums(q.text), e = equity([q.cards.map(toInt), q.other.map(toInt)], q.board.map(toInt))[0];
    sane(q); assert.equal(said(q) === 'Call', e * (pot + 2 * bet) > bet); calls += said(q) === 'Call';
  }
  assert.ok(calls > 8 && calls < 32, calls);
});

test('implied odds: ได้เพิ่มตามคำตอบแล้วเท่าทุน', () => {
  const r = rng(5);
  for (let k = 0; k < 40; k++) { const q = make(0, 'implied', r), [pot, bet, n] = nums(q.text), more = nums(said(q))[0], ev = n / 46 * (pot + bet + more) - (46 - n) / 46 * bet; assert.ok(Math.abs(ev) < 2, q.text + ev); }
});

test('river: สูตร bluff กับ call ทำให้อีกฝ่ายเลือกทางไหนก็เท่ากัน', () => {
  for (const [p, b] of [[100, 50], [100, 100], [60, 120], [300, 100]]) {
    const q = breakEven(p, b), share = q / (1 + q), call = defend(p, b);
    assert.ok(Math.abs(share - bluffShare(p, b)) < 1e-9);
    assert.ok(Math.abs(share * (p + b) - (1 - share) * b) < 1e-9); // K call ได้ศูนย์
    assert.ok(Math.abs((1 - call) * p - call * b) < 1e-9); // Q bluff ได้ศูนย์
  }
  const r = rng(6);
  for (let k = 0; k < 40; k++) {
    const e = make(4, 'exploit', r), [pot, bet, value, bluff] = nums(e.text), ev = (bluff * (pot + bet) - value * bet) / (value + bluff);
    assert.equal(e.right, ev > 0 ? 0 : 1);
    const s = make(4, 'spew', r), [p, b, f] = nums(s.text), got = nums(said(s))[0] * (said(s)[0] === '−' ? -1 : 1);
    assert.ok(Math.abs(got - (f / 100 * p - (1 - f / 100) * b)) <= .51);
  }
});

test('นับ combo: ไล่ทุกคู่ไพ่ที่เหลือ', () => {
  const r = rng(7);
  for (let k = 0; k < 60; k++) {
    const q = make(2, 'combos', r), [, a, b] = /ถือ (\S)(\S)/.exec(q.text), d = newDeck().filter(c => ![...q.cards, ...q.board].includes(c)); let n = 0;
    for (let i = 0; i < d.length; i++) for (let j = 0; j < i; j++) if ([d[i][0] + d[j][0], d[j][0] + d[i][0]].includes(a + b)) n++;
    assert.equal(nums(said(q))[0], n, q.text);
  }
});

test('ระดับนับต่อกันจากล่าง เดาสุ่มแทบไม่ผ่าน', () => {
  const q = paper(rng(8)), good = q.map(x => x.right);
  assert.equal(q.length, 20); assert.equal(grade(q, good).level, 5); assert.equal(grade(q, []).level, 0);
  const gap = good.map((a, i) => q[i].level === 1 ? -1 : a); assert.equal(grade(q, gap).level, 1);
  const r = rng(9); let two = 0, one = 0;
  for (let i = 0; i < 300; i++) { const p = paper(r), g = grade(p, p.map(x => Math.floor(r() * x.choices.length))).level; one += g >= 1; two += g >= 2; }
  console.log('เดาล้วน: ระดับ 1 ขึ้นไป', one / 3 + '%', 'ระดับ 2 ขึ้นไป', two / 3 + '%');
  assert.ok(one / 300 < .12 && two / 300 < .03); assert.equal(PASS, 3);
  for (const id of Object.keys(STEPS)) drill(id, r).forEach(sane);
});

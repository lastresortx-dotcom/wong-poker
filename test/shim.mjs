// ให้ engine.test.mjs รันในเบราว์เซอร์ได้โดยไม่ต้องมี Node
const tests = [];
export default Object.assign((name, fn) => {
  if (typeof name === 'string') tests.push([name, fn]);
  else if (!name) throw new Error(fn || 'ok ล้มเหลว');
}, {
  ok(v, m) { if (!v) throw new Error(m || 'ok ล้มเหลว'); },
  equal(a, b, m) { if (!Object.is(a, b)) throw new Error(`${m || 'equal'}: ได้ ${a} ควรเป็น ${b}`); },
  notEqual(a, b, m) { if (Object.is(a, b)) throw new Error(`${m || 'notEqual'}: ได้ ${a}`); },
  match(s, re, m) { if (!re.test(s)) throw new Error(`${m || 'match'}: ${s} ไม่ตรงกับ ${re}`); },
  deepEqual(a, b) { a = JSON.stringify(a); b = JSON.stringify(b); if (a !== b) throw new Error(`ได้ ${a} ควรเป็น ${b}`); },
});
export async function run(print, part = '1/1') {
  const [i, n] = part.split('/').map(Number), mine = tests.filter((_, k) => k % n === i - 1);
  let bad = 0;
  for (const [name, fn] of mine) {
    const t = performance.now();
    try { await fn(); print(`ผ่าน  ${name} (${Math.round(performance.now() - t)} ms)`); }
    catch (e) { bad++; print(`พลาด  ${name}\n${e.stack}`); }
    await new Promise(r => setTimeout(r));
  }
  print(bad ? `จบ: พลาด ${bad} ข้อ` : `จบ: ผ่านทั้งหมด ${mine.length} ข้อ`);
}

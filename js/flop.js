// ตาราง flop ตัวต่อตัวที่คำนวณไว้แล้ว (สร้างจาก tools/flop/) บอกว่า bet ดีกว่า check กี่ส่วนของ pot โหลดเฉพาะ flop ที่เจอ
// แต่ละช่องมีสองค่า: ต่ำสุดกับสูงสุดของสองแบบ (คู่แข่งเล่นแน่น / เล่นหลวม) เก็บเป็นระดับ ไม่ใช่เลขละเอียด
const RANKS = '23456789TJQKA';
const CASES = [['btn', 2.5], ['btn', 7.5], ['early', 2.5], ['early', 7.5], ['cold', 2.5, 1], ['cold', 7.5, 1], ['sb', 2.5, 1], ['sb', 7.5, 1], ['bb3', 1, 1], ['bb3', 3, 1], ['ip3', 1], ['ip3', 3]]; // ตัวที่สาม = คนพูดก่อนเป็นคน raise ก่อน flop จึงมีคำตอบของคนพูดก่อนด้วย
const VALUE = [-.22, -.15, -.1, -.07, -.05, 0, .05, .07, .1, .15, .22]; // ค่ากลางของแต่ละระดับ ขอบอยู่ใน pack.py
const PERM = [0, 1, 2, 3].flatMap(a => [0, 1, 2, 3].flatMap(b => [0, 1, 2, 3].flatMap(c => [0, 1, 2, 3].map(d => [a, b, c, d])))).filter(p => new Set(p).size === 4);

const swap = (l, p) => l.map(c => (c & ~3) + p[c & 3]).sort((a, b) => b - a), num = l => l.reduce((t, c) => t * 52 + c, 0), low = (l, perms) => Math.min(...perms.map(p => num(swap(l, p))));
export const nameOf = board => [...board].sort((a, b) => b - a).map(c => RANKS[c >> 2]).join('');

// ดอกสลับกันได้ แต่ละ flop จึงมีตัวแทนเดียว: ลำดับของมันในไฟล์ และวิธีสลับดอกให้ตรง
function shape(board) {
  const rows = new Set(), r = [...board].sort((a, b) => b - a).map(c => c & ~3);
  for (let i = 0; i < 64; i++) { const l = [r[0] + (i & 3), r[1] + (i >> 2 & 3), r[2] + (i >> 4)]; if (new Set(l).size === 3) rows.add(low(l, PERM)); }
  const me = low(board, PERM), perm = PERM.find(p => num(swap(board, p)) === me), base = swap(board, perm), same = PERM.filter(p => num(swap(base, p)) === me), hands = new Set();
  for (let a = 1; a < 52; a++) for (let b = 0; b < a; b++) if (!base.includes(a) && !base.includes(b)) hands.add(low([a, b], same));
  return { all: [...rows].sort((a, b) => b - a), me, perm, same, hands: [...hands].sort((a, b) => a - b) };
}
const count = code => { const b = [Math.floor(code / 2704), Math.floor(code / 52) % 52, code % 52]; return shape(b).hands.length; };

// ข้อมูลของไฟล์ + ไพ่กลางสามใบ + ไพ่ในมือ (เลข 0-51) => ถามได้ว่า at(แบบ, ชิปเป็นกี่เท่าของ pot, เราพูดหลังไหม) ได้ [ต่ำสุด, สูงสุด]
export function readFlop(bytes, board, hole) {
  const s = shape(board), k = s.hands.indexOf(low(swap(hole, s.perm), s.same)), found = {};
  let at = 0;
  for (const code of s.all) {
    const n = count(code);
    for (const [name, spr, lead] of CASES) for (const side of lead ? [0, 1] : [1]) {
      let i = 0;
      while (i < n) {
        const v = bytes[at++], times = v > 127 ? bytes[at++] : 1;
        if (code === s.me && k >= i && k < i + times) found[[name, spr, side]] = [VALUE[Math.floor((v & 127) / 11)], VALUE[(v & 127) % 11]];
        i += times;
      }
      if (i !== n) throw new Error('flop');
    }
  }
  if (at !== bytes.length) throw new Error('flop');
  return (name, spr, last) => {
    // ชิปอยู่ระหว่างสองขนาดที่คำนวณไว้: ต้องเห็นตรงกันทั้งคู่
    const l = CASES.filter(c => c[0] === name).map(c => c[1]), near = l.filter(x => x <= spr).slice(-1), next = l.filter(x => x > spr).slice(0, 1), got = (near.length && near[0] === spr ? near : [...near, ...next]).map(x => found[[name, x, +last]]);
    return got.length && got.every(Boolean) ? [Math.min(...got.map(x => x[0])), Math.max(...got.map(x => x[1]))] : null;
  };
}

const files = new Map();
export function loadFlop(board) {
  const name = nameOf(board);
  if (!files.has(name)) files.set(name, fetch(new URL(`../flop/${name}.bin`, import.meta.url)).then(async r => { if (!r.ok) throw new Error('flop ' + r.status); return new Uint8Array(await r.arrayBuffer()); }).catch(e => { files.delete(name); throw e; }));
  return files.get(name);
}

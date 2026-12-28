// มือของแต่ละคนไว้ดูย้อนหลังและวิเคราะห์หลังเลิกเล่น ไม่ยุ่งกับหน้าจอหรือเน็ตเวิร์ก
// เครื่องเจ้าห้องจดทุกมือไว้ก่อน พอเลิกเล่นค่อยแยกให้แต่ละคน ไพ่ของคนอื่นที่ไม่ได้เปิดบนโต๊ะถูกตัดทิ้งตรงนี้ ไม่ถูกส่งออกไป

export const MAX_HANDS = 400; // เก็บกี่มือล่าสุดต่อหนึ่งเกม
const CODE = { Fold: 'f', Check: 'x', Call: 'c', Bet: 'b', Raise: 'r', 'All-in': 'j', SB: 's', BB: 'l', Straddle: 't', Ante: 'a' };
const NAME = Object.fromEntries(Object.entries(CODE).map(([k, v]) => [v, k]));
const cut = text => text.match(/../g) || [];

// hand = รายการที่ engine ส่งมาตอนจบมือ, pidOf(id) = บัญชีของผู้เล่น
// ที่นั่งเรียงจาก button ไปทางซ้าย: [บัญชี, ชื่อ, ตำแหน่ง, ชิปตอนเริ่มมือ, ได้เสีย, ไพ่, เปิดใบไหน]
export function logHand(g, hand, pidOf) {
  const ids = Object.keys(hand.pos), at = Object.fromEntries(ids.map((id, i) => [id, i])), rows = ids.map(id => hand.rows.find(r => String(r.id) === id));
  if (rows.length < 2 || rows.some(r => !r)) return;
  const log = g.log ??= [];
  log.push({
    n: hand.no, b: [hand.sb, hand.bb, hand.ante || 0, hand.each || 0], l: hand.left, ...(hand.bomb && { m: 1 }), c: hand.board.join(''), ...(hand.board2 && { d: hand.board2.join('') }), o: hand.pot, ...(hand.rake && { k: hand.rake }),
    ...(hand.others && { e: hand.others }), ...(hand.heads && { u: [...ids.map(id => hand.heads[id]), ...hand.otherHeads] }), // ปิดรับแล้ว: ชิปของคนที่ไม่ได้อยู่ในมือ และค่าหัวของทุกคน (คนในมือก่อน)
    s: rows.map(r => [pidOf(r.id) || '', r.name, hand.pos[r.id], hand.stacks[r.id], r.net, r.cards.join(''), r.show ? 3 : (r.pick?.[0] ? 1 : 0) + (r.pick?.[1] ? 2 : 0)]),
    a: hand.acts.map(([street, id, name, n, auto]) => street + at[id].toString(36) + CODE[name] + (n || '') + (auto ? '*' : '')).join(' '),
  });
  if (log.length > MAX_HANDS) log.shift();
}

// แยกเป็นของแต่ละบัญชี เห็นไพ่ตัวเองครบ คนอื่นเห็นเฉพาะใบที่เปิด (ใบที่ไม่เปิดเป็น ??)
// pay = { prizes, ko } เงินรางวัลของแต่ละอันดับและแบบค่าหัว ใช้ตอนวิเคราะห์
export function splitHands(log = [], pay = null) {
  const out = {};
  for (const h of log) h.s.forEach(([pid], me) => {
    if (!pid) return;
    const o = out[pid] ??= { names: [], hands: [], net: 0 };
    const s = h.s.map(([, name, pos, stack, net, cards, show], i) => {
      let k = o.names.indexOf(name);
      if (k < 0) k = o.names.push(name) - 1;
      return [k, pos, stack, net, i === me || show === 3 ? cards : show ? (show & 1 ? cards.slice(0, 2) : '??') + (show & 2 ? cards.slice(2) : '??') : ''];
    });
    o.hands.push({ ...h, i: me, s });
    o.net += Math.round(h.s[me][4] * 100 / h.b[1]);
  });
  return Object.fromEntries(Object.entries(out).map(([pid, { names, hands, net }]) => [pid, { n: hands.length, net, list: JSON.stringify({ names, hands, ...(pay && { pay }) }) }]));
}

// กลับเป็นข้อมูลที่อ่านง่าย ใช้ตอนเปิดดู
export function readHands(list) {
  const { names, hands, pay } = JSON.parse(list);
  return hands.map(h => ({
    no: h.n, sb: h.b[0], bb: h.b[1], ante: h.b[2], each: h.b[3], left: h.l, bomb: !!h.m, board: cut(h.c), board2: h.d == null ? null : cut(h.d), pot: h.o, rake: h.k || 0, me: h.i, ...(pay && { pay }), ...(h.e && { others: h.e }), ...(h.u && { heads: h.u }),
    seats: h.s.map(([k, pos, stack, net, cards]) => ({ name: names[k], pos, stack, net, cards: cards ? cut(cards).map(c => c === '??' ? null : c) : null })),
    acts: h.a.split(' ').filter(Boolean).map(t => {
      const m = /^(\d)(\w)(\w)(\d*)(\*?)$/.exec(t);
      return { street: +m[1], who: parseInt(m[2], 36), name: NAME[m[3]], to: +m[4] || 0, auto: !!m[5] };
    }),
  }));
}

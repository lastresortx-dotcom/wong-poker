// ออกโจทย์ของแบบทดสอบวัดระดับและแบบฝึกหัด ไม่ยุ่งกับหน้าจอ
// โจทย์หนึ่งข้อ = { type, text, cards?, other?, board?, choices, right (ลำดับข้อถูก), why, outs? }
// ข้อที่เป็นตัวเลขคิดจากสูตรหรือนับไพ่จริงทุกครั้ง ข้อที่เป็นความเข้าใจตัวเลขมาจากช่วงมือในตารางของเว็บ (ดู README)
import { HANDS, combosOf, dealHand, handOf, jamTable, jamSpot, oddsSpot, openSpot, outsOf, shortcut } from '../js/train.js';
import { bestHand, newDeck } from '../js/engine.js';
import JAM_TEXT from '../js/jam.js';

const pick = (l, r) => l[Math.floor(r() * l.length)];
const mix = (l, r) => { const a = [...l]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const pct = x => Math.round(x * 100);
const n0 = x => Math.round(x).toLocaleString('en-US');
let jam = null;
const jams = () => jam ??= jamTable(JAM_TEXT);

// ตัวเลือกเป็นตัวเลข: ข้อถูก + ข้อผิดที่เกิดจากการคิดพลาดที่พบบ่อย ห่างกันอย่างน้อย gap เรียงจากน้อยไปมาก
// สุ่มก่อนว่าข้อถูกอยู่ลำดับไหน ไม่งั้นข้อถูกจะเป็นเลขน้อยสุดเกือบทุกข้อ
export function numbers(r, right, wrong, { gap = 5, lo = 1, hi = 99, show = x => x + '%' } = {}) {
  const side = (want, dir) => {
    const got = [];
    const add = x => { x = Math.round(x); if (got.length < want && (x - right) * dir > 0 && x >= lo && x <= hi && [right, ...got].every(y => Math.abs(x - y) >= gap)) got.push(x); };
    wrong.forEach(add);
    for (let k = 1; k < 12; k++) add(right + dir * Math.ceil(k * gap * 1.5));
    return got;
  };
  const below = side(3, -1).length, above = side(3, 1).length, at = pick([0, 1, 2, 3].filter(i => i <= below && 3 - i <= above), r);
  const got = [right, ...side(at, -1), ...side(3 - at, 1)].sort((x, y) => x - y);
  return { choices: got.map(show), right: at };
}
// ตัวเลือกเป็นข้อความ: ข้อแรกคือข้อถูก
const words = (list, r) => { const choices = mix(list, r); return { choices, right: choices.indexOf(list[0]) }; };
const yes = (a, b, first) => ({ choices: [a, b], right: first ? 0 : 1 });

const BETS = [[1 / 3, '1/3'], [.5, 'ครึ่ง'], [2 / 3, '2/3'], [.75, '3/4'], [1, 'เท่า'], [1.5, '1.5 เท่า'], [2, '2 เท่า']];
const money = r => { const [f] = pick(BETS, r), pot = pick([60, 120, 180, 240, 300, 600, 1200], r); return { pot, bet: Math.round(pot * f) }; };

// ---------- สูตร ----------
export const need = (pot, bet) => bet / (pot + 2 * bet); // pot = กองก่อนเขา bet
export const hitBoth = outs => 1 - (47 - outs) * (46 - outs) / (47 * 46);
export const hitOne = outs => outs / 46;
export const quick = (outs, both) => both ? outs * 4 - Math.max(0, outs - 8) : outs * 2;
export const bluffShare = (pot, bet) => bet / (pot + 2 * bet); // สัดส่วน bluff ในมือที่ bet ทั้งหมดที่ river
export const defend = (pot, bet) => pot / (pot + bet);
export const breakEven = (pot, bet) => bet / (pot + bet);

// ---------- ระดับ 1 ----------
const TH = ['ไพ่สูง', 'หนึ่งคู่', 'สองคู่', 'ตอง', 'Straight', 'Flush', 'Full House', 'โฟร์การ์ด', 'Straight Flush', 'Royal Flush'];
function rank(r) {
  for (;;) {
    const d = mix(newDeck(), r), cards = d.slice(0, 2), other = d.slice(2, 4), board = d.slice(4, 9), a = bestHand([...cards, ...board]), b = bestHand([...other, ...board]);
    if (Math.min(a.cat, b.cat) < 1 || Math.max(a.cat, b.cat) < 2 || (Math.abs(a.cat - b.cat) > 1 && r() < .8)) continue;
    const win = a.score > b.score ? 0 : a.score < b.score ? 1 : 2;
    if (win === 2 && r() < .6) continue;
    return { text: 'เปิดไพ่แล้ว ใครชนะ', cards, other, board, choices: ['คุณชนะ', 'คู่แข่งชนะ', 'แบ่งกอง'], right: win, why: `คุณได้ ${TH[a.cat]} คู่แข่งได้ ${TH[b.cat]}${a.cat === b.cat ? win === 2 ? ' ห้าใบที่ดีที่สุดเท่ากันพอดี จึงแบ่งกอง' : ' ระดับเดียวกัน จึงตัดสินด้วยแต้มของไพ่ในห้าใบที่ดีที่สุด' : ''}` };
  }
}
export function price(r) {
  const { pot, bet } = money(r), x = need(pot, bet);
  return { text: `กองมี ${n0(pot)} คู่แข่ง bet ${n0(bet)} คุณต้องมีโอกาสชนะอย่างน้อยเท่าไร ถึงจะ call แล้วไม่ขาดทุน`, ...numbers(r, pct(x), [pct(bet / (pot + bet)), pct(bet / pot)]), why: `จ่าย ${n0(bet)} เพื่อชิงกองที่จะกลายเป็น ${n0(pot)} + ${n0(bet)} + ${n0(bet)} = ${n0(pot + 2 * bet)} จึงต้องชนะ ${n0(bet)} ÷ ${n0(pot + 2 * bet)} = ${pct(x)}% อย่าลืมรวมเงินที่คุณกำลังจะ call ด้วย` };
}
// กำลังลุ้นอะไรอยู่ ใช้เลือกโจทย์ให้เจอ draw ที่พบบ่อย
function drawing(cards, board) {
  const all = [...cards, ...board], flush = 'shdc'.split('').some(s => all.filter(c => c[1] === s).length === 4 && cards.some(c => c[1] === s));
  const at = new Set(all.flatMap(c => c[0] === 'A' ? [1, 14] : ['23456789TJQK'.indexOf(c[0]) + 2])), straight = Array.from({ length: 10 }, (_, i) => i + 1).some(lo => [0, 1, 2, 3, 4].filter(k => at.has(lo + k)).length === 4);
  return flush || straight;
}
export function outs(r) {
  const want = r() < .75;
  for (;;) {
    const s = oddsSpot({ kind: 'outs' }, r), n = s.right;
    if (n > 15 || want !== drawing(s.cards, s.board) || outsOf(s.cards, s.other, s.board).win.length > 22) continue;
    return { text: 'เหลือไพ่อีกใบเดียว มีกี่ใบที่ออกแล้วคุณชนะ', cards: s.cards, other: s.other, board: s.board, outs: s.outs, ...numbers(r, n, [n + 3, n - 3, n + 6, n - 2, n + 2], { gap: 2, show: x => x + ' ใบ' }), why: `มี ${n} ใบตามที่เห็นข้างล่าง ใบที่อีกฝ่ายถืออยู่หรือใบที่ทำให้เขาแข็งขึ้นไปด้วยไม่นับ` };
  }
}
export function chance(r) {
  const n = pick([4, 5, 6, 8, 9, 12, 15], r), both = r() < .5, x = pct(both ? hitBoth(n) : hitOne(n)), other = pct(both ? hitOne(n) : hitBoth(n));
  return {
    text: both ? `อยู่ที่ flop มี ${n} outs คู่แข่ง all-in แล้ว ถ้า call จะได้เห็นทั้ง turn และ river โอกาสติดประมาณเท่าไร` : `อยู่ที่ turn มี ${n} outs เหลือ river อีกใบเดียว โอกาสติดประมาณเท่าไร`,
    ...numbers(r, x, [other, both ? x + 14 : x + 8], { gap: 6 }),
    why: both ? `เห็นอีกสองใบใช้ outs × 4: ${n} × 4 = ${n * 4}${n > 8 ? ` แล้วลบส่วนที่เกิน 8 outs คือ ${n - 8} ได้ ${quick(n, true)}` : ''}% ค่าจริงคือ ${x}%` : `เห็นอีกใบเดียวใช้ outs × 2: ${n} × 2 = ${n * 2}% ค่าจริงคือ ${x}%`,
  };
}
function implied(r) {
  for (;;) {
    const n = pick([4, 8, 9], r), pot = pick([100, 200, 400], r), bet = pot * pick([.5, .75, 1], r), x = bet * (46 - n) / n - pot - bet, right = Math.round(x / 10) * 10;
    if (x < pot * .25) continue;
    const c = numbers(r, right / 10, [0, right / 20, right / 5], { gap: Math.max(2, right / 30), lo: 0, hi: 9999, show: v => v ? n0(v * 10) : 'ไม่ต้องได้เพิ่ม' });
    return { text: `อยู่ที่ turn กองมี ${n0(pot)} คู่แข่ง bet ${n0(bet)} คุณมี ${n} outs ถ้าจะ call ให้ไม่ขาดทุน ต้องได้เงินเพิ่มที่ river ตอนติดโดยเฉลี่ยประมาณเท่าไร`, ...c, why: `ติด ${n} ใน 46 ครั้ง ครั้งที่ไม่ติดเสีย ${n0(bet)} ครั้งที่ติดได้กอง ${n0(pot + bet)} บวกเงินเพิ่ม จุดเท่าทุนคือ ${n0(bet)} × ${46 - n} ÷ ${n} − ${n0(pot + bet)} ≈ ${n0(right)} นี่คือ implied odds` };
  }
}

// ---------- ระดับ 2 ----------
const fixed = list => r => { const [text, options, why, extra = {}] = pick(list, r); return { text, ...extra, ...words(options, r), why }; };
const dominated = fixed([
  ['คุณถือ AJ ต่างดอก เจอ AK ต่างดอก all-in ก่อน flop คุณชนะประมาณกี่เปอร์เซ็นต์', ['26%', '40%', '10%', '48%'], 'AJ โดน AK ครอบ: A ช่วยทั้งคู่ เหลือหวังแค่ J เป็นหลัก จึงชนะราว 26%', { cards: ['As', 'Jd'], other: ['Ac', 'Kh'] }],
  ['คุณถือ 77 เจอ QQ all-in ก่อน flop คุณชนะประมาณกี่เปอร์เซ็นต์', ['20%', '35%', '5%', '45%'], 'คู่เล็กเจอคู่ใหญ่ ต้องหวังติดเซ็ตเป็นหลัก จึงชนะราว 20%', { cards: ['7h', '7c'], other: ['Qd', 'Qs'] }],
  ['คุณถือ 77 เจอ AK ต่างดอก all-in ก่อน flop ใครได้เปรียบ', ['77 ได้เปรียบเล็กน้อย ราว 55%', 'AK ได้เปรียบเล็กน้อย ราว 55%', '77 ได้เปรียบมาก ราว 80%', 'AK ได้เปรียบมาก ราว 70%'], 'คู่เจอไพ่สูงสองใบใกล้เคียง 50-50 คู่นำอยู่นิดเดียว', { cards: ['7h', '7c'], other: ['Ad', 'Ks'] }],
]);
const reverse = fixed([
  ['คน raise จาก UTG แล้วคุณกำลังคิดจะ call มือไหนเสี่ยง "ติดแล้วยังแพ้กองใหญ่" มากที่สุด', ['KJ ต่างดอก', '55', '87 ดอกเดียวกัน', '33'], 'KJ ติด K ก็ยังแพ้ AK, KQ, AA ส่วนคู่เล็กกับไพ่เรียงดอกเดียวกันพอติดเต็มๆ มักเป็นมือที่ชนะจริง นี่คือ reverse implied odds'],
  ['ลุ้น flush อยู่ มือไหนมีปัญหา reverse implied odds มากที่สุด', ['flush ที่ไพ่สูงสุดคือ 6', 'flush ที่มี A', 'flush ที่มี K', 'เท่ากันหมด'], 'flush เล็กติดแล้วยังแพ้ flush ที่ใหญ่กว่าได้ และมักเสียเงินก้อนใหญ่ เพราะติดแล้วทิ้งยาก'],
]);
const cbet = fixed([
  ['คุณ raise จาก BTN แล้ว BB call บอร์ดไหน bet เล็กได้บ่อยที่สุด', ['K♠ 7♦ 2♣', '9♠ 8♠ 7♦', 'J♠ T♠ 8♦', '8♥ 7♥ 6♣'], 'K-7-2 ต่างดอกแทบไม่มี draw และคน raise มี K แรงๆ มากกว่า จึง bet เล็กได้บ่อย บอร์ดที่เหลือเข้ากับมือของ BB มากกว่า ควร check บ่อยขึ้น'],
  ['flop ออก 9♠ 8♠ 7♦ คุณเป็นคน raise จาก BTN แล้ว BB call แผนรวมแบบไหนเหมาะกว่า', ['check บ่อยขึ้น และเลือกมือที่ bet', 'bet ทุกมือด้วยไซส์เล็ก', 'bet ทุกมือด้วยไซส์ใหญ่', 'check ทุกมือรวมถึงมือแรง'], 'บอร์ดนี้ BB มีสองคู่ เซ็ต และ straight เยอะ ถ้า bet ทุกมือจะโดน check-raise บ่อย'],
]);
function open(r) {
  const want = r() < .5 ? 'play' : 'fold';
  for (;;) {
    const s = openSpot({ seats: 9, game: 'tour' }, r), best = s.list[s.hand];
    if (best !== want || (best === 'fold' && HANDS[s.hand].match(/[2-6]/g)?.length === 2 && r() < .8)) continue;
    const seat = s.seats[s.me];
    return { text: `โต๊ะ 9 คน ทุกคนมี 40 BB ทุกคนก่อนหน้า fold คุณอยู่ ${seat} จะทำอย่างไร`, cards: s.cards, ...yes('Raise', 'Fold', best === 'play'), why: `${HANDS[s.hand]} จาก ${seat} ${best === 'play' ? 'อยู่ในกลุ่มที่เปิดได้เสมอ' : 'อ่อนเกินไปสำหรับตำแหน่งนี้'} ยิ่งมีคนรอพูดข้างหลังมาก ยิ่งต้องเลือกมือที่แรงขึ้น` };
  }
}
const setMine = fixed([
  ['ถือคู่เล็กใน flop เดียว มีโอกาสติดเซ็ตขึ้นไปประมาณเท่าไร', ['12% (ราว 1 ใน 8)', '25% (1 ใน 4)', '5% (1 ใน 20)', '33% (1 ใน 3)'], 'โอกาสคือ 11.8% จึงต้องมีชิปลึกพอให้ได้กำไรก้อนใหญ่ตอนติด ชิปตื้น call หวังเซ็ตอย่างเดียวไม่คุ้ม'],
]);

// ---------- ระดับ 3 ----------
function nash(r) {
  const shove = r() < .5;
  for (;;) {
    const s = jamSpot(jams(), { seats: 9, stack: 'any', ante: true, kind: 'push' }, r), ev = s.evs[s.hand];
    if (ev > 0 !== shove || Math.abs(ev) < .2 || Math.abs(ev) > 1.2) continue;
    return { text: `ทัวร์ มี ante ทุกคนมี ${s.stack} BB ทุกคนก่อนหน้า fold คุณอยู่ ${s.seats[s.me]} ตามตาราง Nash (คิดเป็นชิป) ควรทำอย่างไร`, cards: s.cards, ...yes('All-in', 'Fold', ev > 0), why: `All-in มือนี้${ev > 0 ? 'ดีกว่า' : 'แย่กว่า'} fold ราว ${Math.abs(ev).toFixed(1)} BB ช่วงใกล้ได้เงินต้องเล่นแน่นกว่านี้เพราะ ICM` };
  }
}
export function combos(r) {
  for (;;) {
    const d = mix(newDeck(), r), board = d.slice(0, 3), cards = d.slice(3, 5), known = [...board, ...cards], left = x => 4 - known.filter(c => c[0] === x).length;
    const a = pick(board, r)[0], b = pick('AKQJT9'.split(''), r), pair = r() < .4, n = pair ? left(a) * (left(a) - 1) / 2 : a === b ? 0 : left(a) * left(b);
    if (!n || new Set(board.map(c => c[0])).size < 3) continue;
    const name = pair ? a + a : 'AKQJT98765432'.indexOf(a) < 'AKQJT98765432'.indexOf(b) ? a + b : b + a;
    return { text: `คู่แข่งอาจถือ ${name} อยู่ได้กี่แบบ (นับจากไพ่ที่คุณเห็น${pair ? '' : ' รวมทั้งดอกเดียวกันและต่างดอก'})`, cards, board, ...numbers(r, n, pair ? [6, 1, 12] : [16, 12, 6, 4], { gap: n < 4 ? 1 : 2, show: x => x + ' แบบ' }), why: pair ? `${a} เหลือ ${left(a)} ใบ จับคู่กันได้ ${n} แบบ ปกติคู่หนึ่งมี 6 แบบ` : `${a} เหลือ ${left(a)} ใบ ${b} เหลือ ${left(b)} ใบ คูณกันได้ ${n} แบบ ปกติมี 16 แบบ` };
  }
}
const rangeAdv = fixed([
  ['UTG raise แล้ว BB call flop ออก A♠ K♦ 5♣ โดยรวม range ของใครแข็งกว่า', ['UTG', 'BB', 'เท่ากัน', 'บอกไม่ได้ถ้าไม่เห็นไพ่'], 'UTG มี AA, KK, AK ครบ ส่วน BB มักจะ re-raise มือพวกนี้ไปแล้ว จากช่วงมือในตารางของเรา UTG มีส่วนแบ่งราว 62%', { board: ['As', 'Kd', '5c'] }],
  ['"Range advantage" หมายถึงอะไร', ['เฉลี่ยทุกมือที่แต่ละฝ่ายมีได้ ฝ่ายหนึ่งแข็งกว่า', 'ฝ่ายที่ถือมือแรงที่สุดอยู่ตอนนี้', 'ฝ่ายที่มีชิปมากกว่า', 'ฝ่ายที่ได้พูดทีหลัง'], 'คิดจากทุกมือที่แต่ละฝ่ายมีได้ ไม่ใช่ไพ่ที่ถืออยู่จริงในมือนั้น'],
]);
const nutAdv = fixed([
  ['UTG raise แล้ว BB call flop ออก 7♠ 6♦ 5♣ ข้อไหนถูก', ['โดยรวม UTG ยังนำเล็กน้อย แต่ BB มี straight มากกว่า', 'UTG นำทั้งโดยรวมและมี straight มากกว่า', 'BB นำโดยรวมมาก แต่ UTG มี straight มากกว่า', 'สองฝ่ายเท่ากันทุกด้าน'], 'คู่ใหญ่ทำให้ UTG ยังนำโดยรวมราว 54% แต่ BB มี 98 กับ 43 มากกว่า จากช่วงมือในตารางของเรา straight ของ BB มีราว 14 แบบ ของ UTG ราว 2 แบบ นี่คือ nut advantage', { board: ['7s', '6d', '5c'] }],
  ['ฝ่ายที่มี nut advantage มักทำอะไรได้มากกว่า', ['bet ใหญ่หรือ check-raise', 'bet เล็กเท่านั้น', 'fold บ่อยขึ้น', 'call อย่างเดียว'], 'มีมือแรงสุดมากกว่าจึงกดดันด้วยเงินก้อนใหญ่ได้ ส่วน range advantage มีผลกับความถี่ของการ bet มากกว่า'],
]);
const nashMeans = fixed([
  ['ทุกคนเล่นตาม Nash equilibrium แปลว่าอะไร', ['เปลี่ยนวิธีเล่นคนเดียวแล้วไม่ได้กำไรเพิ่ม', 'ทุกคนชนะเท่ากันทุกมือ', 'ได้กำไรสูงสุดจากคนที่เล่นพลาด', 'ไม่มีใคร bluff'], 'Nash คือจุดที่ไม่มีใครดีขึ้นจากการเปลี่ยนแผนฝ่ายเดียว ถ้าคู่แข่งเล่นพลาดชัดเจน การปรับไปเอาเปรียบจะได้มากกว่า'],
]);

// ---------- ระดับ 4 ----------
function bluffWorks(r) {
  const { pot, bet } = money(r), x = pct(breakEven(pot, bet));
  return { text: `river กองมี ${n0(pot)} คุณ bet ${n0(bet)} เป็น bluff ที่ไม่มีทางชนะถ้าโดน call คู่แข่งต้อง fold อย่างน้อยกี่เปอร์เซ็นต์ถึงเท่าทุน`, ...numbers(r, x, [pct(need(pot, bet)), 100 - x]), why: `เสี่ยง ${n0(bet)} เพื่อได้ ${n0(pot)} จึงต้องได้ผล ${n0(bet)} ÷ ${n0(pot + bet)} = ${x}% ของครั้ง` };
}
function mdf(r) {
  const { pot, bet } = money(r), x = pct(defend(pot, bet));
  return { text: `river กองมี ${n0(pot)} คู่แข่ง bet ${n0(bet)} ถ้าไม่อยากให้เขา bluff ด้วยไพ่อะไรก็กำไร คุณต้องสู้ต่ออย่างน้อยกี่เปอร์เซ็นต์ของ range`, ...numbers(r, x, [100 - x, pct(need(pot, bet))]), why: `${n0(pot)} ÷ (${n0(pot)} + ${n0(bet)}) = ${x}% เรียกว่า MDF เป็นเกณฑ์กลาง ถ้ารู้ว่าเขาแทบไม่ bluff ก็ fold มากกว่านี้ได้` };
}
const checkRaise = fixed([
  ['BB จะ check-raise เป็น bluff บน flop 9♠ 6♠ 2♦ มือไหนเหมาะที่สุด', ['8♠ 7♠', 'K♥ J♣', '9♥ 8♥', 'Q♦ 2♣'], '8♠7♠ ลุ้นได้ทั้ง flush และ straight โดน call ก็ยังมีทางชนะ KJ แทบไม่มีอะไรลุ้น ส่วน 98 กับ Q2 มีคู่อยู่แล้ว มักเอาไว้ call หรือ fold', { board: ['9s', '6s', '2d'] }],
  ['ถ้า check-raise flop เฉพาะเซ็ตกับสองคู่เท่านั้น คู่แข่งที่อ่านออกควรทำอะไร', ['fold มือกลางๆ ให้หมด', 'call ให้บ่อยขึ้น', 're-raise ด้วยมือกลางๆ', 'เล่นเหมือนเดิม'], 'ไม่มี bluff เลยก็ไม่มีเหตุผลให้เขาจ่าย จึงต้องมีมือลุ้นปนอยู่ในการ check-raise ด้วย'],
]);
const probe = fixed([
  ['คน raise ก่อน flop ได้พูดทีหลัง และ check ตามที่ flop แล้วคุณซึ่งพูดก่อน bet ที่ turn เรียกว่าอะไร', ['Probe bet', 'Continuation bet', 'Check-raise', 'Squeeze'], 'เขาไม่ bet ที่ flop มือแรงจึงมีน้อยลง การ bet ที่ turn จากคนที่พูดก่อนเรียกว่า probe'],
  ['ทำไม probe bet ที่ turn ถึงได้ผลบ่อย', ['เขา check ที่ flop จึงมักมีมือแรงน้อยลง', 'เพราะคุณได้พูดทีหลัง', 'เพราะ turn ทำให้ทุกคนแข็งขึ้น', 'เพราะเขาต้อง fold ตามกติกา'], 'มือแรงส่วนใหญ่มัก bet ตั้งแต่ flop ที่เหลือจึงเป็นมือกลางถึงอ่อน แต่คนที่ชอบดักก็ยังมีมือแรงอยู่'],
]);
function wwsf(r) {
  const saw = pick([200, 250, 400, 500], r), x = pick([34, 36, 38, 40], r), won = saw * x / 100;
  return { text: `เล่นมา 20,000 มือ เห็น flop ${saw * 10} ครั้ง ได้กองไป ${won * 10} ครั้ง WWSF เท่าไร และน่าจะบอกอะไร`, ...words([`${x}% น่าจะยอมแพ้หลัง flop ง่ายไป`, `${x}% น่าจะ bluff มากไป`, `${100 - x}% น่าจะ bluff มากไป`, `${100 - x}% กำลังดี`], r), why: `${won * 10} ÷ ${saw * 10} = ${x}% ค่าที่พบทั่วไปราว 45-50% ต่ำกว่านี้ชัดเจนมักแปลว่า fold หลัง flop มากไป ต้องดูหลายพันมือ และเปลี่ยนตามจำนวนคนที่เห็น flop` };
}

// ---------- ระดับ 5 ----------
function share(r) {
  const { pot, bet } = money(r), x = pct(bluffShare(pot, bet));
  return { text: `river กองมี ${n0(pot)} คุณ bet ${n0(bet)} ด้วยมือแรงสุดหรือ bluff เท่านั้น ในมือที่ bet ทั้งหมดควรเป็น bluff กี่เปอร์เซ็นต์ คู่แข่งถึง call หรือ fold ก็ได้เท่ากัน`, ...numbers(r, x, [pct(breakEven(pot, bet)), 50]), why: `เขา call ${n0(bet)} เพื่อชิง ${n0(pot + 2 * bet)} ต้องชนะ ${x}% สัดส่วน bluff จึงเท่ากับ ${x}% พอดี ยิ่ง bet ใหญ่ ยิ่ง bluff ได้มากขึ้น` };
}
function akq(r) {
  const { pot, bet } = money(r), q = r() < .5, x = pct(q ? breakEven(pot, bet) : defend(pot, bet));
  return { text: `เกมจำลอง: คุณได้ A หรือ Q อย่างละครึ่ง คู่แข่งถือ K เสมอ กองมี ${n0(pot)} คุณเลือก bet ${n0(bet)} หรือ check ถ้าได้ A คุณ bet ทุกครั้ง ตามทฤษฎี ${q ? 'เวลาได้ Q ควร bluff' : 'คู่แข่งที่ถือ K ควร call'} กี่เปอร์เซ็นต์`, ...numbers(r, x, [pct(need(pot, bet)), 100 - x]), why: q ? `ต้องให้ bluff เป็น ${pct(bluffShare(pot, bet))}% ของมือที่ bet ซึ่งเท่ากับ bluff Q ${n0(bet)} ÷ (${n0(pot)} + ${n0(bet)}) = ${x}% ของครั้ง` : `call ${n0(pot)} ÷ (${n0(pot)} + ${n0(bet)}) = ${x}% ทำให้การ bluff ด้วย Q ได้เท่ากับไม่ bluff พอดี` };
}
function exploit(r) {
  for (;;) {
    const { pot, bet } = money(r), even = bluffShare(pot, bet), value = pick([12, 16, 20, 24], r), bluffs = pick([2, 4, 6, 8, 12, 16, 20], r), x = bluffs / (value + bluffs);
    if (Math.abs(x - even) < .08) continue;
    return { text: `river กองมี ${n0(pot)} คู่แข่ง bet ${n0(bet)} คุณประเมินว่าเขามีมือแรง ${value} แบบ bluff ${bluffs} แบบ คุณมีมือที่ชนะแค่ bluff ควรทำอย่างไร`, ...yes('Call ทุกครั้ง', 'Fold ทุกครั้ง', x > even), why: `เขา bluff ${bluffs} ÷ ${value + bluffs} = ${pct(x)}% ส่วนคุณต้องชนะ ${pct(even)}% ${x > even ? 'เขา overbluff จึง call ได้กำไร' : 'เขา underbluff จึง fold'}` };
  }
}
function spew(r) {
  for (;;) {
    const { pot, bet } = money(r), f = pick([10, 20, 30, 40, 50, 60, 70], r), ev = Math.round(f / 100 * pot - (1 - f / 100) * bet);
    if (Math.abs(ev) < pot * .1) continue;
    const s = x => (x > 0 ? '+' : x < 0 ? '−' : '') + n0(Math.abs(x)), c = numbers(r, ev, [-ev, Math.round(f / 100 * pot), -bet], { gap: pot * .08, lo: -9999, hi: 9999, show: s });
    return { text: `river คุณไม่มีทางชนะถ้าโดน call กองมี ${n0(pot)} bluff ไป ${n0(bet)} คู่แข่งคนนี้ fold ${f}% ของครั้ง โดยเฉลี่ยได้หรือเสียเท่าไรเทียบกับยอมแพ้`, ...c, why: `${f}% × ${n0(pot)} − ${100 - f}% × ${n0(bet)} = ${s(ev)} ${ev < 0 ? 'bluff ใส่คนที่ไม่ fold แบบนี้คือ spew' : 'เขา fold บ่อยพอ จึงเป็น bluff ที่มีเหตุผล'}` };
  }
}

// ---------- ชุดโจทย์ ----------
export const LEVELS = [
  { rank, price, outs, chance, implied },
  { dominated, reverse, cbet, open, setMine },
  { nash, combos, rangeAdv, nutAdv, nashMeans },
  { bluffWorks, mdf, checkRaise, probe, wwsf },
  { share, akq, exploit, spew },
];
export const PER = 4, PASS = 3; // ระดับละกี่ข้อ ต้องถูกกี่ข้อถึงผ่าน
export const make = (level, type, r = Math.random) => ({ level, type, ...LEVELS[level][type](r) });
export const test = (r = Math.random) => LEVELS.flatMap((l, i) => mix(Object.keys(l), r).slice(0, PER).map(t => make(i, t, r)));
// ระดับ = ผ่านต่อกันจากระดับ 1 ขึ้นไปได้ถึงไหน ผ่านข้างบนแต่ข้างล่างไม่ผ่านยังไม่นับ
export function grade(questions, answers) {
  const by = LEVELS.map(() => 0);
  questions.forEach((q, i) => { if (answers[i] === q.right) by[q.level]++; });
  const stop = by.findIndex(n => n < PASS);
  return { by, level: stop < 0 ? LEVELS.length : stop };
}

// call หรือ fold: คู่แข่ง all-in เห็นไพ่เขา ตามอยู่ สูตรในหัวกับค่าจริงต้องได้คำตอบเดียวกัน
export function decide(r) {
  const call = r() < .5;
  for (;;) {
    const s = oddsSpot({ kind: 'price' }, r), cut = shortcut(s);
    if (s.right !== call || !cut || cut.outs < 3 || cut.outs > 15) continue;
    const both = s.board.length === 3, guess = quick(cut.outs, both) / 100;
    if (Math.abs(s.chance - s.need) < .04 || (guess > s.need) !== s.right || Math.abs(guess - s.need) < .02 || Math.abs(guess - s.chance) > .06) continue;
    return { text: `กองมี ${n0(s.pot)} คู่แข่ง all-in ${n0(s.bet)} ${both ? 'ถ้า call ได้เห็นอีกสองใบ' : 'เหลือไพ่อีกใบเดียว'} จะทำอย่างไร`, cards: s.cards, other: s.other, board: s.board, outs: outsOf(s.cards, s.other, s.board).win, ...yes('Call', 'Fold', s.right), why: `${cut.outs} outs × ${both ? 4 : 2}${both && cut.outs > 8 ? ` − ${cut.outs - 8}` : ''} ≈ ${pct(guess)}% (ค่าจริง ${pct(s.chance)}%) ราคาที่ต้องจ่าย ${n0(s.bet)} ÷ ${n0(s.pot + 2 * s.bet)} = ${pct(s.need)}% โอกาส${s.right ? 'มากกว่า' : 'น้อยกว่า'}ราคา จึง ${s.right ? 'call' : 'fold'}` };
  }
}
export const STEPS = { outs, chance, price, decide, mixed: r => pick([outs, chance, price, decide], r)(r) };
export const SET = 10, GOOD = 8, SECONDS = 25;
export const drill = (id, r = Math.random) => Array.from({ length: SET }, () => STEPS[id](r));

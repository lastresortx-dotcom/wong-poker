// เจอคนเปิด raise มาก่อน (facing RFI) ควร raise กลับ call หรือ fold: ตารางแนวทาง ไม่ได้คำนวณเอง
// ความกว้างของแต่ละช่องเทียบกับตัวเลขของ solver ที่เผยแพร่ไว้ (ทัวร์ 40 BB มี ante กับ cash 100 BB) ทดสอบใน test/coach.test.mjs
import { range } from './train.js';
import { BBCALL } from './river.js';

// [raise กลับ, raise หรือ call ก็ได้, call, ก้ำกึ่ง] มือที่ไม่อยู่ในนี้ = fold
// ชั้นแรก: เรานั่งไหน (ip = ก่อน BTN) ชั้นสอง: คนเปิดนั่งไหน (early = มีคนข้างหลัง 5 คนขึ้นไป, mid = 4, co = 3, btn = 2 หรือ SB)
const CHART = {
  tour: {
    ip: {
      early: ['KK+ AKs', 'QQ-99 AKo AQs-ATs KQs-KTs QJs AQo', '88-77 JTs', '66-55 A9s-A8s A5s-A4s K9s QTs T9s AJo KQo'],
      mid: ['QQ+ AKs AKo', 'JJ-88 AQs-A9s KQs-KTs QJs-QTs JTs AQo-AJo KQo', '77-66 T9s', '55-44 A8s-A7s A5s-A3s K9s Q9s J9s 98s ATo KJo'],
    },
    btn: {
      early: ['KK+ AKs', 'QQ-99 AKo AQs-ATs KQs-KTs QJs AQo', '88-55 A9s-A8s A5s QTs JTs T9s 98s AJo KQo', '44-22 A7s-A6s A4s-A2s K9s-K8s Q9s J9s T8s 87s 76s ATo KJo QJo'],
      mid: ['QQ+ AKs AKo', 'JJ-88 AQs-ATs A5s KQs-KTs QJs-QTs JTs AQo-AJo KQo', '77-44 A9s-A6s A4s-A3s K9s Q9s J9s T9s 98s 87s ATo KJo', '33-22 A2s K8s-K6s Q8s J8s T8s 97s 76s 65s A9o KTo QJo QTo JTo'],
      co: ['JJ+ AKs-AQs AKo', 'TT-77 AJs-A9s A5s-A4s KQs-K9s QJs-QTs JTs T9s AQo-AJo KQo', '66-22 A8s-A6s A3s-A2s Q9s J9s T8s 98s 87s 76s ATo KJo QJo', 'K8s-K5s Q8s J8s 97s 86s 65s 54s A9o-A8o KTo QTo JTo'],
    },
    sb: {
      early: ['KK+ AKs', 'QQ-TT AKo AQs-AJs KQs AQo', '99-22 ATs-A7s A5s-A4s KJs-K9s QJs-Q9s JTs-J9s T9s 98s AJo KQo', 'A6s A3s-A2s K8s T8s 87s 76s 65s ATo KJo'],
      mid: ['QQ+ AKs AKo', 'JJ-88 AQs-ATs KQs-KTs QJs AQo-AJo KQo', '77-22 A9s-A2s K9s QTs-Q9s JTs-J9s T9s-T8s 98s 87s 76s', 'K8s-K6s Q8s J8s 97s 65s 54s ATo KJo QJo'],
      co: ['JJ+ AKs-AQs AKo-AQo', 'TT-77 AJs-A8s A5s KQs-KTs QJs-QTs JTs AJo KQo', '66-22 A7s-A6s A4s-A2s K9s-K8s Q9s J9s T9s-T8s 98s 87s 76s 65s ATo KJo', 'K7s-K5s Q8s J8s 97s 86s 54s A9o-A8o A5o KTo QJo QTo JTo'],
      btn: ['TT+ AKs-AJs KQs AKo-AQo', '99-55 ATs-A8s A5s-A4s KJs-KTs QJs-QTs JTs-J9s T9s AJo-ATo KQo-KJo', '44-22 A7s-A6s A3s-A2s K9s-K7s Q9s T8s 98s 87s 76s 65s QJo', 'K6s-K4s Q8s-Q7s J8s 97s 86s 75s 54s A9o-A7o A5o KTo-K9o QTo JTo'],
    },
    bb: { early: ['KK+ AKs', 'QQ-TT AKo AQs-ATs KQs AQo'], late: ['QQ+ AKs AKo', 'JJ-88 AQs-A9s A5s KQs-KTs QJs JTs AQo-AJo KQo'], btn: ['JJ+ AKs-AQs AKo', 'TT-77 AJs-A8s A5s-A3s KQs-K9s QJs-Q9s JTs-J9s T9s AQo-ATo KQo-KJo'] },
  },
  cash: {
    ip: {
      early: ['QQ+ AKs AKo', 'JJ-TT AQs-ATs KQs-KJs AQo', '99-88', '77-55 A9s A5s-A4s KTs QJs-QTs JTs T9s 98s AJo KQo'],
      mid: ['QQ+ AKs-AQs AKo', 'JJ-99 AJs-ATs KQs-KTs AQo KQo', '88-77 QJs JTs', '66-44 A9s A5s-A3s K9s QTs T9s 98s 87s AJo KJo'],
    },
    btn: {
      early: ['QQ+ AKs AKo', 'JJ-99 AQs-ATs A5s KQs-KTs AQo', '88-55 QJs-QTs JTs T9s 98s', '44-22 A9s-A8s A4s-A3s K9s J9s 87s 76s 65s AJo KQo'],
      mid: ['QQ+ AKs-AQs AKo', 'JJ-88 AJs-ATs A5s-A4s KQs-KTs QJs AQo KQo', '77-44 A9s-A8s K9s QTs-Q9s JTs-J9s T9s 98s 87s 76s', '33-22 A7s-A6s A3s-A2s K8s T8s 65s 54s AJo KJo QJo'],
      co: ['JJ+ AKs-AQs AKo-AQo', 'TT-88 AJs-A9s A5s-A4s KQs-KTs QJs-QTs JTs AJo KQo', '77-44 A8s-A7s K9s Q9s J9s T9s-T8s 98s 87s 76s 65s KJo', '33-22 A6s A3s-A2s K8s-K6s Q8s J8s 97s 86s 54s ATo KTo QJo'],
    },
    sb: {
      early: ['QQ+ AKs AKo', 'JJ-TT AQs-AJs KQs AQo', '99-66', '55-44 ATs-A9s A5s-A4s KJs-KTs QJs-QTs JTs T9s'],
      mid: ['QQ+ AKs-AQs AKo', 'JJ-99 AJs-ATs KQs-KJs AQo', '88-66 QJs JTs', '55-44 A9s A5s-A4s KTs QTs T9s 98s AJo KQo'],
      co: ['JJ+ AKs-AQs AKo-AQo', 'TT-99 AJs-ATs A5s-A4s KQs-KTs QJs AJo KQo', '88-66 QTs JTs T9s', '55-22 A9s-A8s A3s-A2s K9s Q9s J9s T8s 98s 87s 76s ATo KJo'],
      btn: ['TT+ AKs-AJs KQs AKo-AQo', '99-77 ATs-A9s A5s-A3s KJs-K9s QJs-QTs JTs T9s AJo KQo', '66-55 98s', '44-22 A8s-A6s A2s K8s-K7s Q9s J9s T8s 87s 76s 65s ATo KJo QJo'],
    },
    bb: { early: ['QQ+ AKs AKo', 'JJ AQs-AJs A5s-A4s KQs AQo'], late: ['QQ+ AKs AKo', 'JJ-TT AQs-ATs A5s-A4s KQs-KTs QJs AQo KQo'], btn: ['JJ+ AKs-AQs AKo-AQo', 'TT-99 AJs-ATs A5s-A3s KQs-KTs QJs-QTs JTs AJo KQo'] },
  },
};

// BB ลงไปแล้ว 1 BB จึงตามได้กว้างกว่าทุกตำแหน่ง ขนาดที่เขาเปิดมีผลมาก: ทัวร์เปิดเล็ก (ไม่ถึง 2.8 BB) ใช้ตารางนี้ ใหญ่กว่านั้นใช้ BBCALL ที่แคบกว่า
const BBSMALL = {
  early: ['99-22 A9s-A2s KJs-K2s QJs-Q6s J7s+ T7s+ 96s+ 85s+ 74s+ 64s+ 53s+ 43s AJo-A9o KQo-KTo QTo+ JTo', 'Q5s-Q2s J6s-J4s T6s 95s 84s 63s 52s 42s 32s A8o-A2o K9o-K7o Q9o-Q8o J9o-J8o T9o-T8o 98o-97o 87o 76o J3s-J2s T5s 94s 73s'],
  late: ['77-22 A8s-A2s K9s-K2s QTs-Q2s J5s+ T6s+ 95s+ 85s+ 74s+ 63s+ 53s+ 43s ATo-A5o KJo-K9o QJo-Q9o J9o+ T9o 98o', 'J4s-J2s T5s-T2s 94s 84s 73s 62s 52s 42s 32s A4o-A2o K8o-K2o Q8o-Q7o J8o-J7o T8o-T7o 97o 87o-86o 76o 65o 93s 83s'],
  btn: ['66-22 A7s-A2s K8s-K2s Q8s-Q2s J8s-J2s T8s-T4s 94s+ 84s+ 73s+ 63s+ 52s+ 42s+ A9o-A2o KTo-K5o QJo-Q8o J8o+ T8o+ 97o+ 87o 76o', 'T3s-T2s 93s-92s 83s-82s 72s 62s 32s K4o-K2o Q7o-Q4o J7o-J6o T7o-T6o 96o 86o 75o 65o 54o'],
};
const BBMORE = { early: 'K8s-K6s Q8s J8s 75s 64s ATo KJo', late: 'Q7s-Q5s J7s T7s 85s 74s 43s A8o-A7o A5o K9o J9o T9o', btn: '' }; // cash: ก้ำกึ่งเพิ่มจาก BBCALL

const NAMES = ['raise', 'both', 'call', 'any'], made = new Map(), ORDER = ['early', 'mid', 'co', 'btn'];
export const spotOf = behind => ORDER[Math.max(0, 5 - Math.max(behind, 2))] || 'early';
export const wider = spot => ORDER[ORDER.indexOf(spot) + 1] || null;

// คำตอบของมือ 169 แบบ: raise / both / call / any / fold (null = ไม่มีคนนั่งแบบนี้ เช่น ip เจอ CO เปิด)
// size = เขาเปิดกี่ BB เปิดใหญ่กว่าปกติให้ใช้ตารางที่แน่นขึ้นหนึ่งขั้น
export function defend(game, seat, spot, size = 2.3) {
  const bb = seat === 'bb', big = size > (bb && game === 'tour' ? 3.6 : 3.3), small = bb && game === 'tour' && size < 2.8, at = big ? ORDER[Math.max(0, ORDER.indexOf(spot) - 1)] : spot, key = [game, seat, at, small].join();
  if (!bb && !CHART[game][seat][spot]) return null;
  if (!made.has(key)) {
    const k = bb ? { early: 'early', mid: 'late', co: 'late', btn: 'btn' }[at] : at, row = CHART[game][seat][k];
    const sets = row && [...row.map(range), ...(small ? BBSMALL[k].map(range) : bb ? [BBCALL[game][k][0], new Set([...BBCALL[game][k][1], ...(game === 'cash' ? range(BBMORE[k]) : [])])] : [])];
    made.set(key, sets ? Array.from({ length: 169 }, (_, h) => NAMES[sets.findIndex(s => s.has(h))] || 'fold') : null);
  }
  return made.get(key);
}

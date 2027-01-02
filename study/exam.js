// ตัวแบบประเมิน 20 ข้อ ใช้ทั้งในโปรแกรมฝึก (app.js) และหน้าแบบประเมินบนเว็บ (level.js)
import { PASS, PER, grade, test } from './questions.js';
import { LEVEL_TEXT, RESULT } from './text.js';

export const SIGN = { s: '♠', h: '♥', d: '♦', c: '♣' }, SUIT = { s: 'โพดำ', h: 'โพแดง', d: 'ข้าวหลามตัด', c: 'ดอกจิก' };
export const card = c => `<span class="card ${c[1]}" role="img" aria-label="${c[0].replace('T', '10')} ${SUIT[c[1]]}">${c[0].replace('T', '10')}<i>${SIGN[c[1]]}</i></span>`;
export const group = (name, l) => l?.length ? `<div><small>${name}</small><div class="set">${l.map(card).join('')}</div></div>` : '';
export const table = (q, tiny) => q.cards || q.board ? `<div class="cards ${tiny ? 'tiny' : ''}">${group('ไพ่ของคุณ', q.cards)}${group('คู่แข่ง', q.other)}${group('ไพ่กลาง', q.board)}</div>` : '';
export const pips = (n, all) => `<span class="pips" role="img" aria-label="ถูก ${n} จาก ${all}">${Array.from({ length: all }, (_, i) => `<i class="${i < n ? 'ok' : ''}"></i>`).join('')}</span>`;
export const why = q => `<p>${q.why}</p>${q.outs ? `<div class="tiny"><div class="set">${q.outs.map(card).join('')}</div></div>` : ''}`;
export const picks = q => `<div class="picks ${q.choices.every(c => c.length < 15) ? 'short' : ''}">${q.choices.map((c, k) => `<button data-k="${k}">${c}</button>`).join('')}</div>`;

export const review = (qs, got) => `<div class="review">${qs.map((q, i) => { const ok = got[i] === q.right; return `<details><summary><b class="${ok ? 'ok' : 'no'}">${ok ? 'ถูก' : got[i] < 0 ? 'ข้าม' : 'ผิด'}</b> ${q.level == null ? '' : `ระดับ ${q.level + 1}: `}${q.text}</summary><div>${table(q, true)}<p>คำตอบ: <b class="ok">${q.choices[q.right]}</b>${ok || got[i] < 0 ? '' : ` คุณตอบ ${q.choices[got[i]]}`}</p>${why(q)}</div></details>`; }).join('')}</div>`;

// show(html, { selector: เมื่อกด }, ปุ่มลัด) เป็นของหน้าที่เรียก จบแล้วเรียก done({ at, by, level, qs, got })
export function exam(show, quit, done) {
  const qs = test(), got = [];
  const ask = () => {
    const i = got.length, q = qs[i];
    if (!q) return done({ at: Date.now(), ...grade(qs, got), qs, got });
    const next = k => { got.push(k); ask(); };
    show(`<div class="head"><span>ข้อ ${i + 1} จาก ${qs.length}</span><button class="plain" id="quit">เลิกทำ</button></div><div class="prog"><i style="width:${i / qs.length * 100}%"></i></div>
      <div class="stack"><h2>${q.text}</h2>${table(q)}${picks(q)}<button class="plain" id="skip">ไม่แน่ใจ ข้ามข้อนี้</button></div>`, { '#quit': quit, '#skip': () => next(-1), '[data-k]': d => next(+d.k) },
    e => { if (q.choices[e.key - 1]) next(e.key - 1); });
  };
  ask();
}
// หน้าผล how = ฝึกต่อยังไง, buttons = ปุ่มของหน้าที่เรียก
export function resultHtml(t, { how, buttons, extra = '' }) {
  const gap = t.by.some((n, i) => i > t.level && n >= PASS), l = LEVEL_TEXT[t.level];
  return `<p class="dim">${t.level ? 'คุณอยู่ระดับ' : 'คุณอยู่'}</p><h1 class="score">${t.level || 'ก่อนระดับ 1'}</h1>
    <h2 style="margin-top:8px">${t.level ? LEVEL_TEXT[t.level - 1].name : 'กำลังเริ่มต้น'}</h2><p>${RESULT[t.level]}</p>
    <ol class="ladder">${LEVEL_TEXT.map((x, i) => `<li><details style="--n:1" class="${i < t.level ? 'on' : ''}"><summary><b>${i + 1}</b><span>${x.name}</span>${pips(t.by[i], PER)}</summary><dl>${x.terms.map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join('')}</dl></details></li>`).join('')}</ol>
    <p class="dim small">ผ่านหนึ่งระดับเมื่อถูก ${PASS} จาก ${PER} ข้อ และนับต่อกันจากระดับ 1${gap ? ` ระดับที่สูงกว่านี้คุณผ่านบางส่วนแล้ว แต่ระดับ ${t.level + 1} ยังมีช่องว่าง` : ''}</p>
    ${l ? `<section><h2>ฝึกต่อ: ระดับ ${t.level + 1} ${l.name}</h2><p style="margin:6px 0 14px">${how}</p></section>` : ''}
    <div class="row">${buttons}</div>${extra}
    ${t.qs ? `<section><h2>เฉลยทุกข้อ</h2>${review(t.qs, t.got)}</section>` : ''}`;
}

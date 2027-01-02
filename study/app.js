// หน้าจอวัดระดับและแบบฝึกหัด โจทย์มาจาก questions.js ข้อความมาจาก text.js ผลเก็บในเบราว์เซอร์เครื่องนี้เท่านั้น
import { GOOD, PASS, PER, SECONDS, SET, drill, grade, test } from './questions.js';
import { LESSON, LEVEL_TEXT, RESULT } from './text.js';

const app = document.getElementById('study'), bots = document.getElementById('app'), KEY = 'poker-study', SITE = 'https://lastresortx-dotcom.github.io/wong-poker/';
let mem = {};
const load = () => { try { mem = JSON.parse(localStorage.getItem(KEY)) || mem; } catch { /* โหมดส่วนตัว ใช้ในหน้านี้อย่างเดียว */ } return { tests: [], steps: {}, ...mem }; };
const save = s => { mem = s; try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* เก็บไม่ได้ก็ยังเล่นได้ */ } };
const SIGN = { s: '♠', h: '♥', d: '♦', c: '♣' }, SUIT = { s: 'โพดำ', h: 'โพแดง', d: 'ข้าวหลามตัด', c: 'ดอกจิก' };
const card = c => `<span class="card ${c[1]}" role="img" aria-label="${c[0].replace('T', '10')} ${SUIT[c[1]]}">${c[0].replace('T', '10')}<i>${SIGN[c[1]]}</i></span>`;
const group = (name, l) => l?.length ? `<div><small>${name}</small><div class="set">${l.map(card).join('')}</div></div>` : '';
const table = (q, tiny) => q.cards || q.board ? `<div class="cards ${tiny ? 'tiny' : ''}">${group('ไพ่ของคุณ', q.cards)}${group('คู่แข่ง', q.other)}${group('ไพ่กลาง', q.board)}</div>` : '';
const pips = (n, all) => `<span class="pips" role="img" aria-label="ถูก ${n} จาก ${all}">${Array.from({ length: all }, (_, i) => `<i class="${i < n ? 'ok' : ''}"></i>`).join('')}</span>`;
const why = q => `<p>${q.why}</p>${q.outs ? `<div class="tiny"><div class="set">${q.outs.map(card).join('')}</div></div>` : ''}`;
let clock = null, keys = null;
function show(html, on = {}) {
  clearInterval(clock); keys = null;
  app.innerHTML = html;
  for (const [sel, f] of Object.entries(on)) app.querySelectorAll(sel).forEach(el => el.addEventListener('click', () => f(el.dataset)));
  scrollTo(0, 0);
  const h = app.querySelector('h1, h2'); if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); }
}
addEventListener('keydown', e => { if (keys && !e.ctrlKey && !e.metaKey && !e.altKey && !e.repeat) keys(e); });
const day = at => new Date(at).toLocaleDateString('th-TH', { day: 'numeric', month: 'short' });

// สองโหมดในโปรแกรมเดียว: แบบฝึกหัด (#study) กับซ้อมกับบอท (#app จาก practice/app.js)
function go(where) { app.hidden = where !== 'study'; bots.hidden = !app.hidden; if (where === 'study') home(); else { clearInterval(clock); keys = null; scrollTo(0, 0); } }
window.studyTabs = on => {
  const nav = document.createElement('nav'); nav.className = 'tabs'; nav.setAttribute('aria-label', 'เลือกโหมด');
  for (const [id, name] of [['study', 'วัดระดับและฝึก'], ['bots', 'ซ้อมกับบอท']]) { const b = document.createElement('button'); b.textContent = name; b.dataset.tab = id; if (id === on) b.setAttribute('aria-current', 'page'); b.addEventListener('click', () => go(id)); nav.append(b); }
  return nav;
};
function home() {
  const s = load(), last = s.tests.at(-1);
  show(`
    <h1>${last ? last.level ? `คุณอยู่ระดับ ${last.level}` : 'คุณอยู่ก่อนระดับ 1' : 'คุณเล่นโป๊กเกอร์อยู่ระดับไหน'}</h1>
    <p class="dim" style="margin-top:8px">${last ? RESULT[last.level] : `ตอบ ${LEVEL_TEXT.length * PER} ข้อ ราว 8 นาที แล้วดูว่าควรฝึกอะไรต่อ`}</p>
    <ol class="ladder">${LEVEL_TEXT.map((l, i) => `<li><details style="--n:${i + 1}" class="${last && i < last.level ? 'on' : ''} ${last && i + 1 === last.level ? 'me' : ''}">
      <summary><b>${i + 1}</b><span>${l.name}</span>${last ? pips(last.by[i], PER) : '<small class="dim">ดูหัวข้อ</small>'}</summary>
      <dl>${l.terms.map(([t, d]) => `<div><dt>${t}</dt><dd>${d}</dd></div>`).join('')}<div class="how"><dt>ฝึกยังไง</dt><dd>${l.how}</dd></div></dl></details></li>`).join('')}</ol>
    <div class="row"><button class="main" id="start">${last ? 'วัดระดับอีกครั้ง' : 'เริ่มวัดระดับ'}</button>${last ? '<button id="old">ดูเฉลยครั้งล่าสุด</button>' : ''}</div>
    ${s.tests.length > 1 ? `<p class="dim small" style="margin-top:12px">ที่ผ่านมา: ${s.tests.slice(-6).map(t => `${day(t.at)} ระดับ ${t.level}`).join(', ')}</p>` : ''}
    <section><h2>แบบฝึกหัด: outs และ pot odds</h2><p class="dim">ชุดละ ${SET} ข้อ โจทย์ใหม่ทุกครั้ง ได้ ${GOOD} ข้อขึ้นไปค่อยไปขั้นถัดไป</p>
    <ol class="steps">${Object.entries(LESSON).map(([id, [name, sub]]) => { const b = s.steps[id]; return `<li><button data-step="${id}"><b>${name}</b><span class="dim">${sub}</span><span class="got ${b?.best >= GOOD ? 'ok' : 'dim'}">${b ? `ดีที่สุด ${b.best}/${SET}` : 'ยังไม่เริ่ม'}</span></button></li>`; }).join('')}</ol>
    <p class="dim small" style="margin-top:14px">หัวข้ออื่นยังไม่มีแบบฝึกหัดในหน้านี้ ระหว่างนี้ใช้แท็บ "ฝึก" ใน <a href="${SITE}">The Final Table</a> ได้</p></section>
    <section><h2>เอาไปใช้ตอนเล่น</h2><p class="dim" style="margin:4px 0 14px">ลงทัวร์กับบอท แล้วตั้งคำแนะนำเป็น "ให้ตัดสินใจเองก่อน" จบทัวร์จะเห็นว่าตาไหนเสียมากสุด</p><button data-bots>ไปซ้อมกับบอท</button></section>
    <p class="dim small" style="margin-top:36px">แบบทดสอบวัดความรู้ ไม่ได้วัดการเล่นจริง ผลเก็บไว้ในเบราว์เซอร์เครื่องนี้เท่านั้น</p>`, {
    '[data-bots]': () => go('bots'), '#start': exam, '#old': () => result(last), '[data-step]': d => lesson(d.step),
  });
  app.prepend(window.studyTabs('study'));
}

function exam() {
  const qs = test(), got = [];
  const ask = () => {
    const i = got.length, q = qs[i];
    if (!q) {
      const g = grade(qs, got), t = { at: Date.now(), ...g, qs, got }, s = load();
      s.tests = [...s.tests.map(({ qs: _, got: __, ...x }) => x), t].slice(-50); save(s);
      return result(t);
    }
    const next = k => { got.push(k); ask(); };
    show(`<div class="head"><span>ข้อ ${i + 1} จาก ${qs.length}</span><button class="plain" id="quit">เลิกทำ</button></div><div class="prog"><i style="width:${i / qs.length * 100}%"></i></div>
      <div class="stack"><h2>${q.text}</h2>${table(q)}${picks(q)}<button class="plain" id="skip">ไม่แน่ใจ ข้ามข้อนี้</button></div>`, { '#quit': home, '#skip': () => next(-1), '[data-k]': d => next(+d.k) });
    keys = e => { if (q.choices[e.key - 1]) next(e.key - 1); };
  };
  ask();
}
const picks = q => `<div class="picks ${q.choices.every(c => c.length < 15) ? 'short' : ''}">${q.choices.map((c, k) => `<button data-k="${k}">${c}</button>`).join('')}</div>`;

const review = (qs, got) => `<div class="review">${qs.map((q, i) => { const ok = got[i] === q.right; return `<details><summary><b class="${ok ? 'ok' : 'no'}">${ok ? 'ถูก' : got[i] < 0 ? 'ข้าม' : 'ผิด'}</b> ${q.level == null ? '' : `ระดับ ${q.level + 1}: `}${q.text}</summary><div>${table(q, true)}<p>คำตอบ: <b class="ok">${q.choices[q.right]}</b>${ok || got[i] < 0 ? '' : ` คุณตอบ ${q.choices[got[i]]}`}</p>${why(q)}</div></details>`; }).join('')}</div>`;

function result(t) {
  const gap = t.by.some((n, i) => i > t.level && n >= PASS), l = LEVEL_TEXT[t.level];
  show(`<p class="dim">${t.level ? 'คุณอยู่ระดับ' : 'คุณอยู่'}</p><h1 class="score">${t.level || 'ก่อนระดับ 1'}</h1>
    <h2 style="margin-top:8px">${t.level ? LEVEL_TEXT[t.level - 1].name : 'กำลังเริ่มต้น'}</h2><p>${RESULT[t.level]}</p>
    <ol class="ladder">${LEVEL_TEXT.map((x, i) => `<li><details style="--n:1" class="${i < t.level ? 'on' : ''}"><summary><b>${i + 1}</b><span>${x.name}</span>${pips(t.by[i], PER)}</summary><dl>${x.terms.map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join('')}</dl></details></li>`).join('')}</ol>
    <p class="dim small">ผ่านหนึ่งระดับเมื่อถูก ${PASS} จาก ${PER} ข้อ และนับต่อกันจากระดับ 1${gap ? ` ระดับที่สูงกว่านี้คุณผ่านบางส่วนแล้ว แต่ระดับ ${t.level + 1} ยังมีช่องว่าง` : ''}</p>
    ${l ? `<section><h2>ฝึกต่อ: ระดับ ${t.level + 1} ${l.name}</h2><p style="margin:6px 0 14px">${l.how}</p></section>` : ''}
    <div class="row">${l?.go ? `<button class="main" id="go">เริ่มแบบฝึกหัด</button>` : ''}<button id="home">กลับหน้าแรก</button></div>
    ${t.qs ? `<section><h2>เฉลยทุกข้อ</h2>${review(t.qs, t.got)}</section>` : ''}`, { '#home': home, '#go': () => lesson(l.go) });
}

function lesson(id) {
  const [name, , body] = LESSON[id];
  show(`<button class="plain" id="home" style="padding-left:0">กลับหน้าแรก</button><h1>${name}</h1><div class="lesson">${body}</div><button class="main" id="go">เริ่มทำ ${SET} ข้อ</button>`, { '#home': home, '#go': () => practice(id, drill(id)) });
}

// again = ทำเฉพาะข้อที่พลาด ไม่นับเป็นคะแนนดีที่สุด
function practice(id, qs, again = false) {
  const got = [], timed = id === 'mixed' && !again;
  const ask = () => {
    const i = got.length, q = qs[i];
    if (!q) return finish();
    show(`<div class="head"><span>${LESSON[id][0]} ข้อ ${i + 1} จาก ${qs.length}</span><button class="plain" id="quit">เลิกทำ</button></div><div class="prog ${timed ? 'time' : ''}"><i style="width:${timed ? 100 : i / qs.length * 100}%"></i></div>
      <div class="stack"><h2>${q.text}</h2>${table(q)}${picks(q)}<div id="after" aria-live="polite"></div></div>`, { '#quit': home, '[data-k]': d => answer(+d.k) });
    const answer = k => {
      if (got.length > i) return;
      clearInterval(clock); got.push(k);
      const ok = k === q.right, b = [...app.querySelectorAll('[data-k]')];
      b.forEach(x => { x.disabled = true; }); b[q.right].classList.add('right'); if (!ok && k >= 0) b[k].classList.add('wrong');
      const box = app.querySelector('#after');
      box.innerHTML = `<div class="why"><b class="${ok ? 'ok' : 'no'}">${ok ? 'ถูก' : k < 0 ? 'หมดเวลา' : 'ยังไม่ถูก'}</b>${why(q)}<button class="main" id="next">${i + 1 < qs.length ? 'ข้อต่อไป' : 'ดูผล'}</button></div>`;
      const n = box.querySelector('#next'); n.addEventListener('click', ask); n.focus({ preventScroll: true }); n.scrollIntoView({ block: 'nearest' });
    };
    keys = e => { if (q.choices[e.key - 1]) answer(e.key - 1); };
    if (timed) {
      const end = Date.now() + SECONDS * 1000, bar = app.querySelector('.prog i');
      clock = setInterval(() => { const left = end - Date.now(); bar.style.width = Math.max(0, left / SECONDS / 10) + '%'; if (left <= 0) answer(-1); }, 250);
    }
  };
  const finish = () => {
    const n = qs.filter((q, i) => got[i] === q.right).length, miss = qs.filter((q, i) => got[i] !== q.right), ids = Object.keys(LESSON), next = ids[ids.indexOf(id) + 1];
    if (!again) { const s = load(), b = s.steps[id] || { best: 0, n: 0 }; s.steps[id] = { best: Math.max(b.best, n), n: b.n + 1 }; save(s); }
    const good = !again && n >= GOOD;
    show(`<p class="dim">${LESSON[id][0]}</p><h1 class="score">${n}/${qs.length}</h1><p style="margin:10px 0 18px">${again ? miss.length ? 'ยังเหลือข้อที่พลาดอยู่ ดูเฉลยแล้วลองอีกครั้ง' : 'แก้ข้อที่พลาดได้ครบแล้ว' : good ? next ? 'ผ่านขั้นนี้แล้ว' : 'ทำได้ทันเวลา ลองวัดระดับอีกครั้งได้เลย' : `ต้องได้ ${GOOD} ข้อถึงจะผ่าน ดูเฉลยข้อที่พลาดก่อนทำชุดใหม่`}</p>
      <div class="row">${good ? next ? `<button class="main" id="up">ไปขั้น "${LESSON[next][0]}"</button>` : '<button class="main" id="bots">ลองใช้กับบอท</button>' : ''}${miss.length ? `<button id="fix" class="${good ? '' : 'main'}">ทำข้อที่พลาดอีกครั้ง</button>` : ''}<button id="more">ทำชุดใหม่</button><button id="home">กลับหน้าแรก</button></div>
      <section><h2>เฉลยทุกข้อ</h2>${review(qs, got)}</section>`, { '#up': () => lesson(next), '#bots': () => go('bots'), '#fix': () => practice(id, miss, true), '#more': () => practice(id, drill(id)), '#home': home });
  };
  ask();
}
go('study');

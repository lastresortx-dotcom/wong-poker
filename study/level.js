// หน้าแบบประเมินบนเว็บ (/level/) สมาชิกที่ login แล้วทำได้ ผลส่งให้ผู้ดูแล
import { exam, resultHtml } from './exam.js';
import { LEVELS, PER } from './questions.js';
import { LEVEL_TEXT } from './text.js';
import { sender, sheet } from './send.js';
import * as cloud from '../js/cloud.js';
import { random } from '../js/store.js';

const app = document.getElementById('study'), SITE = '../';
let keys = null;
function show(html, on = {}, press = null) {
  keys = press; app.innerHTML = html;
  for (const [sel, f] of Object.entries(on)) app.querySelectorAll(sel).forEach(el => el.addEventListener('click', () => f(el.dataset)));
  scrollTo(0, 0);
  const t = app.querySelector('h1, h2'); if (t) { t.tabIndex = -1; t.focus({ preventScroll: true }); }
}
addEventListener('keydown', e => { if (keys && !e.ctrlKey && !e.metaKey && !e.altKey && !e.repeat) keys(e); });

const HOW = ['ในแท็บ "ฝึก" ของเว็บมีชุด "อ่าน odds" ให้ฝึกนับ outs และดูว่า call คุ้มไหม'];
const ladder = () => `<ol class="ladder plainladder">${LEVEL_TEXT.map((l, i) => `<li style="--n:${i + 1}"><b>${i + 1}</b><span>${l.name}</span></li>`).join('')}</ol>`;
const title = `<h1>คุณเล่นโป๊กเกอร์อยู่ระดับไหน</h1><p class="dim" style="margin-top:8px">${LEVELS.length * PER} ข้อ ราว 8 นาที ทำเสร็จเห็นระดับและเฉลยทุกข้อ</p>`;
function home() {
  if (!cloud.me) return login();
  show(`${title}${ladder()}<div class="stack"><p>ทำในชื่อ <b id="who"></b></p>
    <p class="dim small">สมาชิกทุกคนเห็นชื่อ ระดับ คะแนน และเวลาของครั้งที่ดีที่สุดในอันดับ ผู้ดูแลเห็นทุกครั้งและหัวข้อที่พลาดด้วย ข้อไหนไม่แน่ใจกดข้ามได้ ผลจะตรงกว่าเดา</p>
    <div><button class="main" id="start">เริ่มทำ</button></div></div><section id="rank"></section>`, { '#start': () => {
    const from = Date.now(); exam(show, home, t => { const id = random(16), data = sheet(t, (Date.now() - from) / 1000); result(t, sender(() => cloud.sendLevel(id, data))); });
  } });
  app.querySelector('#who').textContent = cloud.me.name;
  drawRank();
}
async function drawRank() {
  const box = app.querySelector('#rank'); box.innerHTML = '<h2>อันดับของกลุ่ม</h2><p class="dim">กำลังโหลด</p>';
  const say = text => { const p = document.createElement('p'); p.className = 'dim'; p.textContent = text; box.querySelector('p').replaceWith(p); };
  let list;
  try { list = await cloud.levelRank(); } catch (e) { if (!e.code) console.error(e); return say('โหลดอันดับไม่ได้ ลองเปิดหน้านี้ใหม่'); }
  if (!list.length) return say('ยังไม่มีคนทำ เป็นคนแรกได้เลย');
  box.innerHTML = '<h2>อันดับของกลุ่ม</h2><p class="dim small">นับครั้งที่ดีที่สุดของแต่ละคน ดูระดับก่อน แล้วจำนวนข้อที่ถูก เท่ากันดูเวลา</p><ol class="rank"></ol>';
  box.querySelector('ol').append(...list.map((x, i) => {
    const li = document.createElement('li'), at = list.findIndex(y => y.level === x.level && y.ok === x.ok && y.secs === x.secs) + 1; if (x.id === cloud.me?.pid) li.className = 'mine';
    li.append(...[['b', at], ['span', x.name], ['strong', x.level ? `ระดับ ${x.level}` : 'ก่อนระดับ 1'], ['small', `ถูก ${x.ok}/20 ใช้ ${Math.floor(x.secs / 60)}:${String(x.secs % 60).padStart(2, '0')} นาที`]].map(([t, v]) => { const e = document.createElement(t); e.textContent = v; return e; }));
    return li;
  }));
}
function login() {
  show(`${title}${ladder()}${cloud.hold ? '<p class="why">บัญชีของคุณยังรอผู้ดูแลอนุมัติ อนุมัติแล้วเปิดหน้านี้ใหม่ได้เลย</p>' : `<form class="stack"><p>เฉพาะสมาชิกกลุ่ม เข้าสู่ระบบด้วยบัญชี The Final Table ก่อน</p>
    <label for="name">ชื่อ<input id="name" maxlength="16" autocomplete="username" required></label><label for="pin">PIN 6 หลัก<input id="pin" type="password" inputmode="numeric" maxlength="6" autocomplete="current-password" required></label>
    <p id="bad" class="no" role="alert" hidden></p><div class="row"><button class="main">เข้าสู่ระบบ</button><a href="${SITE}">ยังไม่มีบัญชี สมัครที่หน้าแรก</a></div></form>`}`);
  const form = app.querySelector('form'), bad = app.querySelector('#bad');
  form?.addEventListener('submit', async e => {
    e.preventDefault(); const b = form.querySelector('button'); b.disabled = true; bad.hidden = true;
    try { await cloud.signIn(form.querySelector('#name').value, form.querySelector('#pin').value); home(); } catch (x) { if (!x.code) console.error(x); bad.textContent = x.message; bad.hidden = false; b.disabled = false; }
  });
}
function result(t, send) {
  show('<div id="sent" role="status"></div>' + resultHtml(t, { extra: '<section id="rank"></section>', how: HOW[t.level] || LEVEL_TEXT[t.level]?.how, buttons: `<button id="again">ทำอีกครั้ง</button><a href="${SITE}">ไปที่ The Final Table</a>` }), { '#again': home });
  const box = app.querySelector('#sent');
  const go = async () => {
    box.innerHTML = '<p class="dim small">กำลังส่งผล</p>';
    try { await send(); box.innerHTML = '<p class="dim small">บันทึกผลแล้ว</p>'; drawRank(); } catch (e) {
      if (!e.code) console.error(e);
      box.innerHTML = '<div class="why"><p class="no">ส่งผลไม่สำเร็จ ยังไม่ขึ้นอันดับ ผลของคุณยังอยู่ในหน้านี้</p><div><button>ส่งอีกครั้ง</button></div></div>'; box.querySelector('button').addEventListener('click', go);
    }
  };
  go();
}
// ชื่ออาจถูกเปลี่ยนจากเครื่องอื่น หรือคนที่รออยู่เพิ่งได้รับอนุมัติ ตรวจก่อนแล้วค่อยเปิดหน้า เน็ตหลุดก็เปิดด้วยข้อมูลที่มี
await (cloud.me ? cloud.sync() : cloud.checkHold()).catch(e => { if (!e.code) console.error(e); });
home();

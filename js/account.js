// หน้าจอบัญชี: login, สมัคร, ลืม PIN, เปลี่ยนชื่อ/PIN, เกมล่าสุด และงานของผู้ดูแล
import * as cloud from './cloud.js';
import { tr, locale } from './lang.js';
import { overviewUI, usageNote } from './overview.js';
import { levelsUI } from './levels.js';

const day = d => d.toLocaleDateString(locale(), { day: 'numeric', month: 'short', year: '2-digit' });
const signed = n => (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n).toLocaleString('en-US');

// h, openDialog, closeDialog มาจาก app.js ส่วน onChange เรียกเมื่อ login/logout/เปลี่ยนชื่อ
// onWaiting(รายชื่อ) = คนรออนุมัติล่าสุด, onWaiting(null, id) = จัดการคนนี้แล้ว
export function accountUI({ h, openDialog, closeDialog, onChange, onWaiting }) {
  const text = (label, props = {}) => {
    const input = h('input', { required: true, ...props });
    return { input, el: h('label', { class: 'field' }, label, input) };
  };
  const name = (value = '') => text(tr`ชื่อ`, { name: 'username', maxlength: 16, autocomplete: 'username', placeholder: tr`เช่น ต้น`, value });
  const pin = (label = tr`PIN 6 หลัก`, auto = 'current-password') => text(label, { type: 'password', name: auto, inputmode: 'numeric', pattern: '[0-9]{6}', maxlength: 6, autocomplete: auto, title: tr`ตัวเลข 6 หลัก` });

  // ฟอร์มในหน้าต่าง: กดแล้วปุ่มล็อกจนเสร็จ ถ้าพลาดบอกเหตุผลในที่เดิม
  function form(title, hint, fields, button, run, ...more) {
    const error = h('p', { class: 'error', role: 'alert' }), go = h('button', { class: 'btn primary wide' }, button);
    const el = h('form', { class: 'stackv' }, fields.map(f => f.el), error, go);
    el.addEventListener('submit', async e => {
      e.preventDefault();
      error.textContent = ''; go.disabled = true;
      try { await run(...fields.map(f => f.input.value)); } catch (err) { error.textContent = err.message; if (!err.code) console.error(err); }
      go.disabled = false;
    });
    openDialog(h('h2', {}, title), hint && h('p', { class: 'hint' }, hint), el, ...more);
    fields.find(f => !f.input.value)?.input.focus();
  }
  const link = (label, fn) => h('button', { type: 'button', class: 'btn wide', onclick: fn }, label);
  const done = () => { closeDialog(); onChange(); };

  const signIn = (n = '') => form(tr`เข้าสู่ระบบ`, '', [name(n), pin()], tr`เข้าสู่ระบบ`, async (a, b) => { await cloud.signIn(a, b); done(); },
    h('div', { class: 'stackv gap' }, link(tr`สมัครบัญชีใหม่`, () => signUp()), link(tr`ลืม PIN`, () => forgot())));

  function signUp(n = '') {
    const again = pin(tr`ใส่ PIN อีกครั้ง`, 'new-password'), first = pin(tr`ตั้ง PIN 6 หลัก`, 'new-password');
    form(tr`สมัครบัญชี`, tr`สมัครครั้งเดียว ใช้ชื่อกับ PIN นี้ได้ทุกเครื่อง อย่าใช้ PIN เดียวกับธนาคาร สมัครแล้วผู้ดูแลกลุ่มต้องกดอนุมัติก่อนถึงจะเล่นได้` + ' ' + usageNote(), [name(n), first, again, text(tr`รหัสเชิญของกลุ่ม`, { autocomplete: 'off' })], tr`สมัคร`, async (a, b, c, code) => {
      if (b !== c) throw Object.assign(new Error(tr`PIN สองช่องไม่ตรงกัน`), { code: 'match' });
      await cloud.signUp(a, b, code); done();
    }, h('div', { class: 'stackv gap' }, link(tr`มีบัญชีแล้ว`, () => signIn())));
  }

  const forgot = () => form(tr`ลืม PIN`, tr`ขอรหัสรีเซ็ตจากผู้ดูแลกลุ่ม ชื่อและสถิติเดิมยังอยู่ครบ`, [name(), text(tr`รหัสรีเซ็ต`, { autocomplete: 'off', autocapitalize: 'characters' }), pin(tr`ตั้ง PIN ใหม่ 6 หลัก`, 'new-password')], tr`ตั้ง PIN ใหม่`,
    async (a, code, p) => { await cloud.claim(a, p, code); done(); });

  const overview = overviewUI({ h, openDialog }), levels = levelsUI({ h, openDialog });
  async function account() {
    const games = h('div', {}, h('p', { class: 'hint' }, tr`กำลังโหลด…`));
    openDialog(h('h2', {}, cloud.me.name),
      h('h3', {}, tr`เกมล่าสุด`), games,
      h('div', { class: 'stackv gap' },
        link(tr`เปลี่ยนชื่อ`, rename), link(tr`เปลี่ยน PIN`, changePin),
        cloud.me.admin && link(tr`ภาพรวมกลุ่ม`, overview), cloud.me.admin && link(tr`ผลแบบประเมิน`, levels), cloud.me.admin && link(tr`คนรออนุมัติ`, approvals),
        cloud.me.admin ? link(tr`รีเซ็ต PIN ให้เพื่อน`, members) : link(tr`ฉันเป็นผู้ดูแลกลุ่ม`, beAdmin),
        h('button', { class: 'btn wide danger', onclick: () => { if (confirm(tr`ออกจากระบบในเครื่องนี้ไหม`)) { cloud.signOut(); done(); } } }, tr`ออกจากระบบ`)), h('p', { class: 'hint' }, usageNote()));
    try {
      const { pid } = cloud.me, list = (await cloud.recentGames(50)).filter(g => g.players[pid]).slice(0, 10);
      games.replaceChildren(list.length ? h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, [tr`วันที่`, tr`เกม`, tr`มือ`, tr`ผล`].map(x => h('th', {}, x)))),
        h('tbody', {}, list.map(g => {
          const p = g.players[pid], tour = g.mode === 'tournament';
          return h('tr', {}, [day(new Date(g.at)), tour ? 'Tournament' : 'Cash', String(p.h),
            tour ? (p.place ? tr`ที่ ${p.place}/${g.entries}${g.prizes ? ` (${signed(p.money)})` : ''}` : tr`ไม่จบ`) : `${signed(Math.round(p.net / 100))} BB`].map(x => h('td', {}, x)));
        })))) : h('p', { class: 'hint' }, tr`ยังไม่มี เก็บเมื่อเจ้าห้อง login และมีคน login เล่นด้วยกันอย่างน้อย 2 คน`));
    } catch (e) {
      games.replaceChildren(h('p', { class: 'error' }, e.message));
      if (!cloud.me) onChange();
    }
  }

  function rename() {
    const field = name(cloud.me.name), hint = tr`เปลี่ยนได้ทุก ${cloud.RENAME_DAYS} วัน (ครั้งแรกเปลี่ยนได้เลย) สถิติเดิมตามมาด้วย`;
    form(tr`เปลี่ยนชื่อ`, hint, [field], tr`บันทึก`, async n => {
      if (!confirm(tr`เปลี่ยนชื่อเป็น "${n.trim()}" ไหม อีก ${cloud.RENAME_DAYS} วันถึงจะเปลี่ยนได้อีก`)) return;
      await cloud.rename(n); done();
    });
    cloud.renameAt().then(d => { if (d && field.input.isConnected) openDialog(h('h2', {}, tr`เปลี่ยนชื่อ`), h('p', {}, tr`เปลี่ยนได้อีกครั้งวันที่ ${day(d)}`)); }).catch(() => {});
  }

  const changePin = () => form(tr`เปลี่ยน PIN`, '', [pin(tr`PIN เดิม`), pin(tr`PIN ใหม่ 6 หลัก`, 'new-password')], tr`บันทึก`, async (a, b) => {
    await cloud.changePin(a, b);
    openDialog(h('p', {}, tr`เปลี่ยน PIN แล้ว`));
  });

  const beAdmin = () => form(tr`ผู้ดูแลกลุ่ม`, tr`ใส่รหัสผู้ดูแลที่ตั้งไว้ใน Firebase ผู้ดูแลอนุมัติคนที่สมัครใหม่ และออกรหัสรีเซ็ต PIN ให้เพื่อนได้`, [text(tr`รหัสผู้ดูแล`, { type: 'password', autocomplete: 'off' })], tr`ยืนยัน`,
    async code => { const was = cloud.me; await cloud.becomeAdmin(code); if (!was) onChange(); account(); });

  // ผู้ดูแลดูว่าใครสมัครเข้ามา แล้วอนุมัติหรือปฏิเสธทีละคน
  async function approvals() {
    const box = h('div', { class: 'stackv' }, h('p', { class: 'hint' }, tr`กำลังโหลด…`));
    openDialog(h('h2', {}, tr`คนรออนุมัติ`), h('p', { class: 'hint' }, tr`อนุมัติเฉพาะคนที่รู้จัก ชื่อไหนไม่แน่ใจให้ถามเจ้าตัวก่อน`), box);
    const none = () => { if (!box.children.length) box.append(h('p', {}, tr`ไม่มีคนรออนุมัติ`)); };
    try {
      const list = await cloud.waiting();
      onWaiting(list);
      box.replaceChildren(...list.map(p => {
        const error = h('p', { class: 'error', role: 'alert' });
        const act = async (fn, text) => {
          for (const b of buttons) b.disabled = true;
          try { await fn(p); row.replaceWith(h('p', { class: 'askdone' }, text)); onWaiting(null, p.id); } catch (e) { error.textContent = e.message; for (const b of buttons) b.disabled = false; }
        };
        const buttons = [h('button', { class: 'btn', onclick: () => { if (confirm(tr`ปฏิเสธ ${p.name} ไหม คำขอนี้จะถูกลบ`)) act(cloud.refuse, tr`ปฏิเสธ ${p.name} แล้ว`); } }, tr`ปฏิเสธ`),
          h('button', { class: 'btn primary', onclick: () => act(cloud.approve, tr`อนุมัติ ${p.name} แล้ว`) }, tr`อนุมัติ`)];
        const row = h('div', { class: 'ask' }, h('b', {}, p.name), h('small', {}, tr`สมัครเมื่อ ${p.createdAt.toLocaleString(locale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`), h('div', {}, buttons), error);
        return row;
      }));
      none();
    } catch (e) { box.replaceChildren(h('p', { class: 'error' }, e.message)); }
  }

  // หน้าแรกของคนที่สมัครแล้วแต่ยังไม่ได้รับอนุมัติ
  const say = h('p', { class: 'hint', role: 'status' }); // ชิ้นเดียวใช้ซ้ำ หน้าแรกวาดใหม่แล้วข้อความไม่หาย
  function waitBox() {
    return h('div', { class: 'stackv' }, h('div', { class: 'whoami' }, h('b', {}, cloud.hold.name)),
      h('p', { class: 'warnbox' }, h('b', {}, tr`รอผู้ดูแลกลุ่มอนุมัติ`), h('br'), tr`ทักบอกผู้ดูแลได้เลย อนุมัติแล้วหน้านี้จะเข้าให้เอง`),
      h('button', { class: 'btn primary wide', onclick: async e => {
        const b = e.currentTarget;
        b.disabled = true; say.textContent = '';
        try { if (await checkWait() === 'wait') say.textContent = tr`ยังรออยู่ เช็กล่าสุด ${new Date().toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`; } catch (err) { say.textContent = err.message; }
        b.disabled = false;
      } }, tr`เช็กอีกครั้ง`), say,
      h('div', { class: 'waitmore' }, h('button', { class: 'btn', onclick: () => { cloud.dropHold(); say.textContent = ''; onChange(); } }, tr`ใช้บัญชีอื่น`), h('button', { class: 'btn', onclick: beAdmin }, tr`ฉันเป็นผู้ดูแลกลุ่ม`)));
  }
  async function checkWait() {
    const name = cloud.hold?.name, r = await cloud.checkHold();
    if (r !== 'wait') { say.textContent = ''; if (r) onChange(); }
    if (r === 'in') openDialog(h('h2', {}, tr`เข้ากลุ่มแล้ว`), h('p', {}, tr`ยินดีต้อนรับ ${name} เข้าห้องหรือเปิดห้องเล่นได้เลย`));
    if (r === 'out') openDialog(h('h2', {}, tr`คำขอไม่ผ่าน`), h('p', {}, tr`ผู้ดูแลกลุ่มไม่ได้อนุมัติ ${name} ถ้าเข้าใจผิดกันให้ทักผู้ดูแล แล้วสมัครใหม่ได้`));
    return r;
  }

  async function members() {
    const box = h('div', { class: 'stackv' }, h('p', { class: 'hint' }, tr`กำลังโหลด…`));
    openDialog(h('h2', {}, tr`รีเซ็ต PIN ให้เพื่อน`), h('p', { class: 'hint' }, tr`กดชื่อเพื่อออกรหัส ส่งให้เจ้าตัวไปใส่ที่ "ลืม PIN" รหัสใช้ได้ครั้งเดียว`), box);
    try {
      const list = await cloud.players();
      box.replaceChildren(...list.filter(p => p.id !== cloud.me.pid).map(p => link(p.name, async e => {
        const b = e.currentTarget;
        if (!confirm(tr`ออกรหัสรีเซ็ตให้ ${p.name} ไหม`)) return;
        b.disabled = true;
        try { const code = await cloud.resetCode(p.id); b.replaceWith(h('p', { class: 'code' }, `${p.name}: `, h('b', {}, code))); } catch (err) { b.disabled = false; b.textContent = `${p.name}: ${err.message}`; }
      })));
      if (!box.children.length) box.append(h('p', { class: 'hint' }, tr`ยังไม่มีเพื่อนสมัคร`));
    } catch (e) { box.replaceChildren(h('p', { class: 'error' }, e.message)); }
  }

  return { signIn, signUp, account, approvals, waitBox, checkWait };
}

// หน้าจอบัญชี: login, สมัคร, ลืม PIN, เปลี่ยนชื่อ/PIN, เกมล่าสุด และงานของผู้ดูแล
import * as cloud from './cloud.js';

const day = d => d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' });
const signed = n => (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n).toLocaleString('en-US');

// h, openDialog, closeDialog มาจาก app.js ส่วน onChange เรียกเมื่อ login/logout/เปลี่ยนชื่อ
export function accountUI({ h, openDialog, closeDialog, onChange }) {
  const text = (label, props = {}) => {
    const input = h('input', { required: true, ...props });
    return { input, el: h('label', { class: 'field' }, label, input) };
  };
  const name = (value = '') => text('ชื่อ', { name: 'username', maxlength: 16, autocomplete: 'username', placeholder: 'เช่น ต้น', value });
  const pin = (label = 'PIN 6 หลัก', auto = 'current-password') => text(label, { type: 'password', name: auto, inputmode: 'numeric', pattern: '[0-9]{6}', maxlength: 6, autocomplete: auto, title: 'ตัวเลข 6 หลัก' });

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

  const signIn = (n = '') => form('เข้าสู่ระบบ', '', [name(n), pin()], 'เข้าสู่ระบบ', async (a, b) => { await cloud.signIn(a, b); done(); },
    h('div', { class: 'stackv gap' }, link('สมัครบัญชีใหม่', () => signUp()), link('ลืม PIN', () => forgot())));

  function signUp(n = '') {
    const again = pin('ใส่ PIN อีกครั้ง', 'new-password'), first = pin('ตั้ง PIN 6 หลัก', 'new-password');
    form('สมัครบัญชี', 'สมัครครั้งเดียว ใช้ชื่อกับ PIN นี้ได้ทุกเครื่อง อย่าใช้ PIN เดียวกับธนาคาร', [name(n), first, again, text('รหัสเชิญของกลุ่ม', { autocomplete: 'off' })], 'สมัคร', async (a, b, c, code) => {
      if (b !== c) throw Object.assign(new Error('PIN สองช่องไม่ตรงกัน'), { code: 'match' });
      await cloud.signUp(a, b, code); done();
    }, h('div', { class: 'stackv gap' }, link('มีบัญชีแล้ว', () => signIn())));
  }

  const forgot = () => form('ลืม PIN', 'ขอรหัสรีเซ็ตจากผู้ดูแลกลุ่ม ชื่อและสถิติเดิมยังอยู่ครบ', [name(), text('รหัสรีเซ็ต', { autocomplete: 'off', autocapitalize: 'characters' }), pin('ตั้ง PIN ใหม่ 6 หลัก', 'new-password')], 'ตั้ง PIN ใหม่',
    async (a, code, p) => { await cloud.claim(a, p, code); done(); });

  async function account() {
    const games = h('div', {}, h('p', { class: 'hint' }, 'กำลังโหลด…'));
    openDialog(h('h2', {}, cloud.me.name),
      h('h3', {}, 'เกมล่าสุด'), games,
      h('div', { class: 'stackv gap' },
        link('เปลี่ยนชื่อ', rename), link('เปลี่ยน PIN', changePin),
        cloud.me.admin ? link('รีเซ็ต PIN ให้เพื่อน', members) : link('ฉันเป็นผู้ดูแลกลุ่ม', beAdmin),
        h('button', { class: 'btn wide danger', onclick: () => { if (confirm('ออกจากระบบในเครื่องนี้ไหม')) { cloud.signOut(); done(); } } }, 'ออกจากระบบ')));
    try {
      const { pid } = cloud.me, list = (await cloud.recentGames(50)).filter(g => g.players[pid]).slice(0, 10);
      games.replaceChildren(list.length ? h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, ['วันที่', 'เกม', 'มือ', 'ผล'].map(x => h('th', {}, x)))),
        h('tbody', {}, list.map(g => {
          const p = g.players[pid], tour = g.mode === 'tournament';
          return h('tr', {}, [day(new Date(g.at)), tour ? 'Tournament' : 'Cash', String(p.h),
            tour ? (p.place ? `ที่ ${p.place}/${g.entries}${g.prizes ? ` (${signed(p.money)})` : ''}` : 'ไม่จบ') : `${signed(Math.round(p.net / 100))} BB`].map(x => h('td', {}, x)));
        })))) : h('p', { class: 'hint' }, 'ยังไม่มี เก็บเมื่อเจ้าห้อง login และมีคน login เล่นด้วยกันอย่างน้อย 2 คน'));
    } catch (e) {
      games.replaceChildren(h('p', { class: 'error' }, e.message));
      if (!cloud.me) onChange();
    }
  }

  function rename() {
    const field = name(cloud.me.name), hint = `เปลี่ยนได้ทุก ${cloud.RENAME_DAYS} วัน (ครั้งแรกเปลี่ยนได้เลย) สถิติเดิมตามมาด้วย`;
    form('เปลี่ยนชื่อ', hint, [field], 'บันทึก', async n => {
      if (!confirm(`เปลี่ยนชื่อเป็น "${n.trim()}" ไหม อีก ${cloud.RENAME_DAYS} วันถึงจะเปลี่ยนได้อีก`)) return;
      await cloud.rename(n); done();
    });
    cloud.renameAt().then(d => { if (d && field.input.isConnected) openDialog(h('h2', {}, 'เปลี่ยนชื่อ'), h('p', {}, `เปลี่ยนได้อีกครั้งวันที่ ${day(d)}`)); }).catch(() => {});
  }

  const changePin = () => form('เปลี่ยน PIN', '', [pin('PIN เดิม'), pin('PIN ใหม่ 6 หลัก', 'new-password')], 'บันทึก', async (a, b) => {
    await cloud.changePin(a, b);
    openDialog(h('p', {}, 'เปลี่ยน PIN แล้ว'));
  });

  const beAdmin = () => form('ผู้ดูแลกลุ่ม', 'ใส่รหัสผู้ดูแลที่ตั้งไว้ใน Firebase ผู้ดูแลออกรหัสรีเซ็ต PIN ให้เพื่อนได้', [text('รหัสผู้ดูแล', { type: 'password', autocomplete: 'off' })], 'ยืนยัน',
    async code => { await cloud.becomeAdmin(code); account(); });

  async function members() {
    const box = h('div', { class: 'stackv' }, h('p', { class: 'hint' }, 'กำลังโหลด…'));
    openDialog(h('h2', {}, 'รีเซ็ต PIN ให้เพื่อน'), h('p', { class: 'hint' }, 'กดชื่อเพื่อออกรหัส ส่งให้เจ้าตัวไปใส่ที่ "ลืม PIN" รหัสใช้ได้ครั้งเดียว'), box);
    try {
      const list = await cloud.players();
      box.replaceChildren(...list.filter(p => p.id !== cloud.me.pid).map(p => link(p.name, async e => {
        const b = e.currentTarget;
        if (!confirm(`ออกรหัสรีเซ็ตให้ ${p.name} ไหม`)) return;
        b.disabled = true;
        try { const code = await cloud.resetCode(p.id); b.replaceWith(h('p', { class: 'code' }, `${p.name}: `, h('b', {}, code))); } catch (err) { b.disabled = false; b.textContent = `${p.name}: ${err.message}`; }
      })));
      if (!box.children.length) box.append(h('p', { class: 'hint' }, 'ยังไม่มีเพื่อนสมัคร'));
    } catch (e) { box.replaceChildren(h('p', { class: 'error' }, e.message)); }
  }

  return { signIn, signUp, account };
}

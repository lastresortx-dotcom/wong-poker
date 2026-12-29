// เล่นเต็มจอบนมือถือ: เครื่องที่เบราว์เซอร์ยอมให้เว็บเต็มจอเองกดปุ่มเดียว (Android, iPad)
// iPhone ไม่ยอมให้เว็บทำเอง ต้องเปิดจากไอคอนบนหน้าจอโฮม จึงบอกวิธีแทน
import { tr } from './lang.js';

// 'api' = กดแล้วเต็มจอได้เลย, 'ios' และ 'other' = บอกวิธี, '' = คอม หรือเต็มจออยู่แล้วเพราะเปิดจากไอคอน
export function fullWay({ ua = '', touch = false, app = false, can = false, inApp = false }) {
  if (app || !touch) return '';
  if (can && !inApp) return 'api'; // เบราว์เซอร์ในแอปแชตมักบอกว่าได้แต่กดแล้วไม่เกิดอะไร
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touch) ? 'ios' : 'other'; // iPad บอกว่าตัวเองเป็น Mac
}

export function fullUI({ h, inApp, room, openDialog }) {
  const root = document.documentElement, on = () => !!document.fullscreenElement;
  // ดูตอนเปิดเว็บครั้งเดียว เพราะพอกดเต็มจอแล้วเบราว์เซอร์ตอบ display-mode: fullscreen เหมือนเปิดจากไอคอน
  const app = navigator.standalone === true || ['standalone', 'fullscreen'].some(m => matchMedia(`(display-mode: ${m})`).matches);
  const way = fullWay({ ua: navigator.userAgent, touch: matchMedia('(pointer: coarse)').matches, app, can: !!(document.fullscreenEnabled && root.requestFullscreen), inApp: !!inApp });

  function guide() {
    const code = room();
    openDialog(h('h2', {}, tr`เล่นเต็มจอ`),
      h('p', {}, way === 'ios' ? tr`iPhone ไม่ให้เว็บเต็มจอเอง ต้องเปิดจากไอคอนบนหน้าจอโฮม ทำครั้งเดียวใช้ได้ตลอด` : tr`เบราว์เซอร์นี้ไม่ให้เว็บเต็มจอ เปิดจากไอคอนบนหน้าจอโฮมแทน ทำครั้งเดียวใช้ได้ตลอด`),
      h('ol', { class: 'lines' }, [
        inApp && tr`ตอนนี้เปิดอยู่ในแอป ${inApp} กดเมนูมุมจอแล้วเลือกเปิดใน Safari หรือ Chrome ก่อน`,
        way === 'ios' ? tr`แตะปุ่มแชร์ (สี่เหลี่ยมมีลูกศรขึ้น) ถ้าไม่เห็น แตะปุ่มเมนูข้างที่อยู่เว็บแล้วเลือกแชร์` : tr`แตะเมนู ⋮ ของเบราว์เซอร์`,
        way === 'ios' ? tr`เลื่อนลงแล้วเลือก "เพิ่มไปยังหน้าจอโฮม" ถ้ามีสวิตช์ Open as Web App ให้เปิดไว้ แล้วแตะเพิ่ม` : tr`เลือก "เพิ่มลงในหน้าจอหลัก" หรือ "ติดตั้งแอป"`,
        tr`เปิดเว็บจากไอคอนนั้น แล้วเข้าสู่ระบบครั้งเดียว`,
      ].filter(Boolean).map(x => h('li', {}, x))),
      code && h('p', { class: 'warnbox' }, tr`กลับเข้าห้องนี้: ใส่รหัส ${code} ในไอคอนนั้นด้วยบัญชีเดิม จะได้ที่นั่งเดิม แต่ถ้าคุณเปิดห้องจากเครื่องนี้ ให้รอจบเกมก่อน เพราะปิดหน้านี้แล้วโต๊ะจะหยุด`),
      h('p', { class: 'hint' }, tr`ลิงก์ชวนที่เพื่อนส่งมาอาจเปิดในเบราว์เซอร์ตามปกติ ถ้าอยากเต็มจอให้ใส่รหัสห้องในไอคอนแทน`));
  }
  function toggle() {
    if (way !== 'api') return guide();
    if (on()) document.exitFullscreen().catch(() => {}); else root.requestFullscreen({ navigationUI: 'hide' }).catch(guide);
  }
  const label = () => on() ? tr`ออกจากเต็มจอ` : tr`เล่นเต็มจอ`;
  // ปุ่มบนหัวห้องมีเฉพาะเครื่องที่กดแล้วเต็มจอทันที หน้าแรกมีทุกเครื่องที่ยังไม่เต็ม
  function mark() {
    const top = document.getElementById('fullBtn'), home = document.getElementById('homeFull');
    top.hidden = way !== 'api'; home.hidden = !way;
    top.setAttribute('aria-label', label()); home.textContent = label();
    top.classList.toggle('on', on());
  }
  for (const id of ['fullBtn', 'homeFull']) document.getElementById(id).addEventListener('click', toggle);
  document.addEventListener('fullscreenchange', mark);
  mark();
  return { way, toggle, label };
}

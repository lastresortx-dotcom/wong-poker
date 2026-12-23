// สองภาษา: ข้อความไทยในโค้ดเป็น key คำแปลอังกฤษอยู่ใน en.js ไม่มีคำแปลก็ใช้ไทยไปก่อน (หน้า /test/ เช็กว่าแปลครบ)
import { EN } from './en.js';

export let lang = 'th';
export const locale = () => lang === 'en' ? 'en-GB' : 'th-TH';

const key = parts => parts.reduce((a, x, i) => `${a}{${i - 1}}${x}`);
function fill(k, vals) {
  const x = (lang === 'en' && EN[k]) || k.replace(/\|.*/, '');
  return typeof x === 'function' ? x(...vals) : x.replace(/\{(\d)\}/g, (_, i) => vals[i]);
}
// tr`รอ ${name}` หรือ tr('คำคงที่') แปลเป็นภาษาที่เลือกอยู่ตอนนั้น คำที่มีหลายความหมายใส่ |หมายเหตุ ต่อท้าย (ไม่แสดง)
export const tr = (text, ...vals) => fill(Array.isArray(text) ? key(text) : text, vals);

// ข้อความที่เครื่องเจ้าห้องสร้างแล้วส่งให้ทุกคน เก็บเป็น [key, ค่า…] แต่ละเครื่องแปลเป็นภาษาของตัวเองตอนแสดง
export const line = (parts, ...vals) => [key(parts), ...vals];
export const trLine = x => !Array.isArray(x) ? String(x) : Array.isArray(x[0]) ? x.map(trLine).join(', ') : x.length ? tr(x[0], ...x.slice(1).map(trLine)) : '';

// ข้อความใน index.html จำของเดิมไว้ เปลี่ยนไปมาได้โดยไม่ต้องโหลดหน้าใหม่
let page = null;
export function setLang(to) {
  if (to === lang && page) return;
  lang = to;
  document.documentElement.lang = to;
  if (!page) {
    page = [];
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n; (n = walk.nextNode());) { const node = n, was = n.data, k = was.trim(); if (/[ก-๙]/.test(k)) page.push(() => { node.data = was.replace(k, () => tr(k)); }); }
    for (const a of ['placeholder', 'aria-label']) for (const e of document.querySelectorAll(`[${a}]`)) { const k = e.getAttribute(a); if (/[ก-๙]/.test(k)) page.push(() => e.setAttribute(a, tr(k))); }
  }
  for (const put of page) put();
}

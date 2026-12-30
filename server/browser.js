// ของที่ไฟล์ใน js/ ถามหาตั้งแต่ตอนโหลด แต่บนเซิร์ฟเวอร์ไม่มี ต้อง import เป็นบรรทัดแรกก่อนไฟล์ใน js/
import firebase from '../js/cloud-config.js';

// ตัวทดลองยังไม่ต่อ Firebase: ไม่ตรวจบัญชี ไม่ส่งผลเกม และไม่มีทางไปแตะข้อมูลจริงของกลุ่ม
firebase.apiKey = '';

const set = (name, value) => { if (typeof globalThis[name] === 'undefined') Object.defineProperty(globalThis, name, { value, configurable: true, writable: true }); };
set('location', new URL('https://server.invalid/'));
// ไม่จำอะไรเลย หลายห้องใช้ตัวแปรร่วมกันในเครื่องเดียว ถ้าจำไว้ข้อมูลจะข้ามห้อง ห้องเก็บของตัวเองใน storage
set('localStorage', { getItem: () => null, setItem() {}, removeItem() {} });

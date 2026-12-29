import './env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { fullWay } from '../js/full.js';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) Safari/604.1', ANDROID = 'Mozilla/5.0 (Linux; Android 16) Chrome/143 Mobile', MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605';

test('เต็มจอ: กดได้เลยถ้าเบราว์เซอร์ยอม ไม่ยอมก็บอกวิธีตามเครื่อง', () => {
  assert.equal(fullWay({ ua: ANDROID, touch: true, can: true }), 'api');
  assert.equal(fullWay({ ua: MAC, touch: true, can: true }), 'api'); // iPad
  assert.equal(fullWay({ ua: IPHONE, touch: true }), 'ios');
  assert.equal(fullWay({ ua: IPHONE, touch: true, can: true }), 'api'); // ถ้าวันหนึ่ง Apple เปิดให้ ปุ่มใช้ได้เอง
  assert.equal(fullWay({ ua: ANDROID + ' Line/15', touch: true, can: true, inApp: true }), 'other');
});

test('เต็มจอ: ไม่มีปุ่มในคอม และตอนเปิดจากไอคอนอยู่แล้ว', () => {
  assert.equal(fullWay({ ua: MAC, can: true }), '');
  for (const ua of [IPHONE, ANDROID]) assert.equal(fullWay({ ua, touch: true, can: true, app: true }), '');
});

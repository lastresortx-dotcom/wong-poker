// บัญชีผู้เล่นและผลเกมบน Firebase เรียกผ่าน REST ตรงๆ ไม่ต้องโหลด SDK
import cfg from './cloud-config.js';
import { tr } from './lang.js';
import { dayOf } from './daily.js';
import { firstUse } from './usage.js';

const profile = new URLSearchParams(location.search).get('p') || '';
const KEY = 'poker-auth' + profile, HOLD = 'poker-hold' + profile, UNSENT = 'poker-unsent' + profile, SEEN = 'poker-seen' + profile, UNSENT_PASS = 'poker-passes' + profile, USED = 'poker-used' + profile;
const AUTH = cfg.authUrl || 'https://identitytoolkit.googleapis.com/v1', TOKEN = cfg.tokenUrl || 'https://securetoken.googleapis.com/v1';
const ROOT = `projects/${cfg.projectId}/databases/(default)/documents`, STORE = cfg.storeUrl || 'https://firestore.googleapis.com/v1';
export const RENAME_DAYS = 30;

export const enabled = !!(cfg.apiKey && cfg.projectId);

const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const keep = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch { /* โหมดส่วนตัว */ } };

// { uid, pid, name, login, admin, refresh, token, exp } หรือ null ถ้ายังไม่ได้ login
export let me = enabled ? load(KEY, null) : null;
export let face; // รูปโปรไฟล์ที่เก็บไว้กับบัญชี ('' = ไม่มี, undefined = ยังไม่ได้อ่าน)
const setMe = v => {
  if (v && !me && !/Firefox/.test(navigator.userAgent)) navigator.storage?.persist?.().catch(() => {}); // ขอไม่ให้เบราว์เซอร์ลบตอนที่ว่างไม่พอ (Firefox จะเด้งถามจึงข้าม)
  me = v; keep(KEY, v);
};
// สมัครแล้วแต่ผู้ดูแลยังไม่อนุมัติ เก็บแยกจาก me ทุกหน้าจึงถือว่ายังไม่ได้ login
export let hold = enabled && !me ? load(HOLD, null) : null;
const setHold = v => { hold = v; keep(HOLD, v); };
if (enabled) addEventListener('storage', e => { if (e.key === KEY) me = load(KEY, null); else if (e.key === HOLD) hold = load(HOLD, null); });

const MESSAGE = () => ({
  name: tr`ชื่อต้องมี 1-16 ตัว และใช้เครื่องหมาย / ไม่ได้`,
  pin: tr`PIN ต้องเป็นตัวเลข 6 หลัก`,
  taken: tr`ชื่อนี้มีคนใช้แล้ว`,
  nobody: tr`ยังไม่มีบัญชีชื่อนี้`,
  wrong: tr`PIN ไม่ถูก`,
  wait: tr`ลองผิดหลายครั้งเกินไป รอสักพักแล้วลองใหม่`,
  invite: tr`รหัสเชิญไม่ถูก`,
  reset: tr`รหัสรีเซ็ตไม่ถูก หรือถูกใช้ไปแล้ว`,
  admin: tr`รหัสผู้ดูแลไม่ถูก`,
  denied: tr`ทำรายการนี้ไม่ได้`,
  soon: tr`เปลี่ยนชื่อได้ทุก ${RENAME_DAYS} วัน ยังไม่ถึงเวลา`,
  signedout: tr`บัญชีนี้ต้อง login ใหม่`,
  offline: tr`ต่ออินเทอร์เน็ตไม่ได้ ลองใหม่อีกครั้ง`,
});
export class CloudError extends Error {
  constructor(code) { super(MESSAGE()[code] || tr`ติดต่อระบบบัญชีไม่ได้ ลองใหม่อีกครั้ง`); this.code = code; }
}
const fail = code => { throw new CloudError(code); };

const cleanName = n => String(n ?? '').normalize('NFC').replace(/\s+/g, ' ').trim();
function checkName(n) {
  n = cleanName(n);
  if (!n || n.length > 16 || n.includes('/') || /^(\.\.?|__.*__)$/.test(n)) fail('name');
  return n;
}
const checkPin = p => /^\d{6}$/.test(p) ? p : fail('pin');
const keyOf = n => n.toLowerCase();
const random = (n, abc = 'abcdefghijkmnpqrstuvwxyz23456789') => [...crypto.getRandomValues(new Uint8Array(n))].map(b => abc[b % 32]).join('');

// ---------- REST ----------

async function call(url, body, token, form) {
  let r;
  try {
    r = await fetch(url, {
      method: body ? 'POST' : 'GET',
      headers: { ...(body && { 'Content-Type': form ? 'application/x-www-form-urlencoded' : 'application/json' }), ...(token && { Authorization: 'Bearer ' + token }) },
      body: body && (form ? new URLSearchParams(body) : JSON.stringify(body)), signal: AbortSignal.timeout?.(12000),
    });
  } catch { fail('offline'); }
  const j = await r.json().catch(() => ({}));
  if (r.ok) return j;
  const e = (Array.isArray(j) ? j[0] : j)?.error, text = `${e?.status || ''} ${e?.message || ''}`;
  const code = /INVALID_LOGIN_CREDENTIALS|INVALID_PASSWORD|EMAIL_NOT_FOUND/.test(text) ? 'wrong' : /TOO_MANY_ATTEMPTS/.test(text) ? 'wait'
    : /TOKEN_EXPIRED|USER_DISABLED|USER_NOT_FOUND|INVALID_REFRESH_TOKEN|UNAUTHENTICATED/.test(text) ? 'signedout'
      : /PERMISSION_DENIED/.test(text) ? 'denied' : r.status === 404 ? 'missing' : 'failed';
  if (code !== 'missing') console.warn('cloud', r.status, text.slice(0, 200));
  return fail(code);
}
const auth = (what, body) => call(`${AUTH}/accounts:${what}?key=${cfg.apiKey}`, { ...body, returnSecureToken: true });
const session = r => ({ uid: r.localId, refresh: r.refreshToken, token: r.idToken, exp: Date.now() + r.expiresIn * 1000 });

const renew = s => call(`${TOKEN}/token?key=${cfg.apiKey}`, { grant_type: 'refresh_token', refresh_token: s.refresh }, null, true)
  .then(r => ({ refresh: r.refresh_token, token: r.id_token, exp: Date.now() + r.expires_in * 1000 }));
let refreshing = null;
async function token() {
  if (!me) fail('signedout');
  if (me.exp - Date.now() > 60000) return me.token;
  const { uid } = me;
  refreshing ??= renew(me)
    .then(s => { if (me?.uid === uid) setMe({ ...me, ...s }); return s.token; })
    .catch(e => { if (e.code === 'signedout' && me?.uid === uid) setMe(null); throw e; })
    .finally(() => { refreshing = null; });
  return refreshing;
}

// แปลงไปกลับระหว่าง JSON ธรรมดากับรูปแบบของ Firestore
function pack(v) {
  if (v == null) return { nullValue: null };
  if (typeof v === 'string') return { stringValue: v };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (v instanceof Date) return { timestampValue: v.toISOString() };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(pack) } };
  return { mapValue: { fields: packAll(v) } };
}
const packAll = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined).map(([k, v]) => [k, pack(v)]));
function unpack(v) {
  if ('integerValue' in v) return +v.integerValue;
  if ('timestampValue' in v) return new Date(v.timestampValue);
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(unpack);
  if ('mapValue' in v) return unpackAll(v.mapValue.fields);
  return Object.values(v)[0];
}
const unpackAll = (f = {}) => Object.fromEntries(Object.entries(f).map(([k, v]) => [k, unpack(v)]));

const get = (path, tok) => call(`${STORE}/${ROOT}/${path.split('/').map(encodeURIComponent).join('/')}`, null, tok).then(d => unpackAll(d.fields));
const find = (path, tok) => get(path, tok).catch(e => { if (e.code === 'missing') return null; throw e; });
const commit = (writes, tok) => call(`${STORE}/${ROOT}:commit`, { writes }, tok);
// only = แก้เฉพาะช่องนี้, stamp = ช่องที่ให้เซิร์ฟเวอร์ใส่เวลาเอง
// push = เพิ่มรายการต่อท้าย array โดยไม่ต้องอ่านของเดิมก่อน รายการที่มีแล้วไม่เพิ่มซ้ำ
// add = บวกเลขเข้ากับของเดิมที่เซิร์ฟเวอร์ หลายเครื่องบวกพร้อมกันได้
const put = (path, data, { only, exists, stamp, push, add } = {}) => ({
  update: { name: `${ROOT}/${path}`, fields: packAll(data) }, ...(only && { updateMask: { fieldPaths: only } }),
  ...(exists != null && { currentDocument: { exists } }), ...(stamp && { updateTransforms: stamp.map(f => ({ fieldPath: f, setToServerValue: 'REQUEST_TIME' })) }),
  ...(push && { updateTransforms: Object.entries(push).map(([f, list]) => ({ fieldPath: f, appendMissingElements: { values: list.map(pack) } })) }),
  ...(add && { updateTransforms: Object.entries(add).map(([f, n]) => ({ fieldPath: f, increment: pack(n) })) }),
});
const del = path => ({ delete: `${ROOT}/${path}` });
const query = async (q, under = '') => (await call(`${STORE}/${ROOT}${under}:runQuery`, { structuredQuery: q }, await token()))
  .filter(x => x.document).map(x => ({ id: x.document.name.split('/').pop(), ...unpackAll(x.document.fields) }));

// ---------- บัญชี ----------

// สร้างตัวตนใน Firebase แล้วค่อยเขียนข้อมูล ถ้าเขียนไม่ผ่านลบตัวตนทิ้ง ไม่ให้ค้าง
async function register(pin, writes, bad) {
  const login = `${random(16)}@thefinaltable.example`, s = session(await auth('signUp', { email: login, password: pin }));
  try { await commit(writes(s.uid, login), s.token); } catch (e) {
    await auth('delete', { idToken: s.token }).catch(() => {});
    throw e.code === 'denied' ? new CloudError(bad) : e;
  }
  return { ...s, login };
}

export async function signUp(name, pin, code) {
  name = checkName(name); checkPin(pin);
  const key = keyOf(name), pid = random(12);
  if (await find('names/' + key)) fail('taken');
  const s = await register(pin, (uid, login) => [
    put('joins/' + uid, { pid, code: code.trim() }, { exists: false }),
    put('players/' + pid, { uid, login, name, key, renamedAt: new Date(0), wait: true }, { exists: false, stamp: ['createdAt'] }),
    put('names/' + key, { pid, login }, { exists: false }),
  ], 'invite');
  setHold({ ...s, pid, name });
}

export async function signIn(name, pin) {
  name = checkName(name); checkPin(pin);
  const n = await find('names/' + keyOf(name));
  if (!n) fail('nobody');
  const s = session(await auth('signInWithPassword', { email: n.login, password: pin }));
  const [p, admin] = await Promise.all([get('players/' + n.pid, s.token), find('admins/' + s.uid, s.token)]);
  const who = { ...s, login: n.login, pid: n.pid, name: p.name };
  if (p.wait) return setHold(who);
  setHold(null); setMe({ ...who, admin: !!admin }); face = p.face || '';
}

// คนที่รออนุมัติถามว่าได้หรือยัง: 'in' = เข้าได้แล้ว, 'wait' = ยังรอ, 'out' = ถูกปฏิเสธ (ผู้ดูแลลบคำขอแล้ว), 'gone' = ต้อง login ใหม่ (เปลี่ยน PIN จากเครื่องอื่น)
export async function checkHold() {
  if (!hold) return null;
  try {
    const p = await get('players/' + hold.pid, await holdToken());
    if (p.wait) return 'wait';
    const s = hold;
    setHold(null); setMe({ ...s, login: p.login, name: p.name, admin: false }); face = p.face || '';
    return 'in';
  } catch (e) {
    if (e.code === 'signedout') { setHold(null); return 'gone'; }
    if (e.code !== 'denied' && e.code !== 'missing') throw e;
    if (hold) auth('delete', { idToken: hold.token }).catch(() => {}); // ไม่ทิ้งตัวตนที่ใช้ไม่ได้แล้วค้างไว้
    setHold(null);
    return 'out';
  }
}
async function holdToken() {
  if (hold.exp - Date.now() < 60000) { const s = await renew(hold); if (hold) setHold({ ...hold, ...s }); return s.token; }
  return hold.token;
}
export const dropHold = () => setHold(null);

// ลืม PIN: ใช้รหัสจากผู้ดูแล ได้ตัวตนใหม่แต่ชื่อและสถิติเดิม
export async function claim(name, pin, code) {
  name = checkName(name); checkPin(pin);
  const key = keyOf(name), n = await find('names/' + key);
  if (!n) fail('nobody');
  const s = await register(pin, (uid, login) => [
    put('joins/' + uid, { pid: n.pid, code: code.trim().toUpperCase() }, { exists: false }),
    put('players/' + n.pid, { uid, login }, { only: ['uid', 'login'], exists: true }),
    put('names/' + key, { login }, { only: ['login'], exists: true }),
    del('resets/' + n.pid),
  ], 'reset');
  setMe({ ...s, pid: n.pid, name, admin: false });
  await sync();
}

export function signOut() { setMe(null); face = undefined; }

// เช็กตอนเปิดหน้าเว็บ: ชื่ออาจถูกเปลี่ยนจากเครื่องอื่น หรือบัญชีถูกรีเซ็ตไปแล้ว
export async function sync() {
  if (!me) return;
  const p = await get('players/' + me.pid, await token()).catch(e => { if (e.code === 'denied') setMe(null); throw e; });
  if (p.uid !== me.uid) return setMe(null);
  if (p.wait) { setHold({ ...me }); return setMe(null); }
  setMe({ ...me, name: p.name, login: p.login }); face = p.face || '';
  flush(); flushPasses();
}

// วันที่เปลี่ยนชื่อได้อีกครั้ง (null = ตอนนี้เลย)
export async function renameAt() {
  const p = await get('players/' + me.pid, await token()), t = p.renamedAt.getTime() + RENAME_DAYS * 864e5;
  return t > Date.now() ? new Date(t) : null;
}

export async function rename(name) {
  name = checkName(name);
  if (name === me.name) return;
  const key = keyOf(name), old = keyOf(me.name);
  if (key !== old && await find('names/' + key)) fail('taken');
  if (await renameAt()) fail('soon');
  await commit([
    put('players/' + me.pid, { name, key }, { only: ['name', 'key'], exists: true, stamp: ['renamedAt'] }),
    ...(key === old ? [] : [put('names/' + key, { pid: me.pid, login: me.login }, { exists: false }), del('names/' + old)]),
  ], await token());
  setMe({ ...me, name });
}

export async function changePin(old, pin) {
  checkPin(pin);
  const s = session(await auth('signInWithPassword', { email: me.login, password: old }));
  setMe({ ...me, ...s });
  const r = await auth('update', { idToken: s.token, password: pin });
  if (r.idToken) setMe({ ...me, ...session({ ...r, localId: me.uid }) });
}

export async function saveFace(img) { await commit([put('players/' + me.pid, { face: img }, { only: ['face'], exists: true })], await token()); face = img; }
// รูปของสมาชิกทุกคนในครั้งเดียว [{ id, key = ชื่อตัวเล็ก, face }]
export const faces = () => members('key', 'face');

// ---------- ผู้ดูแล ----------

export async function becomeAdmin(code) {
  const s = me || hold, own = put('admins/' + s.uid, { code: code.trim() });
  // เจ้าของกลุ่มที่เพิ่งสมัครยังไม่มีใครอนุมัติให้ รหัสผู้ดูแลอนุมัติตัวเองได้เลย
  try { await (me ? commit([own], await token()) : commit([own, ok(s.pid)], await holdToken())); } catch (e) { fail(e.code === 'denied' ? 'admin' : e.code); }
  if (!me) setHold(null);
  setMe({ ...s, admin: true });
}
const ok = pid => put('players/' + pid, {}, { only: ['wait'], exists: true }); // อนุมัติ = เอาช่อง wait ออก
// คนที่สมัครแล้วรออนุมัติ มาก่อนขึ้นก่อน
export const waiting = async () => (await query({ from: [{ collectionId: 'players' }], select: { fields: ['name', 'key', 'createdAt'].map(fieldPath => ({ fieldPath })) }, where: { fieldFilter: { field: { fieldPath: 'wait' }, op: 'EQUAL', value: pack(true) } }, limit: 50 }))
  .sort((a, b) => a.createdAt - b.createdAt);
export const approve = async p => commit([ok(p.id)], await token());
export const refuse = async p => commit([del('players/' + p.id), del('names/' + p.key)], await token());
const members = (...only) => query({ from: [{ collectionId: 'players' }], select: { fields: only.map(fieldPath => ({ fieldPath })) }, orderBy: [{ field: { fieldPath: 'key' }, direction: 'ASCENDING' }], limit: 100 });
export const players = async () => (await members('name', 'wait')).filter(p => !p.wait);
export async function resetCode(pid) {
  const code = random(8, 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789');
  await commit([put('resets/' + pid, { code }, { stamp: ['at'] })], await token());
  return code;
}

// ---------- ภาพรวมกลุ่ม ----------

const SEEN_GAP = 30 * 6e4;
// จดว่าเราเข้าเว็บล่าสุดเมื่อไร (ผู้ดูแลอ่านได้คนเดียว) ไม่เกินครึ่งชั่วโมงครั้งต่อเครื่อง ส่งไม่ผ่านก็ข้าม ไม่ให้กระทบการเล่น
export async function markSeen() {
  const last = load(SEEN, null), now = Date.now();
  if (!me || last?.pid === me.pid && Math.abs(now - last.at) < SEEN_GAP) return;
  keep(SEEN, { pid: me.pid, at: now });
  try { await commit([put('seen/' + me.pid, {}, { stamp: ['at'] })], await token()); } catch (e) { if (!e.code) console.error(e); }
}
// นับว่าวันนี้มีคนใช้ฟีเจอร์นี้เพิ่มอีกหนึ่ง เก็บแค่ยอดรวม ไม่ส่งว่าใครใช้
export async function used(what) {
  const day = dayOf(Date.now()), next = me && firstUse(load(USED, null), me.pid, day, what);
  if (!next) return;
  keep(USED, next);
  try { await commit([put('usage/' + day, {}, { only: [], add: { [what]: 1 } })], await token()); } catch (e) { if (!e.code) console.error(e); }
}
export const lastSeen = () => query({ from: [{ collectionId: 'seen' }], limit: 200 });
export const usageSince = from => query({ from: [{ collectionId: 'usage' }], where: { fieldFilter: { field: { fieldPath: '__name__' }, op: 'GREATER_THAN_OR_EQUAL', value: { referenceValue: `${ROOT}/usage/${dayOf(from)}` } } }, limit: 40 });
export const gameTimes = from => query({ from: [{ collectionId: 'games' }], select: { fields: [{ fieldPath: 'at' }] }, where: { fieldFilter: { field: { fieldPath: 'at' }, op: 'GREATER_THAN_OR_EQUAL', value: pack(from) } }, limit: 1000 });

// ---------- ตารางคะแนน Daily Quiz ----------

// ใบคะแนนของทุกคนในเดือน ('2026-12') [{ pid, name, d: { วันที่: ถูกกี่ข้อ } }]
export const quizMonth = month => query({ from: [{ collectionId: 'quiz' }], where: { fieldFilter: { field: { fieldPath: 'month' }, op: 'EQUAL', value: pack(month) } }, limit: 200 });
// ส่งผลของวัน ('2026-12-29') วันละครั้ง กฎของฐานข้อมูลไม่ยอมให้แก้วันที่ส่งแล้ว
export const sendQuiz = async (day, n) => {
  const month = day.slice(0, 7), d = String(+day.slice(8));
  await commit([put(`quiz/${month}_${me.pid}`, { pid: me.pid, month, name: me.name, d: { [d]: n } }, { only: ['pid', 'month', 'name', `d.\`${d}\``] })], await token());
};

// ---------- ห้องและผลเกม ----------

// ตั๋วยืนยันกับเจ้าห้องว่าเราเป็นเจ้าของบัญชีจริง ใช้ได้เฉพาะห้องนั้น
export async function ticket(room) {
  const id = random(24), tok = await token();
  await commit([put('tickets/' + id, { uid: me.uid, pid: me.pid, room }, { exists: false, stamp: ['at'] })], tok);
  return id;
}
export async function readTicket(id, room) {
  if (!/^[a-z0-9]{24}$/.test(id)) return null;
  const tok = await token(), t = await find('tickets/' + id, tok);
  if (t?.room !== room) return null;
  const p = await get('players/' + t.pid, tok);
  return p.uid === t.uid ? { pid: t.pid, name: p.name } : null;
}

export const gameId = () => random(16);

// ---------- งาน onsite ----------

let skew = 0; // นาฬิกาเซิร์ฟเวอร์ลบนาฬิกาเครื่องนี้ ให้ทุกจอนับถอยหลังตรงกัน
export const now = () => Math.round(Date.now() + skew);
export async function newLive(kind, name, log, img) {
  const id = random(16);
  await commit([put('live/' + id, { pid: me.pid, kind, name, at: now(), done: false, log }, { exists: false }), ...(img ? [put('qr/' + id, { img })] : [])], await token());
  return id;
}
// ต่อท้าย log เท่านั้น กฎของฐานข้อมูลไม่ยอมให้แก้ของเดิม
export const addLive = async (id, log, { name, done }) => commit([put('live/' + id, { name, done }, { only: ['name', 'done'], exists: true, push: { log } })], await token());
// รูป QR โอนเงิน อยู่นอก log เพราะต้องลบทิ้งได้จริง บันทึกพร้อมรายการ o ใน log ที่บอกทุกจอว่ารูปเปลี่ยนแล้ว img ว่าง = ลบ
export const saveQr = async (id, img, o, { name, done }) => commit([img ? put('qr/' + id, { img }) : del('qr/' + id), put('live/' + id, { name, done }, { only: ['name', 'done'], exists: true, push: { log: [o] } })], await token());
export const readQr = async id => (await find('qr/' + id, await token()))?.img || '';
// since = เวลาแก้ล่าสุดที่มีอยู่แล้ว ถ้ายังไม่เปลี่ยนคืน null โดยไม่โหลด log ใหม่
export async function readLive(id, since) {
  const name = `${ROOT}/live/${id}`, ask = async (...only) => {
    const tok = await token(), t = Date.now(), [r] = await call(`${STORE}/${ROOT}:batchGet`, { documents: [name], ...(only.length && { mask: { fieldPaths: only } }) }, tok), took = Date.now() - t;
    if (took < 3000) { const x = Date.parse(r.readTime) - t - took / 2; skew = Math.abs(x - skew) > 1000 ? x : skew + (x - skew) * .2; } // ค่อยๆ ปรับ เลขจะได้ไม่กระโดด
    return r.found || fail('missing');
  };
  if (since && (await ask('done')).updateTime === since) return null;
  const d = await ask();
  return { id, ver: d.updateTime, ...unpackAll(d.fields) };
}
export const myLives = async () => (await query({ from: [{ collectionId: 'live' }], select: { fields: ['kind', 'name', 'at', 'done'].map(fieldPath => ({ fieldPath })) }, where: { fieldFilter: { field: { fieldPath: 'pid' }, op: 'EQUAL', value: pack(me.pid) } }, limit: 200 })).sort((a, b) => b.at - a.at);
export async function dropLive(id) {
  const tok = await token(), used = (await passesFrom().catch(e => { if (e.code === 'denied') return []; throw e; })).filter(x => x.used === id);
  for (const x of used) await commit([put('passes/' + x.id, BACK, { only: Object.keys(BACK), exists: true })], tok); // งานถูกลบ ตั๋วที่ใช้ไปกลับมาใช้ใหม่ได้
  await Promise.all(['signups/', 'qr/'].map(x => commit([del(x + id)], tok).catch(() => {}))); // ลบก่อนตัวงาน เพราะกฎดูจากตัวงานว่าใครเป็นเจ้าของ
  await commit([del('live/' + id)], tok);
}
// คนที่สมัครผ่านลิงก์ อยู่ในใบเดียวต่องานเพื่อให้อ่านครั้งเดียวได้ครบ เรียงตามเวลาที่เซิร์ฟเวอร์ได้รับ
export const signups = async id => Object.entries((await find('signups/' + id, await token()))?.list || {}).map(([pid, x]) => ({ pid, name: x.name, at: x.at.getTime() })).sort((a, b) => a.at - b.at);
export const signLive = async id => commit([put('signups/' + id, { list: { [me.pid]: { name: me.name } } }, { only: [`list.\`${me.pid}\`.name`], stamp: [`list.\`${me.pid}\`.at`] })], await token());
export const unsignLive = async (id, pid = me.pid) => commit([put('signups/' + id, {}, { only: [`list.\`${pid}\``] })], await token());

// ---------- ตั๋วเข้างาน onsite จาก satellite ----------

const BACK = { used: '', event: '', usedAt: null };
const passes = field => async () => (await query({ from: [{ collectionId: 'passes' }], where: { fieldFilter: { field: { fieldPath: field }, op: 'EQUAL', value: pack(me.pid) } }, limit: 200 })).sort((a, b) => b.at - a.at);
export const passesTo = passes('to'), passesFrom = passes('from'); // ที่เราถือ และที่เราแจก
// จบทัวร์แล้วเครื่องเจ้าห้องออกตั๋ว เก็บในเครื่องก่อน ส่งไม่ผ่านก็ลองใหม่ครั้งหน้า ใบเดิมไม่ออกซ้ำ
export function issuePasses(game, days, value, to) {
  const at = Date.now(), next = load(UNSENT_PASS, {});
  for (const x of to) next[`${game}_${x.pid}`] = { from: me.pid, to: x.pid, toName: x.name, value, at, till: at + days * 864e5 };
  keep(UNSENT_PASS, next);
  return flushPasses();
}
let passing = null;
export function flushPasses() {
  return passing ??= (async () => {
    for (const [id, x] of Object.entries(load(UNSENT_PASS, {}))) {
      if (!me || x.from !== me.pid) continue;
      try {
        const tok = await token();
        if (!await find('passes/' + id, tok)) await commit([put('passes/' + id, { ...x, ...BACK, fromName: me.name, at: new Date(x.at), till: new Date(x.till) }, { exists: false })], tok);
      } catch (e) { if (!e.code) console.error(e); continue; }
      const now = load(UNSENT_PASS, {});
      delete now[id]; keep(UNSENT_PASS, Object.keys(now).length ? now : null);
    }
  })().finally(() => { passing = null; });
}
export const unsentPasses = () => Object.values(load(UNSENT_PASS, {})).filter(x => x.from === me?.pid).length;
export const givePass = async (id, to, toName) => commit([put('passes/' + id, { to, toName }, { only: ['to', 'toName'], exists: true })], await token());
// ใช้หรือคืนตั๋วพร้อมจดลง log ของงานในครั้งเดียว ต้องผ่านทั้งคู่ ส่ง to ไปด้วย ถ้าคนถือเพิ่งโอนให้คนอื่นไป กฎจะไม่ยอม
export const usePass = async (x, live, o, { name, done }) => commit([put('passes/' + x.id, { to: x.to, used: live, event: name }, { only: ['to', 'used', 'event'], exists: true, stamp: ['usedAt'] }),
  put('live/' + live, { name, done }, { only: ['name', 'done'], exists: true, push: { log: [o] } })], await token());
export const unusePass = async (pass, live, o, { name, done }) => commit([put('passes/' + pass, BACK, { only: Object.keys(BACK), exists: true }),
  put('live/' + live, { name, done }, { only: ['name', 'done'], exists: true, push: { log: [o] } })], await token());

// ---------- นัดวันเล่น ----------

const reply = v => ({ list: { [me.pid]: { name: me.name, v } } }), stampReply = () => [`list.\`${me.pid}\`.at`];
// คนตั้งนัดนับว่ามาให้เลย
export async function newMeet(data) {
  const id = random(16);
  await commit([put('meets/' + id, { pid: me.pid, by: me.name, ...data, off: false, room: '', live: '', ...reply('yes') }, { exists: false, stamp: stampReply() })], await token());
  return id;
}
export const editMeet = async (id, data) => commit([put('meets/' + id, data, { only: Object.keys(data), exists: true })], await token());
export const answerMeet = async (id, v) => commit([put('meets/' + id, reply(v), { only: ['name', 'v'].map(k => `list.\`${me.pid}\`.${k}`), exists: true, stamp: stampReply() })], await token());
export const readMeet = async id => ({ id, ...await get('meets/' + id, await token()) });
export const meets = from => query({ from: [{ collectionId: 'meets' }], where: { fieldFilter: { field: { fieldPath: 'at' }, op: 'GREATER_THAN_OR_EQUAL', value: pack(from) } }, orderBy: [{ field: { fieldPath: 'at' }, direction: 'ASCENDING' }], limit: 30 });

// ---------- เช็คดวง ----------

// จำนวนครั้งของเราจากเกมที่เริ่มในช่วง [from, to) กฎของฐานข้อมูลให้อ่านได้แค่เจ้าตัว
export const myLuck = (from, to) => query({ from: [{ collectionId: 'luck' }], where: { compositeFilter: { op: 'AND', filters: [['GREATER_THAN_OR_EQUAL', from], ['LESS_THAN', to]]
  .map(([op, v]) => ({ fieldFilter: { field: { fieldPath: 'at' }, op, value: pack(v) } })) } } }, '/players/' + me.pid);
// ยอดของเดือน ('2026-12') ว่ากี่คนครบแล้วและกี่คนอยู่ในช่วงปกติ { all, ok } ไม่บอกว่าใคร mine = ของเราอยู่ในช่วงไหม (null = ยังไม่ครบ)
export async function luckVote(month, mine, retry = true) {
  const tok = await token(), group = 'group/' + month, own = `verdicts/${me.pid}_${month}`;
  const [sum, was] = await Promise.all([find(group, tok), mine == null ? null : find(own, tok)]), { all = 0, ok = 0 } = sum || {};
  if (mine == null || was?.ok === mine) return { all, ok };
  const next = { all: all + (was ? 0 : 1), ok: ok + (mine ? 1 : 0) - (was?.ok ? 1 : 0) };
  try { await commit([put(own, { ok: mine }), put(group, next)], tok); } catch (e) {
    if (e.code !== 'denied') throw e;
    return retry ? luckVote(month, mine, false) : { all, ok }; // มีคนอื่นบวกยอดพร้อมกันพอดี อ่านใหม่แล้วลองอีกครั้ง
  }
  return next;
}

// ส่งไม่สำเร็จเก็บไว้ในเครื่องก่อน แล้วลองใหม่ครั้งหน้า
export function saveGame(doc) {
  keep(UNSENT, { ...load(UNSENT, {}), [doc.id]: doc });
  return flush();
}
const KEEP_LUCK = 30 * 864e5;
let flushing = null, again = false;
export function flush() {
  if (flushing) { again = true; return flushing; }
  return flushing = (async () => {
    do {
      again = false;
      for (const [id, { id: _, luck = {}, own: hands = {}, ...data }] of Object.entries(load(UNSENT, {}))) {
        if (!me || data.host !== me.uid) continue;
        const each = (kind, l) => Object.entries(l).map(([pid, c]) => put(`players/${pid}/${kind}/${id}`, { ...c, at: data.at })), own = [...each('luck', luck), ...each('hands', hands)];
        let sent = false;
        try {
          await commit([put('games/' + id, data)], await token());
          sent = true;
          while (own.length) await commit(own.splice(0, 4), await token()); // กฎจำกัดจำนวนครั้งที่เปิดเอกสารอื่นต่อการส่งหนึ่งครั้ง
        } catch (e) {
          if (e.code !== 'denied') return;
          if (sent && data.at > Date.now() - KEEP_LUCK) continue; // ยังไม่ได้วางกฎใหม่ใน Firebase เก็บไว้ส่งครั้งหน้า
        }
        const now = load(UNSENT, {});
        if (now[id]?.end === data.end) { delete now[id]; keep(UNSENT, Object.keys(now).length ? now : null); } // ระหว่างส่งอาจมีผลใหม่กว่า
      }
    } while (again);
  })().finally(() => { flushing = null; });
}
// ---------- มือของฉัน ----------

// เกมที่มีมือเก็บไว้ ใหม่สุดก่อน ไม่โหลดตัวมือ กฎของฐานข้อมูลให้อ่านได้แค่เจ้าตัว
export const myGames = from => query({ from: [{ collectionId: 'hands' }], select: { fields: ['at', 'mode', 'n', 'net'].map(fieldPath => ({ fieldPath })) },
  where: { fieldFilter: { field: { fieldPath: 'at' }, op: 'GREATER_THAN_OR_EQUAL', value: pack(from) } }, orderBy: [{ field: { fieldPath: 'at' }, direction: 'DESCENDING' }], limit: 200 }, '/players/' + me.pid);
// ตัวเลขของเราจากใบผลของทุกเกมที่เริ่มตั้งแต่ from ขอมาแค่ช่องของตัวเอง
export const myStyle = async from => (await query({ from: [{ collectionId: 'games' }], select: { fields: ['h', 'v', 'r', 's', 'sw'].map(k => ({ fieldPath: `players.\`${me.pid}\`.${k}` })) },
  where: { fieldFilter: { field: { fieldPath: 'at' }, op: 'GREATER_THAN_OR_EQUAL', value: pack(from) } }, orderBy: [{ field: { fieldPath: 'at' }, direction: 'DESCENDING' }], limit: 500 }))
  .map(g => ({ id: g.id, ...g.players?.[me.pid] })).filter(x => x.h);
export const myHands = async id => get(`players/${me.pid}/hands/${id}`, await token());
export const gameSheet = async id => get(`games/${id}`, await token()); // ใบผลของเกมเดียว

// ยอดธีมโต๊ะของเกมที่เริ่มตั้งแต่ from ไม่โหลดส่วนอื่นของใบผล
export const themeUse = from => query({ from: [{ collectionId: 'games' }], select: { fields: [{ fieldPath: 'themes' }] },
  where: { fieldFilter: { field: { fieldPath: 'at' }, op: 'GREATER_THAN_OR_EQUAL', value: pack(from) } }, orderBy: [{ field: { fieldPath: 'at' }, direction: 'DESCENDING' }], limit: 100 });

export const recentGames = n => query({ from: [{ collectionId: 'games' }], orderBy: [{ field: { fieldPath: 'at' }, direction: 'DESCENDING' }], limit: n });

// เกมทั้งหมดที่เริ่มในช่วง [from, to) ทยอยโหลดทีละหน้า
const PAGE = 300;
export async function gamesBetween(from, to, only) { // only = ขอมาแค่ช่องเหล่านี้
  const all = new Map(), at = (op, v) => ({ fieldFilter: { field: { fieldPath: 'at' }, op, value: pack(v) } });
  for (let end = Number.isFinite(to) ? to - 1 : Number.MAX_SAFE_INTEGER; ;) {
    const page = await query({ from: [{ collectionId: 'games' }], ...(only && { select: { fields: only.map(fieldPath => ({ fieldPath })) } }), where: { compositeFilter: { op: 'AND', filters: [at('GREATER_THAN_OR_EQUAL', from), at('LESS_THAN_OR_EQUAL', end)] } },
      orderBy: [{ field: { fieldPath: 'at' }, direction: 'DESCENDING' }], limit: PAGE });
    const before = all.size;
    for (const g of page) all.set(g.id, g);
    if (page.length < PAGE || all.size === before) return [...all.values()];
    end = page.at(-1).at; // เกมที่เริ่มพร้อมกันพอดีจะมาซ้ำ Map ตัดให้
  }
}

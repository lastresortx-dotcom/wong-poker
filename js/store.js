// คุยกับ Firestore ผ่าน REST ส่วนที่ไม่จำว่าใคร login อยู่ คนเรียกส่ง token มาเองทุกครั้ง เว็บกับเซิร์ฟเวอร์แจกไพ่ใช้ไฟล์นี้ร่วมกัน
import cfg from './cloud-config.js';
import { tr } from './lang.js';

export const RENAME_DAYS = 30;
export const ROOT = `projects/${cfg.projectId}/databases/(default)/documents`, base = () => `${cfg.storeUrl || 'https://firestore.googleapis.com/v1'}/${ROOT}`;

export const random = (n, abc = 'abcdefghijkmnpqrstuvwxyz23456789') => [...crypto.getRandomValues(new Uint8Array(n))].map(b => abc[b % 32]).join('');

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
export const fail = code => { throw new CloudError(code); };

// ---------- REST ----------

export async function call(url, body, token, form, more) { // more = header เพิ่ม
  let r;
  try {
    r = await fetch(url, {
      method: body ? 'POST' : 'GET',
      headers: { ...(body && { 'Content-Type': form ? 'application/x-www-form-urlencoded' : 'application/json' }), ...(token && { Authorization: 'Bearer ' + token }), ...more },
      body: body && (form ? new URLSearchParams(body) : JSON.stringify(body)), signal: AbortSignal.timeout?.(12000),
    });
  } catch { fail('offline'); }
  const j = await r.json().catch(() => ({}));
  if (r.ok) return j;
  const e = (Array.isArray(j) ? j[0] : j)?.error, text = `${e?.status || ''} ${e?.message || ''}`;
  const code = /INVALID_LOGIN_CREDENTIALS|INVALID_PASSWORD|EMAIL_NOT_FOUND/.test(text) ? 'wrong' : /TOO_MANY_ATTEMPTS/.test(text) ? 'wait'
    : /TOKEN_EXPIRED|USER_DISABLED|USER_NOT_FOUND|INVALID_REFRESH_TOKEN|UNAUTHENTICATED/.test(text) ? 'signedout'
      : /PERMISSION_DENIED/.test(text) ? 'denied' : /ALREADY_EXISTS/.test(text) ? 'exists' : r.status === 404 ? 'missing' : 'failed';
  if (code !== 'missing') console.warn('cloud', r.status, text.slice(0, 200));
  return fail(code);
}

// แปลงไปกลับระหว่าง JSON ธรรมดากับรูปแบบของ Firestore
export function pack(v) {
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
export const unpackAll = (f = {}) => Object.fromEntries(Object.entries(f).map(([k, v]) => [k, unpack(v)]));

export const get = (path, tok) => call(`${base()}/${path.split('/').map(encodeURIComponent).join('/')}`, null, tok).then(d => unpackAll(d.fields));
export const find = (path, tok) => get(path, tok).catch(e => { if (e.code === 'missing') return null; throw e; });
export const commit = (writes, tok) => call(`${base()}:commit`, { writes }, tok);
// only = แก้เฉพาะช่องนี้, stamp = ช่องที่ให้เซิร์ฟเวอร์ใส่เวลาเอง
// push = เพิ่มรายการต่อท้าย array โดยไม่ต้องอ่านของเดิมก่อน รายการที่มีแล้วไม่เพิ่มซ้ำ
// add = บวกเลขเข้ากับของเดิมที่เซิร์ฟเวอร์ หลายเครื่องบวกพร้อมกันได้
export const put = (path, data, { only, exists, stamp, push, add } = {}) => ({
  update: { name: `${ROOT}/${path}`, fields: packAll(data) }, ...(only && { updateMask: { fieldPaths: only } }),
  ...(exists != null && { currentDocument: { exists } }), ...(stamp && { updateTransforms: stamp.map(f => ({ fieldPath: f, setToServerValue: 'REQUEST_TIME' })) }),
  ...(push && { updateTransforms: Object.entries(push).map(([f, list]) => ({ fieldPath: f, appendMissingElements: { values: list.map(pack) } })) }),
  ...(add && { updateTransforms: Object.entries(add).map(([f, n]) => ({ fieldPath: f, increment: pack(n) })) }),
});
export const del = path => ({ delete: `${ROOT}/${path}` });
export const runQuery = async (q, under = '', tok) => (await call(`${base()}${under}:runQuery`, { structuredQuery: q }, tok))
  .filter(x => x.document).map(x => ({ id: x.document.name.split('/').pop(), ...unpackAll(x.document.fields) }));

// ---------- ใช้ทั้งในเว็บและบนเซิร์ฟเวอร์แจกไพ่ (query ผูก token ของคนเรียกไว้แล้ว) ----------

// เกมทั้งหมดที่เริ่มในช่วง [from, to) ทยอยโหลดทีละหน้า
const PAGE = 300;
export async function gamesIn(query, from, to, only) { // only = ขอมาแค่ช่องเหล่านี้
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
// ใบคะแนน Daily Quiz ของทุกคนในเดือน ('2026-12')
export const quizOf = (query, month) => query({ from: [{ collectionId: 'quiz' }], where: { fieldFilter: { field: { fieldPath: 'month' }, op: 'EQUAL', value: pack(month) } }, limit: 200 });

// ใบผลหนึ่งเกมแยกเป็นเอกสาร [path, ข้อมูล] ตัวเกมต้องถึงก่อน เพราะกฎของฐานข้อมูลเทียบดวงไพ่กับมือของแต่ละคนกับตัวเกม
export function gameWrites({ id, luck = {}, own = {}, ...data }) {
  const each = (kind, l) => Object.entries(l).map(([pid, c]) => [`players/${pid}/${kind}/${id}`, { ...c, at: data.at }]);
  return [['games/' + id, data], ...each('luck', luck), ...each('hands', own)];
}
export const BACK = { used: '', event: '', usedAt: null }; // ตั๋วเข้างาน onsite ที่ยังไม่ได้ใช้
// ตั๋วหนึ่งใบ x = { from, to, toName, value, at, till }
export const passWrite = (id, x, fromName) => put('passes/' + id, { ...x, ...BACK, fromName, at: new Date(x.at), till: new Date(x.till) }, { exists: false });

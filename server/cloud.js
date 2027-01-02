// บัญชีและการส่งผลของห้องหนึ่งห้อง หน้าตาเหมือน js/cloud.js ที่ Host เรียกใช้ แต่ไม่มีใคร login ค้างไว้บนเซิร์ฟเวอร์
// แต่ละคนส่งบัตรผ่านของ Firebase (อายุไม่เกิน 1 ชั่วโมง) มาตอนเข้าห้อง ใช้ถาม Firebase ว่าเป็นเจ้าของบัญชีจริงแล้วทิ้ง
// ผลเกมส่งในชื่อของเซิร์ฟเวอร์เอง กฎของฐานข้อมูลรับผลจากตัวตนนี้เท่านั้น
import { apiKey } from './browser.js';
import firebase from '../js/cloud-config.js';
import server from '../js/server-config.js';
import { call, commit, find, gamesIn, gameWrites, passWrite, put, quizOf, random, runQuery } from '../js/store.js';

const BOX = 'send:'; // ของที่ยังส่งไม่ถึง Firebase อยู่ใน storage ของห้อง ห้องปิดไปแล้วก็ยังอยู่
const DAY = 864e5, MIN = 60000;

// pass = "บัญชี บัตรผ่าน" คืน { uid, pid, name } หรือ null ถ้าไม่ใช่เจ้าของบัญชี
// ลายเซ็นของบัตรผ่าน Firebase เป็นคนตรวจ: ปลอมหรือหมดอายุจะอ่านบัญชีไม่ได้
export async function whoIs(pass) {
  const [, pid, token] = /^([a-z0-9]{12}) ([\w-]+\.[\w-]+\.[\w-]*)$/.exec(pass) || [];
  if (!pid) return null;
  let body;
  try { body = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); } catch { return null; }
  const p = await find('players/' + pid, token).catch(e => { if (['denied', 'signedout'].includes(e.code)) return null; throw e; });
  return p && typeof body.sub === 'string' && p.uid === body.sub && !p.wait ? { uid: body.sub, pid, name: p.name } : null;
}

// เปิดห้อง Grand Final ได้เฉพาะผู้ดูแลกลุ่ม ใช้บัตรผ่านใบเดียวกับที่เพิ่งตรวจ
export const isAdmin = (pass, uid) => find('admins/' + uid, pass.split(' ')[1]).then(Boolean, e => { if (e.code === 'denied') return false; throw e; });

// ตัวตนของเซิร์ฟเวอร์ใน Firebase มีหนึ่งเดียวทั้งเซิร์ฟเวอร์ สมัครเองครั้งแรกที่ใช้ รหัสอยู่ใน storage นี้ที่เดียว ไม่มีใครเห็น
// ไม่สมัครใหม่ให้เองถ้าเข้าไม่ได้ เพราะกฎของฐานข้อมูลผูกไว้กับ uid เดิม
export class Login {
  constructor(kv) { this.kv = kv; }
  pass() { return this.busy ??= this.load().finally(() => { this.busy = null; }); }
  async load() {
    if (this.now?.exp - Date.now() > 10 * MIN) return this.now;
    const { kv } = this, auth = what => call(`${firebase.authUrl || 'https://identitytoolkit.googleapis.com/v1'}/accounts:${what}?key=${apiKey}`,
      { email: me.email, password: me.password, returnSecureToken: true }, null, false, { Referer: server.url + '/' }); // key ของเว็บรับเฉพาะที่อยู่ที่เจ้าของกลุ่มอนุญาตไว้ บอกที่อยู่จริงของเซิร์ฟเวอร์
    const me = kv.get('login') || { email: `${random(16)}@thefinaltable.example`, password: random(32) };
    if (!me.uid) kv.put('login', me); // จดก่อนสมัคร ล่มกลางทางแล้วกลับมาใช้ชื่อเดิม ไม่เกิดบัญชีที่สอง
    const r = me.uid ? await auth('signInWithPassword') : await auth('signUp').catch(() => auth('signInWithPassword'));
    if (!me.uid) kv.put('login', { ...me, uid: r.localId });
    return this.now = { uid: r.localId, token: r.idToken, exp: Date.now() + r.expiresIn * 1000 };
  }
}

export class RoomCloud {
  enabled = true;
  fails = 0; nextAt = 0; // ส่งไม่ผ่านติดกันกี่รอบ และรอบหน้าลองเองได้เมื่อไร
  // kv = storage ของห้อง login() = บัตรผ่านของเซิร์ฟเวอร์ { token, exp } me = เจ้าห้อง { uid, pid, name }
  constructor(kv, login) { this.kv = kv; this.login = login; this.me = kv.get('boss'); }

  get left() { let n = 0; for (const _ of this.kv.list({ prefix: BOX })) n++; return n; }

  // เจ้าห้องอาจเปลี่ยนชื่อหรือตั้ง PIN ใหม่ไปแล้วตั้งแต่เปิดห้อง
  readTicket = async pass => {
    const who = await whoIs(pass);
    if (who?.pid === this.me.pid && (who.uid !== this.me.uid || who.name !== this.me.name)) { this.me = who; this.kv.put('boss', who); }
    return who && { pid: who.pid, name: who.name };
  };
  async token() {
    if (!(this.pass?.exp - Date.now() > MIN)) this.pass = await this.login();
    return this.pass.token;
  }

  // ---------- อ่าน ----------

  query = async (q, under) => runQuery(q, under, await this.token());
  gamesBetween = (from, to, only) => gamesIn(this.query, from, to, only);
  quizMonth = month => quizOf(this.query, month);

  // ---------- ส่งผล ----------

  gameId = () => random(16);
  saveGame(doc) { for (const [path, data] of gameWrites(doc)) this.keep(path, data); return this.flush(); }
  issuePasses(game, days, value, to) {
    const at = Date.now();
    for (const x of to) this.keep(`passes/${game}_${x.pid}`, { from: this.me.pid, fromName: this.me.name, to: x.pid, toName: x.name, value, at, till: at + days * DAY });
    return this.flush();
  }
  keep(path, data) {
    this.rev = (this.rev || 0) + 1;
    try { this.kv.put(BOX + path, { data, rev: this.rev }); } catch (e) { console.error('เก็บผลไม่ได้', path, e); } // ใบเดียวใหญ่เกินไป ไม่ให้เกมหยุด
  }

  flush() {
    if (this.flushing) { this.again = true; return this.flushing; }
    return this.flushing = (async () => {
      do { this.again = false; await this.send(); } while (this.again);
    })().catch(e => { if (!e.code) console.error(e); }).finally(() => {
      this.flushing = null;
      this.fails = this.left ? this.fails + 1 : 0;
      this.nextAt = Date.now() + Math.min(2 ** this.fails * MIN / 4, 30 * MIN); // Firebase ไม่รับนานๆ ไม่ต้องถามทุก 15 วินาที
    });
  }
  retry() { if (this.left && Date.now() >= this.nextAt) return this.flush(); }
  // เรียงตามชื่อ ตัวเกม (games) จึงไปก่อนมือของแต่ละคน (players) ซึ่งกฎเทียบกับตัวเกม
  async send() {
    const list = [...this.kv.list({ prefix: BOX })].map(([key, { data, rev }]) => ({ key, path: key.slice(BOX.length), data, rev }));
    const small = list.filter(x => x.path.startsWith('players/')), jobs = list.filter(x => !small.includes(x)).map(x => [x]);
    while (small.length) jobs.push(small.splice(0, 4)); // กฎจำกัดจำนวนครั้งที่เปิดเอกสารอื่นต่อการส่งหนึ่งครั้ง
    for (const job of jobs) {
      const token = await this.token(), [{ path, data }] = job, hand = path.startsWith('players/');
      try {
        if (!path.startsWith('passes/')) await commit(job.map(x => put(x.path, x.data)), token);
        else if (!await find(path, token)) { const { fromName = this.me.name, ...x } = data; await commit([passWrite(path.slice(7), x, fromName)], token); }
      } catch (e) {
        if (e.code === 'signedout') this.pass = null;
        if (['signedout', 'offline'].includes(e.code) || (e.code === 'denied' && path.startsWith('games/'))) return; // กฎยังไม่รู้จักเซิร์ฟเวอร์นี้ เก็บไว้ทั้งหมด
        if (e.code !== 'denied' || !hand) continue; // ลองใหม่รอบหน้า
        if (job.length > 1) { jobs.push(...job.map(x => [x])); continue; } // หาว่าใบไหนที่ไม่รับ
        await find('games/' + path.split('/')[3], token); // อ่านใบผลไม่ได้ = ยังไม่ได้วางกฎใหม่ หยุดไว้ก่อน ยังไม่ทิ้ง
        console.error('Firebase ไม่รับผล', path);
      }
      for (const x of job) if (this.kv.get(x.key)?.rev === x.rev) this.kv.delete(x.key); // ระหว่างส่งอาจมีผลใหม่กว่า
    }
  }
}

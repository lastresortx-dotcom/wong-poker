// บัญชีและการส่งผลของห้องหนึ่งห้อง หน้าตาเหมือน js/cloud.js ที่ Host เรียกใช้ แต่ไม่มีใคร login ค้างไว้บนเซิร์ฟเวอร์
// แต่ละคนส่งบัตรผ่านของ Firebase (อายุไม่เกิน 1 ชั่วโมง) มาตอนเข้าห้อง ใช้ถาม Firebase ว่าเป็นเจ้าของบัญชีจริงแล้วทิ้ง
// เก็บไว้เฉพาะของเจ้าห้อง ในหน่วยความจำอย่างเดียว เพราะผลเกมส่งในชื่อเจ้าห้องตามกฎเดิมของฐานข้อมูล
import { CloudError, commit, find, gamesIn, gameWrites, passWrite, put, quizOf, random, runQuery } from '../js/store.js';

const BOX = 'send:'; // ของที่ยังส่งไม่ถึง Firebase อยู่ใน storage ของห้อง ห้องปิดไปแล้วก็ยังอยู่
const DAY = 864e5;

// pass = "บัญชี บัตรผ่าน" คืน { uid, pid, name, token, exp } หรือ null ถ้าไม่ใช่เจ้าของบัญชี
// ลายเซ็นของบัตรผ่าน Firebase เป็นคนตรวจ: ปลอมหรือหมดอายุจะอ่านบัญชีไม่ได้
export async function whoIs(pass) {
  const [, pid, token] = /^([a-z0-9]{12}) ([\w-]+\.[\w-]+\.[\w-]*)$/.exec(pass) || [];
  if (!pid) return null;
  let body;
  try { body = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); } catch { return null; }
  const p = await find('players/' + pid, token).catch(e => { if (['denied', 'signedout'].includes(e.code)) return null; throw e; });
  return p && typeof body.sub === 'string' && p.uid === body.sub && !p.wait ? { uid: body.sub, pid, name: p.name, token, exp: body.exp * 1000 } : null;
}
export const isAdmin = async who => !!await find('admins/' + who.uid, who.token);

export class RoomCloud {
  enabled = true;
  onNeed = () => {}; // ห้องใส่ให้: ขอบัตรผ่านใบใหม่จากเจ้าห้อง
  // kv = storage ของห้อง me = เจ้าห้อง { uid, pid, name }
  constructor(kv) { this.kv = kv; this.me = kv.get('boss'); }

  get ready() { return !!this.who && this.who.exp - Date.now() > 30000; }
  get left() { let n = 0; for (const _ of this.kv.list({ prefix: BOX })) n++; return n; }

  readTicket = async pass => {
    const who = await whoIs(pass);
    if (who?.pid === this.me.pid) this.take(who);
    return who && { pid: who.pid, name: who.name };
  };
  // บัตรผ่านของเจ้าห้อง ชื่อและตัวตนอาจเปลี่ยนไปแล้วตั้งแต่เปิดห้อง
  take({ uid, name, token, exp }) {
    this.who = { token, exp };
    if (uid !== this.me.uid || name !== this.me.name) { this.me = { ...this.me, uid, name }; this.kv.put('boss', this.me); }
    this.flush();
  }

  need() { if (!(Date.now() - this.needAt < 10000)) { this.needAt = Date.now(); this.onNeed(); } }

  // ---------- อ่าน ----------

  query = async (q, under) => {
    if (!this.ready) throw new CloudError('signedout');
    return runQuery(q, under, this.who.token);
  };
  gamesBetween = (from, to, only) => gamesIn(this.query, from, to, only);
  quizMonth = month => quizOf(this.query, month);

  // ---------- ส่งผล ----------

  gameId = () => random(16);
  saveGame(doc) { for (const [path, data] of gameWrites(doc)) this.keep(path, data); return this.flush(); }
  issuePasses(game, days, value, to) {
    const at = Date.now();
    for (const x of to) this.keep(`passes/${game}_${x.pid}`, { from: this.me.pid, to: x.pid, toName: x.name, value, at, till: at + days * DAY });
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
    })().catch(e => { if (!e.code) console.error(e); }).finally(() => { this.flushing = null; });
  }
  // เรียงตามชื่อ ตัวเกม (games) จึงไปก่อนมือของแต่ละคน (players) ซึ่งกฎเทียบกับตัวเกม
  async send() {
    const list = [...this.kv.list({ prefix: BOX })].map(([key, { data, rev }]) => ({ key, path: key.slice(BOX.length), data, rev }));
    const small = list.filter(x => x.path.startsWith('players/')), jobs = list.filter(x => !small.includes(x)).map(x => [x]);
    while (small.length) jobs.push(small.splice(0, 4)); // กฎจำกัดจำนวนครั้งที่เปิดเอกสารอื่นต่อการส่งหนึ่งครั้ง
    for (const job of jobs) {
      if (!this.ready) return this.need();
      const { token } = this.who, [{ path, data }] = job, pass = path.startsWith('passes/');
      try {
        if (!pass) await commit(job.map(x => put(x.path, x.data)), token);
        else if (!await find(path, token)) await commit([passWrite(path.slice(7), data, this.me.name)], token);
      } catch (e) {
        if (e.code === 'signedout') { this.who = null; return this.need(); }
        if (e.code === 'offline') return;
        if (e.code !== 'denied' || pass) continue; // ลองใหม่รอบหน้า
        if (job.length > 1) { jobs.push(...job.map(x => [x])); continue; } // หาว่าใบไหนที่ไม่รับ
        console.error('Firebase ไม่รับผล', path);
      }
      for (const x of job) if (this.kv.get(x.key)?.rev === x.rev) this.kv.delete(x.key); // ระหว่างส่งอาจมีผลใหม่กว่า
    }
  }
}

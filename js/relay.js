// ทางสำรองเมื่อสองเครื่องต่อกันตรงๆ (WebRTC) ไม่ได้: ส่งผ่าน MQTT broker สาธารณะบน WebSocket
// broker เห็นแค่ข้อมูลที่เข้ารหัสแล้ว (ECDH P-256 -> HKDF -> AES-GCM กุญแจใหม่ทุกการเชื่อมต่อ)

const BROKERS = ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt'];
const enc = new TextEncoder(), dec = new TextDecoder();
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const randomId = n => hex(crypto.getRandomValues(new Uint8Array(n)));
const concat = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
};

async function baseTopic(code) {
  return 'wongpoker1/' + hex(await crypto.subtle.digest('SHA-256', enc.encode('room:' + code))).slice(0, 32);
}

// ---------- MQTT 3.1.1 เท่าที่ใช้ (QoS 0) ----------

const str = s => { const b = enc.encode(s); return concat([b.length >> 8, b.length & 255], b); };
function packet(head, ...body) {
  const b = concat(...body), len = [];
  let n = b.length;
  do { len.push((n % 128) | (n > 127 ? 128 : 0)); n = Math.floor(n / 128); } while (n);
  return concat([head], len, b);
}

class Mqtt {
  constructor(url, topic, { onReady, onMessage, onClose }) {
    const ws = this.ws = new WebSocket(url, 'mqtt');
    ws.binaryType = 'arraybuffer';
    let buf = new Uint8Array(0);
    ws.onopen = () => ws.send(packet(0x10, str('MQTT'), [4, 2, 0, 60], str('wp' + randomId(10))));
    let asked = 0; // ถามแล้วยังไม่มีอะไรตอบกลับมากี่ครั้ง
    ws.onmessage = e => {
      asked = 0;
      buf = concat(buf, new Uint8Array(e.data));
      for (;;) {
        let len = 0, i = 1, b;
        do { if (i >= buf.length) return; b = buf[i]; len += (b & 127) * 128 ** (i - 1); i++; } while (b & 128 && i < 5);
        if (buf.length < i + len) return;
        const type = buf[0] >> 4, body = buf.slice(i, i + len);
        buf = buf.slice(i + len);
        if (type === 2) {
          if (body[1]) return ws.close();
          ws.send(packet(0x82, [0, 1], str(topic), [0]));
        } else if (type === 9) {
          if (body[2] & 128) return ws.close();
          this.ready = true;
          onReady();
        } else if (type === 3) {
          const n = body[0] << 8 | body[1];
          onMessage(dec.decode(body.subarray(2, 2 + n)), body.subarray(2 + n));
        }
      }
    };
    const end = () => { if (this.over) return; this.over = true; this.ready = false; clearInterval(this.ping); clearTimeout(late); onClose(); };
    ws.onclose = end;
    const late = setTimeout(() => { if (!this.ready) { ws.close(); end(); } }, 8000); // broker ไม่ตอบตั้งแต่แรก
    // สายตายเงียบๆ (เน็ตสลับ) เบราว์เซอร์อาจไม่บอกเป็นนาที ถาม 2 ครั้งไม่ตอบถือว่าหลุด
    this.ping = setInterval(() => {
      if (asked++ >= 2) { ws.close(); return end(); }
      if (this.ready) ws.send(packet(0xc0));
    }, 10000);
  }
  publish(topic, data) { if (this.ready && this.ws.readyState === 1) this.ws.send(packet(0x30, str(topic), data)); }
  close() { this.ws.close(); }
}

// ---------- การเชื่อมต่อที่เข้ารหัส หน้าตาเหมือน DataConnection ของ PeerJS ----------

const KEY = 0, DATA = 1;
const newKeys = () => crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
const rawPub = async keys => new Uint8Array(await crypto.subtle.exportKey('raw', keys.publicKey));

async function derive(keys, theirPub, code) {
  const pub = await crypto.subtle.importKey('raw', theirPub, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const bits = await crypto.subtle.deriveBits({ name: 'ECDH', public: pub }, keys.privateKey, 256);
  const ikm = await crypto.subtle.importKey('raw', bits, 'HKDF', false, ['deriveKey']);
  const key = info => crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: enc.encode(code), info: enc.encode(info) },
    ikm, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  return { c2h: await key('c2h'), h2c: await key('h2c') };
}

class RelayConn {
  constructor(write) {
    Object.assign(this, { write, open: false, handlers: {}, sent: 0, seen: 0, outQ: Promise.resolve(), inQ: Promise.resolve() });
  }
  on(ev, fn) { (this.handlers[ev] ||= []).push(fn); }
  emit(ev, x) { for (const f of this.handlers[ev] || []) f(x); }
  start(tx, rx) { this.tx = tx; this.rx = rx; this.open = true; this.emit('open'); }

  send(msg) {
    const n = ++this.sent, text = enc.encode(JSON.stringify(msg));
    // ตัวนับเป็น IV จึงไม่ซ้ำภายใต้กุญแจเดียวกัน และใช้กันการส่งซ้ำได้ด้วย
    const iv = new Uint8Array(12);
    new DataView(iv.buffer).setUint32(8, n);
    this.outQ = this.outQ.then(async () => {
      const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, this.tx, text);
      this.write(concat([DATA], iv, new Uint8Array(ct)));
    }).catch(() => {});
    return this.outQ;
  }

  receive(body) {
    this.inQ = this.inQ.then(async () => {
      if (!this.open || body.length < 30) return;
      const iv = body.slice(1, 13), n = new DataView(iv.buffer).getUint32(8);
      if (n <= this.seen) return;
      const msg = JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, this.rx, body.slice(13))));
      this.seen = n;
      if (msg?.t === '_close') this.end(); else this.emit('data', msg);
    }).catch(() => { /* ข้อความปลอมหรือเสีย ทิ้งไป */ });
  }

  end() {
    if (this.ended) return;
    this.ended = true; this.open = false;
    this.emit('close');
  }
  close() {
    if (this.ended) return;
    if (this.open) this.send({ t: '_close' }).then(() => this.cleanup?.());
    else this.cleanup?.();
    this.end();
  }
}

// ฝั่งเจ้าห้อง: ฟังทุก broker พร้อมกัน
export class RelayHost {
  constructor(code, onConn, onReady) {
    Object.assign(this, { code, onConn, onReady, links: [] });
    baseTopic(code).then(base => { this.base = base; BROKERS.forEach((url, i) => this.listen(url, i)); });
  }

  listen(url, i) {
    if (this.closed) return;
    const conns = this.links[i]?.conns || new Map(); // broker หลุดแล้วต่อใหม่ คนเดิมยังอยู่
    const mqtt = new Mqtt(url, this.base + '/h/+', {
      onReady: () => this.onReady(),
      onMessage: (topic, body) => this.message(i, topic.split('/').pop(), body),
      onClose: () => setTimeout(() => this.listen(url, i), 3000),
    });
    this.links[i] = { mqtt, conns };
  }

  async message(i, cid, body) {
    const { conns } = this.links[i], old = conns.get(cid);
    if (body[0] === DATA) return old?.conn?.receive(body);
    if (body[0] !== KEY || body.length !== 66) return;
    if (old) { if (old.reply && hex(body) === old.hello) old.reply(); return; } // เพื่อนส่งซ้ำเพราะยังไม่ได้คำตอบ
    if (conns.size >= 40) return;
    const entry = { hello: hex(body) };
    conns.set(cid, entry);
    try {
      const keys = await newKeys(), pub = await rawPub(keys), k = await derive(keys, body.slice(1), this.code);
      const write = data => this.links[i].mqtt.publish(this.base + '/c/' + cid, data);
      const conn = entry.conn = new RelayConn(write);
      entry.reply = () => write(concat([KEY], pub));
      conn.on('close', () => conns.delete(cid));
      this.onConn(conn);
      conn.start(k.h2c, k.c2h);
      entry.reply();
    } catch { conns.delete(cid); }
  }

  close() { this.closed = true; for (const l of this.links) l?.mqtt.close(); }
}

// ฝั่งเพื่อน: ลองทุก broker ใครตอบก่อนใช้อันนั้น
export function relayConnect(code) {
  const links = [];
  let timer, done = false, stopped = false;
  const stop = () => { stopped = true; clearInterval(timer); for (const l of links) l.mqtt.close(); };
  const conn = new RelayConn(data => conn.link?.publish(conn.topic, data));
  conn.cleanup = stop;
  (async () => {
    const base = await baseTopic(code);
    if (stopped) return;
    for (const url of BROKERS) {
      const cid = randomId(12), keys = await newKeys(), hello = concat([KEY], await rawPub(keys)), up = base + '/h/' + cid;
      if (stopped) return;
      const link = { hi: () => link.mqtt.publish(up, hello) };
      const dial = () => {
        link.mqtt = new Mqtt(url, base + '/c/' + cid, {
          onReady: () => link.hi(),
          onMessage: async (_, body) => {
            if (conn.link === link.mqtt && body[0] === DATA) return conn.receive(body);
            if (body[0] !== KEY || body.length !== 66 || done) return;
            done = true; clearInterval(timer);
            try {
              const k = await derive(keys, body.slice(1), code);
              if (stopped) return;
              conn.link = link.mqtt; conn.topic = up;
              for (const l of links) if (l !== link) l.mqtt.close();
              conn.start(k.c2h, k.h2c);
            } catch { done = false; }
          },
          onClose: () => {
            if (conn.link === link.mqtt) conn.end();
            else if (!stopped && !done) setTimeout(() => { if (!stopped && !done) dial(); }, 1500); // เน็ตยังไม่กลับ ลองใหม่จนกว่าจะติด
          },
        });
      };
      dial();
      links.push(link);
    }
    timer = setInterval(() => links.forEach(l => l.hi()), 2000);
  })().catch(() => conn.end());
  return conn;
}

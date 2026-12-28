// ให้ไฟล์เทสต์รันด้วย node --test ได้ ต้อง import เป็นบรรทัดแรก ก่อนไฟล์ใน js/ ที่อ่าน location ตั้งแต่ตอนโหลด
// ในเบราว์เซอร์ไฟล์นี้ไม่ทำอะไร ใช้ของจริงทั้งหมด และห้ามใช้ await ชั้นนอกสุด เพราะไฟล์ใน js/ จะโหลดแซงไปก่อน
if (typeof document === 'undefined') {
  // DOM เท่าที่เทสต์ใช้: ไล่ข้อความและ attribute ใน <body>
  const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };
  const decode = s => s.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (all, dec, hex, name) => {
    if (name && !(name in NAMED)) throw new Error(`test/env.mjs ยังไม่รู้จัก ${all}`);
    return name ? NAMED[name] : String.fromCodePoint(dec ? +dec : parseInt(hex, 16));
  });
  class Page {
    constructor(html) {
      const body = html.match(/<body[^>]*>[^]*(?=<\/body>)/i)?.[0] ?? '', texts = [], els = [];
      for (const [, tag, attrs, text] of body.matchAll(/<!--[^]*?-->|<\/[^>]*>|<([a-z][\w-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>|([^<]+)/gi)) {
        if (text) texts.push({ data: decode(text) });
        else if (tag) els.push({ attributes: [...attrs.matchAll(/([^\s=/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"']+)))?/g)].map(([, name, a, b, c]) => ({ name, value: decode(a ?? b ?? c ?? '') })) });
      }
      this.texts = texts;
      this.documentElement = {};
      this.body = { querySelectorAll: () => els.slice(1) };
      this.visibilityState = 'visible';
    }
    createTreeWalker() { const left = [...this.texts]; return { currentNode: null, nextNode() { const n = left.shift() ?? null; if (n) this.currentNode = n; return n; } }; }
    querySelectorAll() { return []; }
    addEventListener() {}
    removeEventListener() {}
  }

  const set = (name, value) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  const saved = new Map();
  set('location', new URL('http://localhost/test/'));
  set('localStorage', { getItem: k => saved.get(k) ?? null, setItem: (k, v) => { saved.set(k, String(v)); }, removeItem: k => { saved.delete(k); } });
  set('document', new Page(''));
  set('NodeFilter', { SHOW_TEXT: 4 });
  set('DOMParser', class { parseFromString(html) { return new Page(html); } });
  set('matchMedia', () => ({ matches: false, addEventListener() {} }));
  set('addEventListener', () => {});
  set('removeEventListener', () => {});
  // อ่านไฟล์ในโปรเจกต์ได้อย่างเดียว เทสต์จึงไม่มีทางยิงไปที่ Firebase จริง
  set('fetch', async url => {
    if (new URL(url, location).protocol !== 'file:') throw new TypeError(`เทสต์ห้ามต่อเน็ต: ${url}`);
    const { readFile } = await import('node:fs/promises');
    return new Response(await readFile(new URL(url)));
  });
}

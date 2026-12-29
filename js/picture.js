// วาดไฮไลต์ทัวร์เป็นรูปเดียวไว้เซฟหรือส่งต่อ วาดในเครื่องตัวเอง ไม่ส่งไปไหน
import { tr } from './lang.js';

const W = 1080, PAD = 56, GAP = 44, COL = (W - PAD * 2 - GAP) / 2;
const GOLD = '#ffd34d', INK = '#f4f4f5', DIM = '#b9bdc4', LINE = '#5d626b', PANEL = '#26282d';
const BODY = '"Bai Jamjuree", "Leelawadee UI", Thonburi, sans-serif', TITLE = '"Bungee Inline", ' + BODY;
// ดอกไพ่วาดเอง (กรอบ 20x20) เพราะบางเครื่องเปลี่ยนตัวอักษรดอกไพ่เป็นอีโมจิ
const SUIT = {
  h: ['#c8161d', 'M10 18C4 13 1 10 1 6.2 1 3.4 3.1 1.5 5.6 1.5 7.4 1.5 9.1 2.5 10 4.2 10.9 2.5 12.6 1.5 14.4 1.5 16.9 1.5 19 3.4 19 6.2 19 10 16 13 10 18z'],
  d: ['#1a5fd0', 'M10 1 17 10 10 19 3 10z'],
  s: ['#16161c', 'M10 1C12 5 18.5 8 18.5 12.3 18.5 15 16.5 16.5 14.4 16.5 13 16.5 11.8 15.9 11 14.9 11.2 16.8 11.8 18 13 19H7C8.2 18 8.8 16.8 9 14.9 8.2 15.9 7 16.5 5.6 16.5 3.5 16.5 1.5 15 1.5 12.3 1.5 8 8 5 10 1z'],
  c: ['#14783c', 'M10 1a4.3 4.3 0 0 1 3.7 6.5A4.3 4.3 0 1 1 11 14.2c.2 2 .8 3.6 2 4.8H7c1.2-1.2 1.8-2.8 2-4.8A4.3 4.3 0 1 1 6.3 7.5 4.3 4.3 0 0 1 10 1z'],
};

function paint(g, d, H) {
  g.fillStyle = '#151619'; g.fillRect(0, 0, W, H);
  g.strokeStyle = '#ffffff08'; g.lineWidth = 3;
  g.beginPath(); for (let x = -H; x < W; x += 18) { g.moveTo(x, H); g.lineTo(x + H, 0); } g.stroke();

  // ข้อความบรรทัดเดียว ยาวเกินก็ย่อตัวลง ยังไม่พอค่อยตัดท้าย
  const text = (t, x, y, max, s, c = INK, w = 400, align = 'left', face = BODY) => {
    let z = s;
    const wide = () => { g.font = `${w} ${z}px ${face}`; return g.measureText(t).width; };
    while (wide() > max && z > s * .62) z--;
    if (wide() > max) { while (t && g.measureText(t + '…').width > max) t = t.slice(0, -1); t += '…'; }
    g.fillStyle = c; g.textAlign = align; g.fillText(t, x, y);
    return g.measureText(t).width;
  };
  const box = (x, y, w, h, r, c) => {
    g.fillStyle = c; g.beginPath(); g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.fill();
  };
  const cardsWide = (list, s) => list.length * (s * 1.62 + 6) - 6;
  const cards = (list, x, y, s) => list.forEach((c, i) => { // y = เส้นฐานของตัวอักษร
    const [color, path] = SUIT[c[1]], at = x + i * (s * 1.62 + 6);
    box(at, y - s * .98, s * 1.62, s * 1.26, s * .16, '#fff');
    g.save(); g.translate(at + s * .46, y); if (c[0] === 'T') g.scale(.68, 1); // 10 บีบให้แคบ ไม่ใช่ย่อให้เล็ก
    text(c[0] === 'T' ? '10' : c[0], 0, 0, s * 2, s, color, 700, 'center'); g.restore();
    g.save(); g.translate(at + s * .84, y - s * .72); g.scale(s * .036, s * .036); g.fillStyle = color; g.fill(new Path2D(path)); g.restore();
  });
  const rule = (x, y, w) => { g.fillStyle = LINE; g.fillRect(x, y, w, 2); };
  const pairs = (list, y, draw) => { for (let i = 0; i < list.length; i += 2) y = Math.max(...list.slice(i, i + 2).map((x, k) => draw(x, PAD + k * (COL + GAP), y))); return y; };

  text('The Final Table', PAD, 122, W - PAD * 2, 84, INK, 400, 'left', TITLE);
  text(d.sub, PAD, 182, W - PAD * 2, 34, DIM);
  let y = 222;

  const [top, ...next] = d.podium;
  if (top) {
    box(PAD, y, W - PAD * 2, 190, 22, PANEL);
    text('🏆', PAD + 30, y + 129, 120, 92);
    const got = top.get ? text(top.get, W - PAD - 32, y + 129, 300, 60, INK, 700, 'right') + 24 : 0;
    text(d.tix ? tr`ได้ตั๋ว` : tr`แชมป์`, PAD + 168, y + 50, 300, 30, DIM);
    text(top.name, PAD + 168, y + 142, W - PAD * 2 - 200 - got, 74, GOLD, 700);
    y += 190;
    if (next.length) {
      pairs(next, y, (p, x, y) => {
        const got = p.get ? text(p.get, x + COL, y + 60, 180, 36, INK, 700, 'right') + 16 : 0;
        text(String(p.place), x + 6, y + 60, 40, 36, DIM, 700);
        text(p.name, x + 48, y + 60, COL - 48 - got, 38, INK, 600);
        return y;
      });
      y += 82;
    }
    y += 26;
  }

  y = pairs(d.moments, y, (m, x, y) => {
    rule(x, y, COL);
    text(m.title, x, y + 48, COL, 34, GOLD, 700);
    text(m.big, x, y + 112, COL, 54, INK, 700);
    text(m.name, x, y + 158, COL, 34, INK, 600);
    y += 158;
    if (m.more) { text(m.more, x, y + 40, COL, 26, DIM); y += 40; }
    if (m.board.length) { cards(m.board, x, y + 62, 38); y += 76; }
    for (const r of m.rows) {
      const net = `${r.net > 0 ? '+' : r.net < 0 ? '−' : ''}${Math.abs(r.net)}`, wide = cardsWide(r.cards, 28), left = COL - 92 - wide - 14;
      if (r.star) box(x - 10, y + 10, COL + 20, r.hand ? 74 : 54, 10, '#4c525c88');
      text(net, x + COL, y + 47, 84, 32, r.net > 0 ? '#7ddba6' : r.net < 0 ? '#ff9088' : DIM, 700, 'right');
      cards(r.cards, x + COL - 92 - wide, y + 46, 28);
      text(r.name, x, y + 46, left, 30);
      if (r.hand) text(r.hand, x, y + 74, left + wide, 22, DIM);
      y += r.hand ? 82 : 60;
    }
    text(m.foot, x, y + 40, COL, 23, DIM);
    return y + 74;
  });

  if (d.nicks.length) {
    rule(PAD, y, W - PAD * 2);
    text(tr`ฉายาประจำทัวร์`, PAD, y + 50, COL, 34, GOLD, 700);
    y = pairs(d.nicks, y + 62, (n, x, y) => {
      const name = text(n.name, x + COL, y + 44, COL * .48, 30, INK, 400, 'right');
      text(n.title, x, y + 44, COL - name - 18, 34, INK, 700);
      text(n.why, x, y + 80, COL, 25, DIM);
      return y + 100;
    }) + 10;
  }
  text(d.foot, W / 2, y + 42, W - PAD * 2, 27, DIM, 400, 'center');
  return y + 76;
}

export async function picture(d) {
  const all = JSON.stringify(d), load = [400, 600, 700].map(w => document.fonts.load(`${w} 30px "Bai Jamjuree"`, all));
  await Promise.race([Promise.allSettled([...load, document.fonts.load('400 84px "Bungee Inline"', 'The Final Table')]), new Promise(ok => setTimeout(ok, 4000))]); // เน็ตช้าก็ใช้ฟอนต์ในเครื่อง
  const c = document.createElement('canvas');
  c.width = W; c.height = 1;
  const H = Math.ceil(paint(c.getContext('2d'), d, 1)); // รอบแรกวัดความสูง
  c.height = H;
  paint(c.getContext('2d'), d, H);
  return c;
}

// ปุ่มบันทึกและส่งรูป: iPhone เซฟผ่านแผ่นแชร์ เครื่องอื่นดาวน์โหลดได้เลย
export function saveActs(h, blob, name) {
  const file = new File([blob], name, { type: blob.type });
  const ios = /iP(hone|ad|od)/.test(navigator.userAgent) || (/^Mac/.test(navigator.platform) && navigator.maxTouchPoints > 1);
  const can = !!navigator.canShare?.({ files: [file] }), share = () => navigator.share({ files: [file] }).catch(() => {}); // กดยกเลิกก็ไม่ต้องทำอะไร
  const save = () => {
    const url = URL.createObjectURL(blob), a = h('a', { href: url, download: name });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  };
  return [h('div', { class: 'acts' }, ios && can ? h('button', { class: 'btn primary', onclick: share }, tr`บันทึกหรือส่งรูป`)
    : [h('button', { class: 'btn primary', onclick: save }, tr`บันทึกรูป`), can && h('button', { class: 'btn', onclick: share }, tr`ส่งรูป`)]),
  h('p', { class: 'hint' }, tr`ถ้ากดแล้วไม่มีอะไรขึ้น ให้แตะค้างที่รูปแล้วเลือกบันทึก`)];
}

// ย่อรูปที่เลือกจากเครื่องทั้งใบ ไม่ตัดขอบ ให้เหลือไม่เกิน max ตัวอักษร
export async function fitPicture(file, side, max) {
  const img = new Image(), url = URL.createObjectURL(file), c = document.createElement('canvas'), g = c.getContext('2d');
  try {
    img.src = url;
    await img.decode();
    const w = img.naturalWidth, t = img.naturalHeight;
    for (const k of w && t ? [1, .75, .55] : []) {
      const z = Math.min(1, side * k / Math.max(w, t));
      c.width = Math.max(1, Math.round(w * z)); c.height = Math.max(1, Math.round(t * z));
      g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high'; // รูปพื้นใสต้องได้พื้นขาว ไม่งั้นสแกนไม่ติด
      g.drawImage(img, 0, 0, c.width, c.height);
      for (const q of [.9, .75, .6]) { const out = c.toDataURL('image/jpeg', q); if (out.length < max) return out; }
    }
    throw new Error(tr`รูปใหญ่เกินไป`);
  } finally { URL.revokeObjectURL(url); }
}

export async function pictureDialog({ h, openDialog }, d, name) {
  const c = await picture(d), blob = await new Promise(ok => c.toBlob(ok, 'image/png'));
  openDialog(h('h2', {}, tr`รูปไฮไลต์`), ...saveActs(h, blob, name),
    h('img', { class: 'shot', src: c.toDataURL('image/png'), alt: tr`รูปไฮไลต์ของทัวร์`, width: c.width, height: c.height }));
  document.getElementById('dlg').scrollTop = 0;
}

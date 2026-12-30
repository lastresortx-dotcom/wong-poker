# เซิร์ฟเวอร์แจกไพ่ (ตัวทดลอง)

ย้ายการแจกไพ่จากเบราว์เซอร์ของเจ้าห้องมาไว้บน Cloudflare Durable Objects หนึ่งห้องคือหนึ่ง object ทัวร์สองโต๊ะก็อยู่ในห้องเดียว **เว็บจริงยังไม่เรียกใช้โฟลเดอร์นี้**

- กติกาเป็นไฟล์เดียวกับเว็บ (`js/engine.js`) และการคุมห้องเป็น `Host` ใน `js/net.js` แก้กติกาที่เดียวได้ทั้งสองทาง
- แต่ละคนได้แค่ไพ่ตัวเอง เจ้าห้องก็เช่นกัน และเจ้าห้องปิดเครื่องได้ เกมเดินต่อ
- เกมถูกเก็บทุกครั้งที่เปลี่ยน เซิร์ฟเวอร์รีสตาร์ตแล้วเล่นมือเดิมต่อ
- ไม่มีใครต่ออยู่ 1 นาที ห้องหยุดรอโดยเวลาไม่เดิน ครบ 24 ชั่วโมงแล้วลบ

ยังไม่มีในตัวทดลอง: ตรวจบัญชี ส่งผลขึ้นอันดับ ตั๋ว satellite และเหรียญตรา ตัวนี้ปิด Firebase ไว้ทั้งหมด (`browser.js`) จึงไม่แตะข้อมูลจริง

## ไฟล์

| ไฟล์ | หน้าที่ |
|---|---|
| `index.js` | ทางเข้า เปิดห้อง ปลุกและพักห้อง |
| `room.js` | ห้องหนึ่งห้อง ต่อยอดจาก `Host` |
| `browser.js` | ค่าแทนของเบราว์เซอร์ และปิด Firebase |
| `client.js` | ฝั่งผู้เล่น ต่อด้วย WebSocket |
| `bots.mjs`, `idle.mjs`, `open.mjs` | ทดสอบกับเซิร์ฟเวอร์ที่รันอยู่จริง |

## ลองในเครื่อง

```
cd server
npm install
echo "TRIAL_KEY=localtest" > .dev.vars
npx wrangler dev
node bots.mjs http://localhost:8787 --key=localtest --bots=10 --drop
node bots.mjs http://localhost:8787 --key=localtest --mode=tour --bots=18
node bots.mjs http://localhost:8787 --key=localtest --mode=tour --bots=2 --push
```

บอทตรวจให้ว่าไพ่คนอื่น สำรับ และ token ไม่หลุดมา ชิปรวม (cash) เท่าที่ซื้อ และทุกตัวต่อกลับได้ `--drop` ตัดสายสุ่มทุกวินาที `--push` all-in ทุกมือให้ทัวร์จบเร็ว เทสต์ที่ไม่ต้องเปิดเซิร์ฟเวอร์อยู่ที่ `test/server.test.mjs`

## เอาขึ้น Cloudflare

```
npx wrangler login
npx wrangler secret put TRIAL_KEY
npx wrangler deploy
```

`TRIAL_KEY` คือกุญแจสำหรับเปิดห้อง ตั้งให้ยาวและเดายาก ไม่ได้ตั้งไว้จะเปิดห้องไม่ได้

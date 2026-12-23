# เปิดใช้บัญชีและสถิติด้วย Firebase

ทำครั้งเดียว ใช้แผนฟรี (Spark) ไม่ต้องใส่บัตร ชื่อปุ่มในหน้า Firebase อาจต่างจากนี้เล็กน้อย

## 1. สร้างโปรเจกต์
1. เปิด <https://console.firebase.google.com> แล้ว login ด้วยบัญชี Google
2. กด **Create a project** ตั้งชื่ออะไรก็ได้ เช่น `final-table` และปิด Google Analytics ได้

## 2. เปิดระบบ login
1. เมนู **Authentication** → **Get started**
2. แท็บ **Sign-in method** → **Email/Password** → เปิดสวิตช์แรก (ไม่ต้องเปิด Email link) → **Save**

ผู้เล่นไม่ต้องใช้อีเมล เว็บสร้างอีเมลสมมุติให้เอง

## 3. สร้างฐานข้อมูล
1. เมนู **Firestore Database** → **Create database**
2. เลือกที่ตั้ง `asia-southeast1` (สิงคโปร์) ใช้ชื่อฐานข้อมูล `(default)` ตามเดิม และเลือก **production mode**
3. แท็บ **Rules** → ลบของเดิม วางเนื้อหาทั้งไฟล์ [firestore.rules](firestore.rules) → **Publish**

ถ้าไฟล์ `firestore.rules` เปลี่ยน ต้องวางและ Publish ใหม่อีกครั้ง ข้อมูลเดิมไม่หาย (เพิ่มส่วน `live` สำหรับงาน onsite ถ้ายังไม่ Publish จะเปิดงาน onsite ไม่ได้ ส่วนอื่นใช้ได้ตามเดิม)

## 4. ตั้งรหัสของกลุ่ม
แท็บ **Data** → **Start collection**

- Collection ID: `config`
- Document ID: `app`
- เพิ่ม 2 ช่อง ชนิด string ทั้งคู่
  - `invite` = รหัสเชิญที่จะบอกเพื่อน
  - `admin` = รหัสผู้ดูแล เก็บไว้คนเดียว ตั้งให้ยาวหน่อย

เปลี่ยนรหัสได้ทุกเมื่อจากหน้านี้ คนที่สมัครไปแล้วไม่กระทบ

## 5. เอาค่ามาใส่เว็บ
1. รูปเฟือง → **Project settings** → หัวข้อ **Your apps** → กดไอคอน `</>` → ตั้งชื่อ → **Register app** (ไม่ต้องเปิด Hosting)
2. จะเห็น `firebaseConfig` เอา `apiKey` กับ `projectId` มาใส่ใน [js/cloud-config.js](js/cloud-config.js)

สองค่านี้ไม่ใช่ความลับ เปิดเผยในโค้ดได้ ส่วนรหัสเชิญกับรหัสผู้ดูแลห้ามใส่ในโค้ด

## 6. ตั้งตัวเองเป็นผู้ดูแล
สมัครบัญชีบนเว็บ → **บัญชีของฉัน** → **ฉันเป็นผู้ดูแลกลุ่ม** → ใส่รหัสผู้ดูแล

ถ้าผู้ดูแลลืม PIN ตัวเอง: ใน Firestore หา document ของตัวเองใน `players` จด Document ID ไว้ แล้วสร้าง document ใน collection `resets` ใช้ ID เดียวกัน ใส่ช่อง `code` (string) เป็นตัวพิมพ์ใหญ่หรือตัวเลข 8 ตัว จากนั้นใช้รหัสนั้นที่ปุ่ม "ลืม PIN" บนเว็บ

## ข้อมูลที่เก็บ

| Collection | เก็บอะไร |
|---|---|
| `players` | ชื่อและบัญชีของผู้เล่น |
| `names` | ชื่อไหนเป็นของใคร |
| `games` | ผลและสถิติของแต่ละเกม หนึ่งเกมหนึ่ง document |
| `live` | งาน onsite: ชื่อผู้เล่น ยอดเงิน และ log ทุกครั้งที่กด หนึ่งงานหนึ่ง document |
| `joins`, `admins`, `resets`, `tickets` | หลักฐานสิทธิ์ ใช้ภายในระบบ |

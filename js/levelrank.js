// เรียงอันดับแบบประเมิน: ระดับก่อน แล้วจำนวนข้อที่ถูก เท่ากันดูใครใช้เวลาน้อยกว่า (กฎ levelrank ใน firestore.rules ใช้ลำดับเดียวกัน)
export const byLevel = (a, b) => b.level - a.level || b.ok - a.ok || a.secs - b.secs;

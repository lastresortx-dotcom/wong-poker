// วัดชั่วคราว
const [base, key] = process.argv.slice(2), ws = new WebSocket(`${base.replace(/^http/, 'ws')}/${key}/probe`);
const jobs = [['msg', 45], ['msg', 45], ['timer', 80], ['msg', 80], ['msg', 20], ['timer', 20], ['msg', 20]];
const next = () => { const j = jobs.shift(); if (!j) process.exit(0); ws.send(JSON.stringify({ how: j[0], n: j[1] })); };
ws.onopen = next; ws.onmessage = e => { console.log(e.data); next(); }; ws.onerror = e => { console.log('พลาด', e.message); process.exit(1); }; ws.onclose = () => { console.log('ปิด'); process.exit(1); };
setTimeout(() => { console.log('หมดเวลา'); process.exit(1); }, 120000);

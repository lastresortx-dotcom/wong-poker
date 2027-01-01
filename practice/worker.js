// คิดคำแนะนำแยกจากหน้าจอ จะได้ไม่ค้างระหว่างคำนวณ
import jamText from '../js/jam.js';
import eqText from '../js/eq2.js';
import { jamTable } from '../js/train.js';
import { equityTable } from '../js/icm.js';
import { setup } from './sim.js';
import { advise } from './advise.js';
setup(jamTable(jamText), equityTable(eqText));
onmessage = ({ data: { id, q } }) => { try { postMessage({ id, a: advise(q) }); } catch (e) { postMessage({ id, error: String(e?.stack || e) }); } };

// ตรวจทั้งระบบโดยไม่เปิดหน้าจอ: node practice/check.mjs [จำนวนทัวร์ต่อโหมด] [ms ต่อคำแนะนำ]
import '../test/env.mjs';
import assert from 'node:assert/strict';
import { jamTable } from '../js/train.js';
import { equityTable } from '../js/icm.js';
import { fastScore } from '../js/stats.js';
import { CA, CB, ALL } from '../js/river.js';
import { review } from '../js/coach.js';
import jamText from '../js/jam.js';
import eqText from '../js/eq2.js';
import { Game, MODES, setup } from './game.js';
import { advise, seeded } from './advise.js';
import { strength, pick, mix, idOf } from './sim.js';
const jam = jamTable(jamText), eq = equityTable(eqText), [runs = 2, ms = 120, only] = process.argv.slice(2);
setup(jam, eq);
{ const r = seeded(5); for (let t = 0; t < 30; t++) { const b = []; while (b.length < 3 + t % 3) { const c = Math.floor(r() * 52); if (!b.includes(c)) b.push(c); } const T = strength(b), l = []; for (let i = 0; i < ALL; i += 7) if (T.pts[i] >= 0) l.push([T.pts[i], fastScore([CA[i], CB[i], ...b])]); l.sort((a, b) => a[1] - b[1]); for (let i = 1; i < l.length; i++) assert.equal(Math.sign(l[i][0] - l[i - 1][0]), Math.sign(l[i][1] - l[i - 1][1])); } }
const all = {}, worst = [], tally = {}, acts = {}; let took = 0, asks = 0;
for (const mode of Object.keys(MODES)) if (!only || only === mode) {
  let prize = 0, share = 0, hands = 0;
  for (let g = 0; g < +runs; g++) {
    const G = new Game({ mode, hands: 6, rand: seeded(g * 31 + 7 + 1000 * (+process.env.SEED || 0)) }), chips = G.start.reduce((a, b) => a + b, 0), told = new Map();
    share += G.M.stacks ? moneyShare(G) : G.prizes.reduce((a, b) => a + b, 0) / G.M.n;
    while (!G.out) {
      if (G.turn) {
        const { s, sim } = G, i = G.who(G.turn);
        assert.equal(sim.turn, i); for (const [k, id] of G.seats.entries()) { const p = G.t.byId(id); assert.equal(p.stack, sim.stack[k]); assert.equal(p.bet, sim.bet[k]); assert.equal(p.folded, sim.fold[k]); }
        if (G.mine) {
          const q = G.ask({ ms: +ms }), a = +ms ? advise(q) : null; asks++;
          if (a) { const x = a.list[a.pick]; took += a.runs; told.set(`${s.handNo}:${s.acts.length}`, a); G.act(x.kind, x.to); } else { const x = pick(sim, i, mix(sim, i, idOf(...q.hole), G.T, G.styleAt(i)), G.rand()); G.act(x[0], x[1]); }
        } else { const b = s.board.length, st = G.style[G.turn], n = s.acts.length; G.bot(); const name = s.acts[n][2]; ((acts[st] ??= {})[b ? 'post' : 'pre'] ??= {})[name] = (acts[st][b ? 'post' : 'pre'][name] || 0) + 1; }
      } else G.next();
      if (G.s.street === null || G.s.street === 'end') assert.equal(G.s.players.reduce((t, p) => t + p.stack, 0), chips);
    }
    prize += G.prizes[G.place - 1] || 0;
    for (const h of G.history()) {
      hands++; const j = review(h, { jam, eq, mode: 'tournament', paid: G.prizes.length }); let x; while (!(x = j.next()).done);
      for (const p of x.value.spots) if (p.k) { const key = `${p.street ? 'post' : 'pre'} ${p.k}`; tally[key] = (tally[key] || 0) + 1; if (p.k === 'miss') worst.push([mode, h.seats[h.me].cards.join(''), h.seats[h.me].pos, h.board.join(''), h.seats.map(s => s.pos + Math.round(s.stack / h.bb)).join(' '), h.acts.slice(0, p.at + 1).map(a => h.seats[a.who].pos + ' ' + a.name + (a.to ? Math.round(a.to / h.bb * 10) / 10 : '')).join(','), p.src, 'best ' + p.best, 'lost ' + p.lost?.toFixed?.(2), told.get(`${h.no}:${p.at}`)?.list.map(l => `${l.kind}${l.bb.toFixed(1)}:${l.val.toFixed(2)}±${l.err.toFixed(2)}`).join(' ')].join(' | ')); }
    }
  }
  all[mode] = { ได้เฉลี่ย: Math.round(prize / runs), ควรได้ถ้าเก่งเท่ากัน: Math.round(share / runs), มือ: hands };
}
function moneyShare(G) { return G.sim && taxless(G); }
import { moneyFor } from './advise.js';
function taxless(G) { const m = moneyFor(G.start, G.prizes, G.s.bb); return m.value(G.start)[G.who(G.me)]; }
console.log(all); console.log(tally, 'asks', asks, 'runs/ask', Math.round(took / asks)); console.log(JSON.stringify(acts)); console.log(worst.slice(0, 25).join('\n'));

// the single-player game is the reference: its hook, run for real, must keep working as an oracle
const { oracle } = require('./solo_oracle.js');
const path = require('path');
const game = process.env.GAME || path.join(__dirname, '..', 'minigame.html');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const o = oracle(game);
const p = o.hookPath(600, 600, 820, 600, 240);
const first = p.findIndex(q => q.attached);
ok(first >= 0 && first < 30, `the solo hook catches a post 220 px away within half a second (frame ${first})`);
ok(p.every(q => Number.isFinite(q.x) && Number.isFinite(q.y)), 'the solo trajectory stays finite');
console.log(fails ? 'FAILED (solo oracle)' : 'ALL PASSED (solo oracle)');
process.exit(fails ? 1 : 0);

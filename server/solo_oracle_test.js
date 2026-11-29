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
// the online rope swing must follow the single-player rope swing (same stick held down, same start)
{
  const { Room } = require('./room.js');
  const sp = o.swingPath(600, 600, 820, 600, 240, { mx: 0, my: 1 });
  const r = new Room(5, 0, (t) => t); const pl = r.join('a', 'A'); r.spawnOff = true; r.solids = []; r.anchors = [{ x: 820, y: 600, h: 150, kind: 'pillar' }];
  pl.x = 600; pl.y = 600; pl.hookCd = 0; pl.gas = 300; pl.mx = 0; pl.my = 1; pl.aim = 0;
  r.trySwing('a'); r.hookShot('a', 0);
  const room = [];
  for (let i = 0; i < 240; i++) { pl.mx = 0; pl.my = 1; pl.inputT = r.t + 99; r.step(1 / 60); room.push({ x: pl.x, y: pl.y }); }
  for (const f of [59, 119, 239]) {
    const d = Math.hypot(room[f].x - sp[f].x, room[f].y - sp[f].y);
    ok(d < 25, `the rope swing at ${((f + 1) / 60).toFixed(0)} s is within 25 px of the single-player game (${Math.round(d)} px off)`);
  }
}

console.log(fails ? 'FAILED (solo oracle)' : 'ALL PASSED (solo oracle)');
process.exit(fails ? 1 : 0);

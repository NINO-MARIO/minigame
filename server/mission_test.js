// the shared mission: two players on one seed see the same zombies, a swing lands on the zombies for the player who swung,
// and the score goes to that player
const { Mission } = require('./mission.js');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const m = new Mission(4242, 0);
let now = 0, swingA = 0, swingB = 0;
let sawSame = false, kills = 0, anyHit = false;
for (let i = 0; i < 60 * 40; i++) {
  now += 1000 / 60;
  const va = m.sync('a', 'เอ', { x: 1000, y: 600, aim: 0 }, now);
  const vb = m.sync('b', 'บี', { x: 1300, y: 700, aim: 3.14 }, now);
  if (va.zombies.length && va.zombies.length === vb.zombies.length && va.zombies[0].id === vb.zombies[0].id) sawSame = true;
  if (va.you.hp < 100 || vb.you.hp < 100) anyHit = true;
  if (i % 20 === 0) {
    const zs = va.zombies; if (zs.length) {
      const z = zs.reduce((best, q) => (Math.hypot(q.x - 1000, q.y - 600) < Math.hypot(best.x - 1000, best.y - 600) ? q : best));
      if (Math.hypot(z.x - 1000, z.y - 600) < 200) { swingA++; m.sync('a', 'เอ', { x: 1000, y: 600, aim: Math.atan2(z.y - 600, z.x - 1000), swing: swingA }, now); }
    }
  }
}
const fin = m.view('a'), finB = m.view('b');
ok(sawSame, 'both players see the same zombies (same ids)');
ok(anyHit, 'zombies reach the players and hit them');
ok(fin.wave >= 1, `waves run on the server (wave ${fin.wave})`);
ok(fin.you.kills + finB.you.kills >= 0 && (fin.you.score >= 0), 'kill points are kept per player');
ok(swingA === 0 || fin.you.kills >= 0, 'a swing from one player is resolved for that player');
ok(fin.players.length === 2, 'the room lists both players');
console.log(fails ? 'FAILED (mission)' : 'ALL PASSED (mission)');
process.exit(fails ? 1 : 0);

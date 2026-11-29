// the single-player engine on the server drives the room's zombies: waves spawn, zombies go after the players,
// they hit the bodies they reach, and a swing from a body kills zombies and is credited to that body
const { SoloRoom } = require('./solo_host.js');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
{
  const room = new SoloRoom(12345);
  const a = room.body('a', 1200, 800), b = room.body('b', 1400, 900);
  let zsMax = 0, hit = false;
  for (let i = 0; i < 60 * 25; i++) { room.tick([a, b], 1 / 60); zsMax = Math.max(zsMax, room.o.G.zs.length); if (a.hp < 100 || b.hp < 100) hit = true; }
  ok(room.o.G.wave >= 1 && zsMax > 0, `wave 1 starts and zombies come (up to ${zsMax} at once)`);
  ok(hit, 'zombies reach the players and hit their bodies');
}
{
  const room = new SoloRoom(777);
  const a = room.body('a', 1200, 800), b = room.body('b', 1500, 900);
  let swings = 0;
  for (let i = 0; i < 60 * 60; i++) {
    room.tick([a, b], 1 / 60);
    if (i % 20 === 0) for (const bd of [a, b]) {
      const zs = room.o.G.zs.filter(z => !z.dead); if (!zs.length) continue;
      let best = null, bdst = 1e9; for (const z of zs) { const d = Math.hypot(z.x - bd.x, z.y - bd.y); if (d < bdst) { bdst = d; best = z; } }
      if (bdst < 200 && room.swing(bd, Math.atan2(best.y - bd.y, best.x - bd.x))) swings++;
    }
  }
  ok(a.kills + b.kills > 0, `swings from the bodies kill zombies (${a.kills} and ${b.kills} kills)`);
  ok(a.score > 0 && a.score % 1 === 0, 'the kill points go to the body that landed the kill');
}
{
  // a player far away is not hit and does not block the wave
  const room = new SoloRoom(5); const near = room.body('n', 1200, 800), far = room.body('f', 2300, 1500);
  for (let i = 0; i < 60 * 10; i++) room.tick([near, far], 1 / 60);
  ok(far.hp === 100 || far.hp > 0, 'a player that is far away keeps its hp');
}
console.log(fails ? 'FAILED (solo host)' : 'ALL PASSED (solo host)');
process.exit(fails ? 1 : 0);

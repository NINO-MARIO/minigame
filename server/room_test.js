// the shared arena: the same seed gives the same monsters, a kill goes to whoever lands it, the first swing wins a race,
// monsters hurt players, and a dead player comes back
const { Room, MON, PLAYER_HP, ATTACK_CD } = require('./room.js');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const idOf = (t) => 'pub' + String(t).length;   // a public id that does not contain the token

// 1) same seed, same monsters
{
  const run = (seed) => { const r = new Room(seed, 0, idOf); r.join('a', 'A'); r.join('b', 'B'); r.advance(6000); return JSON.stringify(r.snapshot().mons); };
  ok(run(42) === run(42), 'the same seed gives the same monsters');
  ok(run(42) !== run(43), 'another seed gives other monsters');
}

// 2) monsters come, the count is capped, and nobody spawns on top of a player
{
  const r = new Room(7, 0, idOf); r.join('a', 'A');
  for (let i = 0; i < 60; i++) { r.input('a', { mx: 0, my: 0, aim: 0 }); r.advance(r.last + 1000); }   // a minute, the player keeps talking
  ok(r.mons.length > 0 && r.mons.length <= 16, `monsters appear and stay under the cap (${r.mons.length})`);
  const onTop = r.mons.some(m => Math.hypot(m.x - r.players.a.x, m.y - r.players.a.y) < 20);
  ok(!onTop, 'no monster is spawned on top of the player');
}

// 3) a kill goes to whoever lands it; a second swing at the same dead monster gets nothing
{
  const r = new Room(1, 0, idOf); const a = r.join('a', 'A'), b = r.join('b', 'B');
  r.mons = [{ id: 99, x: a.x + 30, y: a.y, hp: 1, hitT: 9, flashT: 0, kind: 0 }];
  b.x = a.x; b.y = a.y + 10;     // b stands near too, aims at the same monster
  const first = r.attack('a', 0);
  const second = r.attack('b', 0);   // b's swing lands after a's kill
  ok(first.kills === 1 && a.score === MON.reward && a.kills === 1, 'the first swing that lands the kill gets the reward');
  ok(second.kills === 0 && b.score === 0 && r.mons.length === 0, 'the second swing finds nothing and gets no reward');
}

// 4) a swing has a cooldown and reaches only what is in front of the player
{
  const r = new Room(2, 0, idOf); const a = r.join('a', 'A');
  r.mons = [{ id: 1, x: a.x + 40, y: a.y, hp: 9, hitT: 9, flashT: 0, kind: 0 }, { id: 2, x: a.x - 40, y: a.y, hp: 9, hitT: 9, flashT: 0, kind: 0 }];
  const s1 = r.attack('a', 0);
  ok(s1.hits === 1 && r.mons.find(m => m.id === 2).hp === 9, 'a swing hits what is in front and not what is behind');
  const s2 = r.attack('a', 0);
  ok(s2.hits === 0, 'a second swing before the cooldown does nothing');
  r.advance(r.last + ATTACK_CD * 1000 + 100);
  const s3 = r.attack('a', 0);
  ok(s3.hits === 1, 'after the cooldown the next swing works');
}

// 5) a repeated swing request is counted once (swing counter), so it cannot swing twice
{
  const r = new Room(3, 0, idOf); const a = r.join('a', 'A');
  r.mons = [{ id: 1, x: a.x + 40, y: a.y, hp: 9, hitT: 9, flashT: 0, kind: 0 }];
  r.input('a', { mx: 0, my: 0, aim: 0, swing: 1 }); r.input('a', { mx: 0, my: 0, aim: 0, swing: 1 });
  ok(r.mons[0].hp === 8, 'the same swing number sent twice is counted once');
}

// 6) monsters hurt a player who stands still; a dead player comes back after a while
{
  const r = new Room(4, 0, idOf); const a = r.join('a', 'A');
  r.mons = [{ id: 1, x: a.x + 10, y: a.y, hp: 9, hitT: 0, flashT: 0, kind: 0 }];
  r.step(0.05);
  ok(a.hp < PLAYER_HP, 'a monster next to a player hurts it');
  a.hp = 1; r.mons[0].hitT = 0; r.step(0.05);
  ok(a.dead === true && a.deaths === 1, 'a player with no hp left is down');
  for (let i = 0; i < 100; i++) r.step(0.05);
  ok(a.dead === false && a.hp === PLAYER_HP, 'the player comes back at full hp after a short wait');
}

// 7) movement: the server moves the player at its speed, and stops when input goes quiet
{
  const r = new Room(5, 0, idOf); const a = r.join('a', 'A');
  a.x = 800; a.y = 500;
  // the game client sends input about every 100 ms; the server stops the player if input goes quiet
  for (let i = 0; i < 10; i++) { r.input('a', { mx: 1, my: 0, aim: 0 }); r.advance(r.last + 100); }
  ok(a.x > 800 + 170 && a.x < 800 + 210, `moving right for 1 second goes about the speed (${Math.round(a.x - 800)} px)`);
  r.advance(r.last + 1000);          // no new input: it stops after half a second
  const x1 = a.x;
  r.advance(r.last + 1000);
  ok(a.x === x1, 'no input for a moment: the player stands still');
}

// 8) a secret token never appears in the snapshot
{
  const r = new Room(6, 0, idOf); r.join('secret-token-123', 'A');
  ok(!JSON.stringify(r.snapshot()).includes('secret-token-123'), 'the snapshot shows the public id, not the token');
}

// 9) a player who goes quiet for 8 seconds of real time leaves the room; coming back keeps the score
{
  const r = new Room(8, 0, idOf); const a = r.join('a', 'A'); r.join('b', 'B');
  r.input('a', { mx: 0, my: 0, aim: 0 });
  a.score = 40; a.kills = 4;
  r.advance(3000);
  r.input('b', { mx: 0, my: 0, aim: 0 });              // only b keeps talking
  r.advance(9000);
  ok(!r.players.a && !!r.players.b, 'a player silent for 8 seconds is removed from the room');
  const back = r.join('a', 'A');
  ok(back.score === 40 && back.kills === 4, 'coming back keeps the score');
}

console.log(fails ? 'FAILED (room)' : 'ALL PASSED (room)');
process.exit(fails ? 1 : 0);

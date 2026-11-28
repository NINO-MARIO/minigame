// the shared arena: the same seed gives the same monsters, a kill goes to whoever lands it, the first swing wins a race,
// monsters hurt players, and a dead player comes back
const { Room, TIERS, PLAYER_HP, ATTACK_CD, WORLD, buildWorld } = require('./room.js');
const MON = { reward: TIERS.basic.pts, r: TIERS.basic.r };
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const idOf = (t) => 'pub' + String(t).length;   // a public id that does not contain the token
const mon = (o) => Object.assign({ id: 1, x: 0, y: 0, hp: 2, k: 0, tier: 'basic', r: 15, flashT: 0, cd: 9, stun: 0, parryCD: 0, kx: 0, ky: 0 }, o);

// 1) same seed, same monsters
{
  const run = (seed) => { const r = new Room(seed, 0, idOf); r.join('a', 'A'); r.join('b', 'B'); for (let i = 0; i < 120; i++) { r.input('a', { mx: 0, my: 0, aim: 0 }); r.input('b', { mx: 0, my: 0, aim: 0 }); r.advance(r.last + 50); } return JSON.stringify(r.snapshot().mons); };
  ok(run(42) === run(42), 'the same seed gives the same monsters');
  ok(run(42) !== run(43), 'another seed gives other monsters');
}

// 2) monsters come, the count is capped, and nobody spawns on top of a player
{
  const r = new Room(7, 0, idOf); r.rng = () => 0.5; r.join('a', 'A');
  for (let i = 0; i < 60; i++) { r.input('a', { mx: 0, my: 0, aim: 0 }); r.advance(r.last + 1000); }   // a minute, the player keeps talking
  ok(r.wave >= 1 && r.mons.length + r.toSpawn === 9, `wave 1 brings 5 + 4 = 9 monsters (${r.mons.length} now, ${r.toSpawn} to come)`);
  r.spawnOff = true; r.mons = []; r.rng = Math.random;
  const pa = r.players.a; pa.dead = false; pa.hp = 100; pa.x = 1200; pa.y = 800;
  let near = 0, far = 0;
  for (let i = 0; i < 20; i++) {
    r.spawn(); const m = r.mons[r.mons.length - 1];
    const d = Math.hypot(m.x - pa.x, m.y - pa.y);
    if (d < 440) near++; else far++;
  }
  ok(near === 0 && far === 20, 'monsters come in on a ring 470 to 560 px from the player, as in the single-player game');
}

// 3) a kill goes to whoever lands it; a second swing at the same dead monster gets nothing
{
  const r = new Room(1, 0, idOf); r.spawnOff = true; r.rng = () => 0.99; r.spawnOff = true; const a = r.join('a', 'A'), b = r.join('b', 'B');
  r.mons = [mon({id: 99, x: a.x + 30, y: a.y, hp: 1, cd: 9 })];
  b.x = a.x; b.y = a.y + 10;     // b stands near too, aims at the same monster
  const first = r.attack('a', 0);
  const second = r.attack('b', 0);   // b's swing lands after a's kill
  ok(first.kills === 1 && a.score === MON.reward && a.kills === 1, 'the first swing that lands the kill gets the reward');
  ok(second.kills === 0 && b.score === 0 && r.mons.length === 0, 'the second swing finds nothing and gets no reward');
}

// 4) a swing has a cooldown and reaches only what is in front of the player
{
  const r = new Room(2, 0, idOf); r.spawnOff = true; r.rng = () => 0.99; r.spawnOff = true; const a = r.join('a', 'A');
  r.mons = [mon({id: 1, x: a.x + 40, y: a.y, hp: 9, cd: 9 }), mon({id: 2, x: a.x - 40, y: a.y, hp: 9, cd: 9 })];
  const s1 = r.attack('a', 0);
  ok(s1.hits === 1 && r.mons.find(m => m.id === 2).hp === 9, 'a swing hits what is in front and not what is behind');
  const s2 = r.attack('a', 0);
  ok(s2.hits === 0, 'a second swing before the cooldown does nothing');
  r.spawnT = 99;                        // no new monsters for this check
  r.advance(r.last + ATTACK_CD * 1000 + 100);
  r.mons[0].x = a.x + 40; r.mons[0].y = a.y; r.mons[0].kx = 0; r.mons[0].ky = 0;   // the slash knocked it back: stand it up again
  const s3 = r.attack('a', 0);
  ok(s3.hits === 1, 'after the cooldown the next swing works');
}

// 5) a repeated swing request is counted once (swing counter), so it cannot swing twice
{
  const r = new Room(3, 0, idOf); r.spawnOff = true; r.rng = () => 0.99; r.spawnOff = true; const a = r.join('a', 'A');
  r.mons = [mon({id: 1, x: a.x + 40, y: a.y, hp: 9, cd: 9 })];
  r.input('a', { mx: 0, my: 0, aim: 0, swing: 1 }); r.input('a', { mx: 0, my: 0, aim: 0, swing: 1 });
  ok(r.mons[0].hp === 7, 'the same swing number sent twice is counted once (one slash of 2)');
}

// 6) monsters hurt a player who stands still; a dead player comes back after a while
{
  const r = new Room(4, 0, idOf); r.spawnOff = true; r.rng = () => 0.99; r.spawnOff = true; const a = r.join('a', 'A');
  r.mons = [mon({id: 1, x: a.x + 10, y: a.y, hp: 9, cd: 0 })];
  r.step(0.05);
  ok(a.hp < PLAYER_HP, 'a monster next to a player hurts it');
  a.hp = 1; r.mons[0].cd = 0; r.step(0.05);
  ok(a.dead === true && a.deaths === 1, 'a player with no hp left is down');
  r.mons = []; r.spawnT = 99;           // the monster is gone and no new one comes, so nothing hurts the player on the way back
  for (let i = 0; i < 100; i++) r.step(0.05);
  ok(a.dead === false && a.hp === PLAYER_HP, 'the player comes back at full hp after a short wait');
}

// 7) movement: the server moves the player at its speed, and stops when input goes quiet
{
  const r = new Room(5, 0, idOf); r.spawnOff = true; r.rng = () => 0.99; r.spawnOff = true; const a = r.join('a', 'A');
  r.solids = [];                      // open ground for this check: walls are tested below
  a.x = 800; a.y = 500;
  // the game client sends input about every 100 ms; the server stops the player if input goes quiet
  for (let i = 0; i < 10; i++) { r.input('a', { mx: 1, my: 0, aim: 0 }); r.advance(r.last + 100); }
  ok(a.x > 800 + 170 && a.x < 800 + 260, `moving right for 1 second goes about the speed (${Math.round(a.x - 800)} px)`);
  r.advance(r.last + 1000);          // no new input: it stops after half a second
  const x1 = a.x;
  r.advance(r.last + 1000);
  ok(Math.abs(a.x - x1) < 6, 'no input for a moment: the player slides a little and stops (as in the single-player game)');
}

// 8) a secret token never appears in the snapshot
{
  const r = new Room(6, 0, idOf); r.spawnOff = true; r.rng = () => 0.99; r.spawnOff = true; r.join('secret-token-123', 'A');
  ok(!JSON.stringify(r.snapshot()).includes('secret-token-123'), 'the snapshot shows the public id, not the token');
}

// 9) a player who goes quiet for 8 seconds of real time leaves the room; coming back keeps the score
{
  const r = new Room(8, 0, idOf); r.spawnOff = true; r.rng = () => 0.99; r.spawnOff = true; const a = r.join('a', 'A'); r.join('b', 'B');
  r.input('a', { mx: 0, my: 0, aim: 0 });
  a.score = 40; a.kills = 4;
  r.advance(3000);
  r.input('b', { mx: 0, my: 0, aim: 0 });              // only b keeps talking
  r.advance(9000);
  ok(!r.players.a && !!r.players.b, 'a player silent for 8 seconds is removed from the room');
  const back = r.join('a', 'A');
  ok(back.score === 40 && back.kills === 4, 'coming back keeps the score');
}

// 10) the field: the same seed gives the same field; trees are in the forest, pillars and ruins are not
{
  const a = buildWorld(99), b = buildWorld(99);
  ok(JSON.stringify(a) === JSON.stringify(b), 'the same seed gives the same field');
  const trees = a.solids.filter(s => s.kind === 'tree');
  ok(trees.length > 80, `the forest has many trees (${trees.length})`);
  const inF = (s) => s.x >= a.forest.x && s.x <= a.forest.x + a.forest.w;
  ok(trees.every(inF), 'every tree is inside the forest');
  ok(a.anchors.filter(x => x.kind === 'pillar').length >= 10 && a.anchors.filter(x => x.kind === 'ruin').length >= 5, 'there are pillars and ruins to hook onto');
  const mid = a.solids.every(s => Math.hypot(s.x - WORLD.w / 2, s.y - WORLD.h / 2) > 150);
  ok(mid, 'the middle of the field stays open for the start');
}

// 11) walls: a walker cannot walk through a tree
{
  const r = new Room(5, 0, idOf); r.spawnOff = true; r.rng = () => 0.99; r.spawnOff = true; const a = r.join('a', 'A');
  r.solids = [{ x: 500, y: 500, r: 30, kind: 'tree' }];
  a.x = 400; a.y = 500;
  for (let i = 0; i < 40; i++) { r.input('a', { mx: 1, my: 0, aim: 0 }); r.advance(r.last + 50); }
  const gap = Math.hypot(a.x - 500, a.y - 500);
  ok(gap >= 30 + 13 - 0.5, `walking into a tree stops at its edge (gap ${Math.round(gap)} px)`);
}

// 12) hook: the claw flies at a pillar in front, catches it, the player is pulled there and lets go
{
  const r = new Room(5, 0, idOf); r.spawnOff = true; const a = r.join('a', 'A');
  r.solids = []; r.anchors = [{ x: 600, y: 500, h: 150, kind: 'pillar' }];
  a.x = 400; a.y = 500; a.hookCd = 0;
  const fired = r.hookShot('a', 0);
  ok(fired === true && a.proj && a.proj.target && a.proj.target.x === 600, 'a hook fires at the pillar in front');
  ok(r.hookShot('a', 0) === false, 'a second hook while the claw is out does nothing');
  for (let i = 0; i < 80 && !a.attach; i++) r.step(0.05);
  ok(!!a.attach && a.proj === null, 'the claw catches the pillar');
  for (let i = 0; i < 200 && a.attach; i++) r.step(0.05);
  ok(!a.attach && a.glide > 0 && Math.hypot(a.vx, a.vy) > 100, 'the player is pulled to the pillar, lets go close to it and keeps its momentum (glide)');
  a.hookCd = 0; a.x = 400; a.y = 500;
  r.hookShot('a', Math.PI);
  ok(a.proj && a.proj.target === null, 'a hook aimed the wrong way flies at nothing and drops');
}

// 13) a hook request counts once (hook counter), like the swing; each shot costs energy
{
  const r = new Room(5, 0, idOf); r.spawnOff = true; const a = r.join('a', 'A');
  r.solids = []; r.anchors = [{ x: 600, y: 500, h: 150, kind: 'pillar' }];
  a.x = 400; a.y = 500; a.hookCd = 0;
  r.input('a', { mx: 0, my: 0, aim: 0, hook: 1 });
  r.input('a', { mx: 0, my: 0, aim: 0, hook: 1 });
  ok(a.gas === 300 - 12, 'the same hook number sent twice is counted once (energy paid once)');
}

// 14) a monster walking at a player stops at a tree, it does not walk through it
{
  const r = new Room(5, 0, idOf); r.spawnOff = true; r.rng = () => 0.99; r.spawnOff = true; const a = r.join('a', 'A');
  r.solids = [{ x: 500, y: 500, r: 40, kind: 'tree' }];
  a.x = 600; a.y = 500; r.spawnT = 99;
  const m = mon({id: 77, x: 400, y: 500, hp: 2, cd: 9 });
  r.mons = [m];
  for (let i = 0; i < 60; i++) { a.inputT = r.t; r.step(0.05); }
  ok(Math.hypot(m.x - 500, m.y - 500) >= 40 + MON.r - 0.5, 'a monster cannot walk through a tree');
}

// 15) the claw moves 110 px a step, so it must not fly over its pillar; aiming at a pillar catches it
{
  let caught = 0, tries = 0;
  for (let k = 0; k < 40; k++) {
    const r = new Room(3000 + k, 0, idOf); const p = r.join('a', 'A'); r.spawnOff = true; r.solids = [];
    const an = { x: 1000, y: 800, h: 150, kind: 'pillar' }; r.anchors = [an];
    p.x = 1000 - 300; p.y = 800 + (k % 5) - 2; p.hookCd = 0; p.gas = 300;
    tries++;
    r.hookShot('a', 0);
    for (let i = 0; i < 120 && !p.attach && p.proj; i++) r.step(0.05);
    if (p.attach && Math.hypot(p.attach.x - an.x, p.attach.y - an.y) < 40) caught++;
  }
  ok(caught === tries, `a claw aimed at a pillar 300 px away catches it every time (${caught}/${tries})`);
}

console.log(fails ? 'FAILED (room)' : 'ALL PASSED (room)');
process.exit(fails ? 1 : 0);

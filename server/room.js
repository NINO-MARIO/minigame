// The shared arena. The server owns the world (grass, trees, pillars, ruins), the monsters, the players' positions
// and every swing and hook. It moves everything, resolves each action in the order it reaches the server
// (the first swing that lands a kill wins it) and sends the state to everyone in the room.
// The monster roster, tiers, parry chances and hook energy are copied from the single-player game (minigame.html).
const WORLD = { w: 2400, h: 1600 };
const DT = 1 / 20;                 // server step: 20 times a second of game time
const PLAYER_SPEED = 235;          // px per second (single-player SPEED)
const PLAYER_R = 13;               // body radius (as in the single-player game)
const PLAYER_HP = 100;
const RESPAWN_S = 3;
const ATTACK_CD = 0.45;            // seconds between swings
const ATTACK_RANGE = 84;           // the spin reaches 84 px from the body (single-player SPIN radius)
const ARC = Math.PI * 0.6;         // a swing reaches what lies within 54 degrees of its aim
const SWING_S = 0.25;              // how long a swing shows
const SLASH_DMG = 2;               // one slash cuts for 2 (single-player damageZombie(z, 2))
const HOOK_RANGE = 560;            // single-player HOOK_RANGE
const HOOK_SPEED = 2200;           // single-player hookSpd()
const HOOK_HIT_R = 26;             // the claw catches an anchor this close to its point
const HOOK_CONE = 0.5;            // radians either side of the aim a hook can catch
const POST_SOLID = 12;             // the collision radius of a pillar or ruin (single-player POST_SOLID)
const BOOST_CD = 0.3;              // seconds between boosts on the ground (single-player)
const HOOK_GLIDE = 1.0;            // after letting go, the body keeps its momentum for a second (single-player p.glide)
const GAS_MAX = 300, GAS_FIRE = 12, GAS_HOLD = 16, GAS_REGEN = 22;   // single-player energy numbers
// waves, as in the single-player game: wave n has 5 + 4n monsters, they come one by one, and a cleared wave pays a bonus
const IDLE_S = 0.5;                // no input for this long: stand still
const SAFE_SPAWN = 320;            // monsters do not appear this close to a player
const LEAVE_MS = 8000;             // no request for this long (real time): the player has left the room

// the same numbers as the single-player game (TIERS and PARRY_CH in minigame.html)
const TIERS = {
  basic:  { hp: 2,  speed: 56, dmg: 8,  cd: 0.9, pts: 10, target: 40, weight: 1.0, minWave: 1, r: 15 },
  ground: { hp: 3,  speed: 50, dmg: 9,  cd: 0.9, pts: 15, target: 46, weight: 1.0, minWave: 1, r: 16 },
  elite:  { hp: 7,  speed: 42, dmg: 14, cd: 1.0, pts: 50, target: 60, weight: 0.5, minWave: 3, r: 19 },
  heavy:  { hp: 10, speed: 34, dmg: 18, cd: 1.2, pts: 80, target: 58, weight: 0.3, minWave: 5, r: 25 },
};
const PARRY_CH = { basic: 0.2, ground: 0.26, elite: 0.38, heavy: 0.5 };   // chance a monster blocks a slash
// the monsters: name, the body sprite it is drawn with, its tier (the same list as ZOMBIE_MODELS in minigame.html)
const ROSTER = [
  { name: 'Elite1', body: 'Elite1_body1', tier: 'elite', bodyMax: 100 },
  { name: 'Elite2_Flip', body: 'Elite2_body', tier: 'elite', bodyMax: 113 },
  { name: 'Elite3_Flip', body: 'Elite3_body', tier: 'elite', bodyMax: 125 },
  { name: 'ground_Dungeon_monster2_5', body: 'huoche_monster_huoche_monster1_body', tier: 'heavy', bodyMax: 70 },
  { name: 'ground_Dungeon_monster3_1', body: 'ground_Dungeon_monster3_body_Red', tier: 'heavy', bodyMax: 74 },
  { name: 'ground_Dungeon_monster3_2', body: 'ground_Dungeon_monster3_body_Red', tier: 'heavy', bodyMax: 74 },
  { name: 'ground_Elite2_stop', body: 'huoche_monster_huoche_Elite2_body', tier: 'elite', bodyMax: 127 },
  { name: 'ground_zombie2', body: 'huoche_monster_huoche_monster2_bodyup', tier: 'ground', bodyMax: 54 },
  { name: 'ground_zombie5', body: 'huoche_monster_huoche_monster1_body', tier: 'ground', bodyMax: 70 },
  { name: 'ground_zombie5_stop', body: 'huoche_monster_huoche_monster1_body', tier: 'ground', bodyMax: 70 },
  { name: 'ground_zombie6', body: 'huoche_monster_huoche_monster1_body', tier: 'ground', bodyMax: 70 },
  { name: 'ground_zombie6_stop', body: 'huoche_monster_huoche_monster1_body', tier: 'ground', bodyMax: 70 },
  { name: 'ground_zombie7', body: 'huoche_monster_huoche_monster1_body', tier: 'ground', bodyMax: 70 },
  { name: 'ground_zombie7_stop', body: 'huoche_monster_huoche_monster1_body', tier: 'ground', bodyMax: 70 },
  { name: 'zombie1', body: 'jiangshi1_zombie_body1', tier: 'basic', bodyMax: 36 },
  { name: 'zombie2_Flip', body: 'jiangshi5_zombie_body1', tier: 'basic', bodyMax: 34 },
  { name: 'zombie3', body: 'jiangshi3_zombie_body1', tier: 'basic', bodyMax: 36 },
  { name: 'zombie4_Flip', body: 'jiangshi4_zombie_body1', tier: 'basic', bodyMax: 34 },
  { name: 'zombie7', body: 'jiangshi7_zombie_body1', tier: 'basic', bodyMax: 34 },
];

// the same seed gives the same random numbers: the same world and the same monsters on every run
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const round = (v) => Math.round(v);
function angDiff(a, b) {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return Math.abs(d);
}

// the layout of the field, from the seed: a wide grass field, a forest on the east side,
// tall pillars and ruins to hook onto. Solid things are circles {x, y, r, kind}.
const FOREST = { x: 1560, y: 120, w: 760, h: 1360 };
function buildWorld(seed) {
  const rng = mulberry32((seed ^ 0x9e3779b9) >>> 0);
  const solids = [], anchors = [];
  const inForest = (x, y) => x > FOREST.x - 10 && x < FOREST.x + FOREST.w + 10 && y > FOREST.y - 10 && y < FOREST.y + FOREST.h + 10;
  const nearCenter = (x, y) => Math.hypot(x - WORLD.w / 2, y - WORLD.h / 2) < 170;   // keep the middle open for the start
  for (let gx = FOREST.x; gx < FOREST.x + FOREST.w; gx += 64) {
    for (let gy = FOREST.y; gy < FOREST.y + FOREST.h; gy += 64) {
      if (rng() < 0.4) continue;
      const x = gx + 10 + rng() * 44, y = gy + 10 + rng() * 44;
      if (x < WORLD.w - 40 && y < WORLD.h - 40) solids.push({ x: round(x), y: round(y), r: 22 + round(rng() * 6), kind: 'tree' });
    }
  }
  for (let i = 0, tries = 0; i < 16 && tries < 400; tries++) {
    const x = 120 + rng() * (WORLD.w - 240), y = 120 + rng() * (WORLD.h - 240);
    if (inForest(x, y) || nearCenter(x, y)) continue;
    if (solids.some(s => Math.hypot(s.x - x, s.y - y) < 90)) continue;
    const h = 150 + round(rng() * 90);
    solids.push({ x: round(x), y: round(y), r: 16, kind: 'pillar' });
    anchors.push({ x: round(x), y: round(y), h, kind: 'pillar' });
    i++;
  }
  for (let i = 0, tries = 0; i < 9 && tries < 400; tries++) {
    const cx = 160 + rng() * (WORLD.w - 320), cy = 160 + rng() * (WORLD.h - 320);
    if (inForest(cx, cy) || nearCenter(cx, cy)) continue;
    if (solids.some(s => Math.hypot(s.x - cx, s.y - cy) < 150)) continue;
    const pieces = 3 + Math.floor(rng() * 3);
    for (let k = 0; k < pieces; k++) {
      const a = (k / pieces) * Math.PI * 2 + rng() * 0.6, d = k === 0 ? 0 : 36 + rng() * 26;
      solids.push({ x: round(cx + Math.cos(a) * d), y: round(cy + Math.sin(a) * d), r: 24 + round(rng() * 6), kind: 'ruin' });
    }
    anchors.push({ x: cx, y: cy, h: 110 + round(rng() * 40), kind: 'ruin' });
    i++;
  }
  return { solids, anchors, forest: FOREST };
}

const a0x = (A) => A.list[0].x, a0y = (A) => A.list[0].y;

class Room {
  // idOf(token) gives the public id that other players see; the secret token never leaves the server
  constructor(seed, now, idOf) {
    this.rng = mulberry32(seed >>> 0);
    this.idOf = idOf || ((t) => String(t).slice(0, 8));
    this.world = buildWorld(seed >>> 0);
    this.solids = this.world.solids;
    this.anchors = this.world.anchors;
    this.t = 0; this.last = now; this.acc = 0; this.wall = now;
    this.players = {};               // token -> player
    this.records = {};               // token -> score and kills, kept if the player leaves and comes back
    this.mons = [];
    this.nextId = 1;
    this.wave = 0; this.toSpawn = 0; this.spawnT = 0; this.banner = 0; this.nextWaveT = 0.1; this.waveDone = false;
    this.spawnOff = false;           // tests only: no waves
  }

  // ---- time: the room moves only when someone asks for it (no timers, so it works while the host sleeps)
  advance(now) {
    this.wall = now;
    this.acc += Math.max(0, now - this.last) / 1000; this.last = now;
    let n = 0;
    while (this.acc >= DT && n < 40) { this.step(DT); this.acc -= DT; n++; }
    if (n === 40) this.acc = 0;
  }

  alive() { return Object.values(this.players).filter(p => !p.dead); }

  // the boost (X): on a hook or gliding it pushes along the flight (costs 40); on the ground it is a leap (costs 30)
  tryBoost(token, mx, my) {
    const p = this.players[token];
    if (!p || p.dead || (p.boostCD || 0) > 0) return;
    if (p.attach || p.glide > 0) {
      if (p.gas < 40) return;
      p.gas -= 40; p.boostCD = 0.35;
      const sp = Math.hypot(p.vx, p.vy) || 1;
      p.vx += (p.vx / sp) * 420; p.vy += (p.vy / sp) * 420;
    } else {
      if (p.gas < 30) return;
      p.gas -= 30; p.boostCD = BOOST_CD;
      let ux = mx || 0, uy = my || 0; const m = Math.hypot(ux, uy);
      if (m < 0.2) { ux = p.face >= 0 ? 1 : -1; uy = 0; } else { ux /= m; uy /= m; }
      p.vx = ux * 560; p.vy = uy * 560;
      if (Math.abs(ux) > 0.3) p.face = ux >= 0 ? 1 : -1;
    }
  }

  // the swing button: on a rope, it lets go; on a hook, it starts the swing; otherwise the next hook swings
  trySwing(token) {
    const p = this.players[token];
    if (!p || p.dead) return;
    if (p.attach && p.attach.rope) { this.release(p); return; }
    if (p.attach) { this.ropeStart(p, p.attach.list[p.attach.list.length - 1], p.attach.t); return; }
    p.swQ = 1.2;
  }

  // the point on an anchor the body holds on to, on the side it comes from (single-player reachPoint)
  reachPoint(a, px, py) {
    const dx = px - a.x, dy = py - a.y, d = Math.hypot(dx, dy) || 1;
    const rr = POST_SOLID + PLAYER_R + 2;
    return { x: a.x + (dx / d) * rr, y: a.y + (dy / d) * rr };
  }

  // push a walker out of any tree, pillar or ruin it stands in
  pushOut(e, r) {
    for (const s of this.solids) {
      const dx = e.x - s.x, dy = e.y - s.y, d = Math.hypot(dx, dy), min = s.r + r;
      if (d < min) {
        const k = d || 0.001;
        e.x = s.x + (dx / k) * min; e.y = s.y + (dy / k) * min;
      }
    }
  }

  step(dt) {
    this.t += dt;
    for (const [tok, p] of Object.entries(this.players)) {
      if (this.wall - p.seenAt > LEAVE_MS) { this.records[tok] = { score: p.score, kills: p.kills, deaths: p.deaths }; delete this.players[tok]; continue; }
      if (p.dead) { p.respawnT -= dt; if (p.respawnT <= 0) this.respawn(p); continue; }
      p.cd = Math.max(0, p.cd - dt); p.swingT = Math.max(0, p.swingT - dt); p.hookCd = Math.max(0, p.hookCd - dt); p.swQ = Math.max(0, (p.swQ || 0) - dt); p.boostCD = Math.max(0, (p.boostCD || 0) - dt);
      // the claw in the air: flies to its anchor, or drops after its range
      if (p.proj) {
        // the claw is checked along the whole step it flies, so a fast claw cannot jump over its anchor
        const s = HOOK_SPEED * dt, x0 = p.proj.x, y0 = p.proj.y;
        p.proj.x += p.proj.vx * s; p.proj.y += p.proj.vy * s; p.proj.travel += s;
        const tg = p.proj.target;
        if (tg) {
          const sx = p.proj.x - x0, sy = p.proj.y - y0, L2 = sx * sx + sy * sy || 1;
          const u = clamp(((tg.x - x0) * sx + (tg.y - y0) * sy) / L2, 0, 1);
          const cx = x0 + sx * u, cy = y0 + sy * u;
          if (Math.hypot(tg.x - cx, tg.y - cy) <= HOOK_HIT_R) { if (p.swQ > 0) { this.ropeStart(p, tg, 0); } else { p.attach = { x: tg.x, y: tg.y, list: [tg], t: 0, rope: false, stillT: 0 }; p.glide = 0; } p.swQ = 0; p.proj = null; }
        }
        if (p.proj && p.proj.travel > HOOK_RANGE) p.proj = null;
      }
      if (p.attach && p.attach.rope) { this.ropeStep(p, dt); this.pushOut(p, PLAYER_R); p.x = clamp(p.x, 20, WORLD.w - 20); p.y = clamp(p.y, 20, WORLD.h - 20); continue; }
      if (p.attach && p.swingT > 0) {
        // slashing on a plain hook (single-player freeSlash): the body keeps moving, the stick adds to it,
        // nothing pulls it back until the slash is over
        const A = p.attach;
        A.t += dt;
        if (A.t > 4.0 || p.gas <= 0) this.release(p);
        else {
          p.vx += p.mx * 900 * dt; p.vy += p.my * 900 * dt;
          const fd = Math.exp(-dt * 0.15); p.vx *= fd; p.vy *= fd;
          const sp = Math.hypot(p.vx, p.vy); if (sp > 1000) { p.vx *= 1000 / sp; p.vy *= 1000 / sp; }
          p.x += p.vx * dt; p.y += p.vy * dt;
          this.pushOut(p, PLAYER_R);
        }
        p.x = clamp(p.x, 20, WORLD.w - 20); p.y = clamp(p.y, 20, WORLD.h - 20);
        continue;
      }
      if (p.attach) {
        // hooked: pulled toward the anchor, faster the further away it is (single-player swing pull); let go when
        // close, when held too long, when the energy is gone, or when stuck; the momentum goes with the body
        const A = p.attach, a0 = A.list[0];
        const reach = this.reachPoint(a0, p.x, p.y);
        A.x = reach.x; A.y = reach.y;
        const dx = A.x - p.x, dy = A.y - p.y, d = Math.hypot(dx, dy) || 1;
        const still = Math.hypot(p.vx, p.vy) < 6 ? (A.stillT || 0) + dt : 0; A.stillT = still;
        A.t += dt;
        p.gas = Math.max(0, p.gas - GAS_HOLD * dt);
        if (A.t > 4.0 || p.gas <= 0 || d < 30 || still > 0.4) this.release(p);
        else {
          const want = Math.min(860, 500 + d * 2.4);
          const k = 1 - Math.exp(-dt * 11);
          p.vx += ((dx / d) * want - p.vx) * k; p.vy += ((dy / d) * want - p.vy) * k;
          p.x += p.vx * dt; p.y += p.vy * dt;
          this.pushOut(p, PLAYER_R);
        }
        p.x = clamp(p.x, 20, WORLD.w - 20); p.y = clamp(p.y, 20, WORLD.h - 20);
        continue;
      }
      if (p.glide > 0) {
        // weightless after a hook: barely any drag, the momentum carries the body
        p.glide -= dt;
        const f = Math.exp(-dt * 0.9);
        p.vx *= f; p.vy *= f;
        p.x += p.vx * dt; p.y += p.vy * dt;
        p.x = clamp(p.x, 20, WORLD.w - 20); p.y = clamp(p.y, 20, WORLD.h - 20);
        this.pushOut(p, PLAYER_R);
        continue;
      }
      const idle = this.t - p.inputT > IDLE_S;
      const mx = idle ? 0 : p.mx, my = idle ? 0 : p.my;
      // the single-player feel: slow to get going, slides a little when the stick is let go
      const hasInput = Math.abs(mx) + Math.abs(my) > 0.05;
      const kv = 1 - Math.exp(-dt * (hasInput ? 6.5 : 4.2));
      p.vx += (mx * PLAYER_SPEED - p.vx) * kv; p.vy += (my * PLAYER_SPEED - p.vy) * kv;
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.x = clamp(p.x, 20, WORLD.w - 20); p.y = clamp(p.y, 20, WORLD.h - 20);
      this.pushOut(p, PLAYER_R);
      if (mx) p.face = mx > 0 ? 1 : -1;
    }
    if (!this.spawnOff) this.stepWaves(dt);
    for (const m of this.mons) this.stepMonster(m, dt);
  }

  // the wave flow of the single-player game: a banner, the monsters one by one, the clear bonus, a short rest
  stepWaves(dt) {
    if (this.wave === 0 && Object.keys(this.players).length) this.startWave();
    if (this.wave === 0) return;
    if (this.banner > 0) { this.banner = Math.max(0, this.banner - dt); return; }
    if (this.toSpawn > 0) {
      this.spawnT -= dt;
      if (this.spawnT <= 0) { this.spawn(); this.toSpawn--; this.spawnT = Math.max(0.35, 1.5 - this.wave * 0.09) * (0.7 + this.rng() * 0.5); }
    } else if (!this.waveDone && this.mons.length === 0) {
      this.waveDone = true; this.nextWaveT = 2.5;
      for (const p of Object.values(this.players)) if (!p.dead) p.score += 40 + this.wave * 10;   // the bonus for the people still standing
    } else if (this.waveDone) {
      this.nextWaveT -= dt;
      if (this.nextWaveT <= 0) this.startWave();
    }
  }

  startWave() {
    this.wave++; this.toSpawn = 5 + this.wave * 4; this.spawnT = 0.6; this.banner = 2.2; this.waveDone = false;
  }

  stepMonster(m, dt) {
    const T = TIERS[m.tier];
    m.flashT = Math.max(0, m.flashT - dt); m.parryCD = Math.max(0, m.parryCD - dt);
    m.stun = Math.max(0, m.stun - dt); m.cd = Math.max(0, m.cd - dt);
    if (m.kx || m.ky) { m.x += m.kx * dt; m.y += m.ky * dt; m.kx *= 0.85; m.ky *= 0.85; if (Math.abs(m.kx) < 1) m.kx = 0; if (Math.abs(m.ky) < 1) m.ky = 0; }
    if (m.stun > 0) return;
    let target = null, best = Infinity;
    for (const p of this.alive()) { const d = Math.hypot(p.x - m.x, p.y - m.y); if (d < best) { best = d; target = p; } }
    if (!target) return;
    const dx = target.x - m.x, dy = target.y - m.y, d = Math.hypot(dx, dy) || 1;
    const touching = d < PLAYER_R + m.r + 3;
    if (!touching) { m.x += (dx / d) * T.speed * dt; m.y += (dy / d) * T.speed * dt; this.pushOut(m, m.r); }
    if (touching && m.cd <= 0 && !target.attach) { this.hurt(target, T.dmg); m.cd = T.cd; }
  }

  // a monster comes in on a ring around one of the players, 470 to 560 px away, as in the single-player game
  // the swing: the body is put on a rope to the point, and its speed turns into motion around it
  // (the single-player ropeStart). Called when the swing button is pressed while hooked, or a hook lands
  // right after the swing button was pressed.
  ropeStart(p, a, keepT) {
    const rp = this.reachPoint(a, p.x, p.y);
    const R = Math.min(HOOK_RANGE, Math.max(40, Math.hypot(rp.x - p.x, rp.y - p.y)));
    p.attach = { x: a.x, y: a.y, t: keepT || 0, list: [a], rope: true, R, px: rp.x, py: rp.y, slow: 0, stillT: 0 };
    p.glide = 0;
    const vx = p.vx, vy = p.vy;
    const ex = p.x - rp.x, ey = p.y - rp.y, D = Math.hypot(ex, ey) || 1;
    const ox = ex / D, oy = ey / D, tx = -oy, ty = ox;
    let s0 = vx * tx + vy * ty;
    if (Math.abs(s0) < 460) {
      // no speed to turn: circle the way the aim points (or the way the body was facing)
      const ai = p.aim !== undefined ? p.aim : (p.face >= 0 ? 0 : Math.PI);
      const sign = (Math.cos(ai) * tx + Math.sin(ai) * ty) >= 0 ? 1 : -1;
      s0 = sign * 460;
    }
    p.attach.tgtS = s0; p.attach.ramp = 0.15; p.attach.dir = s0 >= 0 ? 1 : -1;
    const rv = p.vx * ox + p.vy * oy; p.vx -= rv * ox; p.vy -= rv * oy;
  }

  // one step on the rope (the single-player ropeStep): the walk stick along the rope pumps the swing
  ropeStep(p, dt) {
    const A = p.attach;
    const rp = { x: A.px, y: A.py };
    const ex = p.x - rp.x, ey = p.y - rp.y, D = Math.hypot(ex, ey) || 1;
    const nx = ex / D, ny = ey / D, tx = -ny, ty = nx;
    const mx = p.mx || 0, my = p.my || 0;
    const u = mx * tx + my * ty, r = mx * nx + my * ny;
    const sTan = p.vx * tx + p.vy * ty;
    let target, k;
    if (Math.abs(u) > 0.15) { target = Math.max(-1, Math.min(1, u)) * 680; k = 1 - Math.exp(-dt * 11); A.dir = target >= 0 ? 1 : -1; }
    else { target = (A.dir || 1) * 460; k = 1 - Math.exp(-dt * 3); }
    const sNew = sTan + (target - sTan) * k;
    if (Math.abs(r) > 0.25) A.R = Math.max(45, Math.min(HOOK_RANGE, A.R + r * 170 * dt));
    const rv = p.vx * nx + p.vy * ny;
    p.vx = nx * rv + tx * sNew; p.vy = ny * rv + ty * sNew;
    p.x += p.vx * dt; p.y += p.vy * dt;
    {
      // pull onto the rope, at most about 23 px a frame, and drop the radial speed
      const qx = p.x - rp.x, qy = p.y - rp.y, Q = Math.hypot(qx, qy) || 1;
      const ux = qx / Q, uy = qy / Q, corr = Math.max(-1400 * dt, Math.min(1400 * dt, A.R - Q));
      p.x += ux * corr; p.y += uy * corr;
      const vr = p.vx * ux + p.vy * uy; p.vx -= vr * ux; p.vy -= vr * uy;
    }
    if ((A.ramp || 0) > 0) {
      const sx = p.vx * tx + p.vy * ty, kk = 1 - Math.exp(-dt * 14);
      const rr = p.vx * nx + p.vy * ny;
      const sn = sx + (A.tgtS - sx) * kk;
      p.vx = nx * rr + tx * sn; p.vy = ny * rr + ty * sn;
      A.ramp -= dt;
    }
    A.t += dt;
    A.x = a0x(A); A.y = a0y(A);
    p.gas = Math.max(0, p.gas - 14 * dt);
    A.slow = Math.hypot(p.vx, p.vy) < 60 ? (A.slow || 0) + dt : 0;
    if (p.gas <= 0 || A.slow > 1.0) this.release(p);
  }

  // let go of the anchor, keeping the momentum (the body glides on)
  release(p) { p.attach = null; p.glide = HOOK_GLIDE; }

  spawn() {
    const alive = this.alive();
    if (!alive.length) return;
    let x = 0, y = 0, ok = false;
    for (let i = 0; i < 10 && !ok; i++) {
      const p = alive[Math.floor(this.rng() * alive.length)];
      const a = this.rng() * Math.PI * 2, d = 470 + this.rng() * 90;
      x = clamp(p.x + Math.cos(a) * d, 40, WORLD.w - 40); y = clamp(p.y + Math.sin(a) * d, 40, WORLD.h - 40);
      ok = !this.solids.some(s => Math.hypot(s.x - x, s.y - y) < s.r + 25);
    }
    const k = this.pickKind(this.wave);
    const tier = ROSTER[k].tier, T = TIERS[tier];
    this.mons.push({ id: this.nextId++, x, y, k, tier, r: T.r, hp: T.hp, flashT: 0, cd: 0.3, stun: 0, parryCD: 0, kx: 0, ky: 0 });
  }

  // a monster for this wave, weighted as in the single-player game (pickType)
  pickKind(wave) {
    const pool = ROSTER.map((m, k) => ({ k, w: TIERS[m.tier].weight, minWave: TIERS[m.tier].minWave })).filter(e => e.minWave <= wave);
    const total = pool.reduce((s, e) => s + e.w, 0);
    let r = this.rng() * total;
    for (const e of pool) { r -= e.w; if (r <= 0) return e.k; }
    return pool[pool.length - 1].k;
  }

  hurt(p, dmg) {
    p.hp -= dmg;
    if (p.hp <= 0) { p.hp = 0; p.dead = true; p.attach = null; p.glide = 0; p.proj = null; p.respawnT = RESPAWN_S; p.deaths++; }
  }

  respawn(p) {
    const spot = this.spawnPoint();
    Object.assign(p, { x: spot.x, y: spot.y, hp: PLAYER_HP, dead: false, respawnT: 0, mx: 0, my: 0, attach: null, glide: 0, vx: 0, vy: 0, proj: null, gas: GAS_MAX });
  }

  // a clear spot, as far as possible from the living players
  spawnPoint() {
    let best = null, bestD = -1;
    for (let i = 0; i < 8; i++) {
      const c = { x: 80 + this.rng() * (WORLD.w - 160), y: 80 + this.rng() * (WORLD.h - 160) };
      if (this.solids.some(s => Math.hypot(s.x - c.x, s.y - c.y) < s.r + PLAYER_R + 10)) continue;
      const d = this.alive().reduce((m, p) => Math.min(m, Math.hypot(p.x - c.x, p.y - c.y)), Infinity);
      if (d > bestD) { bestD = d; best = c; }
    }
    return best || { x: WORLD.w / 2, y: WORLD.h / 2 };
  }

  // ---- players
  join(token, name) {
    if (this.players[token]) { this.players[token].name = name; this.players[token].seenAt = this.wall; return this.players[token]; }
    const spot = this.spawnPoint(), rec = this.records[token] || { score: 0, kills: 0, deaths: 0 };
    this.players[token] = { name, x: spot.x, y: spot.y, hp: PLAYER_HP, score: rec.score, kills: rec.kills, deaths: rec.deaths,
      dead: false, respawnT: 0, mx: 0, my: 0, inputT: this.t, seenAt: this.wall, face: 1, aim: 0, cd: 0, swingT: 0, swingSeq: 0,
      attach: null, glide: 0, vx: 0, vy: 0, proj: null, hookCd: 0, hookSeq: 0, swSeq: 0, swQ: 0, boostSeq: 0, boostCD: 0, gas: GAS_MAX };
    return this.players[token];
  }

  input(token, { mx, my, aim, swing, hook, sw, boost }) {
    const p = this.players[token]; if (!p) return;
    let x = Number.isFinite(+mx) ? clamp(+mx, -1, 1) : 0, y = Number.isFinite(+my) ? clamp(+my, -1, 1) : 0;
    const len = Math.hypot(x, y); if (len > 1) { x /= len; y /= len; }
    p.mx = x; p.my = y; p.inputT = this.t; p.seenAt = this.wall;
    if (Number.isFinite(+aim)) p.aim = +aim;
    // a new swing or hook: the counter goes up once per press, so a repeated request does not count twice
    if (Number.isFinite(+swing) && +swing > p.swingSeq) { p.swingSeq = +swing; this.attack(token, p.aim); }
    if (Number.isFinite(+hook) && +hook > p.hookSeq) { p.hookSeq = +hook; this.hookShot(token, p.aim); }
    if (Number.isFinite(+sw) && +sw > p.swSeq) { p.swSeq = +sw; this.trySwing(token); }
    if (Number.isFinite(+boost) && +boost > p.boostSeq) { p.boostSeq = +boost; this.tryBoost(token, p.mx, p.my); }
  }

  // one slash. A monster may parry it (no damage, it is stunned); otherwise it takes 2.
  attack(token, aim) {
    const p = this.players[token];
    if (!p || p.dead || p.cd > 0 || p.proj || (p.attach && p.attach.rope)) return { hits: 0, kills: 0, parries: 0 };
    p.cd = ATTACK_CD; p.swingT = SWING_S;
    let hits = 0, kills = 0, parries = 0;
    for (const m of this.mons.slice()) {
      const dx = m.x - p.x, dy = m.y - p.y, d = Math.hypot(dx, dy);
      if (d > ATTACK_RANGE + m.r) continue;
      if (angDiff(Math.atan2(dy, dx), aim) > ARC / 2) continue;
      const nx = d > 1e-3 ? dx / d : 1, ny = d > 1e-3 ? dy / d : 0;
      if (m.parryCD <= 0 && this.rng() < PARRY_CH[m.tier]) {
        m.parryCD = 0.9; m.stun = 0.26; m.kx = -nx * 90; m.ky = -ny * 90; parries++;
        continue;
      }
      hits++; m.hp -= SLASH_DMG; m.flashT = 0.15; m.kx = nx * 240; m.ky = ny * 240;
      if (m.hp <= 0) {
        this.mons.splice(this.mons.indexOf(m), 1);
        const pts = TIERS[m.tier].pts;
        p.kills++; p.score += pts; kills++;
      }
    }
    return { hits, kills, parries };
  }

  // a hook: the claw flies at the nearest pillar or ruin in front of the player (within the cone), and pulls the player to it
  hookShot(token, aim) {
    const p = this.players[token];
    if (!p || p.dead || p.attach || p.proj || p.hookCd > 0) return false;
    if (p.gas < GAS_FIRE) return false;             // out of energy
    p.gas -= GAS_FIRE; p.hookCd = 0.3;
    // the anchor closest to the line the player aimed along (then the nearer one): what the player sees is what is caught
    let best = null, bs = Infinity;
    for (const a of this.anchors) {
      const dx = a.x - p.x, dy = a.y - p.y, d = Math.hypot(dx, dy);
      if (d > HOOK_RANGE || d < 30) continue;
      const off = angDiff(Math.atan2(dy, dx), aim);
      if (off > HOOK_CONE) continue;
      const score = off + d * 0.00002;
      if (score < bs) { bs = score; best = a; }
    }
    const dir = best ? Math.atan2(best.y - p.y, best.x - p.x) : aim;
    p.proj = { x: p.x, y: p.y, vx: Math.cos(dir), vy: Math.sin(dir), travel: 0, target: best };
    return true;
  }

  // the field as the client draws it (sent once, it never changes for a room)
  layout() {
    return {
      w: WORLD.w, h: WORLD.h, forest: FOREST,
      solids: this.solids.map(s => [s.x, s.y, s.r, s.kind]),
      anchors: this.anchors.map(a => [a.x, a.y, a.h, a.kind]),
      roster: ROSTER.map(m => [m.body, m.tier, m.bodyMax]),
    };
  }

  // what everyone in the room sees right now
  snapshot() {
    return {
      t: +this.t.toFixed(2), wave: this.wave, left: this.mons.length + this.toSpawn, banner: this.banner > 0 ? 1 : 0,
      players: Object.entries(this.players).map(([tok, p]) => ({
        id: this.idOf(tok), name: String(p.name).slice(0, 20), x: round(p.x), y: round(p.y),
        hp: round(p.hp), gas: round(p.gas), score: p.score, kills: p.kills, dead: p.dead, rt: p.dead ? Math.ceil(p.respawnT) : 0,
        face: p.face, swing: p.swingT > 0 ? 1 : 0, aim: Math.round(p.aim * 100) / 100,
        moving: (p.mx || p.my) && !p.dead && !p.attach ? 1 : 0,
        hk: p.attach ? [round(p.attach.x), round(p.attach.y)] : null, vx: round(p.vx), vy: round(p.vy), gl: p.glide > 0 ? 1 : 0,
        pj: p.proj ? [round(p.proj.x), round(p.proj.y)] : null,
        hcd: Math.ceil(p.hookCd * 10) / 10,
      })),
      mons: this.mons.map(m => ({ id: m.id, x: round(m.x), y: round(m.y), hp: m.hp, f: m.flashT > 0 ? 1 : 0, k: m.k, st: m.stun > 0 ? 1 : 0 })),
    };
  }
}

module.exports = { Room, WORLD, TIERS, ROSTER, PARRY_CH, PLAYER_HP, ATTACK_CD, ATTACK_RANGE, HOOK_RANGE, buildWorld };

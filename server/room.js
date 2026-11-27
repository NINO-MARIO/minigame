// The shared arena. The server owns the monsters and the players' positions. It moves the monsters,
// resolves every swing in the order it reaches the server (the first swing that lands a kill wins it),
// and sends the state to everyone in the room. Nothing about a hit is decided on a player's computer.
const WORLD = { w: 1600, h: 1000 };
const DT = 1 / 20;                 // server step: 20 times a second of game time
const PLAYER_SPEED = 190;          // px per second
const PLAYER_HP = 100;
const RESPAWN_S = 3;
const ATTACK_CD = 0.45;            // seconds between swings
const ATTACK_RANGE = 80;           // px from the body
const ARC = Math.PI * 0.6;         // a swing reaches what lies within 54 degrees of its aim
const SWING_S = 0.25;              // how long a swing shows
const MON = { hp: 2, speed: 62, reach: 34, dmg: 8, hitCd: 1.0, reward: 10 };
const MON_MAX = 16;
const SPAWN_EVERY = 1.1;           // seconds between new monsters
const IDLE_S = 0.5;                // no input for this long: stand still
const SAFE_SPAWN = 320;            // monsters do not appear this close to a player
const LEAVE_MS = 8000;             // no request for this long (real time): the player has left the room

// the same seed gives the same random numbers: the room's monsters come out the same on every run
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

class Room {
  // idOf(token) gives the public id that other players see; the secret token never leaves the server
  constructor(seed, now, idOf) {
    this.rng = mulberry32(seed >>> 0);
    this.idOf = idOf || ((t) => String(t).slice(0, 8));
    this.t = 0; this.last = now; this.acc = 0;
    this.players = {};               // token -> player
    this.records = {};               // token -> score and kills, kept if the player leaves and comes back
    this.wall = now;                 // real time of the latest request
    this.mons = [];
    this.nextId = 1; this.spawnT = 0;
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

  step(dt) {
    this.t += dt;
    for (const [tok, p] of Object.entries(this.players)) {
      if (this.wall - p.seenAt > LEAVE_MS) { this.records[tok] = { score: p.score, kills: p.kills, deaths: p.deaths }; delete this.players[tok]; continue; }
      if (p.dead) { p.respawnT -= dt; if (p.respawnT <= 0) this.respawn(p); continue; }
      p.cd = Math.max(0, p.cd - dt); p.swingT = Math.max(0, p.swingT - dt);
      const idle = this.t - p.inputT > IDLE_S;
      const mx = idle ? 0 : p.mx, my = idle ? 0 : p.my;
      p.x = clamp(p.x + mx * PLAYER_SPEED * dt, 20, WORLD.w - 20);
      p.y = clamp(p.y + my * PLAYER_SPEED * dt, 20, WORLD.h - 20);
      if (mx) p.face = mx > 0 ? 1 : -1;
    }
    this.spawnT -= dt;
    if (this.spawnT <= 0 && this.mons.length < MON_MAX && this.alive().length) { this.spawnT = SPAWN_EVERY; this.spawn(); }
    for (const m of this.mons) {
      m.flashT = Math.max(0, m.flashT - dt);
      let target = null, best = Infinity;
      for (const p of this.alive()) { const d = Math.hypot(p.x - m.x, p.y - m.y); if (d < best) { best = d; target = p; } }
      if (!target) continue;
      const dx = target.x - m.x, dy = target.y - m.y, d = Math.hypot(dx, dy) || 1;
      if (d > MON.reach) { m.x += (dx / d) * MON.speed * dt; m.y += (dy / d) * MON.speed * dt; }
      else {
        m.hitT -= dt;
        if (m.hitT <= 0) { m.hitT = MON.hitCd; this.hurt(target, MON.dmg); }
      }
    }
  }

  spawn() {
    let x = 0, y = 0;
    for (let i = 0; i < 8; i++) {
      x = 60 + this.rng() * (WORLD.w - 120); y = 60 + this.rng() * (WORLD.h - 120);
      const near = this.alive().some(p => Math.hypot(p.x - x, p.y - y) < SAFE_SPAWN);
      if (!near) break;
    }
    this.mons.push({ id: this.nextId++, x, y, hp: MON.hp, hitT: 0, flashT: 0, kind: Math.floor(this.rng() * 3) });
  }

  hurt(p, dmg) {
    p.hp -= dmg;
    if (p.hp <= 0) { p.hp = 0; p.dead = true; p.respawnT = RESPAWN_S; p.deaths++; }
  }

  respawn(p) {
    const spot = this.spawnPoint();
    Object.assign(p, { x: spot.x, y: spot.y, hp: PLAYER_HP, dead: false, respawnT: 0, mx: 0, my: 0 });
  }

  spawnPoint() {
    let best = null, bestD = -1;
    for (let i = 0; i < 6; i++) {          // the farthest of a few random spots from everyone alive
      const c = { x: 80 + this.rng() * (WORLD.w - 160), y: 80 + this.rng() * (WORLD.h - 160) };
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
      dead: false, respawnT: 0, mx: 0, my: 0, inputT: this.t, seenAt: this.wall, face: 1, aim: 0, cd: 0, swingT: 0, swingSeq: 0 };
    return this.players[token];
  }

  input(token, { mx, my, aim, swing }) {
    const p = this.players[token]; if (!p) return;
    let x = Number.isFinite(+mx) ? clamp(+mx, -1, 1) : 0, y = Number.isFinite(+my) ? clamp(+my, -1, 1) : 0;
    const len = Math.hypot(x, y); if (len > 1) { x /= len; y /= len; }
    p.mx = x; p.my = y; p.inputT = this.t; p.seenAt = this.wall;
    if (Number.isFinite(+aim)) p.aim = +aim;
    // a new swing: the counter goes up once per press, so a repeated request does not swing twice
    if (Number.isFinite(+swing) && +swing > p.swingSeq) { p.swingSeq = +swing; this.attack(token, p.aim); }
  }

  // one swing. Returns how many monsters it reached and how many it killed.
  attack(token, aim) {
    const p = this.players[token];
    if (!p || p.dead || p.cd > 0) return { hits: 0, kills: 0 };
    p.cd = ATTACK_CD; p.swingT = SWING_S;
    let hits = 0, kills = 0;
    for (const m of this.mons.slice()) {
      const dx = m.x - p.x, dy = m.y - p.y, d = Math.hypot(dx, dy);
      if (d > ATTACK_RANGE + MON.reach) continue;
      if (angDiff(Math.atan2(dy, dx), aim) > ARC / 2) continue;
      hits++; m.hp -= 1; m.flashT = 0.15;
      if (m.hp <= 0) {
        this.mons.splice(this.mons.indexOf(m), 1);
        p.kills++; p.score += MON.reward; kills++;
      }
    }
    return { hits, kills };
  }

  // what everyone in the room sees right now
  snapshot() {
    return {
      t: +this.t.toFixed(2),
      players: Object.entries(this.players).map(([tok, p]) => ({
        id: this.idOf(tok), name: String(p.name).slice(0, 20), x: round(p.x), y: round(p.y),
        hp: round(p.hp), score: p.score, kills: p.kills, dead: p.dead, rt: p.dead ? Math.ceil(p.respawnT) : 0, face: p.face,
        swing: p.swingT > 0 ? 1 : 0, aim: Math.round(p.aim * 100) / 100, moving: (p.mx || p.my) && !p.dead ? 1 : 0,
      })),
      mons: this.mons.map(m => ({ id: m.id, x: round(m.x), y: round(m.y), hp: m.hp, f: m.flashT > 0 ? 1 : 0, k: m.kind })),
    };
  }
}

module.exports = { Room, WORLD, MON, PLAYER_HP, ATTACK_CD, ATTACK_RANGE };

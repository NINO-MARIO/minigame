// The arena room: the left side is the grass field and forest (room.js), the right side is the single-player
// map (1800x1200), placed to the right of the field. The zombies are the single-player engine's (solo_host.js),
// running only in the right-hand map. Players are moved by the shared rules (player_physics.js) everywhere.
const { Room, ROSTER, buildWorld } = require('./room.js');
const PP = require('./player_physics.js');
const { SoloRoom } = require('./solo_host.js');

const FIELD = { w: 2400, h: 1600 };           // the grass field on the left
const SOLO = { x: 2400, y: 200, w: 1800, h: 1200 };   // the single-player map on the right, centred vertically
const WORLD2 = { w: FIELD.w + SOLO.w, h: FIELD.h };    // the whole arena: 4200 x 1600
const RIGHT_KIND = { crate: 'crate', post: 'post' };
const inSolo = (p) => p.x >= SOLO.x && p.x <= SOLO.x + SOLO.w && p.y >= SOLO.y && p.y <= SOLO.y + SOLO.h;

class ArenaRoom extends Room {
  constructor(seed, now, idOf) {
    super(seed, now, idOf);
    this.engine = new SoloRoom(seed);
    const o = this.engine.o;
    // the single-player obstacles, moved to the right of the field (circles for the walkers)
    this.soloSolids = [];
    for (const c of o.CRATES) this.soloSolids.push({ x: c.x + SOLO.x + c.w / 2, y: c.y + SOLO.y + c.h / 2, r: Math.max(c.w, c.h) * 0.5, kind: 'crate' });
    for (const q of o.POSTS) this.soloSolids.push({ x: q.x + SOLO.x, y: q.y + SOLO.y, r: q.r || 14, kind: 'post' });
    this.solids = this.world.solids.concat(this.soloSolids);
    this.mirror = new Map();        // token -> the engine's body for that player (only while the player is in the solo map)
    this.zombieIds = new WeakMap(); this.nextZid = 1;
    this.kindIndex = new Map(ROSTER.map((m, i) => [m.name, i]));
  }

  // respawn and spawns on the field, away from the walls and the zombies
  spawnPoint() {
    for (let i = 0; i < 30; i++) {
      const c = { x: 80 + this.rng() * (FIELD.w - 160), y: 80 + this.rng() * (FIELD.h - 160) };
      if (!this.solids.some(s => Math.hypot(s.x - c.x, s.y - c.y) < s.r + 24)) return c;
    }
    return { x: 200, y: 200 };
  }

  step(dt) {
    this.t += dt;
    const env = { solids: this.solids, world: WORLD2 };
    for (const [tok, p] of Object.entries(this.players)) {
      if (this.wall - p.seenAt > 8000) { this.records[tok] = { score: p.score, kills: p.kills, deaths: p.deaths }; delete this.players[tok]; this.mirror.delete(tok); continue; }
      if (p.dead) { p.respawnT -= dt; if (p.respawnT <= 0) this.respawn(p); continue; }
      const idle = this.t - p.inputT > 0.5;
      if (idle) { p.mx = 0; p.my = 0; }
      PP.stepPlayer(p, dt, env);
    }
    // the single-player engine runs the zombies for the players that are in its map
    const bodies = [];
    for (const [tok, p] of Object.entries(this.players)) {
      if (p.dead || !inSolo(p)) { if (this.mirror.has(tok)) this.mirror.delete(tok); continue; }
      let b = this.mirror.get(tok);
      if (!b) { b = this.engine.body(tok, 0, 0); this.mirror.set(tok, b); }
      b.x = p.x - SOLO.x; b.y = p.y - SOLO.y; b.hp = p.hp; b.kills = p.kills; b.score = p.score; b.aim = p.aim || 0;
      bodies.push(b);
    }
    if (bodies.length || this.engine.o.G.zs.length) this.engine.tick(bodies, dt);
    for (const [tok, p] of Object.entries(this.players)) {
      const b = this.mirror.get(tok); if (!b) continue;
      p.hp = Math.max(0, b.hp); p.kills = b.kills; p.score = b.score;
      if (p.hp <= 0 && !p.dead) { p.dead = true; p.attach = null; p.glide = 0; p.proj = null; p.respawnT = 3; p.deaths++; }
    }
  }

  // a swing: the single-player attack runs for the body of the player who swung
  attack(token, aim) {
    const p = this.players[token];
    if (!p || p.dead || p.cd > 0 || p.proj || (p.attach && p.attach.rope)) return { hits: 0, kills: 0, parries: 0 };
    p.cd = 0.45; p.swingT = 0.25;
    if (!inSolo(p)) return { hits: 0, kills: 0, parries: 0 };
    let b = this.mirror.get(token);
    if (!b) { b = this.engine.body(token, p.x - SOLO.x, p.y - SOLO.y); this.mirror.set(token, b); }
    b.x = p.x - SOLO.x; b.y = p.y - SOLO.y; b.hp = p.hp; b.kills = p.kills; b.score = p.score;
    this.engine.swing(b, aim);
    p.kills = b.kills; p.score = b.score;
    return { hits: 0, kills: 0, parries: 0 };
  }

  // the field, the single-player map on the right, and the zombies the engine has now
  layout() {
    return {
      w: WORLD2.w, h: WORLD2.h, forest: this.world.forest, zone: SOLO,
      solids: this.solids.map(s => [s.x, s.y, s.r, s.kind]),
      anchors: this.anchors.map(a => [a.x, a.y, a.h, a.kind]),
      roster: ROSTER.map(m => [m.body, m.tier, m.bodyMax]),
    };
  }

  snapshot() {
    const base = super.snapshot();
    const G = this.engine.o.G;
    let nz = 0;
    base.mons = G.zs.filter(z => !z.dead).map(z => {
      if (!this.zombieIds.has(z)) this.zombieIds.set(z, this.nextZid++);
      return { id: this.zombieIds.get(z), x: Math.round(z.x + SOLO.x), y: Math.round(z.y + SOLO.y), hp: z.hp,
        f: z.flash > 0 ? 1 : 0, k: this.kindIndex.get(z.T.name) ?? 0, st: z.stun > 0 ? 1 : 0 };
    });
    base.wave = G.wave; base.left = G.zs.filter(z => !z.dead).length + G.toSpawn; base.banner = G.banner > 0 ? 1 : 0;
    return base;
  }
}

module.exports = { ArenaRoom, FIELD, SOLO, WORLD2 };

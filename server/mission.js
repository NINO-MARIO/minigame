// The shared mission: one single-player engine per seed, on the server. Every player who joined that seed is a body
// in it; the zombies are the same for all of them. Each player's body is reported by that player; the server runs
// the zombies, applies the hits, and credits swings to the player who landed them.
const { SoloRoom, STEP } = require('./solo_host.js');
const MAX_STEPS = 40;               // at most this many steps per request (keeps one slow request from freezing the room)

class Mission {
  constructor(seed, now) {
    this.engine = new SoloRoom(seed);
    this.acc = 0; this.last = now; this.wall = now;
    this.bodies = new Map();        // token -> { body, seenAt, swingSeq, name }
    this.nextZid = 1; this.zids = new WeakMap();
  }

  // a player's report: where the body is, its aim, and whether it swung since last time
  sync(token, name, data, now) {
    let rec = this.bodies.get(token);
    if (!rec) {
      rec = { body: this.engine.body(token, 1200, 800), seenAt: now, swingSeq: 0, name: String(name || '').slice(0, 20) };
      this.bodies.set(token, rec);
    }
    rec.seenAt = now;
    const b = rec.body;
    // how the body looks to the others (the pose, the claw, the hook): sent with the position, nothing else
    if (data.peer && typeof data.peer === 'object') {
      const pe = data.peer;
      rec.peer = { mode: String(pe.mode || 'ground').slice(0, 8), vis: +pe.vis || 1, ang: +pe.ang || 0, mv: +pe.mv || 0,
        hook: Array.isArray(pe.hook) ? pe.hook.slice(0, 4).map(q => [+q[0] || 0, +q[1] || 0]) : [],
        hf: Array.isArray(pe.hf) ? pe.hf.slice(0, 2).map(q => [+q[0] || 0, +q[1] || 0, +q[2] || 0]) : [] };
    }
    // position: ignored while the body is down, and after a respawn until the copy has moved to the new place
    const hasPos = Number.isFinite(+data.x) && Number.isFinite(+data.y);
    if (hasPos && !rec.deadAt && !rec.pending) { b.x = Math.max(0, Math.min(1800, +data.x)); b.y = Math.max(0, Math.min(1200, +data.y)); }
    else if (hasPos && rec.pending && Math.hypot(+data.x - rec.pending.x, +data.y - rec.pending.y) < 80) rec.pending = null;
    if (Number.isFinite(+data.aim)) b.aim = +data.aim;
    if (Array.isArray(data.kills)) this.applyKills(token, data.kills);
    // a body that is down comes back at full health after 3 seconds, at a quiet place away from the zombies
    if (b.hp <= 0) { rec.deadAt = rec.deadAt || now; if (now - rec.deadAt > 3000) { b.hp = 100; rec.deadAt = 0; const sp = this.quietSpot(); b.x = sp.x; b.y = sp.y; rec.pending = sp; } }
    else rec.deadAt = 0;
    this.advance(now);
    const swing = Number.isFinite(+data.swing) ? +data.swing : rec.swingSeq;
    if (swing > rec.swingSeq) { rec.swingSeq = swing; this.engine.swing(b, b.aim); }
    // the player keeps spinning while the attack is held: whenever the room's attack has run out, start the next one
    else if (data.atk && b.mode === 'ground') this.engine.swing(b, b.aim);
    return this.view(token);
  }

  // a kill the player's copy showed: the zombie is the same one in the room (same id), close to the player, and still alive
  // here; the room takes it down and gives the player its points (the same points the single-player game gives)
  applyKills(token, kills) {
    const rec = this.bodies.get(token); if (!rec || !Array.isArray(kills)) return;
    const G = this.engine.o.G, b = rec.body;
    for (const sid of kills.slice(0, 30)) {
      const id = Number(sid); if (!Number.isInteger(id)) continue;
      const z = G.zs.find(q => !q.dead && this.zids.get(q) === id);
      if (!z) continue;
      if (Math.hypot(z.x - b.x, z.y - b.y) > 260) continue;
      G.zs.splice(G.zs.indexOf(z), 1);
      b.kills += 1; b.score += z.T.pts;
    }
  }

  // time moves only when someone talks to the room (no timers)
  advance(now) {
    this.wall = now;
    this.acc += Math.max(0, now - this.last) / 1000; this.last = now;
    let n = 0;
    const alive = () => [...this.bodies.values()].filter(r => now - r.seenAt < 8000).map(r => r.body);
    while (this.acc >= STEP && n < MAX_STEPS) { this.engine.tick(alive(), STEP); this.acc -= STEP; n++; }
    if (n === MAX_STEPS) this.acc = 0;
    // the engine only fights with bodies seen in the last 8 s; a body is kept (score, kills, place) for 10 minutes,
    // so a short gap never resets a player's numbers
    for (const [tok, r] of this.bodies) if (now - r.seenAt >= 600000) this.bodies.delete(tok);
  }

  // a place at least 300 px from every zombie that is alive
  quietSpot() {
    const G = this.engine.o.G;
    for (let i = 0; i < 40; i++) {
      const c = { x: 100 + Math.random() * 1600, y: 100 + Math.random() * 1000 };
      if (G.zs.every(z => z.dead || Math.hypot(z.x - c.x, z.y - c.y) > 300)) return c;
    }
    return { x: 900, y: 600 };
  }

  zombies() {
    const G = this.engine.o.G;
    return G.zs.filter(z => !z.dead).map(z => {
      if (!this.zids.has(z)) this.zids.set(z, this.nextZid++);
      return { id: this.zids.get(z), key: z.T.name, x: Math.round(z.x), y: Math.round(z.y), hp: z.hp, r: Math.round(z.r), f: z.flash > 0 ? 1 : 0 };
    });
  }

  view(token) {
    const G = this.engine.o.G, rec = this.bodies.get(token);
    const mine = rec ? rec.body : null;
    return {
      wave: G.wave, left: G.zs.filter(z => !z.dead).length + G.toSpawn,

      zombies: this.zombies(),
      you: mine ? { hp: Math.round(mine.hp), kills: mine.kills, score: mine.score, x: Math.round(mine.x), y: Math.round(mine.y), down: !!(rec && rec.deadAt) } : null,
      me: token,
      players: [...this.bodies.entries()].filter(([, r]) => this.wall - r.seenAt < 8000).map(([id, r]) => ({ id, name: r.name, x: Math.round(r.body.x), y: Math.round(r.body.y), hp: Math.round(r.body.hp),
        kills: r.body.kills, score: r.body.score, mode: (r.peer && r.peer.mode) || 'ground', vis: (r.peer && r.peer.vis) || 1,
        ang: (r.peer && r.peer.ang) || 0, mv: (r.peer && r.peer.mv) || 0, hook: (r.peer && r.peer.hook) || [], hf: (r.peer && r.peer.hf) || [] })),
    };
  }
}

module.exports = { Mission };

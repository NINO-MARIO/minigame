// The room's zombies run on the single-player engine itself (minigame.html), loaded on the server.
// The game file on disk is not changed. In memory, the copy of the zombie loop gets one line: each zombie
// asks the room who it should go after (nearest player in reach, or a wandering point near home).
// Each player's body is a real object the game uses for hits and damage; the room moves the bodies itself.
const fs = require('fs'), vm = require('vm'), path = require('path');
const SOLO = path.join(__dirname, '..', 'minigame.html');
const STEP = 1 / 60;
const alive_players = (bodies) => bodies.filter(b => b.hp > 0).length;

function patchSolo(html) {
  const blocks = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  const b = blocks[1];
  let body = b[1];
  const upd = body.indexOf('function update(dtReal) {');
  if (upd < 0) throw new Error('solo patch: update not found');
  const upEnd = body.indexOf('\nfunction ', upd + 10);
  let u = body.slice(upd, upEnd);
  const must = (a, bb) => { if (u.split(a).length !== 2) throw new Error('solo patch: ' + JSON.stringify(a.slice(0, 40))); u = u.replace(a, bb); };
  must('  const p = G.p;\n', '  let p = G.p; const pMain = p;\n');
  must('  for (const z of G.zs) {\n    z.flash = Math.max(0, z.flash - dt);',
       '  for (const z of G.zs) {\n    if (window.__zTarget) { G.p = p = window.__zTarget(z); }\n    z.flash = Math.max(0, z.flash - dt);');
  must('    pushOutCrates(z, z.r);\n  }\n', '    pushOutCrates(z, z.r);\n  }\n  G.p = p = pMain;\n');
  body = body.slice(0, upd) + u + body.slice(upEnd);
  // expose the parts the room drives (the copy only)
  body = body.replace(/\}\)\(\);\s*$/, 'window.__o = { G, RUN, TEST, update, startGame, STEP };\n})();\n');
  return html.slice(0, b.index) + '<script>' + body + '</script>' + html.slice(b.index + b[0].length);
}

function loadSolo(htmlPath) {
  // the same sandbox the replay and the oracle use; the patched copy is written to a temp file and removed at once
  const { loadGameContext } = require('./replay.js');
  const os = require('os');
  const tmp = path.join(os.tmpdir(), 'zw_solo_' + process.pid + '_' + Math.random().toString(36).slice(2) + '.html');
  fs.writeFileSync(tmp, patchSolo(fs.readFileSync(htmlPath, 'utf8')));
  try { return loadGameContext(tmp); } finally { try { fs.unlinkSync(tmp); } catch (e) {} }
}

class SoloRoom {
  constructor(seed, htmlPath = SOLO) {
    this.sb = loadSolo(htmlPath);
    this.o = this.sb.window.__o;
    if (!this.o) throw new Error('solo host: the engine did not expose its parts');
    this.o.RUN.seed = seed >>> 0;
    this.o.startGame();
    this.o.G.mode = 'play';
    this.target = null;
    this.bodies = [];
    this.sb.window.__zTarget = (z) => this.targetFor(z);
  }
  // the zombie's target: the nearest body in reach; otherwise a point it wanders around near home
  targetFor(z) {
    const alive = this.bodies.filter(b => b.hp > 0);
    let best = null, bd = Infinity;
    for (const b of alive) { const d = Math.hypot(b.x - z.x, b.y - z.y); if (d < bd) { bd = d; best = b; } }
    if (best && bd <= 700) { z.tgt = best.id; return best; }   // wide enough to see a zombie that spawns on the ring around the players
    if (!z.decoy) z.decoy = { x: z.x, y: z.y, hp: 1e9, inv: 0, attach: null, vx: 0, vy: 0, gas: 0, mode: 'ground', t: 0, facing: 1, visF: 1, aim: 0, spin: 0, spinV: 0, spinTick: 0, glide: 0, hitSet: new Set(), walkPh: 0, idleT: 0, moving: 0, ghosts: [], ghostT: 0 };
    z.wa = (z.wa || 0) + 0.7 * STEP;
    const hx = z.home ? z.home.x : (z.home = { x: z.x, y: z.y }).x, hy = z.home.y;
    z.decoy.x = hx + Math.cos(z.wa) * 90; z.decoy.y = hy + Math.sin(z.wa * 0.7) * 90;
    z.tgt = null;
    return z.decoy;
  }
  // a new body for a player (fields the game uses for hits and damage)
  body(id, x, y) {
    // the same fields the game's own player object has (see G.p in minigame.html)
    return { id, x, y, vx: 0, vy: 0, hp: 100, maxhp: 100, gas: 300, facing: 1, visF: 1, aim: 0, mode: 'ground', t: 0, spin: 0, spinV: 0,
      spinTick: 0, ghostT: 0, ghosts: [], trail: [], hitSet: null, attach: null, glide: 0, moving: 0, walkT: 0, walkPh: 0, idleT: 0, inv: 0,
      kills: 0, score: 0, atkCD: 0 };
  }
  // one tick for the room: bodies alive, all zombies move, waves run; each swinging body is run through the game too
  tick(bodies, dt = STEP) {
    this.bodies = bodies;
    this.t = (this.t || 0);
    const G = this.o.G, TEST = this.o.TEST;
    const alive = bodies.filter(b => b.hp > 0);
    const anchor = alive[0] || bodies[0] || this.body('dummy', 0, 0);
    // the anchor's own attack (if it is swinging) runs in the first update, and its points go to it
    G.p = anchor; G.atkCD = anchor.atkCD || 0;
    TEST.override = { mx: 0, my: 0, aim: anchor.aim || 0, attack: false, hook: false, boost: false, swing: false, aimDist: null };
    const k0 = G.kills, s0 = G.score;
    this.o.update(dt);
    anchor.kills += G.kills - k0; anchor.score += G.score - s0; anchor.atkCD = G.atkCD;
    if (G.mode === 'over') G.mode = 'play';
    // every other swinging body gets its own update, its own cooldown and its own points
    // every body that is not ready (windup, spin or finish) is stepped, or it would stay stuck in finish for good
    const swingers = alive.filter(b => b !== anchor && b.mode !== 'ground');
    for (const b of swingers) {
      G.p = b; G.atkCD = b.atkCD || 0;
      const kk = G.kills, ss = G.score;
      TEST.override = { mx: 0, my: 0, aim: b.aim, attack: false, hook: false, boost: false, swing: false, aimDist: null };
      this.o.update(dt);
      b.kills += G.kills - kk; b.score += G.score - ss; b.atkCD = G.atkCD;
      if (G.mode === 'over') G.mode = 'play';
    }
    // no rest between rounds: the room keeps zombies coming for as many players as there are
    const living = G.zs.filter(z => !z.dead).length;
    const target = Math.min(18, 6 + 2 * G.wave + 2 * alive_players(bodies));
    if (living + G.toSpawn < target) G.toSpawn += target - living - G.toSpawn;
    G.waveDone = false; G.nextWaveT = 1e9; G.banner = 0;
    // the difficulty grows with time instead of with cleared rounds
    const minutes = Math.floor(this.t / 40) + 1;
    if (minutes > G.wave) G.wave = minutes;
    this.t += dt;
    G.p = anchor;
    return { kills: G.kills - k0, score: G.score - s0, wave: G.wave, left: G.zs.filter(z => !z.dead).length + G.toSpawn };
  }
  // a swing from a body: the game's own attack runs for it
  swing(b, aim) {
    const G = this.o.G, TEST = this.o.TEST;
    if (b.mode === 'windup' || b.mode === 'spin') return false;
    b.aim = aim;
    G.p = b; G.atkCD = b.atkCD || 0;
    TEST.override = { mx: 0, my: 0, aim, attack: true, hook: false, boost: false, swing: false, aimDist: null };
    const k0 = G.kills, s0 = G.score;
    this.o.update(STEP);
    b.kills += G.kills - k0; b.score += G.score - s0;
    b.atkCD = G.atkCD;
    if (G.mode === 'over') G.mode = 'play';
    G.p = this.bodies[0] || b;
    return true;
  }
}

module.exports = { SoloRoom, patchSolo, loadSolo, STEP };

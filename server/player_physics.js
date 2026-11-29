// The player's movement and hook rules, in one place. The room (server) runs them to decide what happens,
// and the arena page runs the same code on the player's own screen to predict it (so the hook and the swing
// do not wait for the network). Pure functions over a player object and an environment; no game state of their own.
(function (root) {
  const C = {
    PLAYER_SPEED: 235, PLAYER_R: 13, IDLE_S: 0.5,
    POST_SOLID: 12, HOOK_RANGE: 560, HOOK_SPEED: 2200, HOOK_HIT_R: 26, HOOK_CONE: 0.5, HOOK_GLIDE: 1.0,
    GAS_MAX: 300, GAS_FIRE: 12, GAS_HOLD: 16, GAS_ROPE: 14, GAS_REGEN: 22,
    BOOST_CD: 0.3, SWING_S: 0.25,
  };
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const angDiff = (a, b) => { let d = a - b; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return Math.abs(d); };

  // the point on an anchor the body holds on to, on the side it comes from
  function reachPoint(a, px, py) {
    const dx = px - a.x, dy = py - a.y, d = Math.hypot(dx, dy) || 1;
    const rr = C.POST_SOLID + C.PLAYER_R + 2;
    return { x: a.x + (dx / d) * rr, y: a.y + (dy / d) * rr };
  }
  // push a body out of any solid it stands in
  function pushOut(e, r, solids) {
    for (const s of solids) {
      const dx = e.x - s.x, dy = e.y - s.y, d = Math.hypot(dx, dy), min = s.r + r;
      if (d < min) { const k = d || 0.001; e.x = s.x + (dx / k) * min; e.y = s.y + (dy / k) * min; }
    }
  }
  function release(p) { p.attach = null; p.glide = C.HOOK_GLIDE; }

  // the swing: put the body on a rope to the point, turn its speed into motion around it
  function ropeStart(p, a, keepT) {
    const rp = reachPoint(a, p.x, p.y);
    const R = Math.min(C.HOOK_RANGE, Math.max(40, Math.hypot(rp.x - p.x, rp.y - p.y)));
    p.attach = { x: a.x, y: a.y, t: keepT || 0, list: [a], rope: true, R, px: rp.x, py: rp.y, slow: 0, stillT: 0 };
    p.glide = 0;
    const ex = p.x - rp.x, ey = p.y - rp.y, D = Math.hypot(ex, ey) || 1;
    const ox = ex / D, oy = ey / D, tx = -oy, ty = ox;
    let s0 = p.vx * tx + p.vy * ty;
    if (Math.abs(s0) < 460) {
      const ai = p.aim !== undefined ? p.aim : (p.face >= 0 ? 0 : Math.PI);
      const sign = (Math.cos(ai) * tx + Math.sin(ai) * ty) >= 0 ? 1 : -1;
      s0 = sign * 460;
    }
    p.attach.tgtS = s0; p.attach.ramp = 0.15; p.attach.dir = s0 >= 0 ? 1 : -1;
    const rv = p.vx * ox + p.vy * oy; p.vx -= rv * ox; p.vy -= rv * oy;
  }

  // one step on the rope (single-player ropeStep)
  function ropeStep(p, dt, solids) {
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
    if (Math.abs(r) > 0.25) A.R = Math.max(45, Math.min(C.HOOK_RANGE, A.R + r * 170 * dt));
    const rv = p.vx * nx + p.vy * ny;
    p.vx = nx * rv + tx * sNew; p.vy = ny * rv + ty * sNew;
    p.x += p.vx * dt; p.y += p.vy * dt;
    {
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
    A.x = A.list[0].x; A.y = A.list[0].y;
    p.gas = Math.max(0, p.gas - C.GAS_ROPE * dt);
    A.slow = Math.hypot(p.vx, p.vy) < 60 ? (A.slow || 0) + dt : 0;
    if (p.gas <= 0 || A.slow > 1.0) release(p);
  }

  // the claw in the air: checked along the whole step, so a fast claw cannot jump over its anchor
  function clawStep(p, dt) {
    const s = C.HOOK_SPEED * dt, x0 = p.proj.x, y0 = p.proj.y;
    p.proj.x += p.proj.vx * s; p.proj.y += p.proj.vy * s; p.proj.travel += s;
    const tg = p.proj.target;
    if (tg) {
      const sx = p.proj.x - x0, sy = p.proj.y - y0, L2 = sx * sx + sy * sy || 1;
      const u = clamp(((tg.x - x0) * sx + (tg.y - y0) * sy) / L2, 0, 1);
      const cx = x0 + sx * u, cy = y0 + sy * u;
      if (Math.hypot(tg.x - cx, tg.y - cy) <= C.HOOK_HIT_R) {
        if (p.swQ > 0) ropeStart(p, tg, 0);
        else { p.attach = { x: tg.x, y: tg.y, list: [tg], t: 0, rope: false, stillT: 0 }; p.glide = 0; }
        p.swQ = 0; p.proj = null;
      }
    }
    if (p.proj && p.proj.travel > C.HOOK_RANGE) p.proj = null;
  }

  // one frame of the player's body. env: { solids, world: {w, h} }
  function stepPlayer(p, dt, env) {
    const solids = env.solids, W = env.world.w, H = env.world.h;
    p.cd = Math.max(0, p.cd - dt); p.swingT = Math.max(0, p.swingT - dt); p.hookCd = Math.max(0, p.hookCd - dt);
    p.swQ = Math.max(0, (p.swQ || 0) - dt); p.boostCD = Math.max(0, (p.boostCD || 0) - dt);
    if (p.proj) clawStep(p, dt);
    if (p.attach && p.attach.rope) { ropeStep(p, dt, solids); pushOut(p, C.PLAYER_R, solids); p.x = clamp(p.x, 20, W - 20); p.y = clamp(p.y, 20, H - 20); return; }
    if (p.attach && p.swingT > 0) {
      // slashing on a plain hook: the body keeps moving, the stick adds to it, nothing pulls it back until the slash is over
      const A = p.attach;
      A.t += dt;
      if (A.t > 4.0 || p.gas <= 0) release(p);
      else {
        p.vx += p.mx * 900 * dt; p.vy += p.my * 900 * dt;
        const fd = Math.exp(-dt * 0.15); p.vx *= fd; p.vy *= fd;
        const sp = Math.hypot(p.vx, p.vy); if (sp > 1000) { p.vx *= 1000 / sp; p.vy *= 1000 / sp; }
        p.x += p.vx * dt; p.y += p.vy * dt;
        pushOut(p, C.PLAYER_R, solids);
      }
      p.x = clamp(p.x, 20, W - 20); p.y = clamp(p.y, 20, H - 20);
      return;
    }
    if (p.attach) {
      // hooked: pulled toward the anchor, faster the further away it is; let go when close, held too long,
      // out of energy, or stuck; the momentum goes with the body
      const A = p.attach, a0 = A.list[0];
      const reach = reachPoint(a0, p.x, p.y);
      A.x = reach.x; A.y = reach.y;
      const dx = A.x - p.x, dy = A.y - p.y, d = Math.hypot(dx, dy) || 1;
      const still = Math.hypot(p.vx, p.vy) < 6 ? (A.stillT || 0) + dt : 0; A.stillT = still;
      A.t += dt;
      p.gas = Math.max(0, p.gas - C.GAS_HOLD * dt);
      if (A.t > 4.0 || p.gas <= 0 || d < 30 || still > 0.4) release(p);
      else {
        const want = Math.min(860, 500 + d * 2.4);
        const k = 1 - Math.exp(-dt * 11);
        p.vx += ((dx / d) * want - p.vx) * k; p.vy += ((dy / d) * want - p.vy) * k;
        p.x += p.vx * dt; p.y += p.vy * dt;
        pushOut(p, C.PLAYER_R, solids);
      }
      p.x = clamp(p.x, 20, W - 20); p.y = clamp(p.y, 20, H - 20);
      return;
    }
    if (p.glide > 0) {
      p.glide -= dt;
      const f = Math.exp(-dt * 0.9);
      p.vx *= f; p.vy *= f;
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.x = clamp(p.x, 20, W - 20); p.y = clamp(p.y, 20, H - 20);
      pushOut(p, C.PLAYER_R, solids);
      return;
    }
    // walking: slow to get going, slides a little when the stick is let go
    const mx = p.mx || 0, my = p.my || 0;
    const hasInput = Math.abs(mx) + Math.abs(my) > 0.05;
    const kv = 1 - Math.exp(-dt * (hasInput ? 6.5 : 4.2));
    p.vx += (mx * C.PLAYER_SPEED - p.vx) * kv; p.vy += (my * C.PLAYER_SPEED - p.vy) * kv;
    p.x += p.vx * dt; p.y += p.vy * dt;
    p.x = clamp(p.x, 20, W - 20); p.y = clamp(p.y, 20, H - 20);
    pushOut(p, C.PLAYER_R, solids);
    if (mx) p.face = mx > 0 ? 1 : -1;
  }

  // the hook: the claw flies at the anchor closest to the line the player aimed along
  function hookShot(p, aim, anchors) {
    if (p.dead || p.attach || p.proj || p.hookCd > 0) return false;
    if (p.gas < C.GAS_FIRE) return false;
    p.gas -= C.GAS_FIRE; p.hookCd = 0.3;
    let best = null, bs = Infinity;
    for (const a of anchors) {
      const dx = a.x - p.x, dy = a.y - p.y, d = Math.hypot(dx, dy);
      if (d > C.HOOK_RANGE || d < 30) continue;
      const off = angDiff(Math.atan2(dy, dx), aim);
      if (off > C.HOOK_CONE) continue;
      const score = off + d * 0.00002;
      if (score < bs) { bs = score; best = a; }
    }
    const dir = best ? Math.atan2(best.y - p.y, best.x - p.x) : aim;
    p.proj = { x: p.x, y: p.y, vx: Math.cos(dir), vy: Math.sin(dir), travel: 0, target: best };
    return true;
  }

  // the swing button: on a rope it lets go; on a hook it starts the swing; otherwise the next hook swings
  function trySwing(p) {
    if (p.dead) return;
    if (p.attach && p.attach.rope) { release(p); return; }
    if (p.attach) { ropeStart(p, p.attach.list[p.attach.list.length - 1], p.attach.t); return; }
    p.swQ = 1.2;
  }

  // the boost (X): on a hook or gliding a push along the flight; on the ground a leap
  function tryBoost(p, mx, my) {
    if (p.dead || (p.boostCD || 0) > 0) return;
    if (p.attach || p.glide > 0) {
      if (p.gas < 40) return;
      p.gas -= 40; p.boostCD = 0.35;
      const sp = Math.hypot(p.vx, p.vy) || 1;
      p.vx += (p.vx / sp) * 420; p.vy += (p.vy / sp) * 420;
    } else {
      if (p.gas < 30) return;
      p.gas -= 30; p.boostCD = C.BOOST_CD;
      let ux = mx || 0, uy = my || 0; const m = Math.hypot(ux, uy);
      if (m < 0.2) { ux = p.face >= 0 ? 1 : -1; uy = 0; } else { ux /= m; uy /= m; }
      p.vx = ux * 560; p.vy = uy * 560;
      if (Math.abs(ux) > 0.3) p.face = ux >= 0 ? 1 : -1;
    }
  }

  const API = { C, clamp, angDiff, reachPoint, pushOut, release, ropeStart, ropeStep, clawStep, stepPlayer, hookShot, trySwing, tryBoost };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else root.PlayerPhysics = API;
})(typeof window !== 'undefined' ? window : globalThis);

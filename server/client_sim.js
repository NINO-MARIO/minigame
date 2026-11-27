// a simulated player: plays one recorded run in the real game code with the arena seed it was given
const { loadGame } = require('./replay.js');
function playRun(htmlPath, seed, steps, rnd) {
  const Z = loadGame(htmlPath); const G = Z.state;
  Z.setSeed(seed); Z.startGame();
  let mx = 0, my = 0, aim = 0;
  for (let i = 0; i < steps && G.mode === 'play'; i++) {
    if (i % 25 === 0) { mx = rnd() * 2 - 1; my = rnd() * 2 - 1; aim = rnd() * 6.28; }
    Z.input.override = { mx, my, aim, attack: rnd() < 0.2, hook: rnd() < 0.15, aimDist: 240 };
    G.attackLatch = rnd() < 0.05; G.hookDownLatch = rnd() < 0.04 ? 1 : 0; G.hookUpLatch = rnd() < 0.04 ? 1 : 0;
    Z.updateStep();
  }
  return { rec: G.rec, claim: { score: G.score, wave: G.wave, kills: G.kills } };
}
// the same packing as the game's packEv (the server's codec reads it back)
function packRun(ev) {
  let last = 0; const out = [];
  for (const [n, f] of ev) {
    const flags = (f.attack ? 1 : 0) | (f.hook ? 2 : 0) | (f.a ? 4 : 0) | (f.b ? 8 : 0) | (f.s ? 16 : 0) | (f.m ? 32 : 0);
    out.push([n - last, Math.round(f.mx * 64), Math.round(f.my * 64), f.aim === null || f.aim === undefined ? null : Math.round(f.aim * 1000),
      f.aimDist === null || f.aimDist === undefined ? null : Math.round(f.aimDist * 10), flags, f.hd | 0, f.hu | 0]);
    last = n;
  }
  return out;
}
module.exports = { playRun, packRun };

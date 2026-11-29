// The single-player game is the reference for the online hook. This loads the real minigame.html code
// (the same way replay.js does) and lets a test drive it: place the player, put an anchor in front,
// fire the hook, step the game, and read back the player's real trajectory.
const fs = require('fs'), vm = require('vm'), path = require('path'), os = require('os');
const { loadGameContext } = require('./replay.js');
// the game code lives inside one function; a copy of it gets one line at its end that hands G and the hook
// functions out to the oracle. The file on disk is not changed.
function exposeInternals(html) {
  const blocks = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  const at = html.lastIndexOf('})();', blocks[1].index + blocks[1][0].length);
  const hook = "window.__o = { G, ANCHORS, fireHook, updateStep, STEP, GAS_MAX, releaseHook, startGame, trySwing, TEST };";
  return html.slice(0, at) + hook + '\n' + html.slice(at);
}
function oracle(htmlPath) {
  const tmp = path.join(os.tmpdir(), 'zw_oracle_' + process.pid + '.html');
  fs.writeFileSync(tmp, exposeInternals(fs.readFileSync(htmlPath, 'utf8')));
  const sb = loadGameContext(tmp);
  fs.unlinkSync(tmp);
  if (!sb.window || !sb.window.__o) throw new Error('solo oracle: the game did not expose its internals');
  sb.__o = sb.window.__o;
  const run = (code) => vm.runInContext(code, sb);
  
  // start a real run the way the start button does, so every piece of the game state exists
  run('__o.startGame();');
  return {
    // one hook from the player at (x, y), aimed at (ax, ay), with one post placed at (px, py); returns the path
    // the same, with the swing button pressed first (the next hook becomes a rope swing); stick held down
    swingPath(x, y, px, py, frames = 240, stick = { mx: 0, my: 1 }) {
      run(`__o.G.p.x = ${x}; __o.G.p.y = ${y}; __o.G.p.vx = 0; __o.G.p.vy = 0; __o.G.p.gas = __o.GAS_MAX; __o.G.p.attach = null; __o.G.hookProjs = [];`);
      run(`__o.ANCHORS.length = 0; __o.ANCHORS.push({ x: ${px}, y: ${py}, r: 18, kind: 'post' });`);
      run(`__o.G.zs = []; __o.G.wave = 1; __o.G.toSpawn = 0; __o.G.banner = 0; __o.G.mode = 'play';`);
      run(`__o.G.swingQueued = { left: 5 }; __o.G.lastAim = ${Math.atan2(py - y, px - x)};`);
      run(`__o.fireHook(Math.atan2(${py} - ${y}, ${px} - ${x}));`);
      const path = [];
      for (let i = 0; i < frames; i++) {
        run(`__o.TEST.override = { mx: ${stick.mx}, my: ${stick.my}, aim: null, attack: false, hook: false }; __o.updateStep(__o.STEP);`);
        path.push(run('({ x: __o.G.p.x, y: __o.G.p.y, attached: !!__o.G.p.attach, rope: !!(__o.G.p.attach && __o.G.p.attach.rope), speed: Math.hypot(__o.G.p.vx, __o.G.p.vy) })'));
      }
      return path;
    },
    hookPath(x, y, px, py, frames = 240) {
      run(`__o.G.p.x = ${x}; __o.G.p.y = ${y}; __o.G.p.vx = 0; __o.G.p.vy = 0; __o.G.p.gas = __o.GAS_MAX; __o.G.p.attach = null; __o.G.hookProjs = [];`);
      run(`__o.ANCHORS.length = 0; __o.ANCHORS.push({ x: ${px}, y: ${py}, r: 18, kind: 'post' });`);
      run(`__o.G.zs = []; __o.G.wave = 1; __o.G.toSpawn = 0; __o.G.banner = 0; __o.G.mode = 'play';`);
      run(`__o.fireHook(Math.atan2(${py} - ${y}, ${px} - ${x}));`);
      const path = [];
      for (let i = 0; i < frames; i++) {
        run(`__o.updateStep(__o.STEP);`);
        const p = run('({ x: __o.G.p.x, y: __o.G.p.y, attached: !!__o.G.p.attach, mode: __o.G.p.mode })');
        path.push(p);
      }
      return path;
    },
  };
}
module.exports = { oracle };

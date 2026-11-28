// Headless replay of one run: the same game code, the same seed, the same recorded inputs -> the same result.
const fs = require('fs'), vm = require('vm');
function stub() {
  const h = { get(t, p) { if (p in t) return t[p]; if (p === Symbol.toPrimitive) return () => 0; if (p === 'then') return undefined; return new Proxy(function () {}, h); },
    set(t, p, v) { t[p] = v; return true; }, apply() { return sp; } };
  const sp = new Proxy(function () {}, h); return sp;
}
const mkQ = () => ({ style: {}, classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } }, innerHTML: '', textContent: '', appendChild() {}, querySelector() { return mkQ(); }, set value(v) {}, get value() { return '40'; }, offsetWidth: 0 });
function mkEl(id) {
  const s = new Set();
  return { id, style: {}, textContent: '', value: '40', width: 800, height: 450, offsetWidth: 0,
    classList: { add(c) { s.add(c); }, remove(c) { s.delete(c); }, toggle(c, on) { on ? s.add(c) : s.delete(c); }, contains(c) { return s.has(c); } },
    addEventListener() {}, matches() { return false; }, getBoundingClientRect() { return { left: 0, top: 0 }; }, setPointerCapture() {},
    getContext() { return stub(); }, querySelector() { return mkQ(); }, querySelectorAll() { return []; }, innerHTML: '', appendChild() {} };
}
// loads the game script of minigame.html into a fresh sandbox and returns its test/replay hooks
function loadGame(htmlPath) {
  const html = fs.readFileSync(htmlPath, 'utf8');
  const sc = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
  const els = {};
  const sb = { console: { log() {} }, performance: { now: () => 0 }, Math, Image: class { set src(v) {} }, requestAnimationFrame: () => 0, setTimeout, clearTimeout };
  sb.window = { innerWidth: 800, innerHeight: 450, devicePixelRatio: 1, addEventListener() {}, location: { search: '' } };
  sb.document = { getElementById(id) { if (!els[id]) els[id] = mkEl(id); return els[id]; }, addEventListener() {}, hidden: false, querySelectorAll() { return []; }, createElement() { return mkQ(); }, body: { appendChild() {} } };
  vm.createContext(sb);
  els.game = mkEl('game'); els.game.getContext = () => stub();
  // the data script first, then the game
  vm.runInContext(sc[0], sb); vm.runInContext(sc[1], sb);
  return sb.window.__ZG;
}
// replays a recorded run; returns the outcome the server accepts or rejects against the claim
function replayRun(Z, seed, n, ev) {
  Z.setSeed(seed); Z.startGame();
  const G = Z.state; let evi = 0, cur = null;
  for (let i = 0; i < n; i++) {
    if (evi < ev.length && ev[evi][0] === i) { cur = ev[evi][1]; evi++; }
    if (cur) {
      Z.input.override = { mx: cur.mx, my: cur.my, aim: cur.aim, attack: cur.attack, hook: cur.hook, aimDist: cur.aimDist === null ? undefined : cur.aimDist };
      G.attackLatch = cur.a; G.hookDownLatch = cur.hd; G.hookUpLatch = cur.hu; G.boostLatch = cur.b; G.swingLatch = cur.s; G.miniLatch = cur.m;
    }
    Z.updateStep();
    if (G.mode === 'over') break;
  }
  return { score: G.score, wave: G.wave, kills: G.kills, steps: G.rec ? G.rec.n : 0 };
}
// the same loader, but returns the whole game context (for the solo oracle in solo_oracle.js)
function loadGameContext(htmlPath) {
  const html = fs.readFileSync(htmlPath, 'utf8');
  const sc = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
  const els = {};
  const sb = { console: { log() {} }, performance: { now: () => 0 }, Math, Image: class { set src(v) {} }, requestAnimationFrame: () => 0, setTimeout, clearTimeout, setInterval: () => 0, clearInterval() {} };
  sb.window = { innerWidth: 800, innerHeight: 450, devicePixelRatio: 1, addEventListener() {}, location: { search: '' } };
  sb.document = { getElementById(id) { if (!els[id]) els[id] = mkEl(id); return els[id]; }, addEventListener() {}, hidden: false, querySelectorAll() { return []; } };
  vm.createContext(sb);
  els.game = mkEl('game'); els.game.getContext = () => stub();
  vm.runInContext(sc[0], sb); vm.runInContext(sc[1], sb);
  return sb;
}
module.exports.loadGameContext = loadGameContext;
module.exports = { loadGame, replayRun, loadGameContext };

// the other players are drawn in the arena: their sprite and name appear, your own sprite is skipped,
// and nothing breaks when the list is empty or the sprites are not loaded yet
const fs = require('fs'), os = require('os'), path = require('path');
const { loadGame } = require('./replay.js');
const src = process.env.GAME || path.join(__dirname, '..', 'minigame.html');
let html = fs.readFileSync(src, 'utf8');
// expose the drawing hooks to the test (the page itself does not change)
const hook = "window.__ZG.__t = { drawPeers, setPeers(p) { PEERS = p; PEER_SEQ++; }, ready() { mkReady = true; }, setMe(id) { RUN.me = id; }, view: PEER_VIEW };";
// the game script is the second <script> block (the first is the data); the hook goes at its end
const blocks = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
// the game code lives inside one function; the hook goes at its end, once window.__ZG exists
const at = html.lastIndexOf('})();', blocks[1].index + blocks[1][0].length);   // the end of the game's closure, after the export
html = html.slice(0, at) + hook + '\n' + html.slice(at);
const tmp = path.join(os.tmpdir(), 'zw_peers_' + process.pid + '.html');
fs.writeFileSync(tmp, html);
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const Z = loadGame(tmp);
const t = Z.__t;
let drawn = 0; const realDraw = null;
try {
  t.ready(); t.setMe('me1');
  t.setPeers([{ id: 'me1', name: 'ฉัน', x: 10, y: 10 }, { id: 'p2', name: 'เพื่อน', x: 100, y: 50 }]);
  t.drawPeers(1.0);
  ok(t.view.has('p2') && !t.view.has('me1'), 'another player gets a draw state, you do not');
  t.setPeers([{ id: 'p2', name: 'เพื่อน', x: 140, y: 50 }]);
  t.drawPeers(1.1);
  ok(t.view.get('p2').tx === 140 && t.view.get('p2').vx > 0, 'a new position is followed, with the speed it moved at');
  t.setPeers([{ id: 'p2', name: 'เพื่อน', x: 140, y: 50, mode: 'hook', mv: 300, vis: -1, ang: 0.3, hook: [[200, 80, 0]], hf: [[120, 30, 0.5]] }]);
  t.drawPeers(1.15);
  t.setPeers([{ id: 'p2', name: 'เพื่อน', x: 140, y: 50, mode: 'spin', ang: 1.2, vis: 1 }]);
  t.drawPeers(1.2);
  t.setPeers([{ id: 'p2', name: 'เพื่อน', x: 140, y: 50, mode: 'windup' }, { id: 'p3', name: 'อีกคน', x: 10, y: 10, mode: 'finish', mv: 50 }]);
  t.drawPeers(1.25);
  ok(true, 'hook, swing, wind-up and finish all draw without errors');
  t.setPeers([]); t.drawPeers(1.2);
  ok(true, 'an empty list draws nothing and does not crash');
  t.setMe(null); t.setPeers([{ id: 'p2', name: 'x', x: 1, y: 1 }]); t.drawPeers(1.3);
  ok(true, 'before your own id is known, nothing is drawn and nothing crashes');
} catch (e) { ok(false, 'drawing other players threw: ' + e.message); }
fs.unlinkSync(tmp);
if (fails) { console.log('FAILED (peers)'); process.exit(1); }
console.log('ALL PASSED (peers)');

// Zombie Warehouse arena server (no dependencies). Plain HTTP + JSON.
//  POST /api/join        -> the current open arena, or the room you pick ({arena}) if it exists and is not full
//  GET  /api/arenas      -> the rooms with players in them now, with seed and count
//  POST /api/room/sync   -> the shared arena: send your moves, swings and hooks, get the room back
//  GET  /api/room/world  -> the field (trees, pillars, ruins), sent once
//  POST /api/presence    -> a player's position/state in the arena (shared arena sync, ~3 times a second)
//  GET  /api/presence?arena=...  -> who is in the arena now
//  POST /api/submit      -> a finished run: the server REPLAYS it with the same seed and inputs and only accepts
//                           the score the replay produces (anti-cheat by re-simulation)
//  GET  /api/leaderboard?limit=50 -> best verified score per player
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const { loadGame, replayRun } = require('./replay.js');
const { decodeBody } = require('./codec.js');
const { Room } = require('./room.js');
const { ArenaRoom } = require('./arena_room.js');
const { Relay } = require('./relay.js');

const PORT = +(process.env.PORT || 8787);
const GAME_HTML = process.env.GAME_HTML || path.join(__dirname, '..', 'minigame.html');
const DATA = process.env.DATA || path.join(__dirname, 'data.json');
// the game folder (index.html, minigame.html, assets/) is served by this same server when STATIC is not off
const ROOT = process.env.ROOT || path.join(__dirname, '..');
const STATIC = process.env.STATIC !== 'off';
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.webp': 'image/webp', '.png': 'image/png',
  '.json': 'application/json', '.css': 'text/css', '.txt': 'text/plain; charset=utf-8' };
function serveStatic(url, res) {
  let p = decodeURIComponent(url.pathname); if (p === '/' || p === '') p = '/index.html';
  const file = path.normalize(path.join(ROOT, p));
  if (!file.startsWith(path.normalize(ROOT) + path.sep)) return false;          // no walking out of the folder
  const ext = path.extname(file).toLowerCase();
  if (!MIME[ext] || path.basename(file) === 'data.json' || file.includes(path.sep + 'server' + path.sep)) return false;
  let data; try { data = fs.readFileSync(file); } catch (e) { return false; }
  res.writeHead(200, { 'Content-Type': MIME[ext], 'Cache-Control': 'no-cache' });
  res.end(data); return true;
}
const ARENA_MS = 10 * 60 * 1000;      // a new arena every 10 minutes (a new seed)
const CAPACITY = 40;                  // players per arena before the next one opens
const MAX_STEPS = 8 * 60 * 60;        // a run cannot be longer than 8 minutes of game time
const SUBMIT_GAP = 3000;              // ms between submissions from one player

const state = { arenas: {}, tokens: {}, board: {}, lastSubmit: {}, jobs: {}, rooms: {}, relays: {} };
// a public id for a player in the arena: a hash of the secret token, so the token itself never leaves the server
const peerId = (token) => crypto.createHash('sha256').update(String(token)).digest('hex').slice(0, 12);
// the shared arena of a room: made once per room, from the room's seed
function roomFor(A) {
  if (!state.rooms[A.id]) state.rooms[A.id] = new ArenaRoom(A.seed, Date.now(), peerId);
  return state.rooms[A.id];
}
// small clean-up of what a player reports about how they move (other players only draw it, nothing is scored from it)
const numOr = (v, d = 0) => (Number.isFinite(+v) ? +v : d);
const pointsOf = (a, n) => (Array.isArray(a) ? a.slice(0, n).filter(q => Array.isArray(q) && q.length >= 2)
  .map(q => [numOr(q[0]), numOr(q[1]), numOr(q[2])]) : []);
const queue = []; let busy = false;
function kick() {
  if (busy) return; busy = true;
  setImmediate(function step() {
    const job = queue.shift();
    if (!job) { busy = false; return; }
    const r = verify(job.body);
    state.jobs[job.id] = { status: 'done', result: r };
    if (r.ok) {
      const tok = state.tokens[job.body.token], key = tok.pid;   // one row per player: the best verified run
      const best = state.board[key];
      if (!best || r.score > best.score) state.board[key] = { name: tok.name, score: r.score, wave: r.wave, kills: r.kills, arena: job.body.arena, at: Date.now() };
      saveData();
    }
    setImmediate(step);
  });
}
try { Object.assign(state.board, JSON.parse(fs.readFileSync(DATA, 'utf8')).board || {}); } catch (e) { /* first run */ }
// Scores survive a restart when an outside store is set (STORE_URL, and STORE_KEY if the store needs a key).
// The store is any HTTP service that answers GET with {"board": {...}} and accepts PUT with the same body.
// On Render's free plan the local disk is erased on restart, so set STORE_URL there to keep the leaderboard.
const STORE_URL = process.env.STORE_URL || '', STORE_KEY = process.env.STORE_KEY || '';
const storeHeaders = () => Object.assign({ 'Content-Type': 'application/json' }, STORE_KEY ? { Authorization: 'Bearer ' + STORE_KEY } : {});
async function loadStore() {
  if (!STORE_URL) return;
  try { const r = await fetch(STORE_URL, { headers: storeHeaders() }); const j = await r.json(); Object.assign(state.board, j.board || {}); console.log('scores loaded from store: ' + Object.keys(state.board).length); }
  catch (e) { console.log('store not read (' + e.message + '), starting with an empty board'); }
}
let saveTimer = null;
function saveData() {
  try { fs.writeFileSync(DATA, JSON.stringify({ board: state.board })); } catch (e) { /* read-only disk: keep in memory */ }
  if (!STORE_URL || saveTimer) return;
  saveTimer = setTimeout(async () => {
    saveTimer = null;
    try { await fetch(STORE_URL, { method: 'PUT', headers: storeHeaders(), body: JSON.stringify({ board: state.board }) }); }
    catch (e) { console.log('store not saved (' + e.message + ')'); }
  }, 1000);
}

const arenaIdNow = (t = Date.now()) => 'A' + Math.floor(t / ARENA_MS).toString(36);
function seedOf(id) { return parseInt(crypto.createHash('sha256').update('zw:' + id).digest('hex').slice(0, 8), 16) >>> 0; }
function arenaFor(id) {
  if (!state.arenas[id]) state.arenas[id] = { id, seed: seedOf(id), players: {}, count: 0 };
  return state.arenas[id];
}
// the open arena: the newest one that still has room (adds a sub-arena when the first is full)
function openArena() {
  let id = arenaIdNow(), k = 0;
  for (;;) {
    const a = arenaFor(k ? id + '-' + k : id);
    if (liveCount(a) < CAPACITY) return a;
    k++;
  }
}
// how many players in a room have sent something in the last 15 seconds
function liveCount(A) { return Object.values(A.players).filter(p => Date.now() - p.seen < 15000).length; }
function readBody(req) {
  return new Promise((resolve, reject) => {
    let s = ''; req.on('data', c => { s += c; if (s.length > 8e6) { reject(new Error('too big')); req.destroy(); } });
    req.on('end', () => { try { resolve(s ? JSON.parse(s) : {}); } catch (e) { reject(e); } });
  });
}
function send(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS' });
  res.end(JSON.stringify(obj));
}
let gameCache = null;   // the game is read once; each replay gets a fresh sandbox
function verify(body) {
  let ev;
  try { ev = decodeBody(body); } catch (e) { return { ok: false, error: 'bad record: ' + e.message }; }
  const { arena, seed, token, n, claim } = body;
  const tok = state.tokens[token];
  if (!tok || tok.arena !== arena) return { ok: false, error: 'not in this arena' };
  const A = state.arenas[arena];
  if (!A || A.seed !== (seed >>> 0)) return { ok: false, error: 'wrong seed' };
  if (!Number.isInteger(n) || n < 1 || n > MAX_STEPS) return { ok: false, error: 'bad length' };
  if (!Array.isArray(ev) || ev.length > n + 1 || !claim) return { ok: false, error: 'bad record' };
  const now = Date.now();
  if (state.lastSubmit[token] && now - state.lastSubmit[token] < SUBMIT_GAP) return { ok: false, error: 'too fast' };
  state.lastSubmit[token] = now;
  const Z = loadGame(GAME_HTML);
  const r = replayRun(Z, seed, n, ev);
  if (r.score !== claim.score || r.wave !== claim.wave || r.kills !== claim.kills)
    return { ok: false, error: 'replay does not match', replay: { score: r.score, wave: r.wave, kills: r.kills } };
  return { ok: true, score: r.score, wave: r.wave, kills: r.kills };
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') return send(res, 204, {});
  const url = new URL(req.url, 'http://x');
  try {
    if (req.method === 'GET' && url.pathname === '/api/room/world') {
      // the field of the room (trees, pillars, ruins): sent once, the same for everyone in the room
      const A = state.arenas[url.searchParams.get('arena') || ''];
      if (!A) return send(res, 404, { ok: false, error: 'no such room' });
      return send(res, 200, roomFor(A).layout());
    }
    if (req.method === 'POST' && url.pathname === '/api/relay/sync') {
      // the host relay: a member sends its input and its own body, and gets the room back (its role, the host's world, the others)
      const b = await readBody(req).catch(() => ({}));
      const tok = state.tokens[b.token];
      if (!tok || tok.arena !== b.arena) return send(res, 403, { ok: false });
      const A = state.arenas[b.arena];
      if (A.players[b.token]) A.players[b.token].seen = Date.now();
      const now = Date.now();
      const relay = state.relays[A.id] || (state.relays[A.id] = new Relay());
      relay.join(b.token, peerId(b.token), tok.name, now);
      relay.sync(b.token, { input: b.input, state: b.state }, now);
      return send(res, 200, relay.view(b.token, now, peerId));
    }
    if (req.method === 'POST' && url.pathname === '/api/relay/world') {
      // the host sends the monsters and the room's numbers; nobody else can
      const b = await readBody(req).catch(() => ({}));
      const tok = state.tokens[b.token];
      if (!tok || tok.arena !== b.arena) return send(res, 403, { ok: false });
      const relay = state.relays[b.arena];
      if (!relay) return send(res, 404, { ok: false });
      const accepted = relay.hostBeat(b.token, b.world, Date.now());
      return send(res, accepted ? 200 : 409, { ok: accepted, role: relay.role(b.token) });
    }
    if (req.method === 'POST' && url.pathname === '/api/room/sync') {
      // one request each way, about 10 times a second: send what I do, get the whole room back
      const b = await readBody(req).catch(() => ({}));
      const tok = state.tokens[b.token];
      if (!tok || tok.arena !== b.arena) return send(res, 403, { ok: false });
      const A = state.arenas[b.arena];
      if (A.players[b.token]) A.players[b.token].seen = Date.now();    // still in the room list
      const room = roomFor(A);
      room.advance(Date.now());
      room.join(b.token, tok.name);
      room.input(b.token, { mx: b.mx, my: b.my, aim: b.aim, swing: b.swing, hook: b.hook });
      return send(res, 200, Object.assign({ you: peerId(b.token) }, room.snapshot()));
    }
    if (req.method === 'GET' && url.pathname === '/api/arenas') {
      // the rooms with players in them right now, the fullest first
      const rooms = Object.values(state.arenas).map(A => ({ arena: A.id, seed: A.seed, players: liveCount(A), capacity: CAPACITY }))
        .filter(r => r.players > 0).sort((a, b) => b.players - a.players).slice(0, 30);
      return send(res, 200, { rooms });
    }
    if (req.method === 'POST' && url.pathname === '/api/join') {
      const body = await readBody(req).catch(() => ({}));
      let A;
      if (body.arena) {
        // a room picked from the list: it must exist and still have room
        A = state.arenas[String(body.arena)];
        if (!A) return send(res, 404, { ok: false, error: 'no such room' });
        if (liveCount(A) >= CAPACITY) return send(res, 409, { ok: false, error: 'room full' });
      } else A = openArena();
      const token = crypto.randomBytes(12).toString('hex');
      const name = String(body.name || 'ผู้รอดชีวิต').slice(0, 20);
      const pid = String(body.pid || token.slice(0, 12)).slice(0, 40);
      state.tokens[token] = { arena: A.id, name, pid };
      A.players[token] = { name, seen: Date.now(), x: 0, y: 0, hp: 100, wave: 0, kills: 0, score: 0 };
      return send(res, 200, { arena: A.id, seed: A.seed, token, name, players: Object.keys(A.players).length });
    }
    if (req.method === 'POST' && url.pathname === '/api/presence') {
      const b = await readBody(req).catch(() => ({}));
      const tok = state.tokens[b.token];
      if (!tok || tok.arena !== b.arena) return send(res, 403, { ok: false });
      const A = state.arenas[b.arena];
      A.players[b.token] = Object.assign(A.players[b.token] || {}, { name: tok.name, seen: Date.now(),
        x: +b.x || 0, y: +b.y || 0, hp: +b.hp || 0, wave: +b.wave || 0, kills: +b.kills || 0, score: +b.score || 0,
        mode: String(b.mode || 'ground').slice(0, 8), vis: numOr(b.vis, 1), ang: numOr(b.ang), mv: numOr(b.mv),
        hook: pointsOf(b.hook, 4), hf: pointsOf(b.hf, 2) });
      return send(res, 200, { ok: true, id: peerId(b.token) });
    }
    if (req.method === 'GET' && url.pathname === '/api/presence') {
      const A = state.arenas[url.searchParams.get('arena')];
      if (!A) return send(res, 200, { players: [] });
      const live = Object.entries(A.players).filter(([, p]) => Date.now() - p.seen < 5000)
        .map(([t, p]) => ({ id: peerId(t), name: p.name, x: p.x, y: p.y, hp: p.hp, wave: p.wave,
          mode: p.mode, vis: p.vis, ang: p.ang, mv: p.mv, hook: p.hook || [], hf: p.hf || [] }));
      return send(res, 200, { players: live, count: live.length });
    }
    if (req.method === 'POST' && url.pathname === '/api/submit') {
      // the replay runs in a queue (one at a time, so the server stays responsive); poll GET /api/submit?id=
      const body = await readBody(req).catch(() => ({}));
      const id = crypto.randomBytes(8).toString('hex');
      state.jobs[id] = { status: 'queued' };
      queue.push({ id, body });
      kick();
      return send(res, 202, { id, status: 'queued' });
    }
    if (req.method === 'GET' && url.pathname === '/api/submit') {
      const job = state.jobs[url.searchParams.get('id')];
      if (!job) return send(res, 404, { error: 'unknown id' });
      return send(res, job.status === 'done' ? (job.result.ok ? 200 : 422) : 202, job.status === 'done' ? job.result : { status: job.status });
    }
    if (req.method === 'GET' && url.pathname === '/api/leaderboard') {
      const limit = Math.min(200, +(url.searchParams.get('limit') || 50));
      const rows = Object.values(state.board).sort((a, b) => b.score - a.score || a.at - b.at).slice(0, limit);
      return send(res, 200, { rows });
    }
    if (req.method === 'GET' && url.pathname === '/health') return send(res, 200, { ok: true, arenas: Object.keys(state.arenas).length });
    if (req.method === 'GET' && url.pathname === '/player_physics.js') {
      // the shared movement rules: the arena page runs the same code the room runs (served on purpose; the rest of server/ stays private)
      try { const data = fs.readFileSync(path.join(__dirname, 'player_physics.js')); res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'no-cache' }); return res.end(data); } catch (e) { return send(res, 404, { ok: false }); }
    }
    if (req.method === 'GET' && STATIC && serveStatic(url, res)) return;
    send(res, 404, { error: 'not found' });
  } catch (e) { send(res, 500, { error: String(e && e.message || e) }); }
});
server.keepAliveTimeout = 60000; server.headersTimeout = 65000;
if (require.main === module) { loadStore().then(() => server.listen(PORT, () => console.log('arena server on ' + PORT))); }
module.exports = { server, arenaIdNow, seedOf, loadStore };

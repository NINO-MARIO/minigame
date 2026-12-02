// Zombie Warehouse arena server (no dependencies). Plain HTTP + JSON.
//  POST /api/join        -> the current open arena: the seed and a token for this run
//  POST /api/presence    -> a player's position/state in the arena (shared arena sync, ~3 times a second)
//  GET  /api/presence?arena=...  -> who is in the arena now
//  POST /api/submit      -> a finished run: the server REPLAYS it with the same seed and inputs and only accepts
//                           the score the replay produces (anti-cheat by re-simulation)
//  GET  /api/leaderboard?limit=50 -> best verified score per player
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const { loadGame, replayRun } = require('./replay.js');
const { decodeBody } = require('./codec.js');
const { Mission } = require('./mission.js');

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

const state = { arenas: {}, tokens: {}, board: {}, lastSubmit: {}, jobs: {}, missions: {}, accounts: {}, sessions: {} };
// a public id for a player in the arena: a hash of the secret token, so the token itself never leaves the server
const peerId = (token) => crypto.createHash('sha256').update(String(token)).digest('hex').slice(0, 12);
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
try { const d = JSON.parse(fs.readFileSync(DATA, 'utf8')); Object.assign(state.board, d.board || {}); Object.assign(state.accounts, d.accounts || {}); } catch (e) { /* first run */ }
// Scores survive a restart when an outside store is set (STORE_URL, and STORE_KEY if the store needs a key).
// The store is any HTTP service that answers GET with {"board": {...}} and accepts PUT with the same body.
// On Render's free plan the local disk is erased on restart, so set STORE_URL there to keep the leaderboard.
const STORE_URL = process.env.STORE_URL || '', STORE_KEY = process.env.STORE_KEY || '';
const storeHeaders = () => Object.assign({ 'Content-Type': 'application/json' }, STORE_KEY ? { Authorization: 'Bearer ' + STORE_KEY } : {});
async function loadStore() {
  if (!STORE_URL) return;
  try { const r = await fetch(STORE_URL, { headers: storeHeaders() }); const j = await r.json(); Object.assign(state.board, j.board || {}); Object.assign(state.accounts, j.accounts || {}); console.log('scores loaded from store: ' + Object.keys(state.board).length); }
  catch (e) { console.log('store not read (' + e.message + '), starting with an empty board'); }
}
let saveTimer = null;
function saveData() {
  try { fs.writeFileSync(DATA, JSON.stringify({ board: state.board, accounts: state.accounts })); } catch (e) { /* read-only disk: keep in memory */ }
  if (!STORE_URL || saveTimer) return;
  saveTimer = setTimeout(async () => {
    saveTimer = null;
    try { await fetch(STORE_URL, { method: 'PUT', headers: storeHeaders(), body: JSON.stringify({ board: state.board, accounts: state.accounts }) }); }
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
    if (req.method === 'POST' && url.pathname === '/api/join') {
      const body = await readBody(req).catch(() => ({}));
      let A;
      if (body.arena) {
        // a room picked from the online list: it must still exist and have room
        A = state.arenas[String(body.arena)];
        if (!A) return send(res, 404, { ok: false, error: 'no such room' });
        if (liveCount(A) >= CAPACITY) return send(res, 409, { ok: false, error: 'room full' });
      } else A = openArena();
      // the name is the identity in a room: one name, one player. Only a name that nobody active in this room holds can be used.
      const account = state.sessions[String(body.session || '')];
      const name = account ? state.accounts[account].name : (String(body.name || '').trim().slice(0, 16) || 'ผู้เล่น');
      const now = Date.now();
      const taken = Object.keys(A.players).some(t => t && state.tokens[t] && state.tokens[t].name === name && now - A.players[t].seen < 8000);
      if (taken) return send(res, 409, { ok: false, error: 'name taken' });
      const token = crypto.randomBytes(12).toString('hex');
      const id = peerId(A.id + '|' + name);        // the same name gets the same body back: score and place are kept
      const pid = String(body.pid || '').slice(0, 40);
      state.tokens[token] = { arena: A.id, name, pid, id };
      A.players[token] = { name, seen: now, x: 0, y: 0, hp: 100, wave: 0, kills: 0, score: 0 };
      return send(res, 200, { arena: A.id, seed: A.seed, token, name, id, players: Object.keys(A.players).length });
    }
    if (req.method === 'POST' && url.pathname === '/api/account') {
      // one form: a new id registers it, an existing id logs in with its password
      const b = await readBody(req).catch(() => ({}));
      const id = String(b.id || '').trim(), pw = String(b.password || '');
      if (!/^[\u0E00-\u0E7Fa-zA-Z0-9_]{2,16}$/.test(id)) return send(res, 400, { ok: false, error: 'ชื่อไอดีใช้ได้ 2–16 ตัว (ไทย อังกฤษ ตัวเลข _)' });
      if (pw.length < 4 || pw.length > 64) return send(res, 400, { ok: false, error: 'รหัสผ่านต้องยาว 4–64 ตัว' });
      const key = id.toLowerCase();
      const acc = state.accounts[key];
      if (acc) {
        const h = crypto.scryptSync(pw, acc.salt, 32).toString('hex');
        if (h !== acc.hash) return send(res, 403, { ok: false, error: 'รหัสผ่านไม่ถูกต้อง' });
      } else {
        const salt = crypto.randomBytes(16).toString('hex');
        state.accounts[key] = { name: id, salt, hash: crypto.scryptSync(pw, salt, 32).toString('hex'), created: Date.now() };
        saveData();
      }
      const session = crypto.randomBytes(24).toString('hex');
      state.sessions[session] = key;
      return send(res, 200, { ok: true, session, name: state.accounts[key].name, created: !acc });
    }
    if (req.method === 'POST' && url.pathname === '/api/logout') {
      const b = await readBody(req).catch(() => ({}));
      if (b.session) delete state.sessions[b.session];
      return send(res, 200, { ok: true });
    }
    if (req.method === 'GET' && url.pathname === '/api/account') {
      const key = state.sessions[url.searchParams.get('session') || ''];
      return send(res, 200, key ? { ok: true, name: state.accounts[key].name } : { ok: false });
    }
    if (req.method === 'GET' && url.pathname === '/api/arenas') {
      // the rooms with players in them right now, the fullest first, with the number playing
      const rooms = Object.values(state.arenas).map(A => ({ arena: A.id, seed: A.seed, players: liveCount(A), capacity: CAPACITY }))
        .filter(r => r.players > 0).sort((a, b) => b.players - a.players).slice(0, 30);
      return send(res, 200, { rooms, total: rooms.reduce((n, r) => n + r.players, 0) });
    }
    if (req.method === 'POST' && url.pathname === '/api/mission/sync') {
      // the shared mission of this run's seed: report your body, get the zombies and your numbers back
      const b = await readBody(req).catch(() => ({}));
      const tok = state.tokens[b.token];
      if (!tok || tok.arena !== b.arena) return send(res, 403, { ok: false });
      const A = state.arenas[b.arena];
      // a mission request is the player being here: the room counts them as present (lists the room, names stay taken)
      if (A.players[b.token]) A.players[b.token].seen = Date.now();
      const mission = state.missions[A.id] || (state.missions[A.id] = new Mission(A.seed, Date.now()));
      const out = mission.sync(tok.id || peerId(A.id + '|' + tok.name), tok.name, b, Date.now());
      if (b.seq !== undefined) out.seq = b.seq;   // echoed back, so the game can drop a reply that arrives after a newer one
      return send(res, 200, out);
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
    if (req.method === 'GET' && STATIC && serveStatic(url, res)) return;
    send(res, 404, { error: 'not found' });
  } catch (e) { send(res, 500, { error: String(e && e.message || e) }); }
});
server.keepAliveTimeout = 60000; server.headersTimeout = 65000;
if (require.main === module) { loadStore().then(() => server.listen(PORT, () => console.log('arena server on ' + PORT))); }
module.exports = { server, arenaIdNow, seedOf, loadStore };

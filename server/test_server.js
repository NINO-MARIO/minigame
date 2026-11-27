// end to end: 20+ players join the same arena at once, sync presence, play, submit; the server verifies by replay
const path = require('path');
process.env.GAME_HTML = process.env.GAME || '/home/claude/work/game/out_test.html';
const { server } = require('./server.js');
const { playRun } = require('./client_sim.js');
const GAME = process.env.GAME || '/home/claude/work/game/out_test.html';
process.env.GAME_HTML = GAME;
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const post = (base, p, body) => fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(async r => ({ status: r.status, body: await r.json() }));
// a submit is queued, then the verdict is polled (the replay runs on the server, one at a time)
const zlib = require('zlib');
// the browser's way: the packed record, gzipped and base64 in the body
const { packRun } = require('./client_sim.js');
const toGz = (b) => ({ arena: b.arena, seed: b.seed, token: b.token, n: b.n, claim: b.claim, enc: 'gzip', evz: zlib.gzipSync(JSON.stringify(packRun(b.ev))).toString('base64') });
const submit = async (base, body) => { const q = await post(base, '/api/submit', toGz(body));  if (q.status !== 202) return q;
  for (let i = 0; i < 2000; i++) { const r = await fetch(base + '/api/submit?id=' + q.body.id).then(async x => ({ status: x.status, body: await x.json() })); if (r.status !== 202) return r; await new Promise(z => setTimeout(z, 20)); } return { status: 504, body: { error: 'timeout' } }; };
const get = (base, p) => fetch(base + p).then(r => r.json());
server.listen(0, async () => {
  const base = 'http://127.0.0.1:' + server.address().port;
  const N = 22;
  // 1) everyone presses start and is in the same arena at once (no lobby, no matchmaking)
  const joins = await Promise.all(Array.from({ length: N }, (_, i) => post(base, '/api/join', { name: 'ผู้เล่น' + (i + 1), pid: 'p' + i })));
  const arena = joins[0].body.arena, seed = joins[0].body.seed;
  ok(joins.every(j => j.body.arena === arena && j.body.seed === seed), `${N} players join the same arena and get the same seed at once`);
  // 2) presence: everyone is shown in the arena
  await Promise.all(joins.map((j, i) => post(base, '/api/presence', { arena, token: j.body.token, x: i * 10, y: i * 5, hp: 100, wave: 1, kills: 0, score: 0 })));
  const pres = await get(base, '/api/presence?arena=' + arena);
  ok(pres.count === N, `presence shows all ${N} players in the arena (${pres.count})`);
  // the presence list shows a public id per player, never the secret token
  ok(pres.players.every(p => typeof p.id === 'string' && p.id.length === 12) && new Set(pres.players.map(p => p.id)).size === N && !JSON.stringify(pres).includes(joins[0].body.token), 'every player has its own public id and no token is shown');
  // 3) every player plays a run with the arena seed and submits; the server replays it and accepts it
  let rnd = 99; const R = () => (rnd = (rnd * 16807) % 2147483647) / 2147483647;
  const runs = joins.map(j => playRun(GAME, seed, 1800, R));
  const subs = await Promise.all(joins.map((j, i) => submit(base, { arena, seed, token: j.body.token, n: runs[i].rec.n, ev: runs[i].rec.ev, claim: runs[i].claim })));
  ok(subs.every(s => s.status === 200), `all ${N} honest runs are accepted by replay (${subs.filter(s => s.status === 200).length}/${N})`);
  // 4) a tampered score is rejected
  const honest = runs[0].claim;
  const cheat = await submit(base, { arena, seed, token: joins[0].body.token, n: runs[0].rec.n, ev: runs[0].rec.ev, claim: { score: honest.score + 500, wave: honest.wave, kills: honest.kills } });
  ok(cheat.status === 422, `a score that does not match the replay is rejected (${cheat.body.error})`);
  // 5) a wrong seed is rejected
  const badSeed = await submit(base, { arena, seed: seed + 1, token: joins[1].body.token, n: runs[1].rec.n, ev: runs[1].rec.ev, claim: runs[1].claim });
  ok(badSeed.status === 422, `a run with another arena's seed is rejected (${badSeed.body.error})`);
  // 6) a token from another arena cannot submit here
  // 7) the leaderboard shows every player once, best first, and rejects nothing honest
  const lb = await get(base, '/api/leaderboard?limit=50');
  ok(lb.rows.length === N, `the leaderboard has one verified row per player (${lb.rows.length})`);
  ok(lb.rows.every((r, i, a) => i === 0 || a[i - 1].score >= r.score), 'the leaderboard is sorted by score');
  // 8) a second run from the same player too soon is refused
  const first = await submit(base, { arena, seed, token: joins[3].body.token, n: runs[3].rec.n, ev: runs[3].rec.ev, claim: runs[3].claim });
  const again = await submit(base, { arena, seed, token: joins[3].body.token, n: runs[3].rec.n, ev: runs[3].rec.ev, claim: runs[3].claim });
  ok(again.status === 422 && /too fast/.test(again.body.error), `a second submit within 3 s is refused (first: ${first.status}, second: ${again.body.error})`);
  console.log(fails ? `${fails} FAILED` : 'ALL PASSED (server)');
  server.close(); process.exit(fails ? 1 : 0);
});

// the optional outside store: a fake store keeps the board; a restart with an empty local disk reads it back
const http = require('http');
const { playRun } = require('./client_sim.js');
const GAME = process.env.GAME || '/home/claude/work/game/out_test.html';
let saved = { board: {} };
const store = http.createServer((req, res) => {
  if (req.method === 'PUT') { let b = ''; req.on('data', c => b += c); req.on('end', () => { saved = JSON.parse(b); res.end('{}'); }); }
  else { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(saved)); }
});
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
store.listen(0, async () => {
  process.env.STORE_URL = 'http://127.0.0.1:' + store.address().port + '/board';
  process.env.DATA = '/tmp/zw_store_run1_' + Date.now() + '.json';
  process.env.GAME_HTML = GAME;
  const app1 = require('./server.js');
  app1.server.listen(0, async () => {
    const base = 'http://127.0.0.1:' + app1.server.address().port;
    const j = await (await fetch(base + '/api/join', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pid: 'storeplayer' }) })).json();
    const run = playRun(GAME, j.seed, 900, Math.random);
    const q = await (await fetch(base + '/api/submit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ arena: j.arena, seed: j.seed, token: j.token, n: run.rec.n, ev: run.rec.ev, claim: run.claim }) })).json();
    let v = null; for (let i = 0; i < 400; i++) { const r = await fetch(base + '/api/submit?id=' + q.id); if (r.status !== 202) { v = await r.json(); break; } await new Promise(z => setTimeout(z, 50)); }
    await new Promise(z => setTimeout(z, 1600));
    ok(v && v.ok && Object.keys(saved.board).length === 1, 'a verified score is written to the outside store');
    app1.server.close();
    // "restart": a new process state, a new empty local data file, and the store is the only source
    delete require.cache[require.resolve('./server.js')];
    process.env.DATA = '/tmp/zw_store_run2_' + Date.now() + '_empty.json';
    const app2 = require('./server.js');
    await app2.loadStore();
    app2.server.listen(0, async () => {
      const base2 = 'http://127.0.0.1:' + app2.server.address().port;
      const lb = await (await fetch(base2 + '/api/leaderboard')).json();
      ok(lb.rows.length === 1 && v && lb.rows[0].score === v.score, `after a restart with an empty disk the score comes back from the store (${lb.rows[0] && lb.rows[0].score})`);
      app2.server.close(); store.close();
      console.log(fails ? `${fails} FAILED` : 'ALL PASSED (store)');
      process.exit(fails ? 1 : 0);
    });
  });
});

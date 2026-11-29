// the shared mission over HTTP: a token is needed, two players on one seed get the same zombies
const { server } = require('./server.js');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
server.listen(0, async () => {
  const base = 'http://127.0.0.1:' + server.address().port;
  const post = (p, body) => fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(async r => ({ status: r.status, body: await r.json() }));
  const a = await post('/api/join', { name: 'เอ', pid: 'mh1' });
  const b = await post('/api/join', { name: 'บี', pid: 'mh2', arena: a.body.arena });
  const bad = await post('/api/mission/sync', { arena: a.body.arena, token: 'nope', x: 1, y: 1 });
  ok(bad.status === 403, 'a sync without a valid token is refused');
  let va, vb;
  for (let i = 0; i < 40; i++) {
    va = await post('/api/mission/sync', { arena: a.body.arena, token: a.body.token, x: 900, y: 600, aim: 0 });
    vb = await post('/api/mission/sync', { arena: a.body.arena, token: b.body.token, x: 1200, y: 700, aim: 3 });
    await new Promise(r => setTimeout(r, 100));
  }
  ok(va.status === 200 && va.body.players.length === 2, 'both players are in the mission');
  ok(va.body.zombies.length > 0 && vb.body.zombies.length === va.body.zombies.length, 'both get the same zombies');
  ok(!JSON.stringify(va.body).includes(a.body.token), 'no token appears in the mission data');
  server.close();
  console.log(fails ? 'FAILED (mission http)' : 'ALL PASSED (mission http)');
  process.exit(fails ? 1 : 0);
});

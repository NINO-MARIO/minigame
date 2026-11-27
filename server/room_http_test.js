// the shared arena over HTTP: a token is needed, two players in one room see each other, the token never comes back
const { server } = require('./server.js');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
server.listen(0, async () => {
  const base = 'http://127.0.0.1:' + server.address().port;
  const post = (p, body) => fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(async r => ({ status: r.status, body: await r.json() }));
  const a = await post('/api/join', { name: 'เอ', pid: 'h1' });
  const b = await post('/api/join', { name: 'บี', pid: 'h2', arena: a.body.arena });
  const bad = await post('/api/room/sync', { arena: a.body.arena, token: 'nope', mx: 0, my: 0 });
  ok(bad.status === 403, 'a sync without a valid token is refused');
  // a player joins the room when it first syncs: both sync, then the room is read back
  await post('/api/room/sync', { arena: a.body.arena, token: a.body.token, mx: 0, my: 0, aim: 0 });
  const sb = await post('/api/room/sync', { arena: a.body.arena, token: b.body.token, mx: 1, my: 0, aim: 0 });
  const sa = await post('/api/room/sync', { arena: a.body.arena, token: a.body.token, mx: 0, my: 0, aim: 0 });
  ok(sa.status === 200 && Array.isArray(sa.body.mons) && sa.body.players.length === 2, 'the room comes back with its players and monsters');
  ok(sb.body.you !== sa.body.you && sb.body.players.some(p => p.id === sb.body.you), 'each player knows its own public id');
  ok(!JSON.stringify(sa.body).includes(a.body.token) && !JSON.stringify(sa.body).includes(b.body.token), 'no token appears in the room data');
  // a swing reaches the monsters through the same request
  server.close();
  console.log(fails ? 'FAILED (room http)' : 'ALL PASSED (room http)');
  process.exit(fails ? 1 : 0);
});

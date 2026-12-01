// the name is the player's id in a room: a name in use by an active player is refused; a quiet player's ghost is not listed
const { server } = require('./server.js');
const { Mission } = require('./mission.js');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
server.listen(0, async () => {
  const base = 'http://127.0.0.1:' + server.address().port;
  const post = (p, body) => fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(async r => ({ status: r.status, body: await r.json() }));
  const a = await post('/api/join', { name: 'มิคาสะ1234', pid: 'nm1' });
  const dup = await post('/api/join', { name: 'มิคาสะ1234', pid: 'nm2', arena: a.body.arena });
  ok(a.status === 200 && dup.status === 409 && dup.body.error === 'name taken', 'a name in use by an active player is refused');
  const other = await post('/api/join', { name: 'เพื่อน', pid: 'nm3', arena: a.body.arena });
  ok(other.status === 200 && other.body.id !== a.body.id, 'a different name gets its own id');
  const again = await post('/api/mission/sync', { arena: a.body.arena, token: a.body.token, x: 900, y: 600, aim: 0 });
  ok(again.status === 200 && again.body.me === a.body.id, 'the id comes from the name, not from the token');
  server.close();
  // a ghost: a body that has not been heard from for 10 seconds is kept but not listed
  const m = new Mission(7, 0);
  m.sync('ghost', 'ผี', { x: 500, y: 500, aim: 0 }, 0);
  const live = m.sync('live', 'สด', { x: 600, y: 600, aim: 0 }, 20000);
  ok(!live.players.some(p => p.id === 'ghost') && live.players.some(p => p.id === 'live'), 'a player silent for 8 seconds is not listed');
  console.log(fails ? 'FAILED (names)' : 'ALL PASSED (names)');
  process.exit(fails ? 1 : 0);
});

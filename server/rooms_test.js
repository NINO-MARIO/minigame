// the room list: a player can pick a room that is open, the list shows it, and a full or unknown room is refused
const { server } = require('./server.js');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
server.listen(0, async () => {
  const base = 'http://127.0.0.1:' + server.address().port;
  const post = (p, body) => fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(async r => ({ status: r.status, body: await r.json() }));
  const get = (p) => fetch(base + p).then(r => r.json());
  const a = await post('/api/join', { name: 'ก', pid: 'r1' });
  const b = await post('/api/join', { name: 'ข', pid: 'r2', arena: a.body.arena });
  ok(b.status === 200 && b.body.arena === a.body.arena && b.body.seed === a.body.seed, 'a player who picks a room joins that room, with its seed');
  const bad = await post('/api/join', { name: 'ค', pid: 'r3', arena: 'no-such-room' });
  ok(bad.status === 404, 'an unknown room is refused (404)');
  const list = await get('/api/arenas');
  const row = list.rooms.find(r => r.arena === a.body.arena);
  ok(row && row.players === 2 && row.seed === a.body.seed && row.capacity === 40, 'the room list shows the room with its player count and seed');
  for (let i = 0; i < 38; i++) await post('/api/join', { name: 'x' + i, pid: 'f' + i, arena: a.body.arena });
  const full = await post('/api/join', { name: 'เต็ม', pid: 'f99', arena: a.body.arena });
  ok(full.status === 409, 'a full room is refused (409)');
  server.close();
  console.log(fails ? 'FAILED (rooms)' : 'ALL PASSED (rooms)');
  process.exit(fails ? 1 : 0);
});

// a room stays listed while its players keep playing (mission requests count as being there)
const { server } = require('./server.js');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
server.listen(0, async () => {
  const base = 'http://127.0.0.1:' + server.address().port;
  const post = (p, body) => fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(async r => ({ status: r.status, body: await r.json() }));
  const get = (p) => fetch(base + p).then(r => r.json());
  const a = await post('/api/join', { name: 'ยังอยู่', pid: 'ra1' });
  const t0 = Date.now();
  while (Date.now() - t0 < 17000) { await post('/api/mission/sync', { arena: a.body.arena, token: a.body.token, x: 900, y: 600, aim: 0 }); await new Promise(r => setTimeout(r, 300)); }
  const list = await get('/api/arenas');
  ok(list.rooms.some(r => r.arena === a.body.arena && r.players >= 1), 'the room is still listed after 17 s of play without a new join');
  server.close();
  console.log(fails ? 'FAILED (room alive)' : 'ALL PASSED (room alive)');
  process.exit(fails ? 1 : 0);
});

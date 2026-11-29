// the host relay over HTTP: members sync, the host sends the world, a non-host cannot, and when the host goes quiet
// the backup takes over and gets the last world
const { server } = require('./server.js');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
server.listen(0, async () => {
  const base = 'http://127.0.0.1:' + server.address().port;
  const post = (p, body) => fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(async r => ({ status: r.status, body: await r.json() }));
  const a = await post('/api/join', { name: 'เอ', pid: 'rl1' });
  const b = await post('/api/join', { name: 'บี', pid: 'rl2', arena: a.body.arena });
  const c = await post('/api/join', { name: 'ซี', pid: 'rl3', arena: a.body.arena });
  const sa = await post('/api/relay/sync', { arena: a.body.arena, token: a.body.token, input: { mx: 0, my: 0 } });
  const sb = await post('/api/relay/sync', { arena: a.body.arena, token: b.body.token, input: { mx: 1, my: 0 } });
  const sc = await post('/api/relay/sync', { arena: a.body.arena, token: c.body.token, input: { mx: 0, my: 1 } });
  ok(['host', 'member', 'backup'].includes(sa.body.role) && sc.body.members.length === 3, 'each member gets its role and the room (3 members)');
  const roles = [sa, sb, sc].map(x => x.body.role);
  ok(roles.filter(r => r === 'host').length === 1 && roles.filter(r => r === 'backup').length === 1, 'one host and one backup in the room');
  const hostIdx = roles.indexOf('host'), hostEntry = [a, b, c][hostIdx];
  const bkIdx = roles.indexOf('backup'), bkEntry = [a, b, c][bkIdx];
  const mem = [a, b, c].find((_, i) => roles[i] === 'member');
  const r1 = await post('/api/relay/world', { arena: a.body.arena, token: mem.body.token, world: { t: 1 } });
  ok(r1.status === 409, 'a member cannot send the world');
  const r2 = await post('/api/relay/world', { arena: a.body.arena, token: hostEntry.body.token, world: { t: 5, mons: [{ id: 1, x: 100, y: 200 }] } });
  ok(r2.status === 200, 'the host sends the world');
  // the host goes quiet: only the others sync for a while
  const t0 = Date.now();
  while (Date.now() - t0 < 3200) {
    await post('/api/relay/sync', { arena: a.body.arena, token: bkEntry.body.token, input: {} });
    await post('/api/relay/sync', { arena: a.body.arena, token: mem.body.token, input: {} });
    await new Promise(r => setTimeout(r, 200));
  }
  const after = await post('/api/relay/sync', { arena: a.body.arena, token: bkEntry.body.token, input: {} });
  ok(after.body.role === 'host', 'the backup takes over when the host goes quiet');
  ok(after.body.world && after.body.world.t === 5, 'the new host gets the last world');
  server.close();
  console.log(fails ? 'FAILED (relay http)' : 'ALL PASSED (relay http)');
  process.exit(fails ? 1 : 0);
});

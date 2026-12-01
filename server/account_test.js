// an account: one form registers a new id or logs in an existing one; a wrong password is refused; a logged-in
// player joins under the account's name; log out ends the session
const { server } = require('./server.js');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
server.listen(0, async () => {
  const base = 'http://127.0.0.1:' + server.address().port;
  const post = (p, body) => fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(async r => ({ status: r.status, body: await r.json() }));
  const get = (p) => fetch(base + p).then(async r => ({ status: r.status, body: await r.json() }));
  const id = 'ทดสอบ' + Math.floor(Math.random() * 1e6);
  const reg = await post('/api/account', { id, password: 'abcd1234' });
  ok(reg.status === 200 && reg.body.created === true && reg.body.session, 'a new id registers and logs in');
  const login = await post('/api/account', { id, password: 'abcd1234' });
  ok(login.status === 200 && login.body.created === false, 'the same id and password log in again');
  const wrong = await post('/api/account', { id, password: 'wrongpass' });
  ok(wrong.status === 403, 'a wrong password is refused');
  const me = await get('/api/account?session=' + encodeURIComponent(login.body.session));
  ok(me.body.ok && me.body.name === id, 'the session knows the account');
  const join = await post('/api/join', { name: 'อะไรก็ได้', pid: 'acc1', session: login.body.session });
  ok(join.status === 200 && join.body.name === id, 'a logged-in player joins under the account name');
  const badId = await post('/api/account', { id: 'a!', password: 'abcd1234' });
  ok(badId.status === 400, 'an invalid id is refused');
  await post('/api/logout', { session: login.body.session });
  const gone = await get('/api/account?session=' + encodeURIComponent(login.body.session));
  ok(gone.body.ok === false, 'log out ends the session');
  server.close();
  console.log(fails ? 'FAILED (account)' : 'ALL PASSED (account)');
  process.exit(fails ? 1 : 0);
});

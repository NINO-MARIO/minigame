// host and backup: the first player hosts, the second is the backup; when the host goes quiet or leaves,
// the backup takes over and a new backup is picked from the others; the last world carries over
const { Relay, HOST_SILENT_MS, MEMBER_GONE_MS } = require('./relay.js');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const id = (t) => 'id-' + t.length;
{
  const r = new Relay(); let now = 0;
  r.join('a', 'a', 'A', now); r.join('b', 'b', 'B', now); r.join('c', 'c', 'C', now);
  ok(r.host === 'a' && r.backup !== 'a' && r.backup !== null, 'the first player hosts and another player is the backup');
  ok(r.hostBeat('b', { t: 1 }, now) === false, 'a member cannot send the world');
  ok(r.hostBeat('a', { t: 1 }, now) === true && r.world && r.worldSeq === 1, 'the host sends the world');
}
{
  // the host goes quiet: the backup takes over, and a new backup comes from the rest
  const r = new Relay(); let now = 0;
  r.join('a', 'a', 'A', now); r.join('b', 'b', 'B', now); r.join('c', 'c', 'C', now);
  r.hostBeat('a', { t: 9, mons: [{ id: 1 }] }, now);
  const backupBefore = r.backup;
  for (let t = 100; t <= 4000; t += 100) { now = t; r.sync('b', {}, now); r.sync('c', {}, now); if (t === 1000) r.hostBeat('a', { t: 10 }, now); }
  ok(r.host === backupBefore, `the backup takes over when the host goes quiet (new host ${r.host}, was backup ${backupBefore})`);
  ok(r.backup && r.backup !== r.host && r.members.has(r.backup), 'a new backup is picked from the others');
  ok(r.world && r.world.t === 10, 'the new host gets the last world the old host sent');
}
{
  // the host leaves: same, and with no backup the first member hosts
  const r = new Relay(); let now = 0;
  r.join('a', 'a', 'A', now); r.join('b', 'b', 'B', now);
  r.hostBeat('a', { t: 1 }, now);
  now = MEMBER_GONE_MS + 500;
  r.sync('b', {}, now);
  ok(r.host === 'b' && r.backup === null, 'a host who left is replaced by the remaining player');
}
{
  // a backup leaves: a new backup is picked
  const r = new Relay(); let now = 0;
  r.join('a', 'a', 'A', now); r.join('b', 'b', 'B', now); r.join('c', 'c', 'C', now);
  const bk = r.backup;
  now = 5000; for (const t of ['a', 'b', 'c']) if (t !== bk) r.sync(t, {}, now);
  now = 5000 + MEMBER_GONE_MS - 2000; for (const t of ['a', 'b', 'c']) if (t !== bk) r.sync(t, {}, now);
  r.hostBeat(r.host, { t: 2 }, now);
  ok(r.backup !== bk && r.backup !== null && r.members.has(r.backup), 'a backup who leaves is replaced');
}
{
  // a single player: no backup, still hosts
  const r = new Relay(); r.join('a', 'a', 'A', 0);
  ok(r.host === 'a' && r.backup === null, 'alone, the player hosts with no backup');
}
console.log(fails ? 'FAILED (relay)' : 'ALL PASSED (relay)');
process.exit(fails ? 1 : 0);

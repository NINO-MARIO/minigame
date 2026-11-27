// the packed record: the game's packer and the server's unpacker agree, the packed run replays to the same result,
// and the size drops a lot
const zlib = require('zlib');
const { loadGame, replayRun } = require('./replay.js');
const { unpackEv, decodeBody } = require('./codec.js');
const { playRun } = require('./client_sim.js');
const GAME = process.env.GAME || '/home/claude/work/game/out_test.html';
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
let rr = 4242; const R = () => (rr = (rr * 16807) % 2147483647) / 2147483647;
let legacyTotal = 0, gzTotal = 0, jsonTotal = 0, rowsTotal = 0;
for (let k = 0; k < 4; k++) {
  const seed = 5000 + k * 31;
  const run = playRun(GAME, seed, 2400, R);
  const Z = loadGame(GAME);
  const packed = Z.packEv(run.rec.ev);                       // what the browser sends
  const packedJson = JSON.stringify(packed);
  const gz = zlib.gzipSync(packedJson).toString('base64');
  const back = unpackEv(JSON.parse(packedJson));
  const norm = (ev) => ev.map(([n, f]) => [n, f.mx, f.my, f.aim, f.attack, f.hook, f.a, f.b, f.s, f.m, f.aimDist, f.hd, f.hu]);
  const same = JSON.stringify(norm(back)) === JSON.stringify(norm(run.rec.ev));
  ok(same, `run ${k}: pack -> unpack gives back the exact record`);
  const r = replayRun(loadGame(GAME), seed, run.rec.n, back);
  ok(r.score === run.claim.score && r.wave === run.claim.wave && r.kills === run.claim.kills, `run ${k}: the packed run replays to the same result (${r.score})`);
  const viaBody = decodeBody({ enc: 'gzip', evz: gz });
  ok(JSON.stringify(norm(viaBody)) === JSON.stringify(norm(run.rec.ev)), `run ${k}: the gzip body decodes to the same record`);
  legacyTotal += JSON.stringify(run.rec.ev).length; jsonTotal += packedJson.length; gzTotal += gz.length; rowsTotal += run.rec.ev.length;
}
console.log(`size: legacy JSON ${legacyTotal} bytes -> packed JSON ${jsonTotal} -> gzip base64 ${gzTotal} (${(gzTotal / legacyTotal * 100).toFixed(1)}% of legacy)`);
ok(gzTotal < legacyTotal * 0.35, `the gzip body is under 35% of the old size`);
console.log(fails ? `${fails} FAILED` : 'ALL PASSED (codec)');

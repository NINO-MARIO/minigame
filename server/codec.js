// the run record codec: the server reads what the game packs (see packEv in the game)
const zlib = require('zlib');
// packed row: [frameDelta, mx*64, my*64, aim*1000|null, aimDist*10|null, flags, hd, hu]
// flags: 1 attack, 2 hook, 4 latch attack, 8 latch boost, 16 latch swing, 32 latch mini
function unpackEv(rows) {
  if (!Array.isArray(rows)) throw new Error('bad record');
  const ev = []; let n = 0;
  for (const r of rows) {
    if (!Array.isArray(r) || r.length !== 8) throw new Error('bad row');
    const [dn, mx, my, aim, ad, fl, hd, hu] = r;
    if (!Number.isInteger(dn) || dn < 0) throw new Error('bad frame');
    n += dn;
    ev.push([n, { mx: mx / 64, my: my / 64, aim: aim === null ? null : aim / 1000,
      attack: !!(fl & 1), hook: !!(fl & 2), a: !!(fl & 4), b: !!(fl & 8), s: !!(fl & 16), m: !!(fl & 32),
      aimDist: ad === null ? null : ad / 10, hd, hu }]);
  }
  return ev;
}
// the body of a submit: enc 'gzip' (base64 of gzip of the packed JSON), 'json' (packed JSON), or the old 'ev'
function decodeBody(body) {
  if (body.enc === 'gzip') return unpackEv(JSON.parse(zlib.gunzipSync(Buffer.from(body.evz, 'base64')).toString('utf8')));
  if (body.enc === 'json') return unpackEv(JSON.parse(body.evz));
  return body.ev;
}
module.exports = { unpackEv, decodeBody };

// Host relay for a room. One player runs the monsters (the host); the backup takes over when the host goes quiet
// or leaves; when the host changes, a new backup is picked at random from the others. The server keeps the last
// world the host sent, so the next host carries on from it. Each member's own body is reported by that member.
const HOST_SILENT_MS = 2500;   // the host has not sent its world for this long: the backup takes over
const MEMBER_GONE_MS = 8000;   // a member that has not talked for this long has left

class Relay {
  constructor() {
    this.members = new Map();   // token -> { id, name, seenAt, input, state }
    this.host = null;           // token of the host
    this.backup = null;         // token of the backup
    this.hostBeatAt = 0;
    this.world = null;          // the last world the host sent
    this.worldSeq = 0;
  }

  join(token, id, name, now) {
    if (!this.members.has(token)) this.members.set(token, { id, name, seenAt: now, input: null, state: null });
    else { const m = this.members.get(token); m.name = name; m.seenAt = now; }
    this.elect(now);
  }

  // a member talks: its input and its own body
  sync(token, data, now) {
    const m = this.members.get(token); if (!m) return false;
    m.seenAt = now;
    if (data.input) m.input = data.input;
    if (data.state) m.state = data.state;
    this.elect(now);
    return true;
  }

  // only the host may send the world
  hostBeat(token, world, now) {
    if (token !== this.host) return false;
    this.world = world; this.worldSeq++; this.hostBeatAt = now;
    return true;
  }

  // drop the members that went quiet, and make sure there is a host and a backup
  elect(now) {
    for (const [tok, m] of this.members) if (now - m.seenAt > MEMBER_GONE_MS) this.members.delete(tok);
    if (this.host && !this.members.has(this.host)) { this.host = null; }
    if (this.host && now - this.hostBeatAt > HOST_SILENT_MS && this.members.size > 1) { this.host = null; }
    if (!this.host) {
      // the backup takes over; with no backup, the first member does
      const next = (this.backup && this.members.has(this.backup)) ? this.backup : [...this.members.keys()][0] || null;
      this.host = next;
      if (next) this.hostBeatAt = now;   // give the new host its time to start
      this.backup = null;
    }
    if (this.backup && (!this.members.has(this.backup) || this.backup === this.host)) this.backup = null;
    if (!this.backup) {
      const others = [...this.members.keys()].filter(t => t !== this.host);
      this.backup = others.length ? others[Math.floor(Math.random() * others.length)] : null;
    }
  }

  role(token) { return token === this.host ? 'host' : token === this.backup ? 'backup' : 'member'; }

  // what a member gets back: its role, the host's last world, and the other members' bodies
  view(token, now, idOf) {
    this.elect(now);
    return {
      you: idOf(token), role: this.role(token),
      host: this.host ? idOf(this.host) : null, backup: this.backup ? idOf(this.backup) : null,
      worldSeq: this.worldSeq, world: this.world,
      members: [...this.members.entries()].map(([tok, m]) => ({ id: idOf(tok), name: m.name, state: m.state, input: m.input })),
    };
  }
}

module.exports = { Relay, HOST_SILENT_MS, MEMBER_GONE_MS };

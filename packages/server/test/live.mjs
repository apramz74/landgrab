// End-to-end check against a running server (wrangler dev): real WebSockets, a real Durable Object.
//   npx wrangler dev --port 8787 --var CPU_DELAY_MS:20   (in packages/server)
//   node test/live.mjs [http://localhost:8787]
// Three people and one CPU play a whole game. One person drops their connection mid-game and rejoins with
// their token; a stranger is turned away once the game has started.

const base = process.argv[2] ?? 'http://localhost:8787';
const wsBase = base.replace(/^http/, 'ws');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const assert = (ok, msg) => {
  if (!ok) {
    console.error('FAIL:', msg);
    process.exit(1);
  }
};

class Client {
  constructor(name, code, token) {
    this.name = name;
    this.code = code;
    this.token = token;
    this.snap = null;
    this.errors = [];
    this.waiters = [];
  }
  connect() {
    const q = this.token ? `?token=${this.token}` : '';
    this.ws = new WebSocket(`${wsBase}/api/rooms/${this.code}${q}`);
    this.ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.t === 'welcome') {
        this.token = m.token;
        this.you = m.you;
      }
      if (m.t === 'snapshot') this.snap = m;
      if (m.t === 'error') this.errors.push(m);
      this.waiters = this.waiters.filter((w) => !w(m));
    };
    return new Promise((r) => (this.ws.onopen = r));
  }
  send(m) {
    this.ws.send(JSON.stringify(m));
  }
  until(pred, ms = 5000) {
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error(`${this.name}: timed out`)), ms);
      this.waiters.push((m) => (pred(m) ? (clearTimeout(t), resolve(m), true) : false));
    });
  }
}

const res = await fetch(`${base}/api/rooms`, { method: 'POST' });
const { code } = await res.json();
assert(/^[A-Z]{4}$/.test(code), `room code ${code}`);
console.log('room', code);

const people = ['Adam', 'Bea', 'Cal'].map((n) => new Client(n, code));
for (const p of people) {
  await p.connect();
  p.send({ t: 'join', name: p.name, piece: 'car' });
  await p.until((m) => m.t === 'welcome');
}
const [host] = people;
host.send({ t: 'addCpu' });
await host.until((m) => m.t === 'snapshot' && m.room.seats.length === 4);
const pieces = new Set(host.snap.room.seats.map((s) => s.piece));
assert(pieces.size === 4, 'pieces unique');
assert(host.snap.room.hostId === host.you, 'first joiner hosts');

people[1].send({ t: 'start' });
await people[1].until((m) => m.t === 'error' && m.code === 'notHost');

host.send({ t: 'start' });
await Promise.all(people.map((p) => p.until((m) => m.t === 'snapshot' && m.game)));
for (const p of people) assert(p.snap.game.view.you === p.you && p.snap.game.view.hand.length >= 5, `${p.name} has a hand`);

const stranger = new Client('Dee', code);
await stranger.connect();
stranger.send({ t: 'join', name: 'Dee', piece: 'dog' });
await stranger.until((m) => m.t === 'error' && m.code === 'started');
stranger.ws.close();

// Play: whoever has legal moves picks one. Mostly not ending the turn early, so games move along.
let moves = 0;
let dropped = false;
const deadline = Date.now() + 120_000;
while (Date.now() < deadline) {
  const s = host.snap;
  if (s.game?.view.phase === 'gameOver') break;
  if (!dropped && moves === 40) {
    // Cal's phone locks: the socket drops, then comes back with the saved token.
    dropped = true;
    const cal = people[2];
    cal.ws.close();
    await host.until((m) => m.t === 'snapshot' && !m.room.seats.find((x) => x.id === cal.you).online);
    await cal.connect();
    await cal.until((m) => m.t === 'snapshot' && m.you === cal.you && m.game);
    assert(host.snap.room.seats.find((x) => x.id === cal.you).online, 'Cal back online');
    console.log('rejoin ok');
  }
  const mover = people.find((p) => p.snap?.game?.legal.length);
  if (!mover) {
    await sleep(30); // a CPU's turn
    continue;
  }
  const legal = mover.snap.game.legal;
  const nonEnd = legal.filter((i) => i.type !== 'endTurn');
  const pick = nonEnd.length && Math.random() < 0.8 ? nonEnd[Math.floor(Math.random() * nonEnd.length)] : legal[Math.floor(Math.random() * legal.length)];
  const v = mover.snap.game.view.version;
  mover.send({ t: 'act', intent: pick, version: v });
  await mover.until((m) => (m.t === 'snapshot' && m.game && m.game.view.version !== v) || m.t === 'error');
  moves++;
}
assert(host.snap.game?.view.phase === 'gameOver', `game finished (${moves} moves by people)`);
console.log('game over after', moves, 'moves by people; winner', host.snap.game.view.winner);
// A 'rule' refusal can happen when a CPU moved between a snapshot and our pick; anything else is a bug.
const raced = people.flatMap((p) => p.errors.filter((e) => e.code === 'rule'));
console.log('moves refused after racing a CPU:', raced.length);
const bad = people.flatMap((p) => p.errors.filter((e) => e.code !== 'notHost' && e.code !== 'rule'));
assert(bad.length === 0, `no unexpected errors: ${JSON.stringify(bad.slice(0, 3))}`);

host.send({ t: 'again' });
await host.until((m) => m.t === 'snapshot' && !m.room.started);
people[1].send({ t: 'leave' });
await people[1].until((m) => m.t === 'gone');
await host.until((m) => m.t === 'snapshot' && m.room.seats.length === 3);
console.log('PASS');
for (const p of people) p.ws.close();
process.exit(0);

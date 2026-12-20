// Preview build only (`npm run build:demo`): a pretend game server running inside the page, so the online
// screens can be tried without deploying. It uses the real room rules (packages/server/src/room.ts); the
// "friends" are bots that join the lobby, play their turns, and now and then drop out and come back.

import { MAX_PLAYERS, cpuIntent, nextActor, playersWithPlacements, type PlayerId } from '@landgrab/engine';
import type { ClientMsg, ServerMsg, VoiceState } from '@landgrab/server';
import { CODE_ALPHABET, REACTIONS } from '@landgrab/server';
import { RoomError, cpuStep, handle, join, newRoom, seatForToken, snapshotFor, type RoomData } from '../../../server/src/room';

const KEY = 'landgrab.demo.rooms';
const FRIENDS: [string, string][] = [
  ['Bea', 'car'],
  ['Cal', 'dog'],
  ['Dana', 'boot'],
];
const MOVE_MS = 1100;

interface Sim {
  room: RoomData;
  bots: PlayerId[];
  away: Set<PlayerId>;
  clients: Set<FakeSocket>;
  timer: ReturnType<typeof setTimeout> | null;
}

const sims = new Map<string, Sim>();

function persist(sim: Sim) {
  try {
    const all = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    all[sim.room.code] = { room: sim.room, bots: sim.bots };
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    /* fine */
  }
}

function load(code: string): Sim | null {
  if (sims.has(code)) return sims.get(code)!;
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}')[code];
    if (!saved) return null;
    const sim: Sim = { room: saved.room, bots: saved.bots, away: new Set(), clients: new Set(), timer: null };
    sims.set(code, sim);
    tick(sim);
    return sim;
  } catch {
    return null;
  }
}

function online(sim: Sim): Set<PlayerId> {
  const out = new Set<PlayerId>();
  for (const c of sim.clients) if (c.playerId) out.add(c.playerId);
  for (const b of sim.bots) if (!sim.away.has(b)) out.add(b);
  return out;
}

function broadcast(sim: Sim) {
  persist(sim);
  const on = online(sim);
  const voice = new Map<PlayerId, VoiceState>();
  for (const c of sim.clients) if (c.playerId && c.voice) voice.set(c.playerId, c.voice);
  for (const c of sim.clients) c.deliver(snapshotFor(sim.room, c.playerId, on, voice));
}

/** Bots and CPU seats move one at a time, a beat apart, like people would. */
function tick(sim: Sim) {
  if (sim.timer) clearTimeout(sim.timer);
  sim.timer = setTimeout(() => {
    sim.timer = null;
    const g = sim.room.game;
    if (!g || g.phase === 'gameOver') return;
    const isBot = (id: PlayerId) => sim.bots.includes(id) && sim.room.seats.some((s) => s.id === id && !s.cpu);
    const who = playersWithPlacements(g).find(isBot) ?? nextActor(g);
    let moved = false;
    if (who && isBot(who)) {
      if (sim.away.has(who)) return tick(sim); // waits for them to come back, like the real thing
      const intent = cpuIntent(g, who);
      if (intent) {
        handle(sim.room, who, { t: 'act', intent, version: g.version });
        moved = true;
      }
    } else moved = cpuStep(sim.room);
    // Now and then a friend's phone drops off for a few seconds.
    if (moved && Math.random() < 0.04) {
      const b = sim.bots[Math.floor(Math.random() * sim.bots.length)]!;
      sim.away.add(b);
      setTimeout(() => {
        sim.away.delete(b);
        broadcast(sim);
        tick(sim);
      }, 6000 + Math.random() * 5000);
    }
    if (moved) broadcast(sim);
    tick(sim);
  }, MOVE_MS);
}

function botJoin(sim: Sim, i: number) {
  const [name, piece] = FRIENDS[i]!;
  if (sim.room.game || sim.room.seats.length >= MAX_PLAYERS) return;
  const id = join(sim.room, name, piece, `bot-${name}-${Math.random()}`);
  sim.bots.push(id);
  broadcast(sim);
}

function makeSim(code: string): Sim {
  const sim: Sim = { room: newRoom(code, Date.now()), bots: [], away: new Set(), clients: new Set(), timer: null };
  sims.set(code, sim);
  persist(sim);
  return sim;
}

function randomCode() {
  let s = '';
  for (let i = 0; i < 4; i++) s += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  return s;
}

/** Host a game: friends trickle into the lobby after you join. */
export async function demoCreateRoom(): Promise<string> {
  const code = randomCode();
  const sim = makeSim(code);
  const wait = () => {
    if (!sim.room.seats.length) return setTimeout(wait, 400);
    setTimeout(() => botJoin(sim, 0), 2500);
    setTimeout(() => {
      botJoin(sim, 1);
      // Cal's phone drops once in the lobby, to show the no-signal mark.
      const cal = sim.bots[1];
      if (!cal) return;
      setTimeout(() => {
        sim.away.add(cal);
        broadcast(sim);
        setTimeout(() => (sim.away.delete(cal), broadcast(sim)), 5000);
      }, 2500);
    }, 5500);
  };
  wait();
  return code;
}

/** Join with any code: a friend is already hosting, and starts the game a few seconds after you join. */
function joinSim(code: string): Sim {
  const sim = makeSim(code);
  botJoin(sim, 0);
  botJoin(sim, 1);
  const wait = () => {
    if (sim.room.seats.length < 3) return setTimeout(wait, 400);
    setTimeout(() => {
      if (sim.room.game) return;
      handle(sim.room, sim.room.hostId!, { t: 'start' });
      broadcast(sim);
      tick(sim);
    }, 6000);
  };
  wait();
  return sim;
}

/** Stands in for WebSocket: same fields the app uses. */
export class FakeSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  readyState = 0;
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  playerId: PlayerId | null = null;
  /** Voice chat state; the bots never join voice, so there is nobody to connect to. */
  voice: VoiceState | null = null;
  private sim: Sim;

  constructor(url: string) {
    const u = new URL(url.replace(/^ws/, 'http'));
    const code = u.pathname.split('/').pop()!;
    this.sim = load(code) ?? joinSim(code);
    this.playerId = seatForToken(this.sim.room, u.searchParams.get('token'));
    setTimeout(() => {
      this.readyState = 1;
      this.onopen?.();
      this.sim.clients.add(this);
      broadcast(this.sim);
    }, 150);
  }

  deliver(m: ServerMsg) {
    if (this.readyState !== 1) return;
    setTimeout(() => this.onmessage?.({ data: JSON.stringify(m) }), 60);
  }

  send(raw: string) {
    if (raw === 'ping') return void setTimeout(() => this.onmessage?.({ data: 'pong' }), 30);
    const msg = JSON.parse(raw) as ClientMsg;
    const sim = this.sim;
    if (msg.t === 'voice') {
      this.voice = msg.state;
      return broadcast(sim);
    }
    if (msg.t === 'rtc') return;
    if (msg.t === 'react') {
      // Pass it to the other open tabs, and now and then a bot answers.
      const from = this.playerId;
      if (!from || !sim.room.game) return;
      for (const c of sim.clients) if (c !== this && c.playerId) c.deliver({ t: 'react', from, r: msg.r });
      const bots = sim.bots.filter((b) => !sim.away.has(b));
      if (bots.length && Math.random() < 0.7) {
        const bot = bots[Math.floor(Math.random() * bots.length)]!;
        const r = REACTIONS[Math.floor(Math.random() * REACTIONS.length)]!;
        setTimeout(() => sim.clients.forEach((c) => c.playerId && c.deliver({ t: 'react', from: bot, r })), 700 + Math.random() * 900);
      }
      return;
    }
    try {
      if (msg.t === 'join') {
        if (this.playerId) return;
        const token = `demo-${Math.random().toString(36).slice(2)}`;
        this.playerId = join(sim.room, msg.name, msg.piece, token);
        this.deliver({ t: 'welcome', you: this.playerId, token });
      } else {
        if (!this.playerId) throw new RoomError('notSeated', 'Join the game first.');
        const out = handle(sim.room, this.playerId, msg);
        for (const id of out.gone ?? [])
          for (const c of sim.clients)
            if (c.playerId === id) {
              c.deliver({ t: 'gone' });
              c.playerId = null;
            }
        if (msg.t === 'again') sim.bots = sim.bots.filter((b) => sim.room.seats.some((s) => s.id === b));
      }
    } catch (e) {
      if (e instanceof RoomError) return this.deliver({ t: 'error', code: e.code, message: e.message });
      throw e;
    }
    broadcast(sim);
    tick(sim);
  }

  close() {
    this.readyState = 3;
    this.sim.clients.delete(this);
    broadcast(this.sim);
  }
}

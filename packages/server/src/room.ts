// A game room's rules, without any Cloudflare code: who sits where, who hosts, and running the engine.
// The Durable Object in worker.ts stores a RoomData, feeds it messages and sends out the snapshots.
// Keeping this pure lets the tests drive whole multiplayer games in plain Node.

import {
  MAX_PLAYERS,
  MIN_PLAYERS,
  apply,
  cpuIntent,
  createGame,
  legalIntents,
  nextActor,
  playersWithPlacements,
  viewFor,
  type GameState,
  type PlayerId,
} from '@landgrab/engine';
import { isDeviceId, type StatEvent } from './stats';
import { CPU_NAMES, NAME_MAX, PIECES, RING, roomChoices, REACT_GAP_MS, isReaction, renamedPiece, type VoiceState, type ClientMsg, type ErrorCode, type RoomInfo, type RoomNotice, type RoomSeat, type RoomStatus, type ServerMsg } from './protocol';

export interface RoomData {
  code: string;
  hostId: PlayerId | null;
  seats: RoomSeat[];
  /** Rejoin token → seat id. Kept server-side only. */
  tokens: Record<string, PlayerId>;
  game: GameState | null;
  notice: RoomNotice | null;
  /** Counter for seat ids and notice ids. */
  seq: number;
  createdAt: number;
  touchedAt: number;
  /** The current game, for usage stats: which of its start and finish have been reported. */
  stat?: { id: string; started: boolean; finished: boolean };
  /** Seat id → the random browser id that took it, for usage stats. Server-side only. */
  accounts?: Record<PlayerId, string>;
  devices?: Record<PlayerId, string>;
}

export class RoomError extends Error {
  constructor(
    public code: ErrorCode,
    message: string,
  ) {
    super(message);
  }
}

export function newRoom(code: string, now: number): RoomData {
  return { code, hostId: null, seats: [], tokens: {}, game: null, notice: null, seq: 0, createdAt: now, touchedAt: now };
}

function cleanName(name: unknown, fallback: string): string {
  const s = typeof name === 'string' ? name.replace(/\s+/g, ' ').trim().slice(0, NAME_MAX) : '';
  return s || fallback;
}

function freePiece(room: RoomData, want: string | null, exceptId?: PlayerId, rank?: number): string {
  const taken = new Set(room.seats.filter((s) => s.id !== exceptId).map((s) => renamedPiece(s.piece)));
  if (want === null) return PIECES.find((p) => !taken.has(p))!; // CPU seat
  const { available, ring } = roomChoices(taken, rank);
  const piece = available.find((p) => p === renamedPiece(want)) ?? available[0]!;
  return ring ? RING + piece : piece;
}

function lobbyOnly(room: RoomData) {
  if (room.game) throw new RoomError('started', 'The game has already started.');
}

function hostOnly(room: RoomData, by: PlayerId) {
  if (room.hostId !== by) throw new RoomError('notHost', 'Only the host can do that.');
}

/** Takes a new seat. Returns the seat id and the secret token for rejoining. */
export function join(room: RoomData, name: string, piece: string, token: string, device?: unknown, rank?: number): PlayerId {
  lobbyOnly(room);
  if (room.seats.length >= MAX_PLAYERS) throw new RoomError('full', `This game is full (${MAX_PLAYERS} players).`);
  const id = `p${++room.seq}`;
  room.seats.push({ id, name: cleanName(name, `Player ${room.seats.length + 1}`), piece: freePiece(room, piece, undefined, rank), rank, cpu: false });
  room.tokens[token] = id;
  if (isDeviceId(device)) (room.devices ??= {})[id] = device;
  if (!room.hostId) room.hostId = id;
  return id;
}

export function seatForToken(room: RoomData, token: string | null): PlayerId | null {
  if (!token) return null;
  const id = room.tokens[token];
  return id && room.seats.some((s) => s.id === id && !s.cpu) ? id : null;
}

function removeSeat(room: RoomData, id: PlayerId) {
  room.seats = room.seats.filter((s) => s.id !== id);
  for (const [t, pid] of Object.entries(room.tokens)) if (pid === id) delete room.tokens[t];
  if (room.hostId === id) room.hostId = room.seats.find((s) => !s.cpu)?.id ?? null;
}

/** The home screen's summary of a room for one seated player (by their token). Null if they aren't seated. */
export function statusFor(room: RoomData, token: string | null): RoomStatus | null {
  const me = seatForToken(room, token);
  if (!me) return null;
  const mine = room.seats.find((s) => s.id === me)!;
  const pieces = [mine.piece, ...room.seats.filter((s) => s.id !== me).map((s) => s.piece)];
  const g = room.game;
  const state = !g ? 'lobby' : g.phase === 'gameOver' ? 'over' : 'playing';
  const next = g && state === 'playing' ? nextActor(g) : null;
  const seat = next ? room.seats.find((s) => s.id === next) : undefined;
  return { code: room.code, state, pieces, waitingOn: seat ? { name: seat.name, you: seat.id === me } : null, host: room.hostId === me };
}

export interface Outcome {
  /** Seats whose tokens stopped working (they left or were removed): tell them they're gone. */
  gone?: PlayerId[];
}

/** Applies one message from a seated player. Throws RoomError when it can't. */
export function handle(room: RoomData, by: PlayerId, msg: ClientMsg): Outcome {
  switch (msg.t) {
    case 'seat': {
      lobbyOnly(room);
      const seat = room.seats.find((s) => s.id === by)!;
      seat.name = cleanName(msg.name, seat.name);
      seat.piece = freePiece(room, msg.piece, by, seat.rank);
      return {};
    }
    case 'addCpu': {
      lobbyOnly(room);
      hostOnly(room, by);
      if (room.seats.length >= MAX_PLAYERS) throw new RoomError('full', `This game is full (${MAX_PLAYERS} players).`);
      const used = new Set(room.seats.map((s) => s.name));
      const name = CPU_NAMES.find((n) => !used.has(n)) ?? `CPU ${room.seats.length + 1}`;
      room.seats.push({ id: `p${++room.seq}`, name, piece: freePiece(room, null), cpu: true });
      return {};
    }
    case 'remove': {
      lobbyOnly(room);
      hostOnly(room, by);
      if (msg.id === by) throw new RoomError('badMessage', 'Use leave to leave.');
      if (!room.seats.some((s) => s.id === msg.id)) return {};
      removeSeat(room, msg.id);
      return { gone: [msg.id] };
    }
    case 'start': {
      lobbyOnly(room);
      hostOnly(room, by);
      if (room.seats.length < MIN_PLAYERS) throw new RoomError('badMessage', `You need at least ${MIN_PLAYERS} players.`);
      room.game = createGame({ players: room.seats.map((s) => ({ id: s.id, name: s.name })), seed: Math.floor(Math.random() * 2 ** 31) });
      room.notice = null;
      room.stat = { id: `${room.code}-${Date.now().toString(36)}`, started: false, finished: false };
      return {};
    }
    case 'act': {
      const g = room.game;
      if (!g) throw new RoomError('badMessage', 'The game has not started.');
      // No version check: CPUs and other players move at the same time as you (everyone paying a Birthday),
      // and the engine already refuses anything that is no longer legal.
      const r = apply(g, by, msg.intent);
      if (!r.ok) throw new RoomError('rule', r.error.message);
      room.game = r.state;
      room.notice = { id: ++room.seq, events: r.events, by };
      return {};
    }
    case 'leave': {
      if (!room.game) {
        removeSeat(room, by);
      } else {
        // Mid-game a CPU takes over, so the others can finish.
        const seat = room.seats.find((s) => s.id === by)!;
        seat.cpu = true;
        seat.left = true;
        delete seat.rank;
        for (const [t, pid] of Object.entries(room.tokens)) if (pid === by) delete room.tokens[t];
        if (room.hostId === by) room.hostId = room.seats.find((s) => !s.cpu)?.id ?? null;
      }
      return { gone: [by] };
    }
    case 'again': {
      hostOnly(room, by);
      if (room.game && room.game.phase !== 'gameOver') throw new RoomError('started', 'The game is still going.');
      room.game = null;
      room.notice = null;
      // CPUs that stood in for players who left give their seats back up.
      room.seats = room.seats.filter((s) => !s.left);
      return {};
    }
    default:
      throw new RoomError('badMessage', 'Unknown message.');
  }
}

/** Whether a reaction from `by` goes out: a seated player, a game on, a known reaction, and not too soon after
 *  their last one (`lastAt`, ms). Reactions are never saved; the caller remembers `now` when this says yes. */
export function reactionOk(room: RoomData, by: PlayerId | null, r: unknown, lastAt: number | undefined, now: number): boolean {
  if (!by || !room.game || !room.seats.some((s) => s.id === by && !s.cpu)) return false;
  if (!isReaction(r)) return false;
  return lastAt === undefined || now - lastAt >= REACT_GAP_MS;
}

/** The CPU that has to move now, if any. Any player placing a received wild goes first, like the local game. */
export function cpuToMove(room: RoomData): PlayerId | null {
  const g = room.game;
  if (!g || g.phase === 'gameOver') return null;
  const isCpu = (id: PlayerId) => room.seats.some((s) => s.id === id && s.cpu);
  const placing = playersWithPlacements(g).find(isCpu);
  if (placing) return placing;
  const who = nextActor(g);
  return who && isCpu(who) ? who : null;
}

/** Plays one CPU move. Returns false when no CPU has to move. */
export function cpuStep(room: RoomData): boolean {
  const who = cpuToMove(room);
  if (!who) return false;
  const intent = cpuIntent(room.game!, who);
  if (!intent) return false;
  handle(room, who, { t: 'act', intent, version: room.game!.version });
  return true;
}

/** `voice` is who is in voice chat right now; it lives on the connections, not in the saved room. */
export function roomInfo(room: RoomData, online: Set<PlayerId>, voice?: Map<PlayerId, VoiceState>): RoomInfo {
  return {
    code: room.code,
    hostId: room.hostId,
    seats: room.seats.map((s) => {
      const v = !s.cpu && online.has(s.id) ? voice?.get(s.id) : undefined;
      return { ...s, online: s.cpu || online.has(s.id), ...(v ? { voice: v } : {}) };
    }),
    started: !!room.game,
  };
}

export function snapshotFor(room: RoomData, you: PlayerId | null, online: Set<PlayerId>, voice?: Map<PlayerId, VoiceState>): ServerMsg {
  const seated = you && room.seats.some((s) => s.id === you) ? you : null;
  const game = room.game && seated ? { view: viewFor(room.game, seated), legal: legalIntents(room.game, seated) } : null;
  return { t: 'snapshot', you: seated, room: roomInfo(room, online, voice), game, notice: game ? room.notice : null };
}

/** Usage events this room hasn't reported yet (a game starting or finishing), marked as reported. */
export function takeStats(room: RoomData): StatEvent[] {
  const st = room.stat;
  const g = room.game;
  if (!st || !g) return [];
  const out: StatEvent[] = [];
  if (!st.started) {
    st.started = true;
    const people = room.seats.flatMap((s) => {
      const device = !s.cpu ? room.devices?.[s.id] : undefined;
      return device ? [{ ...(room.accounts?.[s.id] ? { account: room.accounts[s.id] } : {}), device, seat: s.id, name: s.name }] : [];
    });
    out.push({ t: 'start', id: st.id, mode: 'online', players: room.seats.length, humans: room.seats.filter((s) => !s.cpu).length, people });
  }
  if (g.phase === 'gameOver' && !st.finished) {
    st.finished = true;
    const w = room.seats.find((s) => s.id === g.winner);
    out.push({
      t: 'finish',
      ...(room.seats.some((s) => s.left) ? { left: room.seats.filter((s) => s.left).map((s) => s.id) } : {}),
      id: st.id,
      won: !!w && !w.cpu,
      turns: g.turnNumber,
      winner: g.winner ?? undefined,
    });
  }
  return out;
}

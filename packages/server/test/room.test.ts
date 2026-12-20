import { describe, expect, it } from 'vitest';
import { cpuIntent, nextActor, playersWithPlacements } from '@landgrab/engine';
import { RoomError, cpuStep, reactionOk, handle, join, newRoom, seatForToken, snapshotFor, statusFor, type RoomData } from '../src/room';

const none = new Set<string>();

function lobby(n: number): { room: RoomData; ids: string[] } {
  const room = newRoom('ABCD', 0);
  const ids = Array.from({ length: n }, (_, i) => join(room, `P${i}`, 'car', `tok${i}`));
  return { room, ids };
}

describe('lobby', () => {
  it('first player hosts; pieces stay unique; names are trimmed and capped', () => {
    const room = newRoom('ABCD', 0);
    const a = join(room, '  Adam  ', 'dog', 't1');
    const b = join(room, 'A very long name indeed', 'dog', 't2');
    expect(room.hostId).toBe(a);
    expect(room.seats[0]).toMatchObject({ name: 'Adam', piece: 'dog' });
    expect(room.seats[1]!.piece).not.toBe('dog');
    expect(room.seats[1]!.name.length).toBeLessThanOrEqual(12);
    expect(seatForToken(room, 't2')).toBe(b);
    expect(seatForToken(room, 'nope')).toBeNull();
  });

  it('starts a seven-person game with unique pieces', () => {
    const { room, ids } = lobby(7);
    expect(new Set(room.seats.map((seat) => seat.piece)).size).toBe(7);
    handle(room, ids[0]!, { t: 'start' });
    expect(room.game!.players).toHaveLength(7);
  });

  it('caps at 7 seats, CPUs included', () => {
    const { room, ids } = lobby(5);
    handle(room, ids[0]!, { t: 'addCpu' });
    handle(room, ids[0]!, { t: 'addCpu' });
    expect(() => join(room, 'Late', 'car', 'x')).toThrow(RoomError);
    expect(() => handle(room, ids[0]!, { t: 'addCpu' })).toThrow(/full/);
  });

  it('only the host starts, adds CPUs or removes seats', () => {
    const { room, ids } = lobby(2);
    expect(() => handle(room, ids[1]!, { t: 'start' })).toThrow(/host/);
    expect(() => handle(room, ids[1]!, { t: 'addCpu' })).toThrow(/host/);
    const out = handle(room, ids[0]!, { t: 'remove', id: ids[1]! });
    expect(out.gone).toEqual([ids[1]]);
    expect(seatForToken(room, 'tok1')).toBeNull();
  });

  it('host leaving passes hosting on', () => {
    const { room, ids } = lobby(2);
    handle(room, ids[0]!, { t: 'leave' });
    expect(room.hostId).toBe(ids[1]);
    expect(room.seats).toHaveLength(1);
  });

  it('needs 2 players to start and refuses joins after', () => {
    const { room, ids } = lobby(1);
    expect(() => handle(room, ids[0]!, { t: 'start' })).toThrow(/at least 2/);
    join(room, 'B', 'car', 't9');
    handle(room, ids[0]!, { t: 'start' });
    expect(() => join(room, 'C', 'car', 't10')).toThrow(/started/);
  });
});

describe('game', () => {
  it('each player sees only their own hand; others see counts', () => {
    const { room, ids } = lobby(3);
    handle(room, ids[0]!, { t: 'start' });
    const snap = snapshotFor(room, ids[1]!, none);
    if (snap.t !== 'snapshot' || !snap.game) throw new Error('no game');
    expect(snap.game.view.you).toBe(ids[1]);
    expect(snap.game.view.hand.length).toBeGreaterThan(0);
    expect(JSON.stringify(snap)).not.toContain('drawPile"');
    const stranger = snapshotFor(room, null, none);
    expect(stranger.t === 'snapshot' && stranger.game).toBeNull();
  });

  it('refuses illegal moves', () => {
    const { room, ids } = lobby(2);
    handle(room, ids[0]!, { t: 'start' });
    const g = room.game!;
    const cur = g.players[g.currentPlayer]!.id;
    const other = ids.find((i) => i !== cur)!;
    expect(() => handle(room, other, { t: 'act', intent: { type: 'endTurn' }, version: g.version })).toThrow(RoomError);
    handle(room, cur, { t: 'act', intent: { type: 'endTurn' }, version: g.version });
    expect(room.notice?.by).toBe(cur);
  });

  it('plays whole games where people move through messages and CPUs fill seats', () => {
    for (let seed = 0; seed < 4; seed++) {
      const { room, ids } = lobby(2 + (seed % 2));
      handle(room, ids[0]!, { t: 'addCpu' });
      handle(room, ids[0]!, { t: 'start' });
      let guard = 0;
      while (room.game!.phase !== 'gameOver' && guard++ < 5000) {
        if (cpuStep(room)) continue;
        // A person's move: the same pick a CPU would make, sent as a message.
        const g = room.game!;
        const who = playersWithPlacements(g)[0] ?? nextActor(g)!;
        handle(room, who, { t: 'act', intent: cpuIntent(g, who)!, version: g.version });
      }
      expect(room.game!.phase).toBe('gameOver');
      handle(room, ids[0]!, { t: 'again' });
      expect(room.game).toBeNull();
      expect(room.seats.length).toBe(ids.length + 1);
    }
  });

  it('a player leaving mid-game is replaced by a CPU, and dropped on play again', () => {
    const { room, ids } = lobby(3);
    handle(room, ids[0]!, { t: 'start' });
    const out = handle(room, ids[0]!, { t: 'leave' });
    expect(out.gone).toEqual([ids[0]]);
    expect(room.seats[0]).toMatchObject({ cpu: true, left: true });
    expect(room.hostId).toBe(ids[1]);
    expect(seatForToken(room, 'tok0')).toBeNull();
    room.game!.phase = 'gameOver';
    handle(room, ids[1]!, { t: 'again' });
    expect(room.seats.map((s) => s.id)).toEqual([ids[1], ids[2]]);
  });
});

describe('status', () => {
  it('tells a seated player the state, pieces (theirs first) and who the game waits on', () => {
    const { room, ids } = lobby(2);
    expect(statusFor(room, 'nope')).toBeNull();
    expect(statusFor(room, 'tok1')).toMatchObject({ state: 'lobby', host: false, waitingOn: null });
    expect(statusFor(room, 'tok1')!.pieces[0]).toBe(room.seats[1]!.piece);
    handle(room, ids[0]!, { t: 'start' });
    const next = nextActor(room.game!)!;
    const tok = next === ids[0] ? 'tok0' : 'tok1';
    expect(statusFor(room, tok)).toMatchObject({ state: 'playing', waitingOn: { you: true } });
    expect(statusFor(room, tok === 'tok0' ? 'tok1' : 'tok0')!.waitingOn).toMatchObject({ you: false });
  });
});

describe('voice', () => {
  it('shows who is in voice, only while they are online', () => {
    const { room, ids } = lobby(3);
    handle(room, ids[0]!, { t: 'start' });
    const online = new Set([ids[0]!, ids[1]!]);
    const voice = new Map([
      [ids[0]!, 'on' as const],
      [ids[1]!, 'muted' as const],
      [ids[2]!, 'on' as const],
    ]);
    const snap = snapshotFor(room, ids[0]!, online, voice);
    if (snap.t !== 'snapshot') throw new Error('no snapshot');
    expect(snap.room.seats.map((s) => s.voice)).toEqual(['on', 'muted', undefined]);
    const without = snapshotFor(room, ids[0]!, online);
    expect(without.t === 'snapshot' && without.room.seats.every((s) => !('voice' in s))).toBe(true);
  });

  it('voice messages never reach the game rules', () => {
    const { room, ids } = lobby(2);
    expect(() => handle(room, ids[0]!, { t: 'voice', state: 'on' })).toThrow(RoomError);
  });
});

describe('reactions', () => {
  it('go out from seated players once the game is on, at most one per 2.5s, known ones only', () => {
    const { room, ids } = lobby(2);
    const a = ids[0]!;
    expect(reactionOk(room, a, 'haha', undefined, 0)).toBe(false); // lobby
    handle(room, a, { t: 'start' });
    expect(reactionOk(room, a, 'haha', undefined, 0)).toBe(true);
    expect(reactionOk(room, a, 'lol', undefined, 0)).toBe(false);
    expect(reactionOk(room, null, 'haha', undefined, 0)).toBe(false);
    expect(reactionOk(room, 'p99', 'haha', undefined, 0)).toBe(false);
    expect(reactionOk(room, a, 'rude', 1000, 3000)).toBe(false);
    expect(reactionOk(room, a, 'rude', 1000, 3500)).toBe(true);
  });
});

import { describe, expect, it } from 'vitest';
import { month, rankAt, score, scoreCounts } from '../src/points';
import { owned, PIECES, rewardsFor } from '../src/protocol';
import { join, newRoom, handle, takeStats, roomInfo } from '../src/room';

describe('league scoring', () => {
  it('uses the Eastern calendar in both winter and summer', () => {
    for (const boundary of ['2026-01-01T05:00:00Z', '2026-07-01T04:00:00Z']) {
      const time = Date.parse(boundary);
      expect(month(time)).toBe(month(time - 1) + 1);
    }
  });
  it('applies the CPU cap to wins and losses together', () => {
    expect(
      score([
        { cpu: 1, won: 1 },
        { cpu: 1, won: 0 },
        { cpu: 0, won: 1 },
        { cpu: 0, won: 0 },
      ]),
    ).toEqual({ counts: [1, 1, 1, 1], points: 17, cpu: 3 });
    expect(scoreCounts([5, 2, 49, 7]).points).toBe(158);
  });
  it('drops one step per month including months of inactivity', () => {
    const totals = [
      { m: 12, points: 400 },
      { m: 13, points: 10 },
      { m: 16, points: 200 },
    ];
    expect([12, 13, 14, 15, 16].map((m) => rankAt(totals, m))).toEqual([3, 2, 1, 0, 2]);
  });
  it('fits a five-player room into the starter set even when everyone picks Boat', () => {
    expect(owned()).toEqual(['car', 'dog', 'boot', 'boat', 'horse']);
    const room = newRoom('ABCD', 1);
    for (let i = 0; i < 5; i++) join(room, 'Guest', 'boat', 'token' + i);
    expect(new Set(room.seats.map((seat) => seat.piece))).toEqual(new Set(owned()));
  });
  it('keeps seven guest seats distinct without granting a member icon', () => {
    const room = newRoom('ABCD', 1);
    for (let i = 0; i < 7; i++) join(room, 'Guest', 'boat', 'token' + i);
    expect(room.seats.slice(5).map((s) => s.piece)).toEqual(['ring-boat', 'ring-car']);
    expect(room.seats.every((s) => owned().some((p) => s.piece === p || s.piece === 'ring-' + p))).toBe(true);
  });
  it('lets a member keep their unlocked icon in a six-player room', () => {
    const room = newRoom('ABCD', 1);
    for (let i = 0; i < 5; i++) join(room, 'Guest', 'boat', 'token' + i);
    join(room, 'Alex', 'rocket', 'member', undefined, 0);
    expect(room.seats[5]).toMatchObject({ piece: 'rocket', rank: 0 });
  });
  it('grants exactly the five advertised icons on signup', () => {
    expect(rewardsFor(0)).toEqual(['rocket', 'tractor', 'avocado', 'umbrella', 'fish']);
    expect(owned(0)).toEqual([...owned(), ...rewardsFor(0)]);
    expect([-1, 0, 1, 2, 3].flatMap(rewardsFor)).toEqual(PIECES);
  });
  it('grants cumulative pieces at each threshold', () => {
    expect([-1, 0, 1, 2, 3].map((r) => owned(r).length)).toEqual([5, 10, 20, 28, 36]);
    expect([59, 60, 199, 200, 399, 400].map((points) => rankAt([{ m: 1, points }], 1))).toEqual([0, 1, 1, 2, 2, 3]);
  });
  it('keeps the account private and flags a seat taken over by a CPU', () => {
    const room = newRoom('ABCD', 1);
    const a = join(room, 'Alan', 'dog', 'aaa', 'device123');
    const b = join(room, 'Bee', 'boat', 'bbb', 'device456');
    room.accounts = { [a]: 'private-id' };
    room.seats[0]!.rank = 2;
    expect(JSON.stringify(roomInfo(room, new Set()))).not.toContain('private-id');
    handle(room, a, { t: 'start' });
    expect(takeStats(room)[0]).toMatchObject({ humans: 2, people: [{ account: 'private-id' }, { seat: b }] });
    handle(room, a, { t: 'leave' });
    expect(room.seats[0]?.rank).toBeUndefined();
    room.game!.phase = 'gameOver';
    room.game!.winner = b;
    expect(takeStats(room)[0]).toMatchObject({ left: [a], winner: b });
  });
});

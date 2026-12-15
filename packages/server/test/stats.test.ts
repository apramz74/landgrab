import { describe, expect, it } from 'vitest';
import { handle, join, newRoom, takeStats } from '../src/room';
import { parseBeacon, statsPage } from '../src/stats';

const UUID = '3f1c2a9e-1111-4a2b-9c3d-0123456789ab';

describe('beacons', () => {
  it('accepts visits and CPU game starts and finishes', () => {
    expect(parseBeacon({ t: 'visit', device: UUID })).toEqual({ t: 'visit', device: UUID });
    expect(parseBeacon({ t: 'start', id: UUID, players: 4 })).toEqual({ t: 'start', id: `cpu-${UUID}`, mode: 'cpu', players: 4, humans: 1 });
    expect(parseBeacon({ t: 'finish', id: UUID, won: true, turns: 31 })).toEqual({ t: 'finish', id: `cpu-${UUID}`, won: true, turns: 31 });
  });

  it('refuses anything else', () => {
    for (const b of [null, 'x', {}, { t: 'visit', device: 'a b' }, { t: 'start', id: UUID, players: 9 }, { t: 'finish', id: UUID, won: 'yes', turns: 3 }, { t: 'room' }, { t: 'start', id: '<script>', players: 3 }])
      expect(parseBeacon(b)).toBeNull();
  });
});

describe('online game stats', () => {
  it('reports a start once, then a finish once', () => {
    const room = newRoom('ABCD', 0);
    const a = join(room, 'A', 'car', 't1');
    join(room, 'B', 'dog', 't2');
    handle(room, a, { t: 'addCpu' });
    expect(takeStats(room)).toEqual([]);
    handle(room, a, { t: 'start' });
    const [start] = takeStats(room);
    expect(start).toMatchObject({ t: 'start', mode: 'online', players: 3, humans: 2 });
    expect(takeStats(room)).toEqual([]);
    room.game = { ...room.game!, phase: 'gameOver', winner: a, turnNumber: 20 };
    expect(takeStats(room)).toEqual([{ t: 'finish', id: (start as { id: string }).id, won: true, turns: 20 }]);
    expect(takeStats(room)).toEqual([]);
  });
});

it('stats page escapes nothing it shouldn’t and renders empty', () => {
  const html = statsPage({ days: [], total: { visitors: 0, games: 0, cpu: 0, online: 0, finished: 0, humanWins: 0, avgPlayers: null, avgMinutes: null, avgTurns: null } });
  expect(html).toContain('Nothing yet');
});

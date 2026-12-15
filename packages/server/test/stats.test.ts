import { describe, expect, it } from 'vitest';
import { handle, join, newRoom, takeStats } from '../src/room';
import { parseBeacon, statsPage } from '../src/stats';

const UUID = '3f1c2a9e-1111-4a2b-9c3d-0123456789ab';

describe('beacons', () => {
  it('accepts visits and CPU game starts and finishes', () => {
    expect(parseBeacon({ t: 'visit', device: UUID })).toEqual({ t: 'visit', device: UUID });
    expect(parseBeacon({ t: 'start', id: UUID, players: 4 })).toEqual({ t: 'start', id: `cpu-${UUID}`, mode: 'cpu', players: 4, humans: 1 });
    expect(parseBeacon({ t: 'start', id: UUID, players: 4, device: UUID })).toMatchObject({ people: [{ device: UUID, seat: 'you' }] });
    expect(parseBeacon({ t: 'finish', id: UUID, won: true, turns: 31 })).toEqual({ t: 'finish', id: `cpu-${UUID}`, won: true, turns: 31, winner: 'you' });
  });

  it('refuses anything else', () => {
    for (const b of [null, 'x', {}, { t: 'visit', device: 'a b' }, { t: 'start', id: UUID, players: 9 }, { t: 'finish', id: UUID, won: 'yes', turns: 3 }, { t: 'room' }, { t: 'start', id: '<script>', players: 3 }])
      expect(parseBeacon(b)).toBeNull();
  });
});

describe('online game stats', () => {
  it('reports a start once, then a finish once', () => {
    const room = newRoom('ABCD', 0);
    const a = join(room, 'A', 'car', 't1', UUID);
    join(room, 'B', 'dog', 't2');
    handle(room, a, { t: 'addCpu' });
    expect(takeStats(room)).toEqual([]);
    handle(room, a, { t: 'start' });
    const [start] = takeStats(room);
    expect(start).toMatchObject({ t: 'start', mode: 'online', players: 3, humans: 2, people: [{ device: UUID, seat: a, name: 'A' }] });
    expect(takeStats(room)).toEqual([]);
    room.game = { ...room.game!, phase: 'gameOver', winner: a, turnNumber: 20 };
    expect(takeStats(room)).toEqual([{ t: 'finish', id: (start as { id: string }).id, won: true, turns: 20, winner: a }]);
    expect(takeStats(room)).toEqual([]);
  });
});

it('stats page escapes nothing it shouldn’t and renders empty', () => {
  const html = statsPage({ players: [], days: [], total: { visitors: 0, games: 0, cpu: 0, online: 0, finished: 0, humanWins: 0, avgPlayers: null, avgMinutes: null, avgTurns: null } });
  expect(html).toContain('Nothing yet');
});

it('labels devices and names players', async () => {
  const { deviceLabel, playerName } = await import('../src/stats');
  expect(deviceLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1')).toBe('iPhone Safari');
  expect(deviceLabel('Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36')).toBe('Android Chrome');
  expect(playerName({ device: UUID, name: null, label: 'iPhone Safari', place: 'Los Angeles, California, US' })).toBe('iPhone Safari, Los Angeles #3f1c');
  expect(playerName({ device: UUID, name: 'Adam', label: 'iPhone Safari', place: null })).toBe('Adam #3f1c');
});

it('draws both daily charts at the top, one column per day', () => {
  const html = statsPage({ players: [], days: [{ day: '2026-12-15', visitors: 3, newVisitors: 1, rooms: 0, cpuStarted: 2, onlineStarted: 1, finished: 0, avgPlayers: 3, avgMinutes: null }], total: { visitors: 3, games: 3, cpu: 2, online: 1, finished: 0, humanWins: 0, avgPlayers: 3, avgMinutes: null, avgTurns: null } }, 'k', Date.parse('2026-12-15T10:00:00Z'));
  expect(html.indexOf('Games per day')).toBeLessThan(html.indexOf('Last 7 days'));
  expect(html).toContain('Unique players per day');
  expect(html).toContain('0 different in 30 days');
  expect(html.match(/class="hit"/g)).toHaveLength(60);
  expect(html).toContain('2026-12-15: 3 games started');
});

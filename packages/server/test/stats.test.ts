import { describe, expect, it } from 'vitest';
import { handle, join, newRoom, takeStats } from '../src/room';
import { addDays, dayOf, lastDays, parseBeacon, type Summary } from '../src/stats';
import { statsPage } from '../src/statsView';

const UUID = '3f1c2a9e-1111-4a2b-9c3d-0123456789ab';

describe('beacons', () => {
  it('accepts visits and CPU game starts and finishes', () => {
    expect(parseBeacon({ t: 'visit', device: UUID })).toEqual({ t: 'visit', device: UUID });
    expect(parseBeacon({ t: 'start', id: UUID, players: 4 })).toEqual({ t: 'start', id: `cpu-${UUID}`, mode: 'cpu', players: 4, humans: 1 });
    expect(parseBeacon({ t: 'start', id: UUID, players: 7, device: UUID })).toMatchObject({ people: [{ device: UUID, seat: 'you' }] });
    expect(parseBeacon({ t: 'finish', id: UUID, won: true, turns: 31 })).toEqual({ t: 'finish', id: `cpu-${UUID}`, won: true, turns: 31, winner: 'you' });
  });

  it('refuses anything else', () => {
    for (const b of [null, 'x', {}, { t: 'visit', device: 'a b' }, { t: 'start', id: UUID, players: 8 }, { t: 'finish', id: UUID, won: 'yes', turns: 3 }, { t: 'room' }, { t: 'start', id: '<script>', players: 3 }])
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

it('labels devices and names players', async () => {
  const { deviceLabel, playerName } = await import('../src/stats');
  expect(deviceLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1')).toBe('iPhone Safari');
  expect(deviceLabel('Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36')).toBe('Android Chrome');
  expect(playerName({ device: UUID, name: null, label: 'iPhone Safari', place: 'Los Angeles, California, US' })).toBe('iPhone Safari, Los Angeles #3f1c');
  expect(playerName({ device: UUID, name: 'Adam', label: 'iPhone Safari', place: null })).toBe('Adam #3f1c');
});

function summary(over: Partial<Summary> = {}): Summary {
  const days = lastDays(30, Date.parse('2026-12-17T15:00:00Z')).map((day) => ({ day, visitors: 0, started: 0, finished: 0, cpuGames: 0, onlineGames: 0 }));
  return { source: '', campaigns: [], today: '2026-12-17', days, funnel: { visited: 0, started: 0, finished: 0 }, groups: [], players: [], ...over };
}

it('counts days in Eastern time', () => {
  expect(dayOf(Date.parse('2026-12-17T04:30:00Z'))).toBe('2026-12-16'); // 11:30 PM Dec 16 in New York
  expect(dayOf(Date.parse('2026-12-17T05:30:00Z'))).toBe('2026-12-17');
  expect(dayOf(Date.parse('2026-07-04T03:30:00Z'))).toBe('2026-07-03'); // summer: UTC-4
  expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  const d = lastDays(30, Date.parse('2026-12-17T15:00:00Z'));
  expect([d[0], d[29], d.length]).toEqual(['2026-11-18', '2026-12-17', 30]);
});

it('renders the dashboard, empty or not', () => {
  expect(statsPage(summary())).toContain('Nobody has played yet');
  const s = summary({
    funnel: { visited: 40, started: 22, finished: 15 },
    groups: [{ label: 'All games', kind: 'all', games: 3, finished: 2, wins: 1, avgTurns: 30, avgMinutes: 12 }],
    players: [{ device: UUID, name: '<b>Sam</b>', label: 'iPhone Safari', place: 'Austin, Texas, US', lastDay: '2026-12-16', games: 3, cpu: 2, online: 1, finished: 2, wins: 1 }],
  });
  s.days[29]!.cpuGames = 2;
  s.days[29]!.onlineGames = 1;
  const html = statsPage(s, 'k');
  expect(html).toContain('NOV 18 – DEC 17 · ET');
  expect(html).toContain('55%'); // 22 of 40 started
  expect(html).toContain('68%'); // 15 of 22 finished
  expect(html).toContain('Yesterday');
  expect(html).toContain('&lt;b&gt;Sam&lt;/b&gt;');
  expect(html).not.toContain('<b>Sam</b>');
  expect(html.match(/class="plot"/g)).toHaveLength(3);
});

import { expect, it } from 'vitest';
import { database } from './statsDatabase';
import { parseBeacon } from '../src/stats';
import { playerPage, statsPage } from '../src/statsView';

const now = Date.parse('2026-12-19T17:00:00Z');
const day = 86400000;
const account = 'a3f20000-0000-0000-0000-0123456789ab';
const phone = 'device111';
const laptop = 'device222';

it('merges visits and games by account, preserving first-touch campaign filters across browsers', () => {
  const { open } = database();
  const stats = open();
  stats.record({ t: 'visit', device: phone, account, campaign: 'k8x2m', label: 'iPhone Safari' }, now - day);
  for (const device of [phone, laptop, phone]) stats.record({ t: 'visit', device, account }, now);
  stats.record({ t: 'start', id: 'solo', mode: 'cpu', players: 3, humans: 1, people: [{ device: phone, seat: 'you', account }] }, now);
  // A short game still counts in analytics even though it doesn't earn points.
  stats.record({ t: 'finish', id: 'solo', won: true, winner: 'you', turns: 6 }, now + 100);
  stats.record({ t: 'start', id: 'shared', mode: 'online', players: 3, humans: 2,
    people: [{ device: laptop, seat: '1', account }, { device: phone, seat: '2', account }] }, now + 200);
  stats.record({ t: 'finish', id: 'shared', won: true, winner: '2', turns: 7 }, now + 300);
  const fresh = open();
  const s = fresh.summary(2, now);
  expect(s.days.map(d => d.visitors)).toEqual([1, 1]);
  expect(s.funnel).toEqual({ visited: 1, started: 1, finished: 1 });
  expect(s.players).toHaveLength(1);
  expect(s.players[0]).toMatchObject({ account, deviceCount: 2, activeDays: 2, games: 2, cpu: 1, online: 1, finished: 2, wins: 2 });
  expect(fresh.summary(2, now, 'none').players[0]).toMatchObject({ games: 1, deviceCount: 1 });
  expect(fresh.summary(2, now, 'k8x2m').players[0]).toMatchObject({ games: 2, deviceCount: 1 });
  const p = fresh.player(account, true)!;
  expect(p.totals).toEqual({ games: 2, finished: 2, wins: 2, activeDays: 2 });
  expect(p.days).toEqual(['2026-12-19', '2026-12-18']);
  expect(p.games).toHaveLength(2);
  expect(p.devices).toHaveLength(2);
  expect(fresh.player(phone)).toBeNull();
  expect(statsPage(s)).toContain('Guest #A3F2');
  expect(statsPage(s)).toContain('player=a%3A' + account);
  expect(playerPage({ ...p, name: '<River>' }, '')).toContain('&lt;River&gt; #A3F2');
});

it('only replaces the guest visit for the current opening and isolates other accounts on a shared browser', () => {
  const stats = database().open();
  const visit = { t: 'visit' as const, device: phone, opening: 'page1234' };
  stats.record(visit, now);
  stats.record({ ...visit, account }, now);
  expect(stats.summary(1, now).funnel.visited).toBe(1);
  expect(stats.player(phone)).toBeNull();
  stats.record({ ...visit, account: phone, name: 'Member' }, now);
  stats.record({ ...visit, opening: 'page5678' }, now);
  stats.record({ ...visit, account }, now);
  stats.record({ t: 'start', id: 'guest', mode: 'cpu', humans: 1, players: 3, people: [{ device: phone, seat: 'you' }] }, now);
  stats.record({ ...visit, opening: 'page5678', account }, now);
  expect(stats.summary(1, now).funnel.visited).toBe(3);
  expect(stats.player(phone)).toMatchObject({ name: null, totals: { games: 1 } });
  expect(stats.player(phone, true)?.totals.games).toBe(0);
  expect(stats.player(account, true)?.totals.games).toBe(0);
  stats.record(visit, now + day);
  stats.record({ ...visit, opening: 'page5678' }, now + day);
  stats.record({ ...visit, opening: 'page5678', account }, now + day);
  expect(stats.summary(1, now + day).funnel.visited).toBe(2);
});

it('keeps historical guest visits separate and computes all-time totals beyond list limits', () => {
  const stats = database().open();
  stats.record({ t: 'visit', device: laptop }, now - 130 * day);
  for (let i = 0; i < 105; i++) {
    stats.record({ t: 'visit', device: laptop, account }, now - day * i);
    stats.record({ t: 'start', id: String(i), mode: 'cpu', humans: 1, players: 4, people: [{ device: laptop, seat: 'you', account }] }, now - day * i);
  }
  const p = stats.player(account, true)!;
  expect(p.days).toHaveLength(60);
  expect(p.games).toHaveLength(100);
  expect(p.totals).toMatchObject({ games: 105, activeDays: 105 });
  expect(stats.player(laptop)?.days).toHaveLength(1);
  expect(stats.summary(30, now).players).toHaveLength(1);
});

it('accepts the opening ID but never takes account IDs from browser events', () => {
  expect(parseBeacon({ t: 'visit', device: phone, opening: 'page1234', account })).toEqual({ t: 'visit', device: phone, opening: 'page1234' });
  expect(parseBeacon({ t: 'start', device: phone, id: 'game1234', players: 4, account })).toMatchObject({ people: [{ device: phone, seat: 'you' }] });
  const start = parseBeacon({ t: 'start', device: phone, id: 'game1234', players: 4, account });
  expect(start?.t === 'start' && start.people?.[0]?.account).toBeUndefined();
});

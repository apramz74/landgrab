import { createRequire } from 'node:module';
import { expect, it, vi } from 'vitest';
import { isCampaignCode } from '../src/protocol';
import { parseBeacon } from '../src/stats';
import type { Env } from '../src/worker';
import { Stats } from '../src/statsStore';
import { statsPage } from '../src/statsView';

vi.mock('cloudflare:workers', () => ({
  DurableObject: class {
    constructor(protected ctx: DurableObjectState) {}
  },
}));

// Exercise the real storage queries with SQLite, without a Cloudflare account.
function database() {
  const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite');
  const db = new DatabaseSync(':memory:');
  const sql = {
    exec(q: string, ...args: unknown[]) {
      if (q.includes('CREATE TABLE IF NOT EXISTS campaigns')) return db.exec(q);
      const rows = db.prepare(q).all(...args);
      return Object.assign(rows, { rowsWritten: db.prepare('SELECT changes() AS n').get().n, toArray: () => rows, one: () => rows[0] });
    },
  };
  return { db, open: () => new Stats({ storage: { sql } } as unknown as DurableObjectState, {} as Env) };
}

const now = Date.parse('2026-12-19T17:00:00Z');
const yesterday = now - 86400000;
const ig = 'k8x2m';

it('separates registered short links from room codes, normal routes and untrusted names', () => {
  expect(isCampaignCode(ig)).toBe(true);
  for (const value of ['ABCD', 'join', 'cpu', 'stats', 'abcde', 'a2b3c4', '/a2b3c', '<img>', null]) {
    expect(isCampaignCode(value)).toBe(false);
  }
  const visit = { t: 'visit', device: 'device100' };
  expect(parseBeacon({ ...visit, campaign: ig })).toEqual({ ...visit, campaign: ig });
  expect(parseBeacon({ ...visit, campaign: 'IG Stories' })).toEqual(visit);
  const stats = database().open();
  const result = stats.createCampaign('  My   <Launch> ');
  if ('error' in result) throw new Error(result.error);
  expect(isCampaignCode(result.code)).toBe(true);
  expect(stats.createCampaign('my <launch>')).toHaveProperty('error');
  expect(stats.createCampaign('Unattributed')).toHaveProperty('error');
  expect(stats.createCampaign(' ')).toHaveProperty('error');
  const s = stats.summary(30, now, result.code);
  expect(s.campaigns[0]).toEqual({ code: result.code, name: 'My <Launch>', deletedAt: null });
  expect(s.funnel).toEqual({ visited: 0, started: 0, finished: 0 });
  expect(statsPage(s)).toContain('My &lt;Launch&gt;');
  expect(statsPage(s)).not.toContain('My <Launch>');
});

it('keeps legacy visitors unattributed and never rewrites a first visit', () => {
  const { db, open } = database();
  db.exec(`CREATE TABLE devices (device TEXT PRIMARY KEY, first_day TEXT NOT NULL);
    INSERT INTO devices VALUES ('existing', '2026-12-18');
    CREATE TABLE visits (day TEXT NOT NULL, device TEXT NOT NULL, PRIMARY KEY(day, device));
    INSERT INTO visits VALUES ('2026-12-18', 'existing');`);
  const stats = open();
  stats.record({ t: 'visit', device: 'existing', campaign: ig }, now);
  stats.record({ t: 'visit', device: 'unknown1', campaign: 'z2z3x' }, now);
  stats.record({ t: 'visit', device: 'firstone', campaign: ig }, yesterday);
  stats.record({ t: 'visit', device: 'firstone' }, now);
  const second = stats.createCampaign('Other launch');
  if ('error' in second) throw new Error(second.error);
  stats.record({ t: 'visit', device: 'firstone', campaign: second.code }, now);
  const fresh = open();
  expect(fresh.summary(2, now).campaigns).toHaveLength(2);
  expect(fresh.summary(2, now).funnel.visited).toBe(3);
  expect(fresh.summary(2, now, 'none').days.map(d => d.visitors)).toEqual([1, 2]);
  expect(fresh.summary(2, now, ig).days.map(d => d.visitors)).toEqual([1, 1]);
  expect(fresh.summary(2, now, second.code).funnel.visited).toBe(0);
  expect(fresh.player('firstone')?.campaignName).toBe('IG Stories Launch');
});

it('counts each multiplayer game once per participating source and preserves all games', () => {
  const stats = database().open();
  const people = ['device001','device002','device003'].map((device, i) => ({ device, seat: String(i) }));
  for (const [i, p] of people.entries()) stats.record({ t: 'visit', device: p.device, campaign: i < 2 ? ig : undefined }, now);
  stats.record({ t: 'visit', device: 'device004', campaign: ig }, now);
  stats.record({ t: 'start', id: 'shared', mode: 'online', players: 3, humans: 3, people }, now);
  stats.record({ t: 'finish', id: 'shared', won: true, turns: 27, winner: '1' }, now + 60000);
  stats.record({ t: 'start', id: 'solo', mode: 'cpu', players: 4, humans: 1, people: [people[0]!] }, now);
  stats.record({ t: 'start', id: 'private', mode: 'cpu', players: 4, humans: 1 }, now);
  const s = stats.summary(1, now, ig);
  expect(s.funnel).toEqual({ visited: 3, started: 2, finished: 2 });
  const links = statsPage(s).split('<details open>')[1]!.split('</details>')[0]!;
  expect(links).not.toMatch(/Visitors|Started|Finished/i);
  expect(links).toContain('Delete link for IG Stories Launch');
  expect(links).toContain('Copy link for IG Stories Launch');
  expect(s.days[0]).toMatchObject({ visitors: 3, started: 2, finished: 2, onlineGames: 1, cpuGames: 1 });
  expect(s.groups[0]).toMatchObject({ games: 2, finished: 1, avgTurns: 27, avgMinutes: 1 });
  expect(s.players.map(p => p.device).sort()).toEqual(['device001','device002','device004']);
  expect(stats.summary(1, now, 'none').funnel).toEqual({ visited: 1, started: 1, finished: 1 });
  expect(stats.summary(1, now).groups[0]?.games).toBe(3);
  expect(stats.summary(1, now + 86400000, ig).funnel).toMatchObject({ visited: 0, started: 0, finished: 0 });
});

it('retires a launch link across restarts without losing history or assigning new browsers', () => {
  const { open } = database();
  const stats = open();
  stats.record({ t: 'visit', device: 'original', campaign: ig }, yesterday);
  stats.record({ t: 'start', id: 'one', mode: 'cpu', players: 3, humans: 1, people: [{ device: 'original', seat: 'you' }] }, yesterday);
  expect(stats.deleteCampaignLink(ig)).toBe(true);
  expect(stats.deleteCampaignLink(ig)).toBe(false);
  const fresh = open();
  fresh.record({ t: 'visit', device: 'original' }, now);
  fresh.record({ t: 'visit', device: 'newcomer', campaign: ig }, now);
  const s = fresh.summary(2, now, ig);
  expect(s.source).toBe(ig);
  expect(s.funnel).toEqual({ visited: 1, started: 1, finished: 0 });
  expect(s.days.map(d => d.visitors)).toEqual([1, 1]);
  expect(fresh.summary(2, now, 'none').players.map(p => p.device)).toEqual(['newcomer']);
  expect(fresh.player('original')?.campaignName).toBe('IG Stories Launch');
  const html = statsPage(s);
  expect(html).toContain('IG Stories Launch (deleted)');
  expect(html).toContain('No campaign links yet');
  expect(html).not.toContain('wheel-deal.pages.dev/' + ig);
  expect(fresh.createCampaign('IG Stories Launch')).toHaveProperty('error');
});

it('removes unused links from the picker and leaves other links active', () => {
  const { open } = database();
  const stats = open();
  const result = stats.createCampaign('Scratch');
  if ('error' in result) throw new Error(result.error);
  expect(stats.deleteCampaignLink(result.code)).toBe(true);
  const fresh = open();
  const s = fresh.summary(30, now, result.code);
  expect(s.source).toBe('');
  expect(s.campaigns.map(c => c.code)).toEqual([ig]);
  expect(statsPage(s)).not.toContain('Scratch');
  fresh.record({ t: 'visit', device: 'newcomer', campaign: ig }, now);
  expect(fresh.summary(30, now, ig).funnel.visited).toBe(1);
});

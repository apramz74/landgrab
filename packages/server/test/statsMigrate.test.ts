import { expect, it } from 'vitest';
import { createRequire } from 'node:module';

// Plain SQLite stands in for the Durable Object's storage. (Loaded this way because Vite doesn't know node:sqlite.)
const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite') as {
  DatabaseSync: new (path: string) => { exec(sql: string): void; prepare(sql: string): { all(...a: unknown[]): unknown[] } };
};
import { migrateToEasternDays } from '../src/statsMigrate';

it('moves stored UTC days to Eastern days, once', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE devices (device TEXT PRIMARY KEY, first_day TEXT NOT NULL, last_day TEXT);
    CREATE TABLE visits (day TEXT NOT NULL, device TEXT NOT NULL, PRIMARY KEY (day, device));
    CREATE TABLE games (id TEXT PRIMARY KEY, day TEXT NOT NULL, started_at INTEGER NOT NULL);
    CREATE TABLE plays (game_id TEXT NOT NULL, device TEXT NOT NULL, seat TEXT NOT NULL, PRIMARY KEY (game_id, device));`);
  const run = (q: string, ...a: (string | number | null)[]) => db.prepare(q).all(...a) as Record<string, any>[];
  // a: played at 02:00 UTC Dec 16 = 9 PM Dec 15 Eastern. b: same UTC date, no game. c: played 15:00 UTC.
  run("INSERT INTO devices VALUES ('a', '2026-12-16', '2026-12-16'), ('b', '2026-12-16', '2026-12-16'), ('c', '2026-12-16', '2026-12-16')");
  run("INSERT INTO visits VALUES ('2026-12-16', 'a'), ('2026-12-16', 'b'), ('2026-12-16', 'c')");
  run("INSERT INTO games VALUES ('g1', '2026-12-16', ?), ('g2', '2026-12-16', ?)", Date.parse('2026-12-16T02:00:00Z'), Date.parse('2026-12-16T15:00:00Z'));
  run("INSERT INTO plays VALUES ('g1', 'a', 'you'), ('g2', 'c', 'you')");
  migrateToEasternDays(run);
  expect(run('SELECT id, day FROM games ORDER BY id')).toEqual([{ id: 'g1', day: '2026-12-15' }, { id: 'g2', day: '2026-12-16' }]);
  expect(run('SELECT device, day FROM visits ORDER BY device')).toEqual([
    { device: 'a', day: '2026-12-15' },
    { device: 'b', day: '2026-12-16' },
    { device: 'c', day: '2026-12-16' },
  ]);
  expect(run("SELECT first_day, last_day FROM devices WHERE device = 'a'")).toEqual([{ first_day: '2026-12-15', last_day: '2026-12-15' }]);
  // A second run changes nothing.
  run("INSERT INTO visits VALUES ('2026-12-16', 'a')");
  migrateToEasternDays(run);
  expect(run("SELECT COUNT(*) AS n FROM visits WHERE device = 'a'")).toEqual([{ n: 2 }]);
});

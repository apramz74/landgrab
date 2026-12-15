// One Durable Object (named "global") that keeps the usage numbers in its SQLite storage.
// Free-plan friendly: a visit is two small writes, a game two more. See stats.ts for what is kept.

import { DurableObject } from 'cloudflare:workers';
import { dayOf, type DayRow, type StatEvent, type Summary } from './stats';

export class Stats extends DurableObject<object> {
  constructor(ctx: DurableObjectState, env: object) {
    super(ctx, env);
    ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS devices (device TEXT PRIMARY KEY, first_day TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS visits (day TEXT NOT NULL, device TEXT NOT NULL, PRIMARY KEY (day, device));
      CREATE TABLE IF NOT EXISTS rooms (day TEXT PRIMARY KEY, n INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS games (
        id TEXT PRIMARY KEY, mode TEXT NOT NULL, players INTEGER NOT NULL, humans INTEGER NOT NULL,
        day TEXT NOT NULL, started_at INTEGER NOT NULL, finished_at INTEGER, won INTEGER, turns INTEGER
      );
      CREATE INDEX IF NOT EXISTS games_day ON games (day);
    `);
  }

  record(e: StatEvent, now = Date.now()) {
    const sql = this.ctx.storage.sql;
    const day = dayOf(now);
    switch (e.t) {
      case 'visit':
        sql.exec('INSERT OR IGNORE INTO devices (device, first_day) VALUES (?, ?)', e.device, day);
        sql.exec('INSERT OR IGNORE INTO visits (day, device) VALUES (?, ?)', day, e.device);
        return;
      case 'room':
        sql.exec('INSERT INTO rooms (day, n) VALUES (?, 1) ON CONFLICT (day) DO UPDATE SET n = n + 1', day);
        return;
      case 'start':
        sql.exec(
          'INSERT OR IGNORE INTO games (id, mode, players, humans, day, started_at) VALUES (?, ?, ?, ?, ?, ?)',
          e.id, e.mode, e.players, e.humans, day, now,
        );
        return;
      case 'finish':
        sql.exec('UPDATE games SET finished_at = ?, won = ?, turns = ? WHERE id = ? AND finished_at IS NULL', now, e.won ? 1 : 0, e.turns, e.id);
        return;
    }
  }

  summary(days = 30, now = Date.now()): Summary {
    const sql = this.ctx.storage.sql;
    const since = dayOf(now - (days - 1) * 86_400_000);
    const byDay = new Map<string, DayRow>();
    const row = (day: string) => {
      let r = byDay.get(day);
      if (!r) byDay.set(day, (r = { day, visitors: 0, newVisitors: 0, rooms: 0, cpuStarted: 0, onlineStarted: 0, finished: 0, avgPlayers: null, avgMinutes: null }));
      return r;
    };
    for (const r of sql.exec<{ day: string; n: number }>('SELECT day, COUNT(*) AS n FROM visits WHERE day >= ? GROUP BY day', since)) row(r.day).visitors = r.n;
    for (const r of sql.exec<{ day: string; n: number }>('SELECT first_day AS day, COUNT(*) AS n FROM devices WHERE first_day >= ? GROUP BY first_day', since)) row(r.day).newVisitors = r.n;
    for (const r of sql.exec<{ day: string; n: number }>('SELECT day, n FROM rooms WHERE day >= ?', since)) row(r.day).rooms = r.n;
    for (const r of sql.exec<{ day: string; cpu: number; online: number; finished: number; players: number; ms: number | null }>(
      `SELECT day, SUM(mode = 'cpu') AS cpu, SUM(mode = 'online') AS online, COUNT(finished_at) AS finished,
              AVG(players) AS players, AVG(finished_at - started_at) AS ms
       FROM games WHERE day >= ? GROUP BY day`,
      since,
    )) {
      Object.assign(row(r.day), { cpuStarted: r.cpu, onlineStarted: r.online, finished: r.finished, avgPlayers: r.players, avgMinutes: r.ms === null ? null : r.ms / 60_000 });
    }
    const g = sql
      .exec<{ games: number; cpu: number; online: number; finished: number; wins: number; players: number | null; ms: number | null; turns: number | null }>(
        `SELECT COUNT(*) AS games, COALESCE(SUM(mode = 'cpu'), 0) AS cpu, COALESCE(SUM(mode = 'online'), 0) AS online,
                COUNT(finished_at) AS finished, COALESCE(SUM(won), 0) AS wins, AVG(players) AS players,
                AVG(finished_at - started_at) AS ms, AVG(turns) AS turns FROM games`,
      )
      .one();
    const visitors = sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM devices').one().n;
    return {
      days: [...byDay.values()].sort((a, b) => (a.day < b.day ? 1 : -1)),
      total: {
        visitors,
        games: g.games,
        cpu: g.cpu,
        online: g.online,
        finished: g.finished,
        humanWins: g.wins,
        avgPlayers: g.players,
        avgMinutes: g.ms === null ? null : g.ms / 60_000,
        avgTurns: g.turns,
      },
    };
  }
}

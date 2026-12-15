// One Durable Object (named "global") that keeps the usage numbers in its SQLite storage.
// Free-plan friendly: a visit is two small writes, a game two more. See stats.ts for what is kept.

import { DurableObject } from 'cloudflare:workers';
import { dayOf, type DayRow, type PlayerDetail, type PlayerRow, type StatEvent, type Summary } from './stats';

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
      CREATE TABLE IF NOT EXISTS plays (game_id TEXT NOT NULL, device TEXT NOT NULL, seat TEXT NOT NULL, PRIMARY KEY (game_id, device));
      CREATE INDEX IF NOT EXISTS plays_device ON plays (device);
    `);
    // Columns added after the first version.
    const add = (table: string, col: string, type: string) => {
      const has = ctx.storage.sql.exec<{ name: string }>(`PRAGMA table_info(${table})`).toArray().some((c) => c.name === col);
      if (!has) ctx.storage.sql.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`);
    };
    add('devices', 'last_day', 'TEXT');
    add('devices', 'name', 'TEXT');
    add('devices', 'label', 'TEXT');
    add('devices', 'place', 'TEXT');
    add('games', 'winner', 'TEXT');
  }

  private seen(device: string, day: string, info: { name?: string; label?: string; place?: string } = {}) {
    this.ctx.storage.sql.exec(
      `INSERT INTO devices (device, first_day, last_day, name, label, place) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (device) DO UPDATE SET last_day = excluded.last_day, name = COALESCE(excluded.name, name),
         label = COALESCE(excluded.label, label), place = COALESCE(excluded.place, place)`,
      device, day, day, info.name ?? null, info.label ?? null, info.place ?? null,
    );
  }

  record(e: StatEvent, now = Date.now()) {
    const sql = this.ctx.storage.sql;
    const day = dayOf(now);
    switch (e.t) {
      case 'visit':
        this.seen(e.device, day, e);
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
        for (const p of e.people ?? []) {
          sql.exec('INSERT OR IGNORE INTO plays (game_id, device, seat) VALUES (?, ?, ?)', e.id, p.device, p.seat);
          this.seen(p.device, day, { name: p.name });
        }
        return;
      case 'finish':
        sql.exec('UPDATE games SET finished_at = ?, won = ?, turns = ?, winner = ? WHERE id = ? AND finished_at IS NULL', now, e.won ? 1 : 0, e.turns, e.winner ?? null, e.id);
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
    const players = sql.exec<PlayerRow>(`${PLAYER_SQL} ORDER BY COALESCE(d.last_day, d.first_day) DESC, games DESC LIMIT 200`).toArray();
    const unique = (n: number) => sql.exec<{ n: number }>('SELECT COUNT(DISTINCT device) AS n FROM visits WHERE day >= ?', dayOf(now - (n - 1) * 86_400_000)).one().n;
    return {
      unique7: unique(7),
      unique30: unique(30),
      players,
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

  player(device: string): PlayerDetail | null {
    const sql = this.ctx.storage.sql;
    const row = sql.exec<PlayerRow>(`${PLAYER_SQL} WHERE d.device = ?`, device).toArray()[0];
    if (!row) return null;
    const days = sql.exec<{ day: string }>('SELECT day FROM visits WHERE device = ? ORDER BY day DESC LIMIT 60', device).toArray().map((r) => r.day);
    const games = sql
      .exec<PlayerDetail['games'][number]>(
        `SELECT g.started_at AS startedAt, g.finished_at AS finishedAt, g.mode, g.players, g.turns,
                CASE WHEN g.finished_at IS NULL THEN NULL WHEN g.winner = p.seat THEN 1 ELSE 0 END AS won
         FROM plays p JOIN games g ON g.id = p.game_id WHERE p.device = ? ORDER BY g.started_at DESC LIMIT 100`,
        device,
      )
      .toArray();
    return { ...row, days, games };
  }
}

const PLAYER_SQL = `
  SELECT d.device, d.name, d.label, d.place, d.first_day AS firstDay, COALESCE(d.last_day, d.first_day) AS lastDay,
    (SELECT COUNT(*) FROM visits v WHERE v.device = d.device) AS daysActive,
    (SELECT COUNT(*) FROM plays p WHERE p.device = d.device) AS games,
    (SELECT COUNT(*) FROM plays p JOIN games g ON g.id = p.game_id WHERE p.device = d.device AND g.mode = 'online') AS online,
    (SELECT COUNT(*) FROM plays p JOIN games g ON g.id = p.game_id WHERE p.device = d.device AND g.finished_at IS NOT NULL) AS finished,
    (SELECT COUNT(*) FROM plays p JOIN games g ON g.id = p.game_id WHERE p.device = d.device AND g.winner = p.seat) AS wins
  FROM devices d`;

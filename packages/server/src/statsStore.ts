// One Durable Object (named "global") that keeps the usage numbers in its SQLite storage.
// Free-plan friendly: a visit is two small writes, a game two more. See stats.ts for what is kept.

import type { Env } from './worker';
import { DurableObject } from 'cloudflare:workers';
import { migrateToEasternDays } from './statsMigrate';
import { dayOf, lastDays, type DayStat, type GroupStat, type PlayerDetail, type PlayerGame, type PlayerRow, type StatEvent, type Summary } from './stats';

export class Stats extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS pending_scores (id TEXT PRIMARY KEY);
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
    add('games', 'level', 'TEXT');
    add('plays', 'account', 'TEXT');
    add('plays', 'departed', 'INTEGER DEFAULT 0');
    add('games', 'winner', 'TEXT');
    // Days used to be UTC: move what's stored to Eastern days, once.
    migrateToEasternDays((q, ...args) => ctx.storage.sql.exec(q, ...args).toArray());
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
        if (
          !sql.exec(
            'INSERT OR IGNORE INTO games (id, mode, players, humans, day, started_at, level) VALUES (?, ?, ?, ?, ?, ?, ?)',
            e.id,
            e.mode,
            e.players,
            e.humans,
            day,
            now,
            e.level ?? null,
          ).rowsWritten
        )
          return;
        for (const p of e.people ?? []) {
          sql.exec('INSERT OR IGNORE INTO plays (game_id, device, seat, account) VALUES (?, ?, ?, ?)', e.id, p.device, p.seat, p.account ?? null);
          this.seen(p.device, day, { name: p.name });
        }
        return;
      case 'finish':
        if (
          !sql.exec(
            'UPDATE games SET finished_at = ?, won = ?, turns = ?, winner = ? WHERE id = ? AND finished_at IS NULL',
            now,
            e.won ? 1 : 0,
            e.turns,
            e.winner ?? null,
            e.id,
          ).rowsWritten
        )
          return;
        for (const seat of e.left ?? []) sql.exec('UPDATE plays SET departed=1 WHERE game_id=? AND seat=?', e.id, seat);
        const results = this.results(null, e.id).filter((r) => r.account);
        if (results.length) {
          sql.exec('INSERT OR IGNORE INTO pending_scores VALUES (?)', e.id);
          // Persist the retry before trying immediate delivery. League deduplicates by game.
          this.ctx.waitUntil(this.deliver(e.id, results));
        }
        return;
    }
  }

  private async deliver(id: string, results: import('./points').Result[]) {
    if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(Date.now() + 30000);
    try {
      await this.env.LEAGUE.get(this.env.LEAGUE.idFromName('global')).record(results);
      this.ctx.storage.sql.exec('DELETE FROM pending_scores WHERE id=?', id);
    } catch {
      // The alarm retries from the original Stats rows.
    }
  }

  async alarm() {
    const pending = this.ctx.storage.sql.exec<{ id: string }>('SELECT id FROM pending_scores LIMIT 25').toArray();
    if (!pending.length) return;
    await this.ctx.storage.setAlarm(Date.now() + 30000);
    for (const { id } of pending) await this.deliver(id, this.results(null, id));
  }

  results(device: string | null, game?: string) {
    return this.ctx.storage.sql
      .exec<import('./points').Result>(
        `
    SELECT g.id,p.device,p.account,g.finished_at AS at,g.turns,g.level,
    g.humans<2 AS cpu,coalesce(g.winner=p.seat,case when g.mode='cpu' then g.won else 0 end) AS won
    FROM plays p JOIN games g ON p.game_id=g.id
    WHERE g.finished_at IS NOT NULL AND g.turns>=8 AND NOT p.departed AND ${device ? 'p.device=? AND p.account IS NULL' : 'g.id=?'}
    ORDER BY g.finished_at`,
        device ?? game!,
      )
      .toArray();
  }

  summary(n = 30, now = Date.now()): Summary {
    const sql = this.ctx.storage.sql;
    const days = lastDays(n, now);
    const since = days[0]!;
    const by = new Map<string, DayStat>(days.map((day) => [day, { day, visitors: 0, started: 0, finished: 0, cpuGames: 0, onlineGames: 0 }]));
    const at = (day: string) => by.get(day);
    for (const r of sql.exec<{ day: string; n: number }>('SELECT day, COUNT(*) AS n FROM visits WHERE day >= ? GROUP BY day', since)) {
      const d = at(r.day);
      if (d) d.visitors = r.n;
    }
    for (const r of sql.exec<{ day: string; cpu: number; online: number }>(
      "SELECT day, SUM(mode = 'cpu') AS cpu, SUM(mode = 'online') AS online FROM games WHERE day >= ? GROUP BY day",
      since,
    )) {
      const d = at(r.day);
      if (d) Object.assign(d, { cpuGames: r.cpu, onlineGames: r.online });
    }
    for (const r of sql.exec<{ day: string; started: number; finished: number }>(
      `SELECT g.day AS day, COUNT(DISTINCT p.device) AS started,
              COUNT(DISTINCT CASE WHEN g.finished_at IS NOT NULL THEN p.device END) AS finished
       FROM plays p JOIN games g ON g.id = p.game_id WHERE g.day >= ? GROUP BY g.day`,
      since,
    )) {
      const d = at(r.day);
      if (d) Object.assign(d, { started: r.started, finished: r.finished });
    }
    const visited = sql.exec<{ n: number }>('SELECT COUNT(DISTINCT device) AS n FROM visits WHERE day >= ?', since).one().n;
    const f = sql
      .exec<{ started: number; finished: number }>(
        `SELECT COUNT(DISTINCT p.device) AS started, COUNT(DISTINCT CASE WHEN g.finished_at IS NOT NULL THEN p.device END) AS finished
         FROM plays p JOIN games g ON g.id = p.game_id WHERE g.day >= ?`,
        since,
      )
      .one();

    type Agg = { mode: string; players: number; n: number; fin: number; wins: number; turns: number | null; ms: number | null };
    const aggs = sql
      .exec<Agg>(
        `SELECT mode, players, COUNT(*) AS n, COUNT(finished_at) AS fin, COALESCE(SUM(CASE WHEN finished_at IS NOT NULL THEN won END), 0) AS wins,
                SUM(CASE WHEN finished_at IS NOT NULL THEN turns END) AS turns, SUM(finished_at - started_at) AS ms
         FROM games WHERE day >= ? GROUP BY mode, players`,
        since,
      )
      .toArray();
    const group = (label: string, keep: (a: Agg) => boolean, kind?: GroupStat['kind']): GroupStat => {
      const rows = aggs.filter(keep);
      const sum = (k: 'n' | 'fin' | 'wins' | 'turns' | 'ms') => rows.reduce((t, r) => t + (r[k] ?? 0), 0);
      const fin = sum('fin');
      return {
        label,
        ...(kind ? { kind } : {}),
        games: sum('n'),
        finished: fin,
        wins: sum('wins'),
        avgTurns: fin ? sum('turns') / fin : null,
        avgMinutes: fin ? sum('ms') / fin / 60_000 : null,
      };
    };
    const groups = [
      group('All games', () => true, 'all'),
      group('vs CPU', (a) => a.mode === 'cpu', 'cpu'),
      group('Online', (a) => a.mode === 'online', 'online'),
      ...[2, 3, 4, 5].map((k) => group(`${k} players`, (a) => a.players === k)),
    ];

    const players = sql
      .exec<PlayerRow>(
        `SELECT d.device AS device, d.name AS name, d.label AS label, d.place AS place, COALESCE(d.last_day, d.first_day) AS lastDay,
                COUNT(g.id) AS games, COALESCE(SUM(g.mode = 'cpu'), 0) AS cpu, COALESCE(SUM(g.mode = 'online'), 0) AS online,
                COUNT(g.finished_at) AS finished, COALESCE(SUM(g.finished_at IS NOT NULL AND g.winner = p.seat), 0) AS wins
         FROM devices d LEFT JOIN plays p ON p.device = d.device LEFT JOIN games g ON g.id = p.game_id AND g.day >= ?
         WHERE COALESCE(d.last_day, d.first_day) >= ? OR g.id IS NOT NULL
         GROUP BY d.device ORDER BY lastDay DESC, games DESC LIMIT 500`,
        since,
        since,
      )
      .toArray();

    return { today: days[n - 1]!, days: [...by.values()], funnel: { visited, started: f.started, finished: f.finished }, groups, players };
  }

  player(device: string): PlayerDetail | null {
    const sql = this.ctx.storage.sql;
    const row = sql
      .exec<Omit<PlayerDetail, 'games' | 'days'>>(
        'SELECT device, name, label, place, first_day AS firstDay, COALESCE(last_day, first_day) AS lastDay FROM devices WHERE device = ?',
        device,
      )
      .toArray()[0];
    if (!row) return null;
    const days = sql.exec<{ day: string }>('SELECT day FROM visits WHERE device = ? ORDER BY day DESC LIMIT 60', device).toArray().map((r) => r.day);
    const games = sql
      .exec<PlayerGame>(
        `SELECT g.started_at AS startedAt, g.finished_at AS finishedAt, g.mode, g.players, g.turns,
                CASE WHEN g.finished_at IS NULL THEN NULL WHEN g.winner = p.seat THEN 1 ELSE 0 END AS won
         FROM plays p JOIN games g ON g.id = p.game_id WHERE p.device = ? ORDER BY g.started_at DESC LIMIT 100`,
        device,
      )
      .toArray();
    return { ...row, days, games };
  }
}


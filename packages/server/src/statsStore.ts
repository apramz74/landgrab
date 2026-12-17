// One Durable Object (named "global") that keeps the usage numbers in its SQLite storage.
// Free-plan friendly: a visit is two small writes, a game two more. See stats.ts for what is kept.

import { DurableObject } from 'cloudflare:workers';
import { dayOf, lastDays, type DayStat, type GroupStat, type PlayerDetail, type PlayerGame, type PlayerRow, type StatEvent, type Summary } from './stats';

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
    // Days used to be UTC; games keep their start time, so move their day to Eastern once.
    // (Visits from before the switch keep their UTC day.)
    ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)');
    if (!ctx.storage.sql.exec('SELECT 1 FROM meta WHERE k = ?', 'et_days').toArray().length) {
      for (const g of ctx.storage.sql.exec<{ id: string; started_at: number }>('SELECT id, started_at FROM games').toArray()) {
        ctx.storage.sql.exec('UPDATE games SET day = ? WHERE id = ?', dayOf(g.started_at), g.id);
      }
      ctx.storage.sql.exec("INSERT INTO meta (k, v) VALUES ('et_days', '1')");
    }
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
                COUNT(*) AS games, SUM(g.mode = 'cpu') AS cpu, SUM(g.mode = 'online') AS online, COUNT(g.finished_at) AS finished,
                SUM(g.finished_at IS NOT NULL AND g.winner = p.seat) AS wins
         FROM plays p JOIN games g ON g.id = p.game_id JOIN devices d ON d.device = p.device
         WHERE g.day >= ? GROUP BY d.device ORDER BY lastDay DESC, games DESC LIMIT 500`,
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

// One Durable Object (named "global") that keeps the usage numbers in its SQLite storage.
// Free-plan friendly: a visit is two small writes, a game two more. See stats.ts for what is kept.

import type { Env } from './worker';
import { PLAYER_COUNTS } from '@landgrab/engine';
import { DurableObject } from 'cloudflare:workers';
import { migrateToEasternDays } from './statsMigrate';
import { dayOf, lastDays, type CampaignRow, type DayStat, type GroupStat, type PlayerDetail, type PlayerDevice, type PlayerGame, type PlayerRow, type StatEvent, type Summary } from './stats';

export class Stats extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS pending_scores (id TEXT PRIMARY KEY);
      CREATE TABLE IF NOT EXISTS campaigns (code TEXT PRIMARY KEY, name TEXT UNIQUE COLLATE NOCASE NOT NULL);
      INSERT OR IGNORE INTO campaigns (code, name) VALUES ('k8x2m', 'IG Stories Launch');
      CREATE TABLE IF NOT EXISTS devices (device TEXT PRIMARY KEY, first_day TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS visits (day TEXT NOT NULL, device TEXT NOT NULL, PRIMARY KEY (day, device));
      CREATE TABLE IF NOT EXISTS account_visits (
        day TEXT NOT NULL, device TEXT NOT NULL, account TEXT NOT NULL, PRIMARY KEY (day, device, account)
      );
      CREATE INDEX IF NOT EXISTS visits_device ON visits (device, day);
      CREATE INDEX IF NOT EXISTS visits_account ON account_visits (account, day);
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
    add('campaigns', 'deleted_at', 'INTEGER');
    add('devices', 'last_day', 'TEXT');
    add('devices', 'name', 'TEXT');
    add('devices', 'label', 'TEXT');
    add('devices', 'place', 'TEXT');
    add('games', 'level', 'TEXT');
    add('plays', 'account', 'TEXT');
    add('visits', 'opening', 'TEXT');
    ctx.storage.sql.exec('CREATE INDEX IF NOT EXISTS plays_account ON plays (account, game_id)');
    add('plays', 'departed', 'INTEGER DEFAULT 0');
    add('devices', 'campaign', 'TEXT');
    ctx.storage.sql.exec('CREATE INDEX IF NOT EXISTS devices_campaign ON devices (campaign, device)');
    add('games', 'winner', 'TEXT');
    // Days used to be UTC: move what's stored to Eastern days, once.
    migrateToEasternDays((q, ...args) => ctx.storage.sql.exec(q, ...args).toArray());
  }

  createCampaign(input: string): { code: string } | { error: string } {
    const name = input.replace(/\s+/g, ' ').trim();
    if (!name || name.length > 48 || /^(all traffic|unattributed)$/i.test(name)) {
      return { error: 'Choose a campaign name of 1 to 48 characters.' };
    }
    const sql = this.ctx.storage.sql;
    const existing = sql.exec<{ deleted_at: number | null }>('SELECT deleted_at FROM campaigns WHERE name = ?', name).toArray()[0];
    if (existing) {
      if (existing.deleted_at !== null) return { error: 'That name belongs to a deleted link. Choose another name.' };
      return { error: 'That campaign already exists. Copy its link or choose another name.' };
    }
    const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
    for (let i = 0; i < 8; i++) {
      const bytes = crypto.getRandomValues(new Uint8Array(5));
      const chars = [...bytes].map((n) => alphabet[n % alphabet.length]!);
      if (!chars.some((c) => /[2-9]/.test(c))) chars[1] = String(2 + bytes[1]! % 8);
      const code = chars.join('');
      const inserted = sql.exec('INSERT OR IGNORE INTO campaigns (code, name) VALUES (?, ?) RETURNING code', code, name);
      if (inserted.toArray().length) return { code };
    }
    return { error: 'Could not allocate a link. Please try again.' };
  }

  // Retain the code so old URLs cannot be reused, even after the launch seed runs again.
  // Existing players keep their original source when they return.
  deleteCampaignLink(code: string): boolean {
    const rows = this.ctx.storage.sql.exec(
      'UPDATE campaigns SET deleted_at = ? WHERE code = ? AND deleted_at IS NULL RETURNING code',
      Date.now(), code,
    );
    return rows.toArray().length > 0;
  }

  // Only the first insert assigns a source. Never relabel existing visits or games.
  private seen(device: string, day: string, info: { name?: string; label?: string; place?: string; campaign?: string } = {}) {
    this.ctx.storage.sql.exec(
      `INSERT INTO devices (device, first_day, last_day, name, label, place, campaign)
       VALUES (?, ?, ?, ?, ?, ?, (SELECT code FROM campaigns WHERE code = ? AND deleted_at IS NULL))
       ON CONFLICT (device) DO UPDATE SET last_day = excluded.last_day, name = COALESCE(excluded.name, name),
         label = COALESCE(excluded.label, label), place = COALESCE(excluded.place, place)`,
      device, day, day, info.name ?? null, info.label ?? null, info.place ?? null, info.campaign ?? null,
    );
  }

  record(e: StatEvent, now = Date.now()) {
    const sql = this.ctx.storage.sql;
    const day = dayOf(now);
    switch (e.t) {
      case 'visit':
        this.seen(e.device, day, { ...e, name: e.account ? undefined : e.name });
        if (e.account) {
          sql.exec('INSERT OR IGNORE INTO account_visits (day, device, account) VALUES (?, ?, ?)', day, e.device, e.account);
          // Replace only a single guest opening that led straight to authentication.
          // Keep other guest visits and games on shared browsers separate.
          if (e.opening) sql.exec(
            `DELETE FROM visits WHERE day=? AND device=? AND opening=? AND NOT EXISTS (
              SELECT 1 FROM plays p JOIN games g ON g.id=p.game_id WHERE p.device=? AND p.account IS NULL AND g.day=?
            )`, day, e.device, e.opening, e.device, day,
          );
        } else {
          sql.exec(`INSERT INTO visits (day, device, opening) VALUES (?, ?, ?)
                    ON CONFLICT(day, device) DO UPDATE SET opening=NULL WHERE opening IS NOT excluded.opening`,
            day, e.device, e.opening ?? null);
        }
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
          this.seen(p.device, day, { name: p.account ? undefined : p.name });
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

  summary(n = 30, now = Date.now(), source = ''): Summary {
    const sql = this.ctx.storage.sql;
    const days = lastDays(n, now);
    const since = days[0]!;
    // Deleted campaigns stay available in the traffic filter only if they have a history.
    const campaigns = sql.exec<CampaignRow>(
      `SELECT code, name, deleted_at AS deletedAt FROM campaigns c
       WHERE deleted_at IS NULL OR EXISTS (SELECT 1 FROM devices d WHERE d.campaign = c.code)
       ORDER BY c.rowid DESC`,
    ).toArray();
    if (source && source !== 'none' && !campaigns.some(c => c.code === source)) source = '';
    const args = source ? [source === 'none' ? null : source] : [];
    const match = source ? ' AND d.campaign IS ?' : '';
    // The prefix cannot occur in a browser ID. Keep campaign attribution on each original browser.
    const activity = `WITH events AS (
      SELECT day, device, NULL AS account, NULL AS game, NULL AS seat FROM visits WHERE day>=?
      UNION ALL SELECT day, device, account, NULL, NULL FROM account_visits WHERE day>=?
      UNION ALL SELECT g.day, p.device, p.account, g.id, p.seat FROM games g JOIN plays p ON p.game_id=g.id WHERE g.day>=?
    ), activity AS (
      SELECT e.*, COALESCE('a:' || e.account, e.device) AS player, d.name, d.label, d.place, d.campaign,
             g.mode, g.finished_at, g.winner
      FROM events e JOIN devices d ON d.device=e.device LEFT JOIN games g ON g.id=e.game WHERE 1=1${match}
    )`;
    const bindings = [since, since, since, ...args];
    // A shared game counts once per participating source, and only once in All traffic.
    const game = source ? ` AND EXISTS (
      SELECT 1 FROM plays p JOIN devices d ON d.device = p.device WHERE p.game_id = games.id AND d.campaign IS ?
    )` : '';
    const by = new Map<string, DayStat>(days.map((day) => [day, { day, visitors: 0, started: 0, finished: 0, cpuGames: 0, onlineGames: 0 }]));
    const at = (day: string) => by.get(day);
    const funnel = { visited: 0, started: 0, finished: 0 };
    const counts = `COUNT(DISTINCT CASE WHEN game IS NULL THEN player END) AS visitors,
                    COUNT(DISTINCT CASE WHEN game IS NOT NULL THEN player END) AS started,
                    COUNT(DISTINCT CASE WHEN finished_at IS NOT NULL THEN player END) AS finished`;
    for (const r of sql.exec<{ day: string | null; visitors: number; started: number; finished: number }>(
      `${activity} SELECT day, ${counts} FROM activity GROUP BY day UNION ALL SELECT NULL, ${counts} FROM activity`, ...bindings,
    )) {
      if (r.day === null) Object.assign(funnel, { visited: r.visitors, started: r.started, finished: r.finished });
      else {
        const d = at(r.day);
        if (d) Object.assign(d, r);
      }
    }
    for (const r of sql.exec<{ day: string; cpu: number; online: number }>(
      `SELECT day, SUM(mode = 'cpu') AS cpu, SUM(mode = 'online') AS online FROM games WHERE day >= ?${game} GROUP BY day`,
      since, ...args,
    )) {
      const d = at(r.day);
      if (d) Object.assign(d, { cpuGames: r.cpu, onlineGames: r.online });
    }
    type Agg = { mode: string; players: number; n: number; fin: number; wins: number; turns: number | null; ms: number | null };
    const aggs = sql
      .exec<Agg>(
        `SELECT mode, players, COUNT(*) AS n, COUNT(finished_at) AS fin, COALESCE(SUM(CASE WHEN finished_at IS NOT NULL THEN won END), 0) AS wins,
                SUM(CASE WHEN finished_at IS NOT NULL THEN turns END) AS turns, SUM(finished_at - started_at) AS ms
         FROM games WHERE day >= ?${game} GROUP BY mode, players`,
        since, ...args,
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
      ...PLAYER_COUNTS.map((k) => group(`${k} players`, (a) => a.players === k)),
    ];

    const players = sql.exec<PlayerRow>(
      `${activity}
       SELECT a.account, MIN(a.device) AS device, COUNT(DISTINCT a.device) AS deviceCount,
              CASE WHEN a.account IS NULL THEN MAX(a.name) END AS name,
              CASE WHEN COUNT(DISTINCT COALESCE(a.campaign,'')) > 1 THEN 'Multiple sources' ELSE MAX(c.name) END AS campaignName,
              MAX(a.label) AS label, MAX(a.place) AS place, MAX(a.day) AS lastDay, COUNT(DISTINCT a.day) AS activeDays,
              COUNT(DISTINCT game) AS games, COUNT(DISTINCT CASE WHEN mode='cpu' THEN game END) AS cpu,
              COUNT(DISTINCT CASE WHEN mode='online' THEN game END) AS online,
              COUNT(DISTINCT CASE WHEN finished_at IS NOT NULL THEN game END) AS finished,
              COUNT(DISTINCT CASE WHEN finished_at IS NOT NULL AND winner=seat THEN game END) AS wins
       FROM activity a LEFT JOIN campaigns c ON c.code=a.campaign
       GROUP BY player ORDER BY lastDay DESC, games DESC LIMIT 500`, ...bindings,
    ).toArray();

    return { source, campaigns, today: days[n - 1]!, days: [...by.values()], funnel, groups, players };
  }

  player(id: string, account = false): PlayerDetail | null {
    const sql = this.ctx.storage.sql;
    const visits = account ? 'account_visits WHERE account=?' : 'visits WHERE device=?';
    const plays = account ? 'p.account=?' : 'p.device=? AND p.account IS NULL';
    const activity = `WITH events AS (
      SELECT device,day,NULL AS game FROM ${visits}
      UNION ALL SELECT p.device,g.day,g.id FROM plays p JOIN games g ON g.id=p.game_id WHERE ${plays}
    )`;
    const devices = sql.exec<PlayerDevice>(
      `${activity} SELECT e.device, d.label, d.place, c.name AS campaignName, MIN(e.day) AS firstDay,
         MAX(e.day) AS lastDay, COUNT(DISTINCT e.game) AS games
       FROM events e JOIN devices d ON d.device=e.device LEFT JOIN campaigns c ON c.code=d.campaign
       GROUP BY e.device ORDER BY lastDay DESC, e.device`, id, id,
    ).toArray();
    const first = devices[0];
    if (!first) return null;
    const name = account ? null : sql.exec<{ name: string | null }>('SELECT name FROM devices WHERE device=?', id).one().name;
    const active = sql.exec<{ day: string; n: number }>(
      `${activity} SELECT day, COUNT(*) OVER () AS n FROM events GROUP BY day ORDER BY day DESC LIMIT 60`, id, id,
    ).toArray();
    const days = active.map(r => r.day);
    const games = sql.exec<PlayerGame & { total: number; finished: number; wins: number }>(
      `WITH history AS (
         SELECT g.started_at AS startedAt, g.finished_at AS finishedAt, g.mode, g.players, g.turns,
           CASE WHEN g.finished_at IS NULL THEN NULL ELSE MAX(CASE WHEN g.winner=p.seat THEN 1 ELSE 0 END) END AS won
         FROM plays p JOIN games g ON g.id=p.game_id WHERE ${plays} GROUP BY g.id
       ) SELECT *, COUNT(*) OVER () AS total, COUNT(won) OVER () AS finished, COALESCE(SUM(won) OVER (),0) AS wins
         FROM history ORDER BY startedAt DESC LIMIT 100`, id,
    ).toArray();
    const totals = {
      games: games[0]?.total ?? 0, finished: games[0]?.finished ?? 0, wins: games[0]?.wins ?? 0,
      activeDays: active[0]?.n ?? 0,
    };
    return {
      account: account ? id : null, device: first.device, name, label: first.label, place: first.place,
      campaignName: first.campaignName, firstDay: devices.map(d => d.firstDay).sort()[0]!, lastDay: first.lastDay,
      devices, days, games, totals,
    };
  }
}

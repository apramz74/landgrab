// One-off moves of stored stats data, kept apart from the Durable Object so tests can run them on plain SQLite.

import { dayOf } from './stats';

/** Runs a query, returns its rows. */
export type Run = (query: string, ...args: (string | number | null)[]) => Record<string, SqlStorageValue>[];

/** Days used to be UTC: moves what's stored to Eastern days, once. */
export function migrateToEasternDays(run: Run) {
  run('CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)');
  if (run('SELECT 1 FROM meta WHERE k = ?', 'et_days').length) return;
  // Games keep their start time, so their day is exact.
  for (const g of run('SELECT id, started_at FROM games') as { id: string; started_at: number }[]) {
    run('UPDATE games SET day = ? WHERE id = ?', dayOf(g.started_at), g.id);
  }
  // Visits only kept their UTC date. 19 of a UTC day's 24 hours fall on the same Eastern date, so it stays,
  // unless that device started a game that UTC day: then the game's time says which Eastern date it was.
  const utc = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  const starts = new Map<string, number>();
  for (const r of run('SELECT p.device AS device, g.started_at AS t FROM plays p JOIN games g ON g.id = p.game_id') as { device: string; t: number }[]) {
    const k = `${r.device}|${utc(r.t)}`;
    if (!starts.has(k) || r.t < starts.get(k)!) starts.set(k, r.t);
  }
  for (const v of run('SELECT day, device FROM visits') as { day: string; device: string }[]) {
    const t = starts.get(`${v.device}|${v.day}`);
    const et = t === undefined ? v.day : dayOf(t);
    if (et === v.day) continue;
    run('INSERT OR IGNORE INTO visits (day, device) VALUES (?, ?)', et, v.device);
    run('DELETE FROM visits WHERE day = ? AND device = ?', v.day, v.device);
  }
  run(
    `UPDATE devices SET first_day = COALESCE((SELECT MIN(day) FROM visits v WHERE v.device = devices.device), first_day),
                        last_day = COALESCE((SELECT MAX(day) FROM visits v WHERE v.device = devices.device), last_day)`,
  );
  run("INSERT INTO meta (k, v) VALUES ('et_days', '1')");
}

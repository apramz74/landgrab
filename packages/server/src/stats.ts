// Usage stats, without any Cloudflare code: what an event looks like, checking what browsers send,
// and drawing the private /stats page. The Stats Durable Object in statsStore.ts keeps the numbers.
//
// Nothing personal is kept: a visitor is a random id the browser makes up and keeps in localStorage,
// and a game is its player counts, its CPU/online mode, how long it ran and whether a person won.

export type StatEvent =
  /** The app was opened on a device. */
  | { t: 'visit'; device: string }
  /** Someone made an online room (it may never start). */
  | { t: 'room' }
  | { t: 'start'; id: string; mode: 'cpu' | 'online'; players: number; humans: number }
  /** won: a person (not a CPU) won. */
  | { t: 'finish'; id: string; won: boolean; turns: number };

const ID = /^[A-Za-z0-9-]{8,64}$/;
const int = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi ? v : null);

/** What a browser may report itself: visits, and the start and end of games against CPUs (those run on the phone).
 *  Online games are reported by the server, so a browser can't claim one. Null for anything else. */
export function parseBeacon(body: unknown): StatEvent | null {
  if (!body || typeof body !== 'object') return null;
  const b = body as Record<string, unknown>;
  if (b.t === 'visit') return typeof b.device === 'string' && ID.test(b.device) ? { t: 'visit', device: b.device } : null;
  if (typeof b.id !== 'string' || !ID.test(b.id)) return null;
  const id = `cpu-${b.id}`;
  if (b.t === 'start') {
    const players = int(b.players, 2, 5);
    return players ? { t: 'start', id, mode: 'cpu', players, humans: 1 } : null;
  }
  if (b.t === 'finish') {
    const turns = int(b.turns, 0, 10_000);
    return typeof b.won === 'boolean' && turns !== null ? { t: 'finish', id, won: b.won, turns } : null;
  }
  return null;
}

/** Days are UTC, as YYYY-MM-DD. */
export const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export interface DayRow {
  day: string;
  visitors: number;
  newVisitors: number;
  rooms: number;
  cpuStarted: number;
  onlineStarted: number;
  finished: number;
  /** Over the games started that day. */
  avgPlayers: number | null;
  /** Minutes, over the games started that day that have finished. */
  avgMinutes: number | null;
}

export interface Summary {
  days: DayRow[];
  total: {
    visitors: number;
    games: number;
    cpu: number;
    online: number;
    finished: number;
    humanWins: number;
    avgPlayers: number | null;
    avgMinutes: number | null;
    avgTurns: number | null;
  };
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '–');
const num = (v: number | null, digits = 1) => (v === null ? '–' : v.toFixed(digits).replace(/\.0$/, ''));

export function statsPage(s: Summary): string {
  const t = s.total;
  const last7 = s.days.slice(0, 7);
  const sum = (k: keyof DayRow) => last7.reduce((n, d) => n + ((d[k] as number) ?? 0), 0);
  const line = (label: string, value: string) => `<div class="kv"><span>${esc(label)}</span><b>${esc(value)}</b></div>`;
  const rows = s.days
    .map((d) => {
      const started = d.cpuStarted + d.onlineStarted;
      return `<tr><td>${d.day.slice(5)}</td><td>${d.visitors}</td><td>${d.newVisitors}</td><td>${started}</td><td>${d.cpuStarted}</td><td>${d.onlineStarted}</td><td>${d.finished}</td><td>${num(d.avgPlayers)}</td><td>${num(d.avgMinutes, 0)}</td><td>${d.rooms}</td></tr>`;
    })
    .join('');
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>Wheel &amp; Deal stats</title>
<style>
body{font:15px/1.4 system-ui,-apple-system,sans-serif;margin:0;padding:20px;color:#1d2530;background:#f4f6f8}
h1{font-size:20px;margin:0 0 4px}h2{font-size:15px;margin:24px 0 8px}p{margin:0;color:#5b6672;font-size:13px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:4px 24px;max-width:720px}
.kv{display:flex;justify-content:space-between;border-bottom:1px solid #dde3e8;padding:6px 0}.kv b{font-variant-numeric:tabular-nums}
.wrap{overflow-x:auto}table{border-collapse:collapse;font-variant-numeric:tabular-nums;font-size:13px}
th,td{padding:5px 10px;text-align:right;border-bottom:1px solid #dde3e8;white-space:nowrap}th{font-weight:600;color:#5b6672}td:first-child,th:first-child{text-align:left}
</style></head><body>
<h1>Wheel &amp; Deal stats</h1>
<p>Days are UTC. A visitor is one browser (a random id kept on the device), so clearing site data counts again.</p>
<h2>Last 7 days</h2>
<div class="grid">${line('Visitors (sum of days)', String(sum('visitors')))}${line('New visitors', String(sum('newVisitors')))}${line('Games started', String(sum('cpuStarted') + sum('onlineStarted')))}${line('Games finished', String(sum('finished')))}${line('Online rooms made', String(sum('rooms')))}</div>
<h2>All time</h2>
<div class="grid">${line('Unique visitors', String(t.visitors))}${line('Games started', String(t.games))}${line('vs CPU / online', `${t.cpu} / ${t.online}`)}${line('Finished', `${t.finished} (${pct(t.finished, t.games)})`)}${line('Won by a person', pct(t.humanWins, t.finished))}${line('Avg players', num(t.avgPlayers))}${line('Avg length', t.avgMinutes === null ? '–' : `${num(t.avgMinutes, 0)} min`)}${line('Avg turns', num(t.avgTurns, 0))}</div>
<h2>By day (last 30)</h2>
<div class="wrap"><table><thead><tr><th>Day</th><th>Visitors</th><th>New</th><th>Games</th><th>CPU</th><th>Online</th><th>Finished</th><th>Avg players</th><th>Avg min</th><th>Rooms</th></tr></thead>
<tbody>${rows || '<tr><td colspan="10" style="text-align:left">Nothing yet.</td></tr>'}</tbody></table></div>
</body></html>`;
}

// Usage stats, without any Cloudflare code: what an event looks like, checking what browsers send,
// and drawing the private /stats page. The Stats Durable Object in statsStore.ts keeps the numbers.
//
// Nothing personal is kept: a visitor is a random id the browser makes up and keeps in localStorage,
// and a game is its player counts, its CPU/online mode, how long it ran and whether a person won.

/** A person in a game: their browser's random id, their seat, and the name they typed (online only). */
export interface Person {
  device: string;
  seat: string;
  name?: string;
}

export type StatEvent =
  /** The app was opened on a device. label: browser and device, like "iPhone Safari". place: rough location. */
  | { t: 'visit'; device: string; name?: string; label?: string; place?: string }
  /** Someone made an online room (it may never start). */
  | { t: 'room' }
  | { t: 'start'; id: string; mode: 'cpu' | 'online'; players: number; humans: number; people?: Person[] }
  /** won: a person (not a CPU) won. winner: the winning seat. */
  | { t: 'finish'; id: string; won: boolean; turns: number; winner?: string };

const ID = /^[A-Za-z0-9-]{8,64}$/;
export const isDeviceId = (v: unknown): v is string => typeof v === 'string' && ID.test(v);
const cleanName = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, 24) || undefined : undefined);

/** "iPhone Safari", "Android Chrome", "Mac Firefox"… from a User-Agent header. */
export function deviceLabel(ua: string): string {
  const os = /iPad/.test(ua) ? 'iPad' : /iPhone|iPod/.test(ua) ? 'iPhone' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS X|Macintosh/.test(ua) ? 'Mac' : /CrOS/.test(ua) ? 'Chromebook' : /Linux/.test(ua) ? 'Linux' : 'Unknown';
  const br = /Edg\//.test(ua) ? 'Edge' : /FxiOS|Firefox\//.test(ua) ? 'Firefox' : /CriOS|Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : '';
  return br ? `${os} ${br}` : os;
}
const int = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi ? v : null);

/** What a browser may report itself: visits, and the start and end of games against CPUs (those run on the phone).
 *  Online games are reported by the server, so a browser can't claim one. Null for anything else. */
export function parseBeacon(body: unknown): StatEvent | null {
  if (!body || typeof body !== 'object') return null;
  const b = body as Record<string, unknown>;
  if (b.t === 'visit') {
    if (!isDeviceId(b.device)) return null;
    const name = cleanName(b.name);
    return name ? { t: 'visit', device: b.device, name } : { t: 'visit', device: b.device };
  }
  if (typeof b.id !== 'string' || !ID.test(b.id)) return null;
  const id = `cpu-${b.id}`;
  if (b.t === 'start') {
    const players = int(b.players, 2, 5);
    if (!players) return null;
    const e: StatEvent = { t: 'start', id, mode: 'cpu', players, humans: 1 };
    if (isDeviceId(b.device)) e.people = [{ device: b.device, seat: 'you' }];
    return e;
  }
  if (b.t === 'finish') {
    const turns = int(b.turns, 0, 10_000);
    return typeof b.won === 'boolean' && turns !== null ? { t: 'finish', id, won: b.won, turns, winner: b.won ? 'you' : 'cpu' } : null;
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

export type PlayerRow = {
  device: string;
  name: string | null;
  label: string | null;
  place: string | null;
  firstDay: string;
  lastDay: string;
  daysActive: number;
  games: number;
  online: number;
  finished: number;
  wins: number;
};

export type PlayerGame = {
  startedAt: number;
  finishedAt: number | null;
  mode: 'cpu' | 'online';
  players: number;
  turns: number | null;
  /** 1 won, 0 lost, null not finished. */
  won: number | null;
};

export interface PlayerDetail extends Omit<PlayerRow, 'games'> {
  games: PlayerGame[];
  /** Days they opened the app, newest first. */
  days: string[];
}

export interface Summary {
  /** Different browsers that opened the app in the last 7 and 30 days (each counted once). */
  unique7?: number;
  unique30?: number;
  players: PlayerRow[];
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

/** "Adam", or "iPhone Safari, Los Angeles" for someone who never typed a name; always with a short id. */
export function playerName(p: Pick<PlayerRow, 'device' | 'name' | 'label' | 'place'>): string {
  const city = p.place?.split(',')[0];
  const who = p.name ?? ([p.label, city].filter(Boolean).join(', ') || 'Unknown');
  return `${who} #${p.device.slice(0, 4)}`;
}

const STYLE = `body{font:15px/1.4 system-ui,-apple-system,sans-serif;margin:0;padding:20px;color:#1d2530;background:#f4f6f8}
h1{font-size:20px;margin:0 0 4px}h2{font-size:15px;margin:24px 0 8px}p{margin:0;color:#5b6672;font-size:13px}a{color:#1d5fa8}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:4px 24px;max-width:720px}
.kv{display:flex;justify-content:space-between;border-bottom:1px solid #dde3e8;padding:6px 0}.kv b{font-variant-numeric:tabular-nums}
.charts{display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:16px;max-width:1100px;margin-top:16px}
.chart{margin:0;background:#fff;border-radius:10px;padding:12px 12px 6px}.chart figcaption{display:flex;justify-content:space-between;gap:8px;font-size:14px;margin-bottom:4px}.chart figcaption span{color:#5b6672;font-size:13px}
.chart svg{width:100%;height:auto;display:block}.chart .bar{fill:#257de0}.chart .col:hover .bar{fill:#1b64be}.chart .hit{fill:transparent}.chart .col:hover .hit{fill:#eef2f6}
.chart .grid{stroke:#e6eaee;stroke-width:1}.chart .base{stroke:#9aa5b0;stroke-width:1}.chart .ax{fill:#5b6672;font-size:10px;font-family:inherit;font-variant-numeric:tabular-nums}
.wrap{overflow-x:auto}table{border-collapse:collapse;font-variant-numeric:tabular-nums;font-size:13px}
th,td{padding:5px 10px;text-align:right;border-bottom:1px solid #dde3e8;white-space:nowrap}th{font-weight:600;color:#5b6672}td:first-child,th:first-child{text-align:left}`;

const page = (title: string, body: string) => `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>${esc(title)}</title><style>${STYLE}</style></head><body>${body}</body></html>`;

const when = (ms: number) => new Date(ms).toISOString().slice(0, 16).replace('T', ' ');

export function playerPage(p: PlayerDetail, key: string): string {
  const line = (label: string, value: string) => `<div class="kv"><span>${esc(label)}</span><b>${esc(value)}</b></div>`;
  const finished = p.games.filter((g) => g.won !== null);
  const wins = finished.filter((g) => g.won === 1).length;
  const rows = p.games
    .map((g) => {
      const result = g.won === null ? 'not finished' : g.won ? 'won' : 'lost';
      const mins = g.finishedAt === null ? '–' : num((g.finishedAt - g.startedAt) / 60_000, 0);
      return `<tr><td>${when(g.startedAt)}</td><td>${g.mode === 'cpu' ? 'vs CPU' : 'online'}</td><td>${g.players}</td><td>${result}</td><td>${g.turns ?? '–'}</td><td>${mins}</td></tr>`;
    })
    .join('');
  return page(
    `${playerName(p)} · stats`,
    `<p><a href="/stats?key=${encodeURIComponent(key)}">← All stats</a></p>
<h1>${esc(playerName(p))}</h1>
<p>Times are UTC. Location is Cloudflare's rough guess from the connection.</p>
<h2>Profile</h2>
<div class="grid">${line('Name', p.name ?? '(never typed one)')}${line('Device', p.label ?? '–')}${line('Location', p.place ?? '–')}${line('First seen', p.firstDay)}${line('Last seen', p.lastDay)}${line('Days active', String(p.days.length))}${line('Games', String(p.games.length))}${line('Won', `${wins} of ${finished.length} finished`)}</div>
<h2>Games</h2>
<div class="wrap"><table><thead><tr><th>Started</th><th>Mode</th><th>Players</th><th>Result</th><th>Turns</th><th>Min</th></tr></thead>
<tbody>${rows || '<tr><td colspan="6">No games yet.</td></tr>'}</tbody></table></div>
<h2>Days active</h2><p>${p.days.map(esc).join(', ') || 'None yet.'}</p>`,
  );
}

/** The last `n` days (UTC), oldest first, ending with the day of `now`. */
export function lastDays(n: number, now = Date.now()): string[] {
  return Array.from({ length: n }, (_, i) => dayOf(now - (n - 1 - i) * 86_400_000));
}

function niceMax(v: number): number {
  if (v <= 4) return 4;
  const step = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * step >= v) return m * step;
  return 10 * step;
}

/** A column chart of one count per day, drawn as inline SVG. Hover a column for its day and value. */
/** note: the caption after today's count; by default the 30-day sum. */
export function dayChart(title: string, unit: string, points: { day: string; value: number }[], note?: string): string {
  const W = 420, H = 170, L = 24, R = 4, T = 10, B = 20;
  const pw = W - L - R, ph = H - T - B;
  const max = niceMax(Math.max(0, ...points.map((p) => p.value)));
  const slot = pw / points.length;
  const bw = Math.min(24, Math.max(4, slot - 3));
  const y = (v: number) => T + ph - (v / max) * ph;
  const ticks = [0, max / 4, max / 2, (3 * max) / 4, max].filter((t) => Number.isInteger(t));
  const grid = ticks
    .map((t) => `<line x1="${L}" x2="${W - R}" y1="${y(t)}" y2="${y(t)}" class="${t === 0 ? 'base' : 'grid'}"/><text x="${L - 6}" y="${y(t) + 4}" text-anchor="end" class="ax">${t}</text>`)
    .join('');
  const bars = points
    .map((p, i) => {
      const x = L + i * slot + (slot - bw) / 2;
      const top = y(p.value);
      const h = T + ph - top;
      const r = Math.min(4, h, bw / 2);
      const bar = p.value > 0
        ? `<path class="bar" d="M${x},${T + ph} V${top + r} Q${x},${top} ${x + r},${top} H${x + bw - r} Q${x + bw},${top} ${x + bw},${top + r} V${T + ph} Z"/>`
        : '';
      const label = `${p.day}: ${p.value} ${unit}`;
      return `<g class="col"><title>${esc(label)}</title><rect x="${L + i * slot}" y="${T}" width="${slot}" height="${ph}" class="hit"/>${bar}</g>`;
    })
    .join('');
  const xlabels = points
    .map((p, i) => (i % 7 === (points.length - 1) % 7
        ? i === points.length - 1
          ? `<text x="${W - R}" y="${H - 6}" text-anchor="end" class="ax">${p.day.slice(5)}</text>`
          : `<text x="${L + i * slot + slot / 2}" y="${H - 6}" text-anchor="middle" class="ax">${p.day.slice(5)}</text>`
        : ''))
    .join('');
  const sum = points.reduce((n, p) => n + p.value, 0);
  const today = points[points.length - 1]?.value ?? 0;
  return `<figure class="chart"><figcaption><b>${esc(title)}</b><span>${today} today · ${esc(note ?? `${sum} in 30 days`)}</span></figcaption>
<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(`${title}, last 30 days`)}">${grid}${bars}${xlabels}</svg></figure>`;
}

export function statsPage(s: Summary, key = '', now = Date.now()): string {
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
  const players = s.players
    .map((p) => {
      const href = `/stats?key=${encodeURIComponent(key)}&player=${encodeURIComponent(p.device)}`;
      return `<tr><td><a href="${esc(href)}">${esc(playerName(p))}</a></td><td>${esc(p.place ?? '–')}</td><td>${p.lastDay.slice(5)}</td><td>${p.daysActive}</td><td>${p.games}</td><td>${p.games - p.online}</td><td>${p.online}</td><td>${p.wins}/${p.finished}</td></tr>`;
    })
    .join('');
  const byDay = new Map(s.days.map((d) => [d.day, d]));
  const days = lastDays(30, now);
  const games = days.map((day) => ({ day, value: (byDay.get(day)?.cpuStarted ?? 0) + (byDay.get(day)?.onlineStarted ?? 0) }));
  const people = days.map((day) => ({ day, value: byDay.get(day)?.visitors ?? 0 }));
  return page('Wheel & Deal stats', `
<h1>Wheel &amp; Deal stats</h1>
<p>Days are UTC. A visitor or player is one browser (a random id kept on the device), so clearing site data or switching browsers counts as someone new.</p>
<div class="charts">${dayChart('Games per day', 'games started', games)}${dayChart('Unique players per day', 'players', people, `${s.unique30 ?? 0} different in 30 days`)}</div>
<h2>Last 7 days</h2>
<div class="grid">${line('Unique visitors', String(s.unique7 ?? 0))}${line('New visitors', String(sum('newVisitors')))}${line('Games started', String(sum('cpuStarted') + sum('onlineStarted')))}${line('Games finished', String(sum('finished')))}${line('Online rooms made', String(sum('rooms')))}</div>
<h2>All time</h2>
<div class="grid">${line('Unique visitors', String(t.visitors))}${line('Games started', String(t.games))}${line('vs CPU / online', `${t.cpu} / ${t.online}`)}${line('Finished', `${t.finished} (${pct(t.finished, t.games)})`)}${line('Won by a person', pct(t.humanWins, t.finished))}${line('Avg players', num(t.avgPlayers))}${line('Avg length', t.avgMinutes === null ? '–' : `${num(t.avgMinutes, 0)} min`)}${line('Avg turns', num(t.avgTurns, 0))}</div>
<h2>By day (last 30)</h2>
<div class="wrap"><table><thead><tr><th>Day</th><th>Visitors</th><th>New</th><th>Games</th><th>CPU</th><th>Online</th><th>Finished</th><th>Avg players</th><th>Avg min</th><th>Rooms</th></tr></thead>
<tbody>${rows || '<tr><td colspan="10" style="text-align:left">Nothing yet.</td></tr>'}</tbody></table></div>
<h2>Players (most recent first)</h2>
<div class="wrap"><table><thead><tr><th>Player</th><th>Location</th><th>Last seen</th><th>Days</th><th>Games</th><th>CPU</th><th>Online</th><th>Won/finished</th></tr></thead>
<tbody>${players || '<tr><td colspan="8">Nobody yet.</td></tr>'}</tbody></table></div>`);
}

// Usage stats, without any Cloudflare code: what an event looks like, checking what browsers send,
// and drawing the private /stats page. The Stats Durable Object in statsStore.ts keeps the numbers.
//
// Signed-in events use the server account. Guest activity and first-touch campaigns use the browser ID.
// Visits can also include the player's chosen name, browser label and approximate location.

import { isCampaignCode } from './protocol';
import { CPU_LEVELS, MAX_PLAYERS, MIN_PLAYERS } from '@landgrab/engine';

/** A person in a game: their browser's random id, their seat, and the name they typed (online only). */
export interface Person {
  account?: string;
  device: string;
  seat: string;
  name?: string;
}

export type StatEvent =
  /** The app was opened on a device. label: browser and device, like "iPhone Safari". place: rough location. */
  | { t: 'visit'; device: string; account?: string; opening?: string; campaign?: string; name?: string; label?: string; place?: string }
  /** Someone made an online room (it may never start). */
  | { t: 'room' }
  | { t: 'start'; level?: string; id: string; mode: 'cpu' | 'online'; players: number; humans: number; people?: Person[] }
  /** won: a person (not a CPU) won. winner: the winning seat. */
  | { t: 'finish'; left?: string[]; id: string; won: boolean; turns: number; winner?: string };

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
    const visit: StatEvent = { t: 'visit', device: b.device };
    if (isDeviceId(b.opening)) visit.opening = b.opening;
    if (name) visit.name = name;
    if (isCampaignCode(b.campaign)) visit.campaign = b.campaign;
    return visit;
  }
  if (typeof b.id !== 'string' || !ID.test(b.id)) return null;
  const id = `cpu-${b.id}`;
  if (b.t === 'start') {
    const players = int(b.players, MIN_PLAYERS, MAX_PLAYERS);
    if (!players) return null;
    const e: StatEvent = { t: 'start', id, mode: 'cpu', players, humans: 1 };
    if (CPU_LEVELS.some((level) => level === b.level)) e.level = String(b.level);
    if (isDeviceId(b.device)) e.people = [{ device: b.device, seat: 'you' }];
    return e;
  }
  if (b.t === 'finish') {
    const turns = int(b.turns, 0, 10_000);
    return typeof b.won === 'boolean' && turns !== null ? { t: 'finish', id, won: b.won, turns, winner: b.won ? 'you' : 'cpu' } : null;
  }
  return null;
}

/** The stats count days in US Eastern time (daylight saving included), as YYYY-MM-DD. */
const ET = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' });
export const dayOf = (ms: number) => ET.format(ms);

/** A YYYY-MM-DD day moved by n days. */
export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** The last n days, oldest first, ending today (Eastern). */
export function lastDays(n: number, now = Date.now()): string[] {
  const today = dayOf(now);
  return Array.from({ length: n }, (_, i) => addDays(today, i - (n - 1)));
}

export interface DayStat {
  day: string;
  /** Distinct registered accounts and guest browsers that opened the app. */
  visitors: number;
  /** Of the people, how many started / finished a game that day. */
  started: number;
  finished: number;
  cpuGames: number;
  onlineGames: number;
}

/** One row of the game stats table. Win rate, turns and length are over finished games. */
export interface GroupStat {
  label: string;
  kind?: 'all' | 'cpu' | 'online';
  games: number;
  finished: number;
  /** Finished games a person (not a CPU) won. */
  wins: number;
  avgTurns: number | null;
  avgMinutes: number | null;
}

/** A player over the dashboard's window. */
export type PlayerRow = {
  account?: string | null;
  deviceCount?: number;
  activeDays?: number;
  campaignName?: string | null;
  device: string;
  name: string | null;
  label: string | null;
  place: string | null;
  lastDay: string;
  games: number;
  cpu: number;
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

/** One player, all time, for their own page. */
export type PlayerDevice = {
  device: string;
  label: string | null;
  place: string | null;
  campaignName: string | null;
  firstDay: string;
  lastDay: string;
  games: number;
};

export interface PlayerDetail {
  account: string | null;
  devices: PlayerDevice[];
  totals: { games: number; finished: number; wins: number; activeDays: number };
  campaignName?: string | null;
  device: string;
  name: string | null;
  label: string | null;
  place: string | null;
  firstDay: string;
  lastDay: string;
  games: PlayerGame[];
  /** Days they opened the app or played, newest first. */
  days: string[];
}

export type CampaignRow = { code: string; name: string; deletedAt: number | null };

export interface Summary {
  source: string;
  campaigns: CampaignRow[];
  /** Today, Eastern. */
  today: string;
  /** The window, oldest first. */
  days: DayStat[];
  /** People over the window: opened the app, started a game, finished one. */
  funnel: { visited: number; started: number; finished: number };
  groups: GroupStat[];
  players: PlayerRow[];
}

/** "Adam", or "iPhone Safari, Los Angeles" for someone who never typed a name; always with a short id. */
export function playerName(p: Pick<PlayerRow, 'device' | 'name' | 'label' | 'place' | 'account'>): string {
  if (p.account) return `${p.name || 'Guest'} #${p.account.slice(0, 4).toUpperCase()}`;
  const city = p.place?.split(',')[0];
  const who = p.name ?? ([p.label, city].filter(Boolean).join(', ') || 'Unknown');
  return `${who} #${p.device.slice(0, 4)}`;
}

// The Cloudflare Worker: serves the web app and one Durable Object per game room.
//
//   POST /api/rooms            → { code }   makes a new room
//   GET  /api/rooms/:code      → WebSocket  (?token=… to rejoin your seat)
//   GET  /api/rooms/:code/ice  → { iceServers }  for voice chat (?token=… of a seat in that room)
//   GET  /api/rooms/:code/status?token=…  → RoomStatus for the home screen (404 if you're not seated there)
//   POST /api/stats            ← usage beacon from the app (a visit, or a game against CPUs starting or ending)
//   POST /stats?key=…          → create a private campaign and its public short code
//   DELETE /stats?key=…        → retire a campaign link without deleting player history
//   GET  /stats?key=…          → private usage stats page (only when the STATS_KEY secret is set)
//
// Everything else is the built web app (packages/web/dist), with index.html for any unknown path,
// so an invite link like /ABCD opens the app.

import { DurableObject } from 'cloudflare:workers';
import { CODE_ALPHABET, CODE_LENGTH, isCampaignCode, isCode, normalizeCode, type ClientMsg, type ServerMsg, type VoiceState } from './protocol';
import { RoomError, cpuStep, reactionOk, cpuToMove, handle, join, newRoom, seatForToken, snapshotFor, statusFor, takeStats, type RoomData } from './room';
import { deviceLabel, isDeviceId, parseBeacon, type StatEvent } from './stats';
import { playerPage, statsPage } from './statsView';
import { Stats } from './statsStore';

import { League, cookie } from './league';
import { owned } from './protocol';
export { Stats, League };
const league = (env: Env) => env.LEAGUE.get(env.LEAGUE.idFromName('global'));

export interface Env {
  LEAGUE: DurableObjectNamespace<League>;
  ROOMS: DurableObjectNamespace<Room>;
  ASSETS: Fetcher;
  STATS: DurableObjectNamespace<Stats>;
  /** Secret: the key that opens /stats?key=…. Without it the page doesn't exist. */
  STATS_KEY?: string;
  /** Milliseconds between CPU moves. */
  CPU_DELAY_MS?: string;
  /** Optional Cloudflare TURN key (Realtime → TURN in the dashboard), so voice works on networks that block
   *  direct connections. Without it voice still works on most networks. Set both as secrets. */
  TURN_KEY_ID?: string;
  TURN_KEY_API_TOKEN?: string;
}

/** Used when no TURN key is set: finds a direct path, which works on most home and phone networks. */
const STUN_ONLY = [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.cloudflare.com:443'] }];

async function iceServers(env: Env): Promise<unknown[]> {
  if (!env.TURN_KEY_ID || !env.TURN_KEY_API_TOKEN) return STUN_ONLY;
  try {
    const res = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${env.TURN_KEY_ID}/credentials/generate-ice-servers`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.TURN_KEY_API_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ttl: 6 * 3600 }),
    });
    if (!res.ok) return STUN_ONLY;
    const { iceServers } = (await res.json()) as { iceServers: { urls: string | string[] }[] };
    // Browsers refuse port 53, and trying it only slows the connection down.
    return iceServers.map((s) => ({ ...s, urls: [s.urls].flat().filter((u) => !/:53(\?|$)/.test(u)) }));
  } catch {
    return STUN_ONLY;
  }
}

/** A room nobody has touched for this long is deleted. */
const IDLE_MS = 7 * 24 * 3600 * 1000;

/** Records a usage event. Stats must never break the game, so failures are dropped. */
async function recordStat(env: Env, e: StatEvent): Promise<void> {
  try {
    await env.STATS.get(env.STATS.idFromName('global')).record(e);
  } catch {
    /* stats are best effort */
  }
}

function sameKey(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

function randomCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(CODE_LENGTH));
  return [...bytes].map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
}

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname.startsWith('/api/account/')) return league(env).fetch(req);
    if (url.pathname === '/stats') {
      const key = url.searchParams.get('key') ?? '';
      if (!env.STATS_KEY || !sameKey(key, env.STATS_KEY)) return new Response('Not found', { status: 404 });
      const stats = env.STATS.get(env.STATS.idFromName('global'));
      if (req.method === 'POST' || req.method === 'DELETE') {
        if (req.headers.get('Content-Type') !== 'application/json' || req.headers.get('Origin') !== url.origin) {
          return new Response('Invalid request', { status: 403 });
        }
        const body = await req.json<{ name?: unknown; code?: unknown }>().catch(() => null);
        if (req.method === 'DELETE') {
          if (!isCampaignCode(body?.code)) return new Response('Bad link', { status: 400 });
          const deleted = await stats.deleteCampaignLink(body.code);
          return new Response(null, { status: deleted ? 204 : 404, headers: { 'Cache-Control': 'no-store' } });
        }
        if (typeof body?.name !== 'string') return new Response('Bad campaign', { status: 400 });
        const result = await stats.createCampaign(body.name);
        return Response.json(result, { status: 'error' in result ? 400 : 201, headers: { 'Cache-Control': 'no-store' } });
      }
      const source = url.searchParams.get('source') ?? '';
      const player = url.searchParams.get('player');
      // Fetch current display names in one RPC. Account IDs never come from visit beacons.
      async function resolveNames(rows: { account?: string | null; name: string | null }[]) {
        const ids = rows.flatMap(p => p.account ? [p.account] : []);
        if (!ids.length) return;
        const names = await league(env).statsNames(ids);
        for (const p of rows) if (p.account) p.name = names[p.account] ?? 'Deleted account';
      }
      let html: string;
      if (player !== null) {
        const account = player.startsWith('a:');
        const id = account ? player.slice(2) : player;
        const p = isDeviceId(id) ? await stats.player(id, account) : null;
        if (!p) return new Response('No such player', { status: 404 });
        await resolveNames([p]);
        html = playerPage(p, key, source);
      } else {
        const summary = await stats.summary(30, Date.now(), source);
        await resolveNames(summary.players);
        html = statsPage(summary, key);
      }
      return new Response(html, {
        headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', 'Referrer-Policy': 'strict-origin' },
      });
    }
    if (url.pathname === '/api/stats' && req.method === 'POST') {
      const text = await req.text();
      if (text.length > 1000) return new Response('Too big', { status: 413 });
      let e: StatEvent | null = null;
      try {
        e = parseBeacon(JSON.parse(text));
      } catch {
        /* not JSON */
      }
      if (!e) return new Response('Bad event', { status: 400 });
      if (e.t === 'visit') {
        e.label = deviceLabel(req.headers.get('User-Agent') ?? '');
        const cf = req.cf as { city?: string; region?: string; country?: string } | undefined;
        const place = [cf?.city, cf?.region, cf?.country].filter(Boolean).join(', ');
        if (place) e.place = place;
      }
      const token = cookie(req, 'league');
      if (token && (e.t === 'visit' || (e.t === 'start' && e.people?.[0]))) {
        const id = await league(env).accountId(token);
        if (e.t === 'visit') e.account = id;
        else if (id && e.people?.[0]) e.people[0].account = id;
      }
      ctx.waitUntil(recordStat(env, e));
      return new Response(null, { status: 204 });
    }
    if (url.pathname === '/api/rooms' && req.method === 'POST') {
      for (let i = 0; i < 8; i++) {
        const code = randomCode();
        const res = await env.ROOMS.get(env.ROOMS.idFromName(code)).fetch(`https://room/create?code=${code}`, { method: 'POST' });
        if (res.ok) {
          ctx.waitUntil(recordStat(env, { t: 'room' }));
          return Response.json({ code });
        }
      }
      return new Response('Could not find a free room code', { status: 503 });
    }
    const m = url.pathname.match(/^\/api\/rooms\/([A-Za-z]+)(\/ice|\/status)?$/);
    if (m) {
      const code = normalizeCode(m[1]!);
      if (!isCode(code)) return new Response('Bad room code', { status: 400 });
      if (m[2]) return env.ROOMS.get(env.ROOMS.idFromName(code)).fetch(`https://room${m[2]}${url.search}`);
      if (req.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
      if (req.headers.has('Origin') && req.headers.get('Origin') !== url.origin) return new Response(null, { status: 403 });
      return env.ROOMS.get(env.ROOMS.idFromName(code)).fetch(req);
    }
    if (url.pathname.startsWith('/api/')) return new Response('Not found', { status: 404 });
    return env.ASSETS.fetch(req);
  },
} satisfies ExportedHandler<Env>;

interface Attachment {
  session?: string;
  playerId: string | null;
  /** This connection is in voice chat. */
  voice?: VoiceState;
}

/** Voice setup messages are small; anything bigger is not one. */
const RTC_MAX = 16_000;

export class Room extends DurableObject<Env> {
  private room: RoomData | null = null;
  /** When each player last sent a reaction (memory only: a restart just forgets the wait). */
  private reactAt = new Map<string, number>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.room = (await ctx.storage.get<RoomData>('room')) ?? null;
    });
  }

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === '/create') {
      if (this.room) return new Response('Taken', { status: 409 });
      this.room = newRoom(url.searchParams.get('code')!, Date.now());
      await this.save();
      return new Response('ok');
    }
    if (url.pathname === '/status') {
      const st = this.room && statusFor(this.room, url.searchParams.get('token'));
      return st ? Response.json(st) : new Response('Not seated', { status: 404 });
    }
    if (url.pathname === '/ice') {
      // Only seated players get relay credentials, so strangers can't run up the bill.
      if (!this.room || !seatForToken(this.room, url.searchParams.get('token'))) return new Response('Not seated', { status: 403 });
      return Response.json({ iceServers: await iceServers(this.env) });
    }

    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    this.ctx.acceptWebSocket(server);
    if (!this.room) {
      this.send(server, { t: 'error', code: 'notFound', message: 'No game with that code.' });
      server.close(4004, 'not found');
      return new Response(null, { status: 101, webSocket: client });
    }
    const playerId = seatForToken(this.room, url.searchParams.get('token'));
    server.serializeAttachment({ playerId, session: cookie(req, 'league') } satisfies Attachment);
    if (playerId) this.broadcast();
    else this.send(server, snapshotFor(this.room, null, this.online()));
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    const room = this.room;
    if (!room) return;
    let msg: ClientMsg;
    try {
      msg = JSON.parse(typeof raw === 'string' ? raw : new TextDecoder().decode(raw));
    } catch {
      return this.send(ws, { t: 'error', code: 'badMessage', message: 'Bad message.' });
    }
    const att = ws.deserializeAttachment() as Attachment;
    // Reactions go straight to everyone else's screens; nothing is saved.
    if (msg.t === 'react') {
      const now = Date.now();
      if (!reactionOk(room, att.playerId, msg.r, this.reactAt.get(att.playerId ?? ''), now)) return;
      this.reactAt.set(att.playerId!, now);
      for (const s of this.ctx.getWebSockets()) {
        if (s !== ws && (s.deserializeAttachment() as Attachment | null)?.playerId) this.send(s, { t: 'react', from: att.playerId!, r: msg.r });
      }
      return;
    }
    // Voice chat lives on the connection only: nothing is saved, and the game isn't touched.
    if (msg.t === 'voice' || msg.t === 'rtc') {
      if (!att.playerId || !room.seats.some((s) => s.id === att.playerId)) return;
      if (msg.t === 'voice') {
        const voice = msg.state === 'on' || msg.state === 'muted' ? msg.state : undefined;
        if (voice === att.voice) return;
        ws.serializeAttachment({ playerId: att.playerId, ...(voice ? { voice } : {}) } satisfies Attachment);
        this.broadcast();
      } else {
        if (!att.voice || typeof msg.to !== 'string' || msg.to === att.playerId) return;
        if (JSON.stringify(msg.data ?? null).length > RTC_MAX) return;
        for (const s of this.socketsOf(msg.to)) {
          if ((s.deserializeAttachment() as Attachment | null)?.voice) this.send(s, { t: 'rtc', from: att.playerId, data: msg.data });
        }
      }
      return;
    }
    try {
      if (msg.t === 'join') {
        if (att.playerId) return;
        const token = crypto.randomUUID();
        const account = att.session ? await league(this.env).seat(att.session) : null;
        if ((ws.deserializeAttachment() as Attachment).playerId || ws.readyState !== WebSocket.OPEN) return;
        const piece = owned(account?.rank).find((p) => p === msg.piece) ?? 'boat';
        const you = join(room, msg.name, piece, token, msg.device, account?.rank);
        if (account) (room.accounts ??= {})[you] = account.id;
        ws.serializeAttachment({ playerId: you } satisfies Attachment);
        this.send(ws, { t: 'welcome', you, token });
      } else {
        if (!att.playerId || !room.seats.some((s) => s.id === att.playerId)) throw new RoomError('notSeated', 'Join the game first.');
        if (msg.t === 'seat' && !owned(room.seats.find((s) => s.id === att.playerId)?.rank).some((p) => p === msg.piece)) return;
        const out = handle(room, att.playerId, msg);
        for (const id of out.gone ?? []) {
          for (const s of this.socketsOf(id)) {
            this.send(s, { t: 'gone' });
            s.serializeAttachment({ playerId: null } satisfies Attachment);
          }
        }
      }
    } catch (e) {
      if (e instanceof RoomError) return this.send(ws, { t: 'error', code: e.code, message: e.message });
      throw e;
    }
    room.touchedAt = Date.now();
    await this.save();
    this.broadcast();
  }

  async webSocketClose(ws: WebSocket) {
    try {
      ws.close(1000);
    } catch {
      /* already closed */
    }
    ws.serializeAttachment({ playerId: null } satisfies Attachment);
    this.broadcast();
  }

  async alarm() {
    const room = this.room;
    if (!room) return;
    if (cpuStep(room)) {
      await this.save();
      this.broadcast();
      return;
    }
    if (Date.now() - room.touchedAt > IDLE_MS) {
      for (const s of this.ctx.getWebSockets()) s.close(4004, 'expired');
      this.room = null;
      await this.ctx.storage.deleteAll();
      return;
    }
    await this.schedule();
  }

  /** Saves, then sets the alarm: soon if a CPU has to move, else when the room would expire.
   *  A game that just started or finished is reported to the usage stats on the way. */
  private async save() {
    const events = this.room ? takeStats(this.room) : [];
    await this.ctx.storage.put('room', this.room);
    await this.schedule();
    for (const e of events) this.ctx.waitUntil(recordStat(this.env, e));
  }

  private async schedule() {
    const room = this.room!;
    const delay = Number(this.env.CPU_DELAY_MS ?? 900);
    await this.ctx.storage.setAlarm(cpuToMove(room) ? Date.now() + delay : room.touchedAt + IDLE_MS + 1000);
  }

  /** Who is in voice: a player with two connections counts once, live mic over muted. */
  private voice(): Map<string, VoiceState> {
    const out = new Map<string, VoiceState>();
    for (const s of this.ctx.getWebSockets()) {
      const a = s.deserializeAttachment() as Attachment | null;
      if (a?.playerId && a.voice && s.readyState === WebSocket.OPEN && out.get(a.playerId) !== 'on') out.set(a.playerId, a.voice);
    }
    return out;
  }

  private online(): Set<string> {
    const out = new Set<string>();
    for (const s of this.ctx.getWebSockets()) {
      const a = s.deserializeAttachment() as Attachment | null;
      if (a?.playerId && s.readyState === WebSocket.OPEN) out.add(a.playerId);
    }
    return out;
  }

  private socketsOf(id: string): WebSocket[] {
    return this.ctx.getWebSockets().filter((s) => (s.deserializeAttachment() as Attachment | null)?.playerId === id);
  }

  private broadcast() {
    if (!this.room) return;
    const online = this.online();
    const voice = this.voice();
    for (const s of this.ctx.getWebSockets()) {
      const a = s.deserializeAttachment() as Attachment | null;
      this.send(s, snapshotFor(this.room, a?.playerId ?? null, online, voice));
    }
  }

  private send(ws: WebSocket, msg: ServerMsg) {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      /* closing */
    }
  }
}

// The Cloudflare Worker: serves the web app and one Durable Object per game room.
//
//   POST /api/rooms            → { code }   makes a new room
//   GET  /api/rooms/:code      → WebSocket  (?token=… to rejoin your seat)
//
// Everything else is the built web app (packages/web/dist), with index.html for any unknown path,
// so an invite link like /ABCD opens the app.

import { DurableObject } from 'cloudflare:workers';
import { CODE_ALPHABET, CODE_LENGTH, isCode, normalizeCode, type ClientMsg, type ServerMsg } from './protocol';
import { RoomError, cpuStep, cpuToMove, handle, join, newRoom, seatForToken, snapshotFor, type RoomData } from './room';

export interface Env {
  ROOMS: DurableObjectNamespace<Room>;
  ASSETS: Fetcher;
  /** Milliseconds between CPU moves. */
  CPU_DELAY_MS?: string;
}

/** A room nobody has touched for this long is deleted. */
const IDLE_MS = 7 * 24 * 3600 * 1000;

function randomCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(CODE_LENGTH));
  return [...bytes].map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === '/api/rooms' && req.method === 'POST') {
      for (let i = 0; i < 8; i++) {
        const code = randomCode();
        const res = await env.ROOMS.get(env.ROOMS.idFromName(code)).fetch(`https://room/create?code=${code}`, { method: 'POST' });
        if (res.ok) return Response.json({ code });
      }
      return new Response('Could not find a free room code', { status: 503 });
    }
    const m = url.pathname.match(/^\/api\/rooms\/([A-Za-z]+)$/);
    if (m) {
      const code = normalizeCode(m[1]!);
      if (!isCode(code)) return new Response('Bad room code', { status: 400 });
      if (req.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
      return env.ROOMS.get(env.ROOMS.idFromName(code)).fetch(req);
    }
    if (url.pathname.startsWith('/api/')) return new Response('Not found', { status: 404 });
    return env.ASSETS.fetch(req);
  },
} satisfies ExportedHandler<Env>;

interface Attachment {
  playerId: string | null;
}

export class Room extends DurableObject<Env> {
  private room: RoomData | null = null;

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

    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    this.ctx.acceptWebSocket(server);
    if (!this.room) {
      this.send(server, { t: 'error', code: 'notFound', message: 'No game with that code.' });
      server.close(4004, 'not found');
      return new Response(null, { status: 101, webSocket: client });
    }
    const playerId = seatForToken(this.room, url.searchParams.get('token'));
    server.serializeAttachment({ playerId } satisfies Attachment);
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
    try {
      if (msg.t === 'join') {
        if (att.playerId) return;
        const token = crypto.randomUUID();
        const you = join(room, msg.name, msg.piece, token);
        ws.serializeAttachment({ playerId: you } satisfies Attachment);
        this.send(ws, { t: 'welcome', you, token });
      } else {
        if (!att.playerId || !room.seats.some((s) => s.id === att.playerId)) throw new RoomError('notSeated', 'Join the game first.');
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

  /** Saves, then sets the alarm: soon if a CPU has to move, else when the room would expire. */
  private async save() {
    await this.ctx.storage.put('room', this.room);
    await this.schedule();
  }

  private async schedule() {
    const room = this.room!;
    const delay = Number(this.env.CPU_DELAY_MS ?? 900);
    await this.ctx.storage.setAlarm(cpuToMove(room) ? Date.now() + delay : room.touchedAt + IDLE_MS + 1000);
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
    for (const s of this.ctx.getWebSockets()) {
      const a = s.deserializeAttachment() as Attachment | null;
      this.send(s, snapshotFor(this.room, a?.playerId ?? null, online));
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

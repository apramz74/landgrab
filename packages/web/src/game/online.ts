// Online games: one WebSocket to the room, snapshots in, messages out. It reconnects by itself
// (iPhone Safari drops sockets when the phone locks or the tab is in the background), and it keeps
// your seat token in localStorage so a reload or a new visit to the invite link puts you back in your seat.

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Intent } from '@landgrab/engine';
import type { ClientMsg, ReactionId, RoomInfo, RoomNotice, RoomStatus, RtcSignal, ServerMsg } from '@landgrab/server';
import type { PlayerView } from '@landgrab/engine';
import { pieceOf, type Piece } from '../theme';
import { FakeSocket, demoCreateRoom } from './demo';

/** The preview build runs a pretend server in the page (see demo.ts). */
const DEMO = import.meta.env.MODE === 'demo';
const Socket = (DEMO ? FakeSocket : WebSocket) as unknown as typeof WebSocket;

const ROOMS_KEY = 'landgrab.v1.rooms';
const PROFILE_KEY = 'landgrab.v1.profile';

export interface Profile {
  name: string;
  piece: Piece;
}

interface SavedRoom {
  token: string;
  /** When you last joined or rejoined, so the home screen can offer the latest game. */
  at: number;
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, v: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* private mode */
  }
}

export const loadProfile = (): Profile => {
  const p = readJson<Partial<Profile>>(PROFILE_KEY, {});
  return { name: p.name ?? '', piece: pieceOf(p.piece ?? 'boat') };
};
export const saveProfile = (p: Profile) => writeJson(PROFILE_KEY, p);

const rooms = () => readJson<Record<string, SavedRoom>>(ROOMS_KEY, {});
const tokenFor = (code: string) => rooms()[code]?.token ?? null;
function saveToken(code: string, token: string | null) {
  const r = rooms();
  if (token) r[code] = { token, at: Date.now() };
  else delete r[code];
  writeJson(ROOMS_KEY, r);
}

/** The game you were last seated in, for a "Back to game ABCD" button. */
export function lastRoom(): string | null {
  const entries = Object.entries(rooms()).sort((a, b) => b[1].at - a[1].at);
  return entries[0]?.[0] ?? null;
}

/** Every game you're seated in, most recent first. */
export function myRooms(): string[] {
  return Object.entries(rooms())
    .sort((a, b) => b[1].at - a[1].at)
    .map(([code]) => code);
}

/** A game's status for the home screen. Null when you're no longer seated there or it's gone (and it's forgotten);
 *  undefined when the server couldn't be reached (keep it, show it without status). */
export async function roomStatus(code: string): Promise<RoomStatus | null | undefined> {
  const token = tokenFor(code);
  if (!token || DEMO) return undefined;
  try {
    const res = await fetch(`/api/rooms/${code}/status?token=${encodeURIComponent(token)}`);
    if (res.status === 404) {
      forgetRoom(code);
      return null;
    }
    return res.ok ? ((await res.json()) as RoomStatus) : undefined;
  } catch {
    return undefined;
  }
}

export function forgetRoom(code: string) {
  saveToken(code, null);
}

/** Where the API lives: same origin in production; Vite proxies /api to wrangler dev locally. */
const wsUrl = (code: string, token: string | null) => {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${location.host || 'demo'}/api/rooms/${code}${token ? `?token=${encodeURIComponent(token)}` : ''}`;
};

export async function createRoom(): Promise<string> {
  if (DEMO) return demoCreateRoom();
  const res = await fetch('/api/rooms', { method: 'POST' });
  if (!res.ok) throw new Error(`Could not make a game (${res.status})`);
  return ((await res.json()) as { code: string }).code;
}

export type Link = 'connecting' | 'open' | 'retrying' | 'notFound' | 'gone';

export interface OnlineState {
  link: Link;
  you: string | null;
  room: RoomInfo | null;
  game: { view: PlayerView; legal: Intent[] } | null;
  notice: RoomNotice | null;
  error: string | null;
}

/** Voice chat hooks into the room connection: setup messages in, and a nudge when the connection reopens. */
export interface LinkHooks {
  rtc?: (from: string, data: RtcSignal) => void;
  opened?: () => void;
  /** Another player sent a reaction. */
  react?: (from: string, r: ReactionId) => void;
}

/** Where voice chat gets its connection servers, for a seated player. */
export const iceUrl = (code: string) => {
  const token = tokenFor(code);
  return DEMO || !token ? null : `/api/rooms/${code}/ice?token=${encodeURIComponent(token)}`;
};

export function useOnline(code: string, signedIn = false) {
  const hooks = useRef<LinkHooks>({});
  const [s, setS] = useState<OnlineState>({ link: 'connecting', you: null, room: null, game: null, notice: null, error: null });
  const ws = useRef<WebSocket | null>(null);
  const retry = useRef(0);
  const stopped = useRef(false);
  // A notice is shown once: the first snapshot after (re)connecting only records which one is current.
  const seenNotice = useRef<number | null>(null);
  const fresh = useRef(true);

  const connect = useCallback(() => {
    if (stopped.current) return;
    const sock = new Socket(wsUrl(code, tokenFor(code)));
    ws.current = sock;
    fresh.current = true;
    sock.onopen = () => {
      retry.current = 0;
      setS((x) => ({ ...x, link: 'open' }));
      hooks.current.opened?.();
    };
    sock.onmessage = (e) => {
      const m = JSON.parse(e.data as string) as ServerMsg;
      if (m.t === 'welcome') {
        saveToken(code, m.token);
      } else if (m.t === 'snapshot') {
        let notice: RoomNotice | null = null;
        if (m.notice && !fresh.current && m.notice.id !== seenNotice.current) notice = m.notice;
        if (m.notice) seenNotice.current = m.notice.id;
        fresh.current = false;
        if (m.you) saveToken(code, tokenFor(code)); // refreshes "last game"
        setS((x) => ({ ...x, you: m.you, room: m.room, game: m.game, notice: notice ?? x.notice }));
      } else if (m.t === 'rtc') {
        hooks.current.rtc?.(m.from, m.data);
      } else if (m.t === 'react') {
        hooks.current.react?.(m.from, m.r);
      } else if (m.t === 'error') {
        if (m.code === 'notFound') {
          stopped.current = true;
          forgetRoom(code);
          setS((x) => ({ ...x, link: 'notFound' }));
        } else setS((x) => ({ ...x, error: m.message }));
      } else if (m.t === 'gone') {
        stopped.current = true;
        forgetRoom(code);
        setS((x) => ({ ...x, link: 'gone' }));
        sock.close();
      }
    };
    sock.onclose = () => {
      if (ws.current !== sock || stopped.current) return;
      setS((x) => ({ ...x, link: 'retrying' }));
      const wait = Math.min(8000, 500 * 2 ** retry.current++);
      setTimeout(() => ws.current === sock && connect(), wait);
    };
  }, [code]);

  useEffect(() => {
    stopped.current = false;
    connect();
    // Coming back to the tab: reconnect right away instead of waiting out the backoff.
    const onVisible = () => {
      if (document.visibilityState !== 'visible' || stopped.current) return;
      const sock = ws.current;
      if (!sock || sock.readyState === WebSocket.CLOSED || sock.readyState === WebSocket.CLOSING) {
        retry.current = 0;
        connect();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onVisible);
    return () => {
      stopped.current = true;
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onVisible);
      ws.current?.close();
      ws.current = null;
    };
  }, [connect, signedIn]);

  const send = useCallback((m: ClientMsg) => {
    const sock = ws.current;
    if (sock?.readyState === WebSocket.OPEN) sock.send(JSON.stringify(m));
    else setS((x) => ({ ...x, error: 'Not connected. Trying again…' }));
  }, []);

  /** Sends if connected, without the "Not connected" error; says whether it went. */
  const sendQuiet = useCallback((m: ClientMsg) => {
    const sock = ws.current;
    if (sock?.readyState !== WebSocket.OPEN) return false;
    sock.send(JSON.stringify(m));
    return true;
  }, []);

  const clearError = useCallback(() => setS((x) => ({ ...x, error: null })), []);
  return { ...s, send, sendQuiet, clearError, hooks };
}

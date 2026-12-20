// Runs a game in the browser: holds the engine state, applies your intents, and plays the CPUs
// on a timer so you can watch each move. The game is saved to localStorage, so a reload keeps it.

import { useCallback, useEffect, useRef, useState } from 'react';
import { apply, createGame, type GameEvent, type GameState, type Intent, type PlayerId } from '@landgrab/engine';
import { CPU_NAMES } from '@landgrab/server';
import { PIECE_LIST, pieceOf, type Piece } from '../theme';
import { cpuIntent, nextActor, playersWithPlacements, type CpuLevel } from '@landgrab/engine';
import { deviceId, newStatId, sendStat } from './stats';

export const YOU = 'you';
const SAVE_KEY = 'landgrab.v1';

export interface Seat {
  rank?: number;
  id: PlayerId;
  name: string;
  piece: string; // A room may mark a second copy of a starter icon with a ring.
  cpu: boolean;
  /** Online: this player's phone isn't connected right now. */
  offline?: boolean;
}

export interface Saved {
  state: GameState;
  seats: Seat[];
  /** Random id for usage stats (games saved before stats have none and aren't counted). */
  statId?: string;
  /** How well the CPUs play. Games saved before levels existed keep the original (easy) CPU. */
  cpuLevel?: CpuLevel;
}

export interface Settings {
  opponents: number;
  piece: Piece;
  /** Milliseconds between CPU moves. */
  speed: number;
  /** Board shows the compact summary rows instead of the detailed view (detailed is the default).
   *  A new key, so an old saved `detailed: false` doesn't keep anyone on summary. */
  summary?: boolean;
  /** CPU skill for new games. */
  cpuLevel: CpuLevel;
}

export const DEFAULT_SETTINGS: Settings = { opponents: 3, piece: 'boat', speed: 900, cpuLevel: 'hard' };

export function newGame(settings: Settings, seed = Math.floor(Math.random() * 2 ** 31)): Saved {
  const otherPieces = PIECE_LIST.filter((p) => p !== settings.piece);
  const seats: Seat[] = [
    ...CPU_NAMES.slice(0, settings.opponents).map((name, i) => ({
      id: `cpu${i + 1}`,
      name,
      piece: otherPieces[i]!,
      cpu: true,
    })),
    { id: YOU, name: 'You', piece: settings.piece, cpu: false },
  ];
  // You sit last so your row is the bottom one; who starts is still random.
  const state = createGame({ players: seats.map((s) => ({ id: s.id, name: s.name })), seed });
  return { state, seats, statId: newStatId(), cpuLevel: settings.cpuLevel };
}

function load<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function save(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* private mode or full: the game just won't survive a reload */
  }
}

export interface Notice {
  id: number;
  events: GameEvent[];
  by: PlayerId;
}

export function useGame() {
  const { settings, setSettings } = useSettings();
  const [game, setGame] = useState<Saved | null>(() => load<Saved>(`${SAVE_KEY}.game`));
  const [notice, setNotice] = useState<Notice | null>(null);
  const [error, setError] = useState<string | null>(null);
  const noticeId = useRef(0);

  useEffect(() => {
    if (game) save(`${SAVE_KEY}.game`, game);
    else localStorage.removeItem(`${SAVE_KEY}.game`);
  }, [game]);

  const gameRef = useRef(game);
  gameRef.current = game;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const run = useCallback((by: PlayerId, intent: Intent): boolean => {
    const g = gameRef.current;
    if (!g) return false;
    const r = apply(g.state, by, intent);
    if (!r.ok) {
      console.warn('Rejected', by, intent, r.error);
      if (by === YOU) setError(r.error.message);
      return false;
    }
    const next = { ...g, state: r.state };
    gameRef.current = next;
    setGame(next);
    setNotice({ id: ++noticeId.current, events: r.events, by });
    return true;
  }, []);

  /** Your own move. */
  const act = useCallback((intent: Intent) => {
    setError(null);
    run(YOU, intent);
  }, [run]);

  // CPU loop: whenever a CPU has to act, wait a beat, then let it move.
  const state = game?.state;
  const seats = game?.seats;
  const cpuLevel = game?.cpuLevel ?? 'easy';
  useEffect(() => {
    if (!state || !seats || state.phase === 'gameOver') return;
    const isCpu = (id: PlayerId) => seats.find((s) => s.id === id)?.cpu;
    const placing = playersWithPlacements(state).find(isCpu);
    const who = placing ?? nextActor(state);
    if (!who || !isCpu(who)) return;
    const t = setTimeout(() => {
      const intent = cpuIntent(state, who, cpuLevel);
      if (intent) run(who, intent);
      else console.warn('CPU stuck', who, state);
    }, settings.speed);
    return () => clearTimeout(t);
  }, [state, seats, run, settings.speed, cpuLevel]);

  const start = useCallback(
    (s: Settings) => {
      setSettings(s);
      setNotice(null);
      const g = newGame(s);
      sendStat({ t: 'start', level: s.cpuLevel, id: g.statId, players: g.seats.length, device: deviceId() });
      setGame(g);
    },
    [setSettings],
  );

  // Usage stats: report the end of a game once. The server ignores repeats (say after a reload).
  const reported = useRef<string | null>(null);
  useEffect(() => {
    if (!game?.statId || game.state.phase !== 'gameOver' || reported.current === game.statId) return;
    reported.current = game.statId;
    sendStat({ t: 'finish', id: game.statId, won: game.state.winner === YOU, turns: game.state.turnNumber });
  }, [game]);

  const quit = useCallback(() => setGame(null), []);

  /** Change how well the CPUs play, mid-game. Saved with the game and used from their next move. */
  const setCpuLevel = useCallback((level: CpuLevel) => {
    const g = gameRef.current;
    if (!g) return;
    const next = { ...g, cpuLevel: level };
    gameRef.current = next;
    setGame(next);
    setSettings({ ...settingsRef.current, cpuLevel: level }); // also the default for new games
  }, [setSettings]);

  return { game, settings, setSettings, setCpuLevel, act, start, quit, notice, error, clearError: () => setError(null) };
}

/** Board view and CPU speed, shared by local and online games. */
export function useSettings() {
  const [settings, set] = useState<Settings>(() => {
    const st = { ...DEFAULT_SETTINGS, ...load<Settings>(`${SAVE_KEY}.settings`) };
    return { ...st, piece: pieceOf(st.piece) };
  });
  const setSettings = useCallback((s: Settings) => {
    set(s);
    save(`${SAVE_KEY}.settings`, s);
  }, []);
  return { settings, setSettings };
}

// Messages between the web app and a game room. The web app imports these types; the server uses them too.
// A room sends each player a full snapshot after every change: small, and it means a reconnect needs no catch-up logic.

import type { GameEvent, Intent, PlayerId, PlayerView } from '@landgrab/engine';

export interface RoomSeat {
  rank?: number;
  id: PlayerId;
  name: string;
  /** A catalog piece, optionally ringed for an extra guest in a full starter set. */
  piece: string;
  cpu: boolean;
  /** A player who left mid-game; a CPU plays their seat until the game ends. */
  left?: boolean;
}

/** Voice chat: in it with the mic live, or in it muted. Not in voice = no value. */
export type VoiceState = 'on' | 'muted';

/** One step of connecting two phones' voice directly (WebRTC). The room only passes these along.
 *  `sid` names one connection attempt, so messages from an older attempt are ignored. */
export interface RtcSignal {
  sid: string;
  kind: 'offer' | 'answer' | 'ice' | 'restart';
  sdp?: string;
  candidate?: { candidate?: string; sdpMid?: string | null; sdpMLineIndex?: number | null; usernameFragment?: string | null } | null;
}

/** In-game reactions: four set phrases anyone can send at any time. The web app draws each one (icon + color). */
export const REACTIONS = ['nice', 'haha', 'rude', 'hurry'] as const;
export type ReactionId = (typeof REACTIONS)[number];
export const isReaction = (r: unknown): r is ReactionId => (REACTIONS as readonly unknown[]).includes(r);
/** Least time between two reactions from one player. The app rests its button for 3s; this leaves room for lag. */
export const REACT_GAP_MS = 2500;

export interface RoomInfo {
  code: string;
  hostId: PlayerId | null;
  seats: (RoomSeat & { online: boolean; voice?: VoiceState })[];
  started: boolean;
}

export interface RoomNotice {
  /** Counts up with every move in the room, so a client can tell a new notice from one it already showed. */
  id: number;
  events: GameEvent[];
  by: PlayerId;
}

export type ClientMsg =
  /** Take a seat (lobby only). The reply is `welcome` with the token to rejoin with. */
  | { t: 'join'; name: string; piece: string; /** Random id of the player's browser, for usage stats. */ device?: string }
  /** Change your own name or piece (lobby only). */
  | { t: 'seat'; name: string; piece: string }
  /** Host: add or remove a CPU seat, or remove a player (lobby only). */
  | { t: 'addCpu' }
  | { t: 'remove'; id: PlayerId }
  /** Host: deal the cards. */
  | { t: 'start' }
  /** A move. `version` is the view version it was chosen from (for logs; the engine checks legality). */
  | { t: 'act'; intent: Intent; version: number }
  /** Leave the room. In the lobby your seat goes; mid-game a CPU takes over your seat. */
  | { t: 'leave' }
  /** Host, after a game ends: back to the lobby with the same seats. */
  | { t: 'again' }
  /** Join, mute or leave (null) voice chat. Lasts as long as this connection. */
  | { t: 'voice'; state: VoiceState | null }
  /** Voice setup for one other player in voice; the room passes it on as-is. */
  | { t: 'rtc'; to: PlayerId; data: RtcSignal }
  /** A reaction to show to the other players (game started only). Not saved. */
  | { t: 'react'; r: ReactionId };

export type ServerMsg =
  | { t: 'welcome'; you: PlayerId; token: string }
  | { t: 'snapshot'; you: PlayerId | null; room: RoomInfo; game: { view: PlayerView; legal: Intent[] } | null; notice: RoomNotice | null }
  | { t: 'error'; code: ErrorCode; message: string }
  /** You left or were removed; forget this room. */
  | { t: 'gone' }
  /** Voice setup from another player in voice. */
  | { t: 'rtc'; from: PlayerId; data: RtcSignal }
  /** Another player sent a reaction. */
  | { t: 'react'; from: PlayerId; r: ReactionId };

export type ErrorCode = 'notFound' | 'full' | 'started' | 'notHost' | 'notSeated' | 'badMessage' | 'rule';

export const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
export const CODE_LENGTH = 4;
export const normalizeCode = (s: string) => s.toUpperCase().replace(/[^A-Z]/g, '').slice(0, CODE_LENGTH);
export const isCode = (s: string) => s.length === CODE_LENGTH && [...s].every((c) => CODE_ALPHABET.includes(c));

/** Same order as the web app's PIECE_LIST. Each seat in a room has a different one. */
export const PIECES = [
  'car',
  'dog',
  'boot',
  'boat',
  'horse',
  'rocket',
  'tractor',
  'avocado',
  'umbrella',
  'fish',
  'train',
  'plane',
  'anchor',
  'piggyBank',
  'cactus',
  'bird',
  'key',
  'motorbike',
  'Cat',
  'Tree',
  'Bicycle',
  'Sun',
  'Coffee',
  'PawPrint',
  'CastleTurret',
  'AirplaneTilt',
  'Diamond',
  'Guitar',
  'Lightning',
  'Planet',
  'Crown',
  'Trophy',
  'FlyingSaucer',
  'Butterfly',
  'TreasureChest',
  'Fire',
] as const;
export const ranks = ['Renter', 'Landlord', 'Tycoon', 'Capitalist'];
export const thresholds = [0, 60, 200, 400];
// Cumulative access in catalog order: starter, sign-up, Landlord, Tycoon, Capitalist.
const unlockEnds = [5, 10, 20, 28, PIECES.length] as const;
export const owned = (rank = -1) => PIECES.slice(0, unlockEnds[rank + 1] ?? unlockEnds[0]);
export const rewardsFor = (rank: number) => PIECES.slice(rank < 0 ? 0 : unlockEnds[rank], unlockEnds[rank + 1]);

// Seven seats share five starter icons. A second copy gets a ring only in this room.
export const RING = 'ring-';
export function roomChoices(taken: ReadonlySet<string>, rank?: number) {
  const pieces = owned(rank);
  const ring = pieces.every((p) => taken.has(p));
  return { ring, available: pieces.filter((p) => !taken.has(ring ? RING + p : p)) };
}

/** Old piece names that were replaced (lighthouse became avocado, 2026-12-15). */
export const renamedPiece = (p: string): string => (p === 'lighthouse' ? 'avocado' : p);
export const CPU_NAMES = ['Jenny', 'Matt', 'Josh', 'Monica', 'Rosa', 'Leo'];
export const NAME_MAX = 12;

/** A seated player's at-a-glance view of a room, for the home screen's "Your games" list. */
export interface RoomStatus {
  code: string;
  /** lobby: waiting to start; playing; over: someone won. */
  state: 'lobby' | 'playing' | 'over';
  /** Every seat's piece, yours first. */
  pieces: string[];
  /** Who the game is waiting on (null in the lobby or once it's over). */
  waitingOn: { name: string; you: boolean } | null;
  host: boolean;
}

// Campaign paths always include a digit and are longer than four-letter room codes.
export const isCampaignCode = (s: unknown): s is string =>
  typeof s === 'string' && /^[a-z2-9]{5}$/.test(s) && /[2-9]/.test(s);

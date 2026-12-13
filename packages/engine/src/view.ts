// What one player is allowed to see. The server sends this, never the full state,
// so hands and the deck order stay secret even from someone reading network traffic.

import { clone } from './board';
import { canUndo } from './game';
import type { CardId, GameConfig, PendingAction, Phase, PlayerId, PropertySet } from './types';
import type { GameState } from './types';

export interface PublicPlayer {
  id: PlayerId;
  name: string;
  handCount: number;
  bank: CardId[];
  sets: PropertySet[];
  looseBuildings: CardId[];
  toPlace: CardId[];
}

export interface PlayerView {
  you: PlayerId;
  version: number;
  config: GameConfig;
  phase: Phase;
  currentPlayer: PlayerId;
  turnNumber: number;
  playsLeft: number;
  drawPileCount: number;
  /** Your own hand, in full. */
  hand: CardId[];
  players: PublicPlayer[];
  pending: PendingAction | null;
  winner: PlayerId | null;
  /** You can take back your last play (see canUndo). */
  canUndo: boolean;
}

export function viewFor(state: GameState, playerId: PlayerId): PlayerView {
  const me = state.players.find((p) => p.id === playerId);
  if (!me) throw new Error(`No player ${playerId}`);
  return clone({
    you: playerId,
    version: state.version,
    config: state.config,
    phase: state.phase,
    currentPlayer: state.players[state.currentPlayer]!.id,
    turnNumber: state.turnNumber,
    playsLeft: state.playsLeft,
    drawPileCount: state.drawPile.length,
    hand: me.hand,
    players: state.players.map((p) => ({
      id: p.id,
      name: p.name,
      handCount: p.hand.length,
      bank: p.bank,
      sets: p.sets,
      looseBuildings: p.looseBuildings,
      toPlace: p.toPlace,
    })),
    pending: state.pending,
    winner: state.winner,
    canUndo: canUndo(state, playerId),
  });
}

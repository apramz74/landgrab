// Core types for the Landgrab rules engine.
// Everything in GameState is plain JSON so it can be saved, sent and replayed.

export const COLORS = [
  'brown',
  'lightBlue',
  'pink',
  'orange',
  'red',
  'yellow',
  'green',
  'darkBlue',
  'railroad',
  'utility',
] as const;
export type Color = (typeof COLORS)[number];

export type CardId = string;
export type PlayerId = string;
export type SetId = string;

export type ActionKind =
  | 'passGo'
  | 'dealBreaker'
  | 'justSayNo'
  | 'slyDeal'
  | 'forcedDeal'
  | 'debtCollector'
  | 'birthday'
  | 'doubleRent'
  | 'house'
  | 'hotel';

export interface ColorDef {
  setSize: number;
  rent: number[];
  allowsBuildings: boolean;
}

export type CardDef =
  | { id: CardId; kind: 'property'; color: Color; name: string; value: number }
  | { id: CardId; kind: 'wild'; colors: Color[] | 'any'; value: number; canPay: boolean }
  | { id: CardId; kind: 'action'; action: ActionKind; referenceName: string; value: number }
  | { id: CardId; kind: 'rent'; colors: Color[] | 'any'; value: number; targets: 'allOthers' | 'onePlayer' }
  | { id: CardId; kind: 'money'; value: number };

/** House rules. Defaults live in DEFAULT_CONFIG (config.ts). */
export interface GameConfig {
  handSize: number;
  drawPerTurn: number;
  /** Cards drawn when a turn starts with an empty hand; null turns the rule off. */
  drawWhenEmpty: number | null;
  playsPerTurn: number;
  /** Max cards in hand at end of turn; null means no limit. */
  handLimit: number | null;
  setsToWin: number;
  /** When true, two complete sets of one color count as two toward the win. */
  sameColorSetsCountTowardWin: boolean;
  /** When true, a hotel replaces the house bonus (+4 total) instead of adding to it (+7). */
  hotelReplacesHouse: boolean;
  /** When true, Just Say No against a doubled rent cancels only the doubling. */
  jsnCancelsOnlyDoubling: boolean;
  /** When true, a player asked to respond who holds no Just Say No accepts automatically. */
  autoAcceptWithoutJsn: boolean;
  /** When true, a Just Say No played on your own turn uses one of your plays (and needs one left).
   *  Off your turn it is always free. Missing (older saved games) means false. */
  jsnUsesPlayOnOwnTurn?: boolean;
  /** When true, moving or flipping a card already on the table uses a play. Missing means false. */
  rearrangeUsesPlay?: boolean;
}

export interface PropertySet {
  id: SetId;
  color: Color;
  cards: CardId[];
  house: CardId | null;
  hotel: CardId | null;
}

export interface PlayerState {
  id: PlayerId;
  name: string;
  hand: CardId[];
  bank: CardId[];
  sets: PropertySet[];
  /** Houses and hotels whose set broke up; they go on the next set this player completes. */
  looseBuildings: CardId[];
  /**
   * Wilds this player owns but has not placed: received by payment or a deal, or multicolor wilds
   * whose set lost its last real property. A multicolor wild can only be placed in a set with a
   * real property; one with nowhere to go is discarded at the end of the move (discardStrandedWilds).
   * Unplaced cards don't count toward sets.
   */
  toPlace: CardId[];
}

export type Phase = 'play' | 'respond' | 'discard' | 'gameOver';

export type PendingEffect =
  | {
      kind: 'charge';
      reason: 'rent' | 'debtCollector' | 'birthday';
      /** Amount each target owes, after doubling. */
      amount: number;
      /** Amount before any Double the Rent. */
      baseAmount: number;
      doubles: number;
      color: Color | null;
    }
  | { kind: 'slyDeal'; takeCardId: CardId }
  | { kind: 'forcedDeal'; giveCardId: CardId; takeCardId: CardId }
  | { kind: 'dealBreaker'; setId: SetId };

export interface TargetState {
  playerId: PlayerId;
  /** Just Say No cards played in this target's chain so far. */
  jsnCount: number;
  /** respond: someone may still play Just Say No. pay: target owes. done: settled. */
  stage: 'respond' | 'pay' | 'done';
  /** Who must answer next while stage is respond. */
  waitingOn: 'target' | 'actor';
  cancelled: boolean;
  /** What this target owes (charges only). */
  amount: number;
}

export interface PendingAction {
  actor: PlayerId;
  /** The action or rent card, plus any Double the Rent cards. Already in the discard pile. */
  cardIds: CardId[];
  effect: PendingEffect;
  targets: TargetState[];
}

export interface GameState {
  version: number;
  config: GameConfig;
  players: PlayerState[];
  /** Index into players of whose turn it is. */
  currentPlayer: number;
  turnNumber: number;
  phase: Phase;
  playsLeft: number;
  drawPile: CardId[];
  discardPile: CardId[];
  pending: PendingAction | null;
  winner: PlayerId | null;
  /** Seeded RNG state, so every shuffle can be replayed. */
  rngState: number;
  nextSetNumber: number;
  /** Snapshots before each of the current player's undoable plays this turn (bank, property, building, rearrange).
   * Cleared by anything else: a play that reveals cards or involves other players, or the turn ending. */
  undo?: GameState[];
}

/** Where a property goes: an existing set id, 'new' for a new set, or omitted to auto-pick. */
export type SetTarget = SetId | 'new' | undefined;

export type Intent =
  | { type: 'bank'; cardId: CardId }
  | { type: 'playProperty'; cardId: CardId; color: Color; setId?: SetId | 'new' }
  | { type: 'rearrange'; cardId: CardId; color: Color; setId?: SetId | 'new' }
  | { type: 'passGo'; cardId: CardId }
  | { type: 'playBuilding'; cardId: CardId; setId: SetId }
  | {
      type: 'playRent';
      cardId: CardId;
      setId: SetId;
      /** Required for a one-player (any color) rent card. */
      targetId?: PlayerId;
      doubleRentIds?: CardId[];
    }
  | { type: 'debtCollector'; cardId: CardId; targetId: PlayerId }
  | { type: 'birthday'; cardId: CardId }
  | { type: 'slyDeal'; cardId: CardId; takeCardId: CardId }
  | { type: 'forcedDeal'; cardId: CardId; giveCardId: CardId; takeCardId: CardId }
  | { type: 'dealBreaker'; cardId: CardId; setId: SetId }
  | { type: 'endTurn' }
  /** Take back your last undoable play this turn. */
  | { type: 'undo' }
  | { type: 'discard'; cardIds: CardId[] }
  /** targetId names the chain when the attacker answers; a target can leave it out. */
  | { type: 'justSayNo'; cardId: CardId; targetId?: PlayerId }
  | { type: 'accept'; targetId?: PlayerId }
  | { type: 'pay'; cardIds: CardId[] }
  | { type: 'placeReceived'; cardId: CardId; color: Color; setId?: SetId | 'new' };

/** Public events for the UI to animate. They never reveal hidden cards. */
export type GameEvent =
  | { type: 'turnStarted'; playerId: PlayerId; turnNumber: number }
  | { type: 'drew'; playerId: PlayerId; count: number }
  | { type: 'reshuffled'; count: number }
  | { type: 'banked'; playerId: PlayerId; cardId: CardId }
  | { type: 'propertyPlayed'; playerId: PlayerId; cardId: CardId; setId: SetId }
  | { type: 'rearranged'; playerId: PlayerId; cardId: CardId; setId: SetId }
  | { type: 'undone'; playerId: PlayerId }
  | { type: 'actionPlayed'; playerId: PlayerId; cardIds: CardId[]; targets: PlayerId[] }
  | { type: 'justSayNo'; playerId: PlayerId; cardId: CardId; chainOf: PlayerId }
  | { type: 'accepted'; playerId: PlayerId; chainOf: PlayerId; cancelled: boolean }
  | { type: 'paid'; from: PlayerId; to: PlayerId; cardIds: CardId[] }
  | { type: 'propertyMoved'; from: PlayerId; to: PlayerId; cardIds: CardId[] }
  | { type: 'placed'; playerId: PlayerId; cardId: CardId; setId: SetId }
  | { type: 'discarded'; playerId: PlayerId; cardIds: CardId[] }
  /** Multicolor wilds left with no real property: they never stay on the table alone. */
  | { type: 'wildDiscarded'; playerId: PlayerId; cardIds: CardId[] }
  | { type: 'turnEnded'; playerId: PlayerId }
  | { type: 'gameWon'; playerId: PlayerId };

export type ApplyResult =
  | { ok: true; state: GameState; events: GameEvent[] }
  | { ok: false; error: RuleError };

export interface RuleError {
  code: string;
  message: string;
}

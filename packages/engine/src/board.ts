// Helpers for property sets, buildings, payments and the win check.
// Functions that take a GameState or PlayerState may mutate it: apply() works on a copy.

import { COLOR_DEFS, HOTEL_BONUS, HOUSE_BONUS, canBeColor, card, cardValue, isAnyWild } from './cards';
import type { CardId, Color, GameConfig, GameEvent, GameState, PlayerId, PlayerState, PropertySet, SetId } from './types';

export class RuleViolation extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

export function fail(code: string, message: string): never {
  throw new RuleViolation(code, message);
}

export function check(condition: unknown, code: string, message: string): asserts condition {
  if (!condition) fail(code, message);
}

// ---------- lookup ----------

export function getPlayer(state: GameState, playerId: PlayerId): PlayerState {
  const p = state.players.find((x) => x.id === playerId);
  if (!p) fail('unknown_player', `No player ${playerId}`);
  return p;
}

export function currentPlayer(state: GameState): PlayerState {
  return state.players[state.currentPlayer]!;
}

export function findSet(state: GameState, setId: SetId): { owner: PlayerState; set: PropertySet } | null {
  for (const owner of state.players) {
    const set = owner.sets.find((s) => s.id === setId);
    if (set) return { owner, set };
  }
  return null;
}

/** Finds a property card on the table. */
export function findProperty(state: GameState, cardId: CardId): { owner: PlayerState; set: PropertySet } | null {
  for (const owner of state.players) {
    const set = owner.sets.find((s) => s.cards.includes(cardId));
    if (set) return { owner, set };
  }
  return null;
}

// ---------- sets ----------

export function setSize(color: Color): number {
  return COLOR_DEFS[color].setSize;
}

/** At least one card that is not a multicolor wild. */
export function hasRealProperty(set: PropertySet): boolean {
  return set.cards.some((c) => !isAnyWild(c));
}

/** Full to its color's size, with at least one real property (multicolor wilds alone never make a set). */
export function isComplete(set: PropertySet): boolean {
  return set.cards.length >= setSize(set.color) && hasRealProperty(set);
}

export function rentFor(set: PropertySet, config: GameConfig): number {
  if (!hasRealProperty(set)) return 0;
  const table = COLOR_DEFS[set.color].rent;
  const n = Math.min(set.cards.length, table.length);
  let rent = table[n - 1] ?? 0;
  if (isComplete(set)) {
    if (set.hotel && config.hotelReplacesHouse) rent += HOTEL_BONUS;
    else {
      if (set.house) rent += HOUSE_BONUS;
      if (set.hotel) rent += HOTEL_BONUS;
    }
  }
  return rent;
}

export function completeSets(player: PlayerState): PropertySet[] {
  return player.sets.filter(isComplete);
}

export function hasWon(player: PlayerState, config: GameConfig): boolean {
  const complete = completeSets(player);
  const count = config.sameColorSetsCountTowardWin ? complete.length : new Set(complete.map((s) => s.color)).size;
  return count >= config.setsToWin;
}

export function newSetId(state: GameState): SetId {
  return `set-${state.nextSetNumber++}`;
}

/**
 * Puts a property card into one of the player's sets. The card must not be on the table already.
 * target: a set id, 'new', or undefined to join the fullest set of that color with room.
 */
export function placeProperty(
  state: GameState,
  player: PlayerState,
  cardId: CardId,
  color: Color,
  target: SetId | 'new' | undefined,
): SetId {
  check(COLOR_DEFS[color], 'bad_color', `Unknown color ${color}`);
  check(canBeColor(cardId, color), 'wrong_color', `${cardId} cannot be ${color}`);
  const anchorNeeded = isAnyWild(cardId);
  check(!(anchorNeeded && target === 'new'), 'needs_anchor', 'A multicolor wild must join a set that has a real property');
  let set: PropertySet | undefined;
  if (target === 'new') {
    set = undefined;
  } else if (target !== undefined) {
    set = player.sets.find((s) => s.id === target);
    check(set, 'unknown_set', `You have no set ${target}`);
    check(set.color === color, 'wrong_color', `Set ${target} is ${set.color}, not ${color}`);
    check(set.cards.length < setSize(color), 'set_full', `Set ${target} is already full`);
    check(!anchorNeeded || hasRealProperty(set), 'needs_anchor', 'A multicolor wild must join a set that has a real property');
  } else {
    set = player.sets
      .filter((s) => s.color === color && s.cards.length < setSize(color) && (!anchorNeeded || hasRealProperty(s)))
      .sort((a, b) => b.cards.length - a.cards.length)[0];
  }
  if (!set) {
    check(!anchorNeeded, 'needs_anchor', `You have no ${color} set with room for a multicolor wild`);
    set = { id: newSetId(state), color, cards: [], house: null, hotel: null };
    player.sets.push(set);
  }
  set.cards.push(cardId);
  tidyBuildings(player);
  return set.id;
}

/** Whether a property card has somewhere legal to go in this player's area right now. */
export function canPlace(player: PlayerState, cardId: CardId): boolean {
  if (!isAnyWild(cardId)) return true;
  return player.sets.some((s) => hasRealProperty(s) && s.cards.length < setSize(s.color));
}

/**
 * A multicolor wild can never sit on the table by itself. After every move, any multicolor wild
 * that lost its last real property (or arrived where its owner has none) and has no set it can
 * join goes to the discard pile.
 */
export function discardStrandedWilds(state: GameState, ev: GameEvent[]): void {
  for (const player of state.players) {
    const gone = player.toPlace.filter((c) => isAnyWild(c) && !canPlace(player, c));
    if (!gone.length) continue;
    player.toPlace = player.toPlace.filter((c) => !gone.includes(c));
    state.discardPile.push(...gone);
    ev.push({ type: 'wildDiscarded', playerId: player.id, cardIds: gone });
  }
}

/**
 * Which multicolor wilds this player would lose to the discard pile if `remove` left their side of
 * the table and `receive` arrived. The UI uses it to warn before a payment or a deal.
 */
export function wildsLostIf(
  player: Pick<PlayerState, 'sets' | 'bank' | 'looseBuildings' | 'toPlace'>,
  remove: readonly CardId[],
  receive: readonly CardId[] = [],
): CardId[] {
  const p = clone(player) as PlayerState;
  const scratch = { nextSetNumber: 0 } as GameState;
  for (const c of remove) {
    if (p.toPlace.includes(c)) p.toPlace = p.toPlace.filter((x) => x !== c);
    else if (p.sets.some((s) => s.cards.includes(c) || s.house === c || s.hotel === c) || p.bank.includes(c) || p.looseBuildings.includes(c)) takeFromTable(p, c);
  }
  for (const c of receive) {
    const def = card(c);
    if (def.kind === 'property') placeProperty(scratch, p, c, def.color, undefined);
    else if (def.kind === 'wild') p.toPlace.push(c);
  }
  return p.toPlace.filter((c) => isAnyWild(c) && !canPlace(p, c));
}

/** Fill open stacks before tidyBuildings detaches buildings or unplaces wilds.
 * Leave complete sets and the chosen colors of all wilds alone. */
function refillSets(player: PlayerState, color: Color): void {
  const size = setSize(color);
  const open = player.sets
    .filter(s => s.color === color && s.cards.length > 0 && s.cards.length < size)
    .sort((a, b) => Number(hasRealProperty(b)) - Number(hasRealProperty(a)) || b.cards.length - a.cards.length);

  // Take multicolor wilds first so a partially drained donor keeps its anchor.
  let last = open.length - 1;
  for (let i = 0; i < last; i++) {
    const dest = open[i]!;
    while (i < last && dest.cards.length < size) {
      const donor = open[last]!;
      const wild = donor.cards.findIndex(isAnyWild);
      dest.cards.push(...donor.cards.splice(wild < 0 ? 0 : wild, 1));
      if (!donor.cards.length) last--;
    }
  }
}

/** An explicit move within a color needs its destination to survive removal. */
export function removeProperty(player: PlayerState, cardId: CardId, movingWithinColor = false): void {
  const set = player.sets.find((s) => s.cards.includes(cardId));
  check(set, 'not_on_table', `${cardId} is not in your property area`);
  set.cards = set.cards.filter((c) => c !== cardId);
  if (!movingWithinColor) refillSets(player, set.color);
  tidyBuildings(player);
}

/**
 * Keeps sets legal after any change to a player's sets: multicolor wilds left alone are unplaced,
 * a broken or emptied set drops its buildings aside, a hotel without a house drops too,
 * and buildings set aside go onto the next complete set that can take them.
 * Empty sets are removed.
 */
export function tidyBuildings(player: PlayerState): void {
  // A multicolor wild needs a real property in its set. If the last one leaves, the wilds
  // go back to their owner to place again (see canPlace) and the set is gone; any with
  // nowhere to go are discarded at the end of the move (discardStrandedWilds).
  for (const set of player.sets) {
    if (set.cards.length > 0 && !hasRealProperty(set)) {
      player.toPlace.push(...set.cards);
      set.cards = [];
    }
  }
  for (const set of player.sets) {
    const ok = isComplete(set) && COLOR_DEFS[set.color].allowsBuildings;
    if (!ok || !set.house) {
      if (set.hotel) player.looseBuildings.push(set.hotel);
      set.hotel = null;
    }
    if (!ok && set.house) {
      player.looseBuildings.push(set.house);
      set.house = null;
    }
  }
  player.sets = player.sets.filter((s) => s.cards.length > 0);
  // Re-attach: houses first, so a hotel can follow onto the same set.
  for (const kind of ['house', 'hotel'] as const) {
    for (const b of [...player.looseBuildings]) {
      if (!isAction(b, kind)) continue;
      const home = player.sets.find(
        (s) =>
          isComplete(s) &&
          COLOR_DEFS[s.color].allowsBuildings &&
          s[kind] === null &&
          (kind === 'house' || s.house !== null),
      );
      if (!home) continue;
      home[kind] = b;
      player.looseBuildings = player.looseBuildings.filter((x) => x !== b);
    }
  }
}

function isAction(id: CardId, action: string): boolean {
  const c = card(id);
  return c.kind === 'action' && c.action === action;
}

// ---------- payment ----------

/** Cards a player may pay with: bank, properties (not multicolor wilds) and buildings. */
export function payableCards(player: Pick<PlayerState, 'bank' | 'sets' | 'looseBuildings'>): CardId[] {
  const out = [...player.bank];
  for (const s of player.sets) {
    for (const c of s.cards) if (!isAnyWild(c)) out.push(c);
    if (s.house) out.push(s.house);
    if (s.hotel) out.push(s.hotel);
  }
  out.push(...player.looseBuildings);
  return out;
}

export function totalValue(cardIds: readonly CardId[]): number {
  return cardIds.reduce((sum, c) => sum + cardValue(c), 0);
}

/** Removes one payable card from wherever it sits on the player's side of the table. */
export function takeFromTable(player: PlayerState, cardId: CardId): void {
  if (player.bank.includes(cardId)) {
    player.bank = player.bank.filter((c) => c !== cardId);
    return;
  }
  if (player.looseBuildings.includes(cardId)) {
    player.looseBuildings = player.looseBuildings.filter((c) => c !== cardId);
    return;
  }
  for (const s of player.sets) {
    if (s.house === cardId) {
      s.house = null;
      tidyBuildings(player);
      return;
    }
    if (s.hotel === cardId) {
      s.hotel = null;
      tidyBuildings(player);
      return;
    }
  }
  removeProperty(player, cardId);
}

/**
 * Gives a property card to a player. A plain property only fits one color, so it is placed for them;
 * a wild waits in toPlace until its new owner chooses where it goes.
 */
export function receiveProperty(state: GameState, player: PlayerState, cardId: CardId): SetId | null {
  const def = card(cardId);
  if (def.kind === 'property') return placeProperty(state, player, cardId, def.color, undefined);
  player.toPlace.push(cardId);
  return null;
}

/** Hands a paid card to its receiver: properties to the property area, everything else to the bank. */
export function receivePayment(state: GameState, player: PlayerState, cardId: CardId): void {
  const kind = card(cardId).kind;
  if (kind === 'property' || kind === 'wild') receiveProperty(state, player, cardId);
  else player.bank.push(cardId);
}

/** Deep copy of plain JSON data. GameState is plain JSON by design, so this is exact. */
export function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

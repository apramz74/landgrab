// The rules engine: createGame() and apply(). Pure functions over plain JSON state.

import {
  RuleViolation,
  canPlace,
  clone,
  check,
  discardStrandedWilds,
  currentPlayer,
  fail,
  findProperty,
  findSet,
  getPlayer,
  hasRealProperty,
  hasWon,
  isComplete,
  payableCards,
  placeProperty,
  receivePayment,
  receiveProperty,
  removeProperty,
  rentFor,
  takeFromTable,
  tidyBuildings,
  totalValue,
} from './board';
import { CARD_LIST, COLOR_DEFS, card, isAction } from './cards';
import { DEFAULT_CONFIG, MAX_PLAYERS, MIN_PLAYERS } from './config';
import { randomInt, shuffle } from './rng';
import type {
  ApplyResult,
  CardId,
  GameConfig,
  GameEvent,
  GameState,
  Intent,
  PendingAction,
  PendingEffect,
  PlayerId,
  PlayerState,
  TargetState,
} from './types';

export const DEBT_COLLECTOR_AMOUNT = 5;
export const BIRTHDAY_AMOUNT = 2;

export interface NewGameOptions {
  players: { id: PlayerId; name: string }[];
  seed: number;
  config?: Partial<GameConfig>;
  /** Seat index of the first player; random from the seed when left out. */
  firstPlayer?: number;
}

/** Shuffles, deals and starts the first turn (including its automatic draw). */
export function createGame(options: NewGameOptions): GameState {
  const { players, seed } = options;
  if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) {
    throw new Error(`Landgrab needs ${MIN_PLAYERS} to ${MAX_PLAYERS} players`);
  }
  if (new Set(players.map((p) => p.id)).size !== players.length) throw new Error('Player ids must be unique');
  const config = { ...DEFAULT_CONFIG, ...options.config };
  const drawPile = CARD_LIST.map((c) => c.id);
  let rngState = shuffle(drawPile, seed | 0);
  let first = options.firstPlayer;
  if (first === undefined) [first, rngState] = randomInt(players.length, rngState);

  const state: GameState = {
    version: 0,
    config,
    players: players.map((p) => ({
      id: p.id,
      name: p.name,
      hand: [],
      bank: [],
      sets: [],
      looseBuildings: [],
      toPlace: [],
    })),
    currentPlayer: first,
    turnNumber: 0,
    phase: 'play',
    playsLeft: 0,
    drawPile,
    discardPile: [],
    pending: null,
    winner: null,
    rngState,
    nextSetNumber: 1,
  };
  for (let round = 0; round < config.handSize; round++) {
    for (const p of state.players) p.hand.push(state.drawPile.pop()!);
  }
  startTurn(state, []);
  return state;
}

/**
 * Applies one player's intent. Never mutates the input: returns a new state and the public events,
 * or a rule error that leaves the game as it was.
 */
/** Plays that only touch your own table and reveal nothing, so they can be taken back. */
const UNDOABLE = new Set<Intent['type']>(['bank', 'playProperty', 'playBuilding', 'rearrange']);

/** Whether this player can undo now: their turn, nothing pending, and an undoable play to take back. */
export function canUndo(state: GameState, playerId: PlayerId): boolean {
  return (
    state.phase === 'play' && !state.pending && state.players[state.currentPlayer]!.id === playerId && (state.undo?.length ?? 0) > 0
  );
}

export function apply(state: GameState, playerId: PlayerId, intent: Intent): ApplyResult {
  if (state.phase === 'gameOver') return { ok: false, error: { code: 'game_over', message: 'The game is over' } };
  if (intent.type === 'undo') {
    if (!canUndo(state, playerId)) return { ok: false, error: { code: 'cannot_undo', message: 'There is nothing to undo' } };
    const stack = state.undo!;
    const prev = clone(stack[stack.length - 1]!);
    prev.undo = stack.slice(0, -1).map(clone);
    prev.version = state.version + 1;
    return { ok: true, state: prev, events: [{ type: 'undone', playerId }] };
  }
  const next = clone(state);
  const events: GameEvent[] = [];
  try {
    handle(next, playerId, intent, events);
    discardStrandedWilds(next, events);
  } catch (e) {
    if (e instanceof RuleViolation) return { ok: false, error: { code: e.code, message: e.message } };
    throw e;
  }
  checkWinner(next, events);
  // Keep a snapshot to undo back to, or forget them all once something that can't be undone happens.
  if (UNDOABLE.has(intent.type) && next.phase === 'play' && next.players[next.currentPlayer]!.id === playerId && next.turnNumber === state.turnNumber) {
    const snap = clone(state);
    delete snap.undo;
    next.undo = [...(state.undo ?? []), snap];
  } else {
    delete next.undo;
  }
  next.version++;
  return { ok: true, state: next, events };
}

function handle(s: GameState, playerId: PlayerId, intent: Intent, ev: GameEvent[]): void {
  const player = getPlayer(s, playerId);
  switch (intent.type) {
    case 'bank': {
      requirePlay(s, player);
      const def = card(intent.cardId);
      check(def.kind !== 'property' && def.kind !== 'wild', 'cannot_bank', 'Properties cannot go in the bank');
      takeFromHand(player, intent.cardId);
      player.bank.push(intent.cardId);
      usePlays(s, 1);
      ev.push({ type: 'banked', playerId, cardId: intent.cardId });
      return;
    }
    case 'playProperty': {
      requirePlay(s, player);
      const kind = card(intent.cardId).kind;
      check(kind === 'property' || kind === 'wild', 'not_property', 'That card is not a property');
      takeFromHand(player, intent.cardId);
      const setId = placeProperty(s, player, intent.cardId, intent.color, intent.setId);
      usePlays(s, 1);
      ev.push({ type: 'propertyPlayed', playerId, cardId: intent.cardId, setId });
      return;
    }
    case 'rearrange': {
      if (s.config.rearrangeUsesPlay) requirePlay(s, player);
      else requireTurn(s, player);
      const from = player.sets.find((x) => x.cards.includes(intent.cardId));
      check(from, 'not_on_table', 'That card is not in your property area');
      check(intent.setId !== from.id, 'same_set', 'The card is already in that set');
      const sameColor = from.color === intent.color;
      if (sameColor) {
        check(!isComplete(from) && intent.setId !== 'new', 'same_set', 'Choose another color or combine incomplete sets');
      }
      const unplaced = player.toPlace.length;
      removeProperty(player, intent.cardId, sameColor);
      check(player.toPlace.length === unplaced, 'needs_anchor', 'Moving that card would leave a multicolor wild on its own');
      const setId = placeProperty(s, player, intent.cardId, intent.color, intent.setId);
      if (s.config.rearrangeUsesPlay) usePlays(s, 1);
      ev.push({ type: 'rearranged', playerId, cardId: intent.cardId, setId });
      return;
    }
    case 'passGo': {
      requirePlay(s, player);
      requireAction(intent.cardId, 'passGo');
      takeFromHand(player, intent.cardId);
      s.discardPile.push(intent.cardId);
      usePlays(s, 1);
      ev.push({ type: 'actionPlayed', playerId, cardIds: [intent.cardId], targets: [] });
      drawCards(s, player, 2, ev);
      return;
    }
    case 'playBuilding': {
      requirePlay(s, player);
      const def = card(intent.cardId);
      check(def.kind === 'action' && (def.action === 'house' || def.action === 'hotel'), 'not_building', 'That card is not a house or hotel');
      const set = player.sets.find((x) => x.id === intent.setId);
      check(set, 'unknown_set', 'You have no such set');
      check(isComplete(set), 'set_incomplete', 'Buildings go on a complete set');
      check(COLOR_DEFS[set.color].allowsBuildings, 'no_buildings', `No buildings on ${set.color}`);
      if (def.action === 'house') {
        check(!set.house, 'has_house', 'That set already has a house');
      } else {
        check(set.house, 'needs_house', 'A hotel needs a house on the set first');
        check(!set.hotel, 'has_hotel', 'That set already has a hotel');
      }
      takeFromHand(player, intent.cardId);
      set[def.action] = intent.cardId;
      usePlays(s, 1);
      ev.push({ type: 'propertyPlayed', playerId, cardId: intent.cardId, setId: set.id });
      return;
    }
    case 'playRent': {
      requirePlay(s, player);
      const def = card(intent.cardId);
      check(def.kind === 'rent', 'not_rent', 'That card is not a rent card');
      const set = player.sets.find((x) => x.id === intent.setId);
      check(set, 'unknown_set', 'Charge rent on one of your own sets');
      check(def.colors === 'any' || def.colors.includes(set.color), 'wrong_color', `This rent card does not cover ${set.color}`);
      check(hasRealProperty(set), 'no_rent', 'A multicolor wild alone cannot be charged rent');
      const doubles = intent.doubleRentIds ?? [];
      check(new Set(doubles).size === doubles.length, 'duplicate_card', 'Each Double the Rent card counts once');
      for (const d of doubles) {
        requireAction(d, 'doubleRent');
        check(player.hand.includes(d), 'not_in_hand', 'That Double the Rent is not in your hand');
      }
      check(s.playsLeft >= 1 + doubles.length, 'no_plays', 'Not enough plays left for the Double the Rent cards');
      let targets: PlayerId[];
      if (def.targets === 'onePlayer') {
        check(intent.targetId && intent.targetId !== playerId, 'bad_target', 'Choose another player to charge');
        getPlayer(s, intent.targetId);
        targets = [intent.targetId];
      } else {
        targets = others(s, playerId);
      }
      const base = rentFor(set, s.config);
      const cardIds = [intent.cardId, ...doubles];
      for (const c of cardIds) takeFromHand(player, c);
      s.discardPile.push(...cardIds);
      usePlays(s, cardIds.length);
      startPending(s, playerId, cardIds, targets, {
        kind: 'charge',
        reason: 'rent',
        amount: base * 2 ** doubles.length,
        baseAmount: base,
        doubles: doubles.length,
        color: set.color,
      }, ev);
      return;
    }
    case 'debtCollector': {
      requirePlay(s, player);
      requireAction(intent.cardId, 'debtCollector');
      check(intent.targetId !== playerId, 'bad_target', 'Choose another player');
      getPlayer(s, intent.targetId);
      playActionCard(s, player, intent.cardId);
      startPending(s, playerId, [intent.cardId], [intent.targetId], charge('debtCollector', DEBT_COLLECTOR_AMOUNT), ev);
      return;
    }
    case 'birthday': {
      requirePlay(s, player);
      requireAction(intent.cardId, 'birthday');
      playActionCard(s, player, intent.cardId);
      startPending(s, playerId, [intent.cardId], others(s, playerId), charge('birthday', BIRTHDAY_AMOUNT), ev);
      return;
    }
    case 'slyDeal': {
      requirePlay(s, player);
      requireAction(intent.cardId, 'slyDeal');
      const victim = stealable(s, playerId, intent.takeCardId);
      playActionCard(s, player, intent.cardId);
      startPending(s, playerId, [intent.cardId], [victim], { kind: 'slyDeal', takeCardId: intent.takeCardId }, ev);
      return;
    }
    case 'forcedDeal': {
      requirePlay(s, player);
      requireAction(intent.cardId, 'forcedDeal');
      const mine = player.sets.find((x) => x.cards.includes(intent.giveCardId));
      check(mine, 'not_on_table', 'Offer one of your own properties');
      check(!isComplete(mine), 'set_complete', 'You cannot give a card from a complete set');
      const victim = stealable(s, playerId, intent.takeCardId);
      playActionCard(s, player, intent.cardId);
      startPending(s, playerId, [intent.cardId], [victim], {
        kind: 'forcedDeal',
        giveCardId: intent.giveCardId,
        takeCardId: intent.takeCardId,
      }, ev);
      return;
    }
    case 'dealBreaker': {
      requirePlay(s, player);
      requireAction(intent.cardId, 'dealBreaker');
      const found = findSet(s, intent.setId);
      check(found && found.owner.id !== playerId, 'bad_target', 'Choose another player\'s set');
      check(isComplete(found.set), 'set_incomplete', 'Deal Breaker takes only a complete set');
      playActionCard(s, player, intent.cardId);
      startPending(s, playerId, [intent.cardId], [found.owner.id], { kind: 'dealBreaker', setId: intent.setId }, ev);
      return;
    }
    case 'endTurn': {
      requireTurn(s, player);
      const limit = s.config.handLimit;
      if (limit !== null && player.hand.length > limit) s.phase = 'discard';
      else nextTurn(s, ev);
      return;
    }
    case 'discard': {
      check(s.phase === 'discard' && currentPlayer(s).id === playerId, 'not_discarding', 'You have nothing to discard now');
      const need = player.hand.length - (s.config.handLimit ?? player.hand.length);
      check(new Set(intent.cardIds).size === intent.cardIds.length, 'duplicate_card', 'Each card counts once');
      check(intent.cardIds.length === need, 'wrong_count', `Discard exactly ${need} card(s)`);
      for (const c of intent.cardIds) takeFromHand(player, c);
      s.discardPile.push(...intent.cardIds);
      ev.push({ type: 'discarded', playerId, cardIds: intent.cardIds });
      nextTurn(s, ev);
      return;
    }
    case 'justSayNo': {
      const { pending, target, side } = chainFor(s, playerId, intent.targetId);
      requireAction(intent.cardId, 'justSayNo');
      const costsPlay = jsnCostsPlay(s, playerId);
      if (costsPlay) check(s.playsLeft > 0, 'no_plays', 'You have used all your plays this turn');
      takeFromHand(player, intent.cardId);
      if (costsPlay) usePlays(s, 1);
      s.discardPile.push(intent.cardId);
      target.jsnCount++;
      target.waitingOn = side === 'target' ? 'actor' : 'target';
      ev.push({ type: 'justSayNo', playerId, cardId: intent.cardId, chainOf: target.playerId });
      settle(s, pending, ev);
      return;
    }
    case 'accept': {
      const { pending, target } = chainFor(s, playerId, intent.targetId);
      closeChain(s, pending, target, playerId, ev);
      settle(s, pending, ev);
      return;
    }
    case 'pay': {
      const pending = s.pending;
      check(pending && pending.effect.kind === 'charge', 'nothing_owed', 'You do not owe anything');
      const target = pending.targets.find((t) => t.playerId === playerId);
      check(target && target.stage === 'pay', 'nothing_owed', 'You do not owe anything now');
      const ids = intent.cardIds;
      check(new Set(ids).size === ids.length, 'duplicate_card', 'Each card counts once');
      const payable = payableCards(player);
      for (const c of ids) check(payable.includes(c), 'not_payable', `${c} cannot be used to pay`);
      const coversDebt = totalValue(ids) >= target.amount;
      const isEverything = ids.length === payable.length;
      check(coversDebt || isEverything, 'too_little', `Pay at least ${target.amount}, or everything you have`);
      const receiver = getPlayer(s, pending.actor);
      for (const c of ids) {
        takeFromTable(player, c);
        receivePayment(s, receiver, c);
      }
      tidyBuildings(receiver);
      target.stage = 'done';
      ev.push({ type: 'paid', from: playerId, to: receiver.id, cardIds: ids });
      settle(s, pending, ev);
      return;
    }
    case 'placeReceived': {
      check(player.toPlace.includes(intent.cardId), 'not_received', 'You have no such card to place');
      player.toPlace = player.toPlace.filter((c) => c !== intent.cardId);
      const setId = placeProperty(s, player, intent.cardId, intent.color, intent.setId);
      ev.push({ type: 'placed', playerId, cardId: intent.cardId, setId });
      return;
    }
    case 'undo':
      return fail('cannot_undo', 'Undo is handled before the rules run');
    default: {
      const unknown: never = intent;
      fail('unknown_intent', `Unknown intent ${(unknown as { type: string }).type}`);
    }
  }
}

// ---------- turn flow ----------

function requireTurn(s: GameState, player: PlayerState): void {
  check(s.phase !== 'respond', 'waiting', 'Waiting for other players to respond');
  check(s.phase === 'play' && currentPlayer(s).id === player.id, 'not_your_turn', 'It is not your turn');
  check(!player.toPlace.some((c) => canPlace(player, c)), 'place_first', 'Place your unplaced properties first');
}

function requirePlay(s: GameState, player: PlayerState): void {
  requireTurn(s, player);
  check(s.playsLeft > 0, 'no_plays', 'You have used all your plays this turn');
}

/** On your own turn a Just Say No uses a play (config `jsnUsesPlayOnOwnTurn`); off your turn it is free. */
function jsnCostsPlay(s: GameState, playerId: PlayerId): boolean {
  return !!s.config.jsnUsesPlayOnOwnTurn && playerId === currentPlayer(s).id;
}

/** Holds a Just Say No and may play it now. */
export function canSayNo(s: GameState, player: PlayerState): boolean {
  if (!player.hand.some((c) => isAction(c, 'justSayNo'))) return false;
  return !jsnCostsPlay(s, player.id) || s.playsLeft > 0;
}

function usePlays(s: GameState, n: number): void {
  s.playsLeft -= n;
}

function requireAction(cardId: CardId, action: string): void {
  check(isAction(cardId, action), 'wrong_card', `That card is not ${action}`);
}

function takeFromHand(player: PlayerState, cardId: CardId): void {
  const i = player.hand.indexOf(cardId);
  check(i >= 0, 'not_in_hand', 'That card is not in your hand');
  player.hand.splice(i, 1);
}

function playActionCard(s: GameState, player: PlayerState, cardId: CardId): void {
  takeFromHand(player, cardId);
  s.discardPile.push(cardId);
  usePlays(s, 1);
}

function others(s: GameState, playerId: PlayerId): PlayerId[] {
  return s.players.filter((p) => p.id !== playerId).map((p) => p.id);
}

function charge(reason: 'debtCollector' | 'birthday', amount: number): PendingEffect {
  return { kind: 'charge', reason, amount, baseAmount: amount, doubles: 0, color: null };
}

/** Checks a property can be taken by Sly Deal or Forced Deal; returns its owner. */
function stealable(s: GameState, actorId: PlayerId, cardId: CardId): PlayerId {
  const found = findProperty(s, cardId);
  check(found && found.owner.id !== actorId, 'bad_target', 'Choose a property another player owns');
  check(!isComplete(found.set), 'set_complete', 'Only Deal Breaker can take from a complete set');
  return found.owner.id;
}

function drawCards(s: GameState, player: PlayerState, n: number, ev: GameEvent[]): void {
  let drawn = 0;
  for (let i = 0; i < n; i++) {
    if (s.drawPile.length === 0) {
      if (s.discardPile.length === 0) break;
      s.drawPile = s.discardPile;
      s.discardPile = [];
      s.rngState = shuffle(s.drawPile, s.rngState);
      ev.push({ type: 'reshuffled', count: s.drawPile.length });
    }
    player.hand.push(s.drawPile.pop()!);
    drawn++;
  }
  ev.push({ type: 'drew', playerId: player.id, count: drawn });
}

function startTurn(s: GameState, ev: GameEvent[]): void {
  const p = currentPlayer(s);
  s.turnNumber++;
  s.phase = 'play';
  s.playsLeft = s.config.playsPerTurn;
  ev.push({ type: 'turnStarted', playerId: p.id, turnNumber: s.turnNumber });
  const n = p.hand.length === 0 && s.config.drawWhenEmpty !== null ? s.config.drawWhenEmpty : s.config.drawPerTurn;
  drawCards(s, p, n, ev);
}

function nextTurn(s: GameState, ev: GameEvent[]): void {
  ev.push({ type: 'turnEnded', playerId: currentPlayer(s).id });
  s.currentPlayer = (s.currentPlayer + 1) % s.players.length;
  startTurn(s, ev);
}

function checkWinner(s: GameState, ev: GameEvent[]): void {
  if (s.winner) return;
  // The player whose turn it is gets priority if two sets complete at once (a Forced Deal can do that).
  const order = [...s.players.slice(s.currentPlayer), ...s.players.slice(0, s.currentPlayer)];
  const winner = order.find((p) => hasWon(p, s.config));
  if (!winner) return;
  s.winner = winner.id;
  s.phase = 'gameOver';
  ev.push({ type: 'gameWon', playerId: winner.id });
}

// ---------- pending actions and Just Say No ----------

function startPending(
  s: GameState,
  actor: PlayerId,
  cardIds: CardId[],
  targetIds: PlayerId[],
  effect: PendingEffect,
  ev: GameEvent[],
): void {
  const amount = effect.kind === 'charge' ? effect.amount : 0;
  const pending: PendingAction = {
    actor,
    cardIds,
    effect,
    targets: targetIds.map(
      (playerId): TargetState => ({ playerId, jsnCount: 0, stage: 'respond', waitingOn: 'target', cancelled: false, amount }),
    ),
  };
  s.pending = pending;
  s.phase = 'respond';
  ev.push({ type: 'actionPlayed', playerId: actor, cardIds, targets: targetIds });
  settle(s, pending, ev);
}

/** Finds the Just Say No chain this player is being asked to answer. */
function chainFor(
  s: GameState,
  playerId: PlayerId,
  targetId: PlayerId | undefined,
): { pending: PendingAction; target: TargetState; side: 'target' | 'actor' } {
  const pending = s.pending;
  check(pending, 'nothing_pending', 'There is nothing to respond to');
  const asTarget = pending.targets.find(
    (t) => t.playerId === playerId && t.stage === 'respond' && t.waitingOn === 'target',
  );
  if (asTarget && (targetId === undefined || targetId === playerId)) return { pending, target: asTarget, side: 'target' };
  if (pending.actor === playerId) {
    const waiting = pending.targets.filter((t) => t.stage === 'respond' && t.waitingOn === 'actor');
    const target = targetId === undefined && waiting.length === 1 ? waiting[0] : waiting.find((t) => t.playerId === targetId);
    check(target, waiting.length > 1 ? 'choose_target' : 'not_asked', 'Say which player you are answering');
    return { pending, target, side: 'actor' };
  }
  fail('not_asked', 'You are not being asked to respond');
}

/** The player being waited on accepts: the chain ends and the action goes ahead or is cancelled. */
function closeChain(s: GameState, pending: PendingAction, t: TargetState, by: PlayerId, ev: GameEvent[]): void {
  let cancelled = t.jsnCount % 2 === 1;
  const effect = pending.effect;
  if (cancelled && effect.kind === 'charge' && effect.doubles > 0 && s.config.jsnCancelsOnlyDoubling) {
    cancelled = false;
    t.amount = effect.baseAmount;
  }
  ev.push({ type: 'accepted', playerId: by, chainOf: t.playerId, cancelled });
  t.cancelled = cancelled;
  if (cancelled) {
    t.stage = 'done';
    return;
  }
  if (effect.kind === 'charge') {
    t.stage = 'pay';
    return;
  }
  resolveSteal(s, pending.actor, t.playerId, effect, ev);
  t.stage = 'done';
}

function resolveSteal(s: GameState, actorId: PlayerId, victimId: PlayerId, effect: PendingEffect, ev: GameEvent[]): void {
  const actor = getPlayer(s, actorId);
  const victim = getPlayer(s, victimId);
  if (effect.kind === 'slyDeal') {
    removeProperty(victim, effect.takeCardId);
    receiveProperty(s, actor, effect.takeCardId);
    ev.push({ type: 'propertyMoved', from: victimId, to: actorId, cardIds: [effect.takeCardId] });
  } else if (effect.kind === 'forcedDeal') {
    removeProperty(actor, effect.giveCardId);
    removeProperty(victim, effect.takeCardId);
    receiveProperty(s, victim, effect.giveCardId);
    receiveProperty(s, actor, effect.takeCardId);
    ev.push({ type: 'propertyMoved', from: victimId, to: actorId, cardIds: [effect.takeCardId] });
    ev.push({ type: 'propertyMoved', from: actorId, to: victimId, cardIds: [effect.giveCardId] });
  } else if (effect.kind === 'dealBreaker') {
    const set = victim.sets.find((x) => x.id === effect.setId)!;
    victim.sets = victim.sets.filter((x) => x !== set);
    actor.sets.push(set);
    tidyBuildings(actor);
    const moved = [...set.cards, ...(set.house ? [set.house] : []), ...(set.hotel ? [set.hotel] : [])];
    ev.push({ type: 'propertyMoved', from: victimId, to: actorId, cardIds: moved });
  }
}

/**
 * Runs everything that needs no human decision: auto-accepts for players holding no Just Say No,
 * zero payments for players with nothing on the table, and closing the action when all are done.
 */
function settle(s: GameState, pending: PendingAction, ev: GameEvent[]): void {
  let changed = true;
  while (changed) {
    changed = false;
    for (const t of pending.targets) {
      if (t.stage === 'respond' && s.config.autoAcceptWithoutJsn) {
        const askedId = t.waitingOn === 'target' ? t.playerId : pending.actor;
        const asked = getPlayer(s, askedId);
        if (!canSayNo(s, asked)) {
          closeChain(s, pending, t, askedId, ev);
          changed = true;
        }
      }
      if (t.stage === 'pay' && payableCards(getPlayer(s, t.playerId)).length === 0) {
        t.stage = 'done';
        ev.push({ type: 'paid', from: t.playerId, to: pending.actor, cardIds: [] });
        changed = true;
      }
    }
  }
  if (pending.targets.every((t) => t.stage === 'done')) {
    s.pending = null;
    s.phase = 'play';
  }
}

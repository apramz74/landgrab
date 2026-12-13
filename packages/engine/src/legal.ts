// Lists the intents a player can make right now. The client uses it to grey out options,
// and CPU players pick from it. Every intent returned is checked against apply().
// Payments and discards are a few sensible choices, not every possible combination.

import { currentPlayer, findSet, isComplete, payableCards } from './board';
import { COLOR_DEFS, card, cardValue, colorsOf, isAction } from './cards';
import { apply, canSayNo } from './game';
import type { CardId, Color, GameState, Intent, PlayerId, PlayerState } from './types';

export function legalIntents(state: GameState, playerId: PlayerId): Intent[] {
  if (state.phase === 'gameOver') return [];
  const player = state.players.find((p) => p.id === playerId);
  if (!player) return [];
  const candidates: Intent[] = [];

  for (const cardId of player.toPlace) {
    for (const p of placements(player, cardId)) candidates.push({ type: 'placeReceived', cardId, ...p });
  }

  const pending = state.pending;
  if (pending) {
    for (const t of pending.targets) {
      const asked =
        t.stage === 'respond' && ((t.waitingOn === 'target' && t.playerId === playerId) || (t.waitingOn === 'actor' && pending.actor === playerId));
      if (asked) {
        const targetId = t.playerId;
        candidates.push({ type: 'accept', targetId });
        const jsn = canSayNo(state, player) ? player.hand.find((c) => isAction(c, 'justSayNo')) : undefined;
        if (jsn) candidates.push({ type: 'justSayNo', cardId: jsn, targetId });
      }
      if (t.stage === 'pay' && t.playerId === playerId) {
        for (const cardIds of paymentOptions(player, t.amount)) candidates.push({ type: 'pay', cardIds });
      }
    }
  }

  const isTurn = currentPlayer(state).id === playerId;
  if (isTurn && state.phase === 'discard') {
    const need = player.hand.length - (state.config.handLimit ?? player.hand.length);
    const cheapest = [...player.hand].sort((a, b) => cardValue(a) - cardValue(b)).slice(0, need);
    candidates.push({ type: 'discard', cardIds: cheapest });
  }

  if (isTurn && state.phase === 'play') {
    candidates.push({ type: 'endTurn' });
    for (const set of player.sets) {
      for (const cardId of set.cards) {
        for (const p of placements(player, cardId)) {
          if (p.setId !== set.id) candidates.push({ type: 'rearrange', cardId, ...p });
        }
      }
    }
    if (state.playsLeft > 0) candidates.push(...handPlays(state, player));
  }

  return candidates.filter((intent) => apply(state, playerId, intent).ok);
}

function placements(player: PlayerState, cardId: CardId): { color: Color; setId: string }[] {
  const out: { color: Color; setId: string }[] = [];
  for (const color of colorsOf(cardId)) {
    for (const s of player.sets) {
      if (s.color === color && s.cards.length < COLOR_DEFS[color].setSize) out.push({ color, setId: s.id });
    }
    out.push({ color, setId: 'new' });
  }
  return out;
}

function handPlays(state: GameState, player: PlayerState): Intent[] {
  const out: Intent[] = [];
  const opponents = state.players.filter((p) => p.id !== player.id);
  const doubles = player.hand.filter((c) => isAction(c, 'doubleRent'));
  const looseProps = (p: PlayerState) => p.sets.filter((s) => !isComplete(s)).flatMap((s) => s.cards);
  for (const cardId of new Set(player.hand)) {
    const def = card(cardId);
    out.push({ type: 'bank', cardId });
    if (def.kind === 'property' || def.kind === 'wild') {
      for (const p of placements(player, cardId)) out.push({ type: 'playProperty', cardId, ...p });
    } else if (def.kind === 'rent') {
      for (const set of player.sets) {
        for (let d = 0; d <= Math.min(doubles.length, 2); d++) {
          const doubleRentIds = doubles.slice(0, d);
          if (def.targets === 'onePlayer') {
            for (const o of opponents) out.push({ type: 'playRent', cardId, setId: set.id, targetId: o.id, doubleRentIds });
          } else out.push({ type: 'playRent', cardId, setId: set.id, doubleRentIds });
        }
      }
    } else if (def.kind === 'action') {
      switch (def.action) {
        case 'passGo':
          out.push({ type: 'passGo', cardId });
          break;
        case 'birthday':
          out.push({ type: 'birthday', cardId });
          break;
        case 'debtCollector':
          for (const o of opponents) out.push({ type: 'debtCollector', cardId, targetId: o.id });
          break;
        case 'house':
        case 'hotel':
          for (const s of player.sets) out.push({ type: 'playBuilding', cardId, setId: s.id });
          break;
        case 'slyDeal':
          for (const o of opponents) for (const take of looseProps(o)) out.push({ type: 'slyDeal', cardId, takeCardId: take });
          break;
        case 'forcedDeal':
          for (const give of looseProps(player))
            for (const o of opponents) for (const take of looseProps(o)) out.push({ type: 'forcedDeal', cardId, giveCardId: give, takeCardId: take });
          break;
        case 'dealBreaker':
          for (const o of opponents) for (const s of o.sets) if (findSet(state, s.id)) out.push({ type: 'dealBreaker', cardId, setId: s.id });
          break;
        default:
          break;
      }
    }
  }
  return out;
}

/** A few ways to pay: everything if that is all you have, else cheapest-first and biggest-first. */
export function paymentOptions(player: PlayerState, amount: number): CardId[][] {
  const payable = payableCards(player);
  const total = payable.reduce((s, c) => s + cardValue(c), 0);
  if (total <= amount) return [payable];
  const greedy = (sorted: CardId[]) => {
    const pick: CardId[] = [];
    let sum = 0;
    for (const c of sorted) {
      if (sum >= amount) break;
      pick.push(c);
      sum += cardValue(c);
    }
    return pick;
  };
  const byValue = [...payable].sort((a, b) => cardValue(a) - cardValue(b));
  const options = [greedy(byValue), greedy([...byValue].reverse())];
  const bankFirst = [...player.bank].sort((a, b) => cardValue(b) - cardValue(a));
  if (bankFirst.reduce((s, c) => s + cardValue(c), 0) >= amount) options.push(greedy(bankFirst));
  const seen = new Set<string>();
  return options.filter((o) => {
    const key = [...o].sort().join(',');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

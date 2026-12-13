// CPU opponents: pick one intent at a time from legalIntents() with simple scoring.
// The aim is believable play that exercises every screen, not a strong player.

import {
  COLOR_DEFS,
  card,
  colorsOf,
  isAnyWild,
  isComplete,
  legalIntents,
  payableCards,
  rentFor,
  type CardId,
  type Color,
  type GameState,
  type Intent,
  type PlayerId,
  type PlayerState,
  type PropertySet,
} from '@landgrab/engine';

const playerOf = (s: GameState, id: PlayerId) => s.players.find((p) => p.id === id)!;
const isAct = (id: CardId, action: string) => {
  const c = card(id);
  return c.kind === 'action' && c.action === action;
};

/** Who has to act next, or null when nobody does (game over). */
export function nextActor(s: GameState): PlayerId | null {
  if (s.phase === 'gameOver') return null;
  const p = s.pending;
  if (p) {
    for (const t of p.targets) {
      if (t.stage === 'respond') return t.waitingOn === 'target' ? t.playerId : p.actor;
      if (t.stage === 'pay') return t.playerId;
    }
  }
  return s.players[s.currentPlayer]!.id;
}

/** Players (other than the current actor) holding a wild they could place right now. */
export function playersWithPlacements(s: GameState): PlayerId[] {
  return s.players.filter((p) => p.toPlace.length > 0 && legalIntents(s, p.id).some((i) => i.type === 'placeReceived')).map((p) => p.id);
}

export function cpuIntent(s: GameState, me: PlayerId): Intent | null {
  const legal = legalIntents(s, me);
  if (legal.length === 0) return null;
  const p = playerOf(s, me);
  const of = <T extends Intent['type']>(t: T) => legal.filter((i): i is Extract<Intent, { type: T }> => i.type === t);

  const place = of('placeReceived');
  if (place.length) return best(place, (i) => placementScore(p, i.color, i.setId));

  const jsn = of('justSayNo');
  const accept = of('accept');
  if (jsn.length || accept.length) {
    if (jsn.length && worthSayingNo(s, me)) return jsn[0]!;
    return accept[0] ?? jsn[0]!;
  }

  const pay = of('pay');
  if (pay.length) {
    const owed = s.pending!.targets.find((t) => t.playerId === me)!.amount;
    return { type: 'pay', cardIds: choosePayment(p, owed) };
  }

  const discard = of('discard');
  if (discard.length) {
    const need = p.hand.length - (s.config.handLimit ?? p.hand.length);
    const order = [...p.hand].sort((a, b) => keepScore(p, a) - keepScore(p, b));
    return { type: 'discard', cardIds: order.slice(0, need) };
  }

  if (s.phase !== 'play' || s.players[s.currentPlayer]!.id !== me) return null;

  let top: Intent = { type: 'endTurn' };
  let topScore = 8;
  const others = s.players.filter((o) => o.id !== me);
  for (const i of legal) {
    const sc = playScore(s, p, others, i);
    if (sc > topScore) {
      top = i;
      topScore = sc;
    }
  }
  return top;
}

function best<T>(items: T[], score: (t: T) => number): T {
  let b = items[0] as T;
  let bs = -Infinity;
  for (const it of items) {
    const sc = score(it);
    if (sc > bs) {
      b = it;
      bs = sc;
    }
  }
  return b;
}

function setsOf(p: PlayerState, color: Color): PropertySet[] {
  return p.sets.filter((x) => x.color === color);
}

/** How good it is to put a property of this color into the given set ('new' or undefined = auto). */
function placementScore(p: PlayerState, color: Color, setId: string | undefined): number {
  const size = COLOR_DEFS[color].setSize;
  const set = setId && setId !== 'new' ? p.sets.find((x) => x.id === setId) : undefined;
  if (!set) {
    // A new set: fine if we don't already have a growing one of this color.
    return setsOf(p, color).some((x) => !isComplete(x)) ? 5 : 40 - size;
  }
  const after = set.cards.length + 1;
  if (after === size) return 100;
  return 50 + (after / size) * 30;
}

/** How useful a property card would be to this player (for stealing). */
function wantScore(p: PlayerState, cardId: CardId): number {
  let bestScore = 10 + card(cardId).value;
  for (const color of colorsOf(cardId)) {
    for (const set of setsOf(p, color)) {
      if (isComplete(set)) continue;
      const left = COLOR_DEFS[color].setSize - set.cards.length;
      bestScore = Math.max(bestScore, left === 1 ? 90 : 60);
    }
  }
  return bestScore;
}

function playScore(s: GameState, p: PlayerState, others: PlayerState[], i: Intent): number {
  switch (i.type) {
    case 'playProperty':
      return 30 + placementScore(p, i.color, i.setId) * 0.7;
    case 'dealBreaker': {
      const owner = s.players.find((o) => o.sets.some((x) => x.id === i.setId))!;
      const set = owner.sets.find((x) => x.id === i.setId)!;
      return 110 + (set.house ? 5 : 0) + (set.hotel ? 5 : 0);
    }
    case 'slyDeal':
      return 40 + wantScore(p, i.takeCardId) * 0.6;
    case 'forcedDeal': {
      const gain = wantScore(p, i.takeCardId);
      const giveSet = p.sets.find((x) => x.cards.includes(i.giveCardId))!;
      const loss = 10 + giveSet.cards.length * 15 + card(i.giveCardId).value;
      return gain - loss > 20 ? 30 + (gain - loss) * 0.5 : 0;
    }
    case 'playRent': {
      const set = p.sets.find((x) => x.id === i.setId)!;
      const base = rentFor(set, s.config);
      const doubles = i.doubleRentIds?.length ?? 0;
      const payers = card(i.cardId).kind === 'rent' && (card(i.cardId) as { targets: string }).targets === 'onePlayer' ? 1 : others.length;
      if (base < 2 && doubles > 0) return 0;
      const total = base * 2 ** doubles * payers;
      // Doubling costs a play; only worth it for a decent base.
      const penalty = doubles * 6;
      if (total < 2) return 12;
      return 40 + Math.min(total, 30) - penalty;
    }
    case 'debtCollector': {
      const target = playerOf(s, i.targetId);
      const worth = payableCards(target).reduce((n, c) => n + card(c).value, 0);
      return worth === 0 ? 5 : 55 + Math.min(worth, 10) / 2;
    }
    case 'birthday':
      return 35 + others.length * 4;
    case 'playBuilding':
      return 75;
    case 'passGo':
      return s.playsLeft >= 2 ? 70 : 25;
    case 'bank': {
      const c = card(i.cardId);
      const bankTotal = p.bank.reduce((n, x) => n + card(x).value, 0);
      if (c.kind === 'money') return 28 + c.value + (bankTotal < 6 ? 10 : 0);
      if (c.kind === 'action' && ['justSayNo', 'dealBreaker'].includes(c.action)) return 0;
      // An action or rent card with nothing to do: bank it if money is thin or the hand is full.
      const crowded = p.hand.length - s.playsLeft > (s.config.handLimit ?? 99) ? 15 : 0;
      return (bankTotal < 4 ? 14 : 4) + crowded + c.value;
    }
    default:
      return 0;
  }
}

/** Should this player play Just Say No on what they're being asked about? */
function worthSayingNo(s: GameState, me: PlayerId): boolean {
  const pending = s.pending!;
  const p = playerOf(s, me);
  const e = pending.effect;
  if (e.kind === 'dealBreaker') return true;
  const iAmActor = pending.actor === me;
  if (e.kind === 'slyDeal' || e.kind === 'forcedDeal') {
    if (iAmActor) return wantScore(p, e.takeCardId) >= 60;
    const found = p.sets.find((x) => x.cards.includes(e.takeCardId));
    return !!found && found.cards.length >= 2;
  }
  if (e.kind === 'charge') {
    const t = pending.targets.find((x) => (iAmActor ? x.waitingOn === 'actor' : x.playerId === me))!;
    const worth = payableCards(iAmActor ? playerOf(s, t.playerId) : p).reduce((n, c) => n + card(c).value, 0);
    if (iAmActor) return t.amount >= 5 && worth >= 5;
    return t.amount >= 4 && worth > 0;
  }
  return false;
}

/** How much the player would hate to lose a card it can pay with. Raw value plus a property penalty. */
function payCost(p: PlayerState, cardId: CardId): number {
  const def = card(cardId);
  if (p.bank.includes(cardId)) return def.value;
  const set = p.sets.find((x) => x.cards.includes(cardId) || x.house === cardId || x.hotel === cardId);
  if (!set) return def.value + 2;
  if (set.house === cardId || set.hotel === cardId) return def.value + 3;
  return def.value + 5 + (isComplete(set) ? 12 : set.cards.length * 2);
}

/** Cheapest way to cover the debt; everything when it can't be covered. */
export function choosePayment(p: PlayerState, owed: number): CardId[] {
  const payable = payableCards(p);
  const total = payable.reduce((n, c) => n + card(c).value, 0);
  if (total <= owed) return payable;
  const cands = payable.filter((c) => card(c).value > 0).sort((a, b) => payCost(p, a) - payCost(p, b)).slice(0, 16);
  let bestSet: CardId[] | null = null;
  let bestCost = Infinity;
  const n = cands.length;
  for (let mask = 1; mask < 1 << n; mask++) {
    let v = 0;
    let cost = 0;
    for (let b = 0; b < n; b++) {
      if (mask & (1 << b)) {
        v += card(cands[b]!).value;
        cost += payCost(p, cands[b]!);
      }
    }
    if (v >= owed && cost < bestCost) {
      bestCost = cost;
      bestSet = cands.filter((_, b) => mask & (1 << b));
    }
  }
  return bestSet ?? payable;
}

/** Higher = keep. Used for discarding. */
function keepScore(p: PlayerState, cardId: CardId): number {
  const c = card(cardId);
  if (c.kind === 'property' || c.kind === 'wild') return 50 + (isAnyWild(cardId) ? 10 : 0);
  if (c.kind === 'money') return 20 + c.value;
  if (c.kind === 'rent') return p.sets.some((x) => c.colors === 'any' || c.colors.includes(x.color)) ? 30 : 8;
  if (isAct(cardId, 'justSayNo') || isAct(cardId, 'dealBreaker')) return 45;
  return 15 + c.value;
}

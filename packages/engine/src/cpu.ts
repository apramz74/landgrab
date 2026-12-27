// CPU opponents: pick one intent at a time from legalIntents().
// Four levels:
//   easy   - the original CPU: a fixed score for each kind of play, no thought for who it hurts.
//   normal - the same scoring with sharper judgment: picks on the leader, saves Just Say No for
//            what matters, holds weak steals and tiny rents, plays properties before charging rent,
//            and avoids paying with cards that finish someone's set.
//   hard   - normal's answers to Just Say No and payments, but on its own turn it tries each play on
//            a copy of the game and keeps the one that leaves the best board (see boardValue).
//   extraHard - searches promising sequences of up to three moves on its turn.
// A CPU never looks at hidden cards: only its own hand and the public table.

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
  apply,
  completeSets,
} from './index';

export type CpuLevel = 'easy' | 'normal' | 'hard' | 'extraHard';
export const CPU_LEVELS: readonly CpuLevel[] = ['easy', 'normal', 'hard', 'extraHard'];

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

export function cpuIntent(s: GameState, me: PlayerId, level: CpuLevel = 'hard'): Intent | null {
  const legal = legalIntents(s, me);
  if (legal.length === 0) return null;
  const p = playerOf(s, me);
  const of = <T extends Intent['type']>(t: T) => legal.filter((i): i is Extract<Intent, { type: T }> => i.type === t);

  const place = of('placeReceived');
  if (place.length) return best(place, (i) => placementScore(p, i.color, i.setId));

  const jsn = of('justSayNo');
  const accept = of('accept');
  if (jsn.length || accept.length) {
    if (jsn.length && (level === 'easy' ? worthSayingNo(s, me) : smartSayNo(s, me))) return jsn[0]!;
    return accept[0] ?? jsn[0]!;
  }

  const pay = of('pay');
  if (pay.length) {
    const owed = s.pending!.targets.find((t) => t.playerId === me)!.amount;
    return { type: 'pay', cardIds: choosePayment(p, owed, level === 'easy' ? undefined : playerOf(s, s.pending!.actor)) };
  }

  const discard = of('discard');
  if (discard.length) {
    const need = p.hand.length - (s.config.handLimit ?? p.hand.length);
    const order = [...p.hand].sort((a, b) => keepScore(p, a) - keepScore(p, b));
    return { type: 'discard', cardIds: order.slice(0, need) };
  }

  if (s.phase !== 'play' || s.players[s.currentPlayer]!.id !== me) return null;
  if (level === 'hard' || level === 'extraHard') return lookAhead(s, me, legal, level === 'extraHard' ? 3 : 1);

  const scoreOf = level === 'easy' ? playScore : smartScore;
  let top: Intent = { type: 'endTurn' };
  let topScore = 8;
  const others = s.players.filter((o) => o.id !== me);
  for (const i of legal) {
    const sc = scoreOf(s, p, others, i);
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
function payCost(p: PlayerState, cardId: CardId, to?: PlayerState): number {
  const def = card(cardId);
  if (p.bank.includes(cardId)) return def.value;
  // Giving a property to the player being paid: worse if it grows or finishes one of their sets.
  let feed = 0;
  if (to && (def.kind === 'property' || def.kind === 'wild')) {
    for (const color of colorsOf(cardId)) {
      for (const x of setsOf(to, color)) if (!isComplete(x)) feed = Math.max(feed, COLOR_DEFS[color].setSize - x.cards.length === 1 ? 25 : 6);
    }
  }
  return feed + propertyPayCost(p, cardId);
}

function propertyPayCost(p: PlayerState, cardId: CardId): number {
  const def = card(cardId);
  const set = p.sets.find((x) => x.cards.includes(cardId) || x.house === cardId || x.hotel === cardId);
  if (!set) return def.value + 2;
  if (set.house === cardId || set.hotel === cardId) return def.value + 3;
  return def.value + 5 + (isComplete(set) ? 12 : set.cards.length * 2);
}

/** Cheapest way to cover the debt; everything when it can't be covered.
 *  With `to` (who gets paid), it avoids handing over cards that help them finish a set. */
export function choosePayment(p: PlayerState, owed: number, to?: PlayerState, maxCards = 16): CardId[] {
  const payable = payableCards(p);
  const total = payable.reduce((n, c) => n + card(c).value, 0);
  if (total <= owed) return payable;
  const cands = payable.filter((c) => card(c).value > 0).sort((a, b) => payCost(p, a, to) - payCost(p, b, to)).slice(0, maxCards);
  let bestSet: CardId[] | null = null;
  let bestCost = Infinity;
  const n = cands.length;
  // Each card appears in many payment subsets, especially during lookahead.
  const costs = cands.map((id) => payCost(p, id, to));
  for (let mask = 1; mask < 1 << n; mask++) {
    let v = 0;
    let cost = 0;
    for (let b = 0; b < n; b++) {
      if (mask & (1 << b)) {
        v += card(cands[b]!).value;
        cost += costs[b]!;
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

// ---------- normal: sharper judgment ----------

const worthOf = (p: PlayerState) => payableCards(p).reduce((n, c) => n + card(c).value, 0);
const completeColors = (p: PlayerState) => new Set(completeSets(p).map((x) => x.color)).size;
const oneAway = (x: PropertySet) => !isComplete(x) && x.cards.length + 1 >= COLOR_DEFS[x.color].setSize;
const ownerOf = (s: GameState, cardId: CardId) => s.players.find((o) => o.sets.some((x) => x.cards.includes(cardId)))!;

/** Rough "how close to winning", for picking whom to hit. */
function threat(p: PlayerState): number {
  let t = completeColors(p) * 100;
  for (const x of p.sets) if (!isComplete(x)) t += (x.cards.length / COLOR_DEFS[x.color].setSize) ** 2 * 40;
  return t + worthOf(p);
}

function smartScore(s: GameState, p: PlayerState, others: PlayerState[], i: Intent): number {
  const lead = others.reduce((a, b) => (threat(b) > threat(a) ? b : a));
  const leadBonus = (o: PlayerState) => (o.id === lead.id ? 15 : 0) + (completeColors(o) >= s.config.setsToWin - 1 ? 25 : 0);
  const handFull = p.hand.length - s.playsLeft > (s.config.handLimit ?? 99);
  const rentColors = new Set(
    p.hand.flatMap((h) => {
      const d = card(h);
      return d.kind === 'rent' ? (d.colors === 'any' ? p.sets.map((x) => x.color) : d.colors) : [];
    }),
  );
  switch (i.type) {
    case 'playProperty':
      // Lay a property down before charging rent on its color.
      return 30 + placementScore(p, i.color, i.setId) * 0.7 + (rentColors.has(i.color) ? 30 : 0);
    case 'dealBreaker': {
      const owner = s.players.find((o) => o.sets.some((x) => x.id === i.setId))!;
      const set = owner.sets.find((x) => x.id === i.setId)!;
      // A second set of a color it already has doesn't count toward the win.
      const dup = completeSets(p).some((x) => x.color === set.color) ? -40 : 0;
      return 110 + rentFor(set, s.config) * 2 + leadBonus(owner) * 2 + dup;
    }
    case 'slyDeal': {
      const owner = ownerOf(s, i.takeCardId);
      const set = owner.sets.find((x) => x.cards.includes(i.takeCardId))!;
      const v = wantScore(p, i.takeCardId) + (oneAway(set) ? 40 + leadBonus(owner) : 0);
      // Hold it for a card that finishes our set or breaks theirs, not a stray.
      if (v < 60 && !handFull) return 0;
      return 40 + v * 0.6;
    }
    case 'forcedDeal': {
      const owner = ownerOf(s, i.takeCardId);
      const set = owner.sets.find((x) => x.cards.includes(i.takeCardId))!;
      const gain = wantScore(p, i.takeCardId) + (oneAway(set) ? 30 + leadBonus(owner) : 0);
      const giveSet = p.sets.find((x) => x.cards.includes(i.giveCardId))!;
      const feeds = colorsOf(i.giveCardId).some((c) => setsOf(owner, c).some(oneAway)) ? 40 : 0;
      const loss = 10 + giveSet.cards.length * 15 + card(i.giveCardId).value + feeds;
      return gain - loss > 20 ? 30 + (gain - loss) * 0.5 : 0;
    }
    case 'playRent': {
      const set = p.sets.find((x) => x.id === i.setId)!;
      const doubles = i.doubleRentIds?.length ?? 0;
      const amount = rentFor(set, s.config) * 2 ** doubles;
      const payers = i.targetId ? [playerOf(s, i.targetId)] : others;
      // What they can actually pay, not what the card says.
      const got = payers.reduce((n, o) => n + Math.min(amount, worthOf(o)), 0);
      const aim = i.targetId ? leadBonus(playerOf(s, i.targetId)) * 0.5 : 0;
      const canGrow = !isComplete(set) && s.playsLeft > 1 && p.hand.some((h) => card(h).kind === 'property' && colorsOf(h).includes(set.color));
      if (canGrow) return 10;
      if (got <= 2 && !handFull) return 9; // a 1M rent wastes the card: wait for a bigger set
      return 40 + Math.min(got, 30) + aim - doubles * 3;
    }
    case 'debtCollector': {
      const target = playerOf(s, i.targetId);
      const worth = worthOf(target);
      return worth === 0 ? 5 : 55 + Math.min(worth, 5) + leadBonus(target) * 0.5;
    }
    case 'bank': {
      const c = card(i.cardId);
      const keep = (c.kind === 'rent' || (c.kind === 'action' && ['slyDeal', 'forcedDeal', 'doubleRent'].includes(c.action))) && !handFull && worthOf(p) >= 3;
      return keep ? 0 : playScore(s, p, others, i);
    }
    default:
      return playScore(s, p, others, i);
  }
}

/** Just Say No only when it matters: a lost set, a card that breaks or feeds a set, or a charge that costs properties. */
function smartSayNo(s: GameState, me: PlayerId): boolean {
  const pending = s.pending!;
  const p = playerOf(s, me);
  const e = pending.effect;
  const iAmActor = pending.actor === me;
  const actor = playerOf(s, pending.actor);
  if (e.kind === 'dealBreaker') return true;
  if (e.kind === 'slyDeal' || e.kind === 'forcedDeal') {
    if (iAmActor) return wantScore(p, e.takeCardId) >= 60;
    const found = p.sets.find((x) => x.cards.includes(e.takeCardId));
    const feedsThem = colorsOf(e.takeCardId).some((c) => setsOf(actor, c).some(oneAway));
    return !!found && (found.cards.length >= 2 || feedsThem);
  }
  if (e.kind === 'charge') {
    const t = pending.targets.find((x) => (iAmActor ? x.waitingOn === 'actor' : x.playerId === me))!;
    if (iAmActor) return Math.min(t.amount, worthOf(playerOf(s, t.playerId))) >= 5;
    const lost = choosePayment(p, t.amount, actor).filter((c) => !p.bank.includes(c));
    const hurts = lost.some((c) => {
      const x = p.sets.find((y) => y.cards.includes(c));
      return !!x && (isComplete(x) || x.cards.length >= 2);
    });
    return hurts || t.amount >= 6;
  }
  return false;
}

// ---------- hard: look one play ahead ----------

/** What a card in hand is worth to keep. Lower than playing it well, higher than wasting it. */
function handValue(cardId: CardId): number {
  const d = card(cardId);
  if (d.kind === 'property' || d.kind === 'wild') return 4;
  if (d.kind === 'money') return d.value * 1.5; // safe from charges, but banked is better
  if (d.kind === 'rent') return 6;
  switch (d.action) {
    case 'justSayNo':
      return 22;
    case 'dealBreaker':
      return 25;
    case 'slyDeal':
      return 14;
    case 'forcedDeal':
      return 8;
    case 'doubleRent':
      return 5;
    default:
      return 6;
  }
}

/** How good a player's table looks: sets (complete ones most), a bonus at two complete colors, and bank. */
function boardValue(s: GameState, p: PlayerState, withHand: boolean): number {
  if (s.winner === p.id) return 1e5;
  const byColor = new Map<Color, number>();
  for (const x of p.sets) {
    const size = COLOR_DEFS[x.color].setSize;
    const v = isComplete(x) ? 120 + rentFor(x, s.config) * 2 : (x.cards.length / size) ** 1.5 * 55 + (x.cards.length + 1 === size ? 10 : 0);
    byColor.set(x.color, Math.max(byColor.get(x.color) ?? 0, v));
  }
  let v = [...byColor.values()].reduce((a, b) => a + b, 0);
  if (completeColors(p) >= s.config.setsToWin - 1) v += 80;
  const bank = p.bank.reduce((n, c) => n + card(c).value, 0);
  v += Math.min(bank, 12) * 3 + Math.max(0, bank - 12) * 0.5;
  if (withHand) for (const h of p.hand) v += handValue(h);
  return v;
}

/** My board minus the best opponent's. */
function evaluate(s: GameState, me: PlayerId): number {
  const mine = boardValue(s, playerOf(s, me), true);
  const theirs = Math.max(...s.players.filter((o) => o.id !== me).map((o) => boardValue(s, o, false)));
  return mine - theirs;
}

/** Plays an intent out on a copy, assuming everyone accepts and pays sensibly, then places what we got. */
function playOut(s: GameState, me: PlayerId, intent: Intent): GameState | null {
  const r = apply(s, me, intent);
  if (!r.ok) return null;
  let st = r.state;
  for (let guard = 0; st.pending && guard < 20; guard++) {
    const pending: NonNullable<GameState['pending']> = st.pending;
    const t = pending.targets.find((x) => x.stage !== 'done')!;
    const who = t.stage === 'respond' ? (t.waitingOn === 'target' ? t.playerId : pending.actor) : t.playerId;
    const next: Intent =
      t.stage === 'respond' ? { type: 'accept', targetId: t.playerId } : { type: 'pay', cardIds: choosePayment(playerOf(st, who), t.amount, playerOf(st, pending.actor), 8) }; // 8: a quick guess is enough here
    const rr = apply(st, who, next);
    if (!rr.ok) return null;
    st = rr.state;
  }
  for (let guard = 0; guard < 10 && playerOf(st, me).toPlace.length; guard++) {
    const place = legalIntents(st, me).filter((x): x is Extract<Intent, { type: 'placeReceived' }> => x.type === 'placeReceived');
    if (!place.length) break;
    const rr = apply(st, me, best(place, (x) => placementScore(playerOf(st, me), x.color, x.setId)));
    if (!rr.ok) break;
    st = rr.state;
  }
  return st;
}

interface Candidate {
  first: Intent;
  state: GameState;
  value: number;
}

// Keep only four boards per depth to bound the cost on crowded tables.
// Replan after each real move, since opponents can refuse or pay differently.
function lookAhead(s: GameState, me: PlayerId, legal: Intent[], depth: number): Intent {
  let top: Intent = { type: 'endTurn' };
  let topValue = evaluate(s, me);
  let frontier: Candidate[] = [{ first: top, state: s, value: topValue }];
  for (let step = 0; step < depth && frontier.length; step++) {
    const next: Candidate[] = [];
    for (const node of frontier) {
      const moves = step === 0 ? legal : legalIntents(node.state, me);
      for (const i of distinctMoves(node.state, me, moves, depth > 1)) {
        const first = step === 0 ? i : node.first;
        let value: number;
        if (i.type === 'passGo') {
          // Estimate the draw and stop this branch without seeing the next cards.
          value = node.value - handValue(i.cardId) + (node.state.playsLeft >= 2 ? 22 : 16);
        } else {
          const after = playOut(node.state, me, i);
          if (!after) continue;
          if (depth > 1 && after.winner === me) return first;
          value = evaluate(after, me);
          // Free rearrangements must improve the board to prevent cycles.
          if (step + 1 < depth && after.phase === 'play' && nextActor(after) === me &&
              (i.type !== 'rearrange' || value > node.value + 0.01)) {
            // Simulated moves never undo. Avoid copying snapshots into every descendant.
            delete after.undo;
            next.push({ first, state: after, value });
          }
        }
        if (value > topValue + 0.01) {
          top = first;
          topValue = value;
        }
      }
    }
    frontier = next.sort((a, b) => b.value - a.value).slice(0, 4);
  }
  return top;
}

function* distinctMoves(s: GameState, me: PlayerId, legal: Intent[], groupProperties: boolean): Generator<Intent> {
  const seen = new Set<string>();
  // Forced Deal can offer hundreds of swaps: only play out the few that look best on paper.
  const p = playerOf(s, me);
  const others = s.players.filter((o) => o.id !== me);
  const swaps = legal.filter((i) => i.type === 'forcedDeal');
  const topSwaps = new Set(swaps.map((i) => [i, smartScore(s, p, others, i)] as const).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([i]) => i));
  for (const i of legal) {
    if (i.type === 'forcedDeal' && !topSwaps.has(i)) continue;
    if (i.type === 'endTurn' || i.type === 'undo') continue;
    // Streets of the same color play identically. Keep room for other plans.
    if (groupProperties && i.type === 'playProperty' && card(i.cardId).kind === 'property') {
      const street = JSON.stringify([i.color, i.setId]);
      if (seen.has(street)) continue;
      seen.add(street);
    }
    const key = JSON.stringify(i, (k, v) => (k === 'cardId' || k === 'takeCardId' || k === 'giveCardId' ? cardKey(v) : v));
    if (seen.has(key)) continue; // identical copies of a card
    seen.add(key);
    yield i;
  }
}

/** Same for every copy of a card (e.g. all 1M bills), so copies are only tried once. */
function cardKey(id: CardId): string {
  const d = card(id);
  return JSON.stringify({ ...d, id: undefined });
}

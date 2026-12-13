import { expect } from 'vitest';
import { CARD_LIST, apply, createGame } from '../src';
import type { CardId, Color, GameConfig, GameState, Intent, PlayerId } from '../src';

export interface Layout {
  hand?: CardId[];
  bank?: CardId[];
  /** Each entry is one set: its color and cards, plus optional buildings. */
  sets?: { color: Color; cards: CardId[]; house?: CardId; hotel?: CardId }[];
}

/**
 * A game with exactly the cards given: everything else goes to the draw pile.
 * Players are a, b, c... and it is a's turn with all plays left and the draw already done.
 */
export function table(layouts: Layout[], config: Partial<GameConfig> = {}, drawTop: CardId[] = []): GameState {
  const ids = 'abcde'.slice(0, layouts.length).split('');
  const s = createGame({ players: ids.map((id) => ({ id, name: id.toUpperCase() })), seed: 1, config, firstPlayer: 0 });
  const used = new Set<CardId>();
  const take = (c: CardId) => {
    if (used.has(c)) throw new Error(`card ${c} used twice in layout`);
    used.add(c);
    return c;
  };
  let setNum = 1;
  s.players.forEach((p, i) => {
    const l = layouts[i]!;
    p.hand = (l.hand ?? []).map(take);
    p.bank = (l.bank ?? []).map(take);
    p.sets = (l.sets ?? []).map((x) => ({
      id: `set-${setNum++}`,
      color: x.color,
      cards: x.cards.map(take),
      house: x.house ? take(x.house) : null,
      hotel: x.hotel ? take(x.hotel) : null,
    }));
    p.looseBuildings = [];
    p.toPlace = [];
  });
  drawTop.forEach(take);
  const rest = CARD_LIST.map((c) => c.id).filter((c) => !used.has(c));
  // The draw pile pops from the end, so drawTop[0] is drawn first.
  s.drawPile = [...rest, ...[...drawTop].reverse()];
  s.discardPile = [];
  s.nextSetNumber = setNum;
  s.playsLeft = s.config.playsPerTurn;
  s.phase = 'play';
  s.currentPlayer = 0;
  s.turnNumber = 1;
  return s;
}

/** Applies intents in order and fails the test on the first error. */
export function run(state: GameState, ...steps: [PlayerId, Intent][]): GameState {
  let s = state;
  for (const [pid, intent] of steps) {
    const r = apply(s, pid, intent);
    if (!r.ok) throw new Error(`${pid} ${intent.type} rejected: ${r.error.code} ${r.error.message}`);
    s = r.state;
  }
  return s;
}

export function rejects(state: GameState, pid: PlayerId, intent: Intent, code: string): void {
  const r = apply(state, pid, intent);
  expect(r.ok, `expected ${intent.type} to be rejected with ${code}`).toBe(false);
  if (!r.ok) expect(r.error.code).toBe(code);
}

export function p(state: GameState, id: PlayerId) {
  return state.players.find((x) => x.id === id)!;
}

/** Every card id in the state, wherever it is. */
export function everyCard(s: GameState): CardId[] {
  const out = [...s.drawPile, ...s.discardPile];
  for (const pl of s.players) {
    out.push(...pl.hand, ...pl.bank, ...pl.looseBuildings, ...pl.toPlace);
    for (const set of pl.sets) {
      out.push(...set.cards);
      if (set.house) out.push(set.house);
      if (set.hotel) out.push(set.hotel);
    }
  }
  return out;
}

// Plays many seeded games with random legal moves and checks the rules' invariants after every move.
// A failing seed can be replayed exactly.

import { describe, expect, it } from 'vitest';
import { CARD_LIST, COLOR_DEFS, apply, card, createGame, isAnyWild, isComplete, legalIntents, viewFor } from '../src';
import type { GameState, Intent, PlayerId } from '../src';
import { nextRandom } from '../src/rng';
import { everyCard } from './helpers';

const ALL = CARD_LIST.map((c) => c.id).sort();

function checkInvariants(s: GameState): void {
  expect(everyCard(s).sort()).toEqual(ALL);
  expect(s.pending !== null).toBe(s.phase === 'respond' || (s.phase === 'gameOver' && s.pending !== null));
  for (const p of s.players) {
    for (const set of p.sets) {
      expect(set.cards.length).toBeGreaterThan(0);
      expect(set.cards.some((c) => !isAnyWild(c)), 'every set has a real property').toBe(true);
      expect(set.cards.length).toBeLessThanOrEqual(COLOR_DEFS[set.color].setSize);
      for (const c of set.cards) expect(['property', 'wild']).toContain(card(c).kind);
      if (set.house || set.hotel) {
        expect(isComplete(set)).toBe(true);
        expect(COLOR_DEFS[set.color].allowsBuildings).toBe(true);
      }
      if (set.hotel) expect(set.house).not.toBeNull();
    }
    for (const c of p.bank) expect(['money', 'action', 'rent']).toContain(card(c).kind);
    for (const c of p.toPlace) expect(card(c).kind).toBe('wild');
  }
  if (s.phase === 'play' || s.phase === 'discard') expect(s.playsLeft).toBeGreaterThanOrEqual(0);
}

function playRandomGame(seed: number, playerCount: number, maxSteps = 4000) {
  let s = createGame({ players: 'abcde'.slice(0, playerCount).split('').map((id) => ({ id, name: id })), seed });
  let rng = seed ^ 0x5bd1e995;
  let steps = 0;
  for (; steps < maxSteps && s.phase !== 'gameOver'; steps++) {
    const options: [PlayerId, Intent][] = s.players.flatMap((p) => legalIntents(s, p.id).map((i): [PlayerId, Intent] => [p.id, i]));
    expect(options.length, `seed ${seed}: nobody can move at step ${steps}`).toBeGreaterThan(0);
    // Favour real plays over rearranging and ending the turn early, so games finish.
    const weighted = options.flatMap((o) => (o[1].type === 'rearrange' ? [] : o[1].type === 'endTurn' ? [o] : [o, o, o]));
    const pool = weighted.length > 0 ? weighted : options;
    let r: number;
    [r, rng] = nextRandom(rng);
    const [pid, intent] = pool[Math.floor(r * pool.length)]!;
    const result = apply(s, pid, intent);
    expect(result.ok, `seed ${seed} step ${steps}: ${JSON.stringify(intent)} ${result.ok ? '' : result.error.message}`).toBe(true);
    if (!result.ok) break;
    s = result.state;
    checkInvariants(s);
    for (const p of s.players) {
      const v = viewFor(s, p.id);
      const others = s.players.filter((o) => o.id !== p.id).flatMap((o) => o.hand);
      const text = JSON.stringify(v);
      for (const c of others) expect(text).not.toContain(`"${c}"`);
    }
  }
  return { state: s, steps };
}

describe('random games', () => {
  it('keep every invariant and mostly reach a winner', () => {
    let finished = 0;
    const games = 40;
    for (let seed = 1; seed <= games; seed++) {
      const { state } = playRandomGame(seed, 2 + (seed % 4), 2500);
      if (state.winner) finished++;
    }
    expect(finished).toBeGreaterThan(games * 0.8);
  }, 120_000);
});

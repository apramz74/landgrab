import { describe, expect, it } from 'vitest';
import { apply, createGame, type GameState } from '@landgrab/engine';
import { cpuIntent, nextActor, playersWithPlacements } from '../src/game/cpu';

function step(s: GameState): GameState | null {
  const who = playersWithPlacements(s)[0] ?? nextActor(s);
  if (!who) return null;
  const intent = cpuIntent(s, who);
  if (!intent) throw new Error(`CPU ${who} had nothing to do in phase ${s.phase}`);
  const r = apply(s, who, intent);
  if (!r.ok) throw new Error(`CPU ${who} made an illegal move ${JSON.stringify(intent)}: ${r.error.message}`);
  return r.state;
}

describe('CPU players', () => {
  for (const n of [2, 3, 5]) {
    it(`finish games with ${n} CPUs`, () => {
      let finished = 0;
      for (let seed = 1; seed <= 6; seed++) {
        let s: GameState | null = createGame({
          players: Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}` })),
          seed,
        });
        let steps = 0;
        while (s && s.phase !== 'gameOver' && steps < 4000) {
          s = step(s);
          steps++;
        }
        if (s?.phase === 'gameOver') finished++;
      }
      // Most games should end with a winner well before the step cap.
      expect(finished).toBeGreaterThanOrEqual(5);
    }, 60_000);
  }
});

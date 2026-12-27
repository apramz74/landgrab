import { describe, expect, it } from 'vitest';
import { apply, createGame, type GameState } from '../src/index';
import { CPU_LEVELS, cpuIntent, nextActor, playersWithPlacements, type CpuLevel } from '../src/cpu';
import { run, table } from './helpers';

function step(s: GameState, level: CpuLevel = 'hard'): GameState | null {
  const who = playersWithPlacements(s)[0] ?? nextActor(s);
  if (!who) return null;
  const intent = cpuIntent(s, who, level);
  if (!intent) throw new Error(`CPU ${who} had nothing to do in phase ${s.phase}`);
  const r = apply(s, who, intent);
  if (!r.ok) throw new Error(`CPU ${who} made an illegal move ${JSON.stringify(intent)}: ${r.error.message}`);
  return r.state;
}

describe('CPU players', () => {
  for (const [n, level] of [[2, 'easy'], [3, 'easy'], [5, 'easy'], [2, 'normal'], [3, 'normal'], [2, 'hard'], [3, 'hard'], [5, 'hard'], [7, 'hard'], [2, 'extraHard'], [5, 'extraHard']] as const) {
    it(`finish games with ${n} ${level} CPUs`, () => {
      let finished = 0;
      for (let seed = 1; seed <= 6; seed++) {
        let s: GameState | null = createGame({
          players: Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}` })),
          seed,
        });
        let steps = 0;
        while (s && s.phase !== 'gameOver' && steps < 4000) {
          s = step(s, level);
          steps++;
        }
        if (s?.phase === 'gameOver') finished++;
      }
      // Most games should end with a winner well before the step cap.
      expect(finished).toBeGreaterThanOrEqual(5);
    }, 60_000);
  }
});

describe('CPU levels', () => {
  const debt = { type: 'debtCollector', cardId: 'act-debtCollector-1', targetId: 'b' } as const;

  it('normal and hard keep Just Say No when the bank covers a Debt Collector; easy spends it', () => {
    const s = run(table([{ hand: ['act-debtCollector-1'] }, { hand: ['act-justSayNo-1'], bank: ['money-5-1'] }]), ['a', debt]);
    expect(cpuIntent(s, 'b', 'easy')!.type).toBe('justSayNo');
    expect(cpuIntent(s, 'b', 'normal')!.type).toBe('accept');
    expect(cpuIntent(s, 'b', 'hard')!.type).toBe('accept');
  });

  it('still says no to a Deal Breaker', () => {
    const s = run(
      table([{ hand: ['act-dealBreaker-1'] }, { hand: ['act-justSayNo-1'], sets: [{ color: 'darkBlue', cards: ['prop-darkBlue-1', 'prop-darkBlue-2'] }] }]),
      ['a', { type: 'dealBreaker', cardId: 'act-dealBreaker-1', setId: 'set-1' }],
    );
    for (const level of CPU_LEVELS) expect(cpuIntent(s, 'b', level)!.type).toBe('justSayNo');
  });

  it('normal and hard aim the Deal Breaker at the player closest to winning', () => {
    const s = table([
      { hand: ['act-dealBreaker-1'], sets: [{ color: 'red', cards: ['prop-red-1'] }] },
      { sets: [{ color: 'darkBlue', cards: ['prop-darkBlue-1', 'prop-darkBlue-2'] }] },
      {
        sets: [
          { color: 'brown', cards: ['prop-brown-1', 'prop-brown-2'] },
          { color: 'utility', cards: ['prop-utility-1', 'prop-utility-2'] },
        ],
      },
    ]);
    // c has two complete sets and is one away from winning; b has the pricier set.
    for (const level of ['normal', 'hard'] as const) {
      const i = cpuIntent(s, 'a', level)!;
      expect(i.type).toBe('dealBreaker');
      if (i.type === 'dealBreaker') expect(['set-3', 'set-4']).toContain(i.setId);
    }
  });

  it('extra hard plans a three-play win instead of starting a shorter set', () => {
    const s = table([
      {
        hand: ['prop-brown-1', 'prop-green-1', 'prop-green-2', 'prop-green-3'],
        sets: [
          { color: 'utility', cards: ['prop-utility-1', 'prop-utility-2'] },
          { color: 'darkBlue', cards: ['prop-darkBlue-1', 'prop-darkBlue-2'] },
        ],
      },
      {},
    ]);
    expect(cpuIntent(s, 'a', 'hard')).toMatchObject({ cardId: 'prop-brown-1' });
    let state = s;
    for (let i = 0; i < 3; i++) state = step(state, 'extraHard')!;
    expect(state.winner).toBe('a');
  });

  it('hard steals the card that wins the game', () => {
    const s = table([
      {
        hand: ['act-slyDeal-1', 'money-1-1'],
        sets: [
          { color: 'brown', cards: ['prop-brown-1', 'prop-brown-2'] },
          { color: 'darkBlue', cards: ['prop-darkBlue-1', 'prop-darkBlue-2'] },
          { color: 'green', cards: ['prop-green-1', 'prop-green-2'] },
        ],
      },
      { sets: [{ color: 'green', cards: ['prop-green-3'] }, { color: 'red', cards: ['prop-red-1', 'prop-red-2'] }] },
    ]);
    expect(cpuIntent(s, 'a', 'hard')).toEqual({ type: 'slyDeal', cardId: 'act-slyDeal-1', takeCardId: 'prop-green-3' });
  });

  it("normal and hard don't pay with a property that finishes the other player's set", () => {
    // a asks 2M; b can pay with a red (a needs one more red) or an equally priced yellow.
    const s = run(
      table([
        { hand: ['act-birthday-1'], sets: [{ color: 'red', cards: ['prop-red-1', 'prop-red-2'] }] },
        { sets: [{ color: 'red', cards: ['prop-red-3'] }, { color: 'yellow', cards: ['prop-yellow-1'] }] },
      ]),
      ['a', { type: 'birthday', cardId: 'act-birthday-1' }],
    );
    expect(cpuIntent(s, 'b', 'easy')).toEqual({ type: 'pay', cardIds: ['prop-red-3'] });
    for (const level of ['normal', 'hard'] as const) {
      const i = cpuIntent(s, 'b', level)!;
      expect(i).toEqual({ type: 'pay', cardIds: ['prop-yellow-1'] });
    }
  });
});

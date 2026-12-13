import { describe, expect, it } from 'vitest';
import { canUndo, viewFor } from '../src';
import { p, rejects, run, table } from './helpers';

describe('undo', () => {
  it('takes back plays that only touch your own table, one at a time', () => {
    const s0 = table([{ hand: ['prop-brown-1', 'money-1-1', 'act-passGo-1'] }, {}]);
    expect(canUndo(s0, 'a')).toBe(false);
    const s2 = run(
      s0,
      ['a', { type: 'playProperty', cardId: 'prop-brown-1', color: 'brown' }],
      ['a', { type: 'bank', cardId: 'money-1-1' }],
    );
    expect(viewFor(s2, 'a').canUndo).toBe(true);
    expect(viewFor(s2, 'b').canUndo).toBe(false);
    rejects(s2, 'b', { type: 'undo' }, 'cannot_undo');
    const s1 = run(s2, ['a', { type: 'undo' }]);
    expect(p(s1, 'a').bank).toEqual([]);
    expect(p(s1, 'a').hand).toContain('money-1-1');
    expect(s1.playsLeft).toBe(2);
    const back = run(s1, ['a', { type: 'undo' }]);
    expect(p(back, 'a').sets).toEqual([]);
    expect(back.playsLeft).toBe(3);
    expect(back.version).toBeGreaterThan(s2.version);
    rejects(back, 'a', { type: 'undo' }, 'cannot_undo');
  });

  it('a play that reveals cards locks everything before it', () => {
    const s = run(
      table([{ hand: ['money-1-1', 'act-passGo-1'] }, {}]),
      ['a', { type: 'bank', cardId: 'money-1-1' }],
      ['a', { type: 'passGo', cardId: 'act-passGo-1' }],
    );
    expect(canUndo(s, 'a')).toBe(false);
    rejects(s, 'a', { type: 'undo' }, 'cannot_undo');
  });

  it('ending the turn clears it', () => {
    const s = run(table([{ hand: ['money-1-1'] }, {}]), ['a', { type: 'bank', cardId: 'money-1-1' }], ['a', { type: 'endTurn' }]);
    expect(s.undo).toBeUndefined();
    expect(canUndo(s, 'a')).toBe(false);
  });
});

import { describe, expect, it } from 'vitest';
import { isComplete, rentFor } from '../src';
import { p, rejects, run, table } from './helpers';

describe('playing properties', () => {
  it('joins the set of that color, and starts a new one when full', () => {
    let s = table([{ hand: ['prop-brown-1', 'prop-brown-2', 'wild-lightBlue-brown-1'] }, {}]);
    s = run(
      s,
      ['a', { type: 'playProperty', cardId: 'prop-brown-1', color: 'brown' }],
      ['a', { type: 'playProperty', cardId: 'prop-brown-2', color: 'brown' }],
      ['a', { type: 'playProperty', cardId: 'wild-lightBlue-brown-1', color: 'brown' }],
    );
    const sets = p(s, 'a').sets;
    expect(sets).toHaveLength(2);
    expect(sets[0]!.cards).toEqual(['prop-brown-1', 'prop-brown-2']);
    expect(isComplete(sets[0]!)).toBe(true);
    expect(sets[1]!.cards).toEqual(['wild-lightBlue-brown-1']);
  });

  it('rejects the wrong color, a full set and banking a property', () => {
    const s = table([{ hand: ['prop-red-1', 'wild-red-yellow-1'], sets: [{ color: 'brown', cards: ['prop-brown-1', 'prop-brown-2'] }] }, {}]);
    rejects(s, 'a', { type: 'playProperty', cardId: 'prop-red-1', color: 'yellow' }, 'wrong_color');
    rejects(s, 'a', { type: 'playProperty', cardId: 'wild-red-yellow-1', color: 'green' }, 'wrong_color');
    rejects(s, 'a', { type: 'playProperty', cardId: 'prop-red-1', color: 'red', setId: 'set-1' }, 'wrong_color');
    rejects(s, 'a', { type: 'bank', cardId: 'prop-red-1' }, 'cannot_bank');
    rejects(s, 'a', { type: 'bank', cardId: 'wild-red-yellow-1' }, 'cannot_bank');
  });

  it('can start a second set of a color on purpose', () => {
    const s = run(
      table([{ hand: ['prop-red-2'], sets: [{ color: 'red', cards: ['prop-red-1'] }] }, {}]),
      ['a', { type: 'playProperty', cardId: 'prop-red-2', color: 'red', setId: 'new' }],
    );
    expect(p(s, 'a').sets).toHaveLength(2);
  });

  it('a multicolor wild needs a real property to anchor it', () => {
    const s = table([{ hand: ['wild-any-1'], sets: [{ color: 'red', cards: ['prop-red-1'] }, { color: 'green', cards: ['wild-green-railroad-1'] }] }, {}]);
    rejects(s, 'a', { type: 'playProperty', cardId: 'wild-any-1', color: 'brown' }, 'needs_anchor');
    rejects(s, 'a', { type: 'playProperty', cardId: 'wild-any-1', color: 'red', setId: 'new' }, 'needs_anchor');
    // A two-color wild is a real property: it anchors a multicolor wild.
    run(s, ['a', { type: 'playProperty', cardId: 'wild-any-1', color: 'green' }]);
    const r = run(s, ['a', { type: 'playProperty', cardId: 'wild-any-1', color: 'red' }]);
    expect(p(r, 'a').sets[0]!.cards).toEqual(['prop-red-1', 'wild-any-1']);
  });

  it('with no anchor at all, a multicolor wild stays in hand', () => {
    const s = table([{ hand: ['wild-any-1'] }, {}]);
    rejects(s, 'a', { type: 'playProperty', cardId: 'wild-any-1', color: 'red' }, 'needs_anchor');
    rejects(s, 'a', { type: 'bank', cardId: 'wild-any-1' }, 'cannot_bank');
  });

  it('rent counts the wild once anchored', () => {
    const s = table([{ sets: [{ color: 'red', cards: ['prop-red-1', 'wild-any-1'] }] }, {}]);
    expect(rentFor(p(s, 'a').sets[0]!, s.config)).toBe(3);
  });
});

describe('rearranging', () => {
  it('flips a wild to its other color, using a play (Adam)', () => {
    let s = table([{ sets: [{ color: 'red', cards: ['wild-red-yellow-1'] }, { color: 'yellow', cards: ['prop-yellow-1'] }] }, {}]);
    s = run(s, ['a', { type: 'rearrange', cardId: 'wild-red-yellow-1', color: 'yellow', setId: 'set-2' }]);
    expect(p(s, 'a').sets).toHaveLength(1);
    expect(p(s, 'a').sets[0]!.cards).toEqual(['prop-yellow-1', 'wild-red-yellow-1']);
    expect(s.playsLeft).toBe(2);
  });

  it('needs a play left', () => {
    const s = { ...table([{ sets: [{ color: 'red', cards: ['wild-red-yellow-1'] }] }, {}]), playsLeft: 0 };
    rejects(s, 'a', { type: 'rearrange', cardId: 'wild-red-yellow-1', color: 'yellow' }, 'no_plays');
  });

  it('is free with the old rule flag', () => {
    let s = table([{ sets: [{ color: 'red', cards: ['wild-red-yellow-1'] }] }, {}], { rearrangeUsesPlay: false });
    s = run(s, ['a', { type: 'rearrange', cardId: 'wild-red-yellow-1', color: 'yellow' }]);
    expect(s.playsLeft).toBe(3);
  });

  it('cannot leave a multicolor wild on its own', () => {
    const s = table([{ sets: [{ color: 'red', cards: ['wild-red-yellow-1', 'wild-any-1'] }] }, {}]);
    rejects(s, 'a', { type: 'rearrange', cardId: 'wild-red-yellow-1', color: 'yellow' }, 'needs_anchor');
  });

  it('is only allowed on your own turn', () => {
    const s = table([{}, { sets: [{ color: 'red', cards: ['wild-red-yellow-1'] }] }]);
    rejects(s, 'b', { type: 'rearrange', cardId: 'wild-red-yellow-1', color: 'yellow' }, 'not_your_turn');
  });

  it('moves buildings aside when a set breaks, and back when one completes', () => {
    let s = table([
      {
        sets: [
          { color: 'red', cards: ['prop-red-1', 'prop-red-2', 'wild-red-yellow-1'], house: 'act-house-1' },
          { color: 'yellow', cards: ['prop-yellow-1', 'prop-yellow-2'] },
        ],
      },
      {},
    ]);
    s = run(s, ['a', { type: 'rearrange', cardId: 'wild-red-yellow-1', color: 'yellow', setId: 'set-2' }]);
    const a = p(s, 'a');
    expect(a.sets.find((x) => x.color === 'red')!.house).toBeNull();
    expect(a.sets.find((x) => x.color === 'yellow')!.house).toBe('act-house-1');
    expect(a.looseBuildings).toEqual([]);
  });
});

describe('houses and hotels', () => {
  const base = () =>
    table([
      {
        hand: ['act-house-1', 'act-hotel-1', 'act-house-2'],
        sets: [
          { color: 'green', cards: ['prop-green-1', 'prop-green-2', 'prop-green-3'] },
          { color: 'railroad', cards: ['prop-railroad-1', 'prop-railroad-2', 'prop-railroad-3', 'prop-railroad-4'] },
          { color: 'red', cards: ['prop-red-1'] },
        ],
      },
      {},
    ]);

  it('house then hotel on a complete set adds 3 then 4 (+7)', () => {
    let s = base();
    rejects(s, 'a', { type: 'playBuilding', cardId: 'act-hotel-1', setId: 'set-1' }, 'needs_house');
    s = run(s, ['a', { type: 'playBuilding', cardId: 'act-house-1', setId: 'set-1' }]);
    expect(rentFor(p(s, 'a').sets[0]!, s.config)).toBe(7 + 3);
    rejects(s, 'a', { type: 'playBuilding', cardId: 'act-house-2', setId: 'set-1' }, 'has_house');
    s = run(s, ['a', { type: 'playBuilding', cardId: 'act-hotel-1', setId: 'set-1' }]);
    expect(rentFor(p(s, 'a').sets[0]!, s.config)).toBe(7 + 7);
  });

  it('with the hotel-replaces-house variant, a hotel adds 4 in total', () => {
    let s = base();
    s.config.hotelReplacesHouse = true;
    s = run(s, ['a', { type: 'playBuilding', cardId: 'act-house-1', setId: 'set-1' }], ['a', { type: 'playBuilding', cardId: 'act-hotel-1', setId: 'set-1' }]);
    expect(rentFor(p(s, 'a').sets[0]!, s.config)).toBe(7 + 4);
  });

  it('not on railroads, utilities or incomplete sets', () => {
    const s = base();
    rejects(s, 'a', { type: 'playBuilding', cardId: 'act-house-1', setId: 'set-2' }, 'no_buildings');
    rejects(s, 'a', { type: 'playBuilding', cardId: 'act-house-1', setId: 'set-3' }, 'set_incomplete');
    // But it can always be banked.
    run(s, ['a', { type: 'bank', cardId: 'act-house-1' }]);
  });
});

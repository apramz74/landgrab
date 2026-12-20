import { expect, it } from 'vitest';
import { DEFAULT_SETTINGS, newGame } from '../src/game/store';

it('seats six CPU opponents and the player with distinct pieces', () => {
  const { seats, state } = newGame({ ...DEFAULT_SETTINGS, opponents: 6 }, 42);
  expect(seats.filter((seat) => seat.cpu)).toHaveLength(6);
  expect(new Set(seats.map((seat) => seat.piece)).size).toBe(7);
  expect(state.players).toHaveLength(7);
});

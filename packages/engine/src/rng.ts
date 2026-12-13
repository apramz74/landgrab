// Seeded RNG (mulberry32). The state is one 32-bit number stored in GameState,
// so a game can be replayed from its seed and intents.

export function nextRandom(state: number): [value: number, nextState: number] {
  const next = (state + 0x6d2b79f5) | 0;
  let t = next;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  const value = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return [value, next];
}

/** Fisher-Yates shuffle in place. Returns the new RNG state. */
export function shuffle<T>(items: T[], rngState: number): number {
  let s = rngState;
  for (let i = items.length - 1; i > 0; i--) {
    const [r, n] = nextRandom(s);
    s = n;
    const j = Math.floor(r * (i + 1));
    [items[i], items[j]] = [items[j]!, items[i]!];
  }
  return s;
}

export function randomInt(maxExclusive: number, rngState: number): [number, number] {
  const [r, n] = nextRandom(rngState);
  return [Math.floor(r * maxExclusive), n];
}

/// <reference types="node" />
// Guards the TILTED CARDS rule at the top of src/styles.css: a card that sits still is tilted with a plain
// 2D rotate and never put on its own GPU layer, because iPhone Safari leaves a layer's outer edge jagged.
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = join(__dirname, '../src');
const files = (readdirSync(SRC, { recursive: true }) as string[]).filter((f) => /\.(css|tsx?)$/.test(f));

// Things that make Safari give an element its own layer even when nothing moves.
const LAYER = /will-change|willChange|backface-visibility|backfaceVisibility|translateZ|translate3d|rotate[XYZ3]|perspective/;
// The flying card of the card-play animation only exists while it moves, so it may use a layer.
const ALLOWED = new Set(['ui/flight.tsx']);

describe('tilted cards', () => {
  it('finds the source files', () => expect(files).toContain('styles.css'));
  it('nothing outside a moving element asks for its own GPU layer', () => {
    const bad: string[] = [];
    for (const f of files) {
      const name = relative(SRC, join(SRC, f)).split('\\\\').join('/');
      if (ALLOWED.has(name)) continue;
      // Comments may talk about these properties; blank them out (keeping line numbers) before looking.
      const code = readFileSync(join(SRC, f), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, (c) => c.replace(/[^\n]/g, ' '));
      code.split('\n').forEach((line, i) => {
        if (LAYER.test(line)) bad.push(`${name}:${i + 1}: ${line.trim()}`);
      });
    }
    expect(bad).toEqual([]);
  });
});

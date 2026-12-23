// Guards the CARD EDGES rule in src/styles.css: a card with a color band has the band's color in its own
// background, so no white line shows between the band and the card's border.
import { CARD_LIST } from '@landgrab/engine';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { COLOR_HEX, RAINBOW } from '../src/theme';
import { HandCard, MiniCard } from '../src/ui/cards';

/** The background of the card itself (the outermost element). */
const cardBackground = (html: string) => /^<div style="[^"]*?background:([^;"]*)/.exec(html)?.[1] ?? '';

describe('card edges', () => {
  for (const c of CARD_LIST) {
    if (c.kind !== 'property' && c.kind !== 'wild') continue;
    const bands = c.kind === 'property' ? [COLOR_HEX[c.color]] : c.colors === 'any' ? [RAINBOW] : c.colors.map((x) => COLOR_HEX[x]);
    const color = c.kind === 'property' ? c.color : c.colors === 'any' ? 'red' : c.colors[0]!;
    it(`${c.id} carries its band colors in its own background`, () => {
      for (const el of [createElement(HandCard, { id: c.id }), createElement(MiniCard, { id: c.id, color })]) {
        const bg = cardBackground(renderToStaticMarkup(el));
        for (const b of bands) expect(bg).toContain(b);
        expect(bg).toContain('border-box');
      }
    });
  }
});

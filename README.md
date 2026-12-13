# Landgrab

A mobile web game (Safari on iPhone first) for playing a property-trading card game with friends.
Original property names and art; no official branding.

## Layout

| Package | What it is | Phase |
| --- | --- | --- |
| `packages/engine` | The rules engine: pure TypeScript, no UI or network code | 1 |
| `packages/web` | The iPhone web app, played against CPU opponents | 2 |
| `packages/server` | Game rooms, invites and realtime play | 3 |

## Run the tests

```sh
npm install
npm test          # Vitest: rule tests plus 40 seeded random games
npm run typecheck
```

## Play it (phase 2: you against 1 to 4 CPUs)

```sh
npm install
npm run dev       # http://localhost:5173, and on your phone at the Network address it prints
npm run build     # static site in packages/web/dist (no server needed)
```

Everything runs in the browser: the engine, the CPU players and the save (localStorage, so a reload keeps
the game). The `•••` button top right has New game, Change players and CPU speed.

`packages/web` is React + Vite. Where things live:

- `src/game/cpu.ts`: CPU players. They pick one move at a time from `legalIntents()` with simple scoring.
  `test/cpu.test.ts` plays whole CPU-only games to check they always finish.
- `src/game/store.ts`: runs a game, plays CPU moves on a timer, saves to localStorage.
- `src/ui/`: board rows, hand tray, card-play popup, player picker, detail sheet (view, pay, steal), Just Say No prompt.

`npm run build:single -w @landgrab/web` makes one self-contained HTML file (fonts inlined) for sharing a test build.

Icons are [Phosphor Icons](https://phosphoricons.com) (fill weight, MIT license), copied into `src/icons.ts`.

## How the engine works

```ts
import { createGame, apply, viewFor, legalIntents } from '@landgrab/engine';

let state = createGame({ players: [{ id: 'a', name: 'Adam' }, { id: 'b', name: 'Bea' }], seed: 123 });
const result = apply(state, 'a', { type: 'bank', cardId: 'money-5-1' });
if (result.ok) state = result.state;          // else result.error = { code: 'not_your_turn', message }
const mine = viewFor(state, 'a');              // what player a may see: own hand, other hands as counts
const options = legalIntents(state, 'a');      // for greying out buttons and for CPU players
```

- **State is plain JSON.** `apply` never mutates its input; it returns a new state, public events for
  animation, or a rule error. The server will be the only caller that keeps the result.
- **Seeded.** Shuffles use a seeded RNG stored in the state, so any game replays exactly from its seed and intents.
- **Hidden information.** `viewFor` strips other hands, the draw pile order and the RNG.
- **Card data** comes from `packages/engine/src/data/cards.json` (copy of the project spec's card list).

### Turn flow

`play` (up to 3 plays) → `respond` while an action waits on other players → back to `play` →
`endTurn` → `discard` if over 7 cards → next player, who draws automatically (2, or 5 with an empty hand).
The win check runs after every intent, so a third set ends the game even on another player's turn.

### Rulings the engine uses

From the spec: house plus hotel is +7; Just Say No cancels only for the player who plays it, and
cancels a whole doubled rent; any number of Just Say No can chain (odd cancels); Just Say No never uses a play;
win = 3 complete sets of different colors; no change on overpayment; a short payer pays everything; pay only
from the table, never the hand; houses and hotels go with a Deal Breaker.

Calls the spec left open, made here (easy to change):

- A multicolor wild can only go into a set that already has a real property (Adam's ruling). If that set
  loses its last real property (paid away or stolen), the wild goes back to `toPlace` and waits until its
  owner has a set to put it in. Rearranging can't leave a multicolor wild on its own.
- A received plain property is placed automatically (it fits one color only). A received wild waits in
  `toPlace` until its new owner places it; on their own turn they must place it before playing on,
  if it has anywhere to go.
- A house or hotel received as payment goes to the receiver's bank.
- When a set with buildings breaks, they sit aside (`looseBuildings`), can be paid away, and go onto
  the next set of a color that allows buildings when it completes.
- If one move completes winning sets for two players at once (a Forced Deal), the player whose turn it is wins.
- A player asked to respond who holds no Just Say No accepts automatically (config `autoAcceptWithoutJsn`).

House-rule variants are config flags: `hotelReplacesHouse`, `jsnCancelsOnlyDoubling`,
`sameColorSetsCountTowardWin`, `setsToWin`, `handLimit`, `drawWhenEmpty`.

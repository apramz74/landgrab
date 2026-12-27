# Landgrab

A mobile web game (Safari on iPhone first) for playing a property-trading card game with friends.
Original property names and art; no official branding.

## Layout

| Package | What it is | Phase |
| --- | --- | --- |
| `packages/engine` | The rules engine: pure TypeScript, no UI or network code | 1 |
| `packages/web` | The iPhone web app, played against CPU opponents | 2 |
| `packages/server` | Game rooms, invites and realtime play (Cloudflare Worker + Durable Objects) | 3 |

## Run the tests

```sh
npm install
npm test          # Vitest: rule tests plus 40 seeded random games
npm run typecheck
```

## Play online with friends (phase 3)

```sh
npm install
npm run build -w @landgrab/web     # the server serves the built app
npm run dev -w @landgrab/server    # http://localhost:8787: the app plus game rooms (wrangler dev, no account needed)
```

For working on the app with hot reload, also run `npm run dev -w @landgrab/web`; Vite (port 5173) passes `/api` to port 8787.

- **Host a game** makes a room with a 4-letter code. **Invite friends** shares the link (`/ABCD`); friends open it,
  type a name, pick a piece and join. The host can add CPU seats and starts the game (2 to 7 players).
- **Rejoin**: your seat token is kept in the browser, so a reload, a locked phone or opening the link again puts you
  back in your seat. The home screen offers "Back to game ABCD". Players who are away get a no-signal mark by their name.
- **Leaving** in the lobby frees your seat; mid-game a CPU takes over your seat so the others can finish.
- Rooms are deleted after a week with no moves.
- **Music**: a soft toy-piano waltz loops during games (starts on the first tap, as iOS requires; follows the silent
  switch). Menu > Music turns it off, and the choice is remembered. Source: `tools/music/`.
- **Voice chat** (in a game, not the lobby): the mic button left of the menu joins voice; tapping it again mutes and
  unmutes; **Leave voice** is in the menu. Player tabs at the top get a mic badge for everyone in voice (red slash when
  muted) and a green ring while they talk. A green dot on the mic button means friends are already in voice.

`packages/server` is a Cloudflare Worker with one Durable Object per room (SQLite-backed, which the Workers free plan allows):

- `src/protocol.ts`: the messages. The room sends each player a full snapshot after every change: their `viewFor` view
  (no one else's hand) and their `legalIntents`, so the app never sees the full game state.
- `src/room.ts`: lobby and game rules for a room, with no Cloudflare code. `test/room.test.ts` drives whole games through it.
- `src/worker.ts`: the Worker (serves the app and `/api/rooms`) and the `Room` Durable Object (WebSockets with
  hibernation, storage, an alarm for CPU moves and for clearing old rooms).
- `test/live.mjs`: three players and a CPU play a full game over real WebSockets against `wrangler dev`, including a
  dropped connection and a rejoin: `npx wrangler dev --var CPU_DELAY_MS:20` then `node test/live.mjs`.

Voice chat (`packages/web/src/game/voice.ts`): each phone sends its mic straight to the others in voice (WebRTC, a
full mesh with up to 6 connections per phone). The room passes along the setup messages (`rtc`) and tracks who is in voice per
connection (`voice`); nothing about voice is saved. For each pair the player with the smaller id makes the offer and
restarts a connection that fails. iPhone Safari stops the mic when the phone locks; coming back gets the mic again and
reconnects. `GET /api/rooms/:code/ice?token=…` gives connection servers: Cloudflare STUN by default, plus Cloudflare
TURN relays when the Worker has the secrets `TURN_KEY_ID` and `TURN_KEY_API_TOKEN` (Cloudflare dashboard → Realtime →
TURN → create key; 1,000 GB a month free). Without them voice works on most networks; with them it also works on
networks that block direct connections.

The CPU players now live in the engine (`packages/engine/src/cpu.ts`) so the server can run CPU seats too.

Deploys run on Cloudflare (Workers Builds, connected to this repo) on every push to `main`. Build settings:
root directory blank (repo root), build command `npm run build -w @landgrab/web`, deploy command
`npx wrangler deploy --config packages/server/wrangler.jsonc`. The Worker's name in Cloudflare must match `name` in that file (`landgrab`).
By hand: `npx wrangler login`, then `npm run deploy -w @landgrab/server`.

## Campaign links

In the private stats dashboard, choose **New link**, enter a campaign name and copy the short URL.
Share only the public link. Its five-character code includes a digit so it cannot be a room invite.
The app sends the code on the usual visit event and removes it from the address bar.

**Traffic source** filters the last 30 days of activity, funnel, game stats and players by the browser's
first recorded source. Choose a campaign name in **Campaign links** to filter the dashboard.
Only a registered link on a new browser's first visit gets credit. Direct returns keep that source.
Existing browsers and untagged first visits stay unattributed. Forwarded links credit the original campaign.

The private dashboard counts a signed-in player once per account across browsers. A player who
never entered a name appears as **Guest #A3F2** with a stable short label. Open the row for
all-time totals, recent games, active days and the browsers used. Different browsers may have
different traffic sources, so the same account can appear in multiple filters and only once in All traffic.
Guests are counted separately by browser. Clearing site data creates a new browser ID.

Use the trash button next to a link and confirm to remove it. Old URLs still open the game, but
new visitors using them receive no campaign credit. Previous players keep their original source.
Deleted links with a history remain in the traffic filter. Their codes and names stay reserved.

Visitors, starters and finishers count distinct browsers. A multiplayer game counts once under each
participating source and once overall. Games without a browser ID appear only in All traffic.

## Play it (phase 2: you against 1 to 6 CPUs)

```sh
npm install
npm run dev -w @landgrab/web   # http://localhost:5173/cpu, and on your phone at the Network address it prints
npm run build     # static site in packages/web/dist (no server needed)
```

Everything runs in the browser: the engine, the CPU players and the save (localStorage, so a reload keeps
the game). Choose **CPU skill** in setup or in the `•••` menu during a game. Hard (the default) evaluates
one play at a time. Extra Hard compares sequences of up to three moves and replans after each move.
It uses its own hand and the public table, estimating draws without looking at the deck.

`packages/web` is React + Vite. Where things live:

- `../engine/src/cpu.ts` chooses CPU moves. `../engine/test/cpu.test.ts` checks tactics and simulates full games.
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
cancels a whole doubled rent; any number of Just Say No can chain (odd cancels); a Just Say No is free off your turn but uses a play on your own turn (Adam; config `jsnUsesPlayOnOwnTurn`); moving or flipping a card on your table uses a play (Adam; config `rearrangeUsesPlay`);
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

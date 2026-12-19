# Wheel & Deal accounts

The Worker serves the UI and /api/account/* on the same origin. The v3 migration adds the global League SQLite Durable Object. The existing Stats object adds columns on first use. Preview bindings use separate data. Use the same hostname for registration and login.

## Provider setup

Passkeys work on localhost or HTTPS with a supported authenticator. Register the exact callback URL for each deployed site, for example `https://wheel-deal.pages.dev/api/account/callback`.

* For Google, create a web application OAuth client and set the Worker bindings `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. Google uses a full-page redirect.
* For Apple, configure Sign in with Apple on a Services ID, register the web domain and return URL, then set `APPLE_CLIENT_ID` to the Services ID. The callback accepts Apple's form POST with a signed ID token.
* Configure secrets with Wrangler secret put or the Cloudflare dashboard. Keep secrets outside git. Buttons stay disabled until their bindings exist. Each provider identity has its own account. Use the original method on a new device.

## Rules chosen for this implementation

* Eligible guest history from a newly linked device counts once during the account's first month. Subsequent months import only current-month guest games. The first account linking a device owns its CPU credit. Device identity is browser storage, so clearing storage creates a different device.
* Eight turns minimum. A room with one human earns CPU points. A seat handed to the CPU midgame earns nothing. Pre-migration records cannot identify early departures. Practice results remain client-reported with a combined 100-point monthly CPU limit.
* Eastern months are calculated from finish timestamps. No scheduled reset is needed. Rank is the highest of this month's earned rank, last month's minus one, and two months ago minus two. Ties on points are ordered by account creation. Last month's board uses current display names and pieces available at that rank.
* Five starter icons, five sign-up bonus icons, ten more at Landlord, then eight each at Tycoon and Capitalist. The 18 new Phosphor icons are provisional. Falling below a piece's rank hides it until re-earned and uses the boat as a fallback. Rooms take the player's rank on joining. There are no extra milestone or seasonal pieces, podium badges, gameplay perks or end-game unlock animations in this version.
* Account deletion removes the League profile, sessions, links and results. Existing private usage statistics are separate and retained. Music stays in the game menu. Guests without a saved name see Guest and can claim eligible device history without entering a name. Edit name is available after sign-up.

## Local verification

Run npm ci, npm run typecheck, npm test and npm run build from the root. Start npm run dev -w @landgrab/server and open http://localhost:8787. Play a qualifying practice game, claim the receipt with a passkey, pick a default and override it in Host. Sign out and back in to check the saved default and that history was credited only once. Check the monthly board and account deletion with test data. Before release, verify each configured external provider on the actual callback domain and test Face ID on an iPhone.

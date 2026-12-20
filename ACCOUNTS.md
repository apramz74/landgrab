# Wheel & Deal accounts

The Worker serves the UI and /api/account/* on the same origin. The v3 migration adds the global League SQLite Durable Object. The existing Stats object adds columns on first use. Preview bindings use separate data. Use the same hostname for registration and login.

## Passkey sign-up and login

Home, the guest receipt, the icon picker and the game menu launch the browser’s passkey prompt directly. Registration keeps the player’s current name and starter icon. A player without a name starts as Guest. Sign-up also claims eligible history and unlocks the member icons. Canceling leaves the guest on the same screen.

* Use HTTPS or localhost. Passkeys belong to the hostname where they were created. A preview passkey does not work on the production host.
* No Apple or Google OAuth configuration, email address or password is required. The browser handles the choice of authenticator. The server requires a discoverable credential and user verification.
* Log in with the original passkey, including a synced copy or a nearby phone when the browser offers it. Sign up creates a separate account. This version has no recovery path if all copies of the passkey are lost.
* The account session lasts up to 180 days. Signing out ends the session on this browser. Deleting an account does not remove the passkey from a player's password manager.

## Rules chosen for this implementation

* Eligible guest history from a newly linked device counts once during the account's first month. Subsequent months import only current-month guest games. The first account linking a device owns its CPU credit. Device identity is browser storage, so clearing storage creates a different device.
* Eight turns minimum. A room with one human earns CPU points. A seat handed to the CPU midgame earns nothing. Pre-migration records cannot identify early departures. Practice results remain client-reported with a combined 100-point monthly CPU limit.
* Eastern months are calculated from finish timestamps. No scheduled reset is needed. Rank is the highest of this month's earned rank, last month's minus one, and two months ago minus two. Ties on points are ordered by account creation. Last month's board uses current display names and pieces available at that rank.
* Five starter icons, five sign-up bonus icons, ten more at Landlord, then eight each at Tycoon and Capitalist. If all five starter icons are taken in a six- or seven-player room, extra guests choose a ringed copy for that game. The 18 new Phosphor icons are provisional. Falling below a piece's rank hides it until re-earned and uses the boat as a fallback. Rooms take the player's rank on joining. There are no extra milestone or seasonal pieces, podium badges, gameplay perks or end-game unlock animations in this version.
* Account deletion removes the League profile, sessions, links and results. Existing private usage statistics are separate and retained. Music stays in the game menu. Guests without a saved name see Guest and can claim eligible device history without entering a name. Edit name is available after sign-up.

## Private usage statistics

* Signed-in page opens, passkey verification and game starts use the server account ID. The private dashboard reads the current display name from League. Deleted accounts retain historical totals under a deleted-account label.
* A successful login replaces the guest visit for that same page opening when it was the only one that day and no guest game was played. Visits are counted per Eastern day. Earlier anonymous visits and games stay separate, including games credited to the leaderboard at signup. Existing signed-in games already have an account ID.
* Device counts refer to browser storage IDs. Traffic filters follow each browser’s original campaign. The detail page shows all sources, with totals over all time and lists of the latest 100 games and 60 active days.

## Local verification

Run npm ci, npm run typecheck, npm test and npm run build from the root. Start npm run dev -w @landgrab/server and open http://localhost:8787. Play a qualifying practice game, claim the receipt with a passkey, pick a default and override it in Host. Sign out and back in to check the saved default and that history was credited only once. Check the monthly board and account deletion with test data. Before release, check cancel and retry, Face ID on an iPhone, Android screen unlock and login on a second device with a synced passkey.

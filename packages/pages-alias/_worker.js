// Serves Wheel & Deal at https://wheel-deal.pages.dev by passing every request
// (pages, /api, WebSockets) to the "landgrab" Worker through the GAME service binding.
// Deployed by hand to the Cloudflare Pages project "wheel-deal" (direct upload, no build);
// the binding is set in that project's settings: GAME -> landgrab (production).
// Only redeploy if this file changes; game updates ship with the landgrab Worker as usual.
export default {
  fetch(request, env) {
    return env.GAME.fetch(request);
  },
};

// Usage stats: tells the server when the app opens and when a game against CPUs starts or ends
// (those run on the phone, so the server can't see them). Online games are counted by the server itself.
// Nothing personal is sent: the device id is random, made up here, and kept in localStorage.
// Also loads Cloudflare Web Analytics (cookieless page views and visitors) on the live site.

const MODE = import.meta.env.MODE;
const ON = MODE !== 'single' && MODE !== 'demo';
const DEVICE_KEY = 'landgrab.device';
/** Cloudflare Web Analytics site token for wheel-deal.pages.dev (public by design: it ships in the page). */
const WEB_ANALYTICS_TOKEN = 'ef9e42b78af94dada85cb73bb450f70f';

export function newStatId(): string {
  return crypto.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now().toString(36);
}

function deviceId(): string | null {
  try {
    let id = localStorage.getItem(DEVICE_KEY);
    if (!id) localStorage.setItem(DEVICE_KEY, (id = newStatId()));
    return id;
  } catch {
    return null;
  }
}

export function sendStat(body: Record<string, unknown>) {
  if (!ON) return;
  try {
    void fetch('/api/stats', { method: 'POST', body: JSON.stringify(body), keepalive: true, headers: { 'Content-Type': 'application/json' } }).catch(() => {});
  } catch {
    /* stats are best effort */
  }
}

/** Once per page load. */
export function startStats() {
  if (!ON) return;
  const device = deviceId();
  if (device) sendStat({ t: 'visit', device });
  if (import.meta.env.PROD && !/^(localhost|127\.|\[::1\])/.test(location.hostname)) {
    const s = document.createElement('script');
    s.defer = true;
    s.src = 'https://static.cloudflareinsights.com/beacon.min.js';
    s.dataset.cfBeacon = JSON.stringify({ token: WEB_ANALYTICS_TOKEN });
    document.head.appendChild(s);
  }
}

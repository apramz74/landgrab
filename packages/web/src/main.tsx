import { StrictMode, useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/jost/latin-400.css';
import '@fontsource/jost/latin-500.css';
import '@fontsource/jost/latin-600.css';
import '@fontsource/jost/latin-700.css';
import '@fontsource/jost/latin-800.css';
import './styles.css';
import { isCode, normalizeCode } from '@landgrab/server';
import { startStats } from './game/stats';
import { LocalApp } from './ui/App';
import { Home, JoinCode, OnlineApp } from './ui/Online';

// Routes: / home, /ABCD an online game (the invite link), /cpu a game against CPUs on this phone.
// The single-file test build has no server, so it opens straight into the CPU game.
type Route = { kind: 'home' } | { kind: 'local' } | { kind: 'code' } | { kind: 'room'; code: string };

const SINGLE = import.meta.env.MODE === 'single';
// The multiplayer preview runs inside an artifact frame: no address bar to change, so routes stay in memory.
const DEMO = import.meta.env.MODE === 'demo';

function parse(): Route {
  if (SINGLE) return { kind: 'local' };
  if (DEMO) return { kind: 'home' };
  const seg = location.pathname.split('/').filter(Boolean).pop() ?? '';
  if (seg === 'cpu') return { kind: 'local' };
  if (seg === 'join') return { kind: 'code' };
  const code = normalizeCode(seg);
  if (isCode(code) && seg.length === code.length) return { kind: 'room', code };
  return { kind: 'home' };
}

const pathOf = (r: Route) => (r.kind === 'room' ? `/${r.code}` : r.kind === 'local' ? '/cpu' : r.kind === 'code' ? '/join' : '/');

import { Accounts } from './ui/Accounts';
try {
  document.documentElement.style.setProperty('--table', localStorage.getItem('tableColor') || '#E4ECEF');
} catch {}
function Root() {
  const [route, setRoute] = useState<Route>(parse);
  useEffect(() => {
    const onPop = () => setRoute(parse());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  const go = useCallback((r: Route) => {
    if (!SINGLE && !DEMO) history.pushState(null, '', pathOf(r));
    setRoute(r);
  }, []);
  const home = useCallback(() => go({ kind: 'home' }), [go]);

  if (route.kind === 'local') return <LocalApp onExit={SINGLE ? undefined : home} />;
  if (route.kind === 'room') return <OnlineApp key={route.code} code={route.code} onHome={home} />;
  if (route.kind === 'code')
    return (
      <div className="app">
        <JoinCode onCode={(code) => go({ kind: 'room', code })} onBack={home} />
      </div>
    );
  return (
    <div className="app">
      <Home
        onHost={(code) => go({ kind: 'room', code })}
        onJoinCode={() => go({ kind: 'code' })}
        onRoom={(code) => go({ kind: 'room', code })}
        onLocal={() => go({ kind: 'local' })}
      />
    </div>
  );
}

// ?lab loads the page without the app, so test scripts can prepare a saved game first.
if (!location.search.includes('lab')) startStats();
if (!location.search.includes('lab'))
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <Accounts>
        <Root />
      </Accounts>
    </StrictMode>,
  );

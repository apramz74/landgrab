// Online play: the home screen, joining by code or invite link, the lobby, and the game itself fed by a room.
// No mockups for these yet: a best guess in the board's style (hard-shadow buttons, framed white cards, Jost caps).

import { useEffect, useMemo, useState } from 'react';
import type { PlayerView } from '@landgrab/engine';
import { MAX_PLAYERS, MIN_PLAYERS } from '@landgrab/engine';
import { CODE_LENGTH, NAME_MAX, isCode, normalizeCode, type RoomInfo } from '@landgrab/server';
import { useSettings, type Seat } from '../game/store';
import { createRoom, lastRoom, loadProfile, saveProfile, useOnline, type Profile } from '../game/online';
import { PIECE_LIST, pieceOf, type Piece } from '../theme';
import { Game } from './App';
import { BackBtn } from './Modals';
import { Ph, PieceIcon } from './cards';

export function Home({ onRoom, onLocal }: { onRoom: (code: string) => void; onLocal: () => void }) {
  const [joining, setJoining] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const back = lastRoom();
  const host = async () => {
    setBusy(true);
    setErr(null);
    try {
      onRoom(await createRoom());
    } catch {
      setErr("Couldn't reach the game server. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="setup">
      <div>
        <div className="logo">LANDGRAB</div>
        <div style={{ color: '#55554F', fontSize: 15, marginTop: 4 }}>Collect three full sets of different colors to win.</div>
      </div>
      <div style={{ flex: 1 }} />
      {back && (
        <button className="hard yellow" onClick={() => onRoom(back)}>
          Back to game {back}
        </button>
      )}
      {joining ? (
        <form
          className="joinBox"
          onSubmit={(e) => {
            e.preventDefault();
            if (isCode(code)) onRoom(code);
          }}
        >
          <div className="label">Game code</div>
          <CodeInput value={code} onChange={setCode} />
          <div className="btnRow">
            <button type="button" className="hard" onClick={() => setJoining(false)}>
              Cancel
            </button>
            <button type="submit" className="hard black" disabled={!isCode(code)}>
              Join
            </button>
          </div>
        </form>
      ) : (
        <>
          <button className="hard black" disabled={busy} onClick={host}>
            {busy ? 'Making a game…' : 'Host a game'}
          </button>
          <button className="hard" onClick={() => setJoining(true)}>
            Join with a code
          </button>
        </>
      )}
      {err && <div className="errNote">{err}</div>}
      <button className="link dark" onClick={onLocal}>
        Practice vs CPU
      </button>
    </div>
  );
}

function CodeInput({ value, onChange }: { value: string; onChange: (s: string) => void }) {
  return (
    <label className="codeIn">
      <input
        autoFocus
        value={value}
        onChange={(e) => onChange(normalizeCode(e.target.value))}
        autoCapitalize="characters"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        inputMode="text"
        aria-label="Game code"
      />
      {Array.from({ length: CODE_LENGTH }, (_, i) => (
        <span key={i} className={`codeTile${i === value.length ? ' cur' : ''}${value[i] ? '' : ' empty'}`}>
          {value[i] ?? ''}
        </span>
      ))}
    </label>
  );
}

function CodeTiles({ code }: { code: string }) {
  return (
    <div className="codeIn static">
      {[...code].map((c, i) => (
        <span key={i} className="codeTile">
          {c}
        </span>
      ))}
    </div>
  );
}

/** Name and piece; pieces other players hold are faded and can't be picked. */
function YouFields({ profile, taken, onChange }: { profile: Profile; taken: Set<string>; onChange: (p: Profile) => void }) {
  return (
    <>
      <div>
        <div className="label">Your name</div>
        <input className="textIn" value={profile.name} maxLength={NAME_MAX} placeholder="Name" onChange={(e) => onChange({ ...profile, name: e.target.value })} autoComplete="given-name" />
      </div>
      <div>
        <div className="label">Your piece</div>
        <div className="seg">
          {PIECE_LIST.map((p: Piece) => {
            const on = profile.piece === p;
            return (
              <button key={p} className={on ? 'on' : ''} disabled={taken.has(p)} onClick={() => onChange({ ...profile, piece: p })} aria-label={p} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <PieceIcon piece={p} size={24} color={on ? '#fff' : '#1A1A1A'} />
              </button>
            );
          })}
        </div>
      </div>
    </>
  );
}

function Center({ children, onHome }: { children: React.ReactNode; onHome: () => void }) {
  return (
    <div className="setup">
      <BackBtn onClick={onHome} />
      <div className="centerMsg">{children}</div>
    </div>
  );
}

export function OnlineApp({ code, onHome }: { code: string; onHome: () => void }) {
  const o = useOnline(code);
  const { settings, setSettings } = useSettings();
  const [profile, setProfile] = useState<Profile>(loadProfile);
  const room = o.room;

  useEffect(() => {
    if (o.link === 'gone') onHome();
  }, [o.link, onHome]);
  useEffect(() => {
    if (!o.error) return;
    const t = setTimeout(o.clearError, 3500);
    return () => clearTimeout(t);
  }, [o.error, o.clearError]);

  const seats: Seat[] = useMemo(
    () => (room?.seats ?? []).map((s) => ({ id: s.id, name: s.name, piece: pieceOf(s.piece), cpu: s.cpu, offline: !s.online })),
    [room],
  );
  // Board order: everyone after you in turn order, you at the bottom (as in the CPU game).
  const view: PlayerView | null = useMemo(() => {
    const v = o.game?.view;
    if (!v) return null;
    const i = v.players.findIndex((p) => p.id === v.you);
    return { ...v, players: [...v.players.slice(i + 1), ...v.players.slice(0, i + 1)] };
  }, [o.game]);

  const errorPill = o.error && <div className="linkPill err">{o.error}</div>;

  if (o.link === 'notFound') {
    return (
      <div className="app">
        <Center onHome={onHome}>
          <div className="logo small">No game {code}</div>
          <p>Check the code with whoever invited you. Games are cleared after a week without play.</p>
        </Center>
      </div>
    );
  }
  if (!room) {
    return (
      <div className="app">
        <Center onHome={onHome}>
          <div className="logo small">{o.link === 'retrying' ? 'Reconnecting…' : 'Connecting…'}</div>
        </Center>
      </div>
    );
  }

  const you = o.you;
  const isHost = !!you && room.hostId === you;
  const hostName = room.seats.find((s) => s.id === room.hostId)?.name ?? 'the host';

  if (!you) {
    if (room.started || room.seats.length >= MAX_PLAYERS) {
      return (
        <div className="app">
          <Center onHome={onHome}>
            <div className="logo small">{room.started ? 'Already playing' : 'Game is full'}</div>
            <p>{room.started ? `Game ${code} started without you. Ask ${hostName} to start a new one.` : `Game ${code} has ${MAX_PLAYERS} players already.`}</p>
          </Center>
        </div>
      );
    }
    const taken = new Set(room.seats.map((s) => s.piece));
    const piece = taken.has(profile.piece) ? PIECE_LIST.find((p) => !taken.has(p))! : profile.piece;
    return (
      <div className="app">
        <div className="setup">
          <BackBtn onClick={onHome} />
          <div>
            <div className="label">Joining game</div>
            <CodeTiles code={code} />
          </div>
          <YouFields profile={{ ...profile, piece }} taken={taken} onChange={setProfile} />
          <div style={{ flex: 1 }} />
          <button
            className="hard black"
            disabled={!profile.name.trim() || o.link !== 'open'}
            onClick={() => {
              const p = { name: profile.name.trim(), piece };
              saveProfile(p);
              o.send({ t: 'join', ...p });
            }}
          >
            Join
          </button>
        </div>
        {errorPill}
      </div>
    );
  }

  if (!room.started || !view || !o.game) {
    return (
      <div className="app">
        <Lobby room={room} you={you} code={code} send={o.send} onHome={onHome} />
        {o.link !== 'open' && <div className="linkPill">Reconnecting…</div>}
        {errorPill}
      </div>
    );
  }

  return (
    <>
      <Game
        key={code}
        t={{
          you,
          view,
          legal: o.game.legal,
          seats,
          act: (intent) => o.send({ t: 'act', intent, version: o.game!.view.version }),
          notice: o.notice,
          settings,
          setSettings,
          online: { code, host: isHost, hostName, link: o.link, leave: () => o.send({ t: 'leave' }) },
          playAgain: isHost ? () => o.send({ t: 'again' }) : null,
          newGame: null,
          goHome: onHome,
        }}
      />
      {errorPill}
    </>
  );
}

function Lobby({ room, you, code, send, onHome }: { room: RoomInfo; you: string; code: string; send: ReturnType<typeof useOnline>['send']; onHome: () => void }) {
  const isHost = room.hostId === you;
  const [shared, setShared] = useState<string | null>(null);
  const hostName = room.seats.find((s) => s.id === room.hostId)?.name;

  const invite = async () => {
    const url = location.origin.startsWith("http") ? `${location.origin}/${code}` : `Game code ${code}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: 'Landgrab', text: `Join my Landgrab game: ${code}`, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setShared('Link copied');
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setShared(url);
    }
  };

  const open = MAX_PLAYERS - room.seats.length;
  return (
    <div className="setup lobby">
      <div className="lobbyTop">
        <BackBtn onClick={onHome} />
        <button className="link dark" onClick={() => send({ t: 'leave' })}>
          Leave
        </button>
      </div>
      <div className="lobbyHead">
        <div className="label">Game code</div>
        <CodeTiles code={code} />
        <button className="hard inviteBtn" onClick={invite}>
          <Ph name="share" size={18} />
          Invite friends
        </button>
        {shared && <div className="waitNote">{shared}</div>}
      </div>
      <div>
        <div className="label">
          Players {room.seats.length}/{MAX_PLAYERS}
        </div>
        <div className="lobbyList">
          {room.seats.map((s) => (
            <div key={s.id} className={`lobbyRow${s.id === you ? ' you' : ''}${!s.online ? ' away' : ''}`}>
              <span className="pc">
                <PieceIcon piece={s.piece} size={20} color={s.id === you ? '#fff' : '#1A1A1A'} />
              </span>
              <span className="nm">{s.id === you ? `${s.name} (you)` : s.name}</span>
              {s.id === room.hostId && <span className="tag">Host</span>}
              {s.cpu && (
                <span className="tag">
                  <Ph name="robot" size={13} color="#55554F" />
                  CPU
                </span>
              )}
              {!s.online && <Ph name="wifiSlash" size={15} color="#8A8A84" />}
              {isHost && s.id !== you && (
                <button className="xBtn" onClick={() => send({ t: 'remove', id: s.id })} aria-label={`Remove ${s.name}`}>
                  <Ph name="x" size={14} />
                </button>
              )}
            </div>
          ))}
          {Array.from({ length: open }, (_, i) => (
            <div key={i} className="lobbyRow open">
              Open seat
            </div>
          ))}
        </div>
      </div>
      <div style={{ flex: 1 }} />
      {isHost ? (
        <div className="btnRow">
          <button className="hard" disabled={open === 0} onClick={() => send({ t: 'addCpu' })}>
            Add CPU
          </button>
          <button className="hard black" disabled={room.seats.length < MIN_PLAYERS} onClick={() => send({ t: 'start' })}>
            Start
          </button>
        </div>
      ) : (
        <div className="waitNote big">Waiting for {hostName} to start…</div>
      )}
    </div>
  );
}

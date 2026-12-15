// Background music for games: an original toy-piano waltz, synthesized in code
// (generator: tools/music/waltz.py), looped without a gap through Web Audio.
//
// The file starts with a short 1 kHz marker; the loop begins exactly MARK_TO_LOOP seconds
// after the marker starts. Finding the marker after decoding lets us skip whatever silence
// the AAC decoder adds at the front, which differs between browsers, so the loop never clicks.
//
// iOS only lets audio start inside a tap, so the first tap anywhere after the game opens starts it.
// Web Audio follows the iPhone's silent switch, which suits background music.
import { useSyncExternalStore } from 'react';
import waltzUrl from '../assets/music-waltz.m4a?url';

const LOOP_SECONDS = 2761044 / 44100; // 48 bars of 3/4 at 138 bpm
const MARK_TO_LOOP = 0.25;
/** Where the marker first passes 0.3 in the source file, in seconds after the marker starts. */
const MARK_DETECT = 185 / 44100;
const VOLUME = 0.32;
const KEY = 'landgrab.music';

let enabled = readEnabled();
let wanted = false;
let ctx: AudioContext | null = null;
let gain: GainNode | null = null;
let src: AudioBufferSourceNode | null = null;
let buffer: Promise<{ buf: AudioBuffer; start: number } | null> | null = null;
const listeners = new Set<() => void>();

function readEnabled(): boolean {
  try {
    return localStorage.getItem(KEY) !== 'off';
  } catch {
    return true;
  }
}

function load(c: AudioContext) {
  buffer ??= fetch(waltzUrl)
    .then((r) => r.arrayBuffer())
    .then((data) => c.decodeAudioData(data))
    .then((buf) => {
      const ch = buf.getChannelData(0);
      const limit = Math.min(ch.length, Math.floor(buf.sampleRate * 1));
      let i = 0;
      while (i < limit && Math.abs(ch[i]!) <= 0.3) i++;
      const mark = i < limit ? i / buf.sampleRate - MARK_DETECT : 0;
      return { buf, start: Math.max(0, mark) + MARK_TO_LOOP };
    })
    .catch(() => null);
  return buffer;
}

async function start() {
  if (src || !wanted || !ctx || !gain) return;
  const loaded = await load(ctx);
  if (!loaded || src || !wanted || !enabled || !ctx || !gain) return;
  const s = ctx.createBufferSource();
  s.buffer = loaded.buf;
  s.loop = true;
  s.loopStart = loaded.start;
  s.loopEnd = loaded.start + LOOP_SECONDS;
  s.connect(gain);
  const now = ctx.currentTime;
  gain.gain.cancelScheduledValues(now);
  gain.gain.setValueAtTime(0, now);
  gain.gain.linearRampToValueAtTime(VOLUME, now + 2);
  s.start(now, loaded.start);
  src = s;
}

function stop() {
  const s = src;
  if (!s || !ctx || !gain) return;
  src = null;
  const now = ctx.currentTime;
  gain.gain.cancelScheduledValues(now);
  gain.gain.setValueAtTime(gain.gain.value, now);
  gain.gain.linearRampToValueAtTime(0, now + 0.4);
  s.stop(now + 0.45);
}

/** Called from inside a tap: makes (or wakes) the audio context, then plays if the game wants music.
 *  It runs on taps before the game too, so a game that opens without a tap (joining from a lobby) can still play. */
function unlock() {
  if (!enabled) return;
  if (!ctx) {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    gain = ctx.createGain();
    gain.gain.value = 0;
    gain.connect(ctx.destination);
    void load(ctx);
  }
  if (ctx.state !== 'running') void ctx.resume();
  if (wanted) void start();
}

function sync() {
  if (wanted && enabled && ctx) {
    if (ctx.state !== 'running' && document.visibilityState === 'visible') void ctx.resume();
    void start();
  } else stop();
}

if (typeof window !== 'undefined') {
  for (const ev of ['pointerdown', 'touchend', 'keydown'] as const) window.addEventListener(ev, unlock, { capture: true, passive: true });
  document.addEventListener('visibilitychange', () => {
    if (!ctx) return;
    if (document.visibilityState === 'hidden') void ctx.suspend();
    else if (wanted && enabled) void ctx.resume();
  });
}

/** The game screen calls this while it's open; music plays only then. */
export function setMusicWanted(on: boolean) {
  wanted = on;
  sync();
  // The tap that opened the game already happened, so the context may already be unlocked.
  if (on && enabled && ctx) unlock();
}

export function setMusicEnabled(on: boolean) {
  enabled = on;
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off');
  } catch {
    // private mode: the choice lasts until reload
  }
  listeners.forEach((l) => l());
  if (on) unlock();
  else sync();
}

export function useMusicEnabled(): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => enabled,
  );
}

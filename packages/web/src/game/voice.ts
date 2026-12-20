// Voice chat: each phone sends its mic straight to the other phones in voice (WebRTC, at most 6 others).
// The game room only passes along the short setup messages ("offer", "answer", network paths) and says
// who is in voice. Nothing here touches the game.
//
// Who calls whom: for each pair, the player with the smaller id makes the offer. If a connection fails
// or never comes up, the offering side starts a fresh attempt (a new `sid`); the other side can ask for
// one with `restart`. Messages from an older attempt are ignored.
//
// iPhone Safari stops the mic and the sound when the screen locks or you switch apps. Coming back, we get
// the mic again and reconnect everyone.

import type { ClientMsg, RtcSignal, VoiceState } from '@landgrab/server';

export type VoiceStatus = 'off' | 'joining' | 'on' | 'muted';

export interface VoiceSnapshot {
  status: VoiceStatus;
  /** Players heard talking right now (you included, when your mic is live). */
  talking: ReadonlySet<string>;
  /** Someone in voice isn't connected yet or dropped: shows "Voice reconnecting…". */
  reconnecting: boolean;
  /** A one-off problem to show, e.g. the mic was blocked. */
  error: string | null;
}

interface Peer {
  id: string;
  sid: string;
  pc: RTCPeerConnection;
  /** Network paths that arrived before the offer/answer they belong to. */
  early: RTCIceCandidateInit[];
  audio: HTMLAudioElement | null;
  analyser: AnalyserNode | null;
  source: MediaStreamAudioSourceNode | null;
  /** When this attempt started or last lost its connection; null while connected. */
  downSince: number | null;
}

const TALK_LEVEL = 0.025; // RMS of the waveform, 0..1
const TALK_HOLD_MS = 350; // keep the ring on through short gaps between words
const GIVE_UP_MS = 9000; // a connection not up after this long is started over
const RECONNECTING_AFTER_MS = 2500;

const newSid = () => Math.random().toString(36).slice(2, 10);

export class Voice {
  private status: VoiceStatus = 'off';
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private localAnalyser: AnalyserNode | null = null;
  private localSource: MediaStreamAudioSourceNode | null = null;
  private peers = new Map<string, Peer>();
  /** Everyone the room says is in voice, besides you. */
  private others: string[] = [];
  /** When each in-voice player we wait on (they offer to us) first appeared without a connection. */
  private waitingSince = new Map<string, number>();
  private ice: RTCIceServer[] | null = null;
  private talkUntil = new Map<string, number>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private snap: VoiceSnapshot = { status: 'off', talking: new Set(), reconnecting: false, error: null };
  private listeners = new Set<() => void>();
  private buf = new Float32Array(1024);

  constructor(
    private me: string,
    private send: (m: ClientMsg) => boolean,
    private iceUrl: () => string | null,
  ) {}

  // ---------- for React ----------

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  get = () => this.snap;

  private emit(patch: Partial<VoiceSnapshot> = {}) {
    const next = { ...this.snap, status: this.status, ...patch };
    const same =
      next.status === this.snap.status &&
      next.reconnecting === this.snap.reconnecting &&
      next.error === this.snap.error &&
      next.talking.size === this.snap.talking.size &&
      [...next.talking].every((t) => this.snap.talking.has(t));
    if (same) return;
    this.snap = next;
    for (const l of this.listeners) l();
  }

  clearError() {
    this.emit({ error: null });
  }

  // ---------- your controls ----------

  /** Must run from a tap: iPhone only grants the mic and starts sound from one. */
  async join() {
    if (this.status !== 'off') return;
    this.status = 'joining';
    this.emit({ error: null });
    // Make and wake the audio context inside the tap, before any await.
    try {
      this.ctx ??= new AudioContext();
      void this.ctx.resume();
    } catch {
      this.ctx = null;
    }
    try {
      await this.getMic();
    } catch (e) {
      this.status = 'off';
      const name = (e as { name?: string }).name;
      const blocked = name === 'NotAllowedError' || name === 'SecurityError';
      this.emit({ error: blocked ? 'Mic blocked. Allow it for this site in Safari settings.' : 'Could not turn on the mic.' });
      return;
    }
    if (this.status !== 'joining') return this.dropMic(); // left while the prompt was up
    this.status = 'on';
    this.announce();
    this.startLoop();
    void this.loadIce();
    this.emit();
    this.sync();
  }

  setMuted(muted: boolean) {
    if (this.status !== 'on' && this.status !== 'muted') return;
    this.status = muted ? 'muted' : 'on';
    for (const t of this.stream?.getAudioTracks() ?? []) t.enabled = !muted;
    this.announce();
    this.emit();
  }

  leave() {
    if (this.status === 'off') return;
    this.status = 'off';
    for (const id of [...this.peers.keys()]) this.closePeer(id);
    this.waitingSince.clear();
    this.dropMic();
    this.stopLoop();
    this.send({ t: 'voice', state: null });
    this.emit({ talking: new Set(), reconnecting: false });
  }

  /** The game screen went away (left the game, back to the lobby). */
  dispose() {
    this.leave();
    void this.ctx?.close().catch(() => {});
    this.ctx = null;
  }

  // ---------- from the room ----------

  /** Who the room says is in voice (all players, you included). */
  update(inVoice: string[]) {
    this.others = inVoice.filter((id) => id !== this.me);
    this.sync();
  }

  /** The room connection (re)opened. The room forgot we were in voice, and the others dropped us. */
  reconnected() {
    if (this.status !== 'on' && this.status !== 'muted') return;
    for (const id of [...this.peers.keys()]) this.closePeer(id);
    this.waitingSince.clear();
    this.announce();
  }

  /** Back from the lock screen or another app. */
  async resumed() {
    if (this.status !== 'on' && this.status !== 'muted') return;
    void this.ctx?.resume();
    const live = this.stream?.getAudioTracks().some((t) => t.readyState === 'live');
    if (live) return;
    try {
      await this.getMic();
    } catch {
      this.leave();
      this.emit({ error: 'Voice turned off: the mic stopped. Tap the mic to rejoin.' });
      return;
    }
    // New mic: start every connection over so they carry it.
    for (const id of [...this.peers.keys()]) this.closePeer(id);
    this.waitingSince.clear();
    this.sync();
  }

  signal(from: string, data: RtcSignal) {
    if (this.status !== 'on' && this.status !== 'muted') return;
    if (!data || typeof data.sid !== 'string') return;
    const peer = this.peers.get(from);
    if (data.kind === 'offer') {
      if (this.offersTo(from) || !data.sdp) return; // we're the one who offers to them
      void this.answer(from, data.sid, data.sdp);
    } else if (data.kind === 'answer') {
      if (!peer || peer.sid !== data.sid || !data.sdp) return;
      peer.pc.setRemoteDescription({ type: 'answer', sdp: data.sdp }).then(() => this.flushEarly(peer), () => this.restart(from));
    } else if (data.kind === 'ice') {
      if (!peer || peer.sid !== data.sid || !data.candidate) return;
      if (peer.pc.remoteDescription) peer.pc.addIceCandidate(data.candidate).catch(() => {});
      else peer.early.push(data.candidate);
    } else if (data.kind === 'restart') {
      if (this.offersTo(from)) this.restart(from);
    }
  }

  // ---------- connections ----------

  private offersTo(id: string) {
    return this.me < id;
  }

  private announce() {
    if (this.status === 'on' || this.status === 'muted') this.send({ t: 'voice', state: this.status satisfies VoiceState });
  }

  /** Opens connections to newcomers, closes them to leavers. */
  private sync() {
    if (this.status !== 'on' && this.status !== 'muted') return;
    for (const id of [...this.peers.keys()]) if (!this.others.includes(id)) this.closePeer(id);
    for (const id of [...this.waitingSince.keys()]) if (!this.others.includes(id)) this.waitingSince.delete(id);
    for (const id of this.others) {
      if (this.peers.has(id)) continue;
      if (this.offersTo(id)) void this.offer(id);
      else if (!this.waitingSince.has(id)) this.waitingSince.set(id, Date.now());
    }
  }

  private restart(id: string) {
    this.closePeer(id);
    if (this.others.includes(id) && this.offersTo(id)) void this.offer(id);
  }

  private async loadIce(): Promise<RTCIceServer[]> {
    if (this.ice) return this.ice;
    const fallback = [{ urls: ['stun:stun.cloudflare.com:3478'] }];
    const url = this.iceUrl();
    if (!url) return (this.ice = fallback);
    try {
      const res = await fetch(url);
      this.ice = res.ok ? ((await res.json()) as { iceServers: RTCIceServer[] }).iceServers : fallback;
    } catch {
      this.ice = fallback;
    }
    return this.ice;
  }

  private async makePeer(id: string, sid: string): Promise<Peer | null> {
    const ice = await this.loadIce();
    if ((this.status !== 'on' && this.status !== 'muted') || !this.stream) return null;
    this.closePeer(id);
    const pc = new RTCPeerConnection({ iceServers: ice });
    const peer: Peer = { id, sid, pc, early: [], audio: null, analyser: null, source: null, downSince: Date.now() };
    this.peers.set(id, peer);
    this.waitingSince.delete(id);
    for (const t of this.stream.getAudioTracks()) pc.addTrack(t, this.stream);
    pc.onicecandidate = (e) => {
      if (this.peers.get(id) !== peer) return;
      this.send({ t: 'rtc', to: id, data: { sid, kind: 'ice', candidate: e.candidate ? e.candidate.toJSON() : null } });
    };
    pc.ontrack = (e) => {
      if (this.peers.get(id) !== peer) return;
      const stream = e.streams[0] ?? new MediaStream([e.track]);
      this.hear(peer, stream);
    };
    pc.onconnectionstatechange = () => {
      if (this.peers.get(id) !== peer) return;
      const st = pc.connectionState;
      if (st === 'connected') peer.downSince = null;
      else if (st === 'failed') this.failed(id);
      else if (peer.downSince === null) peer.downSince = Date.now();
    };
    return peer;
  }

  private async offer(id: string) {
    const peer = await this.makePeer(id, newSid());
    if (!peer) return;
    try {
      const desc = await peer.pc.createOffer();
      if (this.peers.get(id) !== peer) return;
      await peer.pc.setLocalDescription(desc);
      this.send({ t: 'rtc', to: id, data: { sid: peer.sid, kind: 'offer', sdp: peer.pc.localDescription!.sdp } });
    } catch {
      this.closePeer(id);
    }
  }

  private async answer(id: string, sid: string, sdp: string) {
    const peer = await this.makePeer(id, sid);
    if (!peer) return;
    try {
      await peer.pc.setRemoteDescription({ type: 'offer', sdp });
      this.flushEarly(peer);
      const desc = await peer.pc.createAnswer();
      if (this.peers.get(id) !== peer) return;
      await peer.pc.setLocalDescription(desc);
      this.send({ t: 'rtc', to: id, data: { sid, kind: 'answer', sdp: peer.pc.localDescription!.sdp } });
    } catch {
      this.failed(id);
    }
  }

  private flushEarly(peer: Peer) {
    for (const c of peer.early.splice(0)) peer.pc.addIceCandidate(c).catch(() => {});
  }

  private failed(id: string) {
    if (this.offersTo(id)) return this.restart(id);
    const sid = this.peers.get(id)?.sid ?? 'x';
    this.closePeer(id);
    this.waitingSince.set(id, Date.now());
    this.send({ t: 'rtc', to: id, data: { sid, kind: 'restart' } });
  }

  private closePeer(id: string) {
    const p = this.peers.get(id);
    if (!p) return;
    this.peers.delete(id);
    p.pc.onicecandidate = p.pc.ontrack = p.pc.onconnectionstatechange = null;
    p.pc.close();
    p.source?.disconnect();
    if (p.audio) {
      p.audio.srcObject = null;
      p.audio.remove();
    }
    this.talkUntil.delete(id);
  }

  /** Plays a friend's voice, and listens to its level for the talking ring. */
  private hear(peer: Peer, stream: MediaStream) {
    if (!peer.audio) {
      const a = document.createElement('audio');
      a.autoplay = true;
      a.setAttribute('playsinline', '');
      a.style.display = 'none';
      document.body.appendChild(a);
      peer.audio = a;
    }
    peer.audio.srcObject = stream;
    peer.audio.play().catch(() => {});
    if (this.ctx && !peer.analyser) {
      try {
        peer.source = this.ctx.createMediaStreamSource(stream);
        peer.analyser = this.ctx.createAnalyser();
        peer.analyser.fftSize = 1024;
        peer.source.connect(peer.analyser); // measured only, never played twice
      } catch {
        peer.analyser = null;
      }
    }
  }

  // ---------- mic ----------

  private async getMic() {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      video: false,
    });
    this.dropMic();
    this.stream = stream;
    const muted = this.status === 'muted';
    for (const t of stream.getAudioTracks()) t.enabled = !muted;
    if (this.ctx) {
      try {
        this.localSource = this.ctx.createMediaStreamSource(stream);
        this.localAnalyser = this.ctx.createAnalyser();
        this.localAnalyser.fftSize = 1024;
        this.localSource.connect(this.localAnalyser);
      } catch {
        this.localAnalyser = null;
      }
    }
  }

  private dropMic() {
    for (const t of this.stream?.getTracks() ?? []) t.stop();
    this.stream = null;
    this.localSource?.disconnect();
    this.localSource = null;
    this.localAnalyser = null;
  }

  // ---------- levels and watchdog ----------

  private startLoop() {
    if (this.timer) return;
    this.timer = setInterval(() => this.tick(), 120);
  }

  private stopLoop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.talkUntil.clear();
  }

  private level(a: AnalyserNode | null): number {
    if (!a) return 0;
    const buf = this.buf.length === a.fftSize ? this.buf : (this.buf = new Float32Array(a.fftSize));
    a.getFloatTimeDomainData(buf);
    let sum = 0;
    for (const v of buf) sum += v * v;
    return Math.sqrt(sum / buf.length);
  }

  private tick() {
    const now = Date.now();
    if (this.status === 'on' && this.level(this.localAnalyser) > TALK_LEVEL) this.talkUntil.set(this.me, now + TALK_HOLD_MS);
    if (this.status !== 'on') this.talkUntil.delete(this.me);
    let reconnecting = false;
    for (const p of this.peers.values()) {
      if (p.downSince === null && this.level(p.analyser) > TALK_LEVEL) this.talkUntil.set(p.id, now + TALK_HOLD_MS);
      if (p.downSince !== null) {
        if (now - p.downSince > RECONNECTING_AFTER_MS) reconnecting = true;
        if (now - p.downSince > GIVE_UP_MS) {
          p.downSince = now; // one retry per GIVE_UP_MS
          this.failed(p.id);
        }
      }
    }
    // Waiting on someone's offer that never came: ask them to start one.
    for (const [id, since] of this.waitingSince) {
      if (now - since > RECONNECTING_AFTER_MS) reconnecting = true;
      if (now - since > GIVE_UP_MS / 2) {
        this.waitingSince.set(id, now);
        this.send({ t: 'rtc', to: id, data: { sid: 'x', kind: 'restart' } });
      }
    }
    const talking = new Set([...this.talkUntil].filter(([, until]) => until > now).map(([id]) => id));
    this.emit({ talking, reconnecting });
  }
}

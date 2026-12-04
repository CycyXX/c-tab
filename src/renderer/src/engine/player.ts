import * as alphaTab from '@coderline/alphatab';
import { getState, setState } from '../editor/store';
import { selectionRange } from '../editor/selection';
import type { ScoreView } from './scoreView';

/**
 * Playback: wraps alphaTab's synthesizer and keeps an optional reference recording
 * (the real song) in sync with it.
 */
export class Player {
  private audio: HTMLAudioElement | null = null;
  private audioUrl: string | null = null;
  /** 0 = only tab, 1 = only recording. */
  private mix = 0.5;
  private referenceEnabled = false;
  private syncTimer = 0;
  /** Play requested while the MIDI was being regenerated after an edit. */
  private pendingPlay: (() => void) | null = null;

  constructor(private readonly view: ScoreView) {
    const api = view.api;
    api.playerReady.on(() => setPlay({ ready: true }));
    api.soundFontLoaded.on(() => setPlay({ ready: true }));
    api.playerStateChanged.on((e) => {
      const playing = e.state === alphaTab.synth.PlayerState.Playing;
      setPlay({ playing });
      if (playing && getState().status === 'Preparing playback…') setState({ status: 'Playing' });
      if (playing) this.startReference();
      else this.audio?.pause();
    });
    api.playerPositionChanged.on((e) => {
      setPlay({ time: e.currentTime / 1000, endTime: e.endTime / 1000 });
      if (e.isSeek) this.syncReference(true);
    });
    api.playerFinished.on(() => this.audio?.pause());
    api.midiLoaded.on(() => {
      const p = this.pendingPlay;
      this.pendingPlay = null;
      if (p) setTimeout(p, 0);
    });
    this.applyOptions();
  }

  get api() {
    return this.view.api;
  }

  applyOptions() {
    const { play } = getState();
    this.api.metronomeVolume = play.metronome ? 1 : 0;
    this.api.countInVolume = play.countIn ? 1 : 0;
    this.api.playbackSpeed = play.speed;
    this.api.isLooping = play.loop;
    if (this.audio) this.audio.playbackRate = play.speed;
    this.applyMix();
  }

  toggle() {
    if (!this.api.isReadyForPlayback || this.view.busy) {
      this.pendingPlay = () => this.toggle();
      setState({ status: 'Preparing playback…' });
      return;
    }
    if (getState().play.loop) this.applyLoopRange();
    this.api.playPause();
  }

  stop() {
    this.api.stop();
    this.audio?.pause();
  }

  playFromCursor() {
    if (!this.api.isReadyForPlayback || this.view.busy) {
      this.pendingPlay = () => this.playFromCursor();
      setState({ status: 'Preparing playback…' });
      return;
    }
    const { cursor } = getState();
    const beat = this.view.atBeat(cursor.track, cursor.bar, cursor.voice, cursor.beat);
    const cache = this.api.tickCache;
    if (beat && cache) {
      if (this.api.playerState === alphaTab.synth.PlayerState.Playing) this.api.pause();
      this.api.tickPosition = cache.getBeatStart(beat);
    }
    if (getState().play.loop) this.applyLoopRange();
    this.api.play();
  }

  /** Loops the selection (or the bar at the cursor). */
  applyLoopRange() {
    const st = getState();
    const cache = this.api.tickCache;
    if (!cache || !this.view.converted) return;
    const r = selectionRange(st);
    const c = st.cursor;
    const startBar = r ? r.start.bar : c.bar;
    const endBar = r ? r.end.bar : c.bar;
    const score = this.view.converted.score;
    const startMb = score.masterBars[startBar];
    const endMb = score.masterBars[endBar];
    if (!startMb || !endMb) return;
    const startTick = cache.getMasterBarStart(startMb);
    const endTick = cache.getMasterBarStart(endMb) + endMb.calculateDuration();
    const range = new alphaTab.synth.PlaybackRange();
    range.startTick = startTick;
    range.endTick = endTick;
    this.api.playbackRange = range;
  }

  clearLoopRange() {
    this.api.playbackRange = null;
  }

  // ------------------------------------------------------------------ reference audio

  setReference(url: string | null) {
    if (this.audio) {
      this.audio.pause();
      this.audio.src = '';
    }
    if (this.audioUrl?.startsWith('blob:')) URL.revokeObjectURL(this.audioUrl);
    this.audioUrl = url;
    if (!url) {
      this.audio = null;
      this.referenceEnabled = false;
      this.applyMix();
      return;
    }
    const a = new Audio(url);
    a.preservesPitch = true;
    a.playbackRate = getState().play.speed;
    this.audio = a;
    this.referenceEnabled = true;
    this.applyMix();
  }

  get hasReference() {
    return !!this.audio;
  }

  setMix(mix: number) {
    this.mix = Math.max(0, Math.min(1, mix));
    this.applyMix();
  }

  private applyMix() {
    const ref = this.referenceEnabled && this.audio;
    // Equal-power crossfade between the synthesizer and the recording.
    const tabGain = ref ? Math.cos((this.mix * Math.PI) / 2) : 1;
    const refGain = Math.sin((this.mix * Math.PI) / 2);
    this.api.masterVolume = tabGain;
    if (this.audio) this.audio.volume = Math.min(1, refGain * (getState().song.reference?.volume ?? 1));
  }

  private referenceTime(): number {
    const offset = (getState().song.reference?.offsetMs ?? 0) / 1000;
    return offset + this.api.timePosition / 1000;
  }

  private startReference() {
    if (!this.audio || !this.referenceEnabled) return;
    this.syncReference(true);
    void this.audio.play().catch(() => undefined);
    clearInterval(this.syncTimer);
    this.syncTimer = window.setInterval(() => this.syncReference(false), 1000);
  }

  private syncReference(force: boolean) {
    const a = this.audio;
    if (!a) return;
    if (this.api.playerState !== alphaTab.synth.PlayerState.Playing) {
      clearInterval(this.syncTimer);
      if (force) a.currentTime = Math.max(0, this.referenceTime());
      return;
    }
    const want = this.referenceTime();
    if (want < 0) {
      a.pause();
      return;
    }
    if (force || Math.abs(a.currentTime - want) > 0.08) a.currentTime = want;
    if (a.paused) void a.play().catch(() => undefined);
  }
}

function setPlay(p: Partial<ReturnType<typeof getState>['play']>) {
  setState({ play: { ...getState().play, ...p } });
}

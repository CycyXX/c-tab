import * as alphaTab from '@coderline/alphatab';
import { edit, getState, setState } from '../editor/store';
import { selectionRange } from '../editor/selection';
import { editorHooks } from '../editor/commands';
import type { Cursor } from '../editor/store';
import type { ScoreView } from './scoreView';
import { barSpans, humanizeMidi, isHumanizeEnabled } from './humanize';
import { letRingMidi } from './letRing';
import { accentMetronome } from './metronomeAccent';
import { letsRing } from '../model/instruments';
import { resetEffects, sendPlaybackSpeed } from './fx/bridge';
import { applyTaps, barTimeline, recordingAt, syncAnchors, type SyncAnchor, type Tap, type TimelineBar } from './referenceSync';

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
  /** The recording is playing along (after the count-in and its start). */
  private referenceStarted = false;
  /** Song position when playback started, to tell when the count-in is over. */
  private playStart = 0;
  /** Play requested while the MIDI was being regenerated after an edit. */
  private pendingPlay: (() => void) | null = null;
  /** The last reported play position, to work out the current beat between updates. */
  private clock = { tick: 0, at: 0, tempo: 120 };
  /** Bars in play order with their start times, for the current MIDI. */
  private timeline: { cache: unknown; bars: TimelineBar[] } = { cache: null, bars: [] };
  /** Sync anchors for the current MIDI and reference settings. */
  private anchors: { timeline: TimelineBar[] | null; ref: unknown; list: SyncAnchor[] } = { timeline: null, ref: null, list: [] };
  /** Bar starts tapped during this playback (Ctrl+T), saved when it stops. */
  private taps: Tap[] = [];
  /** The next tap finds its bar afresh (after a start, seek or loop), instead of counting on. */
  private tapNearest = true;
  /** When a note preview was started (performance.now(); 0 = none). */
  private previewAt = 0;
  /** Note just entered, played once the re-rendered score has reached the synthesizer. */
  private pendingPreview: { cursor: Cursor; time: number } | null = null;

  constructor(private readonly view: ScoreView) {
    const api = view.api;
    api.playerReady.on(() => setPlay({ ready: true }));
    api.soundFontLoaded.on(() => setPlay({ ready: true }));
    api.playerStateChanged.on((e) => {
      const playing = e.state === alphaTab.synth.PlayerState.Playing;
      setPlay({ playing });
      if (playing && getState().status === 'Preparing playback…') setState({ status: 'Playing' });
      if (playing) this.startReference();
      else {
        this.saveTaps();
        this.tapNearest = true;
        this.stopReference();
        // Echoes and reverb of the old position must not sound when playback starts again.
        resetEffects();
      }
    });
    api.playerPositionChanged.on((e) => {
      this.clock = { tick: e.currentTick, at: performance.now(), tempo: e.modifiedTempo || e.originalTempo || 120 };
      setPlay({ time: e.currentTime / 1000, endTime: e.endTime / 1000 });
      if (e.isSeek) {
        resetEffects();
        this.tapNearest = true;
      }
      this.syncReference(e.isSeek);
    });
    // Also fired each time a loop starts over; the recording then follows the jump back.
    api.playerFinished.on(() => {
      if (this.api.isLooping) this.loopPassed();
      else this.stopReference();
    });
    // Fired with the generated MIDI before it reaches the synthesizer.
    api.midiLoad.on((file) => {
      const score = api.score;
      const lookup = api.tickCache;
      if (!score || !lookup) return;
      const spans = barSpans(lookup);
      const ringing = new Set<number>();
      getState().song.tracks.forEach((t, i) => letsRing(t) && ringing.add(i));
      try {
        letRingMidi(file, score, spans, ringing);
      } catch (e) {
        console.warn('Let ring failed', e);
      }
      if (isHumanizeEnabled()) {
        try {
          humanizeMidi(file, score, spans);
        } catch (e) {
          console.warn('Humanize failed', e);
        }
      }
      // The metronome's bell on the first beat of each bar (last, so nothing above moves it).
      try {
        accentMetronome(file);
      } catch (e) {
        console.warn('Metronome accent failed', e);
      }
    });
    api.midiLoaded.on(() => {
      const p = this.pendingPlay;
      this.pendingPlay = null;
      if (p) setTimeout(p, 0);
    });
    this.applyOptions();
    editorHooks.noteEntered = (c) => this.queuePreview(c);
    view.onScoreLoaded = () => this.playPreview();
  }

  // ------------------------------------------------------------------ note preview

  private queuePreview(cursor: Cursor) {
    const { play } = getState();
    if (!play.preview || play.playing || !play.ready) return;
    this.pendingPreview = { cursor: { ...cursor }, time: performance.now() };
  }

  /**
   * Plays the beat under the cursor (the new note with the rest of its chord). It runs right
   * after the score is handed to alphaTab: loading the new MIDI stops any sound, and the
   * synthesizer handles the two requests in order.
   */
  private playPreview() {
    const p = this.pendingPreview;
    this.pendingPreview = null;
    if (!p || performance.now() - p.time > 1000) return;
    if (this.api.playerState === alphaTab.synth.PlayerState.Playing) return;
    const { cursor: c } = p;
    const beat = this.view.atBeat(c.track, c.bar, c.voice, c.beat);
    if (!beat || beat.notes.length === 0) return;
    try {
      // A single beat has no clicks of its own, so the synthesizer would add metronome clicks
      // to it: no metronome while entering notes. Playback turns it back on (applyMetronome).
      if (this.api.metronomeVolume !== 0) this.api.metronomeVolume = 0;
      this.api.playBeat(beat);
      this.previewAt = performance.now();
    } catch (e) {
      console.warn('Note preview failed', e);
    }
  }

  get api() {
    return this.view.api;
  }

  /**
   * While a note preview sounds, the synthesizer counts as playing without saying so, and
   * ignores play(). Pausing ends the preview; play() then starts the song as asked.
   */
  private endPreview() {
    if (!this.previewAt) return;
    this.previewAt = 0;
    this.api.pause();
  }

  /** Stops the recording and releases it; call before the view is destroyed. */
  destroy() {
    this.pendingPlay = null;
    this.pendingPreview = null;
    this.setReference(null);
    if (editorHooks.noteEntered) editorHooks.noteEntered = null;
  }

  /**
   * Hands the playback options to alphaTab, only those that changed: setting the speed makes
   * the synthesizer seek to where it is, which cuts off every sounding note, even when the
   * speed stays the same (so toggling the metronome during playback would interrupt the sound).
   */
  applyOptions() {
    const { play } = getState();
    this.applyMetronome();
    const countIn = play.countIn ? 1 : 0;
    if (this.api.countInVolume !== countIn) this.api.countInVolume = countIn;
    if (Math.abs(this.api.playbackSpeed - play.speed) > 1e-6) this.api.playbackSpeed = play.speed;
    sendPlaybackSpeed(play.speed);
    if (this.api.isLooping !== play.loop) this.api.isLooping = play.loop;
    if (this.audio) this.audio.playbackRate = this.referenceRate();
    this.applyMix();
  }

  /** Metronome on or off as chosen (a note preview turns it off while it sounds). */
  private applyMetronome() {
    const metronome = getState().play.metronome ? 1 : 0;
    if (this.api.metronomeVolume !== metronome) this.api.metronomeVolume = metronome;
  }

  toggle() {
    if (!this.api.isReadyForPlayback || this.view.busy) {
      this.pendingPlay = () => this.toggle();
      setState({ status: 'Preparing playback…' });
      return;
    }
    if (this.api.playerState === alphaTab.synth.PlayerState.Playing) {
      this.api.pause();
      return;
    }
    this.endPreview();
    const st = getState();
    const cache = this.api.tickCache;
    const mb = this.view.converted?.score.masterBars[st.cursor.bar];
    if (cache && mb) this.api.tickPosition = cache.getMasterBarStart(mb);
    if (st.play.loop) this.applyLoopRange();
    this.applyMetronome();
    this.api.play();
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
    this.endPreview();
    const { cursor } = getState();
    const beat = this.view.atBeat(cursor.track, cursor.bar, cursor.voice, cursor.beat);
    const cache = this.api.tickCache;
    if (beat && cache) {
      if (this.api.playerState === alphaTab.synth.PlayerState.Playing) this.api.pause();
      this.api.tickPosition = cache.getBeatStart(beat);
    }
    if (getState().play.loop) this.applyLoopRange();
    this.applyMetronome();
    this.api.play();
  }

  /** During playback: continue from the start of the cursor's bar (or the selection's first bar). */
  jumpToCursorBar() {
    if (this.api.playerState !== alphaTab.synth.PlayerState.Playing || this.view.busy) return;
    const st = getState();
    const r = selectionRange(st);
    const mb = this.view.converted?.score.masterBars[r ? r.start.bar : st.cursor.bar];
    const cache = this.api.tickCache;
    if (!mb || !cache) return;
    if (st.play.loop) this.applyLoopRange();
    this.api.tickPosition = cache.getMasterBarStart(mb);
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

  // ------------------------------------------------------------------ practice

  /** The loop has started over: the speed trainer plays the next pass faster. */
  private loopPassed() {
    const { play } = getState();
    if (!play.trainer.on) return;
    const { to, step } = play.trainer;
    const speed = Math.min(to, Math.round((play.speed + step) * 100) / 100);
    if (speed <= play.speed) return;
    setPlay({ speed });
    this.applyOptions();
    setState({ status: `Speed trainer: ${Math.round(speed * 100)} %${speed >= to ? ' (target reached)' : ''}` });
  }

  /**
   * The bar and beat being played now, for the visual metronome. Moves on smoothly between
   * the synthesizer's position updates.
   */
  beatPosition(now = performance.now()): { bar: number; beat: number; beats: number } | null {
    const cache = this.api.tickCache;
    if (!cache || !cache.masterBars.length) return null;
    const c = this.clock;
    let tick = c.tick + (Math.max(0, now - c.at) * c.tempo * 960) / 60000;
    // A loop starts over at its end (the synthesizer may report a little past it).
    const r = this.api.playbackRange;
    if (this.api.isLooping && r && r.endTick > r.startTick && tick >= r.endTick)
      tick = r.startTick + ((tick - r.endTick) % (r.endTick - r.startTick));
    const lookup = cache.masterBars.find((m) => tick >= m.start && tick < m.end) ?? null;
    if (!lookup) return null;
    const mb = lookup.masterBar;
    const num = mb.timeSignatureNumerator;
    const den = mb.timeSignatureDenominator;
    let beatTicks = 3840 / den;
    let beats = num;
    // Compound meters (6/8, 9/8, 12/8) count dotted quarters.
    if (den >= 8 && num % 3 === 0 && num > 3) {
      beatTicks *= 3;
      beats = num / 3;
    }
    return { bar: mb.index, beat: Math.min(beats - 1, Math.floor((tick - lookup.start) / beatTicks)), beats };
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
    a.playbackRate = this.referenceRate();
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

  /** Position in the song (seconds at 100 % speed). */
  private songSeconds(): number {
    // alphaTab's timePosition is playing time, which runs slower at lower speeds.
    return (this.api.timePosition * this.api.playbackSpeed) / 1000;
  }

  /** Bars in play order (repeats included) with their start in song seconds. */
  private barTimeline(): TimelineBar[] {
    const cache = this.api.tickCache;
    if (this.timeline.cache !== cache) {
      const lookups = (cache?.masterBars ?? []).map((m) => ({
        bar: m.masterBar.index,
        startTick: m.start,
        endTick: m.end,
        tempo: m.tempo,
        tempoChanges: m.tempoChanges.map((c) => ({ tick: c.tick, tempo: c.tempo })),
      }));
      this.timeline = { cache, bars: barTimeline(lookups) };
    }
    return this.timeline.bars;
  }

  private syncAnchors(): SyncAnchor[] {
    const ref = getState().song.reference;
    const timeline = this.barTimeline();
    if (this.anchors.timeline !== timeline || this.anchors.ref !== ref)
      this.anchors = { timeline, ref, list: ref ? syncAnchors(timeline, ref) : [{ t: 0, r: 0 }] };
    return this.anchors.list;
  }

  /** Where the recording should be (seconds) for the current song position. */
  private referenceTime(): number {
    return recordingAt(this.syncAnchors(), this.songSeconds()).time;
  }

  /** The recording's playback rate here: the speed setting, stretched between sync points. */
  private referenceRate(): number {
    return getState().play.speed * recordingAt(this.syncAnchors(), this.songSeconds()).slope;
  }

  /**
   * Ctrl+T while playing with the recording: a new bar starts in the recording now. The first
   * tap is the bar the recording is nearest to; each further tap is the next bar played.
   */
  tapBar() {
    const a = this.audio;
    if (!a || !this.referenceEnabled || !this.referenceStarted || a.paused) {
      setState({ status: 'Play the song with its recording, then press Ctrl+T at the start of each bar you hear.' });
      return;
    }
    const timeline = this.barTimeline();
    if (!timeline.length) return;
    const r = a.currentTime;
    let index: number;
    if (this.taps.length && !this.tapNearest) index = this.taps[this.taps.length - 1].index + 1;
    else {
      // The bar whose start, as the recording is lined up now, is nearest to the tap.
      const anchors = this.syncAnchors();
      const now = this.songSeconds();
      let best = 0;
      let bestDist = Infinity;
      timeline.forEach((b, i) => {
        if (Math.abs(b.start - now) > 10) return;
        const d = Math.abs(recordingAt(anchors, b.start).time - r);
        if (d < bestDist) {
          bestDist = d;
          best = i;
        }
      });
      index = best;
    }
    if (index >= timeline.length) return;
    this.tapNearest = false;
    this.taps.push({ index, r });
    setState({ status: `Bar ${timeline[index].bar + 1} starts at ${r.toFixed(2)} s in the recording (${this.taps.length} tapped; saved when playback stops)` });
  }

  private saveTaps() {
    const taps = this.taps;
    this.taps = [];
    const ref = getState().song.reference;
    if (!taps.length || !ref) return;
    const next = applyTaps(this.barTimeline(), ref, taps);
    edit('Sync recording to tapped bars', (song) => {
      if (!song.reference) return;
      song.reference.offsetMs = next.offsetMs;
      if (next.syncPoints.length) song.reference.syncPoints = next.syncPoints;
      else delete song.reference.syncPoints;
    });
    setState({ status: `Recording synced at ${taps.length} bar${taps.length > 1 ? 's' : ''}` });
  }

  private startReference() {
    const a = this.audio;
    if (!a || !this.referenceEnabled) return;
    // The recording waits until the song really moves: not during the count-in.
    this.referenceStarted = false;
    this.playStart = this.songSeconds();
    a.pause();
    a.currentTime = Math.max(0, this.referenceTime());
  }

  private stopReference() {
    this.referenceStarted = false;
    this.audio?.pause();
  }

  /** Keeps the recording on the song position; called with every position update. */
  private syncReference(seek: boolean) {
    const a = this.audio;
    if (!a || !this.referenceEnabled) return;
    const want = this.referenceTime();
    if (this.api.playerState !== alphaTab.synth.PlayerState.Playing) {
      if (seek) a.currentTime = Math.max(0, want);
      return;
    }
    if (!this.referenceStarted) {
      // The start position may arrive after the play event.
      if (seek) {
        this.playStart = this.songSeconds();
        a.currentTime = Math.max(0, want);
        return;
      }
      // Count-in, or the recording starts later than bar 1 (negative offset).
      if (this.songSeconds() === this.playStart || want < 0) return;
      this.referenceStarted = true;
      a.currentTime = want;
      a.playbackRate = this.referenceRate();
      void a.play().catch(() => undefined);
      return;
    }
    const drift = a.currentTime - want;
    if (seek || Math.abs(drift) > MAX_DRIFT_S) {
      a.currentTime = Math.max(0, want);
      a.playbackRate = this.referenceRate();
      if (a.paused) void a.play().catch(() => undefined);
      return;
    }
    // Small drift: play the recording slightly faster or slower until it catches up, which
    // is inaudible, instead of jumping.
    const nudge = Math.max(-0.03, Math.min(0.03, drift * 0.5));
    const rate = this.referenceRate() * (1 - nudge);
    if (Math.abs(a.playbackRate - rate) > 0.002) a.playbackRate = rate;
  }
}

/** Larger drift than this (seconds) is corrected with a jump. */
const MAX_DRIFT_S = 0.25;

function setPlay(p: Partial<ReturnType<typeof getState>['play']>) {
  setState({ play: { ...getState().play, ...p } });
}

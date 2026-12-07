import * as alphaTab from '@coderline/alphatab';
import { voiceFill } from '../model/durations';
import type { Song } from '../model/types';
import type { Cursor, ViewState } from '../editor/store';
import type { Range } from '../editor/selection';
import { toAlphaTab, type BeatRef, type ConvertedScore } from './toAlphaTab';
import { installMasterFx } from './masterFx';
import { installWorkerCapture } from './fx/bridge';
import { loadInitialSoundFont } from './soundFont';

type Bounds = { x: number; y: number; w: number; h: number };

interface BarGeom {
  /** Whole bar area (all staves of the track). */
  area: Bounds;
  /** The tab staff, when shown. */
  tab: Bounds | null;
  /** The standard notation staff, when shown. */
  score: Bounds | null;
  strings: number;
}

interface BeatGeom {
  x: number;
  w: number;
  /** Real (spacing-including) column. */
  rx: number;
  rw: number;
}

export interface HitResult {
  track: number;
  bar: number;
  voice: number;
  beat: number;
  string: number | null;
}

export interface RenderOptions {
  song: Song;
  view: ViewState;
  tracks: number[];
}

/** Every alphaTab object we ever created maps back to our model positions. */
const beatRefs = new WeakMap<alphaTab.model.Beat, BeatRef>();
const barRefs = new WeakMap<alphaTab.model.Bar, { track: number; bar: number }>();

/**
 * Owns the alphaTab instance: renders the song, keeps an index of where every bar and
 * beat is on screen, and draws the editing cursor and selection on an overlay.
 */
export class ScoreView {
  readonly api: alphaTab.AlphaTabApi;
  converted: ConvertedScore | null = null;
  private barIndex = new Map<string, BarGeom>();
  private beatIndex = new Map<string, BeatGeom>();
  private song: Song | null = null;
  private renderedTracks: number[] = [];
  private lastOptionsKey = '';
  private pending: RenderOptions | null = null;
  private frame = 0;
  private renderStart = 0;
  lastRenderMs = 0;
  onRendered: (() => void) | null = null;
  /** Called right after a new score (and its MIDI) has been handed to alphaTab. */
  onScoreLoaded: (() => void) | null = null;

  constructor(
    private readonly host: HTMLElement,
    private readonly overlay: HTMLElement,
    scrollElement: HTMLElement,
  ) {
    const base = document.baseURI;
    // Must run before alphaTab creates its AudioContext and synthesizer worker.
    installMasterFx();
    installWorkerCapture();
    this.api = new alphaTab.AlphaTabApi(host, {
      core: {
        fontDirectory: new URL('font/', base).href,
        useWorkers: false,
        enableLazyLoading: true,
        includeNoteBounds: true,
        logLevel: alphaTab.LogLevel.Warning,
      },
      display: {
        layoutMode: alphaTab.LayoutMode.Page,
        staveProfile: alphaTab.StaveProfile.Default,
        padding: [24, 24, 24, 24],
      },
      notation: {
        rhythmMode: alphaTab.TabRhythmMode.Hidden,
      },
      player: {
        enablePlayer: true,
        playerMode: alphaTab.PlayerMode.EnabledSynthesizer,
        // No soundFont URL: the bank is loaded below, so it can be corrected first (soundFont.ts).
        scrollElement,
        enableCursor: true,
        enableAnimatedBeatCursor: true,
        enableUserInteraction: false,
        scrollMode: alphaTab.ScrollMode.Continuous,
      },
    } as unknown as alphaTab.Settings);
    this.api.postRenderFinished.on(() => this.afterRender());
    this.api.error.on((e) => console.error('[alphaTab]', e));
    // Load the SoundFont once the synthesizer (worker and audio output) is up. Not on the api's
    // playerReady: that only fires after a SoundFont has been loaded.
    let soundFontRequested = false;
    const loadSoundFont = () => {
      if (soundFontRequested) return;
      soundFontRequested = true;
      void loadInitialSoundFont(this.api);
    };
    const synth = this.api.player;
    if (synth?.isReady) loadSoundFont();
    else synth?.ready.on(loadSoundFont);
    this.api.customScrollHandler = this.playbackOnlyScrolling();
  }

  /**
   * alphaTab scrolls to its playback position after every render, even when stopped. After an
   * edit that position is bar 1 (or where playback last stopped), so the page jumped away from
   * the cursor whenever the layout above it changed. Its scrolling now only runs during playback;
   * while editing, ScoreArea keeps the edit cursor in view.
   */
  private playbackOnlyScrolling(): alphaTab.IScrollHandler {
    const inner = () => (this.api as unknown as { _defaultScrollHandler?: alphaTab.IScrollHandler })._defaultScrollHandler;
    const playing = () => this.api.playerState === alphaTab.synth.PlayerState.Playing;
    let wasPlaying = false;
    return {
      forceScrollTo: (bounds) => {
        wasPlaying = playing();
        if (wasPlaying) inner()?.forceScrollTo(bounds);
      },
      onBeatCursorUpdating: (start, ...rest) => {
        const now = playing();
        // First update of a playback: go to the playing line even if alphaTab thinks it is already there.
        if (now && !wasPlaying) inner()?.forceScrollTo(start);
        else if (now) inner()?.onBeatCursorUpdating(start, ...rest);
        wasPlaying = now;
      },
      [Symbol.dispose]: () => undefined,
    };
  }

  /** True while a render is scheduled or running (the MIDI will be reloaded). */
  get busy(): boolean {
    return this.frame !== 0 || this.pending !== null;
  }

  destroy() {
    cancelAnimationFrame(this.frame);
    this.api.destroy();
  }

  /** Schedules a render of the song (at most one per animation frame). */
  render(opts: RenderOptions) {
    this.pending = opts;
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      const p = this.pending;
      this.pending = null;
      if (p) this.renderNow(p);
    });
  }

  private renderNow({ song, view, tracks }: RenderOptions) {
    const settings = this.api.settings;
    // Fingering shows next to the notes in standard notation; with tab only, above the staff
    // (alphaTab can show it there for single notes only).
    const tabOnly = tracks.every((t) => song.tracks[t]?.view === 'tab');
    const optionsKey = `${view.layout}|${view.zoom}|${tracks.join(',')}|${tabOnly}`;
    if (optionsKey !== this.lastOptionsKey) {
      settings.display.layoutMode = view.layout === 'horizontal' ? alphaTab.LayoutMode.Horizontal : alphaTab.LayoutMode.Page;
      settings.display.scale = view.zoom;
      settings.notation.fingeringMode = tabOnly ? alphaTab.FingeringMode.SingleNoteEffectBand : alphaTab.FingeringMode.ScoreDefault;
      this.api.updateSettings();
    }
    this.renderStart = performance.now();
    const converted = toAlphaTab(song, settings);
    converted.refOf.forEach((ref, beat) => beatRefs.set(beat, ref));
    converted.barsOf.forEach((bars, t) => bars.forEach((b, i) => barRefs.set(b, { track: t, bar: i })));
    this.converted = converted;
    this.song = song;
    this.renderedTracks = tracks;
    this.lastOptionsKey = optionsKey;
    this.api.renderScore(converted.score, tracks);
    this.onScoreLoaded?.();
  }

  private afterRender() {
    this.lastRenderMs = performance.now() - this.renderStart;
    this.buildIndex();
    if (this.printResolve) {
      const r = this.printResolve;
      this.printResolve = null;
      // Give the browser a moment to paint the SVG before printing.
      setTimeout(r, 300);
      return;
    }
    this.onRendered?.();
  }

  private printResolve: (() => void) | null = null;

  /** Renders every page at print size, without lazy loading. Resolves when painted. */
  renderForPrint(song: Song, tracks: number[], widthPx: number): Promise<void> {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.pending = null;
    const s = this.api.settings;
    s.core.enableLazyLoading = false;
    s.display.layoutMode = alphaTab.LayoutMode.Page;
    s.display.scale = 0.9;
    s.player.enableCursor = false;
    this.lastOptionsKey = 'print';
    this.overlay.innerHTML = '';
    this.host.style.width = `${widthPx}px`;
    this.api.updateSettings();
    return new Promise((resolve) => {
      this.printResolve = resolve;
      const converted = toAlphaTab(song, s);
      this.converted = converted;
      this.api.renderScore(converted.score, tracks);
    });
  }

  endPrint() {
    const s = this.api.settings;
    s.core.enableLazyLoading = true;
    s.player.enableCursor = true;
    this.host.style.width = '';
    this.lastOptionsKey = '';
  }

  private buildIndex() {
    this.barIndex.clear();
    this.beatIndex.clear();
    const lookup = this.api.boundsLookup;
    const song = this.song;
    if (!lookup || !song) return;
    for (const system of lookup.staffSystems) {
      for (const mbb of system.bars) {
        // Group the bar bounds per track bar: [score staff, tab staff] in vertical order.
        const groups = new Map<string, alphaTab.rendering.BarBounds[]>();
        for (const bb of mbb.bars) {
          const ref = barRefs.get(bb.bar);
          if (!ref) continue;
          const key = `${ref.track}:${ref.bar}`;
          let list = groups.get(key);
          if (!list) groups.set(key, (list = []));
          list.push(bb);
        }
        for (const [key, list] of groups) {
          list.sort((a, b) => a.visualBounds.y - b.visualBounds.y);
          const track = song.tracks[Number(key.split(':')[0])];
          if (!track) continue;
          const showsTab = track.kind !== 'drums' && track.view !== 'score';
          const showsScore = track.kind === 'drums' || track.view !== 'tab';
          const first = list[0].visualBounds;
          const last = list[list.length - 1].visualBounds;
          const area = { x: first.x, y: first.y, w: first.w, h: last.y + last.h - first.y };
          const tab = showsTab ? copyBounds(last) : null;
          const score = showsScore ? copyBounds(first) : null;
          this.barIndex.set(key, { area, tab, score, strings: track.tuning.length });

          // Beats: take the column from the bottom-most staff (tab when shown).
          for (const beat of list[list.length - 1].beats) {
            const ref = beatRefs.get(beat.beat);
            if (!ref) continue;
            const v = beat.visualBounds;
            const r = beat.realBounds;
            this.beatIndex.set(`${ref.track}:${ref.bar}:${ref.voice}:${ref.beat}`, { x: v.x, w: v.w, rx: r.x, rw: r.w });
          }
          // Voice 2 beats may only be on the score staff.
          if (list.length > 1)
            for (const beat of list[0].beats) {
              const ref = beatRefs.get(beat.beat);
              if (!ref) continue;
              const k = `${ref.track}:${ref.bar}:${ref.voice}:${ref.beat}`;
              if (this.beatIndex.has(k)) continue;
              const v = beat.visualBounds;
              const r = beat.realBounds;
              this.beatIndex.set(k, { x: v.x, w: v.w, rx: r.x, rw: r.w });
            }
        }
      }
    }
  }

  /** y of a tab string line inside a tab staff. */
  stringY(tab: Bounds, strings: number, s: number): number {
    if (strings <= 1) return tab.y + tab.h / 2;
    return tab.y + (tab.h * s) / (strings - 1);
  }

  /** Geometry of the cursor column for a position (handles the append slot and empty bars). */
  private columnFor(c: Cursor): { x: number; w: number; bar: BarGeom } | null {
    const bar = this.barIndex.get(`${c.track}:${c.bar}`);
    if (!bar || !this.song) return null;
    const beats = this.song.tracks[c.track].bars[c.bar].voices[c.voice]?.beats ?? [];
    if (beats.length === 0) {
      const ph = this.beatIndex.get(`${c.track}:${c.bar}:${c.voice}:-1`) ?? this.beatIndex.get(`${c.track}:${c.bar}:0:-1`);
      const x = ph ? ph.x : bar.area.x + 12;
      return { x, w: Math.max(14, ph?.w ?? 16), bar };
    }
    if (c.beat >= beats.length) {
      const last = this.beatIndex.get(`${c.track}:${c.bar}:${c.voice}:${beats.length - 1}`);
      const x = last ? last.rx + last.rw : bar.area.x + bar.area.w - 20;
      const end = bar.area.x + bar.area.w;
      return { x: Math.min(x, end - 14), w: 14, bar };
    }
    const g = this.beatIndex.get(`${c.track}:${c.bar}:${c.voice}:${c.beat}`);
    if (!g) return null;
    return { x: g.x - 3, w: Math.max(14, g.w + 6), bar };
  }

  /** Redraws cursor, selection and bar-fill markers. Returns the cursor rectangle. */
  drawOverlay(song: Song, cursor: Cursor, range: Range | null, showCursor: boolean): Bounds | null {
    const o = this.overlay;
    const parts: string[] = [];
    let cursorRect: Bounds | null = null;

    // Bar fill markers (current track only, voice 1).
    for (const t of this.renderedTracks) {
      const track = song.tracks[t];
      if (!track) continue;
      track.bars.forEach((bar, bi) => {
        const fill = voiceFill(bar.voices[0], song.masterBars[bi]);
        if (fill !== 'under' && fill !== 'over') return;
        const g = this.barIndex.get(`${t}:${bi}`);
        if (!g) return;
        const cls = fill === 'over' ? 'bar-over' : 'bar-under';
        parts.push(rect(cls, { x: g.area.x, y: g.area.y + g.area.h + 3, w: g.area.w, h: 3 }));
      });
    }

    // Selection.
    if (range) {
      for (let t = range.track0; t <= range.track1; t++) {
        const track = song.tracks[t];
        if (!track) continue;
        for (let b = range.start.bar; b <= range.end.bar; b++) {
          const g = this.barIndex.get(`${t}:${b}`);
          if (!g) continue;
          const beats = track.bars[b].voices[range.voice]?.beats ?? [];
          const from = b === range.start.bar ? range.start.beat : 0;
          const to = b === range.end.bar ? Math.min(range.end.beat, beats.length - 1) : beats.length - 1;
          if (beats.length === 0 || (from === 0 && to >= beats.length - 1)) {
            parts.push(rect('sel', { x: g.area.x, y: g.area.y - 4, w: g.area.w, h: g.area.h + 8 }));
            continue;
          }
          const a = this.beatIndex.get(`${t}:${b}:${range.voice}:${from}`);
          const z = this.beatIndex.get(`${t}:${b}:${range.voice}:${to}`);
          if (!a || !z) continue;
          parts.push(rect('sel', { x: a.rx, y: g.area.y - 4, w: z.rx + z.rw - a.rx, h: g.area.h + 8 }));
        }
      }
    }

    // Cursor.
    if (showCursor) {
      const col = this.columnFor(cursor);
      if (col) {
        const { bar } = col;
        parts.push(rect('cursor-col', { x: col.x, y: bar.area.y - 6, w: col.w, h: bar.area.h + 12 }));
        if (bar.tab) {
          const y = this.stringY(bar.tab, bar.strings, cursor.string);
          cursorRect = { x: col.x, y: y - 8, w: col.w, h: 16 };
          parts.push(rect('cursor-note', cursorRect));
        } else if (bar.score && song.tracks[cursor.track].kind === 'drums') {
          // Drum lane indicator: show lane label next to the column.
          cursorRect = { x: col.x, y: bar.area.y - 6, w: col.w, h: bar.area.h + 12 };
        } else cursorRect = { x: col.x, y: bar.area.y - 6, w: col.w, h: bar.area.h + 12 };
      }
    }
    o.innerHTML = parts.join('');
    return cursorRect;
  }

  /** Maps a point (relative to the score host) to a model position. */
  hitTest(x: number, y: number): HitResult | null {
    if (!this.song) return null;
    let best: { key: string; g: BarGeom } | null = null;
    for (const [key, g] of this.barIndex) {
      const a = g.area;
      if (x >= a.x && x <= a.x + a.w && y >= a.y - 12 && y <= a.y + a.h + 12) {
        best = { key, g };
        break;
      }
    }
    if (!best) return null;
    const [track, bar] = best.key.split(':').map(Number);
    const g = best.g;
    let string: number | null = null;
    if (g.tab && y >= g.tab.y - 10 && y <= g.tab.y + g.tab.h + 10 && g.strings > 1) {
      string = Math.round(((y - g.tab.y) / g.tab.h) * (g.strings - 1));
      string = Math.max(0, Math.min(g.strings - 1, string));
    }
    const voice = 0;
    const beats = this.song.tracks[track].bars[bar].voices[voice]?.beats ?? [];
    let beat = beats.length;
    for (let i = 0; i < beats.length; i++) {
      const bg = this.beatIndex.get(`${track}:${bar}:${voice}:${i}`);
      if (!bg) continue;
      if (x < bg.rx + bg.rw) {
        beat = i;
        break;
      }
    }
    return { track, bar, voice, beat, string };
  }

  /** alphaTab beat for a model position (for playback start). */
  atBeat(track: number, bar: number, voice: number, beat: number): alphaTab.model.Beat | null {
    const list = this.converted?.beatsOf[track]?.[bar]?.[voice];
    if (!list) return null;
    return list[Math.min(beat, list.length - 1)] ?? null;
  }

  barGeom(track: number, bar: number): BarGeom | undefined {
    return this.barIndex.get(`${track}:${bar}`);
  }
}

function copyBounds(b: { x: number; y: number; w: number; h: number }): Bounds {
  return { x: b.x, y: b.y, w: b.w, h: b.h };
}

function rect(cls: string, b: Bounds): string {
  return `<div class="${cls}" style="left:${b.x}px;top:${b.y}px;width:${b.w}px;height:${b.h}px"></div>`;
}

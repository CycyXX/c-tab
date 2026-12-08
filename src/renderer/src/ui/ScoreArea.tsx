import { useEffect, useRef } from 'react';
import { ScoreView } from '../engine/scoreView';
import { Player } from '../engine/player';
import { sendTrackEffects } from '../engine/fx/bridge';
import { runtime } from '../app/runtime';
import { getState, setState, useEditor, type Cursor, type EditorState, type ViewState } from '../editor/store';
import { selectionRange } from '../editor/selection';
import { pickNotesBetween, setCursor, togglePickedNote } from '../editor/commands';
import type { Song } from '../model/types';

/** Calls both handlers. */
function chain(a: (() => void) | null | undefined, b: () => void): () => void {
  return () => {
    a?.();
    b();
  };
}

function visibleTracks(s: EditorState): number[] {
  return s.view.multiTrack ? s.song.tracks.map((_, i) => i) : [s.cursor.track];
}

/** The view settings the score is rendered with (panels, page count and the like are not). */
function renderKey(v: ViewState): string {
  return `${v.layout}|${v.zoom}|${v.layout === 'page' ? v.notation : ''}`;
}

/** True when only mixer settings (volume, pan, mute, solo) changed: no re-render needed. */
function mixerOnlyChange(a: Song, b: Song): boolean {
  if (a.masterBars !== b.masterBars || a.meta !== b.meta || a.tempo !== b.tempo || a.tracks.length !== b.tracks.length) return false;
  return a.tracks.every((t, i) => {
    const u = b.tracks[i];
    return (
      t === u ||
      (t.bars === u.bars &&
        t.tuning === u.tuning &&
        t.name === u.name &&
        t.program === u.program &&
        t.view === u.view &&
        t.capo === u.capo &&
        t.color === u.color &&
        t.ringOut === u.ringOut &&
        t.kind === u.kind)
    );
  });
}

export function ScoreArea() {
  const scrollRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const paperRef = useRef<HTMLDivElement>(null);
  const sheetsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const scroll = scrollRef.current!;
    const view = new ScoreView({
      host: hostRef.current!,
      overlay: overlayRef.current!,
      scroll,
      paper: paperRef.current!,
      sheets: sheetsRef.current!,
    });
    const player = new Player(view);
    runtime.view = view;
    runtime.player = player;

    let followCursor = false;
    const drawOverlay = () => {
      const s = getState();
      const rect = view.drawOverlay(s.song, s.cursor, selectionRange(s), true, s.picked);
      if (rect && followCursor && !s.play.playing) {
        followCursor = false;
        const pad = 50;
        if (rect.y - pad < scroll.scrollTop) scroll.scrollTop = Math.max(0, rect.y - pad - 60);
        else if (rect.y + rect.h + pad > scroll.scrollTop + scroll.clientHeight)
          scroll.scrollTop = rect.y + rect.h + pad - scroll.clientHeight + 60;
        if (rect.x - pad < scroll.scrollLeft) scroll.scrollLeft = Math.max(0, rect.x - pad);
        else if (rect.x + rect.w + pad > scroll.scrollLeft + scroll.clientWidth)
          scroll.scrollLeft = rect.x + rect.w + pad - scroll.clientWidth + 100;
      }
    };
    view.onRendered = () => {
      drawOverlay();
      setState({ renderMs: Math.round(view.lastRenderMs) });
    };

    /** Track volumes the current MIDI was generated with (its channel volume events). */
    let midiVolumes: number[] = [];
    const render = (s: EditorState) => {
      // A new layout (all tracks, staff view, notation size…) moves the bars: once it is drawn,
      // bring the cursor back into view if it is no longer there.
      followCursor = true;
      midiVolumes = s.song.tracks.map((t) => t.volume);
      view.render({ song: s.song, view: s.view, tracks: visibleTracks(s) });
    };
    // The new MIDI carries the volumes itself: drop the live factors set by applyMixer,
    // except the focus-track lowering.
    view.onScoreLoaded = chain(view.onScoreLoaded, () => {
      const score = view.converted?.score;
      const s = getState();
      score?.tracks.forEach((at, i) => view.api.changeTrackVolume([at], focusFactor(s, i)));
    });
    render(getState());
    sendTrackEffects(getState().song.tracks);

    const unsub = useEditor.subscribe((s, prev) => {
      // Reverb and delay go straight to the synthesizer, without a re-render.
      if (s.song.tracks !== prev.song.tracks) sendTrackEffects(s.song.tracks);
      const tracksChanged = visibleTracks(s).join() !== visibleTracks(prev).join();
      const viewChanged = renderKey(s.view) !== renderKey(prev.view);
      if (s.song !== prev.song || viewChanged || tracksChanged) {
        if (s.song !== prev.song && !viewChanged && !tracksChanged && mixerOnlyChange(prev.song, s.song)) {
          applyMixer(s);
        } else render(s);
      } else if (s.play.focus !== prev.play.focus || (s.play.focus && s.cursor.track !== prev.cursor.track)) applyMixer(s);
      // Pages side by side: the sheets move, the score is not rendered again.
      if (s.view.pages !== prev.view.pages) view.setPages(s.view.pages);
      if (s.cursor !== prev.cursor || s.anchor !== prev.anchor || s.picked !== prev.picked) {
        followCursor = true;
        drawOverlay();
      }
    });

    function applyMixer(s: EditorState) {
      const song = s.song;
      const score = view.converted?.score;
      if (!score) return;
      // A track generated at volume 0 has no level to scale: generate the MIDI again.
      if (song.tracks.some((t, i) => !(midiVolumes[i] > 0) && t.volume > 0)) {
        render(getState());
        return;
      }
      song.tracks.forEach((t, i) => {
        const at = score.tracks[i];
        if (!at) return;
        // A factor on top of the volume already in the MIDI, so it is not applied twice.
        view.api.changeTrackVolume([at], (t.volume / midiVolumes[i]) * focusFactor(s, i));
        view.api.changeTrackMute([at], t.mute);
        view.api.changeTrackSolo([at], t.solo);
        at.playbackInfo.volume = Math.round(t.volume * 16);
        at.playbackInfo.balance = Math.round((t.pan + 1) * 8);
      });
    }

    return () => {
      unsub();
      player.destroy();
      view.destroy();
      runtime.view = null;
      runtime.player = null;
    };
  }, []);

  const pointFromEvent = (e: React.MouseEvent) => {
    const host = hostRef.current!.getBoundingClientRect();
    return { x: e.clientX - host.left, y: e.clientY - host.top };
  };

  const onMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    const view = runtime.view;
    if (!view) return;
    const { x, y } = pointFromEvent(e);
    const hit = view.hitTest(x, y);
    if (!hit) return;
    e.preventDefault();
    scrollRef.current?.focus();
    if ((e.ctrlKey || e.metaKey) && hit.string !== null) {
      pickWithMouse(view, { ...hit, string: hit.string, voice: getState().cursor.voice });
      return;
    }
    const patch = { track: hit.track, bar: hit.bar, voice: getState().cursor.voice, beat: hit.beat, ...(hit.string !== null ? { string: hit.string } : {}) };
    setCursor(patch, e.shiftKey);
    const anchor = e.shiftKey ? getState().anchor : null;
    const onMove = (ev: MouseEvent) => {
      const host = hostRef.current!.getBoundingClientRect();
      const h = view.hitTest(ev.clientX - host.left, ev.clientY - host.top);
      if (!h) return;
      const st = getState();
      if (h.bar === st.cursor.bar && h.beat === st.cursor.beat && h.track === st.cursor.track) return;
      setState({
        anchor: anchor ?? st.anchor ?? st.cursor,
        cursor: { ...st.cursor, track: h.track, bar: h.bar, beat: h.beat },
      });
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      // While playing, a click moves playback to the clicked (or first selected) bar.
      runtime.player?.jumpToCursorBar();
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  /**
   * Ctrl+click picks a tab note (or takes it out); Ctrl+drag picks every note in the rectangle
   * between where the drag started and the mouse.
   */
  const pickWithMouse = (view: ScoreView, start: Cursor) => {
    const base = getState().picked;
    let dragged = false;
    const onMove = (ev: MouseEvent) => {
      const host = hostRef.current!.getBoundingClientRect();
      const h = view.hitTest(ev.clientX - host.left, ev.clientY - host.top);
      if (!h || h.string === null || h.track !== start.track) return;
      if (!dragged && h.bar === start.bar && h.beat === start.beat && h.string === start.string) return;
      dragged = true;
      pickNotesBetween(start, { ...start, bar: h.bar, beat: h.beat, string: h.string }, base);
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      if (!dragged) togglePickedNote(start);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const onDoubleClick = (e: React.MouseEvent) => {
    const view = runtime.view;
    // Ctrl+clicks pick notes, quickly one after the other: no dialog.
    if (!view || e.ctrlKey || e.metaKey) return;
    const { x, y } = pointFromEvent(e);
    const hit = view.hitTest(x, y);
    // Anywhere in a bar, standard notation or tab: the bar properties (F6).
    if (hit) setState({ dialog: { type: 'bar' } });
  };

  return (
    <div className="score-scroll" ref={scrollRef} tabIndex={-1}>
      <div className="score-page" ref={paperRef} onMouseDown={onMouseDown} onDoubleClick={onDoubleClick}>
        <div className="sheets" ref={sheetsRef} />
        <div className="at-host" ref={hostRef} />
        <div className="overlay" ref={overlayRef} />
      </div>
    </div>
  );
}

/** Volume of the other tracks while one track has the focus (about -10 dB). */
const FOCUS_LEVEL = 0.3;

function focusFactor(s: EditorState, track: number): number {
  return s.play.focus && track !== s.cursor.track ? FOCUS_LEVEL : 1;
}

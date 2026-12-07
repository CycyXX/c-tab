import { runCommand } from '../app/registry';
import { moveTrack, selectTrack, setCursor, updateTrack } from '../editor/commands';
import { getState, setState, useEditor } from '../editor/store';
import { SIDEBAR_WIDTH } from '../../../shared/view';
import { PanelClose } from './PanelClose';
import { pitchName } from '../model/pitch';
import type { Track } from '../model/types';

export function tuningLabel(t: Track): string {
  if (t.kind === 'drums') return 'Drum kit';
  const notes = [...t.tuning].reverse().map((p) => pitchName(p, false)).join(' ');
  return `${t.tuning.length}-string · ${t.tuningName ?? 'Custom'} (${notes})${t.capo ? ` · Capo ${t.capo}` : ''}`;
}

function TrackRow({ track, index, current }: { track: Track; index: number; current: boolean }) {
  return (
    <div
      className={`track-row ${current ? 'current' : ''}`}
      onClick={() => selectTrack(index)}
      onDoubleClick={() => setState({ dialog: { type: 'track', track: index } })}
      title="Click to edit this track, double-click for properties and tuning"
    >
      <div className="track-color" style={{ background: track.color }} />
      <div className="track-main">
        <div className="track-name">
          <span>{track.name}</span>
          <span className="track-btns" onClick={(e) => e.stopPropagation()}>
            <button
              className={`ms ${track.mute ? 'on mute' : ''}`}
              title="Mute"
              onClick={() => updateTrack(index, { mute: !track.mute }, 'Mute')}
            >
              M
            </button>
            <button
              className={`ms ${track.solo ? 'on solo' : ''}`}
              title="Solo"
              onClick={() => updateTrack(index, { solo: !track.solo }, 'Solo')}
            >
              S
            </button>
          </span>
        </div>
        <div className="track-tuning">{tuningLabel(track)}</div>
        <div className="track-mixer" onClick={(e) => e.stopPropagation()}>
          <label title="Volume">
            Vol
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(track.volume * 100)}
              onChange={(e) => updateTrack(index, { volume: Number(e.target.value) / 100 }, 'Volume', `vol${index}`)}
            />
          </label>
          <label title="Pan">
            Pan
            <input
              type="range"
              min={-100}
              max={100}
              value={Math.round(track.pan * 100)}
              onChange={(e) => updateTrack(index, { pan: Number(e.target.value) / 100 }, 'Pan', `pan${index}`)}
              onDoubleClick={() => updateTrack(index, { pan: 0 }, 'Pan')}
            />
          </label>
        </div>
      </div>
      <div className="track-order" onClick={(e) => e.stopPropagation()}>
        <button title="Move up" onClick={() => moveTrack(index, -1)}>
          ▴
        </button>
        <button title="Move down" onClick={() => moveTrack(index, 1)}>
          ▾
        </button>
      </div>
    </div>
  );
}

/** The side bar's right edge: drag to change its width, double-click for the default width. */
function Sash() {
  const onMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const startX = e.clientX;
    const startW = getState().view.sidebarWidth;
    document.body.classList.add('resizing');
    const onMove = (ev: MouseEvent) => {
      const w = Math.round(Math.min(SIDEBAR_WIDTH.max, Math.max(SIDEBAR_WIDTH.min, startW + ev.clientX - startX)));
      if (w !== getState().view.sidebarWidth) setState({ view: { ...getState().view, sidebarWidth: w } });
    };
    const onUp = () => {
      document.body.classList.remove('resizing');
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };
  return (
    <div
      className="sash"
      title="Drag to resize, double-click for the default width"
      onMouseDown={onMouseDown}
      onDoubleClick={() => setState({ view: { ...getState().view, sidebarWidth: SIDEBAR_WIDTH.default } })}
    />
  );
}

export function Sidebar() {
  const panels = useEditor((s) => s.view.panels);
  const width = useEditor((s) => s.view.sidebarWidth);
  const tracks = useEditor((s) => s.song.tracks);
  const current = useEditor((s) => s.cursor.track);
  const masterBars = useEditor((s) => s.song.masterBars);
  const cursorBar = useEditor((s) => s.cursor.bar);
  const sections = masterBars.map((mb, i) => ({ name: mb.section, bar: i })).filter((x) => x.name);

  return (
    <aside className="sidebar" style={{ width }}>
      {panels.tracks && (
      <>
      <div className="panel-title">
        Tracks
        <span className="panel-btns">
          <button className="small" onClick={() => runCommand('view.mixer')} title="Mixer: all tracks side by side (Alt+X)">
            Mixer
          </button>
          <button className="small" onClick={() => runCommand('track.add')} title="Add track (Ctrl+Shift+Insert)">
            + Add
          </button>
          <PanelClose command="view.tracks" name="the tracks list" />
        </span>
      </div>
      <div className={`track-list ${panels.sections ? '' : 'alone'}`}>
        {tracks.map((t, i) => (
          <TrackRow key={t.id} track={t} index={i} current={i === current} />
        ))}
      </div>
      </>
      )}
      {panels.sections && (
      <>
      <div className="panel-title">
        Sections
        <span className="panel-btns">
          <button className="small" onClick={() => runCommand('bar.section')} title="Add a section marker at the cursor (Shift+M)">
            + Mark
          </button>
          <PanelClose command="view.sections" name="the sections list" />
        </span>
      </div>
      <div className="section-list">
        {sections.length === 0 && <div className="hint">Mark parts of the song (Intro, Verse, Chorus…) with Shift+M.</div>}
        {sections.map((s, i) => {
          const next = sections[i + 1]?.bar ?? masterBars.length;
          const active = cursorBar >= s.bar && cursorBar < next;
          return (
            <div
              key={s.bar}
              className={`section-row ${active ? 'current' : ''}`}
              onClick={() => setCursor({ bar: s.bar, beat: 0 })}
            >
              <span>{s.name}</span>
              <span className="bar-no">bar {s.bar + 1}</span>
            </div>
          );
        })}
      </div>
      </>
      )}
      <Sash />
    </aside>
  );
}

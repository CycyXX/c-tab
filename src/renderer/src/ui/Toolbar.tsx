import { runCommand } from '../app/registry';
import { shortcutFor } from '../app/keymap';
import { useEditor } from '../editor/store';
import type { Beat, DurationValue, Note } from '../model/types';
import { LayoutControls } from './LayoutControls';
import { NOTATION_STEPS } from '../../../shared/view';

function tip(label: string, command: string, arg?: unknown) {
  const k = shortcutFor(command, arg);
  return k ? `${label}  (${k})` : label;
}

interface BtnProps {
  label: React.ReactNode;
  title: string;
  command: string;
  arg?: unknown;
  active?: boolean;
  className?: string;
  disabled?: boolean;
}

function Btn({ label, title, command, arg, active, className, disabled }: BtnProps) {
  return (
    <button
      className={`tb ${active ? 'active' : ''} ${className ?? ''}`}
      title={tip(title, command, arg)}
      // The labels are symbols (♩, ⌒, ∿…): screen readers get the name instead.
      aria-label={title}
      aria-pressed={active === undefined ? undefined : active}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => runCommand(command, arg)}
    >
      {label}
    </button>
  );
}

const DURATION_GLYPHS: { d: DurationValue; glyph: string; name: string }[] = [
  { d: 1, glyph: '𝅝', name: 'Whole' },
  { d: 2, glyph: '𝅗𝅥', name: 'Half' },
  { d: 4, glyph: '♩', name: 'Quarter' },
  { d: 8, glyph: '♪', name: 'Eighth' },
  { d: 16, glyph: '𝅘𝅥𝅯', name: '16th' },
  { d: 32, glyph: '𝅘𝅥𝅰', name: '32nd' },
  { d: 64, glyph: '𝅘𝅥𝅱', name: '64th' },
];

function useCursorBeat(): Beat | undefined {
  return useEditor((s) => s.song.tracks[s.cursor.track]?.bars[s.cursor.bar]?.voices[s.cursor.voice]?.beats[s.cursor.beat]);
}

function useCursorNote(): Note | undefined {
  const beat = useCursorBeat();
  const string = useEditor((s) => s.cursor.string);
  return beat?.notes.find((n) => n.string === string);
}

function formatTime(t: number) {
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export function Toolbar() {
  const play = useEditor((s) => s.play);
  const view = useEditor((s) => s.view);
  const canUndo = useEditor((s) => s.undoStack.length > 0);
  const canRedo = useEditor((s) => s.redoStack.length > 0);
  const staffView = useEditor((s) => s.song.tracks.find((t) => t.kind !== 'drums')?.view ?? 'both');

  return (
    <div className="toolbar">
      <div className="group">
        <Btn label="New" title="New song" command="file.new" />
        <Btn label="Open" title="Open song" command="file.open" />
        <Btn label="Save" title="Save" command="file.save" />
      </div>
      <div className="group">
        <Btn label="↶" title="Undo" command="edit.undo" disabled={!canUndo} />
        <Btn label="↷" title="Redo" command="edit.redo" disabled={!canRedo} />
      </div>
      <div className="group transport">
        <Btn label="⏮" title="Go to start" command="nav.songStart" />
        <Btn
          label={play.playing ? '⏸' : '▶'}
          title={play.ready ? 'Play / pause' : 'Loading sounds…'}
          command="play.toggle"
          className="play"
        />
        <Btn label="▶|" title="Play from cursor" command="play.fromCursor" />
        <Btn label="⏹" title="Stop" command="play.stop" />
        <Btn label="⟲" title="Loop selection (or bar)" command="play.loop" active={play.loop} />
        <Btn label="Metro" title="Metronome (C)" command="play.metronome" active={play.metronome} className="text" />
        <Btn label="1-2-3" title="Count-in" command="play.countIn" active={play.countIn} className="text" />
        <Btn
          label={play.preview ? '🔉' : '🔇'}
          title={play.preview ? 'Notes play as you enter them. Click to turn off (Ctrl+Shift+H)' : 'Notes are silent while editing. Click to hear them (Ctrl+Shift+H)'}
          command="play.preview"
          active={play.preview}
        />
        <label className="speed" title="Playback speed (F8 slower / F9 faster)">
          <input
            type="range"
            min={25}
            max={200}
            step={5}
            value={Math.round(play.speed * 100)}
            onChange={(e) => runCommand('play.speed', Number(e.target.value) / 100)}
          />
          <span>{Math.round(play.speed * 100)}%</span>
        </label>
        <span className="time">
          {formatTime(play.time)} / {formatTime(play.endTime)}
        </span>
        <Btn label="Focus" title="Focus on the current track: the other tracks play quieter" command="play.focus" active={play.focus} className="text" />
        <Btn label="Trainer" title="Speed trainer: loop and get faster each pass" command="play.trainer" active={play.trainer.on} className="text" />
        <Btn label="🎧 Ref" title="Reference recording (compare with the real song)" command="play.reference" className="text" />
      </div>
      <div className="group">
        <select
          value={staffView}
          title="Staff view (Alt+1/2/3)"
          onChange={(e) => runCommand('view.staff', e.target.value)}
        >
          <option value="both">Tab + Notation</option>
          <option value="tab">Tab only</option>
          <option value="score">Notation only</option>
        </select>
        <select
          value={view.layout}
          title="Layout (Alt+4/5)"
          onChange={(e) => runCommand('view.layout', e.target.value)}
        >
          <option value="page">Page (A4)</option>
          <option value="horizontal">Horizontal</option>
        </select>
        {view.layout === 'page' && (
          <select value={view.pages} title="A4 sheets side by side" onChange={(e) => runCommand('view.pages', e.target.value)}>
            <option value="one">1 page</option>
            <option value="two">2 pages</option>
            <option value="fit">Fit pages</option>
          </select>
        )}
        {view.layout === 'page' && (
          <select
            value={NOTATION_STEPS.includes(view.notation) ? view.notation : ''}
            title="Notation size on the page: smaller notes fit more on a page (Alt+− / Alt+=)"
            onChange={(e) => runCommand('view.notation', Number(e.target.value))}
          >
            {!NOTATION_STEPS.includes(view.notation) && <option value="">Notes {Math.round(view.notation * 100)}%</option>}
            {NOTATION_STEPS.map((s) => (
              <option key={s} value={s}>
                Notes {Math.round(s * 100)}%
              </option>
            ))}
          </select>
        )}
        <Btn label="All tracks" title="Show all tracks" command="view.multiTrack" active={view.multiTrack} className="text" />
        <Btn label="−" title="Zoom out" command="view.zoomOut" />
        <span className="zoom" title="Zoom">
          {Math.round(view.zoom * 100)}%
        </span>
        <Btn label="+" title="Zoom in" command="view.zoomIn" />
      </div>
      <div className="group right">
        <Btn label="?" title="Keyboard shortcuts" command="help.shortcuts" />
      </div>
      <LayoutControls />
    </div>
  );
}

export function Palette() {
  const input = useEditor((s) => s.input);
  const beat = useCursorBeat();
  const note = useCursorNote();
  const dur = beat?.duration ?? input.duration;
  const dots = beat ? beat.dots ?? 0 : input.dots;
  const tuplet = beat ? beat.tuplet : input.tuplet;
  const isRest = !!beat && beat.notes.length === 0;
  const anyPm = !!beat?.notes.some((n) => n.palmMute);
  const anyLr = !!beat?.notes.some((n) => n.letRing);
  const lineBreak = useEditor((s) => !!s.song.masterBars[s.cursor.bar]?.lineBreak);
  const noBreak = useEditor((s) => !!s.song.masterBars[s.cursor.bar]?.noBreak);

  return (
    <div className="palette">
      <div className="group durations">
        {DURATION_GLYPHS.map((g, i) => (
          <Btn
            key={g.d}
            label={<span className="glyph">{g.glyph}</span>}
            title={g.name}
            command="note.duration"
            arg={i}
            active={dur === g.d}
          />
        ))}
        <Btn label="•" title="Dotted" command="note.dot" active={dots > 0} />
        <Btn label="³" title="Triplet" command="note.triplet" active={!!tuplet} />
        <Btn label="𝄽" title="Rest" command="note.rest" active={isRest} />
      </div>
      <div className="group effects">
        <Btn label="⌒" title="Tie" command="note.tie" active={!!note?.tie} />
        <Btn label="H/P" title="Hammer-on / pull-off" command="note.hammer" active={!!note?.hammer} className="text" />
        <Btn label="/" title="Slide" command="note.slide" active={!!note?.slideOut} />
        <Btn label="⤴" title="Bend" command="note.bend" active={!!note?.bend} />
        <Btn label="∿" title="Vibrato" command="note.vibrato" active={note?.vibrato === 'slight'} />
        <Btn label="≋" title="Wide vibrato" command="note.wideVibrato" active={note?.vibrato === 'wide'} />
        <Btn label="P.M." title="Palm mute" command="note.palmMute" active={anyPm} className="text" />
        <Btn label="L.R." title="Let ring" command="note.letRing" active={anyLr} className="text" />
        <Btn label="✕" title="Dead note" command="note.dead" active={!!note?.dead} />
        <Btn label="( )" title="Ghost note" command="note.ghost" active={!!note?.ghost} className="text" />
        <Btn label=">" title="Accent" command="note.accent" active={note?.accent === 'normal'} />
        <Btn label="^" title="Heavy accent" command="note.heavyAccent" active={note?.accent === 'heavy'} />
        <Btn label="·" title="Staccato" command="note.staccato" active={!!note?.staccato} />
        <Btn label="◇" title="Natural harmonic" command="note.harmonic" active={note?.harmonic === 'natural'} />
        <Btn label="A.H." title="Pinch harmonic" command="note.pinch" active={note?.harmonic === 'pinch'} className="text" />
        <Btn label="T" title="Tap" command="note.tap" active={!!note?.tap} />
        <Btn label="↓" title="Strum down" command="beat.strumDown" active={beat?.strum === 'down'} />
        <Btn label="↑" title="Strum up" command="beat.strumUp" active={beat?.strum === 'up'} />
        <Btn label="⫶" title="Tremolo picking" command="beat.tremolo" active={!!beat?.tremolo} />
      </div>
      <div className="group">
        <Btn label="Text" title="Text" command="beat.text" active={!!beat?.text} className="text" />
        <Btn label="Chord" title="Chord name" command="beat.chord" active={!!beat?.chord} className="text" />
        <Btn label="mf" title="Dynamics" command="beat.dynamics" active={!!beat?.dynamics} className="text dyn" />
      </div>
      <div className="group">
        <Btn label="Bar…" title="Bar properties: time, key, tempo, repeats, section" command="bar.properties" className="text" />
        <Btn label="𝄆" title="Repeat start" command="bar.repeatStart" />
        <Btn label="𝄇" title="Repeat end" command="bar.repeatEnd" />
        <Btn label="↵" title="Line break: this bar starts a new line (Enter)" command="bar.lineBreak" active={lineBreak} />
        <Btn label="⇥" title="Keep on line: this bar stays on the line of the bar before it; with bars selected, they stay on one line (Shift+Enter)" command="bar.noBreak" active={noBreak} />
        <Btn label="+Bar" title="Insert bar" command="bar.insert" className="text" />
        <Btn label="−Bar" title="Delete bar" command="bar.delete" className="text" />
      </div>
    </div>
  );
}

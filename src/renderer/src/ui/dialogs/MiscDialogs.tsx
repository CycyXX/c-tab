import { useEffect, useMemo, useState } from 'react';
import { clampTempo, clampTimeDen, clampTimeNum } from '../../model/limits';
import * as cmd from '../../editor/commands';
import { edit, getState, setState, useEditor } from '../../editor/store';
import {
  FIXED_COMMANDS,
  bindingId,
  bindingsFor,
  displayKeys,
  eventToKeys,
  findBinding,
  setKeymapOverrides,
  type KeymapOverrides,
} from '../../app/keymap';
import { paletteEntries, paletteId, type PaletteEntry } from '../../app/palette';
import { COMMANDS } from '../../app/registry';
import { fileNew, recover } from '../../app/files';
import { printScore } from '../../app/print';
import { runtime } from '../../app/runtime';
import { isHumanizeEnabled, setHumanize } from '../../engine/humanize';
import { loadBuiltInSoundFont, loadSoundFontBytes } from '../../engine/soundFont';
import type { NewTrackOptions } from '../../model/factory';
import type { Bend, BendKind, Dynamic, MasterBar, SongMeta } from '../../model/types';
import { SWINGS } from '../../model/swing';
import { Dialog, Field, closeDialog } from './Dialog';

// ------------------------------------------------------------------------------ New song

const TEMPLATES: { name: string; tracks: NewTrackOptions[] }[] = [
  { name: 'Guitar (6-string)', tracks: [{ kind: 'guitar', strings: 6 }] },
  { name: 'Guitar (7-string)', tracks: [{ kind: 'guitar', strings: 7 }] },
  { name: 'Guitar (8-string)', tracks: [{ kind: 'guitar', strings: 8 }] },
  { name: 'Bass (4-string)', tracks: [{ kind: 'bass', strings: 4 }] },
  { name: 'Bass (5-string)', tracks: [{ kind: 'bass', strings: 5 }] },
  { name: 'Guitar + Bass', tracks: [{ kind: 'guitar', strings: 6 }, { kind: 'bass', strings: 4 }] },
  {
    name: 'Band: 2 Guitars + Bass + Drums',
    tracks: [
      { kind: 'guitar', strings: 6, name: 'Guitar 1' },
      { kind: 'guitar', strings: 6, name: 'Guitar 2' },
      { kind: 'bass', strings: 4 },
      { kind: 'drums' },
    ],
  },
  {
    name: 'Metal: 2× 7-string + 5-string Bass + Drums',
    tracks: [
      { kind: 'guitar', strings: 7, name: 'Guitar 1' },
      { kind: 'guitar', strings: 7, name: 'Guitar 2' },
      { kind: 'bass', strings: 5 },
      { kind: 'drums' },
    ],
  },
];

export function NewSongDialog() {
  const [template, setTemplate] = useState(0);
  const [title, setTitle] = useState('');
  const [artist, setArtist] = useState('');
  const [tempo, setTempo] = useState(120);
  const [num, setNum] = useState(4);
  const [den, setDen] = useState(4);
  return (
    <Dialog
      title="New Song"
      okLabel="Create"
      onOk={() => {
        if (!fileNew(TEMPLATES[template].tracks)) return;
        edit('Song setup', (song) => {
          song.meta.title = title.trim() || 'Untitled';
          song.meta.artist = artist.trim();
          song.tempo = clampTempo(tempo);
          for (const mb of song.masterBars) {
            mb.num = clampTimeNum(num);
            mb.den = clampTimeDen(den);
          }
        });
        // Creating a song is not an undoable edit.
        setState({ undoStack: [], savedChangeId: 0 });
      }}
    >
      <div className="template-list">
        {TEMPLATES.map((t, i) => (
          <button key={t.name} className={`template ${i === template ? 'active' : ''}`} onClick={() => setTemplate(i)}>
            {t.name}
          </button>
        ))}
      </div>
      <div className="form-grid">
        <Field label="Title">
          <input value={title} placeholder="Untitled" onChange={(e) => setTitle(e.target.value)} data-autofocus />
        </Field>
        <Field label="Artist">
          <input value={artist} onChange={(e) => setArtist(e.target.value)} />
        </Field>
        <Field label="Tempo">
          <span className="inline">
            <input type="number" min={20} max={400} value={tempo} onChange={(e) => setTempo(Number(e.target.value))} /> BPM
          </span>
        </Field>
        <Field label="Time signature">
          <span className="inline">
            <input type="number" min={1} max={32} value={num} onChange={(e) => setNum(Number(e.target.value))} /> /
            <select value={den} onChange={(e) => setDen(Number(e.target.value))}>
              {[2, 4, 8, 16].map((d) => (
                <option key={d}>{d}</option>
              ))}
            </select>
          </span>
        </Field>
      </div>
      <p className="hint">You can add tracks and change tunings later (Track menu, F7).</p>
    </Dialog>
  );
}

// ------------------------------------------------------------------------------ Song properties

const META_FIELDS: [keyof SongMeta, string][] = [
  ['title', 'Title'],
  ['subtitle', 'Subtitle'],
  ['artist', 'Artist'],
  ['album', 'Album'],
  ['music', 'Music by'],
  ['words', 'Words by'],
  ['tabber', 'Tab by'],
  ['copyright', 'Copyright'],
];

export function SongDialog() {
  const song = getState().song;
  const [meta, setMeta] = useState<SongMeta>({ ...song.meta });
  const [tempo, setTempo] = useState(song.tempo);
  const [swing, setSwing] = useState<MasterBar['tripletFeel'] | ''>(song.masterBars[0].tripletFeel ?? '');
  return (
    <Dialog title="Song Properties" onOk={() => cmd.updateMeta(meta, tempo, swing)} wide>
      <div className="form-grid">
        {META_FIELDS.map(([k, label], i) => (
          <Field key={k} label={label}>
            <input value={meta[k]} onChange={(e) => setMeta({ ...meta, [k]: e.target.value })} data-autofocus={i === 0 || undefined} />
          </Field>
        ))}
        <Field label="Tempo">
          <span className="inline">
            <input type="number" min={20} max={400} value={tempo} onChange={(e) => setTempo(Number(e.target.value))} /> BPM
          </span>
        </Field>
        <Field label="Swing">
          <select value={swing} onChange={(e) => setSwing(e.target.value as MasterBar['tripletFeel'])}>
            <option value="">Straight</option>
            {SWINGS.map((w) => (
              <option key={w.id} value={w.id}>
                {w.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Notes">
          <textarea rows={3} value={meta.notes} onChange={(e) => setMeta({ ...meta, notes: e.target.value })} />
        </Field>
      </div>
    </Dialog>
  );
}

// ------------------------------------------------------------------------------ Bend

const BEND_PRESETS: { name: string; kind: BendKind; points: (v: number) => Bend['points'] }[] = [
  { name: 'Bend', kind: 'bend', points: (v) => [{ offset: 0, value: 0 }, { offset: 30, value: v }, { offset: 60, value: v }] },
  {
    name: 'Bend & release',
    kind: 'bendRelease',
    points: (v) => [{ offset: 0, value: 0 }, { offset: 20, value: v }, { offset: 40, value: v }, { offset: 60, value: 0 }],
  },
  { name: 'Pre-bend', kind: 'prebend', points: (v) => [{ offset: 0, value: v }, { offset: 60, value: v }] },
  {
    name: 'Pre-bend & release',
    kind: 'prebendRelease',
    points: (v) => [{ offset: 0, value: v }, { offset: 30, value: v }, { offset: 60, value: 0 }],
  },
  { name: 'Release', kind: 'release', points: (v) => [{ offset: 0, value: v }, { offset: 30, value: 0 }, { offset: 60, value: 0 }] },
  { name: 'Hold', kind: 'hold', points: (v) => [{ offset: 0, value: v }, { offset: 60, value: v }] },
];

const BEND_AMOUNTS = [
  { v: 1, name: '¼ (quarter tone)' },
  { v: 2, name: '½ (half step)' },
  { v: 4, name: 'Full (whole step)' },
  { v: 6, name: '1½ steps' },
  { v: 8, name: '2 steps' },
];

export function BendDialog() {
  const st = getState();
  const note = st.song.tracks[st.cursor.track].bars[st.cursor.bar].voices[st.cursor.voice]?.beats[st.cursor.beat]?.notes.find(
    (n) => n.string === st.cursor.string,
  );
  const existingMax = note?.bend ? Math.max(...note.bend.points.map((p) => p.value)) : 4;
  const [preset, setPreset] = useState(Math.max(0, BEND_PRESETS.findIndex((p) => p.kind === note?.bend?.kind)));
  const [amount, setAmount] = useState(existingMax || 4);
  if (!note && !st.anchor) {
    return (
      <Dialog title="Bend">
        <p>Put the cursor on a note first.</p>
      </Dialog>
    );
  }
  const p = BEND_PRESETS[preset];
  const points = p.points(amount);
  return (
    <Dialog
      title="Bend"
      onOk={() => cmd.setBend({ kind: p.kind, points })}
      footer={
        <button
          onClick={() => {
            cmd.setBend(undefined);
            closeDialog();
          }}
        >
          Remove bend
        </button>
      }
    >
      <div className="template-list">
        {BEND_PRESETS.map((b, i) => (
          <button key={b.name} className={`template ${i === preset ? 'active' : ''}`} onClick={() => setPreset(i)}>
            {b.name}
          </button>
        ))}
      </div>
      <Field label="Amount">
        <select value={amount} onChange={(e) => setAmount(Number(e.target.value))}>
          {BEND_AMOUNTS.map((a) => (
            <option key={a.v} value={a.v}>
              {a.name}
            </option>
          ))}
        </select>
      </Field>
      <svg className="bend-preview" viewBox="-4 -4 128 64">
        {[0, 1, 2, 3].map((i) => (
          <line key={i} x1={0} x2={120} y1={56 - i * 14} y2={56 - i * 14} className="grid" />
        ))}
        <polyline points={points.map((q) => `${q.offset * 2},${56 - q.value * 7}`).join(' ')} />
      </svg>
    </Dialog>
  );
}

// ------------------------------------------------------------------------------ Text / section

export function TextDialog({ field }: { field: 'text' | 'section' }) {
  const st = getState();
  const beat = st.song.tracks[st.cursor.track].bars[st.cursor.bar].voices[st.cursor.voice]?.beats[st.cursor.beat];
  const initial =
    field === 'section' ? (st.song.masterBars[st.cursor.bar].section ?? '') : (beat?.text ?? '');
  const [value, setValue] = useState(initial);
  const title = field === 'section' ? `Section marker at bar ${st.cursor.bar + 1}` : 'Text';
  if (field !== 'section' && !beat && !st.anchor) {
    return (
      <Dialog title={title}>
        <p>Put the cursor on a beat first.</p>
      </Dialog>
    );
  }
  return (
    <Dialog
      title={title}
      onOk={() => {
        if (field === 'section') cmd.setSection(value);
        else cmd.setBeatText(value);
      }}
    >
      <input
        className="wide-input"
        value={value}
        list={field === 'section' ? 'section-suggest' : undefined}
        placeholder={field === 'section' ? 'e.g. Chorus' : ''}
        onChange={(e) => setValue(e.target.value)}
      />
      {field === 'section' && (
        <datalist id="section-suggest">
          {['Intro', 'Verse', 'Pre-Chorus', 'Chorus', 'Bridge', 'Solo', 'Breakdown', 'Outro'].map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
      )}
      <p className="hint">Leave empty to remove.</p>
    </Dialog>
  );
}

// ------------------------------------------------------------------------------ Dynamics / tuplets

const DYNAMICS: Dynamic[] = ['ppp', 'pp', 'p', 'mp', 'mf', 'f', 'ff', 'fff'];

export function DynamicsDialog() {
  return (
    <Dialog title="Dynamics">
      <div className="template-list">
        {DYNAMICS.map((d) => (
          <button
            key={d}
            className="template dyn"
            onClick={() => {
              cmd.setDynamics(d);
              closeDialog();
            }}
          >
            {d}
          </button>
        ))}
        <button
          className="template"
          onClick={() => {
            cmd.setDynamics(undefined);
            closeDialog();
          }}
        >
          none
        </button>
      </div>
      <p className="hint">Dynamics affect playback volume from this beat on.</p>
    </Dialog>
  );
}

const TUPLETS: { t: [number, number] | undefined; name: string }[] = [
  { t: undefined, name: 'None' },
  { t: [3, 2], name: 'Triplet (3:2)' },
  { t: [5, 4], name: 'Quintuplet (5:4)' },
  { t: [6, 4], name: 'Sextuplet (6:4)' },
  { t: [7, 4], name: 'Septuplet (7:4)' },
  { t: [9, 8], name: 'Nonuplet (9:8)' },
  { t: [2, 3], name: 'Duplet (2:3)' },
];

export function TupletDialog() {
  return (
    <Dialog title="Tuplet">
      <div className="template-list">
        {TUPLETS.map((x) => (
          <button
            key={x.name}
            className="template"
            onClick={() => {
              cmd.setTuplet(x.t);
              closeDialog();
            }}
          >
            {x.name}
          </button>
        ))}
      </div>
    </Dialog>
  );
}

// ------------------------------------------------------------------------------ Shortcuts

export function ShortcutsDialog() {
  const [overrides, setOverrides] = useState<KeymapOverrides>({});
  const [recording, setRecording] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const entries = useMemo(() => {
    const list = paletteEntries();
    list.push({ command: 'edit.escape', label: COMMANDS['edit.escape'].label, group: COMMANDS['edit.escape'].group, keys: [] });
    return list;
  }, []);

  useEffect(() => {
    void window.ctab.getSettings().then((s) => {
      const k = s.keymap;
      if (k && typeof k === 'object') setOverrides(k as KeymapOverrides);
    });
  }, []);

  const apply = (next: KeymapOverrides) => {
    setKeymapOverrides(next);
    setOverrides(next);
    void saveSetting('keymap', next);
  };

  const record = (id: string, e: React.KeyboardEvent) => {
    if (e.key === 'Tab') return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === 'Escape') {
      setRecording(null);
      return;
    }
    const label = entries.find((x) => paletteId(x) === id)?.label ?? '';
    if (e.key === 'Backspace' || e.key === 'Delete') {
      apply({ ...overrides, [id]: [] });
      setNote(`“${label}” has no shortcut now.`);
      setRecording(null);
      return;
    }
    const keys = eventToKeys(e.nativeEvent);
    if (!keys) return; // only a modifier so far
    const next: KeymapOverrides = { ...overrides, [id]: [keys] };
    const other = findBinding(keys);
    let msg = `${keys} now runs “${label}”.`;
    if (other && bindingId(other.command, other.arg) !== id) {
      if (FIXED_COMMANDS.has(other.command)) {
        setNote(`${keys} enters frets and cannot be changed.`);
        return;
      }
      const otherId = bindingId(other.command, other.arg);
      next[otherId] = bindingsFor(other.command, other.arg).filter((k) => k !== keys);
      msg += ` It no longer runs “${entries.find((x) => paletteId(x) === otherId)?.label ?? COMMANDS[other.command]?.label}”.`;
    }
    apply(next);
    setNote(msg);
    setRecording(null);
  };

  const groups = new Map<string, PaletteEntry[]>();
  for (const e of entries) groups.set(e.group, [...(groups.get(e.group) ?? []), e]);
  const changed = Object.keys(overrides).length > 0;

  return (
    <Dialog
      title="Keyboard Shortcuts"
      wide
      footer={
        <button disabled={!changed} onClick={() => apply({})} title="Use the original shortcuts again">
          Reset all
        </button>
      }
    >
      <p className="hint">
        Click Change, then press the new keys (Backspace: no shortcut, Escape: keep). Fret digits 0–9 are fixed. {note}
      </p>
      <div className="shortcuts">
        <div className="shortcut-group">
          <h4>Notes</h4>
          <div className="shortcut">
            <span>Enter fret (two digits quickly for 10+)</span>
            <span className="keys">
              <kbd>0–9</kbd>
            </span>
          </div>
        </div>
        {[...groups].map(([group, list]) => (
          <div key={group} className="shortcut-group">
            <h4>{group}</h4>
            {list.map((e) => {
              const id = paletteId(e);
              const keys = bindingsFor(e.command, e.arg);
              const rec = recording === id;
              return (
                <div key={id} className={`shortcut ${rec ? 'recording' : ''}`}>
                  <span>{e.label}</span>
                  <span className="keys">
                    {rec ? <kbd>press keys…</kbd> : keys.map((k) => <kbd key={k}>{displayKeys(k)}</kbd>)}
                    <button
                      className="shortcut-change"
                      aria-label={`Change the shortcut of ${e.label}`}
                      onClick={() => setRecording(rec ? null : id)}
                      onKeyDown={(ev) => rec && record(id, ev)}
                      onBlur={() => rec && setRecording(null)}
                    >
                      {rec ? 'Cancel' : 'Change'}
                    </button>
                  </span>
                </div>
              );
            })}
          </div>
        ))}
      </div>
      <p className="hint">
        Mouse: click a string in the tab to place the cursor; drag or Shift+click to select; double-click above the staff for bar
        properties. Click the fretboard to enter notes. The menus show the original shortcuts.
      </p>
    </Dialog>
  );
}

// ------------------------------------------------------------------------------ Reference audio

export function ReferenceDialog() {
  const ref = useEditor((s) => s.song.reference);
  const [offset, setOffset] = useState(ref?.offsetMs ?? 0);
  const [mix, setMix] = useState(50);
  const [volume, setVolume] = useState(Math.round((ref?.volume ?? 1) * 100));

  const choose = async () => {
    const f = await window.ctab.openFile('audio');
    if (!f) return;
    edit('Reference audio', (song) => {
      song.reference = { path: f.path, offsetMs: offset, volume: volume / 100 };
    });
    await loadReference(f.path, f.data);
  };

  const apply = () => {
    if (!getState().song.reference) return;
    edit('Reference audio settings', (song) => {
      if (song.reference) {
        song.reference.offsetMs = offset;
        song.reference.volume = volume / 100;
      }
    });
    runtime.player?.setMix(mix / 100);
  };

  return (
    <Dialog
      title="Reference Recording"
      onOk={apply}
      footer={
        ref && (
          <button
            onClick={() => {
              edit('Remove reference audio', (song) => {
                delete song.reference;
              });
              runtime.player?.setReference(null);
              closeDialog();
            }}
          >
            Remove
          </button>
        )
      }
      wide
    >
      <p className="hint">
        Load a recording of the song (mp3, wav, flac…) to play it together with the tab and compare. Use the balance to hear the
        recording, the tab, or both.
      </p>
      <Field label="Recording">
        <span className="inline">
          <span className="path">{ref?.path ?? 'none'}</span>
          <button onClick={choose}>Choose file…</button>
        </span>
      </Field>
      <Field label="Bar 1 starts at" hint="Position in the recording, in milliseconds, where the first bar begins.">
        <span className="inline">
          <input type="number" step={10} value={offset} onChange={(e) => setOffset(Number(e.target.value))} /> ms
          <button onClick={() => setOffset(offset - 50)}>−50</button>
          <button onClick={() => setOffset(offset + 50)}>+50</button>
        </span>
      </Field>
      <Field
        label="Tempo changes"
        hint="If the recording speeds up or slows down: play the song with the recording and press Ctrl+T each time you hear a new bar start (from any bar on). The taps are saved when playback stops; tap again over a part to correct it."
      >
        <span className="inline">
          {ref?.syncPoints?.length
            ? `${ref.syncPoints.length} bar${ref.syncPoints.length > 1 ? 's' : ''} synced (bars ${ref.syncPoints[0].bar + 1}–${ref.syncPoints[ref.syncPoints.length - 1].bar + 1})`
            : 'none: the recording follows the tab tempo'}
          {!!ref?.syncPoints?.length && (
            <button
              onClick={() =>
                edit('Clear recording sync', (song) => {
                  if (song.reference) delete song.reference.syncPoints;
                })
              }
            >
              Clear
            </button>
          )}
        </span>
      </Field>
      <Field label="Balance">
        <span className="inline">
          Tab
          <input type="range" min={0} max={100} value={mix} onChange={(e) => {
            setMix(Number(e.target.value));
            runtime.player?.setMix(Number(e.target.value) / 100);
          }} />
          Recording
        </span>
      </Field>
      <Field label="Recording volume">
        <input type="range" min={0} max={100} value={volume} onChange={(e) => setVolume(Number(e.target.value))} />
      </Field>
    </Dialog>
  );
}

export async function loadReference(path: string, data?: Uint8Array) {
  let bytes = data;
  if (!bytes) {
    let f = await window.ctab.readFile(path);
    // The song and its recording were moved or copied together: look next to the song.
    const songPath = getState().filePath;
    if (!f && songPath) {
      const name = path.split(/[\\/]/).pop() ?? '';
      const sibling = songPath.replace(/[^\\/]*$/, '') + name;
      if (name && sibling !== path) f = await window.ctab.readFile(sibling);
    }
    if (!f) {
      setState({ status: `Reference recording not found or not allowed: ${path}` });
      return;
    }
    bytes = f.data;
  }
  const url = URL.createObjectURL(new Blob([bytes as BlobPart]));
  runtime.player?.setReference(url);
}

// ------------------------------------------------------------------------------ Print

export function PrintDialog() {
  const multi = useEditor((s) => s.song.tracks.length > 1);
  const [allTracks, setAllTracks] = useState(false);
  const [landscape, setLandscape] = useState(false);
  const [pageSize, setPageSize] = useState<'A4' | 'Letter'>('A4');
  const [greyscale, setGreyscale] = useState(true);
  const go = (target: 'pdf' | 'printer') => {
    closeDialog();
    setTimeout(() => void printScore(target, { allTracks, landscape, pageSize, greyscale }), 50);
  };
  return (
    <Dialog
      title="Print / Export PDF"
      footer={
        <>
          <button className="primary" onClick={() => go('pdf')}>
            Export PDF…
          </button>
          <button onClick={() => go('printer')}>Print…</button>
        </>
      }
    >
      {multi && (
        <Field label="Tracks">
          <select value={allTracks ? 'all' : 'current'} onChange={(e) => setAllTracks(e.target.value === 'all')}>
            <option value="current">Current track</option>
            <option value="all">All tracks (score)</option>
          </select>
        </Field>
      )}
      <Field label="Page">
        <span className="inline">
          <select value={pageSize} onChange={(e) => setPageSize(e.target.value as 'A4')}>
            <option>A4</option>
            <option>Letter</option>
          </select>
          <label className="check">
            <input type="checkbox" checked={landscape} onChange={(e) => setLandscape(e.target.checked)} /> landscape
          </label>
        </span>
      </Field>
      <Field label="Color">
        <label className="check">
          <input type="checkbox" checked={greyscale} onChange={(e) => setGreyscale(e.target.checked)} /> greyscale
        </label>
      </Field>
      <p className="hint">Tab / notation follow the current staff view (View menu).</p>
    </Dialog>
  );
}

// ------------------------------------------------------------------------------ Recovery / preferences

export function RecoverDialog({ json }: { json: string }) {
  return (
    <Dialog
      title="Recover Unsaved Work"
      okLabel="Recover"
      onOk={() => recover(json)}
      footer={
        <button
          onClick={() => {
            void window.ctab.writeAutosave(null);
            closeDialog();
          }}
        >
          Discard
        </button>
      }
    >
      <p>C-Tab was closed with unsaved changes. Do you want to recover them?</p>
    </Dialog>
  );
}

export async function saveSetting(key: string, value: unknown) {
  const settings = await window.ctab.getSettings();
  await window.ctab.setSettings({ ...settings, [key]: value });
}

export function PreferencesDialog() {
  const [msg, setMsg] = useState('');
  const [humanize, setHumanizeState] = useState(isHumanizeEnabled());
  const loadSf = async () => {
    const f = await window.ctab.openFile('soundfont');
    if (!f) return;
    if (runtime.view) loadSoundFontBytes(runtime.view.api, f.data);
    await saveSetting('soundFont', f.path);
    setMsg(`Loaded ${f.name}. It will be used from now on.`);
  };
  const resetSf = async () => {
    const settings = await window.ctab.getSettings();
    delete settings.soundFont;
    await window.ctab.setSettings(settings);
    if (runtime.view) await loadBuiltInSoundFont(runtime.view.api);
    setMsg('Using the built-in sound bank.');
  };
  const changeHumanize = (on: boolean) => {
    setHumanizeState(on);
    setHumanize(on);
    void saveSetting('humanize', on);
    // Regenerate the playback MIDI now, unless that would interrupt playback.
    const view = runtime.view;
    if (view?.api.score && !getState().play.playing) view.api.loadMidiForScore();
  };
  return (
    <Dialog title="Preferences">
      <Field label="Sound bank" hint="Built in: MuseScore General. Any General MIDI SoundFont (.sf2 / .sf3) can be loaded instead.">
        <span className="inline">
          <button onClick={loadSf}>Load SoundFont…</button>
          <button onClick={resetSf}>Use built-in</button>
        </span>
      </Field>
      {msg && <p className="hint">{msg}</p>}
      <Field label="Playback" hint="Reverb and delay are set per track: double-click a track (F7).">
        <label className="check">
          <input type="checkbox" checked={humanize} onChange={(e) => changeHumanize(e.target.checked)} /> humanize: vary timing and
          loudness slightly, strum chords
        </label>
      </Field>
    </Dialog>
  );
}

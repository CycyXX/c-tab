import { barStatus } from '../editor/commands';
import { useEditor } from '../editor/store';
import { DURATION_NAMES } from '../model/durations';
import { drumLaneName } from '../model/instruments';
import { pitchName } from '../model/pitch';

export function StatusBar() {
  const s = useEditor((st) => st);
  const { song, cursor, input } = s;
  const track = song.tracks[cursor.track];
  const mb = song.masterBars[cursor.bar];
  const beats = track.bars[cursor.bar].voices[cursor.voice]?.beats ?? [];
  const beat = beats[cursor.beat];
  const note = beat?.notes.find((n) => n.string === cursor.string);
  // Effective tempo at the cursor.
  let tempo = song.tempo;
  for (let i = 0; i <= cursor.bar; i++) if (song.masterBars[i].tempo) tempo = song.masterBars[i].tempo!;
  const stringInfo =
    track.kind === 'drums'
      ? drumLaneName(track.tuning[cursor.string])
      : `String ${cursor.string + 1} (${pitchName(track.tuning[cursor.string], false)})${note ? ` · ${pitchName(track.tuning[cursor.string] + note.fret + track.capo)}` : ''}`;
  const fill = barStatus(song, cursor);
  const dur = beat ? beat.duration : input.duration;

  return (
    <div className="statusbar">
      <span>
        Bar {cursor.bar + 1}/{song.masterBars.length}
      </span>
      <span>
        Beat {beat ? cursor.beat + 1 : '–'}/{beats.length}
      </span>
      <span>{stringInfo}</span>
      <span>
        {mb.num}/{mb.den}
      </span>
      <span>♩ = {tempo}</span>
      <span>
        {DURATION_NAMES[dur]}
        {(beat?.dots ?? input.dots) ? ' dotted' : ''}
        {(beat?.tuplet ?? input.tuplet) ? ' triplet' : ''}
      </span>
      {cursor.voice > 0 && <span className="warn">Voice 2</span>}
      {fill && <span className={fill === 'Bar too long' ? 'error' : 'warn'}>{fill}</span>}
      {s.anchor && <span className="sel">Selection</span>}
      <span className="msg">{s.status}</span>
      <span className="perf" title="Time of the last score render">
        {s.renderMs ? `${s.renderMs} ms` : ''}
      </span>
    </div>
  );
}

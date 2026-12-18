import { model, type Settings } from '@coderline/alphatab';
import type { Beat, Direction, Dynamic, Note, Rasgueado, RightFinger, Song, Track } from '../model/types';
import { lyricsByBeat } from '../model/lyrics';
import { hairpinLevels, tempoRamps } from '../model/expression';
import { isTieContinuation } from './swell';
// Plays slides into a note like a grace note, landing on the beat.
import './slideIn';
// Swing: every off-beat note is played late, not only a pair on the beat.
import './swing';
// Bars that stay on the line of the bar before them.
import { setNoBreaks } from './noBreak';

/** Identifies a beat in our model. beat === -1 marks the placeholder of an empty voice. */
export interface BeatRef {
  track: number;
  bar: number;
  voice: number;
  beat: number;
}

export interface ConvertedScore {
  score: model.Score;
  /** alphaTab beat -> our position. */
  refOf: Map<model.Beat, BeatRef>;
  /** [track][bar][voice] -> alphaTab beats (an empty voice holds one placeholder beat). */
  beatsOf: model.Beat[][][][];
  /** [track][bar] -> alphaTab bar. */
  barsOf: model.Bar[][];
}

const DYNAMICS: Record<Dynamic, model.DynamicValue> = {
  ppp: model.DynamicValue.PPP,
  pp: model.DynamicValue.PP,
  p: model.DynamicValue.P,
  mp: model.DynamicValue.MP,
  mf: model.DynamicValue.MF,
  f: model.DynamicValue.F,
  ff: model.DynamicValue.FF,
  fff: model.DynamicValue.FFF,
};

const BEND_TYPES: Record<string, model.BendType> = {
  bend: model.BendType.Bend,
  bendRelease: model.BendType.BendRelease,
  release: model.BendType.Release,
  prebend: model.BendType.Prebend,
  prebendBend: model.BendType.PrebendBend,
  prebendRelease: model.BendType.PrebendRelease,
  hold: model.BendType.Hold,
};

function hexColor(hex: string): model.Color {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!m) return new model.Color(200, 120, 50);
  return new model.Color(parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16));
}

/** Volume 0..1 -> Guitar Pro style 0..16. Pan -1..1 -> 0..16. */
const gpVolume = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 16);
const gpPan = (p: number) => Math.round((Math.max(-1, Math.min(1, p)) + 1) * 8);

/**
 * MIDI channels per track: drums on 9, every other track gets two channels (alphaTab plays
 * bends and vibrato on the second), skipping 9.
 *
 * The synthesizer has as many channels as needed, but a MIDI file has only 16. For a file
 * (`midiFile`), tracks share one channel each when two would not fit (more than 7 tracks),
 * and beyond 15 tracks channels are reused.
 */
export function trackChannels(tracks: Pick<Track, 'kind'>[], midiFile = false): { primary: number; secondary: number }[] {
  const melodic = tracks.filter((t) => t.kind !== 'drums').length;
  const single = midiFile && melodic * 2 > 15;
  let slot = 0;
  // Slots 0, 1, 2… become channels 0–8, 10, 11… (9 is the drum channel).
  const take = () => {
    const s = midiFile ? slot++ % 15 : slot++;
    return s < 9 ? s : s + 1;
  };
  return tracks.map((t) => {
    if (t.kind === 'drums') return { primary: 9, secondary: 9 };
    const primary = take();
    return { primary, secondary: single ? primary : take() };
  });
}

/** C-Tab's directions as alphaTab's (targets are "Target…", jumps "Jump…"). */
export const DIRECTION_TO_AT: Record<Direction, model.Direction> = {
  segno: model.Direction.TargetSegno,
  segnoSegno: model.Direction.TargetSegnoSegno,
  coda: model.Direction.TargetCoda,
  doubleCoda: model.Direction.TargetDoubleCoda,
  fine: model.Direction.TargetFine,
  daCapo: model.Direction.JumpDaCapo,
  daCapoAlCoda: model.Direction.JumpDaCapoAlCoda,
  daCapoAlDoubleCoda: model.Direction.JumpDaCapoAlDoubleCoda,
  daCapoAlFine: model.Direction.JumpDaCapoAlFine,
  dalSegno: model.Direction.JumpDalSegno,
  dalSegnoAlCoda: model.Direction.JumpDalSegnoAlCoda,
  dalSegnoAlDoubleCoda: model.Direction.JumpDalSegnoAlDoubleCoda,
  dalSegnoAlFine: model.Direction.JumpDalSegnoAlFine,
  dalSegnoSegno: model.Direction.JumpDalSegnoSegno,
  dalSegnoSegnoAlCoda: model.Direction.JumpDalSegnoSegnoAlCoda,
  dalSegnoSegnoAlDoubleCoda: model.Direction.JumpDalSegnoSegnoAlDoubleCoda,
  dalSegnoSegnoAlFine: model.Direction.JumpDalSegnoSegnoAlFine,
  toCoda: model.Direction.JumpDaCoda,
  toDoubleCoda: model.Direction.JumpDaDoubleCoda,
};

export interface ConvertOptions {
  /** Converting for a Standard MIDI File (16 channels). */
  midiFile?: boolean;
  /**
   * Converting for a Guitar Pro file: tempo ramps are written as Guitar Pro's gradual tempo
   * change only, without the in-between tempos that make them audible here.
   */
  guitarPro?: boolean;
}

/** C-Tab's rasgueado ids as alphaTab's (same names, capitalized). */
const rasgueadoToAt = (r: Rasgueado) => model.Rasgueado[(r[0].toUpperCase() + r.slice(1)) as keyof typeof model.Rasgueado];
const RIGHT_TO_AT: Record<RightFinger, model.Fingers> = {
  p: model.Fingers.Thumb,
  i: model.Fingers.IndexFinger,
  m: model.Fingers.MiddleFinger,
  a: model.Fingers.AnnularFinger,
  c: model.Fingers.LittleFinger,
};

export function toAlphaTab(song: Song, settings: Settings, opts: ConvertOptions = {}): ConvertedScore {
  const score = new model.Score();
  score.title = song.meta.title;
  score.subTitle = song.meta.subtitle;
  score.artist = song.meta.artist;
  score.album = song.meta.album;
  score.music = song.meta.music;
  score.words = song.meta.words;
  score.tab = song.meta.tabber;
  score.copyright = song.meta.copyright;
  score.notices = song.meta.notes;

  // Master bars. Time signature and repeats must be set before addMasterBar, which
  // computes bar start ticks and repeat groups.
  const ramps = tempoRamps(song);
  song.masterBars.forEach((mb, i) => {
    const m = new model.MasterBar();
    m.timeSignatureNumerator = mb.num;
    m.timeSignatureDenominator = mb.den;
    m.isRepeatStart = !!mb.repeatStart;
    m.repeatCount = mb.repeatEnd && mb.repeatEnd > 1 ? mb.repeatEnd : 0;
    m.isDoubleBar = !!mb.doubleBar;
    if (i === 0 && mb.pickup) m.isAnacrusis = true;
    for (const d of mb.directions ?? []) m.addDirection(DIRECTION_TO_AT[d]);
    if (mb.endings?.length) m.alternateEndings = mb.endings.reduce((acc, n) => acc | (1 << (n - 1)), 0);
    if (mb.tripletFeel === '8th') m.tripletFeel = model.TripletFeel.Triplet8th;
    else if (mb.tripletFeel === '16th') m.tripletFeel = model.TripletFeel.Triplet16th;
    else if (mb.tripletFeel === 'dotted8th') m.tripletFeel = model.TripletFeel.Dotted8th;
    else if (mb.tripletFeel === 'dotted16th') m.tripletFeel = model.TripletFeel.Dotted16th;
    if (mb.section) {
      const s = new model.Section();
      s.text = mb.section;
      s.marker = '';
      m.section = s;
    }
    const tempo = i === 0 ? (mb.tempo ?? song.tempo) : mb.tempo;
    if (tempo) {
      const ramp = ramps.starts.get(i);
      const a = model.Automation.buildTempoAutomation(!!ramp, 0, tempo, 2);
      if (ramp) a.text = ramp === 'accel' ? 'accel.' : 'rit.';
      m.tempoAutomations.push(a);
    }
    // alphaTab plays tempo changes as steps: hidden ones every eighth make a ramp gradual.
    if (!opts.guitarPro)
      for (const p of ramps.steps.get(i) ?? []) m.tempoAutomations.push(model.Automation.buildTempoAutomation(false, p.ratio, p.bpm, 2, false));
    score.addMasterBar(m);
  });

  const refOf = new Map<model.Beat, BeatRef>();
  const beatsOf: model.Beat[][][][] = [];
  const barsOf: model.Bar[][] = [];
  const channels = trackChannels(song.tracks, opts.midiFile);
  const loudness: [model.Beat, model.DynamicValue][] = [];

  const lineBreaks = new Set<number>();
  const noBreaks = new Set<number>();
  song.masterBars.forEach((mb, i) => {
    if (mb.lineBreak && i > 0) lineBreaks.add(i);
    else if (mb.noBreak && i > 0) noBreaks.add(i);
  });
  setNoBreaks(score, noBreaks);

  song.tracks.forEach((track, ti) => {
    const t = new model.Track();
    if (lineBreaks.size) t.lineBreaks = new Set(lineBreaks);
    t.name = track.name;
    t.shortName = track.name.slice(0, 6);
    t.color = hexColor(track.color);
    t.ensureStaveCount(1);
    score.addTrack(t);

    const staff = t.staves[0];
    const isDrums = track.kind === 'drums';
    const info = new model.PlaybackInformation();
    info.volume = gpVolume(track.volume);
    info.balance = gpPan(track.pan);
    info.isMute = track.mute;
    info.isSolo = track.solo;
    info.primaryChannel = channels[ti].primary;
    info.secondaryChannel = channels[ti].secondary;
    if (isDrums) {
      info.program = 0;
      staff.isPercussion = true;
      staff.showTablature = false;
      staff.showStandardNotation = true;
    } else {
      info.program = track.program;
      staff.stringTuning.tunings = [...track.tuning];
      staff.stringTuning.name = track.tuningName ?? '';
      staff.capo = track.capo;
      staff.showTablature = track.view !== 'score';
      staff.showStandardNotation = track.view !== 'tab';
    }
    t.playbackInfo = info;

    const usesVoice2 = track.bars.some((b) => (b.voices[1]?.beats.length ?? 0) > 0);
    const voiceCount = usesVoice2 ? 2 : 1;
    const trackBeats: model.Beat[][][] = [];
    const trackBars: model.Bar[] = [];
    const chordIds = new Map<string, string>();
    const lyrics = track.lyrics?.length ? lyricsByBeat(track) : null;
    let dynamic: model.DynamicValue = model.DynamicValue.F;
    const levels = isDrums ? new Map<Beat, number>() : hairpinLevels(track);

    track.bars.forEach((bar, bi) => {
      const mb = song.masterBars[bi];
      const b = new model.Bar();
      if (isDrums) {
        b.clef = model.Clef.Neutral;
      } else {
        b.clef = track.kind === 'bass' ? model.Clef.F4 : model.Clef.G2;
        b.clefOttava = model.Ottavia._8vb;
      }
      b.keySignature = mb.key as model.KeySignature;
      b.keySignatureType = mb.minor ? model.KeySignatureType.Minor : model.KeySignatureType.Major;
      staff.addBar(b);
      trackBars.push(b);
      const barBeats: model.Beat[][] = [];

      for (let vi = 0; vi < voiceCount; vi++) {
        const voice = new model.Voice();
        b.addVoice(voice);
        const beats = bar.voices[vi]?.beats ?? [];
        const list: model.Beat[] = [];
        if (beats.length === 0) {
          const empty = new model.Beat();
          empty.isEmpty = true;
          empty.duration = model.Duration.Whole;
          voice.addBeat(empty);
          list.push(empty);
          refOf.set(empty, { track: ti, bar: bi, voice: vi, beat: -1 });
        } else {
          beats.forEach((beat, i) => {
            const ab = convertBeat(beat, track, isDrums, staff, chordIds);
            const syllables = lyrics?.get(beat);
            if (syllables) ab.lyrics = [...syllables];
            if (beat.dynamics) dynamic = DYNAMICS[beat.dynamics];
            ab.dynamics = dynamic;
            // Only show dynamics where the user set them.
            ab.showDynamics = !!beat.dynamics;
            const level = levels.get(beat);
            if (level !== undefined) loudness.push([ab, level as model.DynamicValue]);
            voice.addBeat(ab);
            list.push(ab);
            refOf.set(ab, { track: ti, bar: bi, voice: vi, beat: i });
          });
        }
        barBeats.push(list);
      }
      trackBeats.push(barBeats);
    });
    beatsOf.push(trackBeats);
    barsOf.push(trackBars);
  });

  score.finish(settings);
  // Under hairpins: finish() gave each note its beat's marked dynamics; playback uses these.
  for (const [ab, level] of loudness) for (const n of ab.notes) n.dynamics = level;
  setVibratoSpeed(settings, song.masterBars[0]?.tempo ?? song.tempo);
  return { score, refOf, beatsOf, barsOf };
}

/** Vibrato rates in cycles per second, as a guitarist plays them. */
export const VIBRATO_HZ = { slight: 5.5, wide: 4.5, whammy: 4 };

/**
 * alphaTab sets the vibrato period in ticks, so its speed follows the tempo (twice as fast at
 * 240 bpm as at 120). This sets the periods so vibrato keeps a natural speed at the song's tempo.
 */
export function setVibratoSpeed(settings: Settings, bpm: number) {
  const ticksPerSecond = (960 * (bpm > 0 ? bpm : 120)) / 60;
  const period = (hz: number) => Math.max(32, Math.round(ticksPerSecond / hz));
  const v = settings.player.vibrato;
  v.noteSlightLength = period(VIBRATO_HZ.slight);
  v.noteWideLength = period(VIBRATO_HZ.wide);
  v.beatSlightLength = period(VIBRATO_HZ.whammy);
  v.beatWideLength = period(VIBRATO_HZ.whammy);
}

function convertBeat(
  beat: Beat,
  track: Track,
  isDrums: boolean,
  staff: model.Staff,
  chordIds: Map<string, string>,
): model.Beat {
  const ab = new model.Beat();
  ab.duration = beat.duration as unknown as model.Duration;
  ab.dots = beat.dots ?? 0;
  if (beat.fermata) {
    const f = new model.Fermata();
    f.type = beat.fermata === 'short' ? model.FermataType.Short : beat.fermata === 'long' ? model.FermataType.Long : model.FermataType.Medium;
    ab.fermata = f;
  }
  if (beat.grace) {
    ab.graceType = beat.grace === 'on' ? model.GraceType.OnBeat : model.GraceType.BeforeBeat;
  } else if (beat.tuplet) {
    ab.tupletNumerator = beat.tuplet[0];
    ab.tupletDenominator = beat.tuplet[1];
  }
  if (beat.text) ab.text = beat.text;
  if (beat.chord) {
    let id = chordIds.get(beat.chord);
    if (!id) {
      id = `c${chordIds.size}`;
      chordIds.set(beat.chord, id);
      const chord = new model.Chord();
      chord.name = beat.chord;
      const shape = track.kind !== 'drums' ? track.chords?.[beat.chord] : undefined;
      if (shape && shape.frets.length === track.tuning.length) {
        chord.strings = [...shape.frets];
        chord.firstFret = shape.firstFret ?? 1;
        chord.showDiagram = true;
      } else chord.showDiagram = false;
      chord.showFingering = false;
      staff.addChord(id, chord);
    }
    ab.chordId = id;
  }
  if (beat.strum) ab.brushType = beat.strum === 'up' ? model.BrushType.BrushUp : model.BrushType.BrushDown;
  if (beat.pick) ab.pickStroke = beat.pick === 'up' ? model.PickStroke.Up : model.PickStroke.Down;
  if (beat.technique === 'tap') ab.tap = true;
  else if (beat.technique === 'slap') ab.slap = true;
  else if (beat.technique === 'pop') ab.pop = true;
  if (beat.tremolo) ab.tremoloSpeed = beat.tremolo as unknown as model.Duration;
  // A chord tied over keeps sounding: its swell is the one of the beat it is tied from.
  if (beat.fadeIn && !isTieContinuation(beat)) ab.fade = model.FadeType.FadeIn;
  if (beat.hairpin) ab.crescendo = beat.hairpin === 'cresc' ? model.CrescendoType.Crescendo : model.CrescendoType.Decrescendo;
  if (!isDrums) {
    if (beat.whammy?.points.length) for (const p of beat.whammy.points) ab.addWhammyBarPoint(new model.BendPoint(p.offset, p.value));
    if (beat.rasgueado) ab.rasgueado = rasgueadoToAt(beat.rasgueado);
  }

  const n = track.tuning.length;
  for (const note of beat.notes) {
    const an = new model.Note();
    if (isDrums) {
      an.percussionArticulation = track.tuning[note.string] ?? 38;
    } else {
      an.string = n - note.string;
      an.fret = note.fret;
    }
    applyNoteEffects(an, note, track);
    ab.addNote(an);
  }
  return ab;
}

function applyNoteEffects(an: model.Note, note: Note, track: Track) {
  if (note.tie) an.isTieDestination = true;
  if (note.hammer) an.isHammerPullOrigin = true;
  if (note.slideIn) an.slideInType = note.slideIn === 'below' ? model.SlideInType.IntoFromBelow : model.SlideInType.IntoFromAbove;
  if (note.slideOut) {
    an.slideOutType = {
      shift: model.SlideOutType.Shift,
      legato: model.SlideOutType.Legato,
      down: model.SlideOutType.OutDown,
      up: model.SlideOutType.OutUp,
    }[note.slideOut];
  }
  if (note.bend && note.bend.points.length) {
    an.bendType = BEND_TYPES[note.bend.kind] ?? model.BendType.Custom;
    for (const p of note.bend.points) an.addBendPoint(new model.BendPoint(p.offset, p.value));
  }
  if (note.vibrato) an.vibrato = note.vibrato === 'wide' ? model.VibratoType.Wide : model.VibratoType.Slight;
  if (note.harmonic) {
    an.harmonicType = {
      natural: model.HarmonicType.Natural,
      artificial: model.HarmonicType.Artificial,
      pinch: model.HarmonicType.Pinch,
      tap: model.HarmonicType.Tap,
      semi: model.HarmonicType.Semi,
      feedback: model.HarmonicType.Feedback,
    }[note.harmonic];
    an.harmonicValue = note.harmonic === 'natural' ? note.fret : 12;
  }
  if (note.dead) an.isDead = true;
  if (note.ghost) an.isGhost = true;
  if (note.accent) an.accentuated = note.accent === 'heavy' ? model.AccentuationType.Heavy : model.AccentuationType.Normal;
  if (note.staccato) an.isStaccato = true;
  if (note.palmMute) an.isPalmMute = true;
  if (note.letRing) an.isLetRing = true;
  if (note.tap) an.isLeftHandTapped = true;
  if (note.leftFinger !== undefined) an.leftHandFinger = note.leftFinger as number as model.Fingers;
  if (note.rightFinger) an.rightHandFinger = RIGHT_TO_AT[note.rightFinger];
  if (note.trill !== undefined && track.kind !== 'drums') {
    // alphaTab's trill value is a pitch that includes the capo (trillFret = value - capo - tuning).
    an.trillValue = track.tuning[note.string] + track.capo + note.trill;
    an.trillSpeed = model.Duration.Sixteenth;
  }
}

import { model, type Settings } from '@coderline/alphatab';
import type { Song } from '../model/types';
import { fromAlphaTab } from '../engine/fromAlphaTab';
import { TG_QUARTER, durationTicks, readTuxGuitar, type TgBeat, type TgDuration, type TgNote, type TgSong, type TgTrack, type TgVoice } from './tuxGuitar';

/**
 * Imports a TuxGuitar file (.tg, format 1.1 to 2.x). The song is built as an alphaTab score and
 * goes through the same conversion as a Guitar Pro file, so both end up the same way in C-Tab.
 * What could not be imported is described in `warnings`.
 */
export async function importTuxGuitar(data: Uint8Array, settings: Settings, warnings: string[] = []): Promise<Song> {
  const tg = await readTuxGuitar(data, warnings);
  return fromAlphaTab(tuxGuitarToScore(tg, settings, warnings), warnings);
}

const STANDARD_GUITAR = [64, 59, 55, 50, 45, 40];
/** The note values of TuxGuitar's bend and tremolo bar positions (0-12) in alphaTab's (0-60). */
const POSITION_FACTOR = 5;
const DYNAMICS = [
  model.DynamicValue.PPP,
  model.DynamicValue.PP,
  model.DynamicValue.P,
  model.DynamicValue.MP,
  model.DynamicValue.MF,
  model.DynamicValue.F,
  model.DynamicValue.FF,
  model.DynamicValue.FFF,
];
const CLEFS = { treble: model.Clef.G2, bass: model.Clef.F4, tenor: model.Clef.C4, alto: model.Clef.C3 };
const HARMONICS = {
  natural: model.HarmonicType.Natural,
  artificial: model.HarmonicType.Artificial,
  tapped: model.HarmonicType.Tap,
  pinch: model.HarmonicType.Pinch,
  semi: model.HarmonicType.Semi,
};

/** Note lengths a gap can be filled with, longest first: [value, dots, ticks]. */
const REST_SIZES: [number, 0 | 1, number][] = [1, 2, 4, 8, 16, 32, 64]
  .flatMap((value): [number, 0 | 1, number][] => [
    [value, 1, ((TG_QUARTER * 4) / value) * 1.5],
    [value, 0, (TG_QUARTER * 4) / value],
  ])
  .sort((a, b) => b[2] - a[2]);

/** Rests that add up to `ticks` (a remainder shorter than a 64th is dropped). */
function restsFor(ticks: number): [number, 0 | 1][] {
  const out: [number, 0 | 1][] = [];
  let left = ticks;
  for (;;) {
    const size = REST_SIZES.find((s) => s[2] <= left);
    if (!size) return out;
    out.push([size[0], size[1]]);
    left -= size[2];
  }
}

const dynamicOf = (velocity: number) => DYNAMICS[Math.max(0, Math.min(7, Math.round((velocity - 15) / 16)))];
/** TuxGuitar's 0-127 levels as Guitar Pro's 0-16. */
const level = (v: number) => Math.round((Math.max(0, Math.min(127, v)) / 127) * 16);

export function tuxGuitarToScore(tg: TgSong, settings: Settings, warnings: string[] = []): model.Score {
  const score = new model.Score();
  score.title = tg.name;
  score.artist = tg.artist;
  score.album = tg.album;
  score.music = tg.author;
  score.words = tg.writer;
  score.tab = tg.transcriber;
  score.copyright = tg.copyright;
  score.notices = tg.comments;

  let tempo = 0;
  const lineBreaks = new Set<number>();
  tg.headers.forEach((h, i) => {
    const m = new model.MasterBar();
    m.timeSignatureNumerator = h.numerator;
    m.timeSignatureDenominator = h.denominator;
    m.isRepeatStart = h.repeatOpen;
    // TuxGuitar counts the extra passes, alphaTab all of them.
    m.repeatCount = h.repeatClose > 0 ? h.repeatClose + 1 : 0;
    m.alternateEndings = h.alternatives;
    if (h.tripletFeel === 1) m.tripletFeel = model.TripletFeel.Triplet8th;
    else if (h.tripletFeel === 2) m.tripletFeel = model.TripletFeel.Triplet16th;
    if (h.marker) {
      const s = new model.Section();
      s.text = h.marker;
      s.marker = '';
      m.section = s;
    }
    if (i === 0 || h.tempo !== tempo) m.tempoAutomations.push(model.Automation.buildTempoAutomation(false, 0, h.tempo, 2));
    tempo = h.tempo;
    if (h.lineBreak && i > 0) lineBreaks.add(i);
    score.addMasterBar(m);
  });

  tg.tracks.forEach((track) => addTrack(score, tg, track, lineBreaks, warnings));
  score.finish(settings);
  return score;
}

function addTrack(score: model.Score, tg: TgSong, track: TgTrack, lineBreaks: Set<number>, warnings: string[]) {
  const t = new model.Track();
  if (lineBreaks.size) t.lineBreaks = new Set(lineBreaks);
  t.name = track.name;
  t.shortName = track.name.slice(0, 6);
  t.color = new model.Color(track.color[0] & 255, track.color[1] & 255, track.color[2] & 255);
  t.ensureStaveCount(1);
  score.addTrack(t);

  const staff = t.staves[0];
  const channel = tg.channels.find((c) => c.id === track.channelId);
  // A drum track plays on the percussion bank (MIDI channel 10), where a note's fret is the drum.
  const drums = !!channel && (channel.bank === 128 || channel.params['gm-channel-1'] === '9');
  const strings = track.strings.length || drums ? track.strings : STANDARD_GUITAR;
  const info = new model.PlaybackInformation();
  info.volume = level(channel?.volume ?? 127);
  info.balance = level(channel?.balance ?? 64);
  info.isMute = track.mute;
  info.isSolo = track.solo;
  info.program = drums ? 0 : (channel?.program ?? 25);
  t.playbackInfo = info;
  let capo = 0;
  if (drums) {
    staff.isPercussion = true;
    staff.showTablature = false;
    staff.showStandardNotation = true;
  } else {
    staff.stringTuning.tunings = [...strings];
    staff.stringTuning.name = '';
    if (track.offset > 0) capo = staff.capo = Math.min(24, track.offset);
    else if (track.offset < 0) warnings.push(`Track "${track.name}": the transposition of ${track.offset} semitones was not kept.`);
  }

  const voiceCount = track.measures.some((m) => m.beats.some((b) => b.voices[1])) ? 2 : 1;
  const chordIds = new Map<string, string>();
  const syllables = lyricSyllables(track);
  let dynamic: model.DynamicValue = model.DynamicValue.F;
  let skipped = 0;

  track.measures.forEach((measure, bi) => {
    const bar = new model.Bar();
    bar.clef = drums ? model.Clef.Neutral : CLEFS[measure.clef];
    if (!drums && measure.clef === 'treble') bar.clefOttava = model.Ottavia._8vb;
    // TuxGuitar writes flats as 8 to 14.
    bar.keySignature = (measure.key <= 7 ? measure.key : -(measure.key - 7)) as model.KeySignature;
    staff.addBar(bar);

    for (let vi = 0; vi < voiceCount; vi++) {
      const voice = new model.Voice();
      bar.addVoice(voice);
      const entries = measure.beats.flatMap((beat) => (beat.voices[vi] ? [{ beat, v: beat.voices[vi] as TgVoice }] : []));
      if (!entries.length) {
        const empty = new model.Beat();
        empty.isEmpty = true;
        empty.duration = model.Duration.Whole;
        voice.addBeat(empty);
        continue;
      }
      let cursor = 0;
      for (const { beat, v } of entries) {
        // Where the voice is silent between two of its beats, there is a rest.
        for (const [value, dots] of restsFor(beat.start - cursor)) {
          const rest = new model.Beat();
          rest.duration = value as model.Duration;
          rest.dots = dots;
          rest.dynamics = dynamic;
          voice.addBeat(rest);
        }
        cursor = beat.start + durationTicks(v.duration);

        // The beat's own text, chord and strokes belong to its first voice.
        const first = vi === 0 || !beat.voices[0];
        const sings = vi === 0 && bi >= syllables.from && v.notes.length > 0 && !v.notes.every((n) => n.tie);
        const syllable = sings ? syllables.chunks[syllables.next++] : undefined;
        const made = buildBeat(beat, v, first, { staff, strings, drums, capo, chordIds, dynamic });
        skipped += made.skipped;
        dynamic = made.dynamic;
        if (syllable) made.beat.lyrics = [syllable];
        if (made.grace) voice.addBeat(made.grace);
        voice.addBeat(made.beat);
      }
    }
  });
  if (skipped) warnings.push(`Track "${track.name}": ${skipped} note${skipped > 1 ? 's' : ''} on strings the track does not have were left out.`);
}

/** The syllables of the track's lyrics (one per sung beat), and the bar they start in. */
function lyricSyllables(track: TgTrack) {
  const text = track.lyrics?.text.replace(/[\r\n]/g, ' ') ?? '';
  return { chunks: text ? text.split(' ') : [], from: Math.max(0, (track.lyrics?.from ?? 1) - 1), next: 0 };
}

interface BeatContext {
  staff: model.Staff;
  strings: number[];
  drums: boolean;
  capo: number;
  chordIds: Map<string, string>;
  dynamic: model.DynamicValue;
}

function buildBeat(beat: TgBeat, v: TgVoice, first: boolean, ctx: BeatContext) {
  const ab = new model.Beat();
  const d: TgDuration = v.duration;
  ab.duration = d.value as model.Duration;
  ab.dots = d.dots;
  if (d.enters !== d.times) {
    ab.tupletNumerator = d.enters;
    ab.tupletDenominator = d.times;
  }
  if (v.notes.length) ctx.dynamic = dynamicOf(v.notes[0].velocity);
  ab.dynamics = ctx.dynamic;

  if (first) {
    if (beat.text) ab.text = beat.text;
    if (beat.stroke) ab.brushType = beat.stroke === 'up' ? model.BrushType.BrushUp : model.BrushType.BrushDown;
    if (beat.pick) ab.pickStroke = beat.pick === 'up' ? model.PickStroke.Up : model.PickStroke.Down;
    if (beat.chord && !ctx.drums) {
      const { name, firstFret, frets } = beat.chord;
      const key = `${name}|${firstFret}|${frets.join(',')}`;
      let id = ctx.chordIds.get(key);
      if (!id) {
        id = `c${ctx.chordIds.size}`;
        ctx.chordIds.set(key, id);
        const chord = new model.Chord();
        chord.name = name;
        chord.strings = [...frets];
        chord.firstFret = firstFret;
        chord.showDiagram = true;
        chord.showFingering = false;
        ctx.staff.addChord(id, chord);
      }
      ab.chordId = id;
    }
  }

  // Effects TuxGuitar keeps on the note but alphaTab (and C-Tab) on the beat.
  let whammy = false;
  for (const n of v.notes) {
    if (n.flags.has('tapping')) ab.tap = true;
    if (n.flags.has('slapping')) ab.slap = true;
    if (n.flags.has('popping')) ab.pop = true;
    if (n.flags.has('fadeIn')) ab.fade = model.FadeType.FadeIn;
    if (n.tremoloPicking && !ab.tremoloSpeed) ab.tremoloSpeed = n.tremoloPicking as model.Duration;
    if (n.tremoloBar?.length && !whammy) {
      whammy = true;
      // TuxGuitar counts the tremolo bar in semitones, alphaTab in quarter tones.
      for (const p of n.tremoloBar) ab.addWhammyBarPoint(new model.BendPoint(Math.min(60, p.position * POSITION_FACTOR), p.value * 2));
    }
  }

  let skipped = 0;
  const grace = new model.Beat();
  for (const n of v.notes) {
    const an = buildNote(n, ctx);
    if (!an) {
      skipped++;
      continue;
    }
    ab.addNote(an);
    if (n.grace && !ctx.drums) {
      const g = n.grace;
      const gn = new model.Note();
      gn.string = an.string;
      gn.fret = g.fret;
      if (g.dead) gn.isDead = true;
      if (g.transition === 'hammer') gn.isHammerPullOrigin = true;
      else if (g.transition === 'slide') gn.slideOutType = model.SlideOutType.Legato;
      grace.graceType = g.onBeat ? model.GraceType.OnBeat : model.GraceType.BeforeBeat;
      grace.duration = g.duration as model.Duration;
      grace.addNote(gn);
    }
  }
  if (grace.notes.length) grace.dynamics = ctx.dynamic;
  return { beat: ab, grace: grace.notes.length ? grace : undefined, dynamic: ctx.dynamic, skipped };
}

function buildNote(n: TgNote, ctx: BeatContext): model.Note | null {
  const an = new model.Note();
  if (ctx.drums) {
    // The track's strings are all 0, so the fret is the MIDI key of the drum.
    an.percussionArticulation = (ctx.strings[n.string - 1] ?? 0) + n.fret;
  } else {
    if (n.string < 1 || n.string > ctx.strings.length) return null;
    an.string = ctx.strings.length - n.string + 1;
    an.fret = n.fret;
  }
  if (n.tie) an.isTieDestination = true;
  const f = n.flags;
  if (f.has('vibrato')) an.vibrato = model.VibratoType.Slight;
  if (f.has('dead')) an.isDead = true;
  if (f.has('slide')) an.slideOutType = model.SlideOutType.Shift;
  if (f.has('hammer')) an.isHammerPullOrigin = true;
  if (f.has('ghost')) an.isGhost = true;
  if (f.has('accent')) an.accentuated = model.AccentuationType.Normal;
  if (f.has('heavyAccent')) an.accentuated = model.AccentuationType.Heavy;
  if (f.has('palmMute')) an.isPalmMute = true;
  if (f.has('staccato')) an.isStaccato = true;
  if (f.has('letRing')) an.isLetRing = true;
  if (ctx.drums) return an;

  if (n.bend?.length) {
    // alphaTab works out which kind of bend it is from the points.
    an.bendType = model.BendType.Custom;
    for (const p of n.bend) an.addBendPoint(new model.BendPoint(Math.min(60, p.position * POSITION_FACTOR), p.value));
  }
  if (n.harmonic) {
    an.harmonicType = HARMONICS[n.harmonic.type];
    an.harmonicValue = n.harmonic.type === 'natural' ? n.fret : 12;
  }
  if (n.trill) {
    // alphaTab's trill value is a pitch that includes the capo.
    an.trillValue = (ctx.strings[n.string - 1] ?? 0) + ctx.capo + n.trill.fret;
    an.trillSpeed = ([16, 32, 64].includes(n.trill.duration) ? n.trill.duration : 16) as model.Duration;
  }
  return an;
}

import { model, importer, type Settings } from '@coderline/alphatab';
import { emptyMeta, newId } from '../model/factory';
import { DRUM_LANES, TRACK_COLORS } from '../model/instruments';
import { findPresetName } from '../model/tunings';
import { MAX_FRET, placePitches } from '../model/pitch';
import type { Bar, Beat, Bend, BendKind, Direction, Dynamic, DurationValue, LeftFinger, LyricsVerse, MasterBar, Note, Rasgueado, RightFinger, Song, Track, TrackKind } from '../model/types';
import { RASGUEADO_IDS, WHAMMY_RANGE } from '../model/expression';
import { DIRECTION_TO_AT } from './toAlphaTab';
import { MAX_VERSES, chunksToText, takesSyllable } from '../model/lyrics';

/**
 * Imports Guitar Pro (3-7), MusicXML and other formats alphaTab can read. What could not be
 * imported is described in `warnings`.
 */
export function importScoreBytes(data: Uint8Array, settings: Settings, warnings: string[] = []): Song {
  const score = importer.ScoreLoader.loadScoreFromBytes(data, settings);
  return fromAlphaTab(score, warnings);
}

/** Counts of things the import had to leave out or change. */
interface ImportLosses {
  shortened: number;
  unplaced: number;
}

/** Strings used for staves without tablature (notation only), highest first. */
const GUITAR_STRINGS = [64, 59, 55, 50, 45, 40];
const BASS_STRINGS = [43, 38, 33, 28];

const DURATION_MAP: Record<number, DurationValue> = { 1: 1, 2: 2, 4: 4, 8: 8, 16: 16, 32: 32, 64: 64, 128: 64, 256: 64, [-2]: 1, [-4]: 1 };

const DYN: Partial<Record<model.DynamicValue, Dynamic>> = {
  [model.DynamicValue.PPP]: 'ppp',
  [model.DynamicValue.PP]: 'pp',
  [model.DynamicValue.P]: 'p',
  [model.DynamicValue.MP]: 'mp',
  [model.DynamicValue.MF]: 'mf',
  [model.DynamicValue.F]: 'f',
  [model.DynamicValue.FF]: 'ff',
  [model.DynamicValue.FFF]: 'fff',
};

const BEND_KINDS: Partial<Record<model.BendType, BendKind>> = {
  [model.BendType.Bend]: 'bend',
  [model.BendType.BendRelease]: 'bendRelease',
  [model.BendType.Release]: 'release',
  [model.BendType.Prebend]: 'prebend',
  [model.BendType.PrebendBend]: 'prebendBend',
  [model.BendType.PrebendRelease]: 'prebendRelease',
  [model.BendType.Hold]: 'hold',
};

function toHex(c: model.Color | null | undefined, fallback: string): string {
  if (!c) return fallback;
  const h = (n: number) => n.toString(16).padStart(2, '0');
  return `#${h(c.r)}${h(c.g)}${h(c.b)}`;
}

export function fromAlphaTab(score: model.Score, warnings: string[] = []): Song {
  const meta = {
    ...emptyMeta(),
    title: score.title || 'Untitled',
    subtitle: score.subTitle,
    artist: score.artist,
    album: score.album,
    music: score.music,
    words: score.words,
    tabber: score.tab,
    copyright: score.copyright,
    notes: score.notices,
  };
  const tempo = Math.round(score.tempo) || 120;
  let lastTempo = tempo;
  const masterBars: MasterBar[] = score.masterBars.map((m, i) => {
    const firstBar = score.tracks[0]?.staves[0]?.bars[i];
    const mb: MasterBar = {
      num: m.timeSignatureNumerator,
      den: m.timeSignatureDenominator,
      key: firstBar ? firstBar.keySignature : m.keySignature,
    };
    const ksType = firstBar ? firstBar.keySignatureType : m.keySignatureType;
    if (ksType === model.KeySignatureType.Minor) mb.minor = true;
    const t = m.tempoAutomations[0]?.value;
    const linear = !!m.tempoAutomations[0]?.isLinear;
    // A gradual tempo change (rit. / accel.) usually starts at the tempo already playing: its
    // bar keeps the tempo, which is where C-Tab starts the ramp.
    if (i > 0 && t && (Math.round(t) !== lastTempo || linear)) {
      mb.tempo = Math.round(t);
      lastTempo = mb.tempo;
    }
    // A gradual tempo change starts at a visible tempo marked linear.
    if (linear && (i === 0 || mb.tempo)) mb.tempoRamp = true;
    if (m.isRepeatStart) mb.repeatStart = true;
    if (m.repeatCount > 1) mb.repeatEnd = m.repeatCount;
    if (m.alternateEndings) {
      const e: number[] = [];
      for (let b = 0; b < 8; b++) if (m.alternateEndings & (1 << b)) e.push(b + 1);
      mb.endings = e;
    }
    if (m.section) mb.section = m.section.text || m.section.marker;
    if (m.tripletFeel === model.TripletFeel.Triplet8th) mb.tripletFeel = '8th';
    else if (m.tripletFeel === model.TripletFeel.Triplet16th) mb.tripletFeel = '16th';
    else if (m.tripletFeel === model.TripletFeel.Dotted8th) mb.tripletFeel = 'dotted8th';
    else if (m.tripletFeel === model.TripletFeel.Dotted16th) mb.tripletFeel = 'dotted16th';
    if (m.isDoubleBar) mb.doubleBar = true;
    if (i === 0 && m.isAnacrusis) mb.pickup = true;
    if (m.directions?.size) {
      const dirs = (Object.keys(DIRECTION_TO_AT) as Direction[]).filter((d) => m.directions!.has(DIRECTION_TO_AT[d]));
      if (dirs.length) mb.directions = dirs;
    }
    return mb;
  });

  // Forced line breaks (Guitar Pro / alphaTex); any track's break applies to the song.
  for (const t of score.tracks) t.lineBreaks?.forEach((i) => {
    if (i > 0 && i < masterBars.length) masterBars[i].lineBreak = true;
  });

  const losses: ImportLosses = { shortened: 0, unplaced: 0 };
  const tracks: Track[] = score.tracks.map((t, ti) => convertTrack(t, ti, masterBars.length, losses));
  if (losses.shortened)
    warnings.push(`${losses.shortened} note${losses.shortened > 1 ? 's' : ''} shorter than a 64th or longer than a whole note changed length.`);
  if (losses.unplaced)
    warnings.push(`${losses.unplaced} note${losses.unplaced > 1 ? 's' : ''} from notation-only staves did not fit on the strings.`);
  return { format: 'ctab', version: 1, meta, tempo, masterBars, tracks };
}

function convertTrack(t: model.Track, index: number, barCount: number, losses: ImportLosses): Track {
  const staff = t.staves[0];
  const info = t.playbackInfo;
  const drums = staff.isPercussion;
  // A notation-only staff (MusicXML, piano, vocals): its notes are placed on strings by pitch.
  const notationOnly = !drums && staff.tuning.length === 0;
  let kind: TrackKind = 'guitar';
  if (drums) kind = 'drums';
  else if (
    (info.program >= 32 && info.program <= 39) ||
    (notationOnly && staff.bars[0]?.clef === model.Clef.F4) ||
    (staff.tuning.length <= 6 && Math.min(...staff.tuning) < 35 && staff.tuning.length > 0)
  )
    kind = 'bass';

  const tuning = drums
    ? DRUM_LANES.map((l) => l.id)
    : notationOnly
      ? [...(kind === 'bass' ? BASS_STRINGS : GUITAR_STRINGS)]
      : [...staff.tuning];
  const n = tuning.length;
  const track: Track = {
    id: newId(),
    name: t.name || (drums ? 'Drums' : kind === 'bass' ? 'Bass' : 'Guitar'),
    kind,
    tuning,
    tuningName: drums ? 'Drum Kit' : findPresetName(kind, tuning) ?? (staff.tuningName || undefined),
    capo: staff.capo,
    program: drums ? 0 : info.program,
    volume: Math.max(0, Math.min(1, info.volume / 16)),
    pan: Math.max(-1, Math.min(1, info.balance / 8 - 1)),
    mute: info.isMute,
    solo: info.isSolo,
    color: toHex(t.color, TRACK_COLORS[index % TRACK_COLORS.length]),
    view: drums ? 'score' : staff.showTablature && staff.showStandardNotation ? 'both' : staff.showTablature ? 'tab' : 'score',
    bars: [],
  };

  // Beats play forte unless marked otherwise, so a different first dynamic is kept.
  let lastDyn: model.DynamicValue = model.DynamicValue.F;
  /** First-voice beats with their source beat, to read the lyrics back. */
  const lyricBeats: { bar: number; beat: Beat; source: model.Beat }[] = [];
  for (let bi = 0; bi < barCount; bi++) {
    const ab = staff.bars[bi];
    const bar: Bar = { voices: [{ beats: [] }] };
    if (ab) {
      ab.voices.slice(0, 2).forEach((v, vi) => {
        const beats: Beat[] = [];
        for (const b of v.beats) {
          if (b.isEmpty) continue;
          if (DURATION_MAP[b.duration] !== (b.duration as number)) losses.shortened++;
          const beat = convertBeat(b, track, n, drums, notationOnly, losses);
          if (b.graceType === model.GraceType.OnBeat) beat.grace = 'on';
          else if (b.graceType !== model.GraceType.None) beat.grace = 'before';
          if (beat.grace) delete beat.tuplet;
          if (vi === 0) lyricBeats.push({ bar: bi, beat, source: b });
          if (b.dynamics !== lastDyn) {
            if (DYN[b.dynamics]) beat.dynamics = DYN[b.dynamics];
            lastDyn = b.dynamics;
          }
          beats.push(beat);
        }
        bar.voices[vi] = { beats };
      });
    }
    track.bars.push(bar);
  }
  const lyrics = readLyrics(lyricBeats);
  if (lyrics.length) track.lyrics = lyrics;
  return track;
}

/** Turns the syllables on the beats back into verses (text from the first sung bar on). */
function readLyrics(beats: { bar: number; beat: Beat; source: model.Beat }[]): LyricsVerse[] {
  const count = Math.min(MAX_VERSES, Math.max(0, ...beats.map((b) => b.source.lyrics?.length ?? 0)));
  const verses: LyricsVerse[] = [];
  for (let vi = 0; vi < count; vi++) {
    const first = beats.find((b) => b.source.lyrics?.[vi]);
    if (!first) continue;
    const chunks: string[] = [];
    for (const b of beats) if (b.bar >= first.bar && takesSyllable(b.beat)) chunks.push(b.source.lyrics?.[vi] ?? '');
    while (chunks.length && !chunks[chunks.length - 1]) chunks.pop();
    verses.push({ startBar: first.bar, text: chunksToText(chunks) });
  }
  return verses;
}

const RIGHT_FROM_AT: Record<number, RightFinger> = {
  [model.Fingers.Thumb]: 'p',
  [model.Fingers.IndexFinger]: 'i',
  [model.Fingers.MiddleFinger]: 'm',
  [model.Fingers.AnnularFinger]: 'a',
  [model.Fingers.LittleFinger]: 'c',
};

function convertBeat(b: model.Beat, track: Track, n: number, drums: boolean, notationOnly: boolean, losses: ImportLosses): Beat {
  const beat: Beat = { duration: DURATION_MAP[b.duration] ?? 4, notes: [] };
  if (b.dots) beat.dots = Math.min(2, b.dots) as 1 | 2;
  if (b.tupletNumerator > 1 && b.tupletDenominator > 0 && b.tupletNumerator !== b.tupletDenominator)
    beat.tuplet = [b.tupletNumerator, b.tupletDenominator];
  if (b.text) beat.text = b.text;
  if (b.fermata) beat.fermata = b.fermata.type === model.FermataType.Short ? 'short' : b.fermata.type === model.FermataType.Long ? 'long' : 'medium';
  const chordName = b.chord?.name;
  if (chordName) {
    beat.chord = chordName;
    // The diagram, once per chord name (the first one wins).
    const strings = b.chord!.strings;
    if (!drums && !notationOnly && strings.length === n && strings.some((s) => s >= 0) && !track.chords?.[chordName]) {
      const frets = strings.map((s) => (s >= 0 && s <= MAX_FRET ? s : -1));
      track.chords = { ...track.chords, [chordName]: { frets, firstFret: Math.max(1, b.chord!.firstFret || 1) } };
    }
  }
  if (b.brushType === model.BrushType.BrushUp || b.brushType === model.BrushType.ArpeggioUp) beat.strum = 'up';
  else if (b.brushType === model.BrushType.BrushDown || b.brushType === model.BrushType.ArpeggioDown) beat.strum = 'down';
  if (b.pickStroke === model.PickStroke.Up) beat.pick = 'up';
  else if (b.pickStroke === model.PickStroke.Down) beat.pick = 'down';
  if (b.tap) beat.technique = 'tap';
  else if (b.slap) beat.technique = 'slap';
  else if (b.pop) beat.technique = 'pop';
  if (b.fade === model.FadeType.FadeIn || b.fade === model.FadeType.VolumeSwell) beat.fadeIn = true;
  if (b.crescendo === model.CrescendoType.Crescendo) beat.hairpin = 'cresc';
  else if (b.crescendo === model.CrescendoType.Decrescendo) beat.hairpin = 'dim';
  if (!drums && b.hasWhammyBar && b.whammyBarPoints?.length) {
    const [lo, hi] = WHAMMY_RANGE;
    const points = b.whammyBarPoints.map((p) => ({ offset: Math.max(0, Math.min(60, p.offset)), value: Math.max(lo, Math.min(hi, p.value)) }));
    // Guitar Pro files repeat the middle point of a dive; one is enough.
    beat.whammy = { points: points.filter((p, i) => i === 0 || p.offset !== points[i - 1].offset || p.value !== points[i - 1].value) };
  }
  if (!drums && b.rasgueado !== model.Rasgueado.None) {
    const name = model.Rasgueado[b.rasgueado];
    const id = name ? ((name[0].toLowerCase() + name.slice(1)) as Rasgueado) : undefined;
    if (id && RASGUEADO_IDS.includes(id)) beat.rasgueado = id;
  }
  // One stroke mark is eighth-note picking, two sixteenths, three 32nds (alphaTab's tremoloSpeed
  // getter multiplies by the beat's length, so it is only right on quarter notes).
  const marks = b.tremoloPicking?.marks ?? 0;
  if (marks >= 1 && marks <= 3) beat.tremolo = (4 << marks) as 8 | 16 | 32;

  const placed = notationOnly ? placePitches(track.tuning, b.notes.map((an) => an.realValue), [], 5, 24) : null;
  for (const [ni, an] of b.notes.entries()) {
    let note: Note;
    if (drums) {
      const art = an.beat.voice.bar.staff.track.percussionArticulations[an.percussionArticulation];
      const id = art ? art.outputMidiNumber : an.percussionArticulation;
      let lane = track.tuning.indexOf(id);
      if (lane < 0) {
        track.tuning.push(id);
        lane = track.tuning.length - 1;
      }
      if (beat.notes.some((x) => x.string === lane)) continue;
      note = { string: lane, fret: 0 };
    } else if (placed) {
      const p = placed[ni];
      if (!p) {
        losses.unplaced++;
        continue;
      }
      note = { string: p.string, fret: p.fret };
    } else {
      if (an.string < 1 || an.string > n) continue;
      note = { string: n - an.string, fret: Math.max(0, an.fret) };
    }
    if (an.isTieDestination) note.tie = true;
    if (an.isHammerPullOrigin) note.hammer = true;
    if (an.slideInType === model.SlideInType.IntoFromBelow) note.slideIn = 'below';
    else if (an.slideInType === model.SlideInType.IntoFromAbove) note.slideIn = 'above';
    switch (an.slideOutType) {
      case model.SlideOutType.Shift:
        note.slideOut = 'shift';
        break;
      case model.SlideOutType.Legato:
        note.slideOut = 'legato';
        break;
      case model.SlideOutType.OutDown:
      case model.SlideOutType.PickSlideDown:
        note.slideOut = 'down';
        break;
      case model.SlideOutType.OutUp:
      case model.SlideOutType.PickSlideUp:
        note.slideOut = 'up';
        break;
    }
    if (an.bendPoints && an.bendPoints.length && an.bendType !== model.BendType.None) {
      const bend: Bend = {
        kind: BEND_KINDS[an.bendType] ?? 'bend',
        points: an.bendPoints.map((p) => ({ offset: p.offset, value: p.value })),
      };
      note.bend = bend;
    }
    if (an.vibrato !== model.VibratoType.None) note.vibrato = an.vibrato === model.VibratoType.Wide ? 'wide' : 'slight';
    const harm = {
      [model.HarmonicType.Natural]: 'natural',
      [model.HarmonicType.Artificial]: 'artificial',
      [model.HarmonicType.Pinch]: 'pinch',
      [model.HarmonicType.Tap]: 'tap',
      [model.HarmonicType.Semi]: 'semi',
      [model.HarmonicType.Feedback]: 'feedback',
    } as Record<number, Note['harmonic']>;
    if (harm[an.harmonicType]) note.harmonic = harm[an.harmonicType];
    if (an.isDead) note.dead = true;
    if (an.isGhost) note.ghost = true;
    if (an.accentuated === model.AccentuationType.Normal) note.accent = 'normal';
    else if (an.accentuated === model.AccentuationType.Heavy) note.accent = 'heavy';
    if (an.isStaccato) note.staccato = true;
    if (an.isPalmMute || b.isPalmMute) note.palmMute = true;
    if (an.isLetRing || b.isLetRing) note.letRing = true;
    if (an.isLeftHandTapped) note.tap = true;
    if (an.isTrill && !drums && !placed) note.trill = an.trillFret;
    if (!drums && an.leftHandFinger >= model.Fingers.Thumb && an.leftHandFinger <= model.Fingers.LittleFinger) note.leftFinger = an.leftHandFinger as number as LeftFinger;
    const right = RIGHT_FROM_AT[an.rightHandFinger];
    if (!drums && right) note.rightFinger = right;
    beat.notes.push(note);
  }
  beat.notes.sort((a, c) => a.string - c.string);
  return beat;
}

import { midi, model } from '@coderline/alphatab';
import { swingInfo, swingWarp, type Swing } from '../model/swing';

/**
 * Swing (shuffle). alphaTab only swings a pair of notes of exactly the swung length that
 * starts on the beat. Here every note moves: the second half of each pair of eighths (or
 * sixteenths) is played late, and the note before it, or a note held over it, is stretched
 * to match. That also swings syncopations, ties and notes with rests in between.
 *
 * It is done by moving the beats' playback start and length while alphaTab generates the
 * MIDI file, and putting them back afterwards. Tuplets are played as written. Patches the
 * generator once; playback and the MIDI export both use it.
 */

interface Span {
  start: number;
  duration: number;
}

/** Where each beat was played in the last generated file, for beats that moved. */
const played = new WeakMap<model.Beat, Span>();

/** Where a beat sounds in its bar: swung, if the bar swings. Ticks from the start of the bar. */
export function playedSpan(beat: model.Beat): Span {
  return played.get(beat) ?? { start: beat.playbackStart, duration: beat.playbackDuration };
}

type Gen = {
  generate?: () => void;
  _score: model.Score;
  _settings: { player: { playTripletFeel: boolean } };
};

const SWING_OF: Partial<Record<model.TripletFeel, Swing>> = {
  [model.TripletFeel.Triplet8th]: '8th',
  [model.TripletFeel.Dotted8th]: 'dotted8th',
  [model.TripletFeel.Triplet16th]: '16th',
  [model.TripletFeel.Dotted16th]: 'dotted16th',
};

/** Moves every beat of the swinging bars; returns what to put back. */
function swingScore(score: model.Score): () => void {
  const undo: [model.Beat, number, number][] = [];
  const moves: [model.Beat, number, number][] = [];
  for (const track of score.tracks)
    for (const staff of track.staves)
      for (const bar of staff.bars) {
        const mb = bar.masterBar;
        const info = swingInfo(SWING_OF[mb.tripletFeel]);
        if (!info) continue;
        // alphaTab keeps this internal; it is the length a pickup bar lacks.
        const offset = (mb as unknown as { anacrusisOffset: number }).anacrusisOffset;
        const total = offset + mb.calculateDuration();
        const slotOf = (pos: number) => {
          const base = Math.floor(pos / (info.unit * 2)) * info.unit * 2;
          return { base, slot: Math.min(info.unit * 2, total - base) };
        };
        // A point's new place, as ticks from the start of the bar.
        const warp = (x: number) => {
          const pos = Math.min(Math.max(x + offset, 0), total);
          const { base, slot } = slotOf(Math.min(pos, total - 1));
          return base + swingWarp(pos - base, slot, info) - offset;
        };
        for (const voice of bar.voices)
          for (const beat of voice.beats) {
            const start = beat.playbackStart;
            const end = start + beat.playbackDuration;
            const group = beat.tupletGroup;
            let a = start;
            let b = end;
            if (group && group.beats.length > 1) {
              // A tuplet keeps its inner timing and only moves as a whole.
              const gs = group.beats[0].playbackStart;
              const last = group.beats[group.beats.length - 1];
              const ge = last.playbackStart + last.playbackDuration;
              const ws = warp(gs);
              const scale = ge > gs ? (warp(ge) - ws) / (ge - gs) : 1;
              a = ws + (start - gs) * scale;
              b = ws + (end - gs) * scale;
            } else {
              a = warp(start);
              b = warp(end);
            }
            const ns = Math.round(a);
            moves.push([beat, ns, Math.max(1, Math.round(b) - ns)]);
          }
      }
  for (const [beat, start, duration] of moves) {
    undo.push([beat, beat.playbackStart, beat.playbackDuration]);
    played.set(beat, { start, duration });
  }
  for (const [beat, start, duration] of moves) {
    beat.playbackStart = start;
    beat.playbackDuration = duration;
  }
  return () => {
    for (const [beat, start, duration] of undo) {
      beat.playbackStart = start;
      beat.playbackDuration = duration;
    }
  };
}

const generator = midi.MidiFileGenerator.prototype as unknown as Gen;
const original = generator.generate;
if (typeof original === 'function') {
  generator.generate = function (this: Gen) {
    // The unswung times of the beats that are not swung stay as alphaTab has them.
    const player = this._settings.player;
    const keep = player.playTripletFeel;
    player.playTripletFeel = false;
    const restore = swingScore(this._score);
    try {
      original.call(this);
    } finally {
      restore();
      player.playTripletFeel = keep;
    }
  };
} else {
  console.warn('alphaTab changed: swing only plays pairs of notes on the beat');
}

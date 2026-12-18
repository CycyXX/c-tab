import { midi, model } from '@coderline/alphatab';
import { type BarSpan, findBeat, findSpan } from './humanize';
import { playedSpan } from './swing';

/**
 * Lets notes ring the way they do on a real guitar: a note keeps sounding after its written
 * length until something would stop it on the instrument. That is the next note on the same
 * string, a strummed chord (three strings or more), a fretting hand moving to another
 * position (for fretted notes), a rest, or at most one bar.
 *
 * Works on the MIDI that alphaTab generates (the `midiLoad` event), for the tracks given.
 * Palm-muted, dead and staccato notes and notes with bends, slides or vibrato keep their
 * written length. alphaTab puts notes with bends, slides or vibrato on a track's second
 * channel, where pitch bends would also bend a ringing note, so only notes on the first
 * channel are lengthened.
 */

// alphaTab's own values (its NoteOn is 0x80 and NoteOff 0x90, the reverse of the MIDI status bytes).
const NOTE_ON: number = midi.MidiEventType.NoteOn;
const NOTE_OFF: number = midi.MidiEventType.NoteOff;
/** A fretted note stops when a note this many frets away (or more) is fretted. */
export const POSITION_SHIFT = 4;

interface Played {
  on: midi.NoteOnEvent;
  off: midi.NoteOffEvent;
  string: number;
  fret: number;
  /** Lengthen this note. */
  rings: boolean;
  /** Part of a strummed chord: stops every ringing note. */
  chord: boolean;
  /** Latest end: one bar after the start. */
  cap: number;
}

function keepsLength(note: model.Note, beat: model.Beat): boolean {
  return (
    note.isPalmMute ||
    note.isDead ||
    note.isStaccato ||
    note.hasBend ||
    note.vibrato !== model.VibratoType.None ||
    note.slideOutType !== model.SlideOutType.None ||
    note.slideInType !== model.SlideInType.None ||
    note.isTrill ||
    beat.hasWhammyBar ||
    beat.vibrato !== model.VibratoType.None ||
    beat.isTremolo
  );
}

export function letRingMidi(file: midi.MidiFile, score: model.Score, spans: BarSpan[], tracks: Set<number>) {
  if (tracks.size === 0) return;
  const shift = file.tickShift;

  // Rests (first voice) end any ringing, in MIDI ticks per track.
  const rests = new Map<number, number[]>();
  for (const t of tracks) {
    const track = score.tracks[t];
    if (!track) continue;
    const list: number[] = [];
    for (const span of spans) {
      for (const staff of track.staves) {
        const bar = staff.bars[span.index];
        for (const beat of bar?.voices[0]?.beats ?? []) if (beat.isRest) list.push(span.start + playedSpan(beat).start + shift);
      }
    }
    rests.set(t, list.sort((a, b) => a - b));
  }

  for (const mt of file.tracks) {
    const open = new Map<number, midi.NoteOnEvent[]>();
    /** Start ticks of every note-on per channel and key. */
    const starts = new Map<number, number[]>();
    const offOf = new Map<midi.NoteOnEvent, midi.NoteOffEvent>();
    const ons: midi.NoteOnEvent[] = [];
    for (const e of mt.events) {
      if (e.type === NOTE_ON) {
        const on = e as midi.NoteOnEvent;
        if (!tracks.has(on.track)) continue;
        const k = on.channel * 128 + on.noteKey;
        let q = open.get(k);
        if (!q) open.set(k, (q = []));
        q.push(on);
        let s = starts.get(k);
        if (!s) starts.set(k, (s = []));
        s.push(on.tick);
        ons.push(on);
      } else if (e.type === NOTE_OFF) {
        const off = e as midi.NoteOffEvent;
        const on = open.get(off.channel * 128 + off.noteKey)?.shift();
        if (on) offOf.set(on, off);
      }
    }
    if (ons.length === 0) continue;

    // Match each note-on to the note in the score to learn its string and fret.
    const byTrack = new Map<number, Played[]>();
    for (const on of ons) {
      const off = offOf.get(on);
      const track = score.tracks[on.track];
      const span = findSpan(spans, on.tick - shift);
      if (!off || !track || !span) continue;
      const bars = track.staves.map((s) => s.bars[span.index]).filter((b): b is model.Bar => !!b);
      const found = findBeat(bars, on.tick - shift - span.start, on.noteKey);
      const note = found?.note;
      if (!found || !note || note.string < 1) continue;
      let list = byTrack.get(on.track);
      if (!list) byTrack.set(on.track, (list = []));
      list.push({
        on,
        off,
        string: note.string,
        fret: note.fret,
        rings: on.channel === track.playbackInfo.primaryChannel && !keepsLength(note, found.beat),
        chord: false,
        cap: on.tick + (span.end - span.start),
      });
    }

    let changed = false;
    for (const [t, list] of byTrack) {
      list.sort((a, b) => a.on.tick - b.on.tick);
      // Strummed chords: three or more strings at the same moment.
      for (let i = 0; i < list.length; ) {
        let j = i;
        while (j < list.length && list[j].on.tick === list[i].on.tick) j++;
        if (new Set(list.slice(i, j).map((p) => p.string)).size >= 3) for (let k = i; k < j; k++) list[k].chord = true;
        i = j;
      }
      const restTicks = rests.get(t) ?? [];
      list.forEach((p, i) => {
        if (!p.rings) return;
        let end = p.cap;
        for (let j = i + 1; j < list.length; j++) {
          const q = list[j];
          if (q.on.tick >= end) break;
          if (q.on.tick <= p.on.tick) continue;
          const moved = p.fret > 0 && q.fret > 0 && Math.abs(q.fret - p.fret) >= POSITION_SHIFT;
          if (q.string === p.string || q.chord || moved) {
            end = q.on.tick;
            break;
          }
        }
        const rest = restTicks.find((r) => r > p.on.tick);
        if (rest !== undefined && rest < end) end = rest;
        // Never past the next note-on of the same key and channel, or its note-off would cut that one.
        const next = starts.get(p.on.channel * 128 + p.on.noteKey)?.find((tick) => tick > p.on.tick);
        if (next !== undefined && next < end) end = next;
        if (end > p.off.tick) {
          p.off.tick = end;
          changed = true;
        }
      });
    }
    if (changed) mt.events.sort((a, b) => a.tick - b.tick);
  }
}

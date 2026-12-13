import { describe, expect, it } from 'vitest';
import { crc32, deflateRawSync } from 'node:zlib';
import { Settings } from '@coderline/alphatab';
import { readZipEntry } from '../src/renderer/src/io/zip';
import { parseXml } from '../src/renderer/src/io/xml';
import { TG_QUARTER, readTuxGuitar } from '../src/renderer/src/io/tuxGuitar';
import { importTuxGuitar } from '../src/renderer/src/io/tuxGuitarScore';
import type { Song } from '../src/renderer/src/model/types';

const Q = TG_QUARTER;
const text = (s: string) => new TextEncoder().encode(s);

/** A ZIP archive, written the way TuxGuitar's library does (sizes in the central directory). */
function zip(entries: { name: string; data: Uint8Array; deflate?: boolean }[]): Uint8Array {
  const out: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name);
    const packed = e.deflate ? deflateRawSync(e.data) : Buffer.from(e.data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(e.deflate ? 8 : 0, 8);
    local.writeUInt32LE(crc32(e.data), 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(e.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    const head = Buffer.alloc(46);
    head.writeUInt32LE(0x02014b50, 0);
    head.writeUInt16LE(20, 4);
    head.writeUInt16LE(20, 6);
    head.writeUInt16LE(e.deflate ? 8 : 0, 10);
    head.writeUInt32LE(crc32(e.data), 16);
    head.writeUInt32LE(packed.length, 20);
    head.writeUInt32LE(e.data.length, 24);
    head.writeUInt16LE(name.length, 28);
    head.writeUInt32LE(offset, 42);
    central.push(head, name);
    out.push(local, name, packed);
    offset += 30 + name.length + packed.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...out, dir, end]));
}

const tgZip = (xml: string, version = '2.0') =>
  zip([
    { name: 'version.txt', data: text(`TuxGuitar_file_format ${version}\n`) },
    { name: 'content.xml', data: text(xml), deflate: true },
  ]);

describe('zip and xml readers', () => {
  it('reads stored and deflated entries and reports missing ones', async () => {
    const data = zip([
      { name: 'a.txt', data: text('stored') },
      { name: 'b.txt', data: text('deflated '.repeat(50)), deflate: true },
    ]);
    expect(new TextDecoder().decode((await readZipEntry(data, 'a.txt'))!)).toBe('stored');
    expect(new TextDecoder().decode((await readZipEntry(data, 'b.txt'))!)).toBe('deflated '.repeat(50));
    expect(await readZipEntry(data, 'c.txt')).toBeNull();
    await expect(readZipEntry(text('not a zip'), 'a.txt')).rejects.toThrow(/not a ZIP/);
  });

  it('parses attributes, entities, CDATA and comments, and refuses a DOCTYPE', () => {
    const root = parseXml(`<?xml version="1.0"?><!-- c --><a x="1 &amp; 2" y='&#65;'><b/><c>t&lt;<![CDATA[<raw>]]></c></a>`);
    expect(root.attrs).toEqual({ x: '1 & 2', y: 'A' });
    expect(root.children.map((c) => c.name)).toEqual(['b', 'c']);
    expect(root.children[1].text).toBe('t<<raw>');
    expect(() => parseXml('<!DOCTYPE a [<!ENTITY x "y">]><a/>')).toThrow(/DOCTYPE/);
    expect(() => parseXml('<a><b></a>')).toThrow(/mismatched/);
    expect(() => parseXml('<a>')).toThrow(/unclosed/);
  });
});

// ---- Format 2.x ----

const dur = (value: number, extra = '', enters = 1, times = 1) =>
  `<duration value="${value}"${extra}><divisionType enters="${enters}" times="${times}"/></duration>`;
const voice = (d: string, notes = '') => `<voice>${d}${notes}</voice>`;
const rest = (d: string) => `<voice empty="false">${d}</voice>`;
const none = `<voice empty="true">${dur(4)}</voice>`;
const beat = (start: number, v0: string, v1 = none, extra = '') => `<TGBeat><preciseStart>${start}</preciseStart>${extra}${v0}${v1}</TGBeat>`;
const note = (string: number, fret: number, attrs = '', inner = '') => `<note string="${string}" value="${fret}"${attrs}>${inner}</note>`;
const channel = (id: number, bank: number, program: number, name: string, extra = '') =>
  `<TGChannel><id>${id}</id><bank>${bank}</bank><program>${program}</program><volume>127</volume><balance>64</balance><chorus>0</chorus><reverb>0</reverb><phaser>0</phaser><tremolo>0</tremolo><name>${name}</name>${extra}</TGChannel>`;

/** Four bars: 4/4, 4/4 with a repeat, 3/4 at 140, then 3/4 again. */
function songXml(): string {
  const headers = [
    `<TGMeasureHeader><timeSignature numerator="4" denominator="4"/><tempo>100</tempo><repeatOpen/><marker R="1" G="2" B="3">Verse</marker></TGMeasureHeader>`,
    `<TGMeasureHeader><repeatClose>1</repeatClose><repeatAlternative><alternative>1</alternative></repeatAlternative></TGMeasureHeader>`,
    `<TGMeasureHeader><timeSignature numerator="3" denominator="4"/><tempo>140</tempo><tripletFeel>eighth</tripletFeel></TGMeasureHeader>`,
    `<TGMeasureHeader/>`,
  ].join('');
  const e = (n: number) => 5 * Q + (n * Q) / 3; // the six triplet eighths of bar 2
  const chord = `<chord><name>Em</name><firstFret>1</firstFret>${['0', '0', '0', '2', '2', '0', ''].map((f) => `<string>${f}</string>`).join('')}</chord>`;
  const bend = `<bend><point position="0" value="0"/><point position="6" value="4"/><point position="12" value="4"/></bend>`;
  const guitar = `<TGTrack><name>Rhythm</name><channelId>2</channelId><offset>2</offset><color R="10" G="20" B="30"/>${[64, 59, 55, 50, 45, 40, 35]
    .map((s) => `<TGString>${s}</TGString>`)
    .join('')}<TGLyric from="1">Hel-lo  world</TGLyric>
    <TGMeasure><clef>treble</clef><keySignature>1</keySignature>
      ${beat(Q, voice(dur(4), note(1, 5, ' velocity="111"', bend)), none, chord)}
      ${beat(2 * Q, voice(dur(4), note(7, 0, '', '<palmMute/>')))}
      ${beat(3 * Q, voice(dur(4), note(2, 3, '', '<hammer/>')))}
      ${beat(4 * Q, voice(dur(4), note(2, 5)))}
    </TGMeasure>
    <TGMeasure>
      ${[0, 1, 2, 3, 4, 5].map((i) => beat(e(i), voice(dur(8, '', 3, 2), note(3, i)))).join('')}
      ${beat(7 * Q, voice(dur(2), note(3, 7, ' tiedNote="true"')))}
    </TGMeasure>
    <TGMeasure>
      ${beat(9 * Q, voice(dur(2, ' dotted="dotted"'), note(4, 12, '', '<harmonic data="0" type="N.H"/>')))}
      ${beat(10 * Q, `<voice empty="true">${dur(4)}</voice>`, voice(dur(4), note(6, 3)))}
    </TGMeasure>
    <TGMeasure>${beat(12 * Q, rest(dur(2, ' dotted="dotted"')))}</TGMeasure>
  </TGTrack>`;
  const drums = `<TGTrack><name>Drums</name><channelId>1</channelId>${'<TGString>0</TGString>'.repeat(6)}
    <TGMeasure>${[0, 1, 2, 3].map((i) => beat((1 + i) * Q, voice(dur(4), note(1, i % 2 ? 38 : 36)))).join('')}</TGMeasure>
    <TGMeasure>${beat(5 * Q, rest(dur(1)))}</TGMeasure>
    <TGMeasure>${beat(9 * Q, rest(dur(2, ' dotted="dotted"')))}</TGMeasure>
    <TGMeasure>${beat(12 * Q, rest(dur(2, ' dotted="dotted"')))}</TGMeasure>
  </TGTrack>`;
  return `<?xml version="1.0" encoding="UTF-8"?><TuxGuitarFile><TGVersion major="2" minor="0" revision="0"/><TGSong>
    <name>Night &amp; Day</name><artist>The Band</artist><album/><author>A. Author</author><date/><copyright>(c) Me</copyright><writer>W. Riter</writer><transcriber>T. Ranscriber</transcriber><comments/>
    ${channel(1, 128, 0, 'DrumKit', '<TGChannelParameter key="gm-channel-1" value="9"/>')}${channel(2, 0, 29, 'Guitar')}
    ${headers}${guitar}${drums}</TGSong></TuxGuitarFile>`;
}

const open = async (data: Uint8Array, warnings: string[] = []): Promise<Song> => importTuxGuitar(data, new Settings(), warnings);

describe('TuxGuitar 2.x files', () => {
  it('imports the song information and structure', async () => {
    const song = await open(tgZip(songXml()));
    expect(song.meta).toMatchObject({ title: 'Night & Day', artist: 'The Band', music: 'A. Author', words: 'W. Riter', tabber: 'T. Ranscriber', copyright: '(c) Me' });
    expect(song.tempo).toBe(100);
    expect(song.masterBars).toHaveLength(4);
    expect(song.masterBars[0]).toMatchObject({ num: 4, den: 4, key: 1, repeatStart: true, section: 'Verse' });
    // One more pass of the section, played with the first ending.
    expect(song.masterBars[1]).toMatchObject({ repeatEnd: 2, endings: [1] });
    expect(song.masterBars[2]).toMatchObject({ num: 3, den: 4, tempo: 140, tripletFeel: '8th' });
    expect(song.masterBars[3].tempo).toBeUndefined();
    expect(song.tracks.map((t) => t.kind)).toEqual(['guitar', 'drums']);
  });

  it('imports the guitar track: tuning, capo, notes and effects', async () => {
    const t = (await open(tgZip(songXml()))).tracks[0];
    expect(t.tuning).toEqual([64, 59, 55, 50, 45, 40, 35]);
    expect(t.capo).toBe(2);
    expect(t.program).toBe(29);
    expect(t.color).toBe('#0a141e');
    const [b1, b2, b3, b4] = t.bars[0].voices[0].beats;
    // TuxGuitar's string 1 is the highest, as C-Tab's string 0.
    expect(b1.notes[0]).toMatchObject({ string: 0, fret: 5 });
    // alphaTab folds a middle point that is level with the end into a plain bend, as for Guitar Pro files.
    expect(b1.notes[0].bend).toEqual({ kind: 'bend', points: [{ offset: 0, value: 0 }, { offset: 60, value: 4 }] });
    expect(b1.dynamics).toBe('ff');
    expect(b1.chord).toBe('Em');
    expect(t.chords?.Em.frets).toEqual([0, 0, 0, 2, 2, 0, -1]);
    expect(b2.notes[0]).toMatchObject({ string: 6, fret: 0, palmMute: true });
    expect(b3.notes[0].hammer).toBe(true);
    expect(b4.notes[0]).toMatchObject({ string: 1, fret: 5 });
  });

  it('imports tuplets, ties, harmonics and a second voice that starts late', async () => {
    const t = (await open(tgZip(songXml()))).tracks[0];
    const bar2 = t.bars[1].voices[0].beats;
    expect(bar2.slice(0, 6).every((b) => b.duration === 8 && b.tuplet?.[0] === 3 && b.tuplet?.[1] === 2)).toBe(true);
    expect(bar2[6]).toMatchObject({ duration: 2 });
    expect(bar2[6].notes[0].tie).toBe(true);
    const bar3 = t.bars[2];
    expect(bar3.voices[0].beats[0]).toMatchObject({ duration: 2, dots: 1 });
    expect(bar3.voices[0].beats[0].notes[0].harmonic).toBe('natural');
    // The second voice waits a beat: a rest, then its note.
    expect(bar3.voices[1].beats.map((b) => b.notes.length)).toEqual([0, 1]);
    expect(bar3.voices[1].beats[1].notes[0]).toMatchObject({ string: 5, fret: 3 });
    // A voice that says it is a rest becomes a rest.
    expect(t.bars[3].voices[0].beats).toEqual([{ duration: 2, dots: 1, notes: [] }]);
  });

  it('keeps the speed of tremolo picking whatever the length of the beat', async () => {
    // Picking in sixteenths on the first triplet eighth of bar 2, a beat shorter than a quarter.
    const xml = songXml().replace(note(3, 0), note(3, 0, '', '<tremoloPicking duration="16"/>'));
    const t = (await open(tgZip(xml))).tracks[0];
    expect(t.bars[1].voices[0].beats[0]).toMatchObject({ duration: 8, tremolo: 16 });
  });

  it('puts the lyrics on the beats that are played', async () => {
    const t = (await open(tgZip(songXml()))).tracks[0];
    expect(t.lyrics).toEqual([{ startBar: 0, text: 'Hel-lo  world' }]);
  });

  it('imports a drum track by the MIDI key in the fret', async () => {
    const t = (await open(tgZip(songXml()))).tracks[1];
    expect(t.kind).toBe('drums');
    const lanes = t.bars[0].voices[0].beats.map((b) => t.tuning[b.notes[0].string]);
    expect(lanes).toEqual([36, 38, 36, 38]);
  });

  it('warns about a newer minor version and refuses a newer major one', async () => {
    const warnings: string[] = [];
    await open(tgZip(songXml(), '2.1'), warnings);
    expect(warnings.join()).toMatch(/newer TuxGuitar/);
    await expect(open(tgZip(songXml(), '3.0'))).rejects.toThrow(/newer TuxGuitar/);
    await expect(open(tgZip(songXml(), '1.9'))).rejects.toThrow(/not supported/);
  });

  it('refuses archives that are not TuxGuitar files, and XML with a DOCTYPE', async () => {
    await expect(open(zip([{ name: 'other.txt', data: text('x') }]))).rejects.toThrow(/not a TuxGuitar file/);
    await expect(open(tgZip('<!DOCTYPE x [<!ENTITY a "b">]><TuxGuitarFile/>'))).rejects.toThrow(/DOCTYPE/);
    await expect(open(tgZip('<TuxGuitarFile><TGSong/></TuxGuitarFile>'))).resolves.toBeDefined();
    await expect(open(tgZip('<Other/>'))).rejects.toThrow(/not a TuxGuitar file/);
  });

  it('keeps the bars of a track in step with the song', async () => {
    const short = songXml().replace(/<TGMeasure>[^]*?<\/TGMeasure>\s*<\/TGTrack><TGTrack><name>Drums/, '</TGTrack><TGTrack><name>Drums');
    await expect(open(tgZip(short))).rejects.toThrow(/damaged/);
  });
});

// ---- Formats 1.x ----

/** Writes what Java's DataOutputStream does: big-endian numbers, strings as a length and UTF-16. */
class Out {
  private bytes: number[] = [];
  u8(...v: number[]) {
    for (const x of v) this.bytes.push(x & 255);
    return this;
  }
  i16(v: number) {
    return this.u8(v >> 8, v);
  }
  i32(v: number) {
    return this.u8(v >> 24, v >> 16, v >> 8, v);
  }
  chars(s: string) {
    for (const c of s) this.i16(c.charCodeAt(0));
    return this;
  }
  str8(s: string) {
    return this.u8(s.length).chars(s);
  }
  str32(s: string) {
    return this.i32(s.length).chars(s);
  }
  done() {
    return new Uint8Array(this.bytes);
  }
}

// Beat, voice and note flags of the binary format.
const NEXT = 0x01;
const VOICE = 0x10;
const CHANGES = 0x20;
const NOTES = 0x01;
const DURATION = 0x02;
const EFFECT = 0x04;
const VELOCITY = 0x08;

/** A 4/4 bar: a two-note chord (ff, the second palm muted), a bent note, then a half rest. */
function guitarBar(o: Out) {
  o.u8(0x01 | 0x02); // a clef and a key signature follow the beats
  o.u8(NEXT | VOICE | CHANGES, NOTES | DURATION).u8(0, 4); // beat 1: a quarter
  o.u8(NEXT | VELOCITY, 3, 2, 111); // fret 3 on string 2, velocity 111; another note follows
  o.u8(EFFECT, 0, 3, 0x00, 0x20, 0x00); // fret 0 on string 3, with the effect bits 0x002000 (palm mute)
  o.u8(NEXT | VOICE).u8(0, 4); // beat 2: the voice keeps its flags, so the duration comes again
  o.u8(EFFECT, 5, 1, 0x00, 0x00, 0x01, 3, 0, 0, 6, 4, 12, 4); // fret 5 on string 1, a bend through (0,0) (6,4) (12,4)
  o.u8(VOICE | CHANGES, DURATION).u8(0, 2); // beat 3: no notes, a half
  o.u8(1, 1); // treble clef, G major
}

/** A bar with one whole rest. */
function restBar(o: Out) {
  o.u8(0);
  o.u8(VOICE | CHANGES, DURATION).u8(0, 1);
}

/** A TuxGuitar 1.5 file: a guitar with lyrics and a capo, in two bars with a repeat. */
function binary15(): Uint8Array {
  const o = new Out();
  o.str8('TuxGuitar File Format - 1.5');
  for (const s of ['Binary Song', 'The Band', 'The Album', 'An Author', '', '(c) Me', 'A Writer', 'A Transcriber']) o.str8(s);
  o.str32('Some comments');
  o.u8(1); // one channel
  o.i16(7).u8(0, 25, 127, 64, 0, 0, 0, 0).str8('Guitar').i16(1).str8('gm-channel-1').str32('0');
  o.i16(2); // two bars
  o.u8(0x01 | 0x02 | 0x04 | 0x20).u8(4, 0, 4).i16(120).str8('Intro').u8(1, 2, 3); // 4/4, 120, repeat open, a marker
  o.u8(0x08).i16(1); // repeat close, once more
  o.u8(1); // one track
  o.u8(0x04).str8('Lead').i16(7); // with lyrics
  guitarBar(o);
  restBar(o);
  o.u8(6, 64, 59, 55, 50, 45, 40).u8(24 + 2).u8(255, 128, 0); // six strings, offset 2, orange
  o.i16(1).str32('la la');
  return o.done();
}

/** A TuxGuitar 1.2 file: the channel is part of the track, a drum track in one bar. */
function binary12(): Uint8Array {
  const o = new Out();
  o.str8('TuxGuitar File Format - 1.2');
  for (const s of ['Old Song', '', '', '', '', '', '', '']) o.str8(s);
  o.str32('');
  o.i16(1).u8(0x01 | 0x02).u8(3, 0, 4).i16(90); // 3/4 at 90
  o.u8(1);
  o.u8(0).str8('Kit').u8(9, 9, 0, 100, 64, 0, 0, 0, 0); // on MIDI channel 10 (index 9)
  o.u8(0);
  o.u8(VOICE | CHANGES, NOTES | DURATION).u8(0, 4);
  o.u8(0, 36, 1); // a kick: fret 36 on string 1
  o.u8(6, 0, 0, 0, 0, 0, 0).u8(24).u8(10, 20, 30);
  return o.done();
}

describe('TuxGuitar 1.x binary files', () => {
  it('imports a 1.5 file', async () => {
    const song = await open(binary15());
    expect(song.meta).toMatchObject({ title: 'Binary Song', artist: 'The Band', music: 'An Author', words: 'A Writer', tabber: 'A Transcriber', notes: 'Some comments' });
    expect(song.tempo).toBe(120);
    expect(song.masterBars[0]).toMatchObject({ num: 4, den: 4, repeatStart: true, section: 'Intro', key: 1 });
    expect(song.masterBars[1].repeatEnd).toBe(2);
    const t = song.tracks[0];
    expect(t).toMatchObject({ name: 'Lead', kind: 'guitar', tuning: [64, 59, 55, 50, 45, 40], capo: 2, program: 25, color: '#ff8000' });
    const [chord, bent, rest] = t.bars[0].voices[0].beats;
    expect(chord).toMatchObject({ duration: 4, dynamics: 'ff' });
    // TuxGuitar's strings 2 and 3 are C-Tab's strings 1 and 2.
    expect(chord.notes.map((n) => [n.string, n.fret])).toEqual([[1, 3], [2, 0]]);
    expect(chord.notes.find((n) => n.fret === 0)?.palmMute).toBe(true);
    expect(bent.notes[0]).toMatchObject({ string: 0, fret: 5, bend: { kind: 'bend' } });
    expect(bent.dynamics).toBeUndefined(); // the velocity carries over: still ff
    expect(rest).toEqual({ duration: 2, notes: [] });
    expect(t.bars[1].voices[0].beats).toEqual([{ duration: 1, notes: [] }]);
    expect(t.lyrics).toEqual([{ startBar: 0, text: 'la la' }]);
  });

  it('imports a 1.2 file with the channel inside the track', async () => {
    const song = await open(binary12());
    expect(song.tempo).toBe(90);
    expect(song.masterBars[0]).toMatchObject({ num: 3, den: 4 });
    const t = song.tracks[0];
    expect(t.kind).toBe('drums');
    expect(t.tuning[t.bars[0].voices[0].beats[0].notes[0].string]).toBe(36);
  });

  it('refuses files of other versions and files that are cut short', async () => {
    await expect(open(new Out().str8('TuxGuitar File Format - 1.0').str8('x').done())).rejects.toThrow(/not supported/);
    await expect(open(new Out().str8('TuxGuitar File Format - 2.0').done())).rejects.toThrow(/newer TuxGuitar/);
    const whole = binary15();
    await expect(open(whole.slice(0, whole.length >> 1))).rejects.toThrow(/damaged/);
    await expect(open(new Uint8Array([1, 2, 3]))).rejects.toThrow(/not a TuxGuitar file/);
    await expect(open(new Uint8Array(0))).rejects.toThrow(/not a TuxGuitar file/);
  });

  it('reads both formats into the same plain structure', async () => {
    const a = await readTuxGuitar(binary15());
    expect(a.tracks[0].measures[0].beats.map((b) => b.start)).toEqual([0, Q, 2 * Q]);
    const b = await readTuxGuitar(tgZip(songXml()));
    expect(b.tracks[0].measures[0].beats.map((x) => x.start)).toEqual([0, Q, 2 * Q, 3 * Q]);
  });
});

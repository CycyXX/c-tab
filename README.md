# C-Tab

A keyboard-driven tab and notation editor for guitar (6/7/8 strings), bass (4/5/6 strings) and drums.
Notes are entered as tab and shown as standard notation at the same time, and the song plays back so you can compare it with your recording.

## Running

```
npm install
npm run dev        # start the app with hot reload
npm test           # unit tests
npm run typecheck
npm run dist       # build the Windows installer into release/
```

`npm run dist` creates `release/C-Tab-Setup-<version>.exe`. The installer registers `.ctab` files, so double-clicking a song opens it in C-Tab.

The first `npm run dev`, `build` or `dist` downloads the built-in SoundFont (MuseScore_General.sf3, ~40 MB) into `src/renderer/public/sounds/`. It is too large to commit, so it is cached there and checked against a SHA-256 checksum. If the download fails, the app falls back to alphaTab's small Sonivox bank.

## Writing a song

1. **File → New** (Ctrl+N) and pick a template, for example *Metal: 2× 7-string + 5-string bass + drums*. You can also add tracks later with **+ Add** in the sidebar.
2. Double-click a track (or press F7) to set its strings, tuning (presets or any pitch per string), capo, sound and staff view. When you change the tuning of a track that already has notes, you choose whether to keep the pitches (notes are re-fretted) or keep the frets.
3. Press F5 to set the title, artist, tempo and other song details.
4. Move with the arrow keys and type fret numbers. Two digits typed quickly make one fret (1, 2 → 12). Choose the duration first with Ctrl+1…7 or + / −.
5. A new note or rest that is longer than the space left in the bar is shortened to the longest length that fits (a whole note after a quarter in 4/4 becomes a dotted half); the length you picked stays for the next bar. If a bar is too short or too long, it is marked and the status bar warns you. Making a note longer with **+** stops at the end of its bar: it takes the next longer value if that fits, otherwise the longest one that does, and the notes after it stay in the bar. When you insert a note (Insert, also in the Edit menu) or pick a longer length with Ctrl+1–7, the notes after it move on into the next bar, tied across the barline where needed.
6. Press F6, or double-click a bar (in the notation or the tab), for bar properties: time signature, key, tempo change, repeats and their count, alternate endings, section name and triplet feel. Time and key changes carry forward until the next change.
7. Press **Enter** to start a new line at the bar under the cursor, and Enter again to remove it. Lines without a break of yours are filled automatically. Breaks are saved with the song and used for print and PDF. Copied bars bring their breaks along, except on the first pasted bar.

### Chords
**Shift+C** names the chord on the beat (or the selected beats) and picks its diagram. Type a name such as Am, F#m7, Cadd9 or D/F#: C-Tab works out playable shapes for the track's tuning and capo and shows them as diagrams, easiest first (open shapes, then barre chords, then higher up the neck). It also offers the shape of the notes already on the beat, and names them when the dialog opens. Pick **No diagram** to show only the name. With **Write the chord's notes** on (the default for an empty beat), the shape's notes go into the beat. Each chord name has one diagram per track; the diagrams are listed at the top of the score, kept in Guitar Pro files and listed in the text tab ("Chords: Am x02210"). Changing the tuning with the pitches kept moves the diagrams too.

### Tools
- **Tuner** (Tools > Tuner, Ctrl+Shift+T) listens to the microphone or audio interface and shows the note, how many cents it is off, and which string of the current track (capo included) it is closest to. The reference pitch (A4 = 440 Hz) can be changed. Windows must allow desktop apps to use the microphone (Settings > Privacy & security > Microphone).
- **Chord Finder** (Tools menu) shows every playable shape of a chord on the current track's tuning and capo. Double-click one to put the chord, its diagram and its notes at the cursor.
- **Scale Finder** (Tools menu) shows a scale on the fretboard: its notes are marked on every string and its root is brighter, while you write. It also lists the scales that fit the selected notes (or the whole track), closest fit first. Hide it with the × above the fretboard.

Every command is also in the menus, the effect palette (its buttons light up for the note under the cursor) and the clickable fretboard at the bottom (Alt+F).

### Layout
- **Panels** can be shown and hidden like in VS Code: the toolbar, the note palette, the side bar (with its Tracks and Sections lists), the fretboard, the mixer and the status bar. Use **View > Panels**, the layout buttons at the right of the toolbar (side bar, fretboard, mixer, and ⋯ for all panels), or the × in a panel's corner. **Ctrl+B** shows or hides the side bar. **Alt+Z** hides every panel to leave the score alone in the window, and brings them back. Drag the side bar's right edge to make it wider or narrower (double-click it for the default width).
- The **page layout** shows the score on A4 sheets, always as wide as a sheet of paper whatever the size of the window, so the lines break as they would when printed. A line of music never runs over two sheets. Show **one page**, **two pages side by side**, or **as many pages as fit** the window (toolbar, or View > Pages Side by Side). The horizontal layout puts the whole song on one long line.
- **Notation size** sets how large the notes are on the sheet (50–150 %, 75 % to start with): smaller notes fit more bars on a line and more lines on a page. Use the "Notes" box in the toolbar, View > Notation Size on the Page, or **Alt+−** / **Alt+=**. The zoom enlarges the sheet and the notes together. A printed page or PDF uses the same size.
- With **tab only**, the rhythm is shown under the tab (stems, beams and flags), so the length of each beat can be read.
- The panels, the layout, the pages option, the notation size and the zoom are kept for the next time you open C-Tab.

### Picking notes
**Ctrl+click** a note in the tab to pick it; Ctrl+click more notes to add them, or a picked one to take it out. The note under the cursor is picked along with the first Ctrl+click. **Ctrl+drag** picks every note in a rectangle (strings and beats). Note commands then apply to the picked notes only: tie (tie a whole chord in one go), let ring, palm mute, accents, vibrato, harmonics, slides, bends, fingering, Delete and transposing. Beat effects (swell, strum, text…) apply to the beats they are in. A plain click, an arrow key or Esc clears them.

### Copy and paste
Select with Shift+arrows, mouse drag or Ctrl+A. If the selection spans several tracks, whole bars are selected.
- **Ctrl+V** overwrites at the cursor. **Ctrl+Shift+V** inserts. Afterwards the cursor is at the end of the pasted part, so pressing Ctrl+V again adds the next copy after it.
- Section markers are not copied: pasted bars bring none, and bars pasted over keep their own.
- **Ctrl+D** repeats the selection, or the current bar if nothing is selected.
- When you paste into a track with a different tuning or string count, the pitches are kept and the notes are re-fretted. Guitar pasted into a bass track moves an octave down, so a 7-string riff lands on the low B of a 5-string bass.

### Playback
- **Space** plays from the start of the bar the cursor is in, or pauses. **Ctrl+Space** plays from the cursor's beat. **Ctrl+L** loops the selection, or the current bar.
- Clicking a bar during playback moves playback to that bar.
- Each note sounds as you enter it, together with the other notes of its chord. The metronome stays silent for these, even when it is on. Turn this off with the 🔉 button or Ctrl+Shift+H.
- **F8 / F9** change the speed (25–200 %). **C** (or Ctrl+M) turns the metronome on and off. It sounds like claves; the first beat of each bar is louder and a little higher. **Ctrl+Shift+M** turns the count-in on and off.
- **Trainer** (Playback > Speed Trainer) loops the selection (or the current bar) and plays each pass a little faster, for example from 60 % up to 100 % in 5 % steps.
- **Focus** plays the track the cursor is in at full volume and the other tracks quieter, so you can hear your part in the band.
- While playing, the bar number and a light for each beat show in the top right corner of the score.
- The sidebar has mute, solo, volume and pan for each track. The **Mixer** (Alt+X, or the Mixer button above the tracks) shows every track side by side with its volume fader, pan, mute/solo, amp drive, double, reverb, delay and EQ. Changes are heard at once, also during playback; double-click a control to reset it.
- **Amp drive** (guitar and bass tracks, in the mixer and the track dialog) puts a guitar amp and speaker cabinet after the sound: from a warm edge at low settings through crunch to high gain distortion. The level stays about the same as you turn it up. Use it with a clean guitar sound for distorted tones without a special sound bank.
- **Ref** attaches a recording of your song (mp3/wav/ogg/flac/m4a). It plays in sync with the tab and follows the speed setting without changing pitch. Set the offset to where bar 1 starts. The crossfader balances recording and tab. If the recording speeds up or slows down (a live band), press **Ctrl+T** while playing each time you hear a new bar start; when playback stops, the recording is stretched between the tapped bars to follow the tab.
- The built-in sound bank is MuseScore General. You can load any other GM SoundFont (.sf2/.sf3) in **Preferences** (Ctrl+,).
- Each track has its own **Reverb** and **Delay** (with a delay time that follows the tempo: 1/2, dotted 1/4, 1/4, 1/4 triplet, dotted 1/8, 1/8, 1/8 triplet or 1/16), and a three-band **EQ** (Low shelf at 200 Hz, Mid at 1 kHz, High shelf at 3 kHz, ±12 dB; double-click a slider or press Flat to reset). The sound bank is too bright, so on guitar and bass tracks the High band's 0 dB already means 12 dB less treble than the raw samples; +12 dB gives the raw sound. Drums keep their full highs at 0 dB. Guitar and bass tracks also have **Double**: the right side plays a second, slightly looser take (18–26 ms late, drifting slowly), like two recorded guitars panned apart. Use it on distorted rhythm guitars. Set them in the track dialog (double-click the track or F7). You hear changes at once, also during playback. New tracks start with 25 % reverb, no delay and a flat EQ. A gentle compressor and a limiter on the whole mix keep it together and stop clipping. None of this affects the reference recording.
- New guitar tracks use the Clean Guitar sound. Change it under **Sound** in the track dialog. The built-in bank's Clean Guitar has a harsh, fizzy top end, so C-Tab softens it a little above 2.5 kHz and rolls it off above 7 kHz (before the track's own EQ).
- **Let ring** (track dialog): notes keep sounding after their written length, like on a real guitar, until the same string is played again, a chord of three or more strings is strummed, the fretting hand moves four frets or more (fretted notes only), a rest, or one bar at most. Palm-muted, dead and staccato notes and notes with bends, slides or vibrato keep their length. It is on by default for the nylon, steel, jazz and clean guitar sounds and off for the others. The tab itself does not change.
- Vibrato keeps a natural speed (about 5.5 cycles per second, wide vibrato 4.5) at any tempo; it is set from the song's starting tempo.
- **Humanize** (on by default, in Preferences) plays the tab more like a person: small variations in timing and loudness, stronger notes on the beat, softer upstrokes and palm mutes, and chords strummed across the strings. Each song always plays back with the same variations. MIDI export is not humanized.

### Files
- `.ctab` is readable JSON. The song is autosaved every 30 s and offered for recovery after a crash.
- **Import Guitar Pro** (Ctrl+I): .gp3, .gp4, .gp5, .gpx, .gp, and MusicXML
- **Export Guitar Pro** (.gp, for Guitar Pro 7/8 and MuseScore). C-Tab's effects, let ring and the reference recording are not included.
- **Export MIDI**
- **Export Text Tab** (.txt): plain ASCII tab of every track, with the spacing following the rhythm. **Edit > Copy as Text Tab** copies the selected bars (or the bar at the cursor) for pasting into a forum post or chat.
- **Print / PDF** (Ctrl+P): the current track or all tracks, portrait or landscape

## Keyboard shortcuts

Press F1 or `?` in the app for the full list; click Change next to a command to give it other keys (saved in the settings). Ctrl+Shift+P finds any command by typing part of its name.

| Action | Keys |
|---|---|
| Move beat / string / bar | ← → / ↑ ↓ / Ctrl+← → |
| Previous / next track | Ctrl+↑ ↓ |
| Start / end of bar, song | Home / End, Ctrl+Home / Ctrl+End |
| Fret | 0–9 |
| Duration whole … 64th | Ctrl+1 … Ctrl+7, or + / − |
| Dot, triplet, tuplet… | `.`, T, Shift+T |
| Rest, fill bar with rests (with bars selected: R makes each selected bar one bar-long rest, asking first if notes would be replaced; Shift+R fills each one) | R, Shift+R |
| Voice 1 / 2 | Alt+V |
| Tie | Shift+L |
| Grace note: add one before the beat (type its fret next), or press on a grace note to make it normal | Shift+G |
| Hammer-on/pull-off, slide, bend | H, S, B (press S again: shift slide, which picks the target note, then slide out down / up) |
| Slide into the note from below (press again: from above, then none). It sounds like a grace note: a short glide just before the beat that lands on the note on the beat | I |
| Vibrato, wide vibrato | V, Shift+V |
| Palm mute, let ring | P, L |
| Dead, ghost, tap | X, G, Shift+P |
| Accent, heavy accent, staccato | A, Shift+A, Shift+S |
| Natural / pinch harmonic | N, Shift+N |
| Text, chord and diagram, dynamics | Shift+X, Shift+C, D |
| Strum down / up, pick up / down, tremolo | Ctrl+Shift+D / U, U / Shift+U, Shift+O |
| Move note to the neighbouring string, same pitch | Alt+↑ ↓ |
| Transpose by a semitone / an octave | Ctrl+Shift+↑ ↓ / Shift+PgUp PgDn |
| Delete note / delete beat / insert beat | Del / Ctrl+Del / Insert |
| Insert bar / append bar / delete bar | Ctrl+Insert / Ctrl+Shift+Enter / Ctrl+Shift+Del |
| Repeat start / end, section marker | Ctrl+Shift+R / Ctrl+Alt+R, Shift+M |
| Segno, Coda, Fine, D.C. / D.S. jumps, pickup bar | in Bar properties (F6); playback follows the jumps |
| Fermata | Shift+F |
| Crescendo / decrescendo hairpin over the selected beats (playback gets louder or softer, to the next dynamics marking) | < / > |
| Whammy bar: dive, dip, pre-dive, pull up | W |
| Volume swell: the selected beats fade in from silence, like turning up the volume knob or pedal after the pick (again to remove). A chord tied on into the next beats or bars swells once, over its whole length | Shift+W |
| Fingering of the note (fretting hand T 1 2 3 4, picking hand p i m a c) | F |
| Rasgueado (flamenco strumming patterns, played back) | Note menu |
| Gradual tempo change (accel. / rit.) to the next tempo change | in Bar properties (F6): "then gradually to" |
| Lyrics of the current track (verses; syllables with -, two spaces skip a note) | Ctrl+Shift+L |
| Line break (bar starts a new line) | Enter |
| Bar, track, song properties | F6, F7, F5 |
| Copy, cut, paste, paste-insert, duplicate | Ctrl+C, X, V, Shift+V, D |
| Undo / redo | Ctrl+Z / Ctrl+Y |
| Play from the current bar / pause, play from cursor, loop | Space, Ctrl+Space, Ctrl+L |
| Sync the recording: a bar starts now (while playing) | Ctrl+T |
| Hear notes while editing on/off | Ctrl+Shift+H |
| Metronome, count-in, slower / faster | C, Ctrl+Shift+M, F8 / F9 |
| Tab + notation / tab / notation | Alt+1 / 2 / 3 |
| Page / horizontal layout, all tracks | Alt+4 / 5, Alt+M |
| Side bar, fretboard, mixer, all panels | Ctrl+B, Alt+F, Alt+X, Alt+Z |
| Zoom | Ctrl+= / Ctrl+− / Ctrl+0 |
| Notation size on the page (smaller / larger) | Alt+− / Alt+= |

## Limitations
- Staves without tablature (MusicXML, piano, vocals) are imported onto a standard guitar or bass tuning; notes that don't fit are left out.
- A fermata is shown but playback keeps the note's written length.
- With tab only (no standard notation), fingering shows above single notes only (the fretting-hand finger if set), not on chords.
- Hairpins change the loudness in steps of the dynamics levels (one step per beat at most).
- Editing during playback stops playback. Pan changes take effect after the next edit.
- All drum tracks play on the General MIDI drum channel, so their mute, solo and effects act on all drum tracks together.
- The reference recording only opens network paths (\servershare) that you picked in C-Tab, not ones a song file points to.

## Credits
Rendering, playback and Guitar Pro import use [alphaTab](https://www.alphatab.net/) (MPL-2.0).
The built-in sound bank is MuseScore_General 0.2 (MIT), based on FluidR3 by Frank Wen and FluidR3Mono by Michael Cowgill, adapted by S. Christian Collins. See `src/renderer/public/sounds/MuseScore_General_License.md`.

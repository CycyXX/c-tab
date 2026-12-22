# C-Tab

A keyboard-driven tab and notation editor for guitar (6, 7 and 8 strings), bass (4, 5 and 6 strings) and drums, for Windows, macOS and Linux (one shared code base).

You type fret numbers into the tab and C-Tab writes the standard notation with them. The song plays back with a built-in sound bank, amp, effects and mixer, so you can hear your parts together and compare them with a recording of your band.

![C-Tab with the example song: the rhythm guitar part with its chord diagrams, the track and section lists, and the fretboard](docs/screenshots/editor.png)

## Features

- **Tab and notation together**: tab, notation or both, on A4 pages as they will print, or as one long line.
- **Fast entry from the keyboard**: arrow keys and fret numbers, with a shortcut for every duration and technique. The note palette, the menus and a clickable fretboard do the same with the mouse.
- **Guitar techniques**: bends, slides, hammer-ons and pull-offs, vibrato, harmonics, palm mutes, let ring, tapping, whammy bar, volume swells, grace notes, tremolo picking, rasgueado and more. All of them are played back.
- **Chords**: type a chord name and C-Tab finds playable shapes for your tuning and capo, with diagrams.
- **Song structure**: sections, repeats with alternate endings, D.C./D.S./Coda jumps, tempo changes and gradual accel./rit.
- **Playback and mixer**: volume, pan, amp drive, double-tracking, reverb, delay and EQ per track. Metronome, count-in, loops, a speed trainer and a focus mode for your own part.
- **Play along with a recording**: attach an mp3/wav/ogg/flac/m4a of your song. It plays in time with the tab and follows the playback speed.
- **Tools**: tuner, chord finder and scale finder.
- **Files**: imports Guitar Pro (.gp3 to .gp), TuxGuitar (.tg) and MusicXML, and exports Guitar Pro, MIDI, plain text tab and PDF.

## Install

Download the file for your system from the [latest release](../../releases/latest) and install it as shown below. To build it yourself instead, see [Building from source](#building-from-source).

| System | File |
|---|---|
| Windows 10 and 11 (64-bit) | `C-Tab-Setup-<version>.exe` |
| macOS with Apple silicon (M1 and later) | `C-Tab-<version>-arm64.dmg` |
| macOS with an Intel processor | `C-Tab-<version>-x64.dmg` |
| Fedora, RHEL, openSUSE and other RPM systems | `C-Tab-<version>-x86_64.rpm` |
| Ubuntu, Debian, Arch and any other Linux | `C-Tab-<version>-x86_64.AppImage` |

C-Tab is not signed, so Windows and macOS warn you the first time you open it.

### Windows

1. Run `C-Tab-Setup-<version>.exe`.
2. If Windows shows "Windows protected your PC", click **More info**, then **Run anyway**.
3. Follow the installer. It installs for your user only (no administrator rights needed), lets you pick the folder, and adds C-Tab to the Start menu and the desktop.

Double-clicking a `.ctab` file opens it in C-Tab. To uninstall, use **Settings → Apps → Installed apps → C-Tab**.

### macOS

1. Open the `.dmg` and drag **C-Tab** to **Applications**.
2. Open C-Tab from Applications. macOS refuses the first time because the app is not signed: open **System Settings → Privacy & Security**, scroll down to the message about C-Tab and click **Open Anyway**. (On macOS 14 and older, right-click the app and choose **Open** instead.)
3. If macOS says the app "is damaged and can't be opened", remove the download flag in Terminal, then open it again:

   ```
   xattr -dr com.apple.quarantine /Applications/C-Tab.app
   ```

The tuner asks for microphone access the first time you use it. On macOS, shortcuts use the Command key where this document says Ctrl. To uninstall, drag C-Tab from Applications to the Trash.

### Linux: RPM (Fedora and others)

```
sudo dnf install ./C-Tab-<version>-x86_64.rpm
```

On openSUSE use `sudo zypper install ./C-Tab-<version>-x86_64.rpm`. C-Tab then appears in the applications menu, and `.ctab` files open in it. To uninstall: `sudo dnf remove c-tab`.

### Linux: AppImage (any distribution)

```
chmod +x C-Tab-<version>-x86_64.AppImage
./C-Tab-<version>-x86_64.AppImage
```

AppImages need FUSE 2: `sudo dnf install fuse-libs` on Fedora, `sudo apt install libfuse2t64` on Ubuntu 24.04 and later (`libfuse2` on older versions and Debian). The AppImage does not add C-Tab to the applications menu or register `.ctab` files. To uninstall, delete the file.

### Updating

C-Tab does not update itself. To update, download the new version from the [latest release](../../releases/latest) and install it over the old one, in the same way as above:

- **Windows**: run the new `C-Tab-Setup-<version>.exe`. It replaces the installed version.
- **macOS**: drag the new C-Tab to Applications and choose **Replace**. macOS may ask you to confirm opening it again (step 2 above).
- **RPM**: `sudo dnf install ./C-Tab-<new version>-x86_64.rpm` upgrades the installed package.
- **AppImage**: replace the old file with the new one.

Your settings, recent files, key bindings and the autosaved song are kept: they are stored outside the program, in `%APPDATA%\C-Tab` (Windows), `~/Library/Application Support/C-Tab` (macOS) or `~/.config/C-Tab` (Linux). Your `.ctab` songs are never touched.

## The example song

[examples/Night Drive.ctab](examples/Night%20Drive.ctab) is a short song in E minor for four tracks: lead guitar, rhythm guitar, bass and drums. Open it with **File → Open** (Ctrl+O) and press **Space** to hear it. It shows most of what C-Tab can write and play:

- **Intro**: harmonics that fade in (volume swell) over an arpeggio that rings.
- **Verse**: open chords with diagrams and pick strokes, and a melody with lyrics, a slide and a hammer-on. It repeats, with a first and a second ending.
- **Chorus**: palm-muted power chords with accents, a drum fill with a crescendo, and *f* dynamics.
- **Solo**: triplets with pull-offs, bends with vibrato, a bend and release, a pinch harmonic, a grace note that slides in, a tapped note and a whammy bar dip. Copied from the verse and the chorus, so the other tracks repeat their parts.
- **Outro**: the intro arpeggio again, slowing down from 96 to 72 bpm (rit.) to a held chord with a fermata.

![All four tracks of the chorus with the mixer open](docs/screenshots/all-tracks-mixer.png)

## Quick start

1. **File → New** (Ctrl+N) and pick a template, for example *Metal: 2× 7-string + 5-string bass + drums*. **+ Add** in the side bar adds more tracks.
2. Double-click a track (or press **F7**) to set its strings, tuning, capo, sound and effects.
3. Press **F5** for the song's title, artist and tempo.
4. Choose a duration (**Ctrl+1** whole … **Ctrl+7** 64th, or **+** / **−**), move with the arrow keys and type fret numbers.
5. Press **Space** to listen.
6. **Ctrl+S** saves the song as a `.ctab` file.

Press **F1** or **?** in the app for every shortcut, or **Ctrl+Shift+P** to find any command by name.

## Writing tab

- Two digits typed quickly make one fret (1, 2 → 12). The duration you choose applies to the next notes you enter.
- A new note or rest that is longer than the space left in the bar is shortened to the longest length that fits (a whole note after a quarter in 4/4 becomes a dotted half). The length you picked stays for the next bar.
- A bar that is too short or too long is marked, and the status bar warns you.
- **+** makes a note longer, but only up to the end of its bar: it takes the next longer value if that fits, otherwise the longest one that does, and the notes after it stay in the bar. Inserting a note (**Insert**) or choosing a longer length with **Ctrl+1–7** pushes the following notes into the next bar, tied across the barline where needed.
- **F6**, or a double-click on a bar (in the notation or the tab), opens the bar properties: time signature, key, tempo change, repeats, alternate endings, section name, swing feel and jumps. Time and key changes and the swing feel carry on until the next change.
- **Enter** starts a new line at the bar under the cursor; Enter again removes the break. Lines without a break of yours are filled automatically. Breaks are saved with the song and used when printing.
- **Swing** (blues shuffle): **Alt+S** turns it on from the bar with the cursor (or the first selected bar) and off again. It carries on until a bar that sets another feel. For the strength, or for sixteenths, choose the swing feel in the bar properties (F6) or, for the whole song, in the song properties (F5). *Swing* plays the second note of each pair of eighths as the last third of the beat (2:1); *hard swing* plays it dotted (3:1). Every note on an off-beat moves, also in syncopations and over ties; triplets stay as written. Swing is in the MIDI export, and the Guitar Pro files keep it.
- Palm mute (**P**) and let ring (**L**) apply to the whole beat, like in Guitar Pro. Other note effects apply to the note under the cursor.

### Picking notes

**Ctrl+click** a note in the tab to pick it; Ctrl+click more notes to add them, or a picked one to take it out. The note under the cursor is picked along with the first one. **Ctrl+drag** picks every note in a rectangle of strings and beats.

Note commands then apply to the picked notes only: tie (a whole chord in one go), let ring, palm mute, accents, vibrato, harmonics, slides, bends, fingering, Delete and transposing. Beat effects (swell, strum, text…) apply to the beats the notes are in. A plain click, an arrow key or **Esc** clears the picked notes.

### Copy and paste

Select with **Shift+arrows**, by dragging with the mouse, or with **Ctrl+A**. A selection over several tracks always takes whole bars.

- **Ctrl+V** pastes over the music at the cursor, **Ctrl+Shift+V** inserts it. The cursor then goes to the end of the pasted part, so pressing Ctrl+V again adds the next copy after it.
- **Ctrl+D** repeats the selection, or the current bar, right after itself.
- Bars pasted over keep their place in the song's structure: their section marker, repeat signs, alternate endings, jumps, tempo changes and double bar stay. The time and key signatures come with the pasted music. Inserted bars bring the copied bars' repeats and tempo changes, but no section marker.
- Pasting into a track with another tuning or string count keeps the pitches and finds new frets. Guitar pasted into a bass track moves an octave down, so a 7-string riff lands on the low B of a 5-string bass.
- **Edit → Copy as Text Tab** copies the selected bars as plain text, for a forum post or a chat.

### Chords

**Shift+C** names the chord on the beat (or the selected beats) and chooses its diagram. Type a name such as Am, F#m7, Cadd9 or D/F#: C-Tab works out playable shapes for the track's tuning and capo and shows them as diagrams, easiest first (open shapes, then barre chords, then higher up the neck). It also offers the shape of the notes already on the beat, and names them when the dialog opens. Choose **No diagram** to show the name only. With **Write the chord's notes** on (the default for an empty beat), the shape's notes go into the beat.

Each chord name has one diagram per track. The diagrams are listed at the top of the score, kept in Guitar Pro files and listed in the text tab ("Chords: Am x02210"). Changing the tuning with the pitches kept moves the diagrams too.

![The chord dialog offering shapes for C, with the one saved for the song first](docs/screenshots/chord-dialog.png)

## Tools

- **Tuner** (Tools → Tuner, Ctrl+Shift+T) listens to the microphone or audio interface and shows the note, how many cents it is off, and which string of the current track (capo included) it is closest to. The reference pitch (A4 = 440 Hz) can be changed. The system must allow C-Tab to use the microphone: Windows (Settings → Privacy & security → Microphone), macOS (System Settings → Privacy & Security → Microphone). On Linux, PipeWire or PulseAudio provides it.
- **Chord Finder** (Tools menu) shows every playable shape of a chord for the current track's tuning and capo, starting with the chord at the cursor. Double-click a shape to put the chord, its diagram and its notes at the cursor.
- **Scale Finder** (Tools menu) shows a scale on the fretboard while you write: its notes on every string, the root brighter. It also lists the scales that fit the selected notes (or the whole track), closest fit first. Hide it with the × above the fretboard.

![Chord Finder](docs/screenshots/chord-finder.png)

![E minor pentatonic on the fretboard under the guitar solo](docs/screenshots/scale-fretboard.png)

## Layout

- **Panels** can be shown and hidden as in VS Code: the toolbar, the note palette, the side bar (with its Tracks and Sections lists), the fretboard, the mixer and the status bar. Use **View → Panels**, the layout buttons at the right of the toolbar, or the × in a panel's corner. **Ctrl+B** shows or hides the side bar, **Alt+Z** hides every panel to leave the score alone in the window (and brings them back). Drag the side bar's right edge to change its width; double-click it for the default.
- The **page layout** shows the score on A4 sheets, as wide as a sheet of paper whatever the size of the window, so lines break as they will when printed. A line of music never runs over two sheets. Show one page, two pages side by side, or as many as fit the window. The **horizontal layout** puts the whole song on one long line.
- **Notation size** sets how large the notes are on the sheet (50–150 %, 75 % to start with): smaller notes fit more bars on a line and more lines on a page. Use the "Notes" box in the toolbar, View → Notation Size on the Page, or **Alt+−** / **Alt+=**. The zoom enlarges the sheet and the notes together. Printing and PDF use the same size.
- **All tracks** (Alt+M) shows every track in one score; otherwise only the track with the cursor is shown.
- With **tab only**, the rhythm is shown under the tab (stems, beams and flags).
- The panels, layout, pages, notation size and zoom are kept for the next time you open C-Tab.

## Playback

- **Space** plays from the start of the bar with the cursor, or pauses. **Ctrl+Space** plays from the cursor's beat. **Ctrl+L** loops the selection, or the current bar. Clicking a bar during playback moves playback there.
- While playing, the bar number and a light for each beat show in the top right corner of the score.
- Each note sounds as you enter it, together with the other notes of its chord. Turn this off with the 🔉 button or **Ctrl+Shift+H**.
- **F8** / **F9** change the speed (25–200 %).
- **C** (or Ctrl+M) turns the metronome on and off. It sounds like claves; the first beat of each bar is louder and a little higher. **Ctrl+Shift+M** turns the count-in on and off.
- **Speed Trainer** (Playback menu) loops the selection, or the current bar, and plays each pass a little faster, for example from 60 % up to 100 % in steps of 5 %.
- **Focus** plays the track with the cursor at full volume and the other tracks quieter, so you can hear your part in the band.
- Playback follows repeats, alternate endings and D.C./D.S./Coda jumps, and tempo changes, including gradual ones.
- **Humanize** (on by default, in Preferences) plays the tab more like a person: small variations in timing and loudness, stronger notes on the beat, softer upstrokes and palm mutes, and chords strummed across the strings. A song always plays with the same variations. MIDI export is not humanized.
- **Let ring** (track dialog): notes keep sounding after their written length, as on a real guitar, until the same string is played again, a chord of three or more strings is strummed, the fretting hand moves four frets or more (fretted notes only), a rest comes, or for one bar at most. Palm-muted, dead and staccato notes and notes with bends, slides or vibrato keep their length. It is on by default for the nylon, steel, jazz and clean guitar sounds. The tab itself does not change.
- Vibrato keeps a natural speed (about 5.5 cycles per second, wide vibrato 4.5) at any tempo, set from the song's starting tempo.

### Mixer and sound

- The side bar has mute, solo, volume and pan for each track. The **Mixer** (Alt+X, or the Mixer button above the tracks) shows every track side by side with its volume, pan, mute/solo, amp drive, double, reverb, delay and EQ. Changes are heard at once, also during playback. Double-click a control to reset it.
- **Amp drive** (guitar and bass) puts a guitar amp and speaker cabinet after the sound, from a warm edge through crunch to high-gain distortion, at about the same level. Use it with the clean guitar sound for distorted tones without a special sound bank.
- **Double** (guitar and bass): the right side plays a second, slightly looser take (18–26 ms late, drifting slowly), like two recorded guitars panned apart. Use it on distorted rhythm guitars.
- **Reverb**, and **Delay** with a time that follows the tempo (1/2, dotted 1/4, 1/4, 1/4 triplet, dotted 1/8, 1/8, 1/8 triplet or 1/16).
- **EQ** with three bands: low shelf at 200 Hz, mid at 1 kHz and high shelf at 3 kHz, ±12 dB each (double-click a slider or press Flat to reset). The sound bank is bright, so on guitar and bass tracks the high band's 0 dB already takes 12 dB of treble off the raw samples; +12 dB gives the raw sound. Drums keep their full highs at 0 dB.
- New tracks start with 25 % reverb, no delay and a flat EQ. New guitar tracks use the Clean Guitar sound, which C-Tab softens a little above 2.5 kHz and rolls off above 7 kHz (before the track's own EQ). Change the sound under **Sound** in the track dialog.
- A gentle compressor and a limiter on the whole mix keep it together and stop clipping.
- The built-in sound bank is MuseScore General. You can load any other General MIDI SoundFont (.sf2/.sf3) in **Preferences** (Ctrl+,).

### Playing along with a recording

**Ref** attaches a recording of your song (mp3, wav, ogg, flac or m4a). It plays in time with the tab and follows the speed setting without changing pitch. Set the offset to where bar 1 starts; the crossfader balances recording and tab. None of the track effects apply to it.

If the band speeds up or slows down, press **Ctrl+T** while playing each time you hear a new bar start. When playback stops, the recording is stretched between the tapped bars to follow the tab.

## Files

- **`.ctab`** is C-Tab's own format, readable JSON. The song is saved automatically every 30 seconds and offered for recovery after a crash.
- **Import Guitar Pro / TuxGuitar** (Ctrl+I): .gp3, .gp4, .gp5, .gpx, .gp, MusicXML and TuxGuitar's .tg files (the XML format of TuxGuitar 1.6 and later, and the binary one of 1.1 to 1.5; older files need a pass through TuxGuitar first). You can also drop a file on the window or pass it on the command line. TuxGuitar's capo/offset setting becomes the capo; a negative offset (transposition) is not kept.
- **Export Guitar Pro**: a .gp file for Guitar Pro 7/8 and MuseScore. C-Tab's effects, let ring and the reference recording are not included.
- **Export MIDI**.
- **Export Text Tab** (.txt): plain ASCII tab of every track, with the spacing following the rhythm, and the chords and lyrics.
- **Print / PDF** (Ctrl+P): the current track or all tracks, A4 or Letter, portrait or landscape, greyscale (the default) or color. Every page has the song and instrument at the bottom left and the page number at the bottom right.

## Keyboard shortcuts

Press **F1** or **?** in the app for the full list. Click **Change** next to a command to give it other keys (they are saved in the settings).

| Action | Keys |
|---|---|
| Move beat / string / bar | ← → / ↑ ↓ / Ctrl+← → |
| Previous / next track | Ctrl+↑ ↓ |
| Start / end of bar, of song | Home / End, Ctrl+Home / Ctrl+End |
| Fret | 0–9 |
| Duration whole … 64th | Ctrl+1 … Ctrl+7, or + / − |
| Dot, triplet, other tuplet | `.`, T, Shift+T |
| Rest; fill the bar with rests | R, Shift+R |
| Rests over selected bars (one bar-long rest each, asks first if notes would be replaced; Shift+R fills each one) | R, Shift+R |
| Voice 1 / 2 | Alt+V |
| Tie | Shift+L |
| Grace note before the beat (type its fret next); on a grace note: make it a normal note | Shift+G |
| Hammer-on / pull-off, slide, bend | H, S, B |
| Slide types (press S again): shift slide, then slide out down / up | S |
| Slide into the note from below (again: from above, then none). It sounds like a grace note that glides onto the note on the beat | I |
| Vibrato, wide vibrato | V, Shift+V |
| Palm mute, let ring | P, L |
| Dead, ghost, tap | X, G, Shift+P |
| Accent, heavy accent, staccato | A, Shift+A, Shift+S |
| Natural / pinch harmonic | N, Shift+N |
| Text, chord and diagram, dynamics | Shift+X, Shift+C, D |
| Strum down / up, pick down / up, tremolo picking | Ctrl+Shift+D / U, U / Shift+U, Shift+O |
| Move the note to the neighbouring string, same pitch | Alt+↑ ↓ |
| Transpose by a semitone / an octave | Ctrl+Shift+↑ ↓ / Shift+PgUp PgDn |
| Delete note / delete beat / insert beat | Del / Ctrl+Del / Insert |
| Insert bar / append bar / delete bar | Ctrl+Insert / Ctrl+Shift+Enter / Ctrl+Shift+Del |
| Repeat start / end, section marker | Ctrl+Shift+R / Ctrl+Alt+R, Shift+M |
| Swing (shuffle) on / off from this bar | Alt+S |
| Segno, Coda, Fine, D.C. / D.S. jumps, pickup bar | Bar properties (F6) |
| Gradual tempo change (accel. / rit.) to the next tempo change | Bar properties (F6): "then gradually to" |
| Fermata | Shift+F |
| Crescendo / decrescendo over the selected beats (louder or softer up to the next dynamics marking) | < / > |
| Whammy bar: dive, dip, pre-dive, pull up | W |
| Volume swell: the selected beats fade in from silence (again to remove). A chord tied into the next beats swells once over its whole length | Shift+W |
| Fingering (fretting hand T 1 2 3 4, picking hand p i m a c) | F |
| Rasgueado (flamenco strumming patterns) | Note menu |
| Lyrics of the current track (verses; syllables with -, two spaces skip a note) | Ctrl+Shift+L |
| Line break (the bar starts a new line) | Enter |
| Keep on line (the bar stays on the line of the bar before it; with bars selected, they stay on one line) | Shift+Enter |
| Bar, track, song properties | F6, F7, F5 |
| Copy, cut, paste, paste-insert, repeat | Ctrl+C, Ctrl+X, Ctrl+V, Ctrl+Shift+V, Ctrl+D |
| Undo / redo | Ctrl+Z / Ctrl+Y |
| Play from the current bar / pause, play from the cursor, loop | Space, Ctrl+Space, Ctrl+L |
| Sync the recording: a bar starts now (while playing) | Ctrl+T |
| Hear notes while editing on / off | Ctrl+Shift+H |
| Metronome, count-in, slower / faster | C, Ctrl+Shift+M, F8 / F9 |
| Tab + notation / tab / notation | Alt+1 / 2 / 3 |
| Page / horizontal layout, all tracks | Alt+4 / 5, Alt+M |
| Side bar, fretboard, mixer, all panels | Ctrl+B, Alt+F, Alt+X, Alt+Z |
| Zoom | Ctrl+= / Ctrl+− / Ctrl+0 |
| Notation size on the page (smaller / larger) | Alt+− / Alt+= |
| Find a command | Ctrl+Shift+P |

## Limitations

- Staves without tablature (MusicXML, piano, vocals) are imported onto a standard guitar or bass tuning; notes that do not fit are left out.
- A fermata is shown, but playback keeps the note's written length.
- With tab only (no notation), fingering shows above single notes only (the fretting-hand finger if set), not on chords.
- Hairpins change the loudness in steps of the dynamics levels (one step per beat at most).
- Editing during playback stops playback. Pan changes take effect after the next edit.
- All drum tracks play on the General MIDI drum channel, so their mute, solo and effects act on all drum tracks together.
- In Guitar Pro files, a dynamics marking equal to the one before it (such as the first *f*) is not kept, and grace notes come back as eighths.
- The reference recording only opens network paths (\\\\server\\share) that you chose in C-Tab, not ones a song file points to.

## Development

C-Tab is an Electron app written in TypeScript with React. [alphaTab](https://www.alphatab.net/) draws the score, plays it and reads Guitar Pro files.

### Building from source

`npm run dist` builds the package for the system it runs on, so build the Windows installer on Windows, the DMG on a Mac and the Linux packages on Linux. The first build needs an internet connection: it downloads Electron and the built-in SoundFont.

**1. Install the tools.** You need Git and Node.js 26 (the version in `.nvmrc`; with [nvm](https://github.com/nvm-sh/nvm) or [fnm](https://github.com/Schniz/fnm), `nvm use` or `fnm use` picks it up).

| System | Install |
|---|---|
| Windows | [Git for Windows](https://git-scm.com/download/win) and Node.js 26 from [nodejs.org](https://nodejs.org/). Run the commands below in PowerShell. |
| macOS | `xcode-select --install` (for Git), then Node.js 26 from [nodejs.org](https://nodejs.org/) or with nvm / fnm. |
| Fedora | `sudo dnf install git nodejs26 nodejs26-npm rpm-build libxcrypt-compat` |
| Ubuntu, Debian | `sudo apt install git rpm`, then Node.js 26 with nvm or fnm. |

On Linux, `rpm-build` / `rpm` (and `libxcrypt-compat` on Fedora) are needed because `npm run dist` also builds the .rpm.

**2. Get the code and build.**

```
git clone https://github.com/CycyXX/c-tab.git
cd c-tab
npm install
npm run dist
```

**3. Install the package** from the `release/` folder, as described in [Install](#install):

| System | Built files |
|---|---|
| Windows | `release\C-Tab-Setup-<version>.exe` |
| macOS | `release/C-Tab-<version>-arm64.dmg` and `release/C-Tab-<version>-x64.dmg` |
| Linux | `release/C-Tab-<version>-x86_64.rpm` and `release/C-Tab-<version>-x86_64.AppImage` |

To update a build from source, get the new code and build again, then install the new package over the old one:

```
git pull
npm install
npm run dist
```

`npm run dist:win`, `dist:mac` and `dist:linux` pick a target explicitly. The [GitHub Actions workflow](.github/workflows/build.yml) builds all three systems on every push and keeps the packages as artifacts of the run.

### Other commands

```
npm run dev         # start the app with hot reload
npm test            # unit tests (vitest)
npm run typecheck
npm run build       # build into out/ (without packaging)
```

The first `dev`, `build` or `dist` downloads the built-in SoundFont (MuseScore_General.sf3, about 40 MB) into `src/renderer/public/sounds/`. It is too large to commit, so it is cached there and checked against a SHA-256 checksum. If the download fails, the app falls back to alphaTab's small Sonivox bank.

### Publishing a release

1. Raise the version: `npm version patch --no-git-tag-version` (this updates `package.json` and `package-lock.json`).
2. Commit and push.
3. Push a tag named after the new version, for example `git tag v0.1.46 && git push origin v0.1.46`.

The workflow then builds all three systems and publishes a GitHub Release with that name. It attaches the Windows installer, both macOS DMGs, the RPM and the AppImage, so users can download them from the [Releases](../../releases) page. If the tag does not match the version in `package.json`, the release is not published.

### Code layout

| Folder | Contents |
|---|---|
| `src/main` | Electron main process: window, menus, file access (the only place with per-OS code) |
| `src/renderer/src/model` | The song model (`types.ts`, saved as `.ctab`), durations, tunings, chords, scales |
| `src/renderer/src/editor` | Editor commands, undo/redo store, selection, clipboard |
| `src/renderer/src/engine` | Conversion to and from alphaTab, playback, effects, humanize |
| `src/renderer/src/io` | `.ctab`, Guitar Pro, TuxGuitar (`tuxGuitar.ts` reads both .tg formats, `tuxGuitarScore.ts` converts them), MIDI and text tab files |
| `src/renderer/src/ui` | React components and dialogs |
| `tests` | Unit tests, including one that opens and exports the example song |
| `examples` | The example song |

### Running from the command line

A song given on the command line opens at startup: `npx electron . "examples/Night Drive.ctab"` (after `npm run build`).

For scripted runs and screenshots, the unpackaged app reads these environment variables. They use a separate settings folder in the temp directory, so they never touch your own settings, recent files or autosave:

- `CTAB_EVAL=<file.js>`: runs the script in the window once it has loaded; `window.__ctab` gives access to the editor state and commands.
- `CTAB_SCREENSHOT=<file.png>`: saves a screenshot of the window afterwards.
- `CTAB_DELAY=<ms>`: how long to wait after loading (2500 ms by default).
- `CTAB_KEEP_OPEN=1`: keeps the app open instead of quitting.

The screenshots in this README were taken this way.

## License

C-Tab is released under the [MIT License](LICENSE).

## Credits

Rendering, playback and Guitar Pro import use [alphaTab](https://www.alphatab.net/) (MPL-2.0).
The TuxGuitar importer follows the file format of [TuxGuitar](https://github.com/helge17/tuxguitar) (LGPL); it contains no TuxGuitar code.
The built-in sound bank is MuseScore_General 0.2 (MIT), based on FluidR3 by Frank Wen and FluidR3Mono by Michael Cowgill, adapted by S. Christian Collins. See `src/renderer/public/sounds/MuseScore_General_License.md`.

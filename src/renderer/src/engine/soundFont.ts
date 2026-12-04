import type { AlphaTabApi } from '@coderline/alphatab';

/** Shipped bank (downloaded at build time by scripts/fetch-soundfont.mjs). */
const BUILT_IN = 'sounds/MuseScore_General.sf3';
/** alphaTab's own small bank, used when the shipped one is missing. */
const FALLBACK = 'soundfont/sonivox.sf2';

/** SoundFont generator 48: initialAttenuation, in centibels. */
const GEN_INITIAL_ATTENUATION = 48;

/**
 * Most SoundFonts are voiced on FluidSynth / E-mu hardware, which apply only 40 % of the
 * initialAttenuation generator. alphaTab applies all of it, so sounds with a lot of attenuation
 * (MuseScore_General's distortion guitar: 20 dB) come out far too quiet against the others.
 * Scales every initialAttenuation value in the preset and instrument generator lists in place.
 * Returns the number of values changed.
 */
export function scaleAttenuation(data: Uint8Array, factor = 0.4): number {
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const id = (o: number) => String.fromCharCode(data[o], data[o + 1], data[o + 2], data[o + 3]);
  let changed = 0;
  const walk = (start: number, end: number) => {
    let o = start;
    while (o + 8 <= end) {
      const chunk = id(o);
      const size = dv.getUint32(o + 4, true);
      const body = o + 8;
      if (chunk === 'RIFF' || chunk === 'LIST') walk(body + 4, Math.min(end, body + size));
      else if (chunk === 'pgen' || chunk === 'igen') {
        for (let g = body; g + 4 <= Math.min(end, body + size); g += 4) {
          if (dv.getUint16(g, true) !== GEN_INITIAL_ATTENUATION) continue;
          const v = dv.getInt16(g + 2, true);
          const scaled = Math.round(v * factor);
          if (scaled !== v) {
            dv.setInt16(g + 2, scaled, true);
            changed++;
          }
        }
      }
      o = body + size + (size & 1);
    }
  };
  walk(0, data.length);
  return changed;
}

/** Hands a SoundFont to the synthesizer, with the attenuation correction applied. */
export function loadSoundFontBytes(api: AlphaTabApi, data: Uint8Array) {
  scaleAttenuation(data);
  api.loadSoundFont(data, false);
}

async function fetchBytes(path: string): Promise<Uint8Array | null> {
  try {
    const res = await fetch(new URL(path, document.baseURI).href);
    if (!res.ok) return null;
    return new Uint8Array(await res.arrayBuffer());
  } catch {
    return null;
  }
}

export async function loadBuiltInSoundFont(api: AlphaTabApi) {
  const data = (await fetchBytes(BUILT_IN)) ?? (await fetchBytes(FALLBACK));
  if (data) loadSoundFontBytes(api, data);
  else console.error('No SoundFont could be loaded');
}

/** Loads the SoundFont chosen in the preferences, or the built-in one. */
export async function loadInitialSoundFont(api: AlphaTabApi) {
  const settings = await window.ctab.getSettings();
  const custom = settings.soundFont;
  if (typeof custom === 'string') {
    const f = await window.ctab.readFile(custom);
    if (f) {
      loadSoundFontBytes(api, f.data);
      return;
    }
  }
  await loadBuiltInSoundFont(api);
}

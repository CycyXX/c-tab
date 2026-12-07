import { NOTATION_STEPS } from '../../../shared/view';
import { DURATION_NAMES } from '../model/durations';
import type { DurationValue } from '../model/types';
import { bindingsFor } from './keymap';
import { COMMANDS } from './registry';

/** One row of the command palette: a command, with its argument if it takes one. */
export interface PaletteEntry {
  command: string;
  arg?: unknown;
  label: string;
  group: string;
  keys: string[];
}

/** Commands that are not run from the palette: typing, internal, or needing a value. */
const HIDDEN = new Set(['note.digit', 'file.openPath', 'file.saveAndClose', 'play.speed', 'app.palette', 'edit.escape']);

const DURATIONS: DurationValue[] = [1, 2, 4, 8, 16, 32, 64];

/** Commands that take an argument, offered once per value. */
const VARIANTS: Record<string, { arg: unknown; name: string }[]> = {
  'note.duration': DURATIONS.map((d, i) => ({ arg: i, name: DURATION_NAMES[d] })),
  'view.staff': [
    { arg: 'both', name: 'tab + notation' },
    { arg: 'tab', name: 'tab only' },
    { arg: 'score', name: 'notation only' },
  ],
  'view.layout': [
    { arg: 'page', name: 'page' },
    { arg: 'horizontal', name: 'horizontal' },
  ],
  'view.pages': [
    { arg: 'one', name: 'one page' },
    { arg: 'two', name: 'two pages' },
    { arg: 'fit', name: 'as many as fit' },
  ],
  'view.notation': NOTATION_STEPS.map((s) => ({ arg: s, name: `${Math.round(s * 100)} %` })),
};

export function paletteEntries(): PaletteEntry[] {
  const out: PaletteEntry[] = [];
  for (const [command, def] of Object.entries(COMMANDS)) {
    if (HIDDEN.has(command)) continue;
    const variants = VARIANTS[command];
    if (variants) {
      for (const v of variants)
        out.push({ command, arg: v.arg, label: `${def.label}: ${v.name}`, group: def.group, keys: bindingsFor(command, v.arg) });
    } else out.push({ command, label: def.label, group: def.group, keys: bindingsFor(command) });
  }
  return out;
}

/**
 * How well `query` matches `text`, or -1 when it doesn't: every query character must appear
 * in order. Matches at word starts and runs of consecutive characters rank higher, so "pm"
 * finds "Palm mute" before "Paste (insert) ... m".
 */
export function fuzzyScore(query: string, text: string): number {
  const q = query.toLowerCase().replace(/s+/g, '');
  if (!q) return 0;
  const t = text.toLowerCase();
  // Two ways to place the characters: the first occurrence of each, or preferring word
  // starts ("pm" → "Palm Mute"); the better score counts.
  const score = Math.max(placeScore(q, t, false), placeScore(q, t, true));
  if (score < 0) return -1;
  // Whole-word prefix of the label: the best kind of match.
  return t.startsWith(query.toLowerCase()) ? score + 20 : score;
}

const isWordStart = (t: string, i: number) => i === 0 || /[s/(:–-]/.test(t[i - 1]);

function placeScore(q: string, t: string, preferWordStarts: boolean): number {
  let score = 0;
  let ti = 0;
  let prev = -2;
  for (const ch of q) {
    let i = t.indexOf(ch, ti);
    if (i < 0) return -1;
    if (preferWordStarts && i !== prev + 1) {
      for (let j = i; j >= 0; j = t.indexOf(ch, j + 1))
        if (isWordStart(t, j)) {
          i = j;
          break;
        }
    }
    score += 1 + (isWordStart(t, i) ? 8 : 0) + (i === prev + 1 ? 5 : 0) - Math.min(3, (i - ti) * 0.1);
    prev = i;
    ti = i + 1;
  }
  return score;
}

/** The entries matching `query`, best first; recently used ones first for an empty query. */
export function searchPalette(entries: PaletteEntry[], query: string, recent: string[] = []): PaletteEntry[] {
  const id = (e: PaletteEntry) => `${e.command}|${JSON.stringify(e.arg ?? null)}`;
  if (!query.trim()) {
    const rank = (e: PaletteEntry) => {
      const r = recent.indexOf(id(e));
      return r < 0 ? recent.length : r;
    };
    return [...entries].sort((a, b) => rank(a) - rank(b));
  }
  return entries
    .map((e) => ({ e, s: Math.max(fuzzyScore(query, e.label), fuzzyScore(query, `${e.group} ${e.label}`) - 4) }))
    .filter((x) => x.s >= 0)
    .sort((a, b) => b.s - a.s)
    .map((x) => x.e);
}

export const paletteId = (e: Pick<PaletteEntry, 'command' | 'arg'>) => `${e.command}|${JSON.stringify(e.arg ?? null)}`;

import { Environment, LayoutMode, type model } from '@coderline/alphatab';

/**
 * Bars that stay on the line of the bar before them (page layout), the opposite of a line break.
 *
 * alphaTab has no setting for this, but it keeps the second bar of a double simile with the first
 * one. This hooks into that rule: such a bar cannot start a line, and when a line ends, the width
 * check measures the bar that would come next together with all the bars that stay with it. A
 * group that does not fit on the rest of the line therefore starts the next line together. A
 * group longer than a line is squeezed onto one line.
 */

const noBreaks = new WeakMap<model.Score, ReadonlySet<number>>();

/** Sets the bars (indexes) of the score that stay on the line of the bar before them. */
export function setNoBreaks(score: model.Score, bars: ReadonlySet<number>) {
  if (bars.size) noBreaks.set(score, bars);
  else noBreaks.delete(score);
}

/** The bars of the score that stay on the line of the bar before them. */
export function noBreaksOf(score: model.Score): ReadonlySet<number> {
  return noBreaks.get(score) ?? new Set();
}

// The internals of alphaTab's page layout (1.9) this relies on.
interface Measured {
  masterBar: model.MasterBar;
  lastMasterBarIndex: number;
  /** false: the bar is added to the line without checking its width. */
  canWrap: boolean;
}
interface System {
  measureWidth(m: Measured, pending?: number): number;
}
interface Layout {
  renderer: { score: model.Score | null };
  _allMasterBarRenderers: Measured[];
  _masterBarsAt(index: number, system: System): Measured | null;
  _canWrapBefore(barIndex: number): boolean;
  _detachForeignBars(m: Measured, system: System): void;
}
interface SystemThis extends System {
  layout: Layout;
}

const keeps = (layout: Layout, barIndex: number) => {
  const score = layout.renderer.score;
  return !!score && barIndex > 0 && !!noBreaks.get(score)?.has(barIndex);
};

let patchedSystem = false;

function patchSystem(system: System) {
  if (patchedSystem) return;
  const proto = Object.getPrototypeOf(system) as System;
  const measureWidth = proto.measureWidth;
  if (typeof measureWidth !== 'function') return;
  patchedSystem = true;
  // Measuring the bar after the next one (pending 1) happens when that bar stays with the next
  // one: the bars that stay with it in turn are measured too.
  proto.measureWidth = function (this: SystemThis, m: Measured, pending = 0) {
    let width = measureWidth.call(this, m, pending);
    const layout = this.layout;
    if (pending < 1 || !layout?._allMasterBarRenderers) return width;
    let pos = layout._allMasterBarRenderers.indexOf(m);
    let cur = m;
    let p = pending;
    while (pos >= 0 && keeps(layout, cur.lastMasterBarIndex + 1)) {
      const next = layout._masterBarsAt(++pos, this);
      if (!next) break;
      layout._detachForeignBars(next, this);
      width += measureWidth.call(this, next, ++p);
      cur = next;
    }
    return width;
  };
}

let patchedLayout = false;

function patchLayout(layout: object) {
  if (patchedLayout) return;
  // The prototype that holds the line filling (VerticalLayoutBase).
  let proto = Object.getPrototypeOf(layout) as Layout | null;
  while (proto && !Object.prototype.hasOwnProperty.call(proto, '_canWrapBefore')) proto = Object.getPrototypeOf(proto) as Layout | null;
  if (!proto || typeof proto._masterBarsAt !== 'function') return;
  patchedLayout = true;
  const masterBarsAt = proto._masterBarsAt;
  const canWrapBefore = proto._canWrapBefore;
  proto._masterBarsAt = function (this: Layout, index: number, system: System) {
    const m = masterBarsAt.call(this, index, system);
    if (m && keeps(this, m.masterBar.index)) m.canWrap = false;
    patchSystem(system);
    return m;
  };
  proto._canWrapBefore = function (this: Layout, barIndex: number) {
    return canWrapBefore.call(this, barIndex) && !keeps(this, barIndex);
  };
}

type Factory = { createLayout: (renderer: unknown) => object };
const engines = (Environment as unknown as { layoutEngines?: Map<LayoutMode, Factory> }).layoutEngines;
const page = engines?.get(LayoutMode.Page);
if (page) {
  const createLayout = page.createLayout;
  page.createLayout = (renderer) => {
    const layout = createLayout(renderer);
    patchLayout(layout);
    return layout;
  };
}

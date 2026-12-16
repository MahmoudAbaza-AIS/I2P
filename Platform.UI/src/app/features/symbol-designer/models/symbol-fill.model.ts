/**
 * How a level is drawn inside a fillable shape:
 * - linear: a straight cut (bars, progress bars, capsules, cylinders);
 * - radial: an angular sweep (donuts, gauge arcs, pies);
 * - slant:  along the long edge of an isometric (3D) bar;
 * - stroke: along the line of a stroke-only arc or ring.
 */
export type FillMode = 'linear' | 'radial' | 'slant' | 'stroke';

export type FillDirection = 'right' | 'left' | 'up' | 'down' | 'cw' | 'ccw' | 'forward' | 'back';

export const FILL_DIRECTIONS: Readonly<Record<FillMode, readonly FillDirection[]>> = {
  linear: ['right', 'left', 'up', 'down'],
  radial: ['cw', 'ccw'],
  slant: ['forward', 'back'],
  stroke: ['cw', 'ccw'],
};

/** One coloured share of the fill. Segments stack one after another. */
export interface FillSegment {
  readonly percent: number;
  /** Any SVG paint: `#rrggbb`, or the artwork's own gradient `url(#id)`. */
  readonly color: string;
}

export interface FillSpec {
  readonly mode: FillMode;
  readonly direction: FillDirection;
  readonly segments: readonly FillSegment[];
  readonly showValue: boolean;
  readonly valueColor: string;
}

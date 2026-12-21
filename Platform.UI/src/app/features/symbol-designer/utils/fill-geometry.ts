/**
 * Pure geometry for fillable shapes, computed from attributes only (no DOM
 * layout APIs, so it behaves the same on the canvas and in tests).
 */
import { FillDirection, FillMode } from '../models/symbol-fill.model';
import { Box, Pt, Segment, boundsOf, parsePathData, parsePoints, pointAt } from './path-geometry';
import { num, round } from './svg-dom';
import { applyToPoint, parseTransform } from './transform';

const SAMPLES = 24;
const TAU = Math.PI * 2;
/** An angular gap smaller than this counts as a closed ring. */
const FULL_GAP = (20 * Math.PI) / 180;

export interface OutlinePath {
  readonly segments: readonly Segment[];
  readonly closed: boolean;
}

/** Absolute segments per subpath, in the shape's parent coordinate space. */
export interface Outline {
  readonly subpaths: readonly OutlinePath[];
}

function pathDataOf(el: Element): string | null {
  const n = (a: string) => num(el.getAttribute(a));
  switch (el.localName) {
    case 'path':
      return el.getAttribute('d');
    case 'rect': {
      const [x, y, w, h] = [n('x'), n('y'), n('width'), n('height')];
      return w > 0 && h > 0 ? `M${x} ${y}H${x + w}V${y + h}H${x}Z` : null;
    }
    case 'circle':
    case 'ellipse': {
      const rx = el.localName === 'circle' ? n('r') : n('rx');
      const ry = el.localName === 'circle' ? n('r') : n('ry');
      const [cx, cy] = [n('cx'), n('cy')];
      return rx > 0 && ry > 0
        ? `M${cx} ${cy - ry}A${rx} ${ry} 0 1 1 ${cx} ${cy + ry}A${rx} ${ry} 0 1 1 ${cx} ${cy - ry}Z`
        : null;
    }
    case 'line':
      return `M${n('x1')} ${n('y1')}L${n('x2')} ${n('y2')}`;
    case 'polyline':
    case 'polygon': {
      const pts = parsePoints(el.getAttribute('points'));
      if (pts.length < 2) return null;
      const d = 'M' + pts.map((p) => `${p.x} ${p.y}`).join('L');
      return el.localName === 'polygon' ? d + 'Z' : d;
    }
    default:
      return null;
  }
}

/** The shape a `<use>` points at, else the element itself. */
export function resolveShape(el: Element, root: Element): Element | null {
  if (el.localName !== 'use') return el;
  const href = el.getAttribute('href') ?? el.getAttribute('xlink:href');
  if (!href?.startsWith('#')) return null;
  const id = href.slice(1);
  return Array.from(root.querySelectorAll('[id]')).find((n) => n.getAttribute('id') === id) ?? null;
}

function mapSegment(seg: Segment, map: (p: Pt) => Pt): Segment[] {
  switch (seg.kind) {
    case 'line':
      return [{ kind: 'line', from: map(seg.from), to: map(seg.to) }];
    case 'cubic':
      return [
        { kind: 'cubic', from: map(seg.from), c1: map(seg.c1), c2: map(seg.c2), to: map(seg.to) },
      ];
    case 'quad':
      return [{ kind: 'quad', from: map(seg.from), c: map(seg.c), to: map(seg.to) }];
    case 'arc': {
      // Flattened: an affine transform does not keep the centre parameterization.
      const out: Segment[] = [];
      for (let i = 0; i < SAMPLES; i++) {
        const from = pointAt(seg, i / SAMPLES);
        const mid = pointAt(seg, (i + 0.5) / SAMPLES);
        const to = pointAt(seg, (i + 1) / SAMPLES);
        const c = { x: 2 * mid.x - (from.x + to.x) / 2, y: 2 * mid.y - (from.y + to.y) / 2 };
        out.push({ kind: 'quad', from: map(from), c: map(c), to: map(to) });
      }
      return out;
    }
  }
}

function mapOutline(outline: Outline, map: (p: Pt) => Pt): Outline {
  return {
    subpaths: outline.subpaths.map((s) => ({
      closed: s.closed,
      segments: s.segments.flatMap((seg) => mapSegment(seg, map)),
    })),
  };
}

function transformOutline(outline: Outline, el: Element): Outline {
  const value = el.getAttribute('transform');
  if (!value) return outline;
  const m = parseTransform(value);
  return mapOutline(outline, (p) => applyToPoint(m, p.x, p.y));
}

/** Outline of one shape (or of every shape inside a group); null when it has none. */
export function outlineOf(el: Element, root: Element): Outline | null {
  if (el.localName === 'g') {
    const parts = Array.from(el.children)
      .map((c) => outlineOf(c, root))
      .filter((o): o is Outline => !!o);
    if (!parts.length) return null;
    return transformOutline({ subpaths: parts.flatMap((p) => p.subpaths) }, el);
  }
  const shape = resolveShape(el, root);
  const subpaths = parsePathData(shape ? pathDataOf(shape) : null);
  if (!shape || !subpaths.length) return null;
  let outline: Outline = { subpaths };
  if (el !== shape) {
    outline = transformOutline(outline, shape);
    const [x, y] = [num(el.getAttribute('x')), num(el.getAttribute('y'))];
    if (x || y) outline = mapOutline(outline, (p) => ({ x: p.x + x, y: p.y + y }));
  }
  return transformOutline(outline, el);
}

export function pointsOf(outlines: readonly Outline[]): Pt[] {
  const pts: Pt[] = [];
  for (const o of outlines)
    for (const s of o.subpaths)
      for (const seg of s.segments)
        for (let i = 0; i <= SAMPLES; i++) pts.push(pointAt(seg, i / SAMPLES));
  return pts;
}

export function boxOf(outlines: readonly Outline[]): Box {
  return boundsOf(pointsOf(outlines));
}

/** Painted area (holes and thin outline traces cancel out). */
export function areaOf(outlines: readonly Outline[]): number {
  let total = 0;
  for (const o of outlines) {
    let sum = 0;
    for (const s of o.subpaths) {
      const pts = pointsOf([{ subpaths: [s] }]);
      pts.forEach((p, i) => {
        const q = pts[(i + 1) % pts.length];
        sum += p.x * q.y - q.x * p.y;
      });
    }
    total += Math.abs(sum) / 2;
  }
  return total;
}

// ── Rings and arcs ─────────────────────────────────────────────────────────

export interface Ring {
  readonly center: Pt;
  readonly inner: number;
  readonly outer: number;
}

/** Solve a small dense linear system (Gaussian elimination with pivoting). */
function solve(a: number[][], b: number[]): number[] | null {
  const n = b.length;
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(a[r][col]) > Math.abs(a[pivot][col])) pivot = r;
    if (Math.abs(a[pivot][col]) < 1e-9) return null;
    [a[col], a[pivot]] = [a[pivot], a[col]];
    [b[col], b[pivot]] = [b[pivot], b[col]];
    for (let r = col + 1; r < n; r++) {
      const f = a[r][col] / a[col][col];
      for (let c = col; c < n; c++) a[r][c] -= f * a[col][c];
      b[r] -= f * b[col];
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let sum = b[r];
    for (let c = r + 1; c < n; c++) sum -= a[r][c] * x[c];
    x[r] = sum / a[r][r];
  }
  return x;
}

/** Consecutive curved segments (straight caps split the runs). */
function curvedRuns(outlines: readonly Outline[]): Pt[][] {
  const runs: Pt[][] = [];
  for (const o of outlines)
    for (const s of o.subpaths) {
      let run: Pt[] = [];
      const flush = () => {
        if (run.length) runs.push(run);
        run = [];
      };
      for (const seg of s.segments) {
        if (seg.kind === 'line' || (seg.kind === 'arc' && !seg.center)) flush();
        else for (let i = 0; i <= 6; i++) run.push(pointAt(seg, i / 6));
      }
      flush();
    }
  return runs;
}

const lengthOf = (pts: readonly Pt[]) =>
  pts.reduce((sum, p, i) => (i ? sum + Math.hypot(p.x - pts[i - 1].x, p.y - pts[i - 1].y) : 0), 0);

/**
 * Least-squares fit of several concentric circles: every curved run lies on its
 * own radius but all share one centre (x² + y² = 2ax + 2by + kᵢ). Returns the
 * ring when the fit is tight, else null.
 */
export function fitRing(outlines: readonly Outline[]): Ring | null {
  const all = curvedRuns(outlines);
  const longest = Math.max(0, ...all.map(lengthOf));
  // Short curves are rounded end caps, not part of the ring.
  const runs = all.filter((r) => lengthOf(r) >= longest * 0.25);
  if (!runs.length) return null;
  const n = 2 + runs.length;
  const ata = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  const atb = new Array<number>(n).fill(0);
  // Work relative to the bounds centre to keep the system well conditioned.
  const box = boxOf(outlines);
  const ox = box.minX + box.width / 2;
  const oy = box.minY + box.height / 2;
  runs.forEach((run, k) => {
    for (const p of run) {
      const x = p.x - ox;
      const y = p.y - oy;
      const row = new Array<number>(n).fill(0);
      row[0] = 2 * x;
      row[1] = 2 * y;
      row[2 + k] = 1;
      const rhs = x * x + y * y;
      for (let i = 0; i < n; i++) {
        atb[i] += row[i] * rhs;
        for (let j = 0; j < n; j++) ata[i][j] += row[i] * row[j];
      }
    }
  });
  const sol = solve(ata, atb);
  if (!sol) return null;
  const center = { x: sol[0] + ox, y: sol[1] + oy };
  const dist = (p: Pt) => Math.hypot(p.x - center.x, p.y - center.y);
  for (const run of runs) {
    const mean = run.reduce((s, p) => s + dist(p), 0) / run.length;
    if (run.some((p) => Math.abs(dist(p) - mean) > Math.max(0.6, mean * 0.025))) return null;
  }
  const radii = pointsOf(outlines).map(dist);
  return { center, inner: Math.min(...radii), outer: Math.max(...radii) };
}

/** True for a band (donut, gauge arc), false for a disc, pill or rounded box. */
export function isBand(ring: Ring): boolean {
  const ratio = ring.inner / ring.outer;
  return ratio >= 0.35 && ratio <= 0.98;
}

export interface Sweep {
  /** Radians, clockwise on screen from the positive x axis. */
  readonly start: number;
  readonly sweep: number;
  readonly full: boolean;
}

const norm = (a: number) => ((a % TAU) + TAU) % TAU;

/** Angular extent around `center`: everything except the largest empty gap. */
export function angularExtent(points: readonly Pt[], center: Pt): Sweep {
  const angles = points
    .map((p) => norm(Math.atan2(p.y - center.y, p.x - center.x)))
    .sort((a, b) => a - b);
  let gap = 0;
  let after = 0;
  angles.forEach((a, i) => {
    const next = i + 1 < angles.length ? angles[i + 1] : angles[0] + TAU;
    if (next - a > gap) {
      gap = next - a;
      after = norm(next);
    }
  });
  return gap < FULL_GAP
    ? { start: -Math.PI / 2, sweep: TAU, full: true }
    : { start: after, sweep: TAU - gap, full: false };
}

/** Pie wedge covering `[from, from + sweep]` clockwise. */
export function wedgePath(center: Pt, radius: number, from: number, sweep: number): string {
  const f = (v: number) => round(v, 3);
  const at = (a: number) =>
    `${f(center.x + radius * Math.cos(a))} ${f(center.y + radius * Math.sin(a))}`;
  const r = f(radius);
  if (sweep <= 0) return 'M0 0';
  if (sweep >= TAU - 1e-4) {
    return `M${at(from)}A${r} ${r} 0 1 1 ${at(from + Math.PI)}A${r} ${r} 0 1 1 ${at(from)}Z`;
  }
  const large = sweep > Math.PI ? 1 : 0;
  return `M${f(center.x)} ${f(center.y)}L${at(from)}A${r} ${r} 0 ${large} 1 ${at(from + sweep)}Z`;
}

// ── Isometric bars ─────────────────────────────────────────────────────────

/**
 * Long axis of an isometric (3D) bar: a straight, slanted edge that repeats on
 * at least one parallel side. Points upwards. Null for everything else.
 */
export function slantAxis(outlines: readonly Outline[]): Pt | null {
  const segments = outlines.flatMap((o) => o.subpaths.flatMap((s) => s.segments));
  if (segments.some((s) => s.kind !== 'line')) return null;
  const box = boxOf(outlines);
  const edges = segments
    .map((s) => {
      const up = s.to.y <= s.from.y;
      const x = up ? s.to.x - s.from.x : s.from.x - s.to.x;
      const y = up ? s.to.y - s.from.y : s.from.y - s.to.y;
      return { x, y, len: Math.hypot(x, y) };
    })
    .filter((e) => {
      const angle = Math.abs((Math.atan2(e.y, e.x) * 180) / Math.PI) % 90;
      return angle > 10 && angle < 80 && e.len >= box.width * 0.4;
    })
    .sort((a, b) => b.len - a.len);
  const main = edges[0];
  if (!main) return null;
  const parallel = edges.filter(
    (e) => Math.abs(e.x * main.y - e.y * main.x) / (e.len * main.len) < 0.05,
  );
  return parallel.length >= 2 ? { x: main.x, y: main.y } : null;
}

/** Share (0–1) of the bar axis covered by a drawn level's longest parallel edge. */
export function slantShare(level: readonly Outline[], axis: Pt): number {
  const len = Math.hypot(axis.x, axis.y);
  let best = 0;
  for (const o of level)
    for (const s of o.subpaths)
      for (const seg of s.segments) {
        const x = seg.to.x - seg.from.x;
        const y = seg.to.y - seg.from.y;
        const l = Math.hypot(x, y);
        if (l && Math.abs(x * axis.y - y * axis.x) / (l * len) < 0.05) best = Math.max(best, l);
      }
  return Math.min(1, best / len);
}

// ── Defaults ───────────────────────────────────────────────────────────────

/** Modes that make sense for a container, best first. */
export function modesFor(outlines: readonly Outline[], strokeOnlyLine: boolean): FillMode[] {
  if (strokeOnlyLine) return ['stroke'];
  const ring = fitRing(outlines);
  if (ring && isBand(ring)) return ['radial', 'linear'];
  if (slantAxis(outlines)) return ['slant', 'linear'];
  return ['linear', 'radial'];
}

export function defaultDirection(mode: FillMode, box: Box): FillDirection {
  switch (mode) {
    case 'linear':
      return box.width >= box.height ? 'right' : 'up';
    case 'slant':
      return 'forward';
    default:
      return 'cw';
  }
}

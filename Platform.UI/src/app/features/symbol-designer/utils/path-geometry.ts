/**
 * Pure SVG geometry helpers for part naming: a complete path-data parser
 * (SVG 1.1 / 2 grammar: all commands, relative + absolute, implicit repeats,
 * compact arc flags) producing absolute segments that can be sampled.
 * No DOM geometry APIs are used, so this works in jsdom and in workers.
 */

export interface Pt {
  readonly x: number;
  readonly y: number;
}

export type Segment =
  | { readonly kind: 'line'; readonly from: Pt; readonly to: Pt }
  | { readonly kind: 'cubic'; readonly from: Pt; readonly c1: Pt; readonly c2: Pt; readonly to: Pt }
  | { readonly kind: 'quad'; readonly from: Pt; readonly c: Pt; readonly to: Pt }
  | {
      readonly kind: 'arc';
      readonly from: Pt;
      readonly to: Pt;
      /** Centre parameterization (SVG implementation notes F.6.5); null = degenerate (drawn as a line). */
      readonly center: Pt | null;
      readonly rx: number;
      readonly ry: number;
      readonly phi: number;
      readonly theta: number;
      readonly delta: number;
    };

export interface Subpath {
  readonly start: Pt;
  readonly segments: readonly Segment[];
  readonly closed: boolean;
}

const EPS = 1e-9;
const NUMBER = /[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/y;
const ARGS: Readonly<Record<string, number>> = {
  m: 2,
  l: 2,
  h: 1,
  v: 1,
  c: 6,
  s: 4,
  q: 4,
  t: 2,
  a: 7,
  z: 0,
};

/** Tokenize path data into [command, numbers[]] groups. Stops at the first error (per spec). */
function tokenize(d: string): { cmd: string; args: number[] }[] {
  const out: { cmd: string; args: number[] }[] = [];
  let i = 0;
  const skip = () => {
    while (i < d.length && /[\s,]/.test(d[i])) i++;
  };
  const readNumber = (): number | null => {
    skip();
    NUMBER.lastIndex = i;
    const m = NUMBER.exec(d);
    if (!m) return null;
    i = NUMBER.lastIndex;
    return Number(m[0]);
  };
  const readFlag = (): number | null => {
    skip();
    const c = d[i];
    if (c !== '0' && c !== '1') return null;
    i++;
    return c === '1' ? 1 : 0;
  };

  skip();
  while (i < d.length) {
    const cmd = d[i];
    const lower = cmd.toLowerCase();
    if (!(lower in ARGS)) break;
    i++;
    const n = ARGS[lower];
    if (n === 0) {
      out.push({ cmd, args: [] });
      skip();
      continue;
    }
    // A command letter may be followed by several argument groups (implicit repeats).
    let first = true;
    for (;;) {
      const args: number[] = [];
      for (let k = 0; k < n; k++) {
        const v = lower === 'a' && (k === 3 || k === 4) ? readFlag() : readNumber();
        if (v === null) break;
        args.push(v);
      }
      if (args.length === n) {
        // Extra pairs after a moveto are implicit linetos.
        const c = !first && lower === 'm' ? (cmd === 'm' ? 'l' : 'L') : cmd;
        out.push({ cmd: c, args });
        first = false;
        skip();
        if (i >= d.length || /[a-zA-Z]/.test(d[i])) break;
      } else {
        return out; // malformed: render up to the error, like browsers
      }
    }
  }
  return out;
}

/** SVG arc endpoint → centre parameterization (implementation notes F.6.5 / F.6.6). */
function arcSegment(
  from: Pt,
  rxIn: number,
  ryIn: number,
  angleDeg: number,
  largeArc: number,
  sweep: number,
  to: Pt,
): Segment {
  let rx = Math.abs(rxIn);
  let ry = Math.abs(ryIn);
  const base = { kind: 'arc' as const, from, to, rx, ry, phi: 0, theta: 0, delta: 0 };
  if ((from.x === to.x && from.y === to.y) || rx < EPS || ry < EPS)
    return { ...base, center: null };
  const phi = (angleDeg * Math.PI) / 180;
  const cos = Math.cos(phi);
  const sin = Math.sin(phi);
  const dx = (from.x - to.x) / 2;
  const dy = (from.y - to.y) / 2;
  const x1 = cos * dx + sin * dy;
  const y1 = -sin * dx + cos * dy;
  const lambda = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry);
  if (lambda > 1) {
    const s = Math.sqrt(lambda);
    rx *= s;
    ry *= s;
  }
  const num = rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1;
  const den = rx * rx * y1 * y1 + ry * ry * x1 * x1;
  let coef = Math.sqrt(Math.max(0, num / den));
  if (largeArc === sweep) coef = -coef;
  const cx1 = (coef * rx * y1) / ry;
  const cy1 = (-coef * ry * x1) / rx;
  const center = {
    x: cos * cx1 - sin * cy1 + (from.x + to.x) / 2,
    y: sin * cx1 + cos * cy1 + (from.y + to.y) / 2,
  };
  const angle = (ux: number, uy: number, vx: number, vy: number) =>
    Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
  const ux = (x1 - cx1) / rx;
  const uy = (y1 - cy1) / ry;
  const vx = (-x1 - cx1) / rx;
  const vy = (-y1 - cy1) / ry;
  const theta = angle(1, 0, ux, uy);
  let delta = angle(ux, uy, vx, vy);
  if (!sweep && delta > 0) delta -= 2 * Math.PI;
  if (sweep && delta < 0) delta += 2 * Math.PI;
  return { ...base, rx, ry, phi, theta, delta, center };
}

/** Parse SVG path data into absolute subpaths. Unknown/malformed tails are ignored. */
export function parsePathData(d: string | null | undefined): Subpath[] {
  if (!d) return [];
  const subpaths: Subpath[] = [];
  let segments: Segment[] = [];
  let start: Pt = { x: 0, y: 0 };
  let cur: Pt = { x: 0, y: 0 };
  let open = false;
  let lastCubicCtrl: Pt | null = null;
  let lastQuadCtrl: Pt | null = null;

  const flush = (closed: boolean) => {
    if (open) subpaths.push({ start, segments, closed });
    segments = [];
    open = false;
  };
  const begin = () => {
    if (!open) {
      open = true;
      start = cur;
    }
  };

  for (const { cmd, args } of tokenize(d)) {
    const rel = cmd === cmd.toLowerCase();
    const lower = cmd.toLowerCase();
    const ox = rel ? cur.x : 0;
    const oy = rel ? cur.y : 0;
    let nextCubic: Pt | null = null;
    let nextQuad: Pt | null = null;

    switch (lower) {
      case 'm': {
        flush(false);
        cur = { x: ox + args[0], y: oy + args[1] };
        start = cur;
        open = true;
        break;
      }
      case 'l':
      case 'h':
      case 'v': {
        begin();
        const to =
          lower === 'l'
            ? { x: ox + args[0], y: oy + args[1] }
            : lower === 'h'
              ? { x: ox + args[0], y: cur.y }
              : { x: cur.x, y: oy + args[0] };
        segments.push({ kind: 'line', from: cur, to });
        cur = to;
        break;
      }
      case 'c':
      case 's': {
        begin();
        const c1: Pt =
          lower === 'c'
            ? { x: ox + args[0], y: oy + args[1] }
            : lastCubicCtrl
              ? { x: 2 * cur.x - lastCubicCtrl.x, y: 2 * cur.y - lastCubicCtrl.y }
              : cur;
        const k = lower === 'c' ? 2 : 0;
        const c2 = { x: ox + args[k], y: oy + args[k + 1] };
        const to = { x: ox + args[k + 2], y: oy + args[k + 3] };
        segments.push({ kind: 'cubic', from: cur, c1, c2, to });
        nextCubic = c2;
        cur = to;
        break;
      }
      case 'q':
      case 't': {
        begin();
        const c: Pt =
          lower === 'q'
            ? { x: ox + args[0], y: oy + args[1] }
            : lastQuadCtrl
              ? { x: 2 * cur.x - lastQuadCtrl.x, y: 2 * cur.y - lastQuadCtrl.y }
              : cur;
        const k = lower === 'q' ? 2 : 0;
        const to = { x: ox + args[k], y: oy + args[k + 1] };
        segments.push({ kind: 'quad', from: cur, c, to });
        nextQuad = c;
        cur = to;
        break;
      }
      case 'a': {
        begin();
        const to = { x: ox + args[5], y: oy + args[6] };
        segments.push(arcSegment(cur, args[0], args[1], args[2], args[3], args[4], to));
        cur = to;
        break;
      }
      case 'z': {
        if (open) {
          if (Math.hypot(cur.x - start.x, cur.y - start.y) > EPS) {
            segments.push({ kind: 'line', from: cur, to: start });
          }
          cur = start;
          flush(true);
        }
        break;
      }
    }
    lastCubicCtrl = nextCubic;
    lastQuadCtrl = nextQuad;
  }
  flush(false);
  return subpaths.filter((s) => s.segments.length > 0);
}

/** Point on a segment at parameter t ∈ [0, 1]. */
export function pointAt(seg: Segment, t: number): Pt {
  const u = 1 - t;
  switch (seg.kind) {
    case 'line':
      return { x: u * seg.from.x + t * seg.to.x, y: u * seg.from.y + t * seg.to.y };
    case 'quad':
      return {
        x: u * u * seg.from.x + 2 * u * t * seg.c.x + t * t * seg.to.x,
        y: u * u * seg.from.y + 2 * u * t * seg.c.y + t * t * seg.to.y,
      };
    case 'cubic':
      return {
        x:
          u * u * u * seg.from.x +
          3 * u * u * t * seg.c1.x +
          3 * u * t * t * seg.c2.x +
          t * t * t * seg.to.x,
        y:
          u * u * u * seg.from.y +
          3 * u * u * t * seg.c1.y +
          3 * u * t * t * seg.c2.y +
          t * t * t * seg.to.y,
      };
    case 'arc': {
      if (!seg.center) return pointAt({ kind: 'line', from: seg.from, to: seg.to }, t);
      const a = seg.theta + seg.delta * t;
      const cos = Math.cos(seg.phi);
      const sin = Math.sin(seg.phi);
      const ex = seg.rx * Math.cos(a);
      const ey = seg.ry * Math.sin(a);
      return { x: seg.center.x + cos * ex - sin * ey, y: seg.center.y + sin * ex + cos * ey };
    }
  }
}

export function isCurved(seg: Segment): boolean {
  return seg.kind !== 'line' && !(seg.kind === 'arc' && !seg.center);
}

/** Points on the outline: segment endpoints, plus interior samples of curved segments. */
export function samplePoints(segments: readonly Segment[], perCurve = 4): Pt[] {
  const pts: Pt[] = [];
  for (const seg of segments) {
    pts.push(seg.from);
    if (isCurved(seg)) for (let k = 1; k < perCurve; k++) pts.push(pointAt(seg, k / perCurve));
  }
  if (segments.length) pts.push(segments[segments.length - 1].to);
  return pts;
}

export interface Box {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
  readonly width: number;
  readonly height: number;
}

export function boundsOf(points: readonly Pt[]): Box {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  if (!points.length) return { minX: 0, minY: 0, maxX: 0, maxY: 0, width: 0, height: 0 };
  return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY };
}

/** Algebraic (Kåsa) least-squares circle fit. Null when the points are collinear / too few. */
export function fitCircle(points: readonly Pt[]): { center: Pt; r: number } | null {
  const n = points.length;
  if (n < 3) return null;
  let mx = 0;
  let my = 0;
  for (const p of points) {
    mx += p.x;
    my += p.y;
  }
  mx /= n;
  my /= n;
  let suu = 0;
  let svv = 0;
  let suv = 0;
  let suuu = 0;
  let svvv = 0;
  let suvv = 0;
  let svuu = 0;
  for (const p of points) {
    const u = p.x - mx;
    const v = p.y - my;
    suu += u * u;
    svv += v * v;
    suv += u * v;
    suuu += u * u * u;
    svvv += v * v * v;
    suvv += u * v * v;
    svuu += v * u * u;
  }
  const det = suu * svv - suv * suv;
  if (Math.abs(det) < EPS * Math.max(1, suu * svv)) return null;
  const b1 = (suuu + suvv) / 2;
  const b2 = (svvv + svuu) / 2;
  const uc = (b1 * svv - b2 * suv) / det;
  const vc = (b2 * suu - b1 * suv) / det;
  const r = Math.sqrt(uc * uc + vc * vc + (suu + svv) / n);
  return Number.isFinite(r) ? { center: { x: uc + mx, y: vc + my }, r } : null;
}

/** Parse a `points` attribute (polyline / polygon). Odd trailing coordinates are dropped. */
export function parsePoints(value: string | null | undefined): Pt[] {
  const nums = (value ?? '').match(/[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/g) ?? [];
  const pts: Pt[] = [];
  for (let i = 0; i + 1 < nums.length; i += 2)
    pts.push({ x: Number(nums[i]), y: Number(nums[i + 1]) });
  return pts;
}

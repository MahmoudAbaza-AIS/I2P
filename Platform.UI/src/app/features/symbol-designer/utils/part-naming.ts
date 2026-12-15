/**
 * Automatic, meaningful part names (log D29).
 *
 * Every part gets a language-neutral `PartLabel` describing what it looks like:
 * its shape (from real geometry, not just the tag: a `<path>` that draws a
 * circle is a "circle"), its paint ("red", "outline", "gradient"), group
 * effects ("clipped", "with shadow") and contents ("group · circle ×3").
 * A meaningful name in the source file (`<title>`, `aria-label`,
 * `inkscape:label` or a non-generated `id`) wins over the analysis, so files
 * from any editor name themselves where they can.
 *
 * Pure functions over the SVG DOM; no layout/geometry APIs (jsdom-safe).
 */
import {
  ColorName,
  PartEffect,
  PartLabel,
  PartPaint,
  PartShape,
} from '../models/symbol-part.model';
import { toHexColor } from './color';
import {
  Pt,
  Segment,
  Subpath,
  boundsOf,
  isCurved,
  parsePathData,
  parsePoints,
  pointAt,
  samplePoints,
} from './path-geometry';
import { inlineStyleValue, num } from './svg-dom';

// ── Text rendering ─────────────────────────────────────────────────────────

/** Translator for keys relative to `symbolDesigner.partNames`. */
export type PartNameTranslator = (key: string, params?: Record<string, string | number>) => string;

/**
 * English part-name phrases. Must equal `symbolDesigner.partNames` in en.json
 * (checked by a spec). Used for export, which must not depend on the UI language.
 */
export const EN_PART_NAMES = {
  shapes: {
    circle: 'circle',
    ellipse: 'ellipse',
    ring: 'ring',
    arc: 'arc',
    arcBand: 'arc band',
    sector: 'pie slice',
    circleSegment: 'circle segment',
    square: 'square',
    rectangle: 'rectangle',
    roundedSquare: 'rounded square',
    roundedRectangle: 'rounded rectangle',
    pill: 'pill',
    barHorizontal: 'horizontal bar',
    barVertical: 'vertical bar',
    barDiagonal: 'diagonal bar',
    lineHorizontal: 'horizontal line',
    lineVertical: 'vertical line',
    lineDiagonal: 'diagonal line',
    polyline: 'polyline',
    triangle: 'triangle',
    diamond: 'diamond',
    parallelogram: 'parallelogram',
    trapezoid: 'trapezoid',
    quadrilateral: 'quadrilateral',
    pentagon: 'pentagon',
    hexagon: 'hexagon',
    octagon: 'octagon',
    polygon: 'polygon',
    star: 'star',
    curve: 'curve',
    roundedShape: 'rounded shape',
    teardrop: 'teardrop',
    leaf: 'leaf',
    curvedShape: 'curved shape',
    outlinedText: 'outlined text',
    compound: 'compound shape',
    shape: 'shape',
    image: 'image',
    text: 'text',
    instance: 'instance',
    group: 'group',
  },
  colors: {
    red: 'red',
    orange: 'orange',
    yellow: 'yellow',
    green: 'green',
    teal: 'teal',
    cyan: 'cyan',
    blue: 'blue',
    purple: 'purple',
    pink: 'pink',
    brown: 'brown',
    gray: 'gray',
    black: 'black',
    white: 'white',
  },
  tone: {
    light: 'light {{color}}',
    dark: 'dark {{color}}',
  },
  paint: {
    fill: '{{color}} {{shape}}',
    outline: '{{color}} {{shape}} outline',
    outlinePlain: '{{shape}} outline',
    gradient: '{{color}} gradient {{shape}}',
    gradientPlain: 'gradient {{shape}}',
    pattern: 'patterned {{shape}}',
  },
  counted: {
    polygon: '{{shape}} ({{count}} sides)',
    star: '{{count}}-point {{shape}}',
    compound: '{{shape}} ({{count}} pieces)',
    group: '{{shape}} ({{count}} parts)',
  },
  groups: {
    plain: 'group',
    clip: 'clipped group',
    mask: 'masked group',
    shadow: 'group with shadow',
    blur: 'blurred group',
    filter: 'filtered group',
  },
  repeated: '{{of}} ×{{count}}',
  hollow: '{{shape}} with hole',
  groupOf: '{{shape}} · {{of}} ×{{count}}',
  groupSingle: '{{shape}} · {{inner}}',
  emptyGroup: 'empty {{shape}}',
  instanceOf: 'instance of {{inner}}',
  indexed: '{{name}} {{index}}',
} as const;

function lookup(dict: unknown, key: string): string | null {
  let cur: unknown = dict;
  for (const k of key.split('.')) {
    if (cur === null || typeof cur !== 'object') return null;
    cur = (cur as Record<string, unknown>)[k];
  }
  return typeof cur === 'string' ? cur : null;
}

/** Translator over `EN_PART_NAMES` (same `{{param}}` syntax as Transloco). */
export const englishPartNames: PartNameTranslator = (key, params) =>
  (lookup(EN_PART_NAMES, key) ?? key).replace(/\{\{\s*(\w+)\s*\}\}/g, (_, p: string) =>
    params && p in params ? String(params[p]) : '',
  );

function capitalize(s: string): string {
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

function corePhrase(label: PartLabel, t: PartNameTranslator): string {
  const shape = t(`shapes.${label.shape}`);
  switch (label.shape) {
    case 'group': {
      const noun = t(`groups.${label.effect ?? 'plain'}`);
      if (label.count === 0) return t('emptyGroup', { shape: noun });
      if (label.inner) return t('groupSingle', { shape: noun, inner: phrase(label.inner, t) });
      if (label.of && label.count)
        return t('groupOf', { shape: noun, of: t(`shapes.${label.of}`), count: label.count });
      return label.count ? t('counted.group', { shape: noun, count: label.count }) : noun;
    }
    case 'instance':
      return label.inner ? t('instanceOf', { inner: phrase(label.inner, t) }) : shape;
    case 'compound':
      if (label.of && label.count)
        return t('repeated', { of: t(`shapes.${label.of}`), count: label.count });
      return label.count ? t('counted.compound', { shape, count: label.count }) : shape;
    case 'polygon':
    case 'star':
      return label.count ? t(`counted.${label.shape}`, { shape, count: label.count }) : shape;
    default:
      return label.hollow ? t('hollow', { shape }) : shape;
  }
}

function paintPhrase(core: string, paint: PartPaint | undefined, t: PartNameTranslator): string {
  if (!paint) return core;
  const base = paint.color ? t(`colors.${paint.color}`) : '';
  const color = paint.color && paint.tone ? t(`tone.${paint.tone}`, { color: base }) : base;
  switch (paint.style) {
    case 'fill':
      return color ? t('paint.fill', { color, shape: core }) : core;
    case 'outline':
      return t(color ? 'paint.outline' : 'paint.outlinePlain', { color, shape: core });
    case 'gradient':
      return t(color ? 'paint.gradient' : 'paint.gradientPlain', { color, shape: core });
    case 'pattern':
      return t('paint.pattern', { shape: core });
  }
}

/** Lower-case phrase (used when nesting one label inside another). */
function phrase(label: PartLabel, t: PartNameTranslator): string {
  if (label.text) return label.text;
  return paintPhrase(corePhrase(label, t), label.paint, t);
}

/** Render a label as a display name, e.g. "Cyan arc", "Clipped group (12 parts)", "White line 3". */
export function formatPartLabel(label: PartLabel, t: PartNameTranslator): string {
  const name = phrase(label, t);
  return capitalize(label.index ? t('indexed', { name, index: label.index }) : name);
}

/**
 * Identity of a label for sibling de-duplication: its rendered (English) name
 * without the ordinal, so labels that differ only in unrendered details (e.g. a
 * polyline's segment count) still get numbered apart.
 */
export function labelKey(label: PartLabel): string {
  return formatPartLabel({ ...label, index: undefined }, englishPartNames);
}

// ── Meaningful names from the source file ──────────────────────────────────

/**
 * Ids generated by editors and exporters, which say nothing about the part:
 * Figma (`clip0_827_10592`, `paint3_linear_1_2`, `Vector`, `Group 12`),
 * Inkscape (`path1234`, `g56-7`), Illustrator (`Layer_1`, `_x31_`), our own
 * deterministic ids (`p-0-3`), POC ids (`element-1a2b3c4d`) and hashes.
 */
const GENERATED_IDS: readonly RegExp[] = [
  /^p-\d+(-\d+)*$/,
  /^(element|part)-[\w-]+$/,
  /^(clip|paint|filter|mask|pattern|image|stroke|path|shadow|effect|frame|gradient|linear|radial)\d+(_[a-z]+)*(_\d+)+$/i,
  /^(vector|path|group|g|rect(angle)?|ellipse|circle|line|polygon|polyline|star|layer|frame|union|subtract|intersect|exclude|shape|mask( group)?|image|img|svg|object|outline|stroke|fill|copy|use|symbol|defs|text|tspan|calque|ebene|capa)([\s_-]*(\d+|copy))*$/i,
  /^_?x?\d+(_\d+)*_?$/i,
  /_x[0-9a-f]{2}_/i,
  /^[0-9a-f]{6,}$/i,
  /^[0-9a-f]{8}-[0-9a-f]{4}-/i,
  /^[^a-z؀-ۿ]*$/i,
];

export function isGeneratedId(id: string): boolean {
  const v = id.trim();
  return v.length < 2 || GENERATED_IDS.some((re) => re.test(v));
}

/** "pump_body-left" / "pumpBodyLeft" → "Pump body left". */
export function humanizeName(raw: string): string {
  const s = raw
    .trim()
    .replace(/^[_\-.\s]+|[_\-.\s]+$/g, '')
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .replace(/[_\-.\s]+/g, ' ')
    .trim();
  // Words split out of camelCase / snake_case read as a sentence ("motorFanBlade" →
  // "Motor fan blade"); a name the author already spaced keeps its casing ("PLC Rack").
  const spaced = /\s/.test(raw.trim());
  const lowered = spaced
    ? s
    : s
        .split(' ')
        .map((w, i) => (i > 0 && /^[A-Z][a-z]+$/.test(w) ? w.toLowerCase() : w))
        .join(' ');
  const short = lowered.length > 40 ? lowered.slice(0, 39).trimEnd() + '…' : lowered;
  return capitalize(short);
}

/** A human-given name carried by the element itself, if any. */
export function sourceName(el: Element): string | null {
  for (const child of Array.from(el.children)) {
    if (child.localName === 'title') {
      const text = (child.textContent ?? '').trim();
      if (text) return humanizeName(text);
    }
  }
  for (const attr of ['aria-label', 'inkscape:label']) {
    const v = el.getAttribute(attr)?.trim();
    if (v && !isGeneratedId(v)) return humanizeName(v);
  }
  const id = el.getAttribute('id');
  return id && !isGeneratedId(id) ? humanizeName(id) : null;
}

// ── Colour names ───────────────────────────────────────────────────────────

/** Nearest basic colour name (+ light/dark tone) for a `#rrggbb` colour. */
export function colorName(hex: string): { color: ColorName; tone?: 'light' | 'dark' } | null {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!m) return null;
  const [r, g, b] = [m[1], m[2], m[3]].map((h) => parseInt(h, 16) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  const tone = (light: number, dark: number) =>
    l >= light ? ('light' as const) : l <= dark ? ('dark' as const) : undefined;

  if (s < 0.12 || d < 0.06) {
    if (l <= 0.12) return { color: 'black' };
    if (l >= 0.92) return { color: 'white' };
    return { color: 'gray', tone: tone(0.7, 0.3) };
  }
  let h = 0;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  h = (h * 60 + 360) % 360;

  if (h >= 15 && h < 45 && l < 0.4) return { color: 'brown' };
  const color: ColorName =
    h < 12 || h >= 345
      ? 'red'
      : h < 40
        ? 'orange'
        : h < 66
          ? 'yellow'
          : h < 165
            ? 'green'
            : h < 180
              ? 'teal'
              : h < 200
                ? 'cyan'
                : h < 255
                  ? 'blue'
                  : h < 290
                    ? 'purple'
                    : 'pink';
  return { color, tone: tone(0.78, 0.32) };
}

// ── Paint ──────────────────────────────────────────────────────────────────

const PAINT_PROPS = ['fill', 'fill-opacity', 'stroke', 'stroke-width', 'stroke-opacity'] as const;
type PaintProp = (typeof PAINT_PROPS)[number];
type InheritedPaint = Readonly<Record<PaintProp, string | null>>;

/** Per-build lookups and memos (one breakdown = one context). */
export interface NamingContext {
  readonly root: Element;
  readonly byId: ReadonlyMap<string, Element>;
  readonly inherited: Map<Element, InheritedPaint>;
  readonly gradients: Map<Element, ReturnType<typeof colorName>>;
}

export function namingContext(root: Element): NamingContext {
  const byId = new Map<string, Element>();
  for (const el of Array.from(root.querySelectorAll('[id]'))) {
    const id = el.getAttribute('id');
    if (id && !byId.has(id)) byId.set(id, el);
  }
  return { root, byId, inherited: new Map(), gradients: new Map() };
}

function ownProp(el: Element, name: string): string | null {
  const v = inlineStyleValue(el, name) ?? el.getAttribute(name);
  return v && v.trim() !== 'inherit' ? v.trim() : null;
}

/** Inherited paint properties, resolved top-down once per element and memoized. */
function inheritedPaint(el: Element, ctx: NamingContext): InheritedPaint {
  const hit = ctx.inherited.get(el);
  if (hit) return hit;
  const parent =
    el === ctx.root || !el.parentElement ? null : inheritedPaint(el.parentElement, ctx);
  const style = el.getAttribute('style');
  const own = {} as Record<PaintProp, string | null>;
  for (const p of PAINT_PROPS) {
    const raw = (style ? inlineStyleValue(el, p) : null) ?? el.getAttribute(p);
    const v = raw && raw.trim() !== 'inherit' ? raw.trim() : null;
    own[p] = v ?? parent?.[p] ?? null;
  }
  ctx.inherited.set(el, own);
  return own;
}

function inheritedProp(el: Element, name: PaintProp, ctx: NamingContext): string | null {
  return inheritedPaint(el, ctx)[name];
}

function refTarget(value: string, ctx: NamingContext): Element | null {
  const m = /url\(\s*['"]?#([^'")]+)['"]?\s*\)/.exec(value);
  return m ? (ctx.byId.get(m[1]) ?? null) : null;
}

function hrefOf(el: Element): string | null {
  return el.getAttribute('href') ?? el.getAttribute('xlink:href');
}

function gradientColor(grad: Element, ctx: NamingContext, depth = 0): ReturnType<typeof colorName> {
  if (ctx.gradients.has(grad)) return ctx.gradients.get(grad) ?? null;
  const result = gradientColorUncached(grad, ctx, depth);
  ctx.gradients.set(grad, result);
  return result;
}

function gradientColorUncached(
  grad: Element,
  ctx: NamingContext,
  depth: number,
): ReturnType<typeof colorName> {
  const stops = Array.from(grad.children).filter((c) => c.localName === 'stop');
  if (!stops.length && depth < 3) {
    const href = hrefOf(grad);
    const linked = href?.startsWith('#') ? ctx.byId.get(href.slice(1)) : undefined;
    return linked ? gradientColor(linked, ctx, depth + 1) : null;
  }
  // The most saturated stop represents the gradient best (end stops are often near-white/black).
  let best: ReturnType<typeof colorName> = null;
  for (const stop of stops) {
    const hex = toHexColor(ownProp(stop, 'stop-color') ?? 'black', '');
    const name = hex ? colorName(hex) : null;
    if (name && (!best || ['gray', 'black', 'white'].includes(best.color))) best = name;
  }
  return best;
}

/** Paint of one property value; null = paints nothing. */
function paintOf(value: string | null, ctx: NamingContext): PartPaint | null {
  if (!value) return null;
  const v = value.toLowerCase();
  if (v === 'none' || v === 'transparent') return null;
  if (v.startsWith('url(')) {
    const target = refTarget(value, ctx);
    if (!target) return null;
    if (target.localName === 'pattern') return { style: 'pattern', color: null };
    if (target.localName.endsWith('Gradient')) {
      const c = gradientColor(target, ctx);
      return { style: 'gradient', color: c?.color ?? null, ...(c?.tone ? { tone: c.tone } : {}) };
    }
    return null;
  }
  const hex = toHexColor(value, '');
  const c = hex ? colorName(hex) : null;
  return { style: 'fill', color: c?.color ?? null, ...(c?.tone ? { tone: c.tone } : {}) };
}

function isZero(value: string | null): boolean {
  return value !== null && num(value) === 0;
}

function resolvePaint(el: Element, linear: boolean, ctx: NamingContext): PartPaint | undefined {
  const fillValue = inheritedProp(el, 'fill', ctx) ?? 'black';
  const fill = isZero(inheritedProp(el, 'fill-opacity', ctx)) ? null : paintOf(fillValue, ctx);
  const strokeOff =
    isZero(inheritedProp(el, 'stroke-width', ctx)) ||
    isZero(inheritedProp(el, 'stroke-opacity', ctx));
  const stroke = strokeOff ? null : paintOf(inheritedProp(el, 'stroke', ctx), ctx);
  if (linear) return stroke ?? fill ?? undefined;
  if (fill) return fill;
  if (stroke) return { ...stroke, style: stroke.style === 'fill' ? 'outline' : stroke.style };
  return undefined;
}

// ── Geometry classification ────────────────────────────────────────────────

interface Geometry {
  readonly shape: PartShape;
  readonly count?: number;
  readonly of?: PartShape;
  readonly hollow?: boolean;
  /** Stroke-dominant (lines, open curves): named after the stroke colour. */
  readonly linear: boolean;
}

const SHAPE: Geometry = { shape: 'shape', linear: false };
const TAN_8 = Math.tan((8 * Math.PI) / 180);

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

function classifyRect(w: number, h: number, rx: number, ry: number): Geometry {
  if (!(w > 0 && h > 0)) return SHAPE;
  const min = Math.min(w, h);
  const max = Math.max(w, h);
  if (min / max < 1 / 12) return { shape: w > h ? 'barHorizontal' : 'barVertical', linear: false };
  const corner = Math.min(Math.min(rx, w / 2), Math.min(ry, h / 2));
  const square = max - min <= 0.04 * max;
  if (corner >= (min / 2) * 0.95) return { shape: square ? 'circle' : 'pill', linear: false };
  if (corner > 0.02 * min)
    return { shape: square ? 'roundedSquare' : 'roundedRectangle', linear: false };
  return { shape: square ? 'square' : 'rectangle', linear: false };
}

function classifyLine(a: Pt, b: Pt): Geometry {
  const dx = Math.abs(b.x - a.x);
  const dy = Math.abs(b.y - a.y);
  if (dx < 1e-9 && dy < 1e-9) return SHAPE;
  const shape =
    dy <= dx * TAN_8 ? 'lineHorizontal' : dx <= dy * TAN_8 ? 'lineVertical' : 'lineDiagonal';
  return { shape, linear: true };
}

/** Drop repeated points and (for `closed`, cyclically) points on a straight run. */
function simplify(points: readonly Pt[], closed: boolean): Pt[] {
  const scale = Math.max(1e-9, ...points.map((p) => Math.max(Math.abs(p.x), Math.abs(p.y))));
  const eps = scale * 1e-6;
  let pts = points.filter((p, i) => i === 0 || dist(p, points[i - 1]) > eps);
  if (closed && pts.length > 1 && dist(pts[0], pts[pts.length - 1]) <= eps) pts = pts.slice(0, -1);
  const collinear = (a: Pt, b: Pt, c: Pt) => {
    const ux = b.x - a.x;
    const uy = b.y - a.y;
    const vx = c.x - b.x;
    const vy = c.y - b.y;
    return (
      Math.abs(ux * vy - uy * vx) <= 0.01 * Math.hypot(ux, uy) * Math.hypot(vx, vy) &&
      ux * vx + uy * vy > 0
    );
  };
  let changed = true;
  while (changed && pts.length > 2) {
    changed = false;
    const n = pts.length;
    for (let i = closed ? 0 : 1; i < (closed ? n : n - 1); i++) {
      if (collinear(pts[(i - 1 + n) % n], pts[i], pts[(i + 1) % n])) {
        pts = pts.filter((_, k) => k !== i);
        changed = true;
        break;
      }
    }
  }
  return pts;
}

function isAxisAligned(a: Pt, b: Pt): boolean {
  const dx = Math.abs(b.x - a.x);
  const dy = Math.abs(b.y - a.y);
  return dy <= dx * 0.02 || dx <= dy * 0.02;
}

function classifyPolygon(points: readonly Pt[], closed: boolean): Geometry {
  const pts = simplify(points, closed);
  if (pts.length < 2) return SHAPE;
  if (pts.length === 2) return classifyLine(pts[0], pts[1]);
  if (!closed) return { shape: 'polyline', count: pts.length - 1, linear: true };

  const n = pts.length;
  const edges = pts.map((p, i) => [p, pts[(i + 1) % n]] as const);
  if (n === 3) return { shape: 'triangle', linear: false };
  if (n === 4) {
    if (edges.every(([a, b]) => isAxisAligned(a, b))) {
      const box = boundsOf(pts);
      return classifyRect(box.width, box.height, 0, 0);
    }
    const lens = edges.map(([a, b]) => dist(a, b));
    const mean = lens.reduce((s, v) => s + v, 0) / 4;
    const rhombus = lens.every((v) => Math.abs(v - mean) <= 0.06 * mean);
    const rightAngles = edges.every(([a, b], i) => {
      const [, c] = edges[(i + 1) % 4];
      const dot = (b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y);
      return Math.abs(dot) <= 0.05 * dist(a, b) * dist(b, c);
    });
    if (rightAngles) {
      // A rotated rectangle: thin → bar; square at ~45° reads as a diamond.
      const [w, h] = [lens[0], lens[1]];
      if (Math.min(w, h) / Math.max(w, h) < 1 / 12) return { shape: 'barDiagonal', linear: false };
      const angle =
        (Math.atan2(edges[0][1].y - edges[0][0].y, edges[0][1].x - edges[0][0].x) * 180) / Math.PI;
      const off45 = Math.abs((((angle % 90) + 90) % 90) - 45);
      if (rhombus) return { shape: off45 <= 8 ? 'diamond' : 'square', linear: false };
      return { shape: 'rectangle', linear: false };
    }
    if (rhombus) return { shape: 'diamond', linear: false };
    const parallel = (i: number, j: number) => {
      const [a, b] = edges[i];
      const [c, d] = edges[j];
      const cross = (b.x - a.x) * (d.y - c.y) - (b.y - a.y) * (d.x - c.x);
      return Math.abs(cross) <= 0.03 * dist(a, b) * dist(c, d);
    };
    const pairs = Number(parallel(0, 2)) + Number(parallel(1, 3));
    return {
      shape: pairs === 2 ? 'parallelogram' : pairs === 1 ? 'trapezoid' : 'quadrilateral',
      linear: false,
    };
  }
  if (n >= 8 && n % 2 === 0) {
    const cx = pts.reduce((s, p) => s + p.x, 0) / n;
    const cy = pts.reduce((s, p) => s + p.y, 0) / n;
    const r = pts.map((p) => Math.hypot(p.x - cx, p.y - cy));
    const even = r.filter((_, i) => i % 2 === 0);
    const odd = r.filter((_, i) => i % 2 === 1);
    const [outer, inner] = Math.min(...even) > Math.max(...odd) ? [even, odd] : [odd, even];
    if (Math.min(...outer) > Math.max(...inner) * 1.2)
      return { shape: 'star', count: n / 2, linear: false };
  }
  const named: Partial<Record<number, PartShape>> = { 5: 'pentagon', 6: 'hexagon', 8: 'octagon' };
  const shape = named[n];
  return shape ? { shape, linear: false } : { shape: 'polygon', count: n, linear: false };
}

/** Circle through three points; null when (nearly) collinear. */
function circumcircle(a: Pt, b: Pt, c: Pt): { center: Pt; r: number } | null {
  const d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y));
  if (Math.abs(d) < 1e-12) return null;
  const a2 = a.x * a.x + a.y * a.y;
  const b2 = b.x * b.x + b.y * b.y;
  const c2 = c.x * c.x + c.y * c.y;
  const center = {
    x: (a2 * (b.y - c.y) + b2 * (c.y - a.y) + c2 * (a.y - b.y)) / d,
    y: (a2 * (c.x - b.x) + b2 * (a.x - c.x) + c2 * (b.x - a.x)) / d,
  };
  return { center, r: dist(center, a) };
}

/** Signed sweep angle (radians) of a circular segment about `center`. */
function sweepOf(seg: Segment, center: Pt): number {
  const ang = (p: Pt) => Math.atan2(p.y - center.y, p.x - center.x);
  const norm = (x: number) => {
    let v = x;
    while (v > Math.PI) v -= 2 * Math.PI;
    while (v <= -Math.PI) v += 2 * Math.PI;
    return v;
  };
  let total = 0;
  let prev = seg.from;
  for (const t of [0.25, 0.5, 0.75, 1]) {
    const p = pointAt(seg, t);
    total += norm(ang(p) - ang(prev));
    prev = p;
  }
  return total;
}

/** If the curved segment traces a circular arc, its circle. */
function segmentCircle(seg: Segment): { center: Pt; r: number } | null {
  const c = circumcircle(seg.from, pointAt(seg, 0.5), seg.to);
  if (!c || c.r < 1e-9) return null;
  for (const t of [0.25, 0.75]) {
    if (Math.abs(dist(pointAt(seg, t), c.center) - c.r) > 0.015 * c.r) return null;
  }
  return c;
}

/**
 * Circle-family detection over one or more subpaths: every curved segment is a
 * circular arc about one shared centre. One radius → circle / arc / segment /
 * pie slice; two radii → ring / arc band (e.g. a filled gauge arc).
 */
function classifyCircular(subpaths: readonly Subpath[]): Geometry | null {
  const segs = subpaths.flatMap((s) => s.segments);
  const curved = segs.filter(isCurved);
  if (!curved.length) return null;
  const circles: { seg: Segment; center: Pt; r: number }[] = [];
  for (const seg of curved) {
    const c = segmentCircle(seg);
    if (!c) return null;
    circles.push({ seg, ...c });
  }
  const maxR = Math.max(...circles.map((c) => c.r));
  const center = circles[0].center;
  if (circles.some((c) => dist(c.center, center) > 0.03 * maxR)) return null;

  // Chain-cluster the sorted radii (a new cluster starts at a real gap, so exporter
  // drift along one circle stays together); accumulate the sweep traced on each.
  const sorted = [...circles].sort((a, b) => a.r - b.r);
  const clusters: { r: number; sweep: number }[] = [];
  let lastR = -Infinity;
  for (const c of sorted) {
    if (c.r - lastR > 0.02 * maxR) clusters.push({ r: c.r, sweep: 0 });
    const k = clusters[clusters.length - 1];
    k.r = c.r;
    k.sweep += sweepOf(c.seg, center);
    lastR = c.r;
  }
  if (clusters.length > 2) return null;

  // Straight segments must run along a radius or be chords; anything far off is not circle-like.
  const lines = segs.filter((s) => !isCurved(s));
  const touchesCenter = lines.some(
    (s) => dist(s.from, center) <= 0.05 * maxR || dist(s.to, center) <= 0.05 * maxR,
  );
  const full = (k: { sweep: number }) => Math.abs(k.sweep) >= (330 * Math.PI) / 180;
  const closed = subpaths.every((s) => s.closed);

  if (clusters.length === 2) {
    const outer = clusters[0].r > clusters[1].r ? clusters[0] : clusters[1];
    if (full(outer) && subpaths.length >= 2 && !lines.length)
      return { shape: 'ring', linear: false };
    // An arc band is two concentric arcs joined by (at most) two end caps.
    return lines.length <= 2 ? { shape: 'arcBand', linear: false } : null;
  }
  const only = clusters[0];
  if (subpaths.length > 1) return null; // several separate circles: handled as a compound
  if (full(only) && lines.length <= 1) return { shape: 'circle', linear: false };
  if (Math.abs(only.sweep) < Math.PI / 4) return null; // a short bend in a larger outline
  if (!closed) return lines.length ? null : { shape: 'arc', linear: true };
  // Closed: an arc plus its chord (segment) or plus two radii (pie slice); nothing else.
  if (lines.length === 1 && !touchesCenter) return { shape: 'circleSegment', linear: false };
  if (lines.length === 2 && touchesCenter) return { shape: 'sector', linear: false };
  return null;
}

/** Axis-aligned ellipse drawn with curves only (e.g. four cubic Béziers). */
function isEllipse(segs: readonly Segment[], size: number): { a: number; b: number } | null {
  if (segs.some((s) => !isCurved(s) && dist(s.from, s.to) > 0.02 * size)) return null;
  const pts = samplePoints(segs, 6);
  const box = boundsOf(pts);
  const a = box.width / 2;
  const b = box.height / 2;
  if (a < 1e-9 || b < 1e-9) return null;
  const cx = box.minX + a;
  const cy = box.minY + b;
  const ok = pts.every((p) => Math.abs(((p.x - cx) / a) ** 2 + ((p.y - cy) / b) ** 2 - 1) <= 0.08);
  return ok ? { a, b } : null;
}

/** Rounded rectangle: axis-aligned edges on the bounding box, joined by small corner curves. */
function roundedRect(segs: readonly Segment[], size: number): Geometry | null {
  const box = boundsOf(samplePoints(segs));
  const tol = 0.01 * size;
  const lines = segs.filter((s) => !isCurved(s) && dist(s.from, s.to) > tol);
  const curves = segs.filter(isCurved);
  if (lines.length < 2 || curves.length < 2 || curves.length > 8) return null;
  const onEdge = (s: Segment) => {
    const horizontal = Math.abs(s.from.y - s.to.y) <= tol;
    const vertical = Math.abs(s.from.x - s.to.x) <= tol;
    if (horizontal)
      return Math.abs(s.from.y - box.minY) <= tol || Math.abs(s.from.y - box.maxY) <= tol;
    if (vertical)
      return Math.abs(s.from.x - box.minX) <= tol || Math.abs(s.from.x - box.maxX) <= tol;
    return false;
  };
  if (!lines.every(onEdge)) return null;
  const min = Math.min(box.width, box.height);
  const radii = curves.map((c) =>
    Math.min(Math.abs(c.to.x - c.from.x), Math.abs(c.to.y - c.from.y)),
  );
  if (radii.some((r) => r > min / 2 + tol)) return null;
  // A pill's caps are semicircles: each cap may be one curve (radius from its larger extent).
  const caps = curves.map((c) =>
    Math.max(Math.abs(c.to.x - c.from.x), Math.abs(c.to.y - c.from.y)),
  );
  const radius =
    curves.length === 2 ? Math.max(...caps) / 2 : radii.sort((x, y) => x - y)[radii.length >> 1];
  return classifyRect(box.width, box.height, radius, radius);
}

/**
 * Curves that are practically straight (bulge under 2% of the chord) become
 * lines: exporters such as Figma often write straight edges as Béziers, and
 * tiny arcs (e.g. gauge ticks) are too short to fit a circle to reliably.
 */
function straighten(seg: Segment): Segment {
  if (!isCurved(seg)) return seg;
  const chord = dist(seg.from, seg.to);
  if (chord < 1e-9) return seg;
  const ux = (seg.to.x - seg.from.x) / chord;
  const uy = (seg.to.y - seg.from.y) / chord;
  for (const t of [0.25, 0.5, 0.75]) {
    const p = pointAt(seg, t);
    if (Math.abs((p.x - seg.from.x) * uy - (p.y - seg.from.y) * ux) > 0.02 * chord) return seg;
  }
  return { kind: 'line', from: seg.from, to: seg.to };
}

function tangent(seg: Segment, atEnd: boolean): Pt {
  const v = (a: Pt, b: Pt) => ({ x: b.x - a.x, y: b.y - a.y });
  const nonZero = (...cands: Pt[]) =>
    cands.find((c) => Math.hypot(c.x, c.y) > 1e-9) ?? { x: 0, y: 0 };
  switch (seg.kind) {
    case 'line':
      return v(seg.from, seg.to);
    case 'cubic':
      return atEnd
        ? nonZero(v(seg.c2, seg.to), v(seg.c1, seg.to), v(seg.from, seg.to))
        : nonZero(v(seg.from, seg.c1), v(seg.from, seg.c2), v(seg.from, seg.to));
    case 'quad':
      return atEnd
        ? nonZero(v(seg.c, seg.to), v(seg.from, seg.to))
        : nonZero(v(seg.from, seg.c), v(seg.from, seg.to));
    case 'arc':
      return atEnd ? v(pointAt(seg, 0.99), seg.to) : v(seg.from, pointAt(seg, 0.01));
  }
}

/** Sharp joins (tangent turn over 25°) around a closed outline. */
function cornerCount(segs: readonly Segment[]): number {
  let corners = 0;
  for (let i = 0; i < segs.length; i++) {
    const a = tangent(segs[i], true);
    const b = tangent(segs[(i + 1) % segs.length], false);
    const la = Math.hypot(a.x, a.y);
    const lb = Math.hypot(b.x, b.y);
    if (la < 1e-9 || lb < 1e-9) continue;
    const cos = (a.x * b.x + a.y * b.y) / (la * lb);
    if (cos < Math.cos((25 * Math.PI) / 180)) corners++;
  }
  return corners;
}

function classifySubpath(raw: Subpath): Geometry {
  const sp: Subpath = { ...raw, segments: raw.segments.map(straighten) };
  const segs = sp.segments;
  const lastTo = segs[segs.length - 1].to;
  const closed = sp.closed || dist(lastTo, sp.start) < 1e-6;
  if (segs.every((s) => !isCurved(s)))
    return classifyPolygon([sp.start, ...segs.map((s) => s.to)], closed);

  const box = boundsOf(samplePoints(segs));
  const size = Math.max(box.width, box.height);
  if (size < 1e-9) return SHAPE;
  const circular = classifyCircular([{ ...sp, closed }]);
  if (circular) return circular;
  if (!closed) {
    // Mostly straight with rounded bends (e.g. an icon stroke) → polyline; else a free curve.
    const total = segs.reduce((sum, s) => sum + dist(s.from, s.to), 0);
    const straight = segs
      .filter((s) => !isCurved(s))
      .reduce((sum, s) => sum + dist(s.from, s.to), 0);
    return straight > 0.5 * total
      ? { shape: 'polyline', count: segs.length, linear: true }
      : { shape: 'curve', linear: true };
  }
  const ellipse = isEllipse(segs, size);
  if (ellipse) {
    const square = Math.abs(ellipse.a - ellipse.b) <= 0.04 * Math.max(ellipse.a, ellipse.b);
    return { shape: square ? 'circle' : 'ellipse', linear: false };
  }
  const rect = roundedRect(segs, size);
  if (rect) return rect;
  // Organic outlines (mostly curved), by their sharp corners: smooth → rounded shape,
  // one point → teardrop, two → leaf.
  const perimeter = segs.reduce((sum, s) => sum + dist(s.from, s.to), 0);
  const straight = segs.filter((s) => !isCurved(s)).reduce((sum, s) => sum + dist(s.from, s.to), 0);
  if (straight > 0.1 * perimeter) return { shape: 'curvedShape', linear: false };
  const corners = cornerCount(segs.filter((s) => dist(s.from, s.to) > 1e-6 * size || isCurved(s)));
  const organic: Partial<Record<number, PartShape>> = {
    0: 'roundedShape',
    1: 'teardrop',
    2: 'leaf',
  };
  return { shape: organic[corners] ?? 'curvedShape', linear: false };
}

/**
 * Text converted to outlines (Figma outlines all text): glyph-sized outlines of
 * similar height on one line, running left to right. Holes (counters of "o",
 * "8", "%") are ignored. Needs at least two glyphs and a text-like width.
 */
export function looksLikeText(boxes: readonly ReturnType<typeof boundsOf>[]): boolean {
  const contains = (o: (typeof boxes)[number], b: (typeof boxes)[number]) =>
    o !== b && b.minX >= o.minX && b.maxX <= o.maxX && b.minY >= o.minY && b.maxY <= o.maxY;
  const glyphs = boxes.filter((b) => !boxes.some((o) => contains(o, b)));
  if (glyphs.length < 2) return false;
  const heights = glyphs.map((g) => g.height).sort((a, b) => a - b);
  const h = heights[heights.length >> 1];
  if (h <= 0) return false;
  // Punctuation (".", ",", "-") may be small; nothing may be much taller than the median glyph.
  if (glyphs.some((g) => g.height > 1.6 * h)) return false;
  const tall = glyphs.filter((g) => g.height >= 0.5 * h);
  if (tall.length < 2) return false;
  const bottoms = tall.map((g) => g.maxY).sort((a, b) => a - b);
  const baseline = bottoms[bottoms.length >> 1];
  if (
    tall.some(
      (g) => Math.abs(g.maxY - baseline) > 0.35 * h && Math.abs(g.minY - (baseline - h)) > 0.35 * h,
    )
  )
    return false;
  // Full-height glyphs run left to right with little overlap (small marks such as the
  // rings of "%" or accents may overlap their neighbours); wider than tall overall.
  const sorted = [...tall].sort((a, b) => a.minX - b.minX);
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].minX < sorted[i - 1].maxX - 0.25 * h) return false;
  }
  const width = Math.max(...glyphs.map((g) => g.maxX)) - Math.min(...glyphs.map((g) => g.minX));
  return width >= 0.9 * h && tall.every((g) => g.width <= 2 * h); // "m", "W" are wide
}

const ORGANIC: ReadonlySet<PartShape> = new Set<PartShape>([
  'roundedShape',
  'curvedShape',
  'teardrop',
  'leaf',
  'polygon',
  'polyline',
  'curve',
]);

/** Classify path data: one subpath directly; several as a ring, repeated shape or compound. */
export function classifyPath(subpaths: readonly Subpath[]): Geometry {
  if (!subpaths.length) return SHAPE;
  if (subpaths.length === 1) return classifySubpath(subpaths[0]);
  const circular = classifyCircular(
    subpaths.map((sp) => ({ ...sp, segments: sp.segments.map(straighten) })),
  );
  if (circular) return circular;
  const parts = subpaths.map(classifySubpath).filter((g) => g.shape !== 'shape');
  if (!parts.length) return SHAPE;
  if (parts.length === 1) return parts[0];
  const boxes = subpaths.map((sp) => boundsOf(samplePoints(sp.segments)));
  const first = parts[0].shape;
  const linear = parts.every((g) => g.linear);
  const same = parts.every((g) => g.shape === first);

  // One outline with the others inside it: a shape with holes (outlined "0", a frame).
  const area = (x: (typeof boxes)[number]) => x.width * x.height;
  const outerIdx = boxes.reduce((best, x, i) => (area(x) > area(boxes[best]) ? i : best), 0);
  const o = boxes[outerIdx];
  const inside = (x: (typeof boxes)[number]) =>
    x.minX >= o.minX - 1e-6 &&
    x.minY >= o.minY - 1e-6 &&
    x.maxX <= o.maxX + 1e-6 &&
    x.maxY <= o.maxY + 1e-6;
  if (boxes.every((x, i) => i === outerIdx || inside(x))) {
    return { ...classifySubpath(subpaths[outerIdx]), hollow: true };
  }
  // Repeated geometric shapes (a row of dots) stay "circle ×5"; repeated organic outlines
  // are more likely glyphs ("00", "11"), so those are checked for text first.
  if (same && !ORGANIC.has(first))
    return { shape: 'compound', of: first, count: parts.length, linear };
  if (looksLikeText(boxes)) return { shape: 'outlinedText', linear: false };
  if (same) return { shape: 'compound', of: first, count: parts.length, linear };
  return { shape: 'compound', count: parts.length, linear };
}

/** Geometry of a shape element, cached per element until its geometry attributes change. */
const geometryCache = new WeakMap<Element, { key: string; geometry: Geometry }>();

const GEOMETRY_ATTRS: Readonly<Record<string, readonly string[]>> = {
  path: ['d'],
  rect: ['width', 'height', 'rx', 'ry'],
  circle: ['r'],
  ellipse: ['rx', 'ry'],
  line: ['x1', 'y1', 'x2', 'y2'],
  polyline: ['points'],
  polygon: ['points'],
};

function geometryOf(el: Element): Geometry {
  const tag = el.localName;
  const attrs = GEOMETRY_ATTRS[tag];
  if (!attrs) return SHAPE;
  const key = attrs.map((a) => el.getAttribute(a) ?? '').join('\u0000');
  const hit = geometryCache.get(el);
  if (hit && hit.key === key) return hit.geometry;

  let geometry: Geometry;
  switch (tag) {
    case 'path':
      geometry = classifyPath(parsePathData(el.getAttribute('d')));
      break;
    case 'rect': {
      const rxAttr = el.getAttribute('rx');
      const ryAttr = el.getAttribute('ry');
      const rx = num(rxAttr ?? ryAttr);
      const ry = num(ryAttr ?? rxAttr);
      geometry = classifyRect(
        num(el.getAttribute('width')),
        num(el.getAttribute('height')),
        rx,
        ry,
      );
      break;
    }
    case 'circle':
      geometry = num(el.getAttribute('r')) > 0 ? { shape: 'circle', linear: false } : SHAPE;
      break;
    case 'ellipse': {
      const rx = num(el.getAttribute('rx'));
      const ry = num(el.getAttribute('ry'));
      geometry = !(rx > 0 && ry > 0)
        ? SHAPE
        : {
            shape: Math.abs(rx - ry) <= 0.04 * Math.max(rx, ry) ? 'circle' : 'ellipse',
            linear: false,
          };
      break;
    }
    case 'line':
      geometry = classifyLine(
        { x: num(el.getAttribute('x1')), y: num(el.getAttribute('y1')) },
        { x: num(el.getAttribute('x2')), y: num(el.getAttribute('y2')) },
      );
      break;
    default: {
      const pts = parsePoints(el.getAttribute('points'));
      const polygon = tag === 'polygon';
      const g = classifyPolygon(pts, polygon);
      geometry = polygon ? g : { ...g, linear: g.shape === 'polyline' || g.linear };
    }
  }
  geometryCache.set(el, { key, geometry });
  return geometry;
}

// ── Labels ─────────────────────────────────────────────────────────────────

function effectOf(el: Element, ctx: NamingContext): PartEffect | undefined {
  const filterValue = ownProp(el, 'filter');
  const filter = filterValue ? refTarget(filterValue, ctx) : null;
  if (filter) {
    const prims = new Set(Array.from(filter.querySelectorAll('*')).map((c) => c.localName));
    if (prims.has('feDropShadow') || (prims.has('feOffset') && prims.has('feGaussianBlur')))
      return 'shadow';
    if (prims.has('feGaussianBlur')) return 'blur';
    return 'filter';
  }
  if (ownProp(el, 'mask')) return 'mask';
  if (ownProp(el, 'clip-path')) return 'clip';
  return undefined;
}

const TEXT_MAX = 28;

/** Label of a non-group part (shape, text, image, use). */
export function describeLeaf(el: Element, ctx: NamingContext, depth = 0): PartLabel {
  const named = sourceName(el);
  const tag = el.localName;
  if (tag === 'text') {
    const content = (el.textContent ?? '').trim().replace(/\s+/g, ' ');
    const text = content.length > TEXT_MAX ? content.slice(0, TEXT_MAX - 3) + '…' : content;
    return named
      ? { shape: 'text', text: named }
      : text
        ? { shape: 'text', text }
        : { shape: 'text' };
  }
  if (named)
    return { shape: tag === 'image' ? 'image' : tag === 'use' ? 'instance' : 'shape', text: named };
  if (tag === 'image') return { shape: 'image' };
  if (tag === 'use') {
    const href = hrefOf(el);
    const target = href?.startsWith('#') ? ctx.byId.get(href.slice(1)) : undefined;
    if (target && depth < 3 && target.localName !== 'svg' && target.localName !== 'symbol') {
      return { shape: 'instance', inner: describeLeaf(target, ctx, depth + 1) };
    }
    return { shape: 'instance' };
  }
  const geometry = geometryOf(el);
  const paint = resolvePaint(el, geometry.linear, ctx);
  return {
    shape: geometry.shape,
    ...(geometry.hollow ? { hollow: true } : {}),
    ...(geometry.count ? { count: geometry.count } : {}),
    ...(geometry.of ? { of: geometry.of } : {}),
    ...(paint ? { paint } : {}),
  };
}

/** Label of a group, from its own effects and its direct child parts' labels. */
export function describeGroup(
  el: Element,
  children: readonly PartLabel[],
  ctx: NamingContext,
): PartLabel {
  const named = sourceName(el);
  if (named) return { shape: 'group', text: named };
  const effect = effectOf(el, ctx);
  const base: PartLabel = { shape: 'group', count: children.length, ...(effect ? { effect } : {}) };
  if (children.length === 1) {
    const { index: _drop, ...inner } = children[0];
    return { shape: 'group', inner, ...(effect ? { effect } : {}) };
  }
  const first = children[0]?.shape;
  if (
    children.length > 1 &&
    first !== 'group' &&
    children.every((c) => c.shape === first && !c.text)
  ) {
    return { ...base, of: first };
  }
  return base;
}

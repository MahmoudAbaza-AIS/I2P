/**
 * Fillable shapes (bars, progress bars, capsules, donuts, gauges).
 *
 * A fillable part is one `<g data-sd-fill>` holding the original shapes, a
 * clip path built from their own outline and the level drawn inside that clip,
 * so a level can never spill outside the shape. Everything needed to redraw it
 * lives in the group's attributes, so it survives export and re-import.
 */
import { SymbolCommand } from '../models/symbol-command.model';
import { FILL_DIRECTIONS, FillMode, FillSegment, FillSpec } from '../models/symbol-fill.model';
import { IDENTITY_EDIT_TRANSFORM } from '../models/symbol-part.model';
import { SymbolDocument } from '../models/symbol.model';
import { toHexColor } from '../utils/color';
import {
  Outline,
  Ring,
  angularExtent,
  areaOf,
  boxOf,
  defaultDirection,
  fitRing,
  isBand,
  modesFor,
  outlineOf,
  pointsOf,
  resolveShape,
  slantAxis,
  slantShare,
  wedgePath,
} from '../utils/fill-geometry';
import { Box } from '../utils/path-geometry';
import { SVG_NS, clamp, inlineStyleValue, num, readViewBox, round } from '../utils/svg-dom';
import { OpRecorder } from './op-recorder';
import { applyCommand } from './symbol-history.service';

export const FILL_ATTR = 'data-sd-fill';
const DIRECTION_ATTR = 'data-fill-direction';
const SEGMENTS_ATTR = 'data-fill-segments';
const START_ATTR = 'data-fill-start';
const VALUE_COLOR_ATTR = 'data-fill-value-color';
const SHOW_VALUE_ATTR = 'data-fill-show-value';
/** Role of a child inside the fill group; original shapes have none. */
const ROLE_ATTR = 'data-sd-fill-role';
/** Marks a track the designer drew itself. */
const MADE_ATTR = 'data-sd-fill-made';

const FILLABLE_TAGS: ReadonlySet<string> = new Set([
  'path',
  'rect',
  'circle',
  'ellipse',
  'polygon',
  'polyline',
  'line',
  'use',
]);
/** Geometry attributes kept on clip / level copies; paint is set explicitly. */
const GEOMETRY_ATTRS: ReadonlySet<string> = new Set([
  'd',
  'x',
  'y',
  'width',
  'height',
  'rx',
  'ry',
  'cx',
  'cy',
  'r',
  'x1',
  'y1',
  'x2',
  'y2',
  'points',
  'href',
  'xlink:href',
  'transform',
]);
export const MAX_SEGMENTS = 8;
const PALETTE = ['#54e9ff', '#f9c77c', '#f86a76', '#76cbff', '#00d5be', '#a78bfa'];
const DEFAULT_PERCENT = 50;

export function isFillGroup(el: Element): boolean {
  return el.localName === 'g' && el.hasAttribute(FILL_ATTR);
}

const roleOf = (el: Element) => el.getAttribute(ROLE_ATTR);
const childByRole = (group: Element, role: string) =>
  Array.from(group.children).find((c) => roleOf(c) === role) ?? null;

/** The container shapes of a fill group (the original artwork). */
export function baseShapes(group: Element): Element[] {
  return Array.from(group.children).filter((c) => roleOf(c) === null);
}

/** Painted track shapes: the ones that style edits apply to. */
export function trackShapes(group: Element): Element[] {
  const added = Array.from(group.children).filter((c) => roleOf(c) === 'track');
  return added.length ? added : baseShapes(group);
}

function paintOf(el: Element, name: 'fill' | 'stroke', root: Element): string | null {
  if (el.localName === 'g') {
    for (const child of Array.from(el.children)) {
      const v = paintOf(child, name, root);
      if (v && v !== 'none') return v;
    }
  }
  for (let cur: Element | null = el; cur; cur = cur.parentElement) {
    const v = inlineStyleValue(cur, name) ?? cur.getAttribute(name);
    if (v) return v.trim();
    if (cur === root) break;
  }
  return name === 'fill' ? '#000000' : null;
}

/** Stroke-only arcs, rings and lines fill along their stroke instead of by clipping. */
function isStrokedLine(el: Element, root: Element): boolean {
  const stroke = paintOf(el, 'stroke', root);
  if (paintOf(el, 'fill', root) !== 'none' || !stroke || stroke === 'none') return false;
  const shape = resolveShape(el, root);
  if (!shape) return false;
  if (shape.localName === 'line' || shape.localName === 'polyline') return true;
  if (shape.localName === 'path') return !/z\s*$/i.test(shape.getAttribute('d')?.trim() ?? '');
  if (shape.localName === 'circle') {
    const width = num(el.getAttribute('stroke-width')) || 1;
    return width >= num(shape.getAttribute('r')) * 0.08;
  }
  return false;
}

function outlines(els: readonly Element[], root: Element): Outline[] {
  return els.map((e) => outlineOf(e, root)).filter((o): o is Outline => !!o);
}

/** Shapes that can hold a level. Text, images, many-piece icons and groups cannot. */
function canContain(el: Element, root: Element): boolean {
  if (!FILLABLE_TAGS.has(el.localName)) return false;
  const outline = outlineOf(el, root);
  if (!outline || outline.subpaths.length > 3) return false;
  const box = boxOf([outline]);
  return isStrokedLine(el, root) ? box.width + box.height > 0 : box.width > 0 && box.height > 0;
}

export function canMakeFillable(doc: SymbolDocument, els: readonly Element[]): boolean {
  if (!els.length) return false;
  if (wholeElement(doc, els)) return true;
  return els.every((el) => el.parentElement === els[0].parentElement && canContain(el, doc.root));
}

/**
 * Whether offering to fill makes sense: the selection reads as a gauge (bar,
 * capsule, ring, cylinder or 3D bar), not as an icon, label, dot or backdrop.
 */
export function suggestsFill(doc: SymbolDocument, els: readonly Element[]): boolean {
  if (!canMakeFillable(doc, els)) return false;
  if (wholeElement(doc, els)) return true;
  const root = doc.root;
  const view = readViewBox(root);
  const minLength = Math.max(view.width, view.height) * 0.15;
  // A digit or dot lying on a gauge is not itself something to fill.
  const tiny = els.some((el) => {
    const box = boundsFor(el, root);
    return !box || Math.max(box.width, box.height) < minLength;
  });
  if (tiny) return false;
  return resolveContainer(doc, els).shapes.every((shape) => {
    const outline = outlines([shape], root);
    if (!outline.length) return false;
    const box = boxOf(outline);
    const long = Math.max(box.width, box.height);
    if (long < minLength) return false;
    // Of the stroked artwork only circles are progress rings; the rest is line art.
    if (isStrokedLine(shape, root)) return resolveShape(shape, root)?.localName === 'circle';
    const ring = fitRing(outline);
    // The circle must describe the whole shape, not just a rounded corner of it.
    if (ring && isBand(ring) && ring.outer * 2 >= long * 0.6 && isMostlyCurved(outline))
      return true;
    // A bar or capsule: one clearly elongated piece that covers most of its box.
    return (
      outline[0].subpaths.length === 1 &&
      long >= Math.min(box.width, box.height) * 2.5 &&
      areaOf(outline) >= box.width * box.height * 0.7
    );
  });
}

/** A real ring or arc has only short straight end caps, unlike a star or a badge. */
function isMostlyCurved(outline: readonly Outline[]): boolean {
  let straight = 0;
  let total = 0;
  for (const segment of outline.flatMap((o) => o.subpaths).flatMap((p) => p.segments)) {
    const length = Math.hypot(segment.to.x - segment.from.x, segment.to.y - segment.from.y);
    total += length;
    if (segment.kind === 'line') straight += length;
  }
  return total > 0 && straight <= total * 0.3;
}

// ── Detecting an already drawn level ───────────────────────────────────────

const within = (inner: Box, outer: Box, tol: number) =>
  inner.minX >= outer.minX - tol &&
  inner.minY >= outer.minY - tol &&
  inner.maxX <= outer.maxX + tol &&
  inner.maxY <= outer.maxY + tol;

const tolerance = (box: Box) => Math.max(1.5, Math.max(box.width, box.height) * 0.02);

/** True when `level` reads as a drawn value inside `track` (same thickness, not larger). */
function isLevelOf(level: Element, track: readonly Element[], root: Element): boolean {
  if (level.localName !== 'g' && !FILLABLE_TAGS.has(level.localName)) return false;
  if (isFillGroup(level) || level.querySelector('text, image')) return false;
  if (level.getAttribute('display') === 'none' || paintOf(level, 'fill', root) === 'none')
    return false;
  const inner = outlines([level], root);
  const outer = outlines(track, root);
  if (!inner.length || !outer.length) return false;
  const a = boxOf(inner);
  const b = boxOf(outer);
  const tol = tolerance(b);
  if (!within(a, b, tol)) return false;

  const ring = fitRing(outer);
  if (ring && isBand(ring)) {
    return pointsOf(inner).every((p) => {
      const d = Math.hypot(p.x - ring.center.x, p.y - ring.center.y);
      return d >= ring.inner - tol && d <= ring.outer + tol;
    });
  }
  if (slantAxis(outer)) return a.width * a.height >= b.width * b.height * 0.03;
  const wide = b.width >= b.height;
  const thickness = wide ? a.height / b.height : a.width / b.width;
  // A value starts at one end of the bar, possibly inset by the same padding as its sides.
  const padding = (wide ? b.height - a.height : b.width - a.width) / 2;
  const endGap = wide
    ? Math.min(a.minX - b.minX, b.maxX - a.maxX)
    : Math.min(a.minY - b.minY, b.maxY - a.maxY);
  const anchored = endGap <= Math.max(0, padding) * 1.5 + tol;
  // A bar value is solid; a thin outline around the track is not one.
  const solid = areaOf(inner) >= a.width * a.height * 0.5;
  return thickness >= 0.6 && anchored && solid;
}

export interface FillContainer {
  readonly shapes: Element[];
  readonly levels: Element[];
  /** Decorations standing on the element; hidden with the old level. */
  readonly extras?: Element[];
  /** A cylinder: fills bottom-up whatever its proportions. */
  readonly upright?: boolean;
}

// ── Finding the whole element ──────────────────────────────────────────────
// Library artwork builds one bar from several shapes (outline faces, drawn level
// faces, a cylinder's lid). Picking any of them must fill the whole bar.

function boundsFor(el: Element, root: Element): Box | null {
  const outline = outlineOf(el, root);
  return outline ? boxOf([outline]) : null;
}

/** A closed, unfilled, stroked shape: one face of a wireframe bar. */
function isWireframe(el: Element, root: Element): boolean {
  if (!FILLABLE_TAGS.has(el.localName)) return false;
  const stroke = paintOf(el, 'stroke', root);
  return (
    paintOf(el, 'fill', root) === 'none' &&
    !!stroke &&
    stroke !== 'none' &&
    !isStrokedLine(el, root)
  );
}

/** The 3D bar that `node` is a piece of: its outline faces and drawn level faces. */
function prismAround(node: Element, root: Element): FillContainer | null {
  const own = boundsFor(node, root);
  if (!own || !node.parentElement) return null;
  const siblings = Array.from(node.parentElement.children);
  const faces = siblings
    .filter((s) => isWireframe(s, root))
    .map((el) => ({ el, box: boundsFor(el, root)! }))
    .filter((f) => f.box);
  const area = (b: Box) => b.width * b.height;
  // The silhouette is a face no other face encloses.
  const silhouette = faces
    .filter(
      (f) =>
        !faces.some((o) => area(o.box) > area(f.box) && within(f.box, o.box, tolerance(o.box))),
    )
    .filter((f) => within(own, f.box, tolerance(f.box)))
    .filter((f) => slantAxis(outlines([f.el], root)))
    .sort((a, b) => area(a.box) - area(b.box))[0];
  if (!silhouette) return null;

  const inside = (el: Element) => {
    const box = boundsFor(el, root);
    return !!box && within(box, silhouette.box, tolerance(silhouette.box));
  };
  const shapes = faces.filter((f) => within(f.box, silhouette.box, 1.5)).map((f) => f.el);
  // Everything painted inside the bar is a drawn level, whatever its pieces.
  const levels = siblings.filter(
    (s) =>
      !shapes.includes(s) &&
      (s.localName === 'g' || FILLABLE_TAGS.has(s.localName)) &&
      !isFillGroup(s) &&
      !s.querySelector('text, image') &&
      s.getAttribute('display') !== 'none' &&
      paintOf(s, 'fill', root) !== 'none' &&
      inside(s),
  );
  return { shapes, levels };
}

/** True when `lid` is the elliptical top or bottom of the upright `body`. */
function isLidOf(lid: Element, body: Element, root: Element): boolean {
  if (lid === body || !canContain(lid, root) || !canContain(body, root)) return false;
  const outline = outlineOf(lid, root)!;
  if (outline.subpaths.length !== 1) return false;
  if (outline.subpaths[0].segments.some((s) => s.kind === 'line')) return false;
  const sides = outlineOf(body, root)!.subpaths.flatMap((p) => p.segments);
  const upright = (s: (typeof sides)[number]) =>
    s.kind === 'line' && Math.abs(s.from.x - s.to.x) < Math.abs(s.from.y - s.to.y) * 0.05;
  if (!sides.some(upright)) return false;
  const a = boxOf([outline]);
  const b = boundsFor(body, root)!;
  const tol = tolerance(b);
  const centre = a.minY + a.height / 2;
  return (
    Math.abs(a.minX - b.minX) <= tol &&
    Math.abs(a.maxX - b.maxX) <= tol &&
    a.height <= a.width * 0.6 &&
    (Math.abs(centre - b.minY) <= a.height * 0.6 || Math.abs(centre - b.maxY) <= a.height * 0.6)
  );
}

/**
 * Artwork often stacks same-sized copies of a shape (an empty one under a
 * coloured one). The lowest copy is the container.
 */
function lowestTwin(shape: Element, root: Element): Element {
  const own = boundsFor(shape, root)!;
  const tol = tolerance(own);
  return (
    Array.from(root.querySelectorAll('path, rect')).find((el) => {
      if (el.closest('defs, clipPath, mask, [data-sd-fill]')) return false;
      const box = boundsFor(el, root);
      return !!box && within(box, own, tol) && within(own, box, tol);
    }) ?? shape
  );
}

/** The cylinder `node` is the body or lid of. */
function cylinderAround(node: Element, root: Element): FillContainer | null {
  if (!node.parentElement || paintOf(node, 'fill', root) === 'none') return null;
  const around = Array.from(node.parentElement.children);
  const picked = around.find((s) => isLidOf(node, s, root)) ?? node;
  if (!around.some((s) => isLidOf(s, picked, root))) return null;
  const body = lowestTwin(picked, root);
  const siblings = Array.from(body.parentElement!.children);
  const lids = siblings.filter(
    (s) => paintOf(s, 'fill', root) !== 'none' && isLidOf(s, body, root),
  );
  if (!lids.length) return null;
  const shapes = siblings.filter((s) => s === body || lids.includes(s));
  const first = siblings.indexOf(shapes[0]);
  const box = boxOf(outlines(shapes, root));
  // Any painted layer as wide as the cylinder, sitting on it, is a drawn value.
  const levels = siblings.filter((s, i) => {
    if (i <= first || shapes.includes(s) || paintOf(s, 'fill', root) === 'none') return false;
    const b = boundsFor(s, root);
    return !!b && b.width >= box.width * 0.9 && within(b, box, tolerance(box));
  });
  const extras = siblings.filter((s, i) => {
    if (i <= first || shapes.includes(s) || levels.includes(s) || !FILLABLE_TAGS.has(s.localName))
      return false;
    const b = boundsFor(s, root);
    return (
      !!b &&
      b.width <= box.width * 0.3 &&
      b.minX >= box.minX &&
      b.maxX <= box.maxX &&
      b.minY >= box.minY - box.width &&
      b.maxY <= box.maxY
    );
  });
  return { shapes, levels, extras, upright: true };
}

/** A multi-piece element (3D bar, cylinder) containing every selected part. */
function wholeElement(doc: SymbolDocument, els: readonly Element[]): FillContainer | null {
  const root = doc.root;
  // A drawn level face sits inside its own group, so also look from its ancestors.
  for (let node: Element | null = els[0]; node && node !== root; node = node.parentElement) {
    if (isFillGroup(node)) return null;
    const found = prismAround(node, root) ?? cylinderAround(node, root);
    if (!found) continue;
    const members = [...found.shapes, ...found.levels, ...(found.extras ?? [])];
    return els.every((el) => members.some((m) => m === el || m.contains(el))) ? found : null;
  }
  return null;
}

/**
 * Work out which shapes hold the level and which are an existing drawn value.
 * Selecting any piece of the element, track or value, gives the same result.
 */
export function resolveContainer(doc: SymbolDocument, els: readonly Element[]): FillContainer {
  const whole = wholeElement(doc, els);
  if (whole) return whole;
  const root = doc.root;
  const siblings = Array.from(els[0].parentElement!.children);
  let shapes = siblings.filter((s) => els.includes(s));
  if (shapes.length === 1) {
    const selected = shapes[0];
    const track = siblings
      .slice(0, siblings.indexOf(selected))
      .reverse()
      .find((s) => canContain(s, root) && isLevelOf(selected, [s], root));
    if (track) shapes = [track];
  }
  // A value is always painted over its track (outline-only containers excepted).
  const outlineOnly = shapes.every((s) => paintOf(s, 'fill', root) === 'none');
  const first = siblings.indexOf(shapes[0]);
  const levels = siblings.filter(
    (s, i) => !shapes.includes(s) && (outlineOnly || i > first) && isLevelOf(s, shapes, root),
  );
  return { shapes, levels };
}

// ── Reading and drawing ────────────────────────────────────────────────────

export function readFill(group: Element): FillSpec {
  let segments: FillSegment[] = [];
  try {
    const raw = JSON.parse(group.getAttribute(SEGMENTS_ATTR) ?? '[]') as unknown;
    if (Array.isArray(raw))
      segments = raw.slice(0, MAX_SEGMENTS).map((s: Partial<FillSegment>) => ({
        percent: clamp(Number(s?.percent), 0, 100),
        color: typeof s?.color === 'string' ? s.color : PALETTE[0],
      }));
  } catch {
    segments = [];
  }
  const rawMode = group.getAttribute(FILL_ATTR) as FillMode;
  const mode: FillMode = Object.hasOwn(FILL_DIRECTIONS, rawMode) ? rawMode : 'linear';
  const direction = FILL_DIRECTIONS[mode].find((d) => d === group.getAttribute(DIRECTION_ATTR));
  return {
    mode,
    direction: direction ?? FILL_DIRECTIONS[mode][0],
    segments: segments.length ? segments : [{ percent: 0, color: PALETTE[0] }],
    showValue: group.getAttribute(SHOW_VALUE_ATTR) === 'true',
    valueColor: group.getAttribute(VALUE_COLOR_ATTR) ?? '#ffffff',
  };
}

export function totalPercent(spec: FillSpec): number {
  const sum = spec.segments.reduce((s, x) => s + x.percent, 0);
  return round(Math.min(100, sum), 1);
}

export function modesOf(doc: SymbolDocument, group: Element): FillMode[] {
  const shapes = baseShapes(group);
  return modesFor(
    outlines(shapes, doc.root),
    shapes.every((s) => isStrokedLine(s, doc.root)),
  );
}

function create(doc: SymbolDocument, tag: string): Element {
  return doc.root.ownerDocument.createElementNS(SVG_NS, tag);
}

/** Copy of a shape's geometry only. */
function geometryCopy(shape: Element): Element {
  const copy = shape.cloneNode(false) as Element;
  for (const attr of Array.from(copy.attributes)) {
    if (!GEOMETRY_ATTRS.has(attr.name)) copy.removeAttributeNode(attr);
  }
  const rule = shape.getAttribute('fill-rule');
  if (rule) copy.setAttribute('clip-rule', rule);
  return copy;
}

/** Keep exactly `count` children under `parent`, creating the missing ones. */
function syncChildren(
  rec: OpRecorder,
  parent: Element,
  count: number,
  make: () => Element,
): Element[] {
  for (const extra of Array.from(parent.children).slice(count)) rec.move(extra, null, null);
  while (parent.children.length < count) rec.move(make(), parent, null);
  return Array.from(parent.children);
}

/**
 * Bring the level and value label in line with the group's attributes. Only
 * attribute / text changes unless segments are added or removed, so dragging a
 * slider stays one undo step.
 */
function draw(doc: SymbolDocument, rec: OpRecorder, group: Element): void {
  const spec = readFill(group);
  const shapes = baseShapes(group);
  const shapeOutlines = outlines(shapes, doc.root);
  const box = boxOf(shapeOutlines);
  const ring = fitRing(shapeOutlines);
  const level = childByRole(group, 'level')!;

  const cumulative: number[] = [];
  spec.segments.reduce((sum, s, i) => (cumulative[i] = Math.min(100, sum + s.percent)), 0);
  // Painted largest share first, so each earlier segment overlays the one after it.
  const order = spec.segments.map((_, i) => i).reverse();

  const elongated = Math.max(box.width, box.height) >= Math.min(box.width, box.height) * 1.8;
  // Along its long side a bar fills by sliding a copy of its own outline under the
  // clip, so rounded and elliptical ends keep their shape.
  const multiPiece = shapes.length > 1;
  const slides = spec.mode === 'slant' || (spec.mode === 'linear' && (elongated || multiPiece));
  if (slides || spec.mode === 'stroke') {
    const layers = syncChildren(rec, level, spec.segments.length, () => {
      const layer = create(doc, 'g');
      const sizes = shapes.map((s) => {
        const b = boundsFor(s, doc.root)!;
        return b.width * b.height;
      });
      const main = sizes.indexOf(Math.max(...sizes));
      shapes.forEach((s) => layer.appendChild(geometryCopy(s)));
      if (slides) {
        const sides: Element[] = [];
        const ends: Element[] = [];
        shapes.forEach((s, i) => {
          if (i === main) return;
          const shade = geometryCopy(s);
          shade.setAttribute('fill', '#000000');
          const end = spec.mode === 'slant' && boundsFor(s, doc.root)!.width < box.width * 0.5;
          shade.setAttribute('fill-opacity', end ? '0.18' : '0.1');
          if (!end) {
            sides.push(shade);
            return;
          }
          const cover = geometryCopy(s);
          for (const el of [cover, shade]) el.setAttribute('data-sd-end', 'true');
          ends.push(cover, shade);
        });
        layer.append(...sides, ...ends);
      }
      return layer;
    });
    const axis = slantAxis(shapeOutlines) ?? { x: box.width, y: 0 };
    layers.forEach((layer, slot) => {
      const i = order[slot];
      const share = cumulative[i] / 100;
      rec.attr(layer, 'display', share > 0 ? null : 'none');
      if (slides) {
        const rest = 1 - share;
        const offset =
          spec.mode === 'slant'
            ? spec.direction === 'back'
              ? { x: axis.x * rest, y: axis.y * rest }
              : { x: -axis.x * rest, y: -axis.y * rest }
            : slideOffset(box, spec.direction, rest);
        const move = `translate(${round(offset.x, 3)} ${round(offset.y, 3)})`;
        rec.attr(layer, 'transform', move);
        const back = `translate(${round(-offset.x, 3)} ${round(-offset.y, 3)})`;
        for (const end of Array.from(layer.querySelectorAll('[data-sd-end]'))) {
          rec.attr(end, 'transform', back);
        }
        rec.attr(layer, 'fill', spec.segments[i].color);
        return;
      }
      const p = round(share * 100, 2);
      rec.attr(layer, 'fill', 'none');
      rec.attr(layer, 'stroke', spec.segments[i].color);
      Array.from(layer.children).forEach((copy, n) => {
        const source = shapes[n];
        for (const name of ['stroke-width', 'stroke-linecap', 'stroke-linejoin']) {
          rec.attr(copy, name, source.getAttribute(name));
        }
        rec.attr(copy, 'pathLength', '100');
        rec.attr(copy, 'stroke-dasharray', `${p} ${round(100 - p, 2)}`);
        const offset = spec.direction === 'ccw' ? String(round(p - 100, 2)) : '0';
        rec.attr(copy, 'stroke-dashoffset', offset);
        if (copy.localName === 'circle') {
          // A circle's dash starts at 3 o'clock; levels start at 12.
          const [cx, cy] = [num(copy.getAttribute('cx')), num(copy.getAttribute('cy'))];
          const own = source.getAttribute('transform');
          const turn = `rotate(-90 ${cx} ${cy})`;
          rec.attr(copy, 'transform', own ? `${own} ${turn}` : turn);
        }
      });
    });
  } else {
    const layers = syncChildren(rec, level, spec.segments.length, () => create(doc, 'path'));
    const center = ring?.center ?? { x: box.minX + box.width / 2, y: box.minY + box.height / 2 };
    const extent = angularExtent(pointsOf(shapeOutlines), center);
    const start =
      extent.full && group.hasAttribute(START_ATTR)
        ? (num(group.getAttribute(START_ATTR)) * Math.PI) / 180
        : extent.start;
    const radius = Math.hypot(box.width, box.height);
    layers.forEach((layer, slot) => {
      const i = order[slot];
      const share = cumulative[i] / 100;
      let d: string;
      if (spec.mode === 'radial') {
        const sweep = extent.sweep * share;
        const end = extent.full ? start : start + extent.sweep;
        d = wedgePath(center, radius, spec.direction === 'ccw' ? end - sweep : start, sweep);
      } else {
        d = share > 0 ? barPath(box, spec.direction, share) : 'M0 0';
      }
      rec.attr(layer, 'd', d);
      rec.attr(layer, 'fill', spec.segments[i].color);
    });
  }

  drawValue(doc, rec, group, spec, box, ring);
}

/** Offset that leaves `1 - rest` of the box covered, growing in `direction`. */
function slideOffset(box: Box, direction: FillSpec['direction'], rest: number) {
  switch (direction) {
    case 'right':
      return { x: -box.width * rest, y: 0 };
    case 'left':
      return { x: box.width * rest, y: 0 };
    case 'up':
      return { x: 0, y: box.height * rest };
    default:
      return { x: 0, y: -box.height * rest };
  }
}

/** Rectangle covering `share` of the box, growing in `direction`. */
function barPath(box: Box, direction: FillSpec['direction'], share: number): string {
  const w = direction === 'right' || direction === 'left' ? box.width * share : box.width;
  const h = direction === 'up' || direction === 'down' ? box.height * share : box.height;
  const x = round(direction === 'left' ? box.maxX - w : box.minX, 3);
  const y = round(direction === 'up' ? box.maxY - h : box.minY, 3);
  return `M${x} ${y}h${round(w, 3)}v${round(h, 3)}h${-round(w, 3)}Z`;
}

function drawValue(
  doc: SymbolDocument,
  rec: OpRecorder,
  group: Element,
  spec: FillSpec,
  box: Box,
  ring: Ring | null,
): void {
  let label = childByRole(group, 'value');
  if (!spec.showValue) {
    if (label) rec.move(label, null, null);
    return;
  }
  if (!label) {
    label = create(doc, 'text');
    label.setAttribute(ROLE_ATTR, 'value');
    rec.move(label, group, null);
  }
  const band = ring && isBand(ring) ? ring : null;
  const view = readViewBox(doc.root);
  const size = band
    ? band.inner * 0.45
    : Math.min(box.height * 0.7, box.width * 0.3, Math.max(view.width, view.height) / 12);
  const x = band ? band.center.x : box.minX + box.width / 2;
  const y = band ? band.center.y : box.minY + box.height / 2;
  rec.attr(label, 'x', String(round(x, 2)));
  rec.attr(label, 'y', String(round(y, 2)));
  rec.attr(label, 'text-anchor', 'middle');
  rec.attr(label, 'dominant-baseline', 'central');
  rec.attr(label, 'font-family', 'Arial, sans-serif');
  rec.attr(label, 'font-weight', 'bold');
  rec.attr(label, 'font-size', String(round(size, 2)));
  rec.attr(label, 'fill', spec.valueColor);
  rec.attr(label, 'stroke', 'none');
  rec.text(label, `${totalPercent(spec)}%`);
}

// ── Commands ───────────────────────────────────────────────────────────────

interface Initial {
  readonly mode: FillMode;
  readonly direction: FillSpec['direction'];
  readonly segments: readonly FillSegment[];
  /** Degrees where a full ring's fill starts. */
  readonly start: number | null;
  /**
   * Faint paint per shape when the fill takes over drawing the shapes themselves
   * (a solid element, or a drawn multi-colour donut); null keeps them as track.
   */
  readonly ghost: { readonly color: (shape: Element) => string; readonly opacity: string } | null;
}

/**
 * What each drawn arc actually shows, clockwise from `first`. Exported donuts
 * often stack arcs, so an arc's own length overstates its share: the arc painted
 * last wins wherever they overlap.
 */
function visibleArcs(
  arcs: readonly { el: Element; start: number; sweep: number }[],
  first: number,
  sweep: number,
): { el: Element; share: number }[] {
  const STEPS = 1000;
  const TAU = Math.PI * 2;
  const count = new Map<Element, number>();
  for (let i = 0; i < STEPS; i++) {
    const angle = first + (sweep * (i + 0.5)) / STEPS;
    for (let k = arcs.length - 1; k >= 0; k--) {
      if ((((angle - arcs[k].start) % TAU) + TAU) % TAU <= arcs[k].sweep) {
        // Map keeps first-seen order, which is clockwise order.
        count.set(arcs[k].el, (count.get(arcs[k].el) ?? 0) + 1);
        break;
      }
    }
  }
  return [...count].map(([el, n]) => ({ el, share: n / STEPS }));
}

function largestShape(el: Element, root: Element): Element {
  if (el.localName !== 'g') return el;
  const size = (s: Element) => {
    const b = boundsFor(s, root);
    return b ? b.width * b.height : 0;
  };
  const shapes = Array.from(el.children).map((c) => largestShape(c, root));
  return shapes.length ? shapes.reduce((a, b) => (size(b) > size(a) ? b : a)) : el;
}

/** Starting values, read from the artwork's own drawn level when there is one. */
function initialFill(doc: SymbolDocument, { shapes, levels, upright }: FillContainer): Initial {
  const root = doc.root;
  const shapeOutlines = outlines(shapes, root);
  const stroked = shapes.every((s) => isStrokedLine(s, root));
  const mode = modesFor(shapeOutlines, stroked)[0];
  const box = boxOf(shapeOutlines);
  const base = {
    mode,
    direction: upright ? ('up' as const) : defaultDirection(mode, box),
    start: null,
    ghost: null,
  };
  const color = (el: Element, i: number) => {
    const paint = paintOf(largestShape(el, root), 'fill', root);
    return paint && paint !== 'none' ? paint : PALETTE[i % PALETTE.length];
  };
  const percentOf = (share: number) => round(clamp(share * 100, 0, 100), 0);
  const ring = fitRing(shapeOutlines);

  if (mode === 'radial' && ring) {
    const extent = angularExtent(pointsOf(shapeOutlines), ring.center);
    const arcs = (els: readonly Element[]) =>
      els.map((el) => ({ el, ...angularExtent(pointsOf(outlines([el], root)), ring.center) }));
    const degrees = (a: number) => round((a * 180) / Math.PI, 2);

    // Several differently coloured arcs making up one ring are its segments.
    const colours = new Set(shapes.map((s) => paintOf(s, 'fill', root)));
    const parts = arcs(shapes);
    if (!levels.length && colours.size > 1 && parts.every((p) => !p.full)) {
      const first = extent.full ? parts[parts.length - 1].start : extent.start;
      const visible = visibleArcs(parts, first, extent.sweep);
      return {
        ...base,
        direction: 'cw',
        start: degrees(first),
        ghost: { color: () => '#54e9ff', opacity: '0.1' },
        segments: visible.map((v, i) => ({
          percent: round(v.share * 100, 1),
          color: color(v.el, i),
        })),
      };
    }
    if (levels.length) {
      const drawn = arcs(levels);
      return {
        ...base,
        start: extent.full ? degrees(drawn[0].start) : null,
        segments: drawn.map((l, i) => ({
          percent: percentOf(l.sweep / extent.sweep),
          color: color(l.el, i),
        })),
      };
    }
  }

  if (mode === 'slant' && levels.length) {
    const share = slantShare(outlines(levels, root), slantAxis(shapeOutlines)!);
    return { ...base, segments: [{ percent: percentOf(share), color: color(levels[0], 0) }] };
  }

  if (mode === 'linear' && levels.length) {
    const drawn = boxOf(outlines(levels, root));
    const direction =
      !upright && box.width >= box.height
        ? drawn.minX - box.minX <= box.maxX - drawn.maxX
          ? 'right'
          : 'left'
        : box.maxY - drawn.maxY <= drawn.minY - box.minY
          ? 'up'
          : 'down';
    const share = {
      right: (drawn.maxX - box.minX) / box.width,
      left: (box.maxX - drawn.minX) / box.width,
      up: (box.maxY - drawn.minY) / box.height,
      down: (drawn.maxY - box.minY) / box.height,
    }[direction];
    const paint = color(levels[levels.length - 1], 0);
    const main = boundsFor(largestShape(shapes[shapes.length - 1], root), root)!;
    const full = levels.some((l) => {
      const b = boundsFor(l, root)!;
      return b.width >= main.width * 0.97 && b.height >= main.height * 0.97;
    });
    const percent = full ? 100 : percentOf(share);
    const covered = percent >= 97 && !shapes.every((s) => isMuted(doc, color(s, 0)));
    return {
      ...base,
      direction,
      ghost: covered ? { color: () => paint, opacity: '0.18' } : null,
      segments: [{ percent, color: paint }],
    };
  }

  // A coloured solid element on its own: it becomes the level (full), over a faint copy of itself.
  if (
    !stroked &&
    shapes.every((s) => isSolid(s, root)) &&
    !shapes.every((s) => isMuted(doc, color(s, 0)))
  ) {
    const size = (s: Element) => {
      const b = boundsFor(s, root)!;
      return b.width * b.height;
    };
    const main = shapes.reduce((a, b) => (size(b) > size(a) ? b : a));
    return {
      ...base,
      ghost: { color: (s) => color(s, 0), opacity: '0.18' },
      segments: [{ percent: 100, color: color(main, 0) }],
    };
  }

  return {
    ...base,
    segments: [{ percent: DEFAULT_PERCENT, color: stroked ? '#16a34a' : PALETTE[0] }],
  };
}

/** Painted strongly enough to read as a value rather than an empty track. */
function isSolid(el: Element, root: Element): boolean {
  if (paintOf(el, 'fill', root) === 'none') return false;
  return ['opacity', 'fill-opacity'].every((name) => {
    const v = inlineStyleValue(el, name) ?? el.getAttribute(name);
    return v === null || num(v) >= 0.5;
  });
}

/** Grey or washed-out paint: the artwork is an empty track, not a value. */
function isMuted(doc: SymbolDocument, paint: string): boolean {
  const hex = editableColor(doc, paint);
  const rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return Math.max(...rgb) - Math.min(...rgb) < 64;
}

/**
 * Turn the selected shape(s) into one fillable part. `groupId` is the new part
 * id; the name and role of the first shape carry over.
 */
export function makeFillable(
  doc: SymbolDocument,
  els: readonly Element[],
  groupId: string,
): SymbolCommand | null {
  if (!canMakeFillable(doc, els)) return null;
  const container = resolveContainer(doc, els);
  const initial = initialFill(doc, container);
  const { shapes, levels, extras = [] } = container;
  const parent = shapes[0].parentElement!;
  const lead = doc.meta.get(shapes[0])!;
  const rec = new OpRecorder(doc);

  const group = create(doc, 'g');
  group.setAttribute(FILL_ATTR, initial.mode);
  group.setAttribute(DIRECTION_ATTR, initial.direction);
  group.setAttribute(SEGMENTS_ATTR, JSON.stringify(initial.segments));
  if (initial.start !== null) group.setAttribute(START_ATTR, String(initial.start));
  rec.meta(group, {
    ...lead,
    id: groupId,
    baseTransform: null,
    editTransform: IDENTITY_EDIT_TRANSFORM,
    pivot: null,
  });
  rec.move(group, parent, shapes[0]);

  const level = create(doc, 'g');
  level.setAttribute(ROLE_ATTR, 'level');
  if (initial.mode !== 'stroke') {
    const clip = create(doc, 'clipPath');
    const clipId = `sd-fill-clip-${groupId}`;
    clip.setAttribute('id', clipId);
    clip.setAttribute(ROLE_ATTR, 'clip');
    shapes.forEach((s) => clip.appendChild(geometryCopy(s)));
    level.setAttribute('clip-path', `url(#${clipId})`);
    rec.move(clip, group, null);
  }

  // Filled tracks sit under the level; outline-only containers are drawn over it.
  const outlineOnly =
    initial.mode !== 'stroke' && shapes.every((s) => paintOf(s, 'fill', doc.root) === 'none');
  if (outlineOnly) rec.move(level, group, null);
  if (initial.ghost) {
    // The shapes now only give the outline; a faint track shows the empty part.
    for (const shape of shapes) {
      const track = geometryCopy(shape);
      track.setAttribute(ROLE_ATTR, 'track');
      track.setAttribute('fill', initial.ghost.color(shape));
      track.setAttribute('fill-opacity', initial.ghost.opacity);
      rec.move(track, group, null);
    }
  }
  for (const shape of shapes) {
    if (initial.ghost) rec.attr(shape, 'display', 'none');
    rec.move(shape, group, null);
  }
  if (!outlineOnly) rec.move(level, group, null);

  // The old drawn level is kept (hidden) so "remove fill" restores the artwork.
  const hidden = [...levels, ...extras];
  if (hidden.length) {
    const holder = create(doc, 'g');
    holder.setAttribute(ROLE_ATTR, 'replaced');
    holder.setAttribute('display', 'none');
    rec.move(holder, group, null);
    hidden.forEach((old) => rec.move(old, holder, null));
  }

  draw(doc, rec, group);
  const replaced = levels.length > 0;
  return rec.finish({
    selectAfter: [groupId],
    status: { key: `symbolDesigner.status.${replaced ? 'fillReplaced' : 'fillAdded'}` },
  });
}

export type FillPatch = Partial<Omit<FillSpec, 'segments'>>;

function write(
  doc: SymbolDocument,
  group: Element,
  spec: FillSpec,
  mergeKey?: string,
): SymbolCommand | null {
  const rec = new OpRecorder(doc);
  if (spec.mode !== readFill(group).mode) {
    // Each mode draws different elements.
    const level = childByRole(group, 'level')!;
    Array.from(level.children).forEach((c) => rec.move(c, null, null));
  }
  rec.attr(group, FILL_ATTR, spec.mode);
  rec.attr(group, DIRECTION_ATTR, spec.direction);
  rec.attr(group, SEGMENTS_ATTR, JSON.stringify(spec.segments));
  rec.attr(group, SHOW_VALUE_ATTR, spec.showValue ? 'true' : null);
  rec.attr(group, VALUE_COLOR_ATTR, spec.valueColor);
  draw(doc, rec, group);
  return rec.finish({ mergeKey });
}

export function setFillOptions(
  doc: SymbolDocument,
  group: Element,
  patch: FillPatch,
): SymbolCommand | null {
  if (!isFillGroup(group)) return null;
  const merged = { ...readFill(group), ...patch };
  const spec = FILL_DIRECTIONS[merged.mode].includes(merged.direction)
    ? merged
    : {
        ...merged,
        direction: defaultDirection(merged.mode, boxOf(outlines(baseShapes(group), doc.root))),
      };
  const keys = Object.keys(patch).sort().join(',');
  return write(doc, group, spec, `fill:${doc.meta.get(group)!.id}:${keys}`);
}

/** Change one segment. Its percentage is limited to what the others leave free. */
export function setFillSegment(
  doc: SymbolDocument,
  group: Element,
  index: number,
  patch: Partial<FillSegment>,
): SymbolCommand | null {
  if (!isFillGroup(group)) return null;
  const spec = readFill(group);
  if (!spec.segments[index]) return null;
  const others = spec.segments.reduce((s, x, i) => (i === index ? s : s + x.percent), 0);
  const segments = spec.segments.map((s, i) => {
    if (i !== index) return s;
    const next = { ...s, ...patch };
    const percent = round(clamp(next.percent, 0, Math.max(0, 100 - others)), 1);
    return { percent, color: next.color };
  });
  const keys = Object.keys(patch).sort().join(',');
  const key = `fill:${doc.meta.get(group)!.id}:${index}:${keys}`;
  return write(doc, group, { ...spec, segments }, key);
}

export function addFillSegment(doc: SymbolDocument, group: Element): SymbolCommand | null {
  if (!isFillGroup(group)) return null;
  const spec = readFill(group);
  if (spec.segments.length >= MAX_SEGMENTS) return null;
  const segments = [...spec.segments];
  let free = 100 - segments.reduce((s, x) => s + x.percent, 0);
  if (free < 1) {
    // Already full: split the last segment in two.
    const last = segments[segments.length - 1];
    free = round(last.percent / 2, 1);
    segments[segments.length - 1] = { ...last, percent: round(last.percent - free, 1) };
  } else {
    free = Math.min(free, 20);
  }
  segments.push({
    percent: round(free, 1),
    color: PALETTE[segments.length % PALETTE.length],
  });
  return write(doc, group, { ...spec, segments });
}

export function removeFillSegment(
  doc: SymbolDocument,
  group: Element,
  index: number,
): SymbolCommand | null {
  if (!isFillGroup(group)) return null;
  const spec = readFill(group);
  if (spec.segments.length < 2 || !spec.segments[index]) return null;
  return write(doc, group, { ...spec, segments: spec.segments.filter((_, i) => i !== index) });
}

/** Redraw after the container's own style changed (stroke width of a stroked arc). */
export function redrawFill(doc: SymbolDocument, rec: OpRecorder, group: Element): void {
  draw(doc, rec, group);
}

/** Dissolve the fill group, restoring the original shapes and drawn level. */
export function removeFill(doc: SymbolDocument, group: Element): SymbolCommand | null {
  if (!isFillGroup(group) || !group.parentElement) return null;
  const parent = group.parentElement;
  const rec = new OpRecorder(doc);
  const transform = group.getAttribute('transform');
  const hidden = group.getAttribute('display');
  const shapesWereHidden = Array.from(group.children).some((c) => roleOf(c) === 'track');
  const restored: Element[] = [];
  // An exported symbol no longer holds the old pieces: then a drawn track must stay.
  const hasOriginals = Array.from(group.children).some((c) => roleOf(c) === 'replaced');
  const release = (el: Element) => {
    if (transform) {
      const own = el.getAttribute('transform');
      rec.attr(el, 'transform', own ? `${transform} ${own}` : transform);
    }
    if (hidden) rec.attr(el, 'display', hidden);
    rec.move(el, parent, group);
    restored.push(el);
  };
  for (const child of Array.from(group.children)) {
    const role = roleOf(child);
    if (role === null && !(hasOriginals && child.hasAttribute(MADE_ATTR))) {
      if (shapesWereHidden) rec.attr(child, 'display', null);
      release(child);
    } else if (role === 'replaced') {
      Array.from(child.children).forEach(release);
    }
  }
  rec.move(group, null, null);
  return rec.finish({
    selectAfter: restored.map((el) => doc.meta.get(el)?.id).filter((id): id is string => !!id),
    status: { key: 'symbolDesigner.status.fillRemoved' },
  });
}

/** Colour for a colour input: gradients show their first stop. */
export function editableColor(doc: SymbolDocument, paint: string): string {
  const ref = /url\(\s*['"]?#([^'")]+)/.exec(paint)?.[1];
  if (!ref) return toHexColor(paint, PALETTE[0]);
  const target = Array.from(doc.root.querySelectorAll('[id]')).find(
    (n) => n.getAttribute('id') === ref,
  );
  const stop = target?.querySelector('stop');
  return toHexColor(stop?.getAttribute('stop-color'), PALETTE[0]);
}

// ── Opening charts already fillable ────────────────────────────────────────

/** The shapes to turn fillable if `el` is unmistakably (part of) a bar or ring, else null. */
function autoTarget(doc: SymbolDocument, el: Element, chart: boolean): Element[] | null {
  const root = doc.root;
  const own = boundsFor(el, root);
  const view = readViewBox(root);
  // Ticks, dots and legend keys are decoration, not charts.
  if (!own || Math.max(own.width, own.height) < Math.max(view.width, view.height) * 0.15)
    return null;
  const wire = isWireframe(el, root);
  if (wire) return prismAround(el, root)?.levels.length ? [el] : null;
  if (!FILLABLE_TAGS.has(el.localName) || !canContain(el, root)) return null;
  if (paintOf(el, 'fill', root) === 'none') return null;

  const container = () => resolveContainer(doc, [el]);
  // A faint track with a value drawn on it: the library's bar and gauge convention.
  if (!isSolid(el, root)) {
    const ring = fitRing(outlines([el], root));
    const long = Math.max(own.width, own.height) >= Math.min(own.width, own.height) * 2.5;
    if (!long && !(ring && isBand(ring))) return null;
    const found = container();
    if (!found.shapes.includes(el) || !found.levels.length) return null;
    // Soft shadows also nest faint shapes: a real value is solid and, on a bar,
    // starts exactly at one end of it.
    const tol = tolerance(own);
    const real = found.levels.every((level) => {
      if (!isSolid(level, root)) return false;
      if (ring && isBand(ring)) return true;
      const b = boundsFor(level, root)!;
      const gap =
        own.width >= own.height
          ? Math.min(Math.abs(b.minX - own.minX), Math.abs(own.maxX - b.maxX))
          : Math.min(Math.abs(b.minY - own.minY), Math.abs(own.maxY - b.maxY));
      return gap <= tol;
    });
    return real ? [el] : null;
  }
  if (!chart) return null;

  if (cylinderAround(el, root)) return [el];

  const ring = fitRing(outlines([el], root));
  if (ring && isBand(ring)) {
    const near = ring.outer * 0.03;
    const mates = Array.from(el.parentElement!.children).filter((s) => {
      if (!FILLABLE_TAGS.has(s.localName) || paintOf(s, 'fill', root) === 'none') return false;
      const other = fitRing(outlines([s], root));
      return (
        !!other &&
        isBand(other) &&
        Math.hypot(other.center.x - ring.center.x, other.center.y - ring.center.y) <= near &&
        Math.abs(other.outer - ring.outer) <= near &&
        Math.abs(other.inner - ring.inner) <= near
      );
    });
    // Arcs over a full or faint track are its value; otherwise they are segments.
    const track = mates.find((m) => {
      const o = outlines([m], root);
      return !isSolid(m, root) || angularExtent(pointsOf(o), ring.center).full;
    });
    return track ? [track] : mates;
  }

  // A value drawn inside a plain bar, such as a capsule.
  const found = container();
  return found.levels.length && found.shapes.every((s) => isMuted(doc, paintOf(s, 'fill', root)!))
    ? found.shapes
    : null;
}

/**
 * Turn every bar, gauge and ring of a freshly opened symbol into a fillable
 * part, so no separate drawn-level pieces are left to edit. Each looks as it
 * did before. Outside chart symbols only unmistakable bars are converted.
 */
export function autoFill(doc: SymbolDocument, chart: boolean, nextId: () => string): number {
  let made = fillColumns(doc, nextId);
  const candidates: Element[] = [];
  walkShapes(doc.root, candidates);
  for (const el of candidates) {
    if (!doc.root.contains(el)) continue;
    if (el.closest(`[${FILL_ATTR}]`)) continue;
    const target = autoTarget(doc, el, chart);
    const command = target && makeFillable(doc, target, nextId());
    if (command) {
      applyCommand(doc, command);
      made++;
    }
  }
  return made;
}

interface Column {
  readonly el: Element;
  readonly box: Box;
}

/** An upright, solid, axis-aligned rectangle. */
function columnRect(el: Element, root: Element): Column | null {
  if (!FILLABLE_TAGS.has(el.localName) || !isSolid(el, root)) return null;
  const outline = outlineOf(el, root);
  if (!outline || outline.subpaths.length !== 1) return null;
  const straight = outline.subpaths[0].segments.every(
    (s) =>
      s.kind === 'line' && (Math.abs(s.from.x - s.to.x) < 0.5 || Math.abs(s.from.y - s.to.y) < 0.5),
  );
  const box = boxOf([outline]);
  return straight && box.width > 0 && box.height > 0 ? { el, box } : null;
}

/**
 * Stacked column charts have no tracks: each column is rectangles overlaid on
 * one baseline. Each becomes one fillable bar, a segment per colour, measured
 * against the tallest column.
 */
function fillColumns(doc: SymbolDocument, nextId: () => string): number {
  const root = doc.root;
  const parents = [root, ...Array.from(root.querySelectorAll('g'))].filter(
    (p) => !p.closest(`defs, clipPath, mask, [${FILL_ATTR}]`),
  );
  let made = 0;
  for (const parent of parents) {
    const stacks = new Map<string, Column[]>();
    for (const child of Array.from(parent.children)) {
      const column = columnRect(child, root);
      if (!column) continue;
      const { minX, width, maxY } = column.box;
      const key = [minX, width, maxY].map((v) => Math.round(v)).join(':');
      stacks.set(key, [...(stacks.get(key) ?? []), column]);
    }
    const columns = [...stacks.values()].filter((s) => s.length > 1);
    // Three or more on a shared baseline make a chart, not a coincidence.
    if (columns.length < 3) continue;
    const baseline = Math.round(columns[0][0].box.maxY);
    if (columns.some((s) => Math.round(s[0].box.maxY) !== baseline)) continue;
    const top = Math.min(...columns.flatMap((s) => s.map((c) => c.box.minY)));
    for (const stack of columns) {
      const command = makeColumn(doc, stack, top, nextId());
      if (command) {
        applyCommand(doc, command);
        made++;
      }
    }
  }
  return made;
}

function makeColumn(
  doc: SymbolDocument,
  stack: readonly Column[],
  top: number,
  groupId: string,
): SymbolCommand | null {
  const pieces = [...stack].sort((a, b) => a.box.height - b.box.height);
  const { minX, width, maxY } = pieces[0].box;
  const full = maxY - top;
  let below = 0;
  const segments = pieces.map(({ el, box }) => {
    const percent = round(((box.height - below) / full) * 100, 1);
    below = box.height;
    return { percent, color: paintOf(el, 'fill', doc.root)! };
  });

  const track = create(doc, 'rect');
  const attrs = { x: minX, y: top, width, height: full };
  for (const [name, value] of Object.entries(attrs)) {
    track.setAttribute(name, String(round(value, 3)));
  }
  track.setAttribute('fill', '#54e9ff');
  track.setAttribute('fill-opacity', '0.1');
  track.setAttribute(MADE_ATTR, 'true');

  const anchor = stack[0].el;
  const lead = doc.meta.get(anchor)!;
  const rec = new OpRecorder(doc);
  const group = create(doc, 'g');
  group.setAttribute(FILL_ATTR, 'linear');
  group.setAttribute(DIRECTION_ATTR, 'up');
  group.setAttribute(SEGMENTS_ATTR, JSON.stringify(segments));
  rec.meta(group, { ...lead, id: groupId, baseTransform: null, pivot: null });
  rec.move(group, anchor.parentElement, anchor);

  const clipId = `sd-fill-clip-${groupId}`;
  const clip = create(doc, 'clipPath');
  clip.setAttribute('id', clipId);
  clip.setAttribute(ROLE_ATTR, 'clip');
  clip.appendChild(geometryCopy(track));
  const level = create(doc, 'g');
  level.setAttribute(ROLE_ATTR, 'level');
  level.setAttribute('clip-path', `url(#${clipId})`);
  const holder = create(doc, 'g');
  holder.setAttribute(ROLE_ATTR, 'replaced');
  holder.setAttribute('display', 'none');
  for (const node of [clip, track, level, holder]) rec.move(node, group, null);
  stack.forEach(({ el }) => rec.move(el, holder, null));

  draw(doc, rec, group);
  return rec.finish();
}

/** Part shapes in paint order (definitions and clip paths are not artwork). */
function walkShapes(container: Element, out: Element[]): void {
  for (const child of Array.from(container.children)) {
    if (child.localName === 'g' || child.localName === 'a') walkShapes(child, out);
    else if (FILLABLE_TAGS.has(child.localName)) out.push(child);
  }
}

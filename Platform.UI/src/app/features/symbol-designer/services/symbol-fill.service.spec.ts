import { SymbolDocument } from '../models/symbol.model';
import { docFrom, fingerprint, readSample } from '../testing/symbol-fixtures';
import { buildBreakdown } from './symbol-breakdown.service';
import { exportSymbol } from './symbol-export.service';
import {
  addFillSegment,
  autoFill,
  canMakeFillable,
  makeFillable,
  readFill,
  removeFill,
  setFillOptions,
  setFillSegment,
  suggestsFill,
} from './symbol-fill.service';
import { SymbolHistoryService } from './symbol-history.service';

const svg = (body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200">${body}</svg>`;

describe('symbol fill', () => {
  let history: SymbolHistoryService;
  beforeEach(() => (history = new SymbolHistoryService()));

  /** Make the shapes at `indexes` (document order) fillable; returns the fill group. */
  function fill(doc: SymbolDocument, ...indexes: number[]): Element {
    const parts = buildBreakdown(doc).flat;
    const els = indexes.map((i) => buildBreakdown(doc).byId.get(parts[i].id)!);
    history.execute(doc, makeFillable(doc, els, 'fill-1')!);
    return buildBreakdown(doc).byId.get('fill-1')!;
  }

  it.each([
    ['chart-parts/side-bar-red.svg', 0, 'linear', 'up', 20],
    ['chart-parts/side-bar-orange.svg', 1, 'linear', 'up', 38],
    ['charts/chart-progress-bar.svg', 0, 'linear', 'right', 77],
  ])('reads the drawn level of %s', (file, index, mode, direction, percent) => {
    const doc = docFrom(readSample(file));
    const spec = readFill(fill(doc, index));
    expect(spec.mode).toBe(mode);
    expect(spec.direction).toBe(direction);
    expect(spec.segments).toHaveLength(1);
    expect(spec.segments[0].percent).toBe(percent);
    // The old level is folded into the one fillable part.
    expect(buildBreakdown(doc).flat).toHaveLength(1);
  });

  it.each(['chart-parts/gauge-arc-red-empty.svg', 'chart-parts/gauge-arc-cyan-empty.svg'])(
    'fills %s as an arc',
    (file) => {
      const spec = readFill(fill(docFrom(readSample(file)), 0));
      expect(spec.mode).toBe('radial');
      expect(spec.segments[0].percent).toBeGreaterThan(5);
      expect(spec.segments[0].percent).toBeLessThan(95);
    },
  );

  it('turns a three-colour donut into three segments', () => {
    const spec = readFill(
      fill(docFrom(readSample('chart-parts/donut-three-segment.svg')), 0, 1, 2),
    );
    expect(spec.mode).toBe('radial');
    expect(spec.segments).toHaveLength(3);
    const total = spec.segments.reduce((s, x) => s + x.percent, 0);
    expect(total).toBeGreaterThan(97);
    expect(total).toBeLessThanOrEqual(101);
  });

  it('starts an empty capsule at the default, ignoring its thin outline', () => {
    const doc = docFrom(readSample('chart-parts/capsule-empty.svg'));
    expect(readFill(fill(doc, 2)).segments[0].percent).toBe(50);
  });

  it('reads an inset level, so nothing is left floating inside the capsule', () => {
    const doc = docFrom(readSample('chart-parts/capsule-filled-red.svg'));
    const group = fill(doc, 2);
    const spec = readFill(group);
    expect(spec.direction).toBe('up');
    expect(spec.segments[0].color.toUpperCase()).toBe('#FF4858');
    expect(group.querySelector('[data-sd-fill-role="replaced"]')!.children).toHaveLength(1);
  });

  it('fills a 3D bar along its slanted axis', () => {
    const doc = docFrom(readSample('chart-parts/bar-3d-blue.svg'));
    // 0 is the drawn level group; its three faces follow, then the three outlines.
    const outlines = buildBreakdown(doc)
      .roots.filter((p) => p.tag === 'path')
      .map((p) => buildBreakdown(doc).byId.get(p.id)!);
    history.execute(doc, makeFillable(doc, outlines, 'fill-1')!);
    const spec = readFill(buildBreakdown(doc).byId.get('fill-1')!);
    expect(spec.mode).toBe('slant');
    expect(spec.segments[0].percent).toBe(60);
  });

  it.each(['chart-parts/bar-3d-blue.svg', 'chart-parts/bar-3d-red.svg'])(
    'fills the whole of %s whichever piece is picked',
    (file) => {
      const total = buildBreakdown(docFrom(readSample(file))).flat.length;
      for (let i = 0; i < total; i++) {
        const doc = docFrom(readSample(file));
        history = new SymbolHistoryService();
        const group = fill(doc, i);
        // One part is left: no stray faces beside or on top of the bar.
        expect(buildBreakdown(doc).flat).toHaveLength(1);
        expect(readFill(group).mode).toBe('slant');
        expect(group.querySelectorAll(':scope > path')).toHaveLength(3);
      }
    },
  );

  it('fills only the picked bar of a chart with several', () => {
    const doc = docFrom(readSample('charts/bar-3d-combined.svg'));
    const outline = doc.root.querySelectorAll('path[stroke="white"]')[3];
    history.execute(doc, makeFillable(doc, [outline], 'fill-1')!);
    const group = buildBreakdown(doc).byId.get('fill-1')!;
    expect(group.querySelectorAll(':scope > path')).toHaveLength(3);
    expect(group.querySelectorAll('[data-sd-fill-role="replaced"] path')).toHaveLength(3);
    expect(doc.root.querySelectorAll('path[stroke="white"]')).toHaveLength(9);
  });

  it.each([0, 1])('fills the whole cylinder from piece %i, starting full', (index) => {
    const doc = docFrom(readSample('chart-parts/cylinder-3d-blue.svg'));
    const group = fill(doc, index);
    expect(buildBreakdown(doc).flat).toHaveLength(1);
    expect(readFill(group).segments[0].percent).toBe(100);
  });

  it.each([4, 10])('fills a stacked cylinder as one, from layer path %i', (index) => {
    const doc = docFrom(readSample('charts/cylinder-3d-combined.svg'));
    // 4 is the lower body of the first cylinder; 10 is the coloured copy on top of it.
    const body = Array.from(doc.root.querySelectorAll('path'))[index];
    history.execute(doc, makeFillable(doc, [body], 'fill-1')!);
    const group = buildBreakdown(doc).byId.get('fill-1')!;
    const outline = body.getAttribute('d');
    const left = Array.from(doc.root.querySelectorAll('path')).filter(
      (p) => p.getAttribute('d') === outline && !p.closest('[data-sd-fill]'),
    );
    // No copy of this body remains outside the fillable part.
    expect(left).toHaveLength(0);
    expect(readFill(group).segments[0].color.toUpperCase()).toBe('#76CBFF');
  });

  it.each([6, 8])('takes the lid and pin with a short cylinder (path %i)', (index) => {
    const doc = docFrom(readSample('charts/cylinder-3d-combined.svg'));
    const body = Array.from(doc.root.querySelectorAll('path'))[index];
    history.execute(doc, makeFillable(doc, [body], 'fill-1')!);
    const group = buildBreakdown(doc).byId.get('fill-1')!;
    expect(group.querySelectorAll(':scope > path:not([data-sd-fill-role])')).toHaveLength(2);
    // Old coloured copies and the three marker pieces are all out of the way.
    expect(
      group.querySelector('[data-sd-fill-role="replaced"]')!.children.length,
    ).toBeGreaterThanOrEqual(4);
  });

  /** Open a sample the way the designer does for chart folders. */
  function open(file: string, chart = true) {
    const doc = docFrom(readSample(file));
    buildBreakdown(doc);
    let n = 0;
    const made = autoFill(doc, chart, () => `fill-${++n}`);
    return { doc, made, parts: buildBreakdown(doc).flat };
  }

  it.each([
    ['chart-parts/bar-3d-blue.svg', 1, 1],
    ['chart-parts/gauge-arc-cyan-empty.svg', 1, 1],
    ['chart-parts/donut-three-segment.svg', 1, 1],
    ['charts/bar-3d-combined.svg', 3, 4],
    ['kpi-cards/kpi-card-side-bar-red.svg', 1, 4],
  ])('opens %s with its drawn levels already folded into fills', (file, made, parts) => {
    const result = open(file, !file.startsWith('kpi'));
    expect(result.made).toBe(made);
    expect(result.parts).toHaveLength(parts);
  });

  it('opens each weekly column as one bar with a segment per colour', () => {
    const { parts, made, doc } = open('charts/chart-bar-stacked-weekly.svg');
    expect(made).toBe(7);
    const bars = parts.filter((p) => p.kind === 'fill');
    const first = readFill(buildBreakdown(doc).byId.get(bars[0].id)!);
    expect(first.segments.map((s) => s.color)).toEqual(['#76CBFF', '#F9C77C']);
    // Sunday: 194 and 132 of the tallest column's 398.
    expect(first.segments.map((s) => s.percent)).toEqual([48.7, 33.2]);
  });

  it('leaves illustrations alone when a file is imported', () => {
    for (const file of ['illustrations/iso-bed.svg', 'illustrations/iso-medical-cycle.svg']) {
      expect(open(file, false).made, file).toBe(0);
    }
  });

  it('leaves the replaced pieces out of the exported symbol', () => {
    const { doc } = open('chart-parts/bar-3d-blue.svg');
    const out = exportSymbol(doc, 'bar', '2026-01-01T00:00:00Z');
    expect(out.svg).not.toContain('data-sd-fill-role="replaced"');
    expect(buildBreakdown(docFrom(out.svg)).flat).toHaveLength(1);
  });

  it('keeps a column when its fill is removed after export and re-import', () => {
    const { doc } = open('charts/chart-bar-stacked-weekly.svg');
    const again = docFrom(exportSymbol(doc, 'weekly', '2026-01-01T00:00:00Z').svg);
    const bar = buildBreakdown(again).flat.find((p) => p.kind === 'fill')!;
    const before = buildBreakdown(again).flat.length;
    history.execute(again, removeFill(again, buildBreakdown(again).byId.get(bar.id)!)!);
    expect(buildBreakdown(again).flat).toHaveLength(before);
  });

  it.each([
    ['icons/icon-ambulance.svg'],
    ['icons/icon-bed.svg'],
    ['icons/tile-heartbeat.svg'],
    ['charts/radar-weekly.svg'],
  ])('does not offer fill on any part of the line art in %s', (file) => {
    const doc = docFrom(readSample(file));
    const { flat, byId } = buildBreakdown(doc);
    const offered = flat.filter((p) => p.kind !== 'group' && suggestsFill(doc, [byId.get(p.id)!]));
    expect(offered).toHaveLength(0);
  });

  it('offers fill on a bar and a progress circle but not on a square or a dot', () => {
    const doc = docFrom(
      svg(
        '<rect x="10" y="10" width="150" height="20" fill="#09f"/>' +
          '<circle cx="100" cy="100" r="40" fill="none" stroke="#09f" stroke-width="10"/>' +
          '<rect x="10" y="150" width="40" height="40" fill="#09f"/>' +
          '<circle cx="180" cy="180" r="4" fill="#09f"/>',
      ),
    );
    const { byId, flat } = buildBreakdown(doc);
    const offered = flat.filter((p) => suggestsFill(doc, [byId.get(p.id)!]));
    expect(offered.map((p) => byId.get(p.id)!.getAttribute('width') ?? 'circle').sort()).toEqual([
      '150',
      'circle',
    ]);
  });

  it('clips the level to the shape and updates it in one undo step per drag', () => {
    const doc = docFrom(svg('<rect x="10" y="20" width="100" height="10" fill="#222222"/>'));
    const group = fill(doc, 0);
    const level = group.querySelector('[data-sd-fill-role="level"]')!;
    expect(level.getAttribute('clip-path')).toBe('url(#sd-fill-clip-fill-1)');
    for (const percent of [10, 20, 30]) {
      history.execute(doc, setFillSegment(doc, group, 0, { percent })!);
    }
    expect(level.firstElementChild!.getAttribute('transform')).toBe('translate(-70 0)');
    history.undo(doc);
    expect(level.firstElementChild!.getAttribute('transform')).toBe('translate(-50 0)');
  });

  it('never lets segments exceed 100%', () => {
    const doc = docFrom(svg('<rect width="100" height="10"/>'));
    const group = fill(doc, 0);
    history.execute(doc, addFillSegment(doc, group)!);
    history.execute(doc, setFillSegment(doc, group, 0, { percent: 95 })!);
    expect(readFill(group).segments.map((s) => s.percent)).toEqual([80, 20]);
  });

  it('shows the percentage and fills a stroked ring along its line', () => {
    const doc = docFrom(
      svg('<circle cx="100" cy="100" r="50" fill="none" stroke="#333333" stroke-width="10"/>'),
    );
    const group = fill(doc, 0);
    expect(readFill(group).mode).toBe('stroke');
    history.execute(doc, setFillOptions(doc, group, { showValue: true })!);
    expect(group.querySelector('text')!.textContent).toBe('50%');
    expect(group.querySelector('[pathLength]')!.getAttribute('stroke-dasharray')).toBe('50 50');
  });

  it('restores the original artwork on remove and on undo', () => {
    for (const file of ['chart-parts/side-bar-red.svg', 'chart-parts/donut-three-segment.svg']) {
      const doc = docFrom(readSample(file));
      const before = fingerprint(doc.root);
      const count = buildBreakdown(doc).flat.length;
      const group = fill(
        doc,
        ...Array.from({ length: count }, (_, i) => i).slice(0, count === 3 ? 3 : 1),
      );
      history.execute(doc, removeFill(doc, group)!);
      expect(fingerprint(doc.root)).toBe(before);
      history.undo(doc);
      history.undo(doc);
      expect(fingerprint(doc.root)).toBe(before);
    }
  });

  it('survives export and re-import', () => {
    const doc = docFrom(readSample('charts/chart-progress-bar.svg'));
    fill(doc, 0);
    const out = exportSymbol(doc, 'bar', '2026-01-01T00:00:00Z');
    expect(out.definition.elements[0].level?.segments[0].percent).toBe(77);
    const again = buildBreakdown(docFrom(out.svg));
    expect(again.flat).toHaveLength(1);
    expect(again.flat[0].kind).toBe('fill');
    expect(again.flat[0].fillPercent).toBe(77);
  });

  it('does not offer a fill for text or groups', () => {
    const doc = docFrom(svg('<text x="1" y="1">a</text><g><rect width="5" height="5"/></g>'));
    const b = buildBreakdown(doc);
    for (const part of b.roots) {
      expect(canMakeFillable(doc, [b.byId.get(part.id)!])).toBe(false);
    }
  });
});

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildBreakdown } from '../services/symbol-breakdown.service';
import { docFrom, readSample } from '../testing/symbol-fixtures';
import {
  EN_PART_NAMES,
  PartNameTranslator,
  colorName,
  englishPartNames,
  formatPartLabel,
  humanizeName,
  isGeneratedId,
  looksLikeText,
} from './part-naming';
import { boundsOf } from './path-geometry';

const svg = (body: string, defs = '') =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400" fill="none"><defs>${defs}</defs>${body}</svg>`;

/** English names of all parts, in document order. */
const names = (body: string, defs = '') =>
  buildBreakdown(docFrom(svg(body, defs))).flat.map((p) => p.name);
const nameOf = (body: string, defs = '') => names(body, defs)[0];

/** A circle as Figma exports it: four cubic Béziers. */
const figmaCircle = (cx: number, cy: number, r: number) => {
  const k = 0.5523 * r;
  return (
    `M${cx} ${cy + r}C${cx + k} ${cy + r} ${cx + r} ${cy + k} ${cx + r} ${cy}` +
    `C${cx + r} ${cy - k} ${cx + k} ${cy - r} ${cx} ${cy - r}` +
    `C${cx - k} ${cy - r} ${cx - r} ${cy - k} ${cx - r} ${cy}` +
    `C${cx - r} ${cy + k} ${cx - k} ${cy + r} ${cx} ${cy + r}Z`
  );
};

const i18n = (lang: string) =>
  JSON.parse(readFileSync(`src/assets/i18n/${lang}.json`, 'utf8').replace(/^﻿/, ''));

describe('part naming: shapes from geometry', () => {
  it.each([
    ['<rect width="20" height="20" fill="#000"/>', 'Black square'],
    ['<rect width="40" height="20" fill="#000"/>', 'Black rectangle'],
    ['<rect width="40" height="20" rx="4" fill="#000"/>', 'Black rounded rectangle'],
    ['<rect width="40" height="20" rx="10" fill="#000"/>', 'Black pill'],
    ['<rect width="20" height="20" rx="10" fill="#000"/>', 'Black circle'],
    ['<rect width="100" height="2" fill="#000"/>', 'Black horizontal bar'],
    ['<ellipse rx="10" ry="5" fill="#000"/>', 'Black ellipse'],
    ['<line x2="10" stroke="#000"/>', 'Black horizontal line'],
    ['<line y2="10" stroke="#000"/>', 'Black vertical line'],
    ['<line x2="10" y2="10" stroke="#000"/>', 'Black diagonal line'],
    ['<polyline points="0,0 10,5 20,0" stroke="#000"/>', 'Black polyline'],
    ['<polygon points="0,0 10,0 5,8" fill="#000"/>', 'Black triangle'],
    ['<polygon points="5,0 10,5 5,10 0,5" fill="#000"/>', 'Black diamond'],
    ['<polygon points="0,10 20,10 25,0 5,0" fill="#000"/>', 'Black parallelogram'],
    ['<polygon points="0,10 30,10 20,0 10,0" fill="#000"/>', 'Black trapezoid'],
    ['<polygon points="0,0 10,0 14,4 10,9 3,9 0,4 -1,2" fill="#000"/>', 'Black polygon (7 sides)'],
  ])('%s → %s', (body, expected) => {
    expect(nameOf(body)).toBe(expected);
  });

  it('recognizes circles, ellipses and rings drawn as paths', () => {
    expect(nameOf(`<path d="${figmaCircle(50, 50, 20)}" fill="#ef4444"/>`)).toBe('Red circle');
    expect(nameOf('<path d="M0 10A20 10 0 1 0 40 10A20 10 0 1 0 0 10Z" fill="#000"/>')).toBe(
      'Black ellipse',
    );
    const ring = `${figmaCircle(50, 50, 20)}${figmaCircle(50, 50, 12)}`;
    expect(nameOf(`<path d="${ring}" fill-rule="evenodd" fill="#000"/>`)).toBe('Black ring');
  });

  it('recognizes arcs, arc bands, pie slices and circle segments', () => {
    expect(nameOf('<path d="M0 50A50 50 0 0 1 100 50" stroke="#22c55e"/>')).toBe('Green arc');
    expect(nameOf('<path d="M0 50A50 50 0 0 1 100 50H80A30 30 0 0 0 20 50Z" fill="#000"/>')).toBe(
      'Black arc band',
    );
    expect(nameOf('<path d="M50 50L100 50A50 50 0 0 0 50 0Z" fill="#000"/>')).toBe(
      'Black pie slice',
    );
    expect(nameOf('<path d="M0 50A50 50 0 0 1 100 50Z" fill="#000"/>')).toBe(
      'Black circle segment',
    );
    // The real gauge arc from the sample library.
    const gauge = buildBreakdown(docFrom(readSample('chart-parts/gauge-arc-cyan-empty.svg')));
    expect(gauge.flat.map((p) => p.label?.shape)).toEqual(['arcBand', 'arcBand']);
  });

  it('treats nearly straight Béziers as lines (rotated rectangles stay rectangles)', () => {
    // A rotated 10×4 rectangle whose long edges are written as flat curves.
    expect(
      nameOf('<path d="M0 0C3 3 4 4 7.07 7.07L4.24 9.9C3 8.5 2 7.5 -2.83 2.83Z" fill="#000"/>'),
    ).toBe('Black rectangle');
  });

  it('names organic outlines by their corners', () => {
    const smooth = '<path d="M0 10C0 0 30 0 30 10C30 25 20 30 10 25C3 22 0 18 0 10Z" fill="#000"/>';
    const drop =
      '<path d="M10 0C10 0 20 12 20 18C20 24 15 28 10 28C5 28 0 24 0 18C0 12 10 0 10 0Z" fill="#000"/>';
    const leaf = '<path d="M0 20C5 5 25 5 40 20C25 35 5 35 0 20Z" fill="#000"/>';
    expect(names(smooth + drop + leaf)).toEqual([
      'Black rounded shape',
      'Black teardrop',
      'Black leaf',
    ]);
  });

  it('describes compound paths: repeats, holes, text outlines', () => {
    const dots = [10, 40, 70].map((x) => figmaCircle(x, 10, 5)).join('');
    expect(nameOf(`<path d="${dots}" fill="#000"/>`)).toBe('Black circle ×3');
    const frame = 'M0 0H40V40H0Z M10 10H30V30H10Z';
    expect(nameOf(`<path d="${frame}" fill-rule="evenodd" fill="#000"/>`)).toBe(
      'Black square with hole',
    );
    // Real Figma output: the outlined text of the admission counter card.
    const card = buildBreakdown(docFrom(readSample('counters/counter-card-admission.svg')));
    expect(card.flat.some((p) => p.label?.shape === 'outlinedText')).toBe(true);
  });

  it('detects text outlines only for glyph-like rows', () => {
    const box = (minX: number, minY: number, w: number, h: number) =>
      boundsOf([
        { x: minX, y: minY },
        { x: minX + w, y: minY + h },
      ]);
    // "Ab1": glyphs on one baseline, left to right.
    expect(looksLikeText([box(0, 0, 8, 10), box(9, 2, 6, 8), box(16, 0, 4, 10)])).toBe(true);
    // A tall bar next to a small square is not text.
    expect(looksLikeText([box(0, 0, 4, 40), box(6, 30, 8, 8)])).toBe(false);
    // Stacked shapes (not left to right).
    expect(looksLikeText([box(0, 0, 10, 10), box(2, 0, 10, 10)])).toBe(false);
  });
});

describe('part naming: paint', () => {
  it('names fills, outlines, gradients and inherited paint', () => {
    const grad =
      '<linearGradient id="g"><stop stop-color="#ffffff"/><stop offset="1" stop-color="#2563eb"/></linearGradient>';
    expect(
      names(
        '<rect width="20" height="20" fill="#f97316"/>' +
          '<rect width="20" height="20" stroke="#ffffff" stroke-width="2"/>' +
          '<rect width="20" height="20" fill="url(#g)"/>' +
          '<g fill="#a855f7"><rect width="20" height="10"/></g>' +
          '<rect width="20" height="20" style="fill:#16a34a"/>',
        grad,
      ),
    ).toEqual([
      'Orange square',
      'White square outline',
      'Blue gradient square', // the most saturated stop represents the gradient
      'Group · purple rectangle',
      'Purple rectangle',
      'Green square',
    ]);
  });

  it.each([
    ['#ff0000', 'red', undefined],
    ['#fca5a5', 'red', 'light'],
    ['#7f1d1d', 'red', 'dark'],
    ['#f59e0b', 'orange', undefined],
    ['#facc15', 'yellow', undefined],
    ['#22c55e', 'green', undefined],
    ['#14b8a6', 'teal', undefined],
    ['#06b6d4', 'cyan', undefined],
    ['#2563eb', 'blue', undefined],
    ['#7c3aed', 'purple', undefined],
    ['#ec4899', 'pink', undefined],
    ['#78350f', 'brown', undefined],
    ['#808080', 'gray', undefined],
    ['#111111', 'black', undefined],
    ['#fafafa', 'white', undefined],
  ])('colorName(%s) → %s %s', (hex, color, tone) => {
    expect(colorName(hex)).toEqual(tone ? { color, tone } : { color });
  });
});

describe('part naming: groups, instances, numbering', () => {
  it('describes groups by effect and contents', () => {
    const filters =
      '<filter id="sh"><feOffset dy="2"/><feGaussianBlur stdDeviation="2"/></filter>' +
      '<filter id="bl"><feGaussianBlur stdDeviation="4"/></filter><clipPath id="c"><rect/></clipPath>';
    expect(
      names(
        '<g clip-path="url(#c)"><rect width="1" height="1"/><circle r="1"/></g>' +
          '<g filter="url(#sh)"><circle r="4" fill="#2563eb"/></g>' +
          '<g filter="url(#bl)"><line x2="1" stroke="#000"/><line x2="2" stroke="#000"/></g>' +
          '<g></g>',
        filters,
      ),
    ).toEqual([
      'Clipped group (2 parts)',
      'Square', // children follow their group (unpainted: the root has fill="none")
      'Circle',
      'Group with shadow · blue circle',
      'Blue circle',
      'Blurred group · horizontal line ×2',
      'Black horizontal line 2',
      'Black horizontal line 1',
      'Empty group',
    ]);
  });

  it('names <use> after what it instantiates', () => {
    expect(nameOf('<use href="#path12"/>', '<circle id="path12" r="3" fill="#ef4444"/>')).toBe(
      'Instance of red circle',
    );
  });

  it('numbers look-alike siblings top to bottom, per parent', () => {
    expect(
      names(
        '<line x2="1" stroke="#000"/><line x2="1" stroke="#000"/>' +
          '<g><line x2="1" stroke="#000"/></g>',
      ),
    ).toEqual([
      'Black horizontal line 2',
      'Black horizontal line 1',
      'Group · black horizontal line',
      'Black horizontal line', // alone in its group: no number
    ]);
  });
});

describe('part naming: names from the source file', () => {
  it('prefers <title>, aria-label, inkscape:label and meaningful ids', () => {
    expect(
      names(
        '<g><title>Inlet valve</title><rect width="1" height="1"/></g>' +
          '<rect aria-label="Level indicator" width="1" height="1"/>' +
          '<path inkscape:label="Pump housing" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" d="M0 0H1V1Z"/>' +
          '<circle id="motorFan_blade" r="1"/>' +
          '<circle id="path1234" r="1" fill="#000"/>',
      ),
    ).toEqual([
      'Inlet valve',
      'Square',
      'Level indicator',
      'Pump housing',
      'Motor fan blade',
      'Black circle', // generated id ignored
    ]);
  });

  it.each([
    'clip0_827_10592',
    'paint3_linear_1_2',
    'image0_827_7720',
    'Vector',
    'Group 12',
    'Rectangle-5',
    'path1234',
    'g56-7',
    'Layer_1',
    '_x31_',
    'p-0-3-1',
    'element-1a2b3c4d',
    'a1b2c3d4e5',
    '123',
    'x',
  ])('treats %s as generated', (id) => {
    expect(isGeneratedId(id)).toBe(true);
  });

  it.each(['pump', 'valve_inlet', 'TankLevel', 'مضخة'])('keeps %s as meaningful', (id) => {
    expect(isGeneratedId(id)).toBe(false);
  });

  it('humanizes source names', () => {
    expect(humanizeName('pump_body-left')).toBe('Pump body left');
    expect(humanizeName('motorFanBlade')).toBe('Motor fan blade');
    expect(humanizeName('PLC Rack')).toBe('PLC Rack');
  });
});

describe('part naming: translation', () => {
  it('the English dictionary in code equals symbolDesigner.partNames in en.json', () => {
    expect(i18n('en').symbolDesigner.partNames).toEqual(EN_PART_NAMES);
  });

  it('renders the same labels in Arabic (no gender agreement needed)', () => {
    const dict = i18n('ar').symbolDesigner.partNames;
    const ar: PartNameTranslator = (key, params) => {
      const raw = key.split('.').reduce((o: Record<string, unknown>, k) => o[k] as never, dict);
      return String(raw).replace(/\{\{\s*(\w+)\s*\}\}/g, (_, p: string) =>
        String(params?.[p] ?? ''),
      );
    };
    const label = (body: string) => buildBreakdown(docFrom(svg(body))).flat[0].label!;
    expect(formatPartLabel(label('<circle r="5" fill="#ef4444"/>'), ar)).toBe(
      'دائرة باللون الأحمر',
    );
    expect(formatPartLabel(label('<rect width="5" height="5" stroke="#fff"/>'), ar)).toBe(
      'حدود مربع باللون الأبيض',
    );
    expect(
      formatPartLabel(
        label(
          '<g><rect width="1" height="1"/><rect width="1" height="1"/><rect width="1" height="1"/></g>',
        ),
        ar,
      ),
    ).toBe('مجموعة · مربع ×3');
  });

  it('formats every shape and colour without leftover placeholders', () => {
    for (const shape of Object.keys(EN_PART_NAMES.shapes)) {
      for (const color of Object.keys(EN_PART_NAMES.colors)) {
        const text = formatPartLabel(
          {
            shape: shape as never,
            paint: { style: 'fill', color: color as never, tone: 'light' },
            count: 3,
            of: 'circle',
            index: 2,
          },
          englishPartNames,
        );
        expect(text).not.toMatch(/\{\{|undefined|shapes\.|colors\./);
      }
    }
  });
});

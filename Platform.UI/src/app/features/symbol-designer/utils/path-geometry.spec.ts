import { describe, expect, it } from 'vitest';
import { fitCircle, parsePathData, parsePoints, pointAt } from './path-geometry';

const kinds = (d: string) =>
  parsePathData(d).map((sp) => sp.segments.map((s) => s.kind[0]).join(''));

describe('parsePathData', () => {
  it('parses absolute and relative commands into absolute segments', () => {
    const [sp] = parsePathData('M10 10 h5 v5 L0 0 l2 2 z');
    expect(sp.closed).toBe(true);
    expect(sp.segments.map((s) => s.to)).toEqual([
      { x: 15, y: 10 },
      { x: 15, y: 15 },
      { x: 0, y: 0 },
      { x: 2, y: 2 },
      { x: 10, y: 10 }, // closing line back to the start
    ]);
  });

  it('treats extra moveto pairs as linetos and handles compact number syntax', () => {
    const [sp] = parsePathData('M0-1.5.5 3,4 5');
    expect(sp.start).toEqual({ x: 0, y: -1.5 });
    expect(sp.segments.map((s) => s.to)).toEqual([
      { x: 0.5, y: 3 },
      { x: 4, y: 5 },
    ]);
  });

  it('reads compact arc flags ("a1 1 0 011 1")', () => {
    const [sp] = parsePathData('M0 0a1 1 0 011 1');
    const arc = sp.segments[0];
    expect(arc.kind).toBe('arc');
    expect(arc.to).toEqual({ x: 1, y: 1 });
  });

  it('reflects control points for S and T', () => {
    const [sp] = parsePathData('M0 0 C0 10 10 10 10 0 S20 -10 20 0');
    const s = sp.segments[1];
    expect(s.kind === 'cubic' && s.c1).toEqual({ x: 10, y: -10 });
    const [q] = parsePathData('M0 0 Q5 10 10 0 T20 0');
    const t = q.segments[1];
    expect(t.kind === 'quad' && t.c).toEqual({ x: 15, y: -10 });
  });

  it('starts a new subpath after Z and drops lone movetos', () => {
    expect(kinds('M0 0 L1 0 Z L2 2 M5 5 M6 6 L7 7')).toEqual(['ll', 'l', 'l']);
  });

  it('stops at the first malformed command, like browsers', () => {
    expect(kinds('M0 0 L10 0 L5 X 9 9')).toEqual(['l']);
    expect(parsePathData('')).toEqual([]);
    expect(parsePathData(null)).toEqual([]);
  });

  it('converts arcs to centre form and samples them on the circle', () => {
    const [sp] = parsePathData('M0 0 A1 1 0 0 1 2 0');
    const arc = sp.segments[0];
    expect(arc.kind === 'arc' && arc.center).toEqual({ x: 1, y: 0 });
    const mid = pointAt(arc, 0.5);
    expect(mid.x).toBeCloseTo(1);
    expect(Math.abs(mid.y)).toBeCloseTo(1);
  });
});

describe('geometry helpers', () => {
  it('fits a circle through points and rejects collinear ones', () => {
    const pts = [0, 1, 2, 3, 4].map((k) => ({
      x: 5 + 3 * Math.cos(k),
      y: -2 + 3 * Math.sin(k),
    }));
    const fit = fitCircle(pts)!;
    expect(fit.center.x).toBeCloseTo(5);
    expect(fit.center.y).toBeCloseTo(-2);
    expect(fit.r).toBeCloseTo(3);
    expect(
      fitCircle([
        { x: 0, y: 0 },
        { x: 1, y: 1 },
        { x: 2, y: 2 },
      ]),
    ).toBeNull();
  });

  it('parses points lists, dropping an odd trailing coordinate', () => {
    expect(parsePoints('0,0 10 0, 5-5 7')).toEqual([
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 5, y: -5 },
    ]);
  });
});

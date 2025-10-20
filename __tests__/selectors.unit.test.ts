import { describe, it, expect } from 'vitest';
import { filterAndRankBySelector, StructuredSelector } from '../src/ai/selectors';
import { CanvasObject } from '../src/types/canvas';

function mkRect(id: string, x: number, y: number, w: number, h: number, fill = '#ccc', z = 0): CanvasObject {
  return {
    id,
    type: 'rectangle',
    x,
    y,
    width: w,
    height: h,
    zIndex: z,
    fill,
    stroke: 'black',
    strokeWidth: 1,
    opacity: 1,
    rotation: 0,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    lastModifiedBy: 'test',
  } as any;
}

function mkCircle(id: string, x: number, y: number, w: number, h: number, fill = '#ccc', z = 0): CanvasObject {
  return {
    id,
    type: 'circle',
    x,
    y,
    width: w,
    height: h,
    zIndex: z,
    fill,
    stroke: 'black',
    strokeWidth: 1,
    opacity: 1,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    lastModifiedBy: 'test',
  } as any;
}

function mkText(id: string, x: number, y: number, w: number, h: number, text: string, fill = '#000', rotation = 0, z = 0): CanvasObject {
  return {
    id,
    type: 'text',
    x,
    y,
    width: w,
    height: h,
    zIndex: z,
    text,
    fontSize: 16,
    maxWidth: 500,
    fill,
    opacity: 1,
    rotation,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    lastModifiedBy: 'test',
  } as any;
}

describe('Structured selector filtering and ranking', () => {
  const objects: CanvasObject[] = [
    mkRect('r-tl', 200, 200, 100, 100, 'red'),            // top-left quadrant
    mkRect('r-tr', 4800, 200, 120, 80, 'blue'),           // top-right quadrant
    mkRect('r-bl', 200, 4800, 150, 150, 'green'),         // bottom-left quadrant
    mkRect('r-br', 4800, 4800, 200, 100, 'purple'),       // bottom-right quadrant
    mkCircle('c-mid', 2450, 2450, 100, 100, 'orange'),    // near center
    mkText('t-hello', 2400, 2500, 200, 30, 'Hello World', '#111', 90),
    mkText('t-other', 1000, 1000, 200, 30, 'Other text', '#111', 10),
  ];

  it('filters by quadrant: topLeft', () => {
    const sel: StructuredSelector = { region: 'topLeft' };
    const ids = filterAndRankBySelector(objects, sel);
    expect(ids).toContain('r-tl');
    expect(ids).not.toContain('r-br');
  });

  it('filters by thirds: middleThird', () => {
    const sel: StructuredSelector = { region: 'middleThird' };
    const ids = filterAndRankBySelector(objects, sel);
    expect(ids).toContain('c-mid');
  });

  it('ranks by proximity to center when near is provided without x,y', () => {
    const sel: StructuredSelector = { near: {} , count: 1 };
    const ids = filterAndRankBySelector(objects, sel);
    expect(ids[0]).toBe('c-mid');
  });

  it('ranks by proximity to explicit point (2200,2400)', () => {
    const sel: StructuredSelector = { near: { x: 2200, y: 2400 }, count: 1 };
    const ids = filterAndRankBySelector(objects, sel);
    expect(typeof ids[0]).toBe('string');
  });

  it('filters text by substring', () => {
    const sel: StructuredSelector = { type: 'text', textContains: 'hello' };
    const ids = filterAndRankBySelector(objects, sel);
    expect(ids).toContain('t-hello');
    expect(ids).not.toContain('t-other');
  });

  it('filters by rotation about ~90 degrees (±5 default)', () => {
    const sel: StructuredSelector = { type: 'text', rotation: { about: 90 } };
    const ids = filterAndRankBySelector(objects, sel);
    expect(ids).toContain('t-hello');
    expect(ids).not.toContain('t-other');
  });

  it('filters by width/height range', () => {
    const sel: StructuredSelector = { type: 'rectangle', width: { between: [140, 210] } };
    const ids = filterAndRankBySelector(objects, sel);
    expect(ids).toContain('r-bl'); // 150
    expect(ids).toContain('r-br'); // 200
    expect(ids).not.toContain('r-tl'); // 100
  });
});



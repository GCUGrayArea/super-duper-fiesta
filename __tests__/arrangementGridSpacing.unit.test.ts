import { describe, it, expect } from 'vitest';
import { arrangeGrid } from '../src/utils/arrangement';
import type { CanvasObject } from '../src/types/canvas';

const rect = (id: string, w: number, h: number): CanvasObject => ({
  id,
  type: 'rectangle',
  x: 0,
  y: 0,
  width: w,
  height: h,
  fill: 'red',
  stroke: 'black',
  strokeWidth: 1,
  opacity: 1,
  rotation: 0 as any,
  zIndex: 1,
  createdAt: 0,
  updatedAt: 0,
  lastModifiedBy: 'u',
} as any);

describe('arrangeGrid spacing', () => {
  it('respects single spacing value across rows and columns', () => {
    const a = rect('a', 50, 20);
    const b = rect('b', 60, 20);
    const c = rect('c', 40, 20);
    const d = rect('d', 30, 20);
    const objects = [a,b,c,d];
    const ids = ['a','b','c','d'];
    const out = arrangeGrid(objects, ids, { spacing: 12, columns: 2, viewportWidth: 600 });
    const A = out.find(o => o.id === 'a')!;
    const B = out.find(o => o.id === 'b')!;
    const C = out.find(o => o.id === 'c')!;
    const A_right = A.x + (A as any).width;
    const C_top = C.y;
    expect(B.x).toBeGreaterThanOrEqual(A_right + 12);
    expect(C_top).toBeGreaterThanOrEqual(A.y + (A as any).height + 12);
  });
});



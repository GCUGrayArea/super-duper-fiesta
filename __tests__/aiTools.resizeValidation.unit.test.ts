import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../src/firebase/canvasSync', () => ({
  loadCanvas: vi.fn().mockResolvedValue({ id: 'main', objects: [
    { id: 'r1', type: 'rectangle', x: 10, y: 10, width: 50, height: 40, zIndex: 1, createdAt: 0, updatedAt: 0, lastModifiedBy: 'u' },
    { id: 'c1', type: 'circle', x: 20, y: 20, width: 40, height: 40, zIndex: 1, createdAt: 0, updatedAt: 0, lastModifiedBy: 'u' },
    { id: 't1', type: 'text', x: 30, y: 30, width: 60, height: 20, fontSize: 16, zIndex: 1, createdAt: 0, updatedAt: 0, lastModifiedBy: 'u' },
  ] }),
  updateObjectInCanvas: vi.fn().mockResolvedValue(undefined),
}));

import { aiResizeObject, aiResizeCircle, aiResizeText } from '../src/ai/aiTools';

describe('aiTools resize validation', () => {
  it('rejects non-positive rectangle sizes', async () => {
    const res = await aiResizeObject('r1', 0, 10, 'main');
    expect(res.success).toBe(false);
  });

  it('rejects circle with non-positive radius', async () => {
    const res = await aiResizeCircle('c1', 0, 'main');
    expect(res.success).toBe(false);
  });

  it('rejects text with non-positive font size', async () => {
    const res = await aiResizeText('t1', 0, 'main');
    expect(res.success).toBe(false);
  });
});



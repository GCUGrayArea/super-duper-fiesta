import { describe, it, expect } from 'vitest';
import { aiCreateRectangle, aiCreateCircle, aiCreateEllipse } from '../src/ai/aiTools';

describe('aiTools create validation', () => {
  it('rejects rectangle with non-positive width/height', async () => {
    const r1 = await aiCreateRectangle(100, 100, 0, 50, 'red');
    expect(r1.success).toBe(false);
    expect(String(r1.error || '').toLowerCase()).toContain('width and height');

    const r2 = await aiCreateRectangle(100, 100, 50, 0, 'red');
    expect(r2.success).toBe(false);
  });

  it('rejects circle with non-positive radius', async () => {
    const r = await aiCreateCircle(100, 100, 0, 'blue');
    expect(r.success).toBe(false);
    expect(String(r.error || '').toLowerCase()).toContain('radius');
  });

  it('rejects ellipse with non-positive width/height', async () => {
    const r1 = await aiCreateEllipse(100, 100, 0, 40, 'green');
    expect(r1.success).toBe(false);
    const r2 = await aiCreateEllipse(100, 100, 40, 0, 'green');
    expect(r2.success).toBe(false);
  });
});



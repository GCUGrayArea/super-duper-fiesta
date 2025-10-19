import { describe, it, expect, beforeEach } from 'vitest';
import { CANVAS_CONFIG } from '../src/types/canvas';
import { aiGetViewportCenter } from '../src/ai/aiTools';

describe('viewport centering defaults', () => {
  beforeEach(() => {
    (window as any).__REDUX_STORE__ = {
      getState: () => ({
        canvas: { viewport: { x: 1234, y: 2100, zoom: 1 } }
      })
    };
  });

  it('returns Redux viewport center when available', () => {
    const c = aiGetViewportCenter();
    expect(c).toEqual({ x: 1234, y: 2100 });
  });

  it('falls back to defaults when Redux viewport unavailable', () => {
    const prev = (window as any).__REDUX_STORE__;
    delete (window as any).__REDUX_STORE__;
    const c = aiGetViewportCenter();
    expect(c).toEqual({ x: CANVAS_CONFIG.DEFAULT_VIEWPORT_X, y: CANVAS_CONFIG.DEFAULT_VIEWPORT_Y });
    (window as any).__REDUX_STORE__ = prev;
  });
});



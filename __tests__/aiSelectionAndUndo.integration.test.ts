import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest';

// Prevent real Firebase initialization
vi.mock('../src/firebase/config', () => ({ db: {} }));

// Selection-by-description: mock only aiGetCanvasState and keep real aiGetObjectsByDescription
vi.mock('../src/ai/aiTools', async (orig) => {
  const actual = await (orig() as any);
  const sample = [
    { id: 'r1', type: 'rectangle', x: 100, y: 100, width: 100, height: 60, fill: 'red' },
    { id: 'r2', type: 'rectangle', x: 2600, y: 100, width: 120, height: 60, fill: '#FF0000' },
    { id: 'c1', type: 'circle', x: 3500, y: 1200, width: 200, height: 200, fill: 'blue' },
    { id: 't1', type: 'text', x: 2400, y: 2400, width: 80, height: 20, fill: 'black', fontSize: 16 },
  ];
  return {
    ...actual,
    aiGetCanvasState: vi.fn().mockResolvedValue(sample),
  };
});

// For undo tests, we want to exercise history.ts with mocked Firestore + canvasSync
vi.mock('firebase/firestore', () => {
  const docsData: any[] = [];
  return {
    __esModule: true,
    collection: vi.fn((_db: any, _path: string) => ({ __path: _path })),
    where: vi.fn(),
    orderBy: vi.fn(),
    limit: vi.fn(),
    getDocs: vi.fn(async () => ({
      docs: docsData.map((d, i) => ({ id: `cmd${i+1}`, data: () => d })),
    })),
    // Helper for tests to set the docs returned by getDocs
    __setDocs: (arr: any[]) => { docsData.splice(0, docsData.length, ...arr); },
  };
});

vi.mock('../src/firebase/canvasSync', () => ({
  addObjectToCanvas: vi.fn().mockResolvedValue(undefined),
  updateObjectInCanvas: vi.fn().mockResolvedValue(undefined),
  deleteObjectFromCanvas: vi.fn().mockResolvedValue(undefined),
}));

import { aiGetObjectsByDescription } from '../src/ai/aiTools';
import { undoLastCommand, undoLastNCommands } from '../src/ai/history';
import * as FF from 'firebase/firestore';
import * as Sync from '../src/firebase/canvasSync';

describe('selection-by-description (baseline rules)', () => {
  it('matches red rectangles on the left side', async () => {
    const ids = await aiGetObjectsByDescription('red rectangles on the left', 'main');
    expect(ids).toContain('r1');
    // r2 is right-side; may or may not be included depending on midX; ensure r1 is present
  });

  it('matches blue circle on the right', async () => {
    const ids = await aiGetObjectsByDescription('blue circle on the right', 'main');
    expect(ids).toContain('c1');
  });

  it('returns text ids when asking for text', async () => {
    const ids = await aiGetObjectsByDescription('text objects', 'main');
    expect(ids).toContain('t1');
  });
});

describe('undo snapshots', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('undoLastCommand deletes objects created by the last command', async () => {
    // Arrange Firestore to return one command with objectsCreated
    (FF as any).__setDocs?.([
      { canvasId: 'main', timestamp: Date.now(), commandType: 'createRectangle', objectsCreated: ['o1'], status: 'success' },
    ]);
    const ok = await undoLastCommand('main');
    expect(ok).toBe(true);
    expect((Sync.deleteObjectFromCanvas as any).mock.calls[0][1]).toBe('o1');
  });

  it('undoLastNCommands restores previous states for modified objects', async () => {
    const prev = { id: 'o2', state: { id: 'o2', type: 'rectangle', x: 10, y: 10, width: 50, height: 20, fill: 'red' } };
    (FF as any).__setDocs?.([
      { canvasId: 'main', timestamp: Date.now(), commandType: 'resizeObject', previousStates: [prev], objectsModified: ['o2'], status: 'success' },
      { canvasId: 'main', timestamp: Date.now()-1000, commandType: 'moveObject', previousStates: [prev], objectsModified: ['o2'], status: 'success' },
    ]);
    const ok = await undoLastNCommands('main', 2);
    expect(ok).toBe(true);
    // updateObjectInCanvas should have been called to restore state at least once
    expect((Sync.updateObjectInCanvas as any).mock.calls.length).toBeGreaterThan(0);
  });
});



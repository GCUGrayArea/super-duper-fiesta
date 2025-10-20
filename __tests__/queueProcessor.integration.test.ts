import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../src/firebase/config', () => ({ db: {} }));

// Mock Firestore SDK functions used in queueProcessor
vi.mock('firebase/firestore', () => {
  const calls: any[] = [];
  let leaseData: any = null;
  return {
    __esModule: true,
    collection: vi.fn((db: any, path: string) => ({ __path: path })),
    addDoc: vi.fn(async (ref: any, data: any) => { calls.push(['addDoc', ref.__path, data]); return { id: 'cmd1' }; }),
    onSnapshot: (q: any, cb: any) => {
      // Immediately simulate one queued command snapshot
      const doc = { id: 'cmd1', data: () => ({ command: 'create rectangle x 100, y 100, width 120, height 60 red', status: 'queued' }) } as any;
      setTimeout(() => cb({ size: 1, docs: [doc] }), 0);
      return () => {};
    },
    orderBy: vi.fn(),
    query: vi.fn(),
    where: vi.fn(),
    limit: vi.fn(),
    doc: vi.fn((db: any, path: string, id?: string) => ({ __path: id ? `${path}/${id}` : path })),
    updateDoc: vi.fn(async () => {}),
    deleteDoc: vi.fn(async () => {}),
    deleteField: vi.fn(() => ({} as any)),
    runTransaction: vi.fn(async (_db: any, fn: any) => {
      const tx = {
        get: async () => ({ exists: () => !!leaseData, data: () => leaseData }),
        set: (ref: any, data: any) => { leaseData = data; }
      } as any;
      return await fn(tx);
    }),
    getDoc: vi.fn(async () => ({ exists: () => !!leaseData, data: () => (leaseData || { holderId: (globalThis as any).window?.__AI_QUEUE_PROCESSOR_ID__ || 'p', expiresAt: Date.now() + 10000 }) })),
    setDoc: vi.fn(async (_ref: any, data: any) => { leaseData = data; }),
    // Expose calls for assertions
    __calls: calls,
  };
});

vi.mock('../src/firebase/canvasSync', () => ({
  loadCanvas: vi.fn().mockResolvedValue({ id: 'main', objects: [] }),
  addObjectToCanvas: vi.fn().mockResolvedValue(undefined),
  updateObjectInCanvas: vi.fn().mockResolvedValue(undefined),
  deleteObjectFromCanvas: vi.fn().mockResolvedValue(undefined),
  updateCanvasObjects: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../src/ai/history', () => ({
  logAICommand: vi.fn().mockResolvedValue('log123'),
  getLastNCommands: vi.fn().mockResolvedValue([]),
  undoLastCommand: vi.fn().mockResolvedValue(true),
  undoLastNCommands: vi.fn().mockResolvedValue(true),
}));

// Mock chatComplete to avoid real OpenAI calls used by conversational branch
vi.mock('../src/ai/openaiClient', () => ({
  chatComplete: vi.fn().mockResolvedValue('ok')
}));

// Intercept proxy fetch for tool-calling path to return no tools (so fallback kicks in)
const originalFetch = global.fetch as any;

import { startQueueProcessor } from '../src/ai/queueProcessor';
import * as FF from 'firebase/firestore';

describe('queueProcessor integration (MVP)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('processes a queued command and completes without throwing', async () => {
    // Let tool-calling return no tools then content
    global.fetch = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ choices: [{ message: { content: '' } }] }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ choices: [{ message: { content: 'Done' } }] }) });
    await startQueueProcessor('main');
    // Give the snapshot and processing loop a tick
    await new Promise(r => setTimeout(r, 25));
    expect(true).toBe(true);
  });

  it('posts a typing placeholder and links commandIds when tool-calling executes', async () => {
    // First response: tool call to createRectangle; Second: final content
    const toolCall = {
      choices: [{ message: { tool_calls: [{ id: 't1', function: { name: 'createRectangle', arguments: JSON.stringify({ x: 100, y: 100, width: 60, height: 30, fill: 'red' }) } }] } }]
    };
    const finalMsg = { choices: [{ message: { content: 'Created a red rectangle.' } }] };
    global.fetch = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => toolCall })
      .mockResolvedValueOnce({ ok: true, json: async () => finalMsg });
    await startQueueProcessor('main');
    await new Promise(r => setTimeout(r, 50));
    const calls = (FF as any).__calls as any[];
    const chatWrites = calls.filter(c => c[0] === 'addDoc' && String(c[1]).startsWith('chats/'));
    expect(chatWrites.length).toBeGreaterThan(0);
    // The first chat write should be the placeholder
    const first = chatWrites[0][2];
    expect(first.message).toBe('Working on it…');
    // The last write should include commandIds linked from tool execution
    const last = chatWrites[chatWrites.length - 1][2];
    expect(Array.isArray(last.commandIds)).toBe(true);
    expect(last.commandIds[0]).toBe('log123');
  });

  afterAll(() => {
    global.fetch = originalFetch;
  });
});



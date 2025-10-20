import { CANVAS_CONFIG, CanvasObject } from '../types/canvas';
import * as Selectors from './selectors';
import { store } from '../store';
import { createRectangle, createCircle, createText } from '../utils/canvasObjects';
import { arrangeHorizontal, arrangeVertical, arrangeGrid, distributeEvenly } from '../utils/arrangement';
import { 
  loadCanvas,
  updateCanvasObjects,
  listCanvasObjectsV2,
  upsertObjectV2,
  updateObjectV2,
  deleteObjectV2,
  batchReplaceObjectsV2
} from '../firebase/canvasSync';
import { logAICommand, getLastNCommands } from './history';
import { debugLog, debugError } from '../utils/debug';

// Basic result types for AI wrappers
export interface AiResult {
  success: boolean;
  error?: string;
  commandId?: string;
}

export interface AiCreateResult extends AiResult {
  objectId?: string;
}

const DEFAULT_CANVAS_ID = 'main';
const AI_USER_ID = 'ai-agent';
// Logging is routed via debugLog('aiTools', ...)

function withinBounds(x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x <= CANVAS_CONFIG.WORLD_WIDTH && y <= CANVAS_CONFIG.WORLD_HEIGHT;
}

function positive(value: number): boolean {
  return Number.isFinite(value) && value > 0;
}

function pickByIds(objects: CanvasObject[], ids: string[]): CanvasObject[] {
  const map = new Map(objects.map(o => [o.id, o] as const));
  return ids.map(id => map.get(id)).filter((o): o is CanvasObject => !!o);
}

export async function aiCreateRectangle(
  x: number,
  y: number,
  width: number,
  height: number,
  fill: string,
  canvasId: string = DEFAULT_CANVAS_ID,
  rotation?: number
): Promise<AiCreateResult> {
  try {
    debugLog('aiTools', 'createRectangle', { canvasId, x, y, width, height, fill });
    if (!withinBounds(x, y)) return { success: false, error: 'Position outside canvas bounds' };
    if (!positive(width) || !positive(height)) return { success: false, error: 'Width and height must be positive' };

    const existing = await listCanvasObjectsV2(canvasId);
    const rect = createRectangle(x, y, AI_USER_ID, existing);
    rect.width = width;
    rect.height = height;
    rect.fill = fill || rect.fill;
    if (typeof rotation === 'number') {
      rect.rotation = rotation;
    }
    await upsertObjectV2(canvasId, rect);
    const commandId = await logAICommand({ canvasId, timestamp: Date.now(), commandType: 'createRectangle', parameters: { x, y, width, height, fill }, objectsCreated: [rect.id], status: 'success' });
    return { success: true, objectId: rect.id, commandId };
  } catch (err: any) {
    debugError('aiTools', 'createRectangle failed', err);
    try { await logAICommand({ canvasId, timestamp: Date.now(), commandType: 'createRectangle', parameters: { x, y, width, height, fill }, status: 'failed', errorMessage: err?.message || 'Failed to create rectangle' }); } catch {}
    return { success: false, error: err?.message || 'Failed to create rectangle' };
  }
}

export async function aiCreateCircle(
  x: number,
  y: number,
  radius: number,
  fill: string,
  canvasId: string = DEFAULT_CANVAS_ID
): Promise<AiCreateResult> {
  try {
    debugLog('aiTools', 'createCircle', { canvasId, x, y, radius, fill });
    if (!withinBounds(x, y)) return { success: false, error: 'Position outside canvas bounds' };
    if (!positive(radius)) return { success: false, error: 'Radius must be positive' };

    const existing = await listCanvasObjectsV2(canvasId);
    const diameter = radius * 2;
    const circle = createCircle(x, y, AI_USER_ID, existing, { width: diameter, height: diameter, fill });
    await upsertObjectV2(canvasId, circle);
    const commandId = await logAICommand({ canvasId, timestamp: Date.now(), commandType: 'createCircle', parameters: { x, y, radius, fill }, objectsCreated: [circle.id], status: 'success' });
    return { success: true, objectId: circle.id, commandId };
  } catch (err: any) {
    debugError('aiTools', 'createCircle failed', err);
    try { await logAICommand({ canvasId, timestamp: Date.now(), commandType: 'createCircle', parameters: { x, y, radius, fill }, status: 'failed', errorMessage: err?.message || 'Failed to create circle' }); } catch {}
    return { success: false, error: err?.message || 'Failed to create circle' };
  }
}

export async function aiCreateEllipse(
  x: number,
  y: number,
  width: number,
  height: number,
  fill: string,
  canvasId: string = DEFAULT_CANVAS_ID
): Promise<AiCreateResult> {
  try {
    debugLog('aiTools', 'createEllipse', { canvasId, x, y, width, height, fill });
    if (!withinBounds(x, y)) return { success: false, error: 'Position outside canvas bounds' };
    if (!positive(width) || !positive(height)) return { success: false, error: 'Width and height must be positive' };

    const existing = await listCanvasObjectsV2(canvasId);
    const ellipse = createCircle(x, y, AI_USER_ID, existing, { width, height, fill });
    await upsertObjectV2(canvasId, ellipse);
    const commandId = await logAICommand({ canvasId, timestamp: Date.now(), commandType: 'createEllipse', parameters: { x, y, width, height, fill }, objectsCreated: [ellipse.id], status: 'success' });
    return { success: true, objectId: ellipse.id, commandId };
  } catch (err: any) {
    debugError('aiTools', 'createEllipse failed', err);
    try { await logAICommand({ canvasId, timestamp: Date.now(), commandType: 'createEllipse', parameters: { x, y, width, height, fill }, status: 'failed', errorMessage: err?.message || 'Failed to create ellipse' }); } catch {}
    return { success: false, error: err?.message || 'Failed to create ellipse' };
  }
}

export async function aiCreateText(
  text: string,
  x: number,
  y: number,
  fontSize: number,
  fill: string,
  canvasId: string = DEFAULT_CANVAS_ID
): Promise<AiCreateResult> {
  try {
    debugLog('aiTools', 'createText', { canvasId, text, x, y, fontSize, fill });
    if (!withinBounds(x, y)) return { success: false, error: 'Position outside canvas bounds' };
    if (!positive(fontSize)) return { success: false, error: 'fontSize must be positive' };

    const existing = await listCanvasObjectsV2(canvasId);
    const t = createText(text, x, y, AI_USER_ID, existing, { fontSize, fill });
    await upsertObjectV2(canvasId, t);
    const redacted = { text: '[redacted]', x, y, fontSize, fill };
    const commandId = await logAICommand({ canvasId, timestamp: Date.now(), commandType: 'createText', parameters: redacted, objectsCreated: [t.id], status: 'success' });
    return { success: true, objectId: t.id, commandId };
  } catch (err: any) {
    debugError('aiTools', 'createText failed', err);
    // Log failure with redaction
    try { await logAICommand({ canvasId, timestamp: Date.now(), commandType: 'createText', parameters: { text: '[redacted]', x, y, fontSize, fill }, status: 'failed', errorMessage: err?.message || 'Failed to create text' }); } catch {}
    return { success: false, error: err?.message || 'Failed to create text' };
  }
}

export async function aiMoveObject(
  objectId: string,
  x: number,
  y: number,
  canvasId: string = DEFAULT_CANVAS_ID
): Promise<AiResult> {
  try {
    debugLog('aiTools', 'moveObject', { canvasId, objectId, x, y });
    const objects = await listCanvasObjectsV2(canvasId);
    const current = pickByIds(objects, [objectId])[0];
    if (!current) return { success: false, error: 'Object not found' };
    // Compute right/bottom using current size
    const w = Number((current as any).width || 0);
    const h = Number((current as any).height || 0);
    const newRight = x + w;
    const newBottom = y + h;
    if (x < 0 || y < 0 || newRight > CANVAS_CONFIG.WORLD_WIDTH || newBottom > CANVAS_CONFIG.WORLD_HEIGHT) {
      return { success: false, error: 'Move would place object outside canvas bounds' };
    }
    const prev = [{ id: current.id, state: current }];
    await updateObjectV2(canvasId, objectId, { x, y } as Partial<CanvasObject>, AI_USER_ID);
    const commandId = await logAICommand({ canvasId, timestamp: Date.now(), commandType: 'moveObject', parameters: { objectId, x, y }, objectsModified: [objectId], previousStates: prev, status: 'success' });
    return { success: true, commandId };
  } catch (err: any) {
    debugError('aiTools', 'moveObject failed', err);
    try { await logAICommand({ canvasId, timestamp: Date.now(), commandType: 'moveObject', parameters: { objectId, x, y }, status: 'failed', errorMessage: err?.message || 'Failed to move object' }); } catch {}
    return { success: false, error: err?.message || 'Failed to move object' };
  }
}

export async function aiResizeObject(
  objectId: string,
  width: number,
  height: number,
  canvasId: string = DEFAULT_CANVAS_ID
): Promise<AiResult> {
  try {
    debugLog('aiTools', 'resizeObject', { canvasId, objectId, width, height });
    if (!positive(width) || !positive(height)) return { success: false, error: 'Width and height must be positive' };
    if (width < CANVAS_CONFIG.MIN_GEOMETRY_SIZE || height < CANVAS_CONFIG.MIN_GEOMETRY_SIZE) {
      return { success: false, error: `Width and height must be at least ${CANVAS_CONFIG.MIN_GEOMETRY_SIZE}` };
    }
    const objects = await listCanvasObjectsV2(canvasId);
    const current = pickByIds(objects, [objectId])[0];
    if (!current) return { success: false, error: 'Object not found' };
    // Bounds validation against world
    // Validate proposed size against world using the object's current top-left
    const newRight = current.x + width;
    const newBottom = current.y + height;
    const fitsWithinWorld = current.x >= 0 && current.y >= 0 && newRight <= CANVAS_CONFIG.WORLD_WIDTH && newBottom <= CANVAS_CONFIG.WORLD_HEIGHT;
    if (!fitsWithinWorld) {
      return { success: false, error: 'Resize would place object outside canvas bounds' };
    }
    const prev = pickByIds(objects, [objectId]).map(o => ({ id: o.id, state: o }));
    await updateObjectV2(canvasId, objectId, { width, height } as Partial<CanvasObject>, AI_USER_ID);
    const commandId = await logAICommand({ canvasId, timestamp: Date.now(), commandType: 'resizeObject', parameters: { objectId, width, height }, objectsModified: [objectId], previousStates: prev, status: 'success' });
    return { success: true, commandId };
  } catch (err: any) {
    debugError('aiTools', 'resizeObject failed', err);
    try { await logAICommand({ canvasId, timestamp: Date.now(), commandType: 'resizeObject', parameters: { objectId, width, height }, status: 'failed', errorMessage: err?.message || 'Failed to resize object' }); } catch {}
    return { success: false, error: err?.message || 'Failed to resize object' };
  }
}

export async function aiResizeCircle(
  objectId: string,
  radius: number,
  canvasId: string = DEFAULT_CANVAS_ID
): Promise<AiResult> {
  try {
    debugLog('aiTools', 'resizeCircle', { canvasId, objectId, radius });
    if (!positive(radius)) return { success: false, error: 'Radius must be positive' };
    const diameter = radius * 2;
    if (diameter < CANVAS_CONFIG.MIN_GEOMETRY_SIZE) {
      return { success: false, error: `Diameter must be at least ${CANVAS_CONFIG.MIN_GEOMETRY_SIZE}` };
    }
    const objects = await listCanvasObjectsV2(canvasId);
    const current = pickByIds(objects, [objectId])[0];
    if (!current) return { success: false, error: 'Object not found' };
    const fitsWithinWorld = current.x >= 0 && current.y >= 0 &&
      current.x + diameter <= CANVAS_CONFIG.WORLD_WIDTH &&
      current.y + diameter <= CANVAS_CONFIG.WORLD_HEIGHT;
    if (!fitsWithinWorld) return { success: false, error: 'Resize would place object outside canvas bounds' };
    const prev = [{ id: current.id, state: current }];
    await updateObjectV2(canvasId, objectId, { width: diameter, height: diameter } as Partial<CanvasObject>, AI_USER_ID);
    const commandId = await logAICommand({ canvasId, timestamp: Date.now(), commandType: 'resizeObject', parameters: { objectId, radius }, objectsModified: [objectId], previousStates: prev, status: 'success' });
    return { success: true, commandId };
  } catch (err: any) {
    debugError('aiTools', 'resizeCircle failed', err);
    try { await logAICommand({ canvasId, timestamp: Date.now(), commandType: 'resizeObject', parameters: { objectId, radius }, status: 'failed', errorMessage: err?.message || 'Failed to resize circle' }); } catch {}
    return { success: false, error: err?.message || 'Failed to resize circle' };
  }
}

export async function aiResizeText(
  objectId: string,
  fontSize: number,
  canvasId: string = DEFAULT_CANVAS_ID
): Promise<AiResult> {
  try {
    debugLog('aiTools', 'resizeText', { canvasId, objectId, fontSize });
    if (!positive(fontSize)) return { success: false, error: 'fontSize must be positive' };
    const objects = await listCanvasObjectsV2(canvasId);
    const current = pickByIds(objects, [objectId])[0] as any;
    if (!current) return { success: false, error: 'Object not found' };
    const oldFontSize = Number(current.fontSize ?? CANVAS_CONFIG.DEFAULT_TEXT_FONT_SIZE) || CANVAS_CONFIG.DEFAULT_TEXT_FONT_SIZE;
    const factor = fontSize / oldFontSize;
    const oldW = Number(current.width ?? CANVAS_CONFIG.MIN_GEOMETRY_SIZE) || CANVAS_CONFIG.MIN_GEOMETRY_SIZE;
    const oldH = Number(current.height ?? Math.max(1, Math.round(oldFontSize * 1.2)));
    const newW = Math.max(CANVAS_CONFIG.MIN_GEOMETRY_SIZE, Math.round(oldW * factor));
    const newH = Math.max(1, Math.round(oldH * factor));
    const fitsWithinWorld = current.x >= 0 && current.y >= 0 &&
      current.x + newW <= CANVAS_CONFIG.WORLD_WIDTH &&
      current.y + newH <= CANVAS_CONFIG.WORLD_HEIGHT;
    if (!fitsWithinWorld) return { success: false, error: 'Resize would place object outside canvas bounds' };
    const prev = [{ id: current.id, state: current }];
    await updateObjectV2(canvasId, objectId, { fontSize, width: newW, height: newH } as Partial<CanvasObject>, AI_USER_ID);
    const commandId = await logAICommand({ canvasId, timestamp: Date.now(), commandType: 'resizeObject', parameters: { objectId, fontSize }, objectsModified: [objectId], previousStates: prev, status: 'success' });
    return { success: true, commandId };
  } catch (err: any) {
    debugError('aiTools', 'resizeText failed', err);
    try { await logAICommand({ canvasId, timestamp: Date.now(), commandType: 'resizeObject', parameters: { objectId, fontSize }, status: 'failed', errorMessage: err?.message || 'Failed to resize text' }); } catch {}
    return { success: false, error: err?.message || 'Failed to resize text' };
  }
}

export async function aiRotateObject(
  objectId: string,
  degrees: number,
  canvasId: string = DEFAULT_CANVAS_ID
): Promise<AiResult> {
  try {
    debugLog('aiTools', 'rotateObject', { canvasId, objectId, degrees });
    const rotation = ((degrees % 360) + 360) % 360;
    const objects = await listCanvasObjectsV2(canvasId);
    const prev = pickByIds(objects, [objectId]).map(o => ({ id: o.id, state: o }));
    await updateObjectV2(canvasId, objectId, { rotation } as Partial<CanvasObject>, AI_USER_ID);
    const commandId = await logAICommand({ canvasId, timestamp: Date.now(), commandType: 'rotateObject', parameters: { objectId, degrees: rotation }, objectsModified: [objectId], previousStates: prev, status: 'success' });
    return { success: true, commandId };
  } catch (err: any) {
    debugError('aiTools', 'rotateObject failed', err);
    try { await logAICommand({ canvasId, timestamp: Date.now(), commandType: 'rotateObject', parameters: { objectId, degrees }, status: 'failed', errorMessage: err?.message || 'Failed to rotate object' }); } catch {}
    return { success: false, error: err?.message || 'Failed to rotate object' };
  }
}

export async function aiDeleteObject(
  objectId: string,
  canvasId: string = DEFAULT_CANVAS_ID
): Promise<AiResult> {
  try {
    debugLog('aiTools', 'deleteObject', { canvasId, objectId });
    const objects = await listCanvasObjectsV2(canvasId);
    const prev = pickByIds(objects, [objectId]).map(o => ({ id: o.id, state: o }));
    await deleteObjectV2(canvasId, objectId, AI_USER_ID);
    const commandId = await logAICommand({ canvasId, timestamp: Date.now(), commandType: 'deleteObject', parameters: { objectId }, objectsDeleted: [objectId], previousStates: prev, status: 'success' });
    return { success: true, commandId };
  } catch (err: any) {
    debugError('aiTools', 'deleteObject failed', err);
    try { await logAICommand({ canvasId, timestamp: Date.now(), commandType: 'deleteObject', parameters: { objectId }, status: 'failed', errorMessage: err?.message || 'Failed to delete object' }); } catch {}
    return { success: false, error: err?.message || 'Failed to delete object' };
  }
}

// Style update helper (e.g., unify fill across a created batch)
export async function aiSetObjectStyle(
  objectId: string,
  style: Partial<Pick<CanvasObject, 'fill' | 'opacity'>>,
  canvasId: string = DEFAULT_CANVAS_ID
): Promise<AiResult> {
  try {
    debugLog('aiTools', 'setStyle', { canvasId, objectId, keys: Object.keys(style || {}) });
    const objects = await listCanvasObjectsV2(canvasId);
    const prev = pickByIds(objects, [objectId]).map(o => ({ id: o.id, state: o }));
    await updateObjectV2(canvasId, objectId, style as Partial<CanvasObject>, AI_USER_ID);
    const commandId = await logAICommand({ canvasId, timestamp: Date.now(), commandType: 'setStyle', parameters: { objectId, style }, objectsModified: [objectId], previousStates: prev, status: 'success' });
    return { success: true, commandId };
  } catch (err: any) {
    debugError('aiTools', 'setStyle failed', err);
    try { await logAICommand({ canvasId, timestamp: Date.now(), commandType: 'setStyle', parameters: { objectId, style }, status: 'failed', errorMessage: err?.message || 'Failed to set style' }); } catch {}
    return { success: false, error: err?.message || 'Failed to set style' };
  }
}

// Layout wrappers operate by reading the canvas, computing new positions, then batch writing
export async function aiArrangeHorizontal(objectIds: string[], spacing = 16, canvasId: string = DEFAULT_CANVAS_ID, options?: { onlyCreatedInLastCommand?: boolean }): Promise<AiResult> {
  try {
    const objects = await listCanvasObjectsV2(canvasId);
    let ids = objectIds;
    if (options?.onlyCreatedInLastCommand) {
      const last = await getLastNCommands(canvasId, 1);
      const created = (last[0]?.objectsCreated || []) as string[];
      if (created.length > 0) ids = ids.filter(id => created.includes(id));
    }
    const prev = pickByIds(objects, ids).map(o => ({ id: o.id, state: o }));
    const updated = arrangeHorizontal(objects, ids, spacing);
    await batchReplaceObjectsV2(canvasId, updated, AI_USER_ID);
    const commandId = await logAICommand({ canvasId, timestamp: Date.now(), commandType: 'arrangeHorizontal', parameters: { objectIds: ids, spacing }, objectsModified: ids, previousStates: prev, status: 'success' });
    return { success: true, commandId };
  } catch (err: any) { return { success: false, error: err?.message || 'Arrange horizontal failed' }; }
}

export async function aiArrangeVertical(objectIds: string[], spacing = 16, canvasId: string = DEFAULT_CANVAS_ID, options?: { onlyCreatedInLastCommand?: boolean }): Promise<AiResult> {
  try {
    const objects = await listCanvasObjectsV2(canvasId);
    let ids = objectIds;
    if (options?.onlyCreatedInLastCommand) {
      const last = await getLastNCommands(canvasId, 1);
      const created = (last[0]?.objectsCreated || []) as string[];
      if (created.length > 0) ids = ids.filter(id => created.includes(id));
    }
    const prev = pickByIds(objects, ids).map(o => ({ id: o.id, state: o }));
    const updated = arrangeVertical(objects, ids, spacing);
    await batchReplaceObjectsV2(canvasId, updated, AI_USER_ID);
    const commandId = await logAICommand({ canvasId, timestamp: Date.now(), commandType: 'arrangeVertical', parameters: { objectIds: ids, spacing }, objectsModified: ids, previousStates: prev, status: 'success' });
    return { success: true, commandId };
  } catch (err: any) { return { success: false, error: err?.message || 'Arrange vertical failed' }; }
}

export async function aiArrangeGrid(objectIds: string[], cols?: number, spacing = 16, canvasId: string = DEFAULT_CANVAS_ID, options?: { onlyCreatedInLastCommand?: boolean }): Promise<AiResult> {
  try {
    // Use V2 store for consistency with other operations
    const objects = await listCanvasObjectsV2(canvasId);
    let ids = objectIds;
    if (options?.onlyCreatedInLastCommand) {
      const last = await getLastNCommands(canvasId, 1);
      const created = (last[0]?.objectsCreated || []) as string[];
      if (created.length > 0) ids = ids.filter(id => created.includes(id));
    }
    const prev = pickByIds(objects, ids).map(o => ({ id: o.id, state: o }));
    const updated = arrangeGrid(objects, ids, { spacing, columns: cols, viewportWidth: CANVAS_CONFIG.VIEWPORT_WIDTH });
    await batchReplaceObjectsV2(canvasId, updated, AI_USER_ID);
    const commandId = await logAICommand({ canvasId, timestamp: Date.now(), commandType: 'arrangeGrid', parameters: { objectIds: ids, cols, spacing }, objectsModified: ids, previousStates: prev, status: 'success' });
    return { success: true, commandId };
  } catch (err: any) { return { success: false, error: err?.message || 'Arrange grid failed' }; }
}

export async function aiDistributeEvenly(objectIds: string[], axis: 'horizontal' | 'vertical', canvasId: string = DEFAULT_CANVAS_ID, options?: { onlyCreatedInLastCommand?: boolean }): Promise<AiResult> {
  try {
    const canvas = await loadCanvas(canvasId);
    const objects = canvas?.objects || [];
    let ids = objectIds;
    if (options?.onlyCreatedInLastCommand) {
      const last = await getLastNCommands(canvasId, 1);
      const created = (last[0]?.objectsCreated || []) as string[];
      if (created.length > 0) ids = ids.filter(id => created.includes(id));
    }
    const prev = pickByIds(objects, ids).map(o => ({ id: o.id, state: o }));
    const updated = distributeEvenly(objects, ids, axis);
    await updateCanvasObjects(canvasId, updated, AI_USER_ID);
    const commandId = await logAICommand({ canvasId, timestamp: Date.now(), commandType: 'distributeEvenly', parameters: { objectIds: ids, axis }, objectsModified: ids, previousStates: prev, status: 'success' });
    return { success: true, commandId };
  } catch (err: any) { return { success: false, error: err?.message || 'Distribute failed' }; }
}

// Query wrappers
export async function aiGetCanvasState(canvasId: string = DEFAULT_CANVAS_ID): Promise<CanvasObject[]> {
  try {
    const v2 = await listCanvasObjectsV2(canvasId);
    if (Array.isArray(v2) && v2.length >= 0) return v2;
  } catch {}
  const canvas = await loadCanvas(canvasId);
  return canvas?.objects || [];
}

export function aiGetViewportCenter(): { x: number; y: number } {
  try {
    // Prefer Redux store when available
    const state = store.getState?.() || (window as any)?.__REDUX_STORE__?.getState?.();
    const v = (state as any)?.canvas?.viewport;
    if (v && typeof v.x === 'number' && typeof v.y === 'number') {
      return { x: v.x, y: v.y };
    }
  } catch {}
  return { x: CANVAS_CONFIG.DEFAULT_VIEWPORT_X, y: CANVAS_CONFIG.DEFAULT_VIEWPORT_Y };
}

export async function aiGetObjectsBySelector(selector: Selectors.StructuredSelector, canvasId: string = DEFAULT_CANVAS_ID): Promise<string[]> {
  try {
    if (!selector) return [];
    const objects = await aiGetCanvasState(canvasId);
    return Selectors.filterAndRankBySelector(objects, selector);
  } catch {
    return [];
  }
}

export async function aiGetObjectsByDescription(description: string, canvasId: string = DEFAULT_CANVAS_ID): Promise<string[]> {
  const objects = await aiGetCanvasState(canvasId);
  const d = description.toLowerCase();
  const wantsRect = d.includes('rectangle') || d.includes('rectangles') || d.includes('rect') || d.includes('square') || d.includes('squares');
  const wantsCircle = d.includes('circle') || d.includes('circles') || d.includes('ellipse') || d.includes('oval') || d.includes('round');
  const wantsText = d.includes('text') || d.includes('texts') || d.includes('label') || d.includes('labels');
  // Rough location filters
  const wantsLeft = /\bleft\b/.test(d);
  const wantsRight = /\bright\b/.test(d);
  const wantsTop = /\b(top|upper)\b/.test(d);
  const wantsBottom = /\b(bottom|lower)\b/.test(d);
  const wantsTopLeft = /\b(top\s*-?\s*left|upper\s*left)\b/.test(d);
  const wantsTopRight = /\b(top\s*-?\s*right|upper\s*right)\b/.test(d);
  const wantsBottomLeft = /\b(bottom\s*-?\s*left|lower\s*left)\b/.test(d);
  const wantsBottomRight = /\b(bottom\s*-?\s*right|lower\s*right)\b/.test(d);
  const wantsMiddle = /\b(middle|center|centre|central)\b/.test(d);
  const midX = CANVAS_CONFIG.WORLD_WIDTH / 2;
  const midY = CANVAS_CONFIG.WORLD_HEIGHT / 2;

  const colorWords = ['red','blue','green','purple','black','white','brown','orange','pink','yellow','cyan','teal','grey','gray','magenta','lime','chartreuse','sienna','chocolate','peru','tan','burlywood','sandybrown','rosybrown'];
  const colorRegex = new RegExp(`\\b(${colorWords.join('|')})\\b`);
  const wantsAnyColor = !d.match(colorRegex);

  const parseColorCategory = (fill: string): string => {
    const f = fill.toLowerCase().trim();
    const nameMap: Record<string, string> = {
      red: 'red', blue: 'blue', green: 'green', purple: 'purple', black: 'black', white: 'white',
      maroon: 'red', crimson: 'red', cyan: 'cyan', navy: 'blue', lime: 'lime', violet: 'purple', gray: 'grey', grey: 'grey',
      brown: 'brown', orange: 'orange', pink: 'pink', yellow: 'yellow', magenta: 'magenta', teal: 'teal',
      sienna: 'brown', chocolate: 'brown', peru: 'brown', tan: 'brown', burlywood: 'brown', sandybrown: 'brown', rosybrown: 'brown',
      chartreuse: 'lime'
    };
    if (nameMap[f]) return nameMap[f];
    const hex = f.match(/^#([0-9a-f]{6})$/i);
    const rgb = f.match(/^rgba?\((\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
    let r = -1, g = -1, b = -1;
    if (hex) {
      const v = hex[1];
      r = parseInt(v.slice(0,2),16); g = parseInt(v.slice(2,4),16); b = parseInt(v.slice(4,6),16);
    } else if (rgb) {
      r = Number(rgb[1]); g = Number(rgb[2]); b = Number(rgb[3]);
    }
    if (r >= 0) {
      const max = Math.max(r,g,b);
      if (max === 0) return 'black';
      const sum = r+g+b;
      if (sum > 720) return 'white'; // very bright approx
      if (max === r && r > g+10 && r > b+10) return 'red';
      if (max === g && g >= r && g >= b) return 'green';
      if (max === b && b >= r && b >= g) return 'blue';
      // crude purple detection: red ~ blue
      if (Math.abs(r-b) < 30 && r > g && b > g) return 'purple';
      return 'other';
    }
    return 'other';
  };

  const colorMatch = (fill: any) => {
    if (!fill || typeof fill !== 'string') return wantsAnyColor;
    const cat = parseColorCategory(fill);
    for (const w of colorWords) {
      if (new RegExp(`\\b${w}\\b`).test(d) && cat === w) return true;
      // Map greys to black-ish
      if ((w === 'grey' || w === 'gray') && /\b(grey|gray)\b/.test(d) && (cat === 'grey' || cat === 'black')) return true;
      if (w === 'lime' && /\blime\b/.test(d) && (cat === 'lime' || cat === 'green')) return true;
      if (w === 'chartreuse' && /\bchartreuse\b/.test(d) && (cat === 'green' || cat === 'lime')) return true;
      if (w === 'magenta' && /\bmagenta\b/.test(d) && (cat === 'magenta' || cat === 'purple')) return true;
      if (w === 'cyan' && /\bcyan\b/.test(d) && (cat === 'cyan' || cat === 'blue')) return true;
    }
    return wantsAnyColor;
  };

  // Size/zIndex/rotation quantifiers
  const wantsLargest = /\b(largest|biggest|largest\s+\d+|top\s+\d+)\b/.test(d);
  const wantsSmallest = /\b(smallest|least)\b/.test(d);
  const countMatch = d.match(/\b(top|largest|smallest)\s*(\d{1,3})\b/) || d.match(/\b(any|first)\s*(\d{1,3})\b/);
  const wantCount = countMatch ? Math.max(1, Math.min(1000, Number(countMatch[2]) || 0)) : 0;

  // Text-content filter
  const textContentMatch = d.match(/text\s+containing\s+"([^"]+)"|text\s+containing\s+'([^']+)'|text\s+containing\s+(\S+)/);
  const textQuery = (textContentMatch && (textContentMatch[1] || textContentMatch[2] || textContentMatch[3])) ? String(textContentMatch[1] || textContentMatch[2] || textContentMatch[3]).toLowerCase() : '';

  // Proximity: center or explicit point with optional radius
  const centerPoint = { x: midX, y: midY };
  const pointMatch = d.match(/near\s*\(\s*(\d{1,4})\s*,\s*(\d{1,4})\s*\)/);
  const nearX = pointMatch ? Number(pointMatch[1]) : undefined;
  const nearY = pointMatch ? Number(pointMatch[2]) : undefined;
  const radiusMatch = d.match(/within\s*(\d{1,4})\s*(px|pixels)?/);
  const nearRadius = radiusMatch ? Number(radiusMatch[1]) : undefined;
  const wantsNearCenter = /near\s+the\s+center|near\s+center|closest\s+to\s+center/.test(d);

  let candidates = objects
    .filter(o => (
      (wantsRect && o.type === 'rectangle') ||
      (wantsCircle && o.type === 'circle') ||
      (wantsText && o.type === 'text') ||
      (!wantsRect && !wantsCircle && !wantsText)
    ))
    .filter(o => colorMatch((o as any).fill))
    .filter(o => {
      const centerX = o.x + (Number((o as any).width) || 0) / 2;
      const centerY = o.y + (Number((o as any).height) || 0) / 2;
      if (wantsTopLeft && !(centerX < midX && centerY < midY)) return false;
      if (wantsTopRight && !(centerX >= midX && centerY < midY)) return false;
      if (wantsBottomLeft && !(centerX < midX && centerY >= midY)) return false;
      if (wantsBottomRight && !(centerX >= midX && centerY >= midY)) return false;
      if (wantsLeft && !(centerX < midX)) return false;
      if (wantsRight && !(centerX >= midX)) return false;
      if (wantsTop && !(centerY < midY)) return false;
      if (wantsBottom && !(centerY >= midY)) return false;
      // Middle area: intersection of middle third bands on both axes
      if (wantsMiddle) {
        const thirdX = CANVAS_CONFIG.WORLD_WIDTH / 3;
        const thirdY = CANVAS_CONFIG.WORLD_HEIGHT / 3;
        const inMiddleX = centerX >= thirdX && centerX < (2 * thirdX);
        const inMiddleY = centerY >= thirdY && centerY < (2 * thirdY);
        if (!(inMiddleX && inMiddleY)) return false;
      }
      if (textQuery && o.type === 'text') {
        const t = String((o as any).text || '').toLowerCase();
        if (!t.includes(textQuery)) return false;
      }
      // Proximity filter if specified
      if (nearX !== undefined && nearY !== undefined && nearRadius !== undefined) {
        const dx = centerX - nearX; const dy = centerY - nearY;
        if ((dx * dx + dy * dy) > nearRadius * nearRadius) return false;
      }
      return true;
    });

  // Ordering and count
  const area = (o: any) => Math.max(1, Number(o.width || 0)) * Math.max(1, Number(o.height || 0));
  if (wantsLargest) candidates = [...candidates].sort((a: any, b: any) => area(b) - area(a) || (a.zIndex || 0) - (b.zIndex || 0));
  if (wantsSmallest) candidates = [...candidates].sort((a: any, b: any) => area(a) - area(b) || (a.zIndex || 0) - (b.zIndex || 0));
  if (wantsNearCenter && !nearX && !nearY) {
    candidates = [...candidates].sort((a: any, b: any) => {
      const acx = a.x + (a.width || 0) / 2, acy = a.y + (a.height || 0) / 2;
      const bcx = b.x + (b.width || 0) / 2, bcy = b.y + (b.height || 0) / 2;
      const ad = (acx - centerPoint.x) ** 2 + (acy - centerPoint.y) ** 2;
      const bd = (bcx - centerPoint.x) ** 2 + (bcy - centerPoint.y) ** 2;
      if (ad !== bd) return ad - bd;
      return (a.zIndex || 0) - (b.zIndex || 0);
    });
  }

  if (wantCount > 0) candidates = candidates.slice(0, wantCount);
  return candidates.map(o => o.id);
}

export async function aiGetCommandHistory(canvasId: string = DEFAULT_CANVAS_ID, n: number = 20) {
  return await getLastNCommands(canvasId, n);
}


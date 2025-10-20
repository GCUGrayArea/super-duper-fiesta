import { collection, addDoc, limit, onSnapshot, orderBy, query, updateDoc, doc, where, deleteDoc, runTransaction, getDoc, setDoc, getDocs } from 'firebase/firestore';
import { db } from '../firebase/config';
import { aiArrangeGrid, aiArrangeHorizontal, aiArrangeVertical, aiCreateCircle, aiCreateEllipse, aiCreateRectangle, aiCreateText, aiDistributeEvenly, aiGetObjectsByDescription, aiDeleteObject, aiRotateObject, aiResizeObject, aiGetCanvasState, aiMoveObject, aiGetViewportCenter, aiResizeCircle } from './aiTools';
import { CANVAS_CONFIG } from '../types/canvas';
import { store } from '../store';
import { debugLog, debugError } from '../utils/debug';
import { getLastNCommands } from './history';
import { chatComplete } from './openaiClient';
import { handleUserMessageWithTools } from './messageHandler';
import { planActionsSinglePass, classifyYesNo } from './planner';
import { loadPersistedContext } from './context';

// Logging is routed via debugLog('queue', ...)

// In-memory recent message context (keep last 20 lines of user/AI text)
const lastMessages: string[] = [];
function rememberMessage(text: string) {
  if (!text) return;
  lastMessages.push(text);
  if (lastMessages.length > 20) lastMessages.shift();
}

// Pending plan storage per canvas to allow yes/no follow-up without retyping
type PendingPlan = { createdAt: number; commandText: string; steps: { tool: string; args: any }[]; totalCount?: number };
const pendingPlansByCanvas: Record<string, PendingPlan | undefined> = Object.create(null);

export async function enqueueCommand(canvasId: string, userId: string, displayName: string, command: string): Promise<string> {
  const ref = collection(db, `commandQueue/${canvasId}/commands`);
  const lower = (command || '').toLowerCase();
  const isCountedCreate = /(create|make)\s+(\d{1,4}|one|two|three|four|five|six|seven|eight|nine|ten)\b/.test(lower);
  // Lightweight dedupe: if an identical command is already queued or executing, return its id
  try {
    if (!isCountedCreate) {
    const qQueued = query(ref, where('status', '==', 'queued'), where('command', '==', command), limit(1));
    const sQueued = await getDocs(qQueued);
    if (!sQueued.empty) {
      const docSnap = sQueued.docs[0];
      const ts = Number((docSnap.data() as any)?.timestamp || 0);
      if (Date.now() - ts < 30000) { // 30s freshness window
        const id = docSnap.id;
        debugLog('queue', 'dedupe hit (queued)', { id, command });
        return id;
      }
    }
    const qExec = query(ref, where('status', '==', 'executing'), where('command', '==', command), limit(1));
    const sExec = await getDocs(qExec);
    if (!sExec.empty) {
      const docSnap = sExec.docs[0];
      const ts = Number((docSnap.data() as any)?.timestamp || 0);
        if (Date.now() - ts < 20000) { // 20s freshness window for executing
        const id = docSnap.id;
        debugLog('queue', 'dedupe hit (executing)', { id, command });
        return id;
      }
    }
    }
  } catch {}
  const docRef = await addDoc(ref, { canvasId, userId, displayName, command, status: 'queued', timestamp: Date.now() });
  debugLog('queue', 'enqueued', { id: docRef.id, command });
  return docRef.id;
}

async function setStatus(canvasId: string, id: string, status: 'executing' | 'complete' | 'failed', errorMessage?: string) {
  const ref = doc(db, `commandQueue/${canvasId}/commands`, id);
  const payload: any = { status, timestamp: Date.now() };
  // Only include errorMessage when failed; avoid undefined values
  if (status === 'failed') {
    payload.errorMessage = errorMessage || 'Failed';
  }
  await updateDoc(ref, payload);
}

async function postAIMessage(canvasId: string, message: string, commandIds?: string[]) {
  const chatRef = collection(db, `chats/${canvasId}/messages`);
  await addDoc(chatRef, {
    canvasId,
    userId: 'ai-agent',
    displayName: 'AI Assistant',
    message,
    isAI: true,
    timestamp: Date.now(),
    ...(Array.isArray(commandIds) && commandIds.length > 0 ? { commandIds } : {}),
  });
  rememberMessage(message);
}

// Normalized action used by the planner/tool mapping
// type NormalizedClarify = { action: 'clarify'; question: string; missing?: string[] };
type NormalizedAction = { action: string; parameters: any };

// Last-selection memory (very small, in-process)
let lastSelectedIds: string[] = [];
function rememberSelection(ids: string[]) {
  if (Array.isArray(ids) && ids.length > 0) lastSelectedIds = ids.slice(0, 5);
}
function resolvePronouns(text: string, candidateIds: string[]): string[] {
  const t = (text || '').toLowerCase();
  const hasPronoun = /(\bit\b|\bthem\b|\bthose\b|\bthat\b|\bthis\b|\bthe\s+last\s+one\b|\bthe\s+previous\s+one\b|\bthe\s+new\s+one\b)/.test(t);
  // If pronoun used and we have memory but no candidates, return memory directly
  if (hasPronoun && candidateIds.length === 0 && lastSelectedIds.length > 0) {
    return lastSelectedIds;
  }
  // Always prioritize last selected ids at the front when overlapping
  if (lastSelectedIds.length > 0 && candidateIds.length > 0) {
    const set = new Set(candidateIds);
    const prioritized = lastSelectedIds.filter(id => set.has(id));
    if (prioritized.length > 0) {
      const rest = candidateIds.filter(id => !lastSelectedIds.includes(id));
      return [...prioritized, ...rest];
    }
  }
  return candidateIds;
}

// Lightweight classifier: simple | complex | conversational
async function classifyCommand(userMessage: string): Promise<'simple'|'complex'|'conversational'|null> {
  try {
    const prompt = [
      'You are a coordinating classifier inside a canvas app like Figma.',
      'You can perform the following operations: createRectangle, createCircle, createText, moveObject, resizeObject, rotateObject, arrangeHorizontal, arrangeVertical, arrangeGrid, distributeEvenly, deleteObjects.',
      'Classify the user prompt into exactly one of: simple, complex, conversational.',
      'Definitions:',
      '- simple: a single operation is sufficient and unambiguous',
      '- complex: multiple steps/operations or requires a short plan',
      '- conversational: not an actionable canvas command',
      'Respond strictly with one word: simple, complex, or conversational. No explanation.'
    ].join('\n');
    const raw = await chatComplete(`${prompt}\n\nUser:\n${userMessage}`);
    const out = (raw || '').trim().toLowerCase();
    const pick = out.includes('simple') ? 'simple' : out.includes('complex') ? 'complex' : out.includes('conversational') ? 'conversational' : null;
    debugLog('queue', 'classifier result', pick, out);
    return pick;
  } catch {
    return null;
  }
}


function getViewportBounds() {
  const { canvas } = store.getState() as any;
  const v = canvas?.viewport || { x: CANVAS_CONFIG.DEFAULT_VIEWPORT_X, y: CANVAS_CONFIG.DEFAULT_VIEWPORT_Y, zoom: 1 };
  const halfW = (CANVAS_CONFIG.VIEWPORT_WIDTH / 2) / (v.zoom || 1);
  const halfH = (CANVAS_CONFIG.VIEWPORT_HEIGHT / 2) / (v.zoom || 1);
  return { left: v.x - halfW, right: v.x + halfW, top: v.y - halfH, bottom: v.y + halfH };
}

function intersectsViewport(o: any, bounds: { left: number; right: number; top: number; bottom: number }): boolean {
  const w = Number((o as any).width ?? 0);
  const h = Number((o as any).height ?? 0);
  const left = o.x;
  const right = o.x + w;
  const top = o.y;
  const bottom = o.y + h;
  return !(right < bounds.left || left > bounds.right || bottom < bounds.top || top > bounds.bottom);
}

async function getVisibleObjectIds(canvasId: string): Promise<Set<string>> {
  const bounds = getViewportBounds();
  const objects = await aiGetCanvasState(canvasId);
  const ids = objects.filter(o => intersectsViewport(o as any, bounds)).map(o => o.id);
  return new Set(ids);
}

function colorCategory(fill: any): string {
  if (!fill || typeof fill !== 'string') return 'other';
  const f = fill.toLowerCase().trim();
  const nameMap: Record<string, string> = { red: 'red', blue: 'blue', green: 'green', purple: 'purple', black: 'black', white: 'white', maroon: 'red', crimson: 'red', cyan: 'blue', navy: 'blue', lime: 'green', violet: 'purple', gray: 'black', grey: 'black' };
  if (nameMap[f]) return nameMap[f];
  const hex = f.match(/^#([0-9a-f]{6})$/i);
  const rgb = f.match(/^rgba?\((\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
  let r = -1, g = -1, b = -1;
  if (hex) { const v = hex[1]; r = parseInt(v.slice(0,2),16); g = parseInt(v.slice(2,4),16); b = parseInt(v.slice(4,6),16); }
  else if (rgb) { r = Number(rgb[1]); g = Number(rgb[2]); b = Number(rgb[3]); }
  if (r >= 0) {
    const max = Math.max(r,g,b);
    if (max === 0) return 'black';
    const sum = r+g+b; if (sum > 720) return 'white';
    if (max === r && r > g+10 && r > b+10) return 'red';
    if (max === g && g >= r && g >= b) return 'green';
    if (max === b && b >= r && b >= g) return 'blue';
    if (Math.abs(r-b) < 30 && r > g && b > g) return 'purple';
  }
  return 'other';
}

// removed unused _buildVisibleSummary

async function resolveSelectorToIds(canvasId: string, selector: any, visibleOnly: boolean): Promise<string[]> {
  try {
    if (!selector) return [];
    // If selector is a string, treat it as natural-language description
    if (typeof selector === 'string') {
      const s = selector.trim();
      // Support short-id prefixes like "#2ec7a0" from visible summaries
      const shortId = s.match(/^#([0-9a-f]{4,8})$/i);
      if (shortId) {
        const prefix = shortId[1].toLowerCase();
        const objects = await aiGetCanvasState(canvasId);
        let ids = objects.map(o => o.id).filter(id => id.toLowerCase().startsWith(prefix));
        if (visibleOnly) {
          const vis = await getVisibleObjectIds(canvasId);
          ids = ids.filter(id => vis.has(id));
        }
        return ids;
      }
      let ids = await aiGetObjectsByDescription(s, canvasId);
      if (visibleOnly) {
        const vis = await getVisibleObjectIds(canvasId);
        ids = ids.filter(id => vis.has(id));
      }
      return ids;
    }
    // If selector is an array, union of each element
    if (Array.isArray(selector)) {
      const all: string[] = [];
      for (const item of selector) {
        const sub = await resolveSelectorToIds(canvasId, item, visibleOnly);
        for (const id of sub) if (!all.includes(id)) all.push(id);
      }
      if (visibleOnly) {
        const vis = await getVisibleObjectIds(canvasId);
        return all.filter(id => vis.has(id));
      }
      return all;
    }
    // Object form
    if (Array.isArray(selector.ids) && selector.ids.length > 0) return selector.ids;
    let description = '';
    if (typeof selector.description === 'string') description = selector.description;
    else {
      const parts: string[] = [];
      if (selector.color && typeof selector.color === 'string') {
        const norm = colorCategory(String(selector.color));
        if (norm !== 'other') parts.push(norm);
      }
      if (selector.type && typeof selector.type === 'string') {
        const t = String(selector.type).toLowerCase();
        // Use singular nouns in description; our matcher handles both
        parts.push(t);
      }
      description = parts.join(' ').trim();
    }
    let ids: string[] = [];
    if (description) ids = await aiGetObjectsByDescription(description, canvasId);
    if (!description) {
      const objects = await aiGetCanvasState(canvasId);
      ids = objects.map(o => o.id);
    }
    if (visibleOnly) {
      const vis = await getVisibleObjectIds(canvasId);
      ids = ids.filter(id => vis.has(id));
    }
    if (selector.count && selector.count !== 'all') {
      const n = Number(selector.count);
      if (!isNaN(n) && n > 0) ids = ids.slice(0, n);
    }
    return ids;
  } catch {
    return [];
  }
}

function extractColorFromText(text: string): 'red'|'blue'|'green'|'purple'|'black'|'white'|undefined {
  const m = (text || '').toLowerCase().match(/\b(red|blue|green|purple|black|white)\b/);
  return (m ? (m[1] as any) : undefined);
}

type ExecResult = { executed: boolean; shouldAck: boolean; createdIds?: string[] };

async function executeNormalized(canvasId: string, normalized: NormalizedAction, originalText: string, visibleOnly: boolean): Promise<ExecResult> {
  const a = normalized.action;
  const p = normalized.parameters || {};
  try {
    if (a === 'createRectangle') {
      const props = (p && typeof p === 'object' && p.properties && typeof p.properties === 'object') ? p.properties : {};
      const root = normalized as any;
      // Merge possible sources in priority: properties -> parameters -> root
      const q: any = { ...(root || {}), ...(p || {}), ...(props || {}) };
      const col = q.fill || q.color || extractColorFromText(originalText) || 'cadetblue';
      const defaultH = CANVAS_CONFIG.DEFAULT_RECTANGLE_HEIGHT;
      let width: number | undefined = typeof q.width === 'number' ? q.width : undefined;
      let height: number | undefined = typeof q.height === 'number' ? q.height : undefined;
      const aspect = typeof q.aspectRatio === 'number' ? q.aspectRatio : undefined;
      if (!width && !height && aspect) {
        height = defaultH; width = Math.max(CANVAS_CONFIG.MIN_GEOMETRY_SIZE, Math.round(defaultH * aspect));
      }
      if (!width) width = CANVAS_CONFIG.DEFAULT_RECTANGLE_WIDTH;
      if (!height) height = CANVAS_CONFIG.DEFAULT_RECTANGLE_HEIGHT;
      const center = aiGetViewportCenter();
      const x = typeof q.x === 'number' ? q.x : Math.max(0, Math.round(center.x - width / 2));
      const y = typeof q.y === 'number' ? q.y : Math.max(0, Math.round(center.y - height / 2));
      const rotation = typeof q.rotation === 'number' ? q.rotation : undefined;
      debugLog('queue', 'normalized createRectangle', { x, y, width, height, col, rotation });
      const res = await aiCreateRectangle(x, y, width, height, col, canvasId, rotation);
      if (res?.objectId) rememberSelection([res.objectId]);
      return { executed: true, shouldAck: true, createdIds: res?.objectId ? [res.objectId] : [] };
    }
    if (a === 'createCircle') {
      const col = p.fill || extractColorFromText(originalText) || 'cadetblue';
      let radius: number | undefined = typeof p.radius === 'number' ? p.radius : undefined;
      if (!radius && typeof p.diameter === 'number') radius = Math.round(p.diameter / 2);
      if (!radius) radius = Math.round(CANVAS_CONFIG.DEFAULT_CIRCLE_DIAMETER / 2);
      const center = aiGetViewportCenter();
      const x = typeof p.x === 'number' ? p.x : Math.max(0, Math.round(center.x - radius));
      const y = typeof p.y === 'number' ? p.y : Math.max(0, Math.round(center.y - radius));
      debugLog('queue', 'normalized createCircle', { x, y, radius, col });
      const res = await aiCreateCircle(x, y, radius, col, canvasId);
      if (res?.objectId) rememberSelection([res.objectId]);
      return { executed: true, shouldAck: true, createdIds: res?.objectId ? [res.objectId] : [] };
    }
    if (a === 'createText') {
      const text: string = p.text || 'Text';
      const fontSize: number = typeof p.fontSize === 'number' ? p.fontSize : 16;
      const col = p.fill || '#000';
      const center = aiGetViewportCenter();
      const x = typeof p.x === 'number' ? p.x : Math.max(0, Math.round(center.x));
      const y = typeof p.y === 'number' ? p.y : Math.max(0, Math.round(center.y));
      debugLog('queue', 'normalized createText', { text, x, y, fontSize, col });
      const res = await aiCreateText(text, x, y, fontSize, col, canvasId);
      if (res?.objectId) rememberSelection([res.objectId]);
      return { executed: true, shouldAck: true, createdIds: res?.objectId ? [res.objectId] : [] };
    }
    if (a === 'createEllipse') {
      const root = normalized as any;
      const props = (p && typeof p === 'object' && (p as any).properties && typeof (p as any).properties === 'object') ? (p as any).properties : {};
      const q: any = { ...(root || {}), ...(p || {}), ...(props || {}) };
      const col = q.fill || q.color || extractColorFromText(originalText) || 'lime';
      const width = typeof q.width === 'number' ? q.width : 120;
      const height = typeof q.height === 'number' ? q.height : 120;
      const center = aiGetViewportCenter();
      const x = typeof q.x === 'number' ? q.x : Math.max(0, Math.round(center.x - width / 2));
      const y = typeof q.y === 'number' ? q.y : Math.max(0, Math.round(center.y - height / 2));
      debugLog('queue', 'normalized createEllipse', { x, y, width, height, col });
      const res = await aiCreateEllipse(x, y, width, height, col, canvasId);
      if (res?.objectId) rememberSelection([res.objectId]);
      return { executed: true, shouldAck: true, createdIds: res?.objectId ? [res.objectId] : [] };
    }
    if (a === 'moveObject') {
      const root = normalized as any;
      const props = (p && typeof p === 'object' && (p as any).properties && typeof (p as any).properties === 'object') ? (p as any).properties : {};
      const q: any = { ...(root || {}), ...(p || {}), ...(props || {}) };
      // Build selector candidate from various shapes
      let selectorCandidate: any = q.selector ?? q.object ?? q.target ?? q.objects ?? q.description ?? null;
      if (!selectorCandidate && (q.objectType || q.color)) {
        const parts: string[] = [];
        if (q.color && typeof q.color === 'string') parts.push(String(q.color));
        if (q.objectType && typeof q.objectType === 'string') parts.push(String(q.objectType));
        selectorCandidate = parts.join(' ').trim();
      }
      let ids = await resolveSelectorToIds(canvasId, selectorCandidate, visibleOnly);
      // If the user explicitly specified a type or color, prefer description-based selection from original text
      const explicitTypeOrColor = /(rectangle|square|circle|text|red|blue|green|purple|black|white|lime|cyan|magenta|yellow|orange|pink)/i.test(originalText || '');
      if (explicitTypeOrColor) {
        let textIds = await aiGetObjectsByDescription(originalText, canvasId);
        if (visibleOnly && textIds.length > 0) {
          const vis = await getVisibleObjectIds(canvasId);
          textIds = textIds.filter(id => vis.has(id));
        }
        if (textIds.length > 0) ids = textIds;
      }
      // Apply pronoun memory only when there is no explicit type/color
      if (!explicitTypeOrColor) ids = resolvePronouns(originalText, ids);
      if (ids.length === 0) {
        ids = await aiGetObjectsByDescription(originalText, canvasId);
        if (visibleOnly && ids.length > 0) {
          const vis = await getVisibleObjectIds(canvasId);
          ids = ids.filter(id => vis.has(id));
        }
      }
      if (ids.length === 0 && visibleOnly) {
        ids = await resolveSelectorToIds(canvasId, selectorCandidate ?? originalText, false);
      }
      if (ids.length === 0) {
        await postAIMessage(canvasId, 'Which object should I move? (specify type/color/location)');
        return { executed: true, shouldAck: false };
      }
      // Coordinates from q or text
      let x = typeof q.x === 'number' ? q.x : (typeof q.newPosition?.x === 'number' ? q.newPosition.x : undefined);
      let y = typeof q.y === 'number' ? q.y : (typeof q.newPosition?.y === 'number' ? q.newPosition.y : undefined);
      if (typeof x !== 'number' || typeof y !== 'number') {
        const m = originalText.match(/\bto\s*(\d{1,4})\s*,\s*(\d{1,4})\b/i) || originalText.match(/x\s*(\d{1,4})\s*,\s*y\s*(\d{1,4})/i);
        if (m) { x = Number(m[1]); y = Number(m[2]); }
      }
      if (typeof x !== 'number' || typeof y !== 'number') {
        await postAIMessage(canvasId, 'Where should I move it? Provide x and y (e.g., x 300, y 200).');
        return { executed: true, shouldAck: false };
      }
      const allObjects = await aiGetCanvasState(canvasId);
      const movingAll = ids.length === allObjects.length;
      const offWorld = x < 0 || y < 0 || x > CANVAS_CONFIG.WORLD_WIDTH || y > CANVAS_CONFIG.WORLD_HEIGHT;
      if (movingAll && offWorld) {
        await postAIMessage(canvasId, 'Moving all objects off-screen. Do you want to proceed?');
        return { executed: true, shouldAck: false };
      }
      for (const id of ids) await aiMoveObject(id, x, y, canvasId);
      return { executed: true, shouldAck: true };
    }
    if (a === 'resizeObject') {
      const root = normalized as any;
      const props = (p && typeof p === 'object' && (p as any).properties && typeof (p as any).properties === 'object') ? (p as any).properties : {};
      const q: any = { ...(root || {}), ...(p || {}), ...(props || {}) };
      let selectorCandidate: any = q.selector ?? q.object ?? q.target ?? q.objects ?? q.description ?? null;
      if (!selectorCandidate && (q.objectType || q.color)) {
        const parts: string[] = [];
        if (q.color && typeof q.color === 'string') parts.push(String(q.color));
        if (q.objectType && typeof q.objectType === 'string') parts.push(String(q.objectType));
        selectorCandidate = parts.join(' ').trim();
      }
      let ids = await resolveSelectorToIds(canvasId, selectorCandidate, visibleOnly);
      const explicitTypeOrColor = /(rectangle|square|circle|text|red|blue|green|purple|black|white|lime|cyan|magenta|yellow|orange|pink)/i.test(originalText || '');
      if (explicitTypeOrColor) {
        let textIds = await aiGetObjectsByDescription(originalText, canvasId);
        if (visibleOnly && textIds.length > 0) {
          const vis = await getVisibleObjectIds(canvasId);
          textIds = textIds.filter(id => vis.has(id));
        }
        if (textIds.length > 0) ids = textIds;
      }
      if (!explicitTypeOrColor) ids = resolvePronouns(originalText, ids);
      if (ids.length === 0) {
        ids = await aiGetObjectsByDescription(originalText, canvasId);
        if (visibleOnly && ids.length > 0) {
          const vis = await getVisibleObjectIds(canvasId);
          ids = ids.filter(id => vis.has(id));
        }
      }
      if (ids.length === 0 && visibleOnly) {
        ids = await resolveSelectorToIds(canvasId, selectorCandidate ?? originalText, false);
      }
      if (ids.length === 0) {
        await postAIMessage(canvasId, 'Which object should I resize? (specify type/color/location)');
        return { executed: true, shouldAck: false };
      }
      const objects = await aiGetCanvasState(canvasId);
      const map = new Map(objects.map(o => [o.id, o] as const));
      const width = typeof q.width === 'number' ? q.width : (typeof (q.change?.width) === 'number' ? q.change.width : undefined);
      const height = typeof q.height === 'number' ? q.height : (typeof (q.change?.height) === 'number' ? q.change.height : undefined);
      const radius = typeof q.radius === 'number' ? q.radius : (typeof (q.change?.radius) === 'number' ? q.change.radius : undefined);
      // Clarify if factor > 3x for any object
      let requiresClarify = false;
      for (const id of ids) {
        const o = map.get(id);
        if (!o) continue;
        if (typeof radius === 'number' && (o as any).width) {
          const currentR = (o as any).width / 2;
          if (radius > currentR * 3) { requiresClarify = true; break; }
        }
        if (typeof width === 'number' && (o as any).width && width > (o as any).width * 3) { requiresClarify = true; break; }
        if (typeof height === 'number' && (o as any).height && height > (o as any).height * 3) { requiresClarify = true; break; }
      }
      if (requiresClarify) {
        await postAIMessage(canvasId, 'That resize is more than 3x; should I proceed?');
        return { executed: true, shouldAck: false };
      }
      for (const id of ids) {
        if (typeof radius === 'number' && !width && !height) {
          // Prefer circle-specific resize when the target is a circle
          const target = map.get(id) as any;
          if (target && target.type === 'circle') {
            await aiResizeCircle(id, radius, canvasId);
          } else {
            const d = radius * 2; await aiResizeObject(id, d, d, canvasId);
          }
        } else if (typeof width === 'number' && typeof height === 'number') {
          await aiResizeObject(id, width, height, canvasId);
        }
      }
      return { executed: true, shouldAck: true };
    }
    if (a === 'rotateObject') {
      // Merge possible sources: root normalized object, parameters, and nested properties
      const root = normalized as any;
      const props = (p && typeof p === 'object' && (p as any).properties && typeof (p as any).properties === 'object') ? (p as any).properties : {};
      const q: any = { ...(root || {}), ...(p || {}), ...(props || {}) };

      // Resolve target ids from objectId or selector-like fields
      let ids: string[] = [];
      if (typeof q.objectId === 'string') {
        const state = await aiGetCanvasState(canvasId);
        if (state.some(o => o.id === q.objectId)) {
          ids = [q.objectId];
        } else {
          ids = await aiGetObjectsByDescription(q.objectId, canvasId);
        }
      }
      if (ids.length === 0) {
        const selectorCandidate = q.selector ?? q.object ?? q.target ?? q.objects ?? q.description ?? null;
        ids = await resolveSelectorToIds(canvasId, selectorCandidate, visibleOnly);
      }
      // Apply pronoun memory
      ids = resolvePronouns(originalText, ids);
      if (ids.length === 0) {
        ids = await aiGetObjectsByDescription(originalText, canvasId);
        if (visibleOnly && ids.length > 0) {
          const vis = await getVisibleObjectIds(canvasId);
          ids = ids.filter(id => vis.has(id));
        }
      }
      if (ids.length === 0) return { executed: false, shouldAck: true };

      const degrees = typeof q.degrees === 'number' ? q.degrees
        : typeof q.angle === 'number' ? q.angle
        : typeof q.rotation === 'number' ? q.rotation
        : typeof q.degree === 'number' ? q.degree
        : 0;
      // Relative vs absolute rotation: default to relative unless the text says "to" explicitly
      const lower = (originalText || '').toLowerCase();
      const saysTo = /\bto\s*-?\d+\s*degree/.test(lower) || /\bset to\b/.test(lower) || /\babsolute\b/.test(lower);
      const isRelative = !saysTo || /\bby\b/.test(lower);
      debugLog('queue', 'normalized rotate', { ids, degrees, isRelative });
      if (isRelative) {
        const state = await aiGetCanvasState(canvasId);
        const map = new Map(state.map(o => [o.id, o] as const));
        for (const id of ids) {
          const cur = (map.get(id) as any)?.rotation ?? 0;
          const next = cur + degrees;
          await aiRotateObject(id, next, canvasId);
        }
      } else {
        for (const id of ids) await aiRotateObject(id, degrees, canvasId);
      }
      return { executed: true, shouldAck: true };
    }
    if (a === 'arrangeHorizontal') {
      const ids = await resolveSelectorToIds(canvasId, p.selector, visibleOnly);
      if (ids.length === 0) return { executed: false, shouldAck: true };
      const includeExisting = /include\s+(existing|all|everything)/i.test(originalText);
      await aiArrangeHorizontal(ids, typeof p.spacing === 'number' ? p.spacing : 16, canvasId, { onlyCreatedInLastCommand: !includeExisting });
      return { executed: true, shouldAck: true };
    }
    if (a === 'arrangeVertical') {
      const ids = await resolveSelectorToIds(canvasId, p.selector, visibleOnly);
      if (ids.length === 0) return { executed: false, shouldAck: true };
      const includeExisting = /include\s+(existing|all|everything)/i.test(originalText);
      await aiArrangeVertical(ids, typeof p.spacing === 'number' ? p.spacing : 16, canvasId, { onlyCreatedInLastCommand: !includeExisting });
      return { executed: true, shouldAck: true };
    }
    if (a === 'arrangeGrid') {
      const ids = await resolveSelectorToIds(canvasId, p.selector, visibleOnly);
      if (ids.length === 0) return { executed: false, shouldAck: true };
      const includeExisting = /include\s+(existing|all|everything)/i.test(originalText);
      await aiArrangeGrid(ids, typeof p.cols === 'number' ? p.cols : undefined, typeof p.spacing === 'number' ? p.spacing : 16, canvasId, { onlyCreatedInLastCommand: !includeExisting });
      return { executed: true, shouldAck: true };
    }
    if (a === 'distributeEvenly') {
      const ids = await resolveSelectorToIds(canvasId, p.selector, visibleOnly);
      if (ids.length < 3) return { executed: false, shouldAck: true };
      const axis: 'horizontal' | 'vertical' = p.axis === 'vertical' ? 'vertical' : 'horizontal';
      const includeExisting = /include\s+(existing|all|everything)/i.test(originalText);
      await aiDistributeEvenly(ids, axis, canvasId, { onlyCreatedInLastCommand: !includeExisting });
      return { executed: true, shouldAck: true };
    }
    if (a === 'deleteObjects' || a === 'delete' || a === 'deleteObject') {
      // Accept selector in multiple shapes
      const selectorCandidate = p.selector 
        ?? (normalized as any).selector 
        ?? (normalized as any).objects 
        ?? (normalized as any).object 
        ?? (normalized as any).targets 
        ?? (normalized as any).target 
        ?? (normalized as any).query 
        ?? (normalized as any).description 
        ?? null;
      // If user says "anywhere" or "all/everything", do not restrict to visible only
      const lowerText = (originalText || '').toLowerCase();
      const wantsAll = /\ball\b|\beverything\b/.test(lowerText);
      const saysAnywhere = /\banywhere\b/.test(lowerText);
      const localVisibleOnly = !(wantsAll || saysAnywhere);
      // If normalizer returned explicit ids, prefer them
      if (Array.isArray((normalized as any).ids) && (normalized as any).ids.length > 0) {
        const explicit = resolvePronouns(originalText, (normalized as any).ids as string[]);
        // If visibleOnly, filter to visible
        let visFiltered = explicit;
        if (visibleOnly) {
          const vis = await getVisibleObjectIds(canvasId);
          visFiltered = explicit.filter(id => vis.has(id));
        }
        if (visFiltered.length > 0) {
          debugLog('queue', 'normalized delete ids (explicit)', visFiltered);
          if (visFiltered.length > 3) {
            await postAIMessage(canvasId, `You're deleting ${visFiltered.length} objects. Should I proceed?`);
            return { executed: true, shouldAck: false };
          }
          for (const id of visFiltered) await aiDeleteObject(id, canvasId);
          return { executed: true, shouldAck: true };
        }
      }

      // Heuristic: directional keywords in the request
      const wantsLower = /\b(lower|bottom)\b/i.test(originalText);
      const wantsUpper = /\b(upper|top)\b/i.test(originalText);
      const wantsLeft = /\bleft\b/i.test(originalText);
      const wantsRight = /\bright\b/i.test(originalText);

      let ids = resolvePronouns(originalText, await resolveSelectorToIds(canvasId, selectorCandidate, localVisibleOnly));
      if (ids.length === 0) {
        // Fallback: broaden the description by forcing plural + color-first forms
        const broadened = originalText
          .replace(/\brectangle\b/gi, 'rectangles')
          .replace(/\bdelete\b/gi, 'delete');
        ids = await aiGetObjectsByDescription(broadened, canvasId);
        if (localVisibleOnly && ids.length > 0) {
          const vis = await getVisibleObjectIds(canvasId);
          ids = ids.filter(id => vis.has(id));
        }
        if (ids.length === 0 && localVisibleOnly) {
          ids = await aiGetObjectsByDescription(broadened, canvasId);
        }
        if (ids.length === 0) {
          // Final fallback: list all rectangles and filter by color here
          const all = await aiGetCanvasState(canvasId);
          const wantRed = /\bred\b/i.test(originalText);
          const rects = all.filter(o => o.type === 'rectangle');
          const filtered = wantRed ? rects.filter((o: any) => String(o.fill || '').toLowerCase().includes('red')) : rects;
          ids = filtered.map(o => o.id);
        }
      }
      // Directional filter (upper/lower/left/right) based on viewport center
      if (ids.length > 0 && (wantsLower || wantsUpper || wantsLeft || wantsRight)) {
        // Viewport center not needed for current ranking
        const objects = await aiGetCanvasState(canvasId);
        const map = new Map(objects.map(o => [o.id, o] as const));
        const ranked = ids
          .map(id => {
            const o = map.get(id) as any; if (!o) return null;
            const cx = o.x + ((o.width ?? 0) / 2);
            const cy = o.y + ((o.height ?? 0) / 2);
            return { id, cx, cy };
          })
          .filter((v): v is { id: string; cx: number; cy: number } => !!v);

        ranked.sort((a, b) => {
          if (wantsLower) {
            if (b.cy !== a.cy) return b.cy - a.cy; // greatest Y first
            if (a.cx !== b.cx) return a.cx - b.cx; // tie-break leftmost
          } else if (wantsUpper) {
            if (a.cy !== b.cy) return a.cy - b.cy; // smallest Y first
            if (a.cx !== b.cx) return a.cx - b.cx; // tie-break leftmost
          } else if (wantsLeft) {
            if (a.cx !== b.cx) return a.cx - b.cx; // smallest X first
            if (a.cy !== b.cy) return a.cy - b.cy; // tie-break closest to top
          } else if (wantsRight) {
            if (b.cx !== a.cx) return b.cx - a.cx; // greatest X first
            if (a.cy !== b.cy) return a.cy - b.cy; // tie-break closest to top
          }
          return 0;
        });

        if (ranked.length > 0) ids = [ranked[0].id];
      }
      const skipConfirm = wantsAll || saysAnywhere || /\b(yes|confirm|proceed)\b/i.test(originalText);
      if (ids.length > 3 && !skipConfirm) {
        await postAIMessage(canvasId, `You're deleting ${ids.length} objects. Should I proceed?`);
        return { executed: true, shouldAck: false };
      }
      debugLog('queue', 'normalized delete ids', ids);
      for (const id of ids) await aiDeleteObject(id, canvasId);
      rememberSelection(ids);
      return { executed: true, shouldAck: true };
    }
    // For other actions (move/resize/rotate/arrange/distribute/delete), keep current parser fallback for now
    debugLog('queue', 'normalized action not implemented; will fallback', a);
    return { executed: false, shouldAck: true };
  } catch (err) {
    debugError('queue', 'normalized execution failed', err);
    return { executed: false, shouldAck: true, createdIds: [] };
  }
}

// Legacy regex parser removed: deterministic single-planner flow is used instead.
// (no-op placeholder removed)

export async function startQueueProcessor(canvasId: string): Promise<void> {
  // Simple distributed lease/lock to ensure a single active processor per canvas
  const getGlobal = () => (typeof window !== 'undefined' ? window : (globalThis as any));
  const g = getGlobal();
  // Prevent multiple listeners per canvas in the same runtime
  try {
    g.__AI_QUEUE_STARTED__ = g.__AI_QUEUE_STARTED__ || Object.create(null);
    if (g.__AI_QUEUE_STARTED__[canvasId]) {
      debugLog('queue', 'processor already started', { canvasId });
      return;
    }
    g.__AI_QUEUE_STARTED__[canvasId] = true;
  } catch {}
  const PROCESSOR_ID = g.__AI_QUEUE_PROCESSOR_ID__ || ((g.__AI_QUEUE_PROCESSOR_ID__ = `${Math.random().toString(36).slice(2)}-${Date.now()}`));
  const LEASE_TTL_MS = 60000;
  const HEARTBEAT_MS = 30000;
  let leaseBackoffMs = 0;
  let leaseBackoffUntil = 0;
  const MAX_BACKOFF_MS = 120000; // 2 minutes
  let hb: any = null; // heartbeat interval (renew-only)
  // Use a concrete document under the `lease` subcollection to ensure an even-segment path
  const leaseRef = doc(db, `commandQueue/${canvasId}/lease/lock`);

  async function tryAcquireLease(): Promise<boolean> {
    if (Date.now() < leaseBackoffUntil) return false;
    try {
      const ok = await runTransaction(db, async (tx) => {
        const snap = await tx.get(leaseRef);
        const now = Date.now();
        if (!snap.exists()) {
          tx.set(leaseRef, { holderId: PROCESSOR_ID, expiresAt: now + LEASE_TTL_MS, updatedAt: now });
          return true;
        }
        const data = snap.data() as any;
        const expired = !data.expiresAt || Number(data.expiresAt) < now;
        const isOwner = data.holderId === PROCESSOR_ID;
        if (expired || isOwner) {
          tx.set(leaseRef, { holderId: PROCESSOR_ID, expiresAt: now + LEASE_TTL_MS, updatedAt: now });
          return true;
        }
        return false;
      });
      // success: reset backoff
      leaseBackoffMs = 0;
      leaseBackoffUntil = 0;
      return ok === true;
    } catch (e) {
      // backoff with jitter on error (likely 429)
      leaseBackoffMs = Math.min(MAX_BACKOFF_MS, Math.max(5000, leaseBackoffMs * 2 || 5000));
      leaseBackoffUntil = Date.now() + leaseBackoffMs + Math.floor(Math.random() * 1000);
      return false;
    }
  }

  async function renewLeaseIfOwner(): Promise<boolean> {
    if (Date.now() < leaseBackoffUntil) return false;
    try {
      const snap = await getDoc(leaseRef);
      const now = Date.now();
      if (snap.exists()) {
        const data = snap.data() as any;
        if (data.holderId === PROCESSOR_ID) {
          await setDoc(leaseRef, { holderId: PROCESSOR_ID, expiresAt: now + LEASE_TTL_MS, updatedAt: now });
          leaseBackoffMs = 0; leaseBackoffUntil = 0;
          return true;
        }
      }
    } catch {
      leaseBackoffMs = Math.min(MAX_BACKOFF_MS, Math.max(5000, leaseBackoffMs * 2 || 5000));
      leaseBackoffUntil = Date.now() + leaseBackoffMs + Math.floor(Math.random() * 1000);
    }
    return false;
  }

  async function hasLease(): Promise<boolean> {
    if (Date.now() < leaseBackoffUntil) return false;
    try {
      const snap = await getDoc(leaseRef);
      const now = Date.now();
      if (!snap.exists()) return false;
      const data = snap.data() as any;
      return data.holderId === PROCESSOR_ID && Number(data.expiresAt) > now;
    } catch {
      leaseBackoffMs = Math.min(MAX_BACKOFF_MS, Math.max(5000, leaseBackoffMs * 2 || 5000));
      leaseBackoffUntil = Date.now() + leaseBackoffMs + Math.floor(Math.random() * 1000);
      return false;
    }
  }

  // (heartbeat will be started after we acquire the lease; renew-only)

  // Attempt initial lease; proceed regardless so onSnapshot can acquire reactively when work arrives
  let hasInitialLease = await tryAcquireLease();
  if (hasInitialLease && !hb) {
    hb = setInterval(async () => {
      try {
        if (typeof document !== 'undefined' && (document as any).hidden) return;
        if (Date.now() < leaseBackoffUntil) return;
        await renewLeaseIfOwner(); // renew-only; no acquire attempts here
      } catch {}
    }, HEARTBEAT_MS);
  }
  // Seed pronoun memory from recent command history (persisted across reloads)
  try {
    const cmds = await getLastNCommands(canvasId, 10);
    const withCreates = cmds.find(c => Array.isArray(c.objectsCreated) && c.objectsCreated.length > 0);
    if (withCreates && withCreates.objectsCreated) {
      rememberSelection(withCreates.objectsCreated);
      debugLog('queue', 'seeded pronoun memory from history', { ids: withCreates.objectsCreated });
    }
  } catch {}
  // Per-processor guard (legacy synthesis removed)
  // const synthesizedForCommand = new Set<string>();

  // One-time cleanup of stale completed/failed commands that missed auto-removal (e.g., processor not running)
  async function cleanupStaleCommands(): Promise<void> {
    const now = Date.now();
    const FAILED_TTL_MS = 10000;
    const COMPLETE_TTL_MS = 5000;
    const EXEC_TTL_MS = 30000; // 30s watchdog
    const ref = collection(db, `commandQueue/${canvasId}/commands`);
    try {
      const snapFailed = await getDocs(query(ref, where('status', '==', 'failed')));
      for (const d of snapFailed.docs) {
        const ts = Number((d.data() as any)?.timestamp || 0);
        if (now - ts > FAILED_TTL_MS) {
          try { await deleteDoc(d.ref); } catch (e) { debugError('queue', 'cleanup delete failed (failed)', { id: d.id, error: e }); }
        }
      }
    } catch (e) { debugError('queue', 'cleanup failed status scan', e); }
    try {
      const snapComplete = await getDocs(query(ref, where('status', '==', 'complete')));
      for (const d of snapComplete.docs) {
        const ts = Number((d.data() as any)?.timestamp || 0);
        if (now - ts > COMPLETE_TTL_MS) {
          try { await deleteDoc(d.ref); } catch (e) { debugError('queue', 'cleanup delete failed (complete)', { id: d.id, error: e }); }
        }
      }
    } catch (e) { debugError('queue', 'cleanup complete status scan', e); }
    try {
      const snapExec = await getDocs(query(ref, where('status', '==', 'executing')));
      for (const d of snapExec.docs) {
        const ts = Number((d.data() as any)?.timestamp || 0);
        if (now - ts > EXEC_TTL_MS) {
          try {
            await updateDoc(d.ref, { status: 'failed', errorMessage: 'Watchdog timeout', timestamp: now });
          } catch (e) {
            debugError('queue', 'cleanup mark failed (executing)', { id: d.id, error: e });
          }
        }
      }
    } catch (e) { debugError('queue', 'cleanup executing status scan', e); }
  }

  // Fire and forget; no need to await
  cleanupStaleCommands();
  // Periodic watchdog to clean stale items
  const cleanupInterval = setInterval(cleanupStaleCommands, 15000);

  const ref = collection(db, `commandQueue/${canvasId}/commands`);
  onSnapshot(query(ref, where('status', '==', 'queued'), orderBy('timestamp', 'asc'), limit(1)), async (snap) => {
    debugLog('queue', 'snapshot size', snap.size);
    const next = snap.docs[0];
    if (!next) return;
    if (!(await hasLease())) {
      const acquired = await tryAcquireLease();
      if (!acquired) {
        debugLog('queue', 'ignored queued item: no lease held');
        return;
      }
      debugLog('queue', 'acquired lease on snapshot tick');
      if (!hb) {
        hb = setInterval(async () => {
          try {
            if (typeof document !== 'undefined' && (document as any).hidden) return;
            if (Date.now() < leaseBackoffUntil) return;
            await renewLeaseIfOwner();
          } catch {}
        }, HEARTBEAT_MS);
      }
    }

    const id = next.id;
    const data = next.data() as any;
    const command = String(data?.command || '');

    try {
      try { await setDoc(doc(db, `chats/${canvasId}/meta/typing`), { isTyping: true, updatedAt: Date.now() }); } catch (_e) {}
      debugLog('queue', 'processing', { id, data });
      await setStatus(canvasId, id, 'executing');
      await postAIMessage(canvasId, 'Working on it…');
      rememberMessage(command);

      const USE_TOOL_CALLING = (window as any)?.USE_TOOL_CALLING === true || true;
      let shouldAck = true;
      const anywhere = /\banywhere\b/i.test(command);
      const classification = await classifyCommand(command);

      if (USE_TOOL_CALLING) {
        try {
          const persisted = await loadPersistedContext(canvasId, 25);
          const reply = await handleUserMessageWithTools(command, canvasId, persisted);
          const safe = (reply.content || '').replace(/```[\s\S]*?```/g, '').trim();
          const executed = Array.isArray(reply.commandIds) && reply.commandIds.length > 0;
          const hasErrors = Array.isArray(reply.errors) && reply.errors.length > 0;
          if (executed || hasErrors) {
            if (hasErrors) {
              await postAIMessage(canvasId, `Some operations failed: ${reply.errors!.join(' • ')}`, reply.commandIds || []);
            }
            await postAIMessage(canvasId, safe || '', reply.commandIds || []);
            shouldAck = false;
          }
        } catch (e) {
          debugError('queue', 'tool-calling failed; falling back', e);
        }
      }

      if (USE_TOOL_CALLING && shouldAck === false) {
        await setStatus(canvasId, id, 'complete');
        try { await setDoc(doc(db, `chats/${canvasId}/meta/typing`), { isTyping: false, updatedAt: Date.now() }); } catch (_e) {}
        setTimeout(async () => { debugLog('queue', 'deleting processed command', { id }); await deleteDoc(doc(db, `commandQueue/${canvasId}/commands`, id)); }, 5000);
        return;
      }

      if (pendingPlansByCanvas[canvasId] && classification !== 'complex') {
        const decision = await classifyYesNo(command);
        const pending = pendingPlansByCanvas[canvasId];
        if (decision === 'yes' && pending) {
          for (const step of pending.steps) {
            const normalized = { action: step.tool, parameters: step.args } as any;
            await executeNormalized(canvasId, normalized, pending.commandText, !anywhere);
          }
          delete pendingPlansByCanvas[canvasId];
          shouldAck = true;
        } else if (decision === 'no') {
          delete pendingPlansByCanvas[canvasId];
          await postAIMessage(canvasId, 'Okay, I will discard that request.');
          shouldAck = false;
        }
      }

      if (classification === 'conversational') {
        try {
          const reply = await chatComplete(command);
          const safe = (reply || '').replace(/```[\s\S]*?```/g, '').trim();
          await postAIMessage(canvasId, safe || '');
        } catch (_e) {
          await postAIMessage(canvasId, '');
        }
        shouldAck = false;
      } else if (classification === 'complex') {
        const plan = await planActionsSinglePass(command, { maxSteps: 20, requireExplicitCoords: true });
        if (plan.status === 'too_many') {
          pendingPlansByCanvas[canvasId] = { createdAt: Date.now(), commandText: command, steps: plan.steps, totalCount: plan.count };
          await postAIMessage(canvasId, `This request requires ${plan.count} actions (limit is 20). Reply "yes" to execute the first 20 steps, or refine your request.`);
            shouldAck = false;
        } else if (plan.status === 'clarify') {
          await postAIMessage(canvasId, plan.message || 'Please clarify your request.');
          shouldAck = false;
        } else if (plan.status === 'invalid') {
          await postAIMessage(canvasId, 'I could not understand your request. Please rephrase with explicit coordinates and sizes.');
          shouldAck = false;
        } else if (plan.status === 'ok') {
          for (const step of plan.steps) {
            const normalized = { action: step.tool, parameters: step.args } as any;
            await executeNormalized(canvasId, normalized, command, !anywhere);
          }
            shouldAck = true;
          }
        } else {
        const fallbackPlan = await planActionsSinglePass(command, { maxSteps: 20, requireExplicitCoords: true });
        if (fallbackPlan.status === 'too_many') {
          pendingPlansByCanvas[canvasId] = { createdAt: Date.now(), commandText: command, steps: fallbackPlan.steps, totalCount: fallbackPlan.count };
          await postAIMessage(canvasId, `This request requires ${fallbackPlan.count} actions (limit is 20). Reply "yes" to execute the first 20 steps, or refine your request.`);
            shouldAck = false;
        } else if (fallbackPlan.status === 'clarify') {
          await postAIMessage(canvasId, fallbackPlan.message || 'Please clarify your request.');
          shouldAck = false;
        } else if (fallbackPlan.status === 'invalid') {
          await postAIMessage(canvasId, 'I could not understand your request. Please rephrase with explicit coordinates and sizes.');
          shouldAck = false;
        } else if (fallbackPlan.status === 'ok') {
          for (const step of fallbackPlan.steps) {
            const normalized = { action: step.tool, parameters: step.args } as any;
            await executeNormalized(canvasId, normalized, command, !anywhere);
          }
          shouldAck = true;
        }
      }

      await setStatus(canvasId, id, 'complete');
      if (shouldAck) {
        try {
          const reply = await chatComplete(`User said: ${command}. If this is a canvas command, simply acknowledge with a brief confirmation (no code, no HTML). Otherwise, answer concisely.`);
          const safe = (reply || '').replace(/```[\s\S]*?```/g, '').trim();
          await postAIMessage(canvasId, safe || `Done: ${command}`);
        } catch (e: any) {
          debugError('queue', 'chatComplete failed', e);
          await postAIMessage(canvasId, `Done: ${command}`);
        }
      }

      try { await updateDoc(doc(db, `commandQueue/${canvasId}/commands`, id), { timestamp: Date.now() }); } catch (_e) {}
      setTimeout(async () => { debugLog('queue', 'deleting processed command', { id }); await deleteDoc(doc(db, `commandQueue/${canvasId}/commands`, id)); }, 5000);
    } catch (err: any) {
      debugError('queue', 'failed', { id, error: err });
      await setStatus(canvasId, id, 'failed', err?.message || 'Failed');
      await postAIMessage(canvasId, `Failed: ${err?.message || 'Unknown error'}`);
      setTimeout(async () => {
        try { await deleteDoc(doc(db, `commandQueue/${canvasId}/commands`, id)); } catch (e) {
          debugError('queue', 'auto-remove failed command delete failed', { id, error: e });
        }
      }, 10000);
    } finally {
      try { await setDoc(doc(db, `chats/${canvasId}/meta/typing`), { isTyping: false, updatedAt: Date.now() }); } catch (_e) {}
    }
  });

  // Cleanup on unload/visibilitychange to avoid sticky lease and unnecessary load
  try {
    const cleanupFn = async () => {
      if (hb) { clearInterval(hb); hb = null; }
      clearInterval(cleanupInterval);
      try {
        await setDoc(leaseRef, { holderId: PROCESSOR_ID, expiresAt: Date.now() - 1, updatedAt: Date.now() });
      } catch (_e) {}
    };
    window.addEventListener('beforeunload', cleanupFn);
    document.addEventListener('visibilitychange', () => { if ((document as any).hidden) cleanupFn(); });
  } catch (_e) {}
}



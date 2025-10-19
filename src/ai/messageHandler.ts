import { chatComplete } from './openaiClient';
import { toolSchemas } from './toolSchemas';
import { CANVAS_CONFIG } from '../types/canvas';
import {
  aiCreateRectangle,
  aiCreateCircle,
  aiCreateEllipse,
  aiCreateText,
  aiMoveObject,
  aiResizeObject,
  aiResizeCircle,
  aiResizeText,
  aiRotateObject,
  aiDeleteObject,
  aiArrangeHorizontal,
  aiArrangeVertical,
  aiArrangeGrid,
  aiDistributeEvenly,
  aiGetCanvasState,
  aiGetObjectsByDescription,
  aiGetViewportCenter,
  aiGetCommandHistory,
} from './aiTools';
import { undoLastCommand, undoLastNCommands, logAICommand } from './history';

export async function handleUserMessage(userMessage: string): Promise<string> {
  // For now, just call proxy chat; tool-calls will be added later
  return await chatComplete(userMessage);
}

// Tool-calling message handler used by the queue processor
// Returns final assistant content plus any commandIds emitted by tool wrappers
export async function handleUserMessageWithTools(
  userMessage: string,
  canvasId: string = 'main',
  conversationHistory: Array<{ role: 'user' | 'assistant'; content: string }> = []
): Promise<{ content: string; commandIds?: string[]; errors?: string[] }> {
  const system = {
    role: 'system',
    content:
      'You are a helpful AI assistant that can manipulate a collaborative design canvas. When users ask you to create or modify objects, use the provided tool functions. You can also converse concisely.',
  } as const;

  const messages: any[] = [system, ...conversationHistory, { role: 'user', content: userMessage }];

  // Call the proxy with function-calling enabled
  const first = await fetch('/api/openai-proxy', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'gpt-4-turbo', messages, tools: toolSchemas, tool_choice: 'auto' }),
  });
  if (!first.ok) {
    return { content: `Agent unavailable: ${first.status}` };
  }
  const firstData = await first.json();
  const firstMsg = firstData?.choices?.[0]?.message || {};

  const commandIds: string[] = [];
  const errors: string[] = [];
  const createdIds: string[] = [];
  const syntheticCommandIds: string[] = [];
  let syntheticReply: string = '';

  // Helper: decide if the user explicitly specified a position
  const mentionsExplicitPosition = (text: string): boolean => {
    const t = (text || '').toLowerCase();
    return /(\bx\s*\d+\b|\by\s*\d+\b|at\s*\d+\s*,\s*\d+)/.test(t);
  };

  // Helper: compute viewport-centered defaults for create calls when x/y not provided
  const withCreateDefaults = async (name: string, args: any) => {
    const a = { ...(args || {}) } as any;
    const explicit = mentionsExplicitPosition(userMessage);
    // Lazy import to avoid cycle; aiGetViewportCenter lives in aiTools
    const { aiGetViewportCenter } = await import('./aiTools');
    const center = aiGetViewportCenter();

    if (name === 'createRectangle') {
      const width = typeof a.width === 'number' && a.width > 0 ? a.width : CANVAS_CONFIG.DEFAULT_RECTANGLE_WIDTH;
      const height = typeof a.height === 'number' && a.height > 0 ? a.height : CANVAS_CONFIG.DEFAULT_RECTANGLE_HEIGHT;
      if (!explicit || typeof a.x !== 'number' || typeof a.y !== 'number') {
        a.x = Math.max(0, Math.round(center.x - width / 2));
        a.y = Math.max(0, Math.round(center.y - height / 2));
      }
      a.width = width;
      a.height = height;
    } else if (name === 'createCircle') {
      const radius = typeof a.radius === 'number' && a.radius > 0 ? a.radius : Math.max(1, Math.round(CANVAS_CONFIG.DEFAULT_CIRCLE_DIAMETER / 2));
      if (!explicit || typeof a.x !== 'number' || typeof a.y !== 'number') {
        a.x = Math.max(0, Math.round(center.x - radius));
        a.y = Math.max(0, Math.round(center.y - radius));
      }
      a.radius = radius;
    } else if (name === 'createText') {
      if (!explicit || typeof a.x !== 'number' || typeof a.y !== 'number') {
        a.x = Math.max(0, Math.round(center.x));
        a.y = Math.max(0, Math.round(center.y));
      }
      if (typeof a.fontSize !== 'number' || a.fontSize <= 0) a.fontSize = 16;
    }
    return a;
  };

  // Map tool names to implementations (direct correspondence)
  const toolMap: Record<string, (args: any) => Promise<any>> = {
    createRectangle: async (a) => {
      const aa = await withCreateDefaults('createRectangle', a);
      // Parse rotation from user text when present (e.g., "rotated 30 degrees")
      try {
        const lower = (userMessage || '').toLowerCase();
        const m = lower.match(/rotat(?:e|ed)\s*(-?\d+)\s*degree/);
        if (m && typeof aa.rotation !== 'number') aa.rotation = Number(m[1]);
      } catch {}
      return await aiCreateRectangle(aa.x, aa.y, aa.width, aa.height, aa.fill, canvasId, aa.rotation);
    },
    createCircle: async (a) => {
      const aa = await withCreateDefaults('createCircle', a);
      return await aiCreateCircle(aa.x, aa.y, aa.radius, aa.fill, canvasId);
    },
    createText: async (a) => {
      const aa = await withCreateDefaults('createText', a);
      const text = typeof aa.text === 'string' && aa.text.trim() ? aa.text : (typeof a?.content === 'string' ? a.content : (typeof a?.label === 'string' ? a.label : 'Text'));
      return await aiCreateText(text, aa.x, aa.y, aa.fontSize, aa.fill, canvasId);
    },
    createEllipse: async (a) => {
      const aa = await withCreateDefaults('createRectangle', a);
      // createEllipse uses width/height; default if missing similar to rectangle
      if (typeof aa.width !== 'number' || aa.width <= 0) aa.width = CANVAS_CONFIG.DEFAULT_RECTANGLE_WIDTH;
      if (typeof aa.height !== 'number' || aa.height <= 0) aa.height = CANVAS_CONFIG.DEFAULT_RECTANGLE_HEIGHT;
      return await aiCreateEllipse(aa.x, aa.y, aa.width, aa.height, aa.fill, canvasId);
    },
    moveObject: async (a) => await aiMoveObject(a.objectId, a.x, a.y, canvasId),
    resizeObject: async (a) => await aiResizeObject(a.objectId, a.width, a.height, canvasId),
    resizeCircle: async (a) => await aiResizeCircle(a.objectId, a.radius, canvasId),
    resizeText: async (a) => await aiResizeText(a.objectId, a.fontSize, canvasId),
    rotateObject: async (a) => await aiRotateObject(a.objectId, a.degrees, canvasId),
    deleteObject: async (a) => await aiDeleteObject(a.objectId, canvasId),
    arrangeHorizontal: async (a) => await aiArrangeHorizontal(a.objectIds, a.spacing, canvasId),
    arrangeVertical: async (a) => await aiArrangeVertical(a.objectIds, a.spacing, canvasId),
    arrangeGrid: async (a) => await aiArrangeGrid(a.objectIds, a.cols, a.spacing, canvasId),
    distributeEvenly: async (a) => await aiDistributeEvenly(a.objectIds, a.axis, canvasId),
    getCanvasState: async (_a) => await aiGetCanvasState(canvasId),
    getObjectsByDescription: async (a) => await aiGetObjectsByDescription(a.description, canvasId),
    getViewportCenter: async (_a) => await aiGetViewportCenter(),
    undoLastCommand: async (_a) => await undoLastCommand(canvasId),
    undoLastNCommands: async (a) => await undoLastNCommands(canvasId, a.n),
    getCommandHistory: async (a) => await aiGetCommandHistory(canvasId, a.n ?? 20),
  };

  // If there are tool calls, execute them and send results back
  if (Array.isArray(firstMsg.tool_calls) && firstMsg.tool_calls.length > 0) {
    const toolResults: any[] = [];
    for (const call of firstMsg.tool_calls) {
      try {
        const name = call?.function?.name as string;
        const rawArgs = call?.function?.arguments || '{}';
        const args = JSON.parse(rawArgs);
        const fn = toolMap[name];
        if (!fn) {
          errors.push(`Unknown function: ${name}`);
          toolResults.push({ tool_call_id: call.id, role: 'tool', name, content: JSON.stringify({ success: false, error: 'Unknown function' }) });
          continue;
        }
        const result = await fn(args);
        if (result && typeof result.commandId === 'string') commandIds.push(result.commandId);
        if (result && result.success === false && result.error) errors.push(result.error);
        // Collect created object ids for post-arrangement when applicable
        if (result && typeof result.objectId === 'string') createdIds.push(result.objectId);
        toolResults.push({ tool_call_id: call.id, role: 'tool', name, content: JSON.stringify(result ?? {}) });
      } catch (e: any) {
        errors.push(e?.message || 'Tool execution failed');
        toolResults.push({ tool_call_id: call.id, role: 'tool', name: call?.function?.name, content: JSON.stringify({ success: false, error: e?.message || 'Tool execution failed' }) });
      }
    }

    // If multiple objects were created, arrange them according to hints or sensible defaults
    if (createdIds.length > 1) {
      const lower = (userMessage || '').toLowerCase();
      const isVertical = /\b(vertical|column)\b/.test(lower);
      const isHorizontal = /\b(horizontal|row|in a row)\b/.test(lower);
      const isLoginForm = /\b(login form|form)\b/.test(lower);
      const isNavBar = /\b(navigation bar|nav bar|navbar)\b/.test(lower);
      const isCard = /\b(card layout|card)\b/.test(lower);
      // Extract spacing like "100px", "100 px", or "100 apart"; complex defaults to 24px
      const m = lower.match(/(\d{1,4})\s*(px|pixels)?\s*(apart|spacing)?/);
      const defaultSpacing = (isLoginForm || isNavBar || isCard) ? 24 : 16;
      const spacing = m ? Math.max(1, Math.min(1000, Number(m[1]) || defaultSpacing)) : defaultSpacing;
      try {
        if (isVertical) {
          await aiArrangeVertical(createdIds, spacing, canvasId);
        } else if (isHorizontal) {
          await aiArrangeHorizontal(createdIds, spacing, canvasId);
        } else if (isLoginForm || isCard) {
          // Default vertical stack for forms/cards when no explicit hint given
          await aiArrangeVertical(createdIds, spacing, canvasId);
        } else if (isNavBar) {
          // Default horizontal for nav bars
          await aiArrangeHorizontal(createdIds, spacing, canvasId);
        }
      } catch {}
      // Log an aggregated command so undo can delete the whole set
      try {
        await logAICommand({ canvasId, timestamp: Date.now(), commandType: 'batchCreate', parameters: { source: 'toolCalls', userMessage }, objectsCreated: createdIds, status: 'success' });
      } catch {}
    } else {
      // Fallback synthesis for common complex prompts when tool-calling produced no creations
      const lower = (userMessage || '').toLowerCase();
      const spacingMatch = lower.match(/(\d{1,4})\s*(px|pixels)?\s*(apart|spacing)?/);
      const spacing = spacingMatch ? Math.max(1, Math.min(1000, Number(spacingMatch[1]) || 16)) : 24;
      const isNavBar = /\b(navigation bar|nav bar|navbar)\b/.test(lower);
      const isLoginForm = /\b(login form|form)\b/.test(lower);
      const isCard = /\b(card layout|card)\b/.test(lower);
      const center = aiGetViewportCenter();

      if (isNavBar) {
        // Variable item counts like "with 6 items" or "with ten items"
        const countMatch = lower.match(/with\s+(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)\s+(item|items)/);
        const wordToNum: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
        const raw = countMatch ? countMatch[1] : '';
        const parsed = raw && isNaN(Number(raw)) ? (wordToNum[raw] || 4) : Number(raw || 4);
        const count = Math.max(1, Math.min(10, parsed || 4));
        const labels = Array.from({ length: count }, (_, i) => `Item ${i + 1}`);
        const ids: string[] = [];
        for (const label of labels) {
          const res = await aiCreateText(label, Math.max(0, Math.round(center.x)), Math.max(0, Math.round(center.y)), 16, '#000', canvasId);
          if (res?.objectId) ids.push(res.objectId);
        }
        if (ids.length > 0) {
          try { await aiArrangeHorizontal(ids, spacing, canvasId); } catch {}
          try { const id = await logAICommand({ canvasId, timestamp: Date.now(), commandType: 'batchCreate', parameters: { source: 'navbarFallback', count }, objectsCreated: ids, status: 'success' }); syntheticCommandIds.push(id); } catch {}
          syntheticReply = `Created a navigation bar with ${count} items.`;
        }
      } else if (isLoginForm) {
        // Minimal login form: username field (rect), password field (rect), submit text
        const ids: string[] = [];
        const w = CANVAS_CONFIG.DEFAULT_RECTANGLE_WIDTH;
        const h = CANVAS_CONFIG.DEFAULT_RECTANGLE_HEIGHT;
        const r1 = await aiCreateRectangle(Math.max(0, Math.round(center.x - w / 2)), Math.max(0, Math.round(center.y - h / 2)), w, h, 'white', canvasId);
        if (r1?.objectId) ids.push(r1.objectId);
        const r2 = await aiCreateRectangle(Math.max(0, Math.round(center.x - w / 2)), Math.max(0, Math.round(center.y - h / 2)), w, h, 'white', canvasId);
        if (r2?.objectId) ids.push(r2.objectId);
        const t = await aiCreateText('Submit', Math.max(0, Math.round(center.x)), Math.max(0, Math.round(center.y)), 16, '#000', canvasId);
        if (t?.objectId) ids.push(t.objectId);
        if (ids.length > 1) {
          try { await aiArrangeVertical(ids, spacing, canvasId); } catch {}
          try { const id = await logAICommand({ canvasId, timestamp: Date.now(), commandType: 'batchCreate', parameters: { source: 'loginFormFallback' }, objectsCreated: ids, status: 'success' }); syntheticCommandIds.push(id); } catch {}
          syntheticReply = 'Created a login form.';
        }
      } else if (isCard) {
        // Card layout: title text, image placeholder rectangle, description text
        const ids: string[] = [];
        const title = await aiCreateText('Title', Math.max(0, Math.round(center.x)), Math.max(0, Math.round(center.y)), 18, '#000', canvasId);
        if (title?.objectId) ids.push(title.objectId);
        const w = CANVAS_CONFIG.DEFAULT_RECTANGLE_WIDTH;
        const h = CANVAS_CONFIG.DEFAULT_RECTANGLE_HEIGHT;
        const img = await aiCreateRectangle(Math.max(0, Math.round(center.x - w / 2)), Math.max(0, Math.round(center.y - h / 2)), w, h, '#ddd', canvasId);
        if (img?.objectId) ids.push(img.objectId);
        const desc = await aiCreateText('Description', Math.max(0, Math.round(center.x)), Math.max(0, Math.round(center.y)), 14, '#000', canvasId);
        if (desc?.objectId) ids.push(desc.objectId);
        if (ids.length > 1) {
          try { await aiArrangeVertical(ids, spacing, canvasId); } catch {}
          try { const id = await logAICommand({ canvasId, timestamp: Date.now(), commandType: 'batchCreate', parameters: { source: 'cardLayoutFallback' }, objectsCreated: ids, status: 'success' }); syntheticCommandIds.push(id); } catch {}
          syntheticReply = 'Created a card layout.';
        }
      }
    }

    // Ask the model to produce a final concise acknowledgement using tool results
    const followupMessages: any[] = [
      ...messages,
      { role: 'assistant', content: null, tool_calls: firstMsg.tool_calls },
      ...toolResults,
    ];
    if (syntheticCommandIds.length > 0) {
      return { content: syntheticReply || 'Done.', commandIds: syntheticCommandIds, errors };
    }
    const second = await fetch('/api/openai-proxy', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'gpt-4-turbo', messages: followupMessages }),
    });
    if (!second.ok) {
      return { content: (errors.length ? `Some operations failed: ${errors.join(' • ')}` : 'Done.'), commandIds, errors };
    }
    const secondData = await second.json();
    const finalMsg = secondData?.choices?.[0]?.message?.content || '';
    return { content: String(finalMsg || '').trim(), commandIds: [...commandIds, ...syntheticCommandIds], errors };
  }

  // No tools — return assistant content
  const content = String(firstMsg?.content || '').trim();
  return { content: content || 'Done.' };
}



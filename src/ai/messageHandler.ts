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
  aiGetObjectsBySelector,
} from './aiTools';
import * as Selectors from './selectors';
import { undoLastCommand, undoLastNCommands } from './history';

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
      'You are a helpful AI assistant that can manipulate a collaborative design canvas. When users ask you to create or modify objects, use the provided tool functions.\n\nKey behaviors:\n- If creating multiple objects without explicit positions, do NOT place them coincident. Create them with reasonable defaults and then arrange them using the layout tools.\n- When a count is specified (e.g., "make 3 rectangles" or a number word), emit that many create tool calls (one per object).\n- Default multi-object layout: nearest-square grid centered on the current viewport (use getViewportCenter + arrangeGrid).\n- If the user requests a horizontal/vertical line with spacing (e.g., "in a horizontal line with 30px spacing"), create the objects, call arrangeHorizontal/arrangeVertical with that spacing, and center the resulting line on the viewport.\n- For centering a set after arrangement, compute the group bounding box and shift all included objects so the group center aligns with the viewport center.\n- Rotation is absolute (e.g., "rotate to 90 degrees"); do not perform relative rotations.\n- Prefer tool calls over text-only replies whenever a canvas change is implied.\n- Be concise in your final acknowledgement.',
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
      let aa = await withCreateDefaults('createText', a);
      const textRaw = typeof a?.text === 'string' ? a.text : (typeof a?.content === 'string' ? a.content : (typeof a?.label === 'string' ? a.label : 'Text'));
      const text = String(textRaw || 'Text');
      // Center like other shapes: if x/y not explicitly provided, center using approximate bounds
      try {
        const explicit = mentionsExplicitPosition(userMessage);
        if (!explicit || typeof aa.x !== 'number' || typeof aa.y !== 'number') {
          const { aiGetViewportCenter } = await import('./aiTools');
          const center = aiGetViewportCenter();
          const fontSize = typeof aa.fontSize === 'number' && aa.fontSize > 0 ? aa.fontSize : 16;
          const approxW = Math.min(CANVAS_CONFIG.DEFAULT_TEXT_MAX_WIDTH, Math.max(1, Math.round(text.length * fontSize * 0.6)));
          const approxH = Math.max(1, Math.round(fontSize * 1.2));
          aa.x = Math.max(0, Math.round(center.x - approxW / 2));
          aa.y = Math.max(0, Math.round(center.y - approxH / 2));
          if (typeof aa.fontSize !== 'number' || aa.fontSize <= 0) aa.fontSize = fontSize;
        }
      } catch {}
      return await aiCreateText(text, aa.x, aa.y, aa.fontSize, aa.fill, canvasId);
    },
    createEllipse: async (a) => {
      const aa = await withCreateDefaults('createRectangle', a);
      // createEllipse uses width/height; default if missing similar to rectangle
      if (typeof aa.width !== 'number' || aa.width <= 0) aa.width = CANVAS_CONFIG.DEFAULT_RECTANGLE_WIDTH;
      if (typeof aa.height !== 'number' || aa.height <= 0) aa.height = CANVAS_CONFIG.DEFAULT_RECTANGLE_HEIGHT;
      return await aiCreateEllipse(aa.x, aa.y, aa.width, aa.height, aa.fill, canvasId);
    },
    moveObject: async (a) => {
      const state = await aiGetCanvasState(canvasId);
      const isKnownId = typeof a.objectId === 'string' && state.some(o => o.id === a.objectId);
      let targetId = a.objectId as string;
      if (!isKnownId) {
        if (a?.selector) {
          const ids = await aiGetObjectsBySelector(a.selector as Selectors.StructuredSelector, canvasId);
          if (ids.length > 0) targetId = ids[0];
        } else if (typeof a.objectId === 'string') {
          const matches = await aiGetObjectsByDescription(a.objectId, canvasId);
          if (matches.length > 0) targetId = matches[0];
        }
      }
      return await aiMoveObject(targetId, a.x, a.y, canvasId);
    },
    resizeObject: async (a) => {
      const state = await aiGetCanvasState(canvasId);
      const isKnownId = typeof a.objectId === 'string' && state.some(o => o.id === a.objectId);
      let targetId = a.objectId as string;
      if (!isKnownId) {
        if (a?.selector) {
          const ids = await aiGetObjectsBySelector(a.selector as Selectors.StructuredSelector, canvasId);
          if (ids.length > 0) targetId = ids[0];
        } else if (typeof a.objectId === 'string') {
          const matches = await aiGetObjectsByDescription(a.objectId, canvasId);
          if (matches.length > 0) targetId = matches[0];
        }
      }
      return await aiResizeObject(targetId, a.width, a.height, canvasId);
    },
    resizeCircle: async (a) => {
      const state = await aiGetCanvasState(canvasId);
      const isKnownId = typeof a.objectId === 'string' && state.some(o => o.id === a.objectId);
      let targetId = a.objectId as string;
      if (!isKnownId) {
        if (a?.selector) {
          const ids = await aiGetObjectsBySelector(a.selector as Selectors.StructuredSelector, canvasId);
          if (ids.length > 0) targetId = ids[0];
        } else if (typeof a.objectId === 'string') {
          const matches = await aiGetObjectsByDescription(a.objectId, canvasId);
          if (matches.length > 0) targetId = matches[0];
        }
      }
      return await aiResizeCircle(targetId, a.radius, canvasId);
    },
    resizeText: async (a) => {
      const state = await aiGetCanvasState(canvasId);
      const isKnownId = typeof a.objectId === 'string' && state.some(o => o.id === a.objectId);
      let targetId = a.objectId as string;
      if (!isKnownId) {
        if (a?.selector) {
          const ids = await aiGetObjectsBySelector(a.selector as Selectors.StructuredSelector, canvasId);
          if (ids.length > 0) targetId = ids[0];
        } else if (typeof a.objectId === 'string') {
          const matches = await aiGetObjectsByDescription(a.objectId, canvasId);
          if (matches.length > 0) targetId = matches[0];
        }
      }
      return await aiResizeText(targetId, a.fontSize, canvasId);
    },
    rotateObject: async (a) => {
      const state = await aiGetCanvasState(canvasId);
      const isKnownId = typeof a.objectId === 'string' && state.some(o => o.id === a.objectId);
      let targetId = a.objectId as string;
      if (!isKnownId) {
        if (a?.selector) {
          const ids = await aiGetObjectsBySelector(a.selector as Selectors.StructuredSelector, canvasId);
          if (ids.length > 0) targetId = ids[0];
        } else if (typeof a.objectId === 'string') {
          const matches = await aiGetObjectsByDescription(a.objectId, canvasId);
          if (matches.length > 0) targetId = matches[0];
        }
      }
      return await aiRotateObject(targetId, a.degrees, canvasId);
    },
    deleteObject: async (a) => {
      const state = await aiGetCanvasState(canvasId);
      const isKnownId = typeof a.objectId === 'string' && state.some(o => o.id === a.objectId);
      let targetId = a.objectId as string;
      if (!isKnownId) {
        if (a?.selector) {
          const ids = await aiGetObjectsBySelector(a.selector as Selectors.StructuredSelector, canvasId);
          if (ids.length > 0) targetId = ids[0];
        } else if (typeof a.objectId === 'string') {
          const matches = await aiGetObjectsByDescription(a.objectId, canvasId);
          if (matches.length > 0) targetId = matches[0];
        }
      }
      return await aiDeleteObject(targetId, canvasId);
    },
    arrangeHorizontal: async (a) => await aiArrangeHorizontal(a.objectIds, a.spacing, canvasId),
    arrangeVertical: async (a) => await aiArrangeVertical(a.objectIds, a.spacing, canvasId),
    arrangeGrid: async (a) => await aiArrangeGrid(a.objectIds, a.cols, a.spacing, canvasId),
    distributeEvenly: async (a) => await aiDistributeEvenly(a.objectIds, a.axis, canvasId),
    getCanvasState: async (_a) => await aiGetCanvasState(canvasId),
    getObjectsByDescription: async (a) => await aiGetObjectsByDescription(a.description, canvasId),
    getViewportCenter: async (_a) => await aiGetViewportCenter(),
    getObjectsBySelector: async (a) => await aiGetObjectsBySelector(a.selector as Selectors.StructuredSelector, canvasId),
    undoLastCommand: async (_a) => await undoLastCommand(canvasId),
    undoLastNCommands: async (a) => await undoLastNCommands(canvasId, a.n),
    getCommandHistory: async (a) => await aiGetCommandHistory(canvasId, a.n ?? 20),
  };

  // Pattern-based synthetics for common UI patterns
  const lowerInput = (userMessage || '').toLowerCase();
  const isLoginForm = /\blogin\s+form\b/.test(lowerInput) || /\blogin\b/.test(lowerInput) && /\bform\b/.test(lowerInput);
  const isNavBar = /\b(nav\s*bar|navbar|navigation\s+bar)\b/.test(lowerInput);
  const spacingMatch = lowerInput.match(/(\d{1,4})\s*(px|pixels)\s*(apart|spacing)?/);
  const requestedSpacing = spacingMatch ? Math.max(1, Math.min(1000, Number(spacingMatch[1]) || 24)) : 24;
  const numItemsMatch = lowerInput.match(/(with\s+)?(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)\s+(item|items|links|labels)/);
  const numberWords: Record<string, number> = { one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10 };
  const requestedCount = numItemsMatch ? (isNaN(Number(numItemsMatch[2])) ? (numberWords[numItemsMatch[2]] || 4) : Number(numItemsMatch[2])) : 4;

  if (isLoginForm || isNavBar) {
    try {
      const { aiGetViewportCenter, aiCreateRectangle, aiCreateText, aiArrangeVertical, aiArrangeHorizontal } = await import('./aiTools');
      const center = aiGetViewportCenter();
      if (isLoginForm) {
        // Create a simple login card: container + title + username + password + button
        const cardWidth = 360; const cardHeight = 240;
        const cardX = Math.max(0, Math.round(center.x - cardWidth / 2));
        const cardY = Math.max(0, Math.round(center.y - cardHeight / 2));
        await aiCreateRectangle(cardX, cardY, cardWidth, cardHeight, '#ffffff', canvasId, 0);
        const ids: string[] = [];
        const title = await aiCreateText('Login', cardX + 24, cardY + 24, 18, '#000', canvasId);
        if (title.objectId) ids.push(title.objectId);
        const userLabelY = cardY + 64;
        const userLabel = await aiCreateText('Email', cardX + 24, userLabelY, 14, '#333', canvasId);
        if (userLabel.objectId) ids.push(userLabel.objectId);
        const passLabelY = cardY + 104;
        const passLabel = await aiCreateText('Password', cardX + 24, passLabelY, 14, '#333', canvasId);
        if (passLabel.objectId) ids.push(passLabel.objectId);
        const btn = await aiCreateText('Sign in', cardX + 24, cardY + 152, 16, '#000', canvasId);
        if (btn.objectId) ids.push(btn.objectId);
        // Add colored rectangles representing input fields to the right of the labels
        try {
          const inputX = cardX + 120;
          const inputW = Math.max(80, cardWidth - (inputX - cardX) - 24);
          const inputH = 28;
          await aiCreateRectangle(inputX, Math.max(0, Math.round(userLabelY - 8)), inputW, inputH, '#e0f2fe', canvasId, 0);
          await aiCreateRectangle(inputX, Math.max(0, Math.round(passLabelY - 8)), inputW, inputH, '#fee2e2', canvasId, 0);
        } catch {}
        if (ids.length > 1) { try { await aiArrangeVertical(ids, 16, canvasId); } catch {}
        }
        return { content: 'Created a login form.', commandIds, errors };
      } else if (isNavBar) {
        // Create a horizontal navbar: background bar + N items arranged horizontally
        const count = Math.max(1, Math.min(10, requestedCount || 4));
        const itemSpacing = requestedSpacing;
        const itemFont = 16;
        const padding = 24;
        const approxItemWidth = Math.max(48, Math.round(itemFont * 0.6 * 6)); // ~6 chars default label
        const totalItemsWidth = count * approxItemWidth + (count - 1) * itemSpacing;
        let barWidth = totalItemsWidth + padding * 2;
        const barHeight = 48;
        const barX = Math.max(0, Math.round(center.x - barWidth / 2));
        const barY = Math.max(0, Math.round(center.y - barHeight / 2));
        const bar = await aiCreateRectangle(barX, barY, barWidth, barHeight, '#ffffff', canvasId, 0);
        const ids: string[] = [];
        for (let i = 0; i < count; i++) {
          const label = `Item ${i + 1}`;
          const tx = Math.max(0, Math.round(barX + padding));
          const ty = Math.max(0, Math.round(barY + barHeight / 2));
          const t = await aiCreateText(label, tx, ty, itemFont, '#000', canvasId);
          if (t.objectId) ids.push(t.objectId);
        }
        if (ids.length > 1) {
          try { await aiArrangeHorizontal(ids, itemSpacing, canvasId); } catch {}
        }
        // Refine bar width to snugly fit items + padding based on actual text widths
        try {
          const state = await aiGetCanvasState(canvasId);
          const items = state.filter(o => ids.includes(o.id)) as any[];
          if (items.length > 0) {
            const maxRight = Math.max(...items.map(o => o.x + (o.width || 0)));
            const required = Math.round((maxRight - barX) + padding);
            if (bar?.objectId && required > 0 && required !== barWidth) {
              barWidth = required;
              await aiResizeObject(bar.objectId, barWidth, barHeight, canvasId);
            }
          }
        } catch {}
        return { content: `Created a navbar with ${count} items.`, commandIds, errors };
      }
    } catch (e) {
      // Fall through to normal tool-calling if anything fails
    }
  }

  // If there are tool calls, execute them and send results back
  if (Array.isArray(firstMsg.tool_calls) && firstMsg.tool_calls.length > 0) {
    const toolResults: any[] = [];
    const createdThisTurn: string[] = [];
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
        if (result && typeof result.objectId === 'string') createdThisTurn.push(result.objectId);
        toolResults.push({ tool_call_id: call.id, role: 'tool', name, content: JSON.stringify(result ?? {}) });
      } catch (e: any) {
        errors.push(e?.message || 'Tool execution failed');
        toolResults.push({ tool_call_id: call.id, role: 'tool', name: call?.function?.name, content: JSON.stringify({ success: false, error: e?.message || 'Tool execution failed' }) });
      }
    }
    // If multiple objects were created, arrange them by default.
    try {
        if (createdThisTurn.length > 1) {
        const lower = (userMessage || '').toLowerCase();
        const m = lower.match(/(\d{1,4})\s*(px|pixels)\s*(apart|spacing)?/);
        const spacing = m ? Math.max(1, Math.min(1000, Number(m[1]) || 24)) : 24;
        if (/\b(horizontal|in a horizontal line)\b/.test(lower)) {
          await aiArrangeHorizontal(createdThisTurn, spacing, canvasId);
        } else if (/\b(vertical|in a vertical line)\b/.test(lower)) {
          await aiArrangeVertical(createdThisTurn, spacing, canvasId);
        } else {
          const cols = Math.max(1, Math.round(Math.sqrt(createdThisTurn.length)));
          await aiArrangeGrid(createdThisTurn, cols, spacing, canvasId);
        }
        // Center group on viewport after arrangement
        try {
          const state = await aiGetCanvasState(canvasId);
          const group = state.filter(o => createdThisTurn.includes(o.id));
          if (group.length > 0) {
            const minX = Math.min(...group.map(o => o.x));
            const minY = Math.min(...group.map(o => o.y));
            const maxX = Math.max(...group.map(o => o.x + (o as any).width));
            const maxY = Math.max(...group.map(o => o.y + (o as any).height));
            const gx = (minX + maxX) / 2;
            const gy = (minY + maxY) / 2;
              // If user specified an explicit anchor like "at x,y", center to that; else viewport center
              const anchor = (() => {
                const pos = lower.match(/\bat\s*(\d{1,4})\s*,\s*(\d{1,4})/);
                if (pos) return { x: Number(pos[1]), y: Number(pos[2]) };
                return aiGetViewportCenter();
              })();
              const dx = Math.round(anchor.x - gx);
              const dy = Math.round(anchor.y - gy);
            if (dx !== 0 || dy !== 0) {
              for (const o of group) {
                await aiMoveObject(o.id, Math.max(0, o.x + dx), Math.max(0, o.y + dy), canvasId);
              }
            }
          }
        } catch {}
      }
    } catch (_e) {
      // Best-effort arrangement/centering; ignore failures to avoid blocking main flow
    }

    // Ask the model to produce a final concise acknowledgement using tool results
    const followupMessages: any[] = [
      ...messages,
      { role: 'assistant', content: null, tool_calls: firstMsg.tool_calls },
      ...toolResults,
    ];
    if (syntheticCommandIds.length > 0) {
      return { content: 'Done.', commandIds: syntheticCommandIds, errors };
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

  // Safety net: If the model did NOT emit tool calls but the user asked to create multiple shapes,
  // synthesize creates with reasonable defaults, then arrange and center as a grid.
  try {
    const lower = (userMessage || '').toLowerCase();
    const countWordMap: Record<string, number> = { one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,eleven:11,twelve:12 };
    const countMatch = lower.match(/\b(make|create|add)\s+(\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b/);
    const shapeMatch = lower.match(/\b(rectangle|rectangles|square|squares|circle|circles)\b/);
    if (countMatch && shapeMatch) {
      const raw = countMatch[2];
      const n = isNaN(Number(raw)) ? (countWordMap[raw] || 0) : Number(raw);
      const count = Math.max(1, Math.min(50, n || 0));
      if (count > 1) {
        const center = aiGetViewportCenter();
        const size = 50;
        const colorMatch = lower.match(/\b(red|blue|green|purple|black|white|orange|pink|yellow|cyan|teal|grey|gray|magenta|lime|brown)\b/);
        const fill = colorMatch ? colorMatch[1] : '#888';
        const created: string[] = [];
        if (/circle|circles/.test(shapeMatch[0])) {
          const radius = Math.round(size / 2);
          for (let i = 0; i < count; i++) {
            const res = await aiCreateCircle(center.x - radius, center.y - radius, radius, fill, canvasId);
            if (res?.objectId) created.push(res.objectId);
          }
        } else {
          const width = size, height = /square|squares/.test(shapeMatch[0]) ? size : 50;
          for (let i = 0; i < count; i++) {
            const res = await aiCreateRectangle(center.x - Math.round(width/2), center.y - Math.round(height/2), width, height, fill, canvasId, 0);
            if (res?.objectId) created.push(res.objectId);
          }
        }
        if (created.length > 1) {
          const cols = Math.max(1, Math.round(Math.sqrt(created.length)));
          await aiArrangeGrid(created, cols, 24, canvasId);
          // Center the group
          try {
            const state = await aiGetCanvasState(canvasId);
            const group = state.filter(o => created.includes(o.id));
            if (group.length > 0) {
              const minX = Math.min(...group.map(o => o.x));
              const minY = Math.min(...group.map(o => o.y));
              const maxX = Math.max(...group.map(o => o.x + (o as any).width));
              const maxY = Math.max(...group.map(o => o.y + (o as any).height));
              const gx = (minX + maxX) / 2;
              const gy = (minY + maxY) / 2;
              const dx = Math.round(center.x - gx);
              const dy = Math.round(center.y - gy);
              if (dx !== 0 || dy !== 0) {
                for (const o of group) {
                  await aiMoveObject(o.id, Math.max(0, o.x + dx), Math.max(0, o.y + dy), canvasId);
                }
              }
            }
          } catch {}
        }
        // Provide a concise ack
        return { content: `Created ${count} ${shapeMatch[0].replace(/s$/, '')}${count>1?'s':''}.`, commandIds, errors };
      }
    }
  } catch {}

  // No tools — return assistant content
  const content = String(firstMsg?.content || '').trim();
  return { content: content || 'Done.' };
}



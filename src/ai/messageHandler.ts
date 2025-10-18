import { chatComplete } from './openaiClient';
import { toolSchemas } from './toolSchemas';
import {
  aiCreateRectangle,
  aiCreateCircle,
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
      'You are a helpful AI assistant that can manipulate a collaborative design canvas. When users ask you to create or modify objects, use the provided tool functions. You can also converse concisely.',
  } as const;

  const messages: any[] = [system, ...conversationHistory, { role: 'user', content: userMessage }];

  // Call the proxy with function-calling enabled
  const first = await fetch('/api/openai-proxy', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'gpt-4o-mini', messages, tools: toolSchemas, tool_choice: 'auto' }),
  });
  if (!first.ok) {
    return { content: `Agent unavailable: ${first.status}` };
  }
  const firstData = await first.json();
  const firstMsg = firstData?.choices?.[0]?.message || {};

  const commandIds: string[] = [];
  const errors: string[] = [];

  // Map tool names to implementations (direct correspondence)
  const toolMap: Record<string, (args: any) => Promise<any>> = {
    createRectangle: async (a) => await aiCreateRectangle(a.x, a.y, a.width, a.height, a.fill, canvasId, a.rotation),
    createCircle: async (a) => await aiCreateCircle(a.x, a.y, a.radius, a.fill, canvasId),
    createText: async (a) => await aiCreateText(a.text, a.x, a.y, a.fontSize, a.fill, canvasId),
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
        toolResults.push({ tool_call_id: call.id, role: 'tool', name, content: JSON.stringify(result ?? {}) });
      } catch (e: any) {
        errors.push(e?.message || 'Tool execution failed');
        toolResults.push({ tool_call_id: call.id, role: 'tool', name: call?.function?.name, content: JSON.stringify({ success: false, error: e?.message || 'Tool execution failed' }) });
      }
    }

    // Ask the model to produce a final concise acknowledgement using tool results
    const followupMessages: any[] = [
      ...messages,
      { role: 'assistant', content: null, tool_calls: firstMsg.tool_calls },
      ...toolResults,
    ];
    const second = await fetch('/api/openai-proxy', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'gpt-4o-mini', messages: followupMessages }),
    });
    if (!second.ok) {
      return { content: (errors.length ? `Some operations failed: ${errors.join(' • ')}` : 'Done.'), commandIds, errors };
    }
    const secondData = await second.json();
    const finalMsg = secondData?.choices?.[0]?.message?.content || '';
    return { content: String(finalMsg || '').trim(), commandIds, errors };
  }

  // No tools — return assistant content
  const content = String(firstMsg?.content || '').trim();
  return { content: content || 'Done.' };
}



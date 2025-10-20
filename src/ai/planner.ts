import { chatComplete } from './openaiClient';

export type PlannedAction = {
  tool: string; // one of known tool names
  args: Record<string, any>;
};

export type PlanResult =
  | { status: 'ok'; steps: PlannedAction[] }
  | { status: 'too_many'; steps: PlannedAction[]; count: number; message: string }
  | { status: 'clarify'; message: string }
  | { status: 'invalid'; message: string };

const TOOLS_LIST = [
  'createRectangle', 'createCircle', 'createEllipse', 'createText',
  'moveObject', 'resizeObject', 'resizeCircle', 'resizeText', 'rotateObject', 'deleteObject',
  'arrangeHorizontal', 'arrangeVertical', 'arrangeGrid', 'distributeEvenly'
];

export async function planActionsSinglePass(userMessage: string, context: { maxSteps?: number; requireExplicitCoords?: boolean } = {}): Promise<PlanResult> {
  const maxSteps = typeof context.maxSteps === 'number' && context.maxSteps > 0 ? context.maxSteps : 20;
  const requireExplicit = context.requireExplicitCoords !== false; // default true

  const schema = [
    'Return ONLY JSON with this schema (no prose, no markdown):',
    '{ "steps": [ { "tool": string, "args": object } ] }',
    `Allowed tools: ${TOOLS_LIST.join(', ')}`,
    'Rules:',
    '- If request is ambiguous or missing required args (e.g., coordinates when required), do not guess. Return { "clarify": string } instead of steps.',
    `- Cap the plan at ${maxSteps} actions. If the full plan would exceed this, return { "too_many": true, "count": <totalNeeded>, "steps": <first ${maxSteps} steps> }`,
    requireExplicit ? '- Require explicit coordinates for placement (x,y or radius). Do NOT infer from viewport.' : '- You may infer placement from provided viewport context.',
    '- All numeric args must be finite and within reasonable bounds; do not emit negative sizes.',
  ].join('\n');

  const prompt = [
    'You are a planner for a collaborative canvas app. Convert the user request into a bounded list of concrete tool actions.',
    schema,
    'User:',
    userMessage
  ].join('\n\n');

  const raw = await chatComplete(prompt);
  const text = (raw || '').trim().replace(/^```[\s\S]*?\n/, '').replace(/```$/, '');
  try {
    const parsed = JSON.parse(text);
    // Clarify path
    if (parsed && typeof parsed.clarify === 'string' && parsed.clarify.trim()) {
      return { status: 'clarify', message: String(parsed.clarify) };
    }
    if (parsed && parsed.too_many) {
      const steps = Array.isArray(parsed.steps) ? parsed.steps as PlannedAction[] : [];
      const count = Number(parsed.count || (steps.length + 1));
      return { status: 'too_many', steps, count, message: 'Plan exceeds maximum allowed actions.' };
    }
    const steps = Array.isArray(parsed?.steps) ? (parsed.steps as any[]).filter(Boolean).map((s) => ({ tool: String(s.tool || ''), args: s.args || {} })) : [];
    if (steps.length === 0) {
      return { status: 'clarify', message: 'Please clarify your request.' };
    }
    // Enforce local cap even if the model did not set too_many
    if (steps.length > maxSteps) {
      return { status: 'too_many', steps: steps.slice(0, maxSteps), count: steps.length, message: `Plan has ${steps.length} steps; limit is ${maxSteps}.` };
    }
    // Basic validation of tool names
    const invalid = steps.find(s => !TOOLS_LIST.includes(s.tool));
    if (invalid) {
      return { status: 'invalid', message: `Unknown tool: ${invalid.tool}` };
    }
    return { status: 'ok', steps };
  } catch (e: any) {
    return { status: 'invalid', message: 'Planner returned invalid JSON.' };
  }
}

export async function classifyYesNo(message: string): Promise<'yes' | 'no'> {
  const prompt = [
    'Decide if the user reply confirms execution: respond only with "yes" or "no".',
    'Interpret "yes", "yeah", "go ahead", "proceed", "do it" as yes; anything else as no.',
    'Reply: yes | no',
    'User:',
    message
  ].join('\n');
  const raw = await chatComplete(prompt);
  const t = (raw || '').toLowerCase();
  return t.includes('yes') ? 'yes' : 'no';
}



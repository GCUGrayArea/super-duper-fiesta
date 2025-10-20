import { collection, getDocs, limit, orderBy, query } from 'firebase/firestore';
import { db } from '../firebase/config';

export type AIMessage = { role: 'user' | 'assistant'; content: string };

function isAIRelevant(text: string, isAI: boolean): boolean {
  if (isAI) return true;
  const t = (text || '').toLowerCase();
  // Heuristic keywords indicating canvas commands
  return /\b(create|make|add|move|resize|rotate|delete|arrange|distribute|grid|row|column|undo|form|navigation bar|navbar|card)\b/.test(t)
    || /x\s*\d+\s*,\s*y\s*\d+/.test(t)
    || /width\s*\d+/.test(t)
    || /height\s*\d+/.test(t)
    || /radius\s*\d+/.test(t)
    || /degree|degrees/.test(t);
}

// Load up to 25 AI-relevant messages from chats as persisted context
export async function loadPersistedContext(canvasId: string, maxMessages: number = 25): Promise<AIMessage[]> {
  try {
    const chatRef = collection(db, `chats/${canvasId}/messages`);
    // Pull latest 100 to have room for filtering down to 25
    const q = query(chatRef, orderBy('timestamp', 'desc'), limit(100));
    const snap = await getDocs(q);
    const items = snap.docs.map(d => d.data() as any);
    const filtered = items
      .filter(m => isAIRelevant(String(m.message || ''), !!m.isAI))
      .slice(0, maxMessages)
      .reverse(); // chronological order
    return filtered.map(m => ({ role: m.isAI ? 'assistant' : 'user', content: String(m.message || '') }));
  } catch {
    return [];
  }
}



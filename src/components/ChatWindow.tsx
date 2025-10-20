import { useEffect, useState, useRef } from 'react';
import { collection, addDoc, onSnapshot, orderBy, query, doc } from 'firebase/firestore';
import { db } from '../firebase/config';
import { enqueueCommand } from '../ai/queueProcessor';
import "@chatscope/chat-ui-kit-styles/dist/default/styles.min.css";
import {
  MainContainer,
  ChatContainer,
  MessageList,
  Message,
  MessageInput,
  TypingIndicator
} from "@chatscope/chat-ui-kit-react";
import { Card, CardHeader, CardContent } from '@mui/material';

interface ChatMessage {
  id: string;
  canvasId: string;
  userId: string;
  displayName: string;
  message: string;
  isAI: boolean;
  timestamp: number;
}

export function ChatWindow({ canvasId, userId, displayName, height }: { canvasId: string; userId: string; displayName: string; height?: number | string }) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isTyping, setIsTyping] = useState(false);
  const unsubRef = useRef<() => void>();

  useEffect(() => {
    const chatRef = collection(db, `chats/${canvasId}/messages`);
    const q = query(chatRef, orderBy('timestamp', 'asc'));
    unsubRef.current = onSnapshot(q, (snap) => {
      const items: ChatMessage[] = snap.docs.map(d => ({ id: d.id, ...(d.data() as any) }));
      setMessages(items);
    });
    // Subscribe to meta typing flag
    const metaRef = doc(db, `chats/${canvasId}/meta/typing`);
    const unsubMeta = onSnapshot(metaRef, (snap) => {
      const isTyping = !!(snap.data() as any)?.isTyping;
      setIsTyping(isTyping);
    });
    return () => { unsubRef.current?.(); unsubMeta(); };
  }, [canvasId]);

  const send = async (raw: string) => {
    // MessageInput may supply HTML; strip tags to get plain text
    const text = String(raw || '')
      .replace(/<[^>]+>/g, ' ') // remove tags
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/\s+/g, ' ')
      .trim();
    if (!text) return;
    const chatRef = collection(db, `chats/${canvasId}/messages`);
    await addDoc(chatRef, {
      canvasId,
      userId,
      displayName,
      message: text,
      isAI: false,
      timestamp: Date.now(),
    });
    // Also enqueue the message as a command for the AI agent (plain text only)
    try {
      await enqueueCommand(canvasId, userId, displayName, text);
    } catch (e) {
      // Best-effort; chat still records even if queue fails
      console.error('Failed to enqueue command:', e);
    }
    // Typing indicator is driven by meta; no manual timer here
  };

  return (
    <Card variant="outlined" sx={{ height: height ?? 360, display: 'flex', flexDirection: 'column' }}>
      <CardHeader title="Chat" sx={{ pb: 0.5 }} />
      <CardContent sx={{ pt: 1, flex: 1, display: 'flex', minHeight: 0 }}>
        <div style={{ position: 'relative', flex: 1, minHeight: 0 }}>
          <MainContainer>
            <ChatContainer>
              <MessageList typingIndicator={isTyping ? <TypingIndicator content="AI is typing…" /> : undefined}>
                {messages.map(m => (
                  <Message
                    key={m.id}
                    model={{
                      message: m.message,
                      direction: m.isAI ? 'incoming' : 'outgoing',
                      sender: m.displayName,
                      position: 'single'
                    }}
                  />
                ))}
              </MessageList>
              <MessageInput
                placeholder="Type a message (Enter to send, Shift+Enter for newline)"
                attachButton={false}
                onSend={send}
              />
            </ChatContainer>
          </MainContainer>
        </div>
      </CardContent>
    </Card>
  );
}



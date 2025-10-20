import { useEffect, useMemo, useState } from 'react';
import { collection, onSnapshot, orderBy, query, where } from 'firebase/firestore';
import { db } from '../firebase/config';
import { calculateUserColor } from '../utils/colorHash';
import { Card, CardHeader, CardContent, List, ListItem, ListItemAvatar, Avatar, ListItemText, Chip, Typography } from '@mui/material';

interface QueuedCommand {
  id: string;
  canvasId: string;
  userId: string;
  displayName: string;
  command: string;
  status: 'queued' | 'executing' | 'complete' | 'failed';
  timestamp: number;
  errorMessage?: string;
}

export function CommandQueue({ canvasId }: { canvasId: string }) {
  const [queue, setQueue] = useState<QueuedCommand[]>([]);

  useEffect(() => {
    const ref = collection(db, `commandQueue/${canvasId}/commands`);
    // Show queued, executing, and failed; keep oldest at the top since this list sits under the chat.
    // If the component is ever moved above the chat, reverse the order to put newest at the top.
    const q = query(ref, where('status', 'in', ['queued', 'executing', 'failed']), orderBy('timestamp', 'asc'));
    const unsub = onSnapshot(q, (snap) => {
      const items: QueuedCommand[] = snap.docs.map(d => ({ id: d.id, ...(d.data() as any) }));
      setQueue(items);
    });
    return unsub;
  }, [canvasId]);

  const rows = useMemo(() => queue, [queue]);

  function fromNow(ts: number): string {
    const diff = Date.now() - (Number(ts) || 0);
    const s = Math.max(0, Math.floor(diff / 1000));
    if (s < 60) return `${s}s ago`;
    const m = Math.floor(s / 60);
    if (m < 60) return `${m}m ago`;
    const h = Math.floor(m / 60);
    return `${h}h ago`;
  }

  return (
    <Card variant="outlined">
      <CardHeader title="AI Command Queue" sx={{ pb: 0.5 }} />
      <CardContent sx={{ pt: 1 }}>
        {rows.length === 0 ? (
          <Typography variant="body2" color="text.secondary">No pending commands</Typography>
        ) : (
          <List dense disablePadding>
            {rows.map(item => (
              <ListItem key={item.id} alignItems="flex-start" sx={{ px: 0, py: 0.75 }}>
                <ListItemAvatar>
                  <Avatar sx={{ width: 24, height: 24, bgcolor: calculateUserColor(item.displayName || item.userId || 'user') }} />
                </ListItemAvatar>
                <ListItemText
                  primaryTypographyProps={{ variant: 'body2', noWrap: true }}
                  secondaryTypographyProps={{ variant: 'caption' }}
                  primary={item.command}
                  secondary={item.status === 'failed' && item.errorMessage ? `Failed: ${item.errorMessage}` : item.displayName}
                />
                <Chip size="small" color={item.status === 'failed' ? 'error' : item.status === 'executing' ? 'warning' : 'default'} label={item.status} sx={{ ml: 1 }} />
                <Typography variant="caption" color="text.secondary" sx={{ ml: 1, whiteSpace: 'nowrap' }}>
                  {fromNow(item.timestamp)}
                </Typography>
              </ListItem>
            ))}
          </List>
        )}
      </CardContent>
    </Card>
  );
}




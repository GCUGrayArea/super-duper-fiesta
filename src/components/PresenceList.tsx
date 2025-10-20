import { useMemo } from 'react';
import { useAppSelector } from '../store/hooks';
import { selectOnlineUsersList, selectPresenceConnection, type UserPresence } from '../store/presenceSlice';
import type { RootState } from '../store';
import { calculateUserColor } from '../utils/colorHash';
import { Card, CardHeader, CardContent, List, ListItem, ListItemAvatar, Avatar, ListItemText, Chip, Typography } from '@mui/material';

interface PresenceListProps {
  title?: string;
}

export function PresenceList({ title = 'Online' }: PresenceListProps) {
  const users = useAppSelector((state: RootState) => selectOnlineUsersList(state as any)) as UserPresence[];
  const connected = useAppSelector((state: RootState) => selectPresenceConnection(state as any)) as boolean;
  const sorted = useMemo(() => users.slice().sort((a: UserPresence, b: UserPresence) => (a.displayName || '').localeCompare(b.displayName || '')), [users]);

  return (
    <Card variant="outlined" sx={{ height: '100%' }}>
      <CardHeader
        title={title}
        action={<Chip size="small" color={connected ? 'success' : 'default'} label={connected ? 'connected' : 'offline'} />}
        sx={{ pb: 0.5 }}
      />
      <CardContent sx={{ pt: 1 }}>
        {sorted.length === 0 ? (
          <Typography variant="body2" color="text.secondary">No users online</Typography>
        ) : (
          <List dense disablePadding>
            {sorted.map((u: UserPresence) => (
              <ListItem key={u.uid} disableGutters sx={{ px: 0, py: 0.5 }}>
                <ListItemAvatar>
                  <Avatar sx={{ width: 28, height: 28, bgcolor: u.color || calculateUserColor(u.email) }} />
                </ListItemAvatar>
                <ListItemText
                  primaryTypographyProps={{ noWrap: true, variant: 'body2' }}
                  secondaryTypographyProps={{ variant: 'caption' }}
                  primary={u.displayName || u.email || u.uid}
                  secondary={`last seen ${formatAgo(u.lastSeen)}`}
                />
              </ListItem>
            ))}
          </List>
        )}
      </CardContent>
    </Card>
  );
}

function formatAgo(ts?: number): string {
  if (!ts) return 'now';
  const diff = Date.now() - Number(ts);
  const s = Math.max(0, Math.floor(diff / 1000));
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  return `${h}h ago`;
}

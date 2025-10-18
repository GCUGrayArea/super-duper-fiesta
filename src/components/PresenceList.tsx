import { useMemo } from 'react';
import { useAppSelector } from '../store/hooks';
import { selectOnlineUsersList, selectPresenceConnection, type UserPresence } from '../store/presenceSlice';
import type { RootState } from '../store';
import { calculateUserColor } from '../utils/colorHash';

interface PresenceListProps {
  title?: string;
}

export function PresenceList({ title = 'Online' }: PresenceListProps) {
  const users = useAppSelector((state: RootState) => selectOnlineUsersList(state as any)) as UserPresence[];
  const connected = useAppSelector((state: RootState) => selectPresenceConnection(state as any)) as boolean;
  const sorted = useMemo(() => users.slice().sort((a: UserPresence, b: UserPresence) => (a.displayName || '').localeCompare(b.displayName || '')), [users]);

  return (
    <div className="bg-white border rounded p-2 text-sm">
      <div className="flex items-center justify-between mb-1">
        <div className="font-medium">{title}</div>
        <div className={`text-[11px] ${connected ? 'text-green-600' : 'text-gray-500'}`}>{connected ? 'connected' : 'offline'}</div>
      </div>
      {sorted.length === 0 ? (
        <div className="text-gray-500 text-xs">No users online</div>
      ) : (
        <div className="space-y-2">
          {sorted.map((u: UserPresence) => (
            <div key={u.uid} className="rounded-md border border-gray-200 bg-white shadow-md p-2">
              <div className="flex items-center space-x-2">
                <span className="inline-flex w-6 h-6 rounded-full shrink-0" style={{ backgroundColor: u.color || calculateUserColor(u.email) }} />
                <div className="min-w-0">
                  <div className="text-sm text-gray-900 truncate">{u.displayName || u.email || u.uid}</div>
                  <div className="text-[11px] text-gray-500">last seen {formatAgo(u.lastSeen)}</div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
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

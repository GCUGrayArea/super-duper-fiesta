import { useEffect, useMemo, useState } from 'react';
import { collection, onSnapshot, orderBy, query, where } from 'firebase/firestore';
import { db } from '../firebase/config';
import { calculateUserColor } from '../utils/colorHash';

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
    <div className="bg-white border rounded p-2 text-sm">
      <div className="font-medium mb-1">AI Command Queue</div>
      {rows.length === 0 ? (
        <div className="text-gray-500 text-xs">No pending commands</div>
      ) : (
        <div className="space-y-2">
          {rows.map(item => (
            <div key={item.id} className={`rounded-md border shadow-md p-2 ${item.status === 'executing' ? 'border-yellow-300 bg-yellow-50' : item.status === 'failed' ? 'border-red-300 bg-red-50' : 'border-gray-200 bg-white'}`}>
              <div className="flex items-start justify-between">
                <div className="min-w-0 pr-2 flex items-start space-x-2">
                  <span className="inline-flex w-5 h-5 rounded-full shrink-0" style={{ backgroundColor: calculateUserColor(item.displayName || item.userId || 'user') }} />
                  <div className="min-w-0">
                    <div className="text-[12px] text-gray-600">{item.displayName}</div>
                    <div className="text-sm text-gray-900 truncate">{item.command}</div>
                    {item.status === 'failed' && item.errorMessage && (
                      <div className="text-[12px] text-red-700 mt-1 truncate" title={item.errorMessage}>Failed: {item.errorMessage}</div>
                    )}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className={`text-[11px] font-medium ${item.status === 'executing' ? 'text-yellow-700' : item.status === 'failed' ? 'text-red-700' : 'text-gray-600'}`}>{item.status}</div>
                  <div className="text-[10px] text-gray-400">{fromNow(item.timestamp)}</div>
                </div>
              </div>
              {item.status === 'executing' && (
                <div className="mt-2 h-1 w-full bg-yellow-200 overflow-hidden rounded">
                  <div className="h-1 w-1/3 bg-yellow-500 animate-pulse" />
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}




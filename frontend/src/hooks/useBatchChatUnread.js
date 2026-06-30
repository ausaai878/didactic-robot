import { useState, useEffect, useCallback } from 'react';
import api from '../services/api';
import { useAuthStore } from '../stores/authStore';

// Tracks unread batch chat messages per batch.
// Only counts messages sent by OTHER participants — never your own messages.
// Uses localStorage to remember last-seen message timestamp per batch.
export function useBatchChatUnread(batchIds = []) {
  const [unreadMap, setUnreadMap] = useState({}); // { batchId: count }
  const currentUserId = useAuthStore(s => s.user?.id);

  const checkUnread = useCallback(async () => {
    if (!batchIds.length) return;
    const newMap = {};
    await Promise.all(
      batchIds.map(async (batchId) => {
        try {
          const lastSeen = localStorage.getItem(`batch_chat_seen_${batchId}`);
          const res = await api.get(`/batch-chat/${batchId}/messages?limit=50`);
          const messages = res.data.messages || [];

          // Only count messages from OTHER users — never count your own messages
          const otherMessages = messages.filter(m => m.user_id !== currentUserId);

          if (otherMessages.length > 0 && lastSeen) {
            const lastSeenTime = parseInt(lastSeen, 10);
            const unreadCount = otherMessages.filter(
              m => new Date(m.created_at).getTime() > lastSeenTime
            ).length;
            newMap[batchId] = unreadCount;
          } else if (otherMessages.length > 0 && !lastSeen) {
            newMap[batchId] = otherMessages.length; // Never seen = all others' messages unread
          } else {
            newMap[batchId] = 0;
          }
        } catch {
          newMap[batchId] = 0;
        }
      })
    );
    setUnreadMap(newMap);
  }, [batchIds.join(','), currentUserId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    checkUnread();
    // Poll every 30s — catches messages received while offline
    const interval = setInterval(checkUnread, 30000);
    // Re-check when tab becomes visible (user returns to tab)
    const handleVisibility = () => { if (!document.hidden) checkUnread(); };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [checkUnread]);

  const markSeen = (batchId) => {
    localStorage.setItem(`batch_chat_seen_${batchId}`, Date.now().toString());
    setUnreadMap(prev => ({ ...prev, [batchId]: 0 }));
  };

  return { unreadMap, markSeen };
}

import { useState, useRef, useEffect, useCallback } from 'react';
import { io } from 'socket.io-client';
import useMeetingStore from '../../stores/meetingStore';
import { useAuthStore } from '../../stores/authStore';
import { getMeetingSocket } from '../../services/meetingSocket';
import api from '../../services/api';
import toast from 'react-hot-toast';

export default function BatchChatOverlay({ batchId }) {
  const isChatOpen = useMeetingStore((state) => state.isChatOpen);
  const setChatOpen = useMeetingStore((state) => state.setChatOpen);
  const incrementUnread = useMeetingStore((state) => state.incrementUnread);
  const classInfo = useMeetingStore((state) => state.classInfo);
  const { user } = useAuthStore();

  const targetBatchId = batchId || classInfo?.batch_id || classInfo?.batchId || classInfo?.id;
  const isEnglishClass = classInfo?.language?.toLowerCase() === 'english';

  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [isTyping, setIsTyping] = useState(false);
  const [typingUsers, setTypingUsers] = useState(new Set());
  const [tick, setTick] = useState(0);
  const [isConnected, setIsConnected] = useState(false);

  const bottomRef = useRef(null);
  const socketRef = useRef(null);
  const fileInputRef = useRef(null);
  const typingTimeoutRef = useRef(null);
  const isOpenRef = useRef(isChatOpen);

  useEffect(() => {
    isOpenRef.current = isChatOpen;
    if (isChatOpen) {
      setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 100);
    }
  }, [isChatOpen]);

  // Persistent history fetch & socket lifecycle
  useEffect(() => {
    if (!targetBatchId) return;

    let isMounted = true;

    // 1. Fetch persistent chat history from API on mount
    setLoading(true);
    api.get(`/batch-chat/${targetBatchId}/messages`)
      .then((res) => {
        if (isMounted && res.data && res.data.messages) {
          setMessages(res.data.messages);
          setLoading(false);
          setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'instant' }), 50);
        }
      })
      .catch((err) => {
        console.warn('[BATCH-CHAT-OVERLAY] Initial API fetch error:', err.message);
        if (isMounted) setLoading(false);
      });

    // 2. Setup socket for real-time updates
    const socketUrl = import.meta.env.VITE_API_URL?.replace('/api', '') || 'http://localhost:5001';
    const socket = io(socketUrl, {
      transports: ['websocket', 'polling'],
      reconnectionDelay: 1000,
      reconnectionAttempts: 10,
    });
    socketRef.current = socket;

    socket.on('connect', () => {
      console.log('[BATCH-CHAT-OVERLAY] Connected to batch chat:', socket.id);
      setIsConnected(true);
      if (user?.id) {
        socket.emit('register-user', user.id);
      }
      socket.emit('join-batch-chat', String(targetBatchId));
    });

    socket.on('disconnect', () => {
      setIsConnected(false);
    });

    socket.on('batch-history', (data) => {
      if (String(data.batchId) === String(targetBatchId) && Array.isArray(data.messages)) {
        setMessages((prev) => {
          const map = new Map(prev.map(m => [String(m.id), m]));
          for (const m of data.messages) {
            map.set(String(m.id), m);
          }
          return Array.from(map.values()).sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
        });
        setLoading(false);
        setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'instant' }), 50);
      }
    });

    const handleNewMessage = (data) => {
      const msg = data.message ?? data;
      if (!msg || !msg.id) return;

      setMessages((prev) => {
        if (prev.some(m => String(m.id) === String(msg.id))) return prev;
        const pendingIndex = prev.findIndex(m => m._pending && m.message === msg.message && String(m.user_id) === String(msg.user_id));
        if (pendingIndex !== -1) {
          const updated = [...prev];
          updated[pendingIndex] = msg;
          return updated;
        }
        return [...prev, msg];
      });

      if (!isOpenRef.current) {
        incrementUnread();
        if (String(msg.user_id) !== String(user?.id)) {
          toast(`${msg.user_name}: ${msg.message || 'Sent an attachment'}`, {
            icon: '💬',
            position: 'bottom-left',
            duration: 3000,
          });
        }
      }
      setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 50);
    };

    socket.on('new-batch-message', handleNewMessage);

    // Also listen to meeting socket for cross-namespace sync & fetch meeting history
    const meetingSocket = getMeetingSocket();
    if (meetingSocket) {
      meetingSocket.on('newMeetingChatMessage', handleNewMessage);
      meetingSocket.emit('getMeetingChatHistory', {}, (res) => {
        if (isMounted && res && Array.isArray(res.messages)) {
          setMessages((prev) => {
            const map = new Map(prev.map(m => [String(m.id), m]));
            for (const m of res.messages) {
              map.set(String(m.id), m);
            }
            return Array.from(map.values()).sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
          });
          setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'instant' }), 50);
        }
      });
    }

    socket.on('batch-message-edited', (data) => {
      const updatedMsg = data.message || data;
      setMessages((prev) => prev.map(m => String(m.id) === String(updatedMsg.id) ? updatedMsg : m));
    });

    socket.on('user-mentioned', (data) => {
      if (String(data.batchId) === String(targetBatchId)) {
        toast(`🔔 ${data.senderName} tagged you: "${data.message.slice(0, 50)}"`, {
          position: 'bottom-left',
          duration: 4000,
        });
      }
    });

    socket.on('user-typing-batch', (data) => {
      if (String(data.userId) !== String(user?.id)) {
        setTypingUsers((prev) => new Set(prev).add(data.userName));
        setTimeout(() => {
          setTypingUsers((prev) => {
            const s = new Set(prev);
            s.delete(data.userName);
            return s;
          });
        }, 3000);
      }
    });

    const tickInterval = setInterval(() => setTick(t => t + 1), 60000);

    return () => {
      isMounted = false;
      clearInterval(tickInterval);
      if (meetingSocket) {
        meetingSocket.off('newMeetingChatMessage', handleNewMessage);
      }
      socket.emit('leave-batch-chat', targetBatchId);
      socket.disconnect();
      socketRef.current = null;
    };
  }, [targetBatchId, user?.id, incrementUnread]);

  const handleTyping = () => {
    if (!isTyping && user?.id && targetBatchId) {
      setIsTyping(true);
      socketRef.current?.emit('batch-typing', {
        batchId: targetBatchId,
        userId: user.id,
        userName: user.name,
      });
    }
    clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = setTimeout(() => {
      setIsTyping(false);
    }, 1000);
  };

  const sendMessage = async (e) => {
    e.preventDefault();
    if (!input.trim() || sending || !targetBatchId) return;

    const text = input.trim();
    setInput('');
    setIsTyping(false);

    const optimisticMsg = {
      id: `temp-${Date.now()}`,
      user_id: user?.id,
      user_name: user?.name,
      user_role: user?.role,
      message: text,
      created_at: new Date().toISOString(),
      _pending: true,
    };

    setMessages(prev => [...prev, optimisticMsg]);
    setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 50);

    setSending(true);
    try {
      const response = await api.post(`/batch-chat/${targetBatchId}/messages`, { message: text });
      const realMsg = response.data.message;

      setMessages(prev => prev.map(m => m.id === optimisticMsg.id ? realMsg : m));

      socketRef.current?.emit('send-batch-message', {
        batchId: targetBatchId,
        message: realMsg,
      });
    } catch (err) {
      console.error(err);
      setMessages(prev => prev.filter(m => m.id !== optimisticMsg.id));
      setInput(text);
      toast.error('Failed to send message');
    } finally {
      setSending(false);
    }
  };

  const handleFileUpload = async (e) => {
    if (isEnglishClass) return; // File uploads not supported in English live class chat
    const file = e.target.files[0];
    if (!file) return;

    const isImage = file.type.startsWith('image/');
    const maxImageSize = 25 * 1024 * 1024; // 25MB
    const maxDocSize = 50 * 1024 * 1024; // 50MB

    if (isImage && file.size > maxImageSize) {
      toast.error('Image file too large (max 25MB)');
      return;
    }

    if (!isImage && file.size > maxDocSize) {
      toast.error('Document file too large (max 50MB)');
      return;
    }

    setSending(true);
    const formData = new FormData();
    formData.append('file', file);

    try {
      const response = await api.post(`/batch-chat/${batchId}/upload`, formData, {
        headers: {
          'Content-Type': 'multipart/form-data'
        }
      });

      socketRef.current?.emit('send-batch-message', {
        batchId,
        message: response.data.message,
      });

      setMessages((prev) => {
        if (prev.some(m => String(m.id) === String(response.data.message.id))) return prev;
        return [...prev, response.data.message];
      });
    } catch (err) {
      console.error(err);
      toast.error('Failed to upload file');
    } finally {
      setSending(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const [editingId, setEditingId] = useState(null);
  const [editText, setEditText] = useState('');

  const handleStartEdit = (msg) => {
    const msgAgeMs = Date.now() - new Date(msg.created_at || Date.now()).getTime();
    const isAdmin = user?.role === 'admin' || user?.role === 'sub_admin';
    if (!isAdmin && msgAgeMs > 15 * 60 * 1000) {
      toast.error('Messages can only be edited within 15 minutes of sending');
      return;
    }
    setEditingId(msg.id);
    setEditText(msg.message || '');
  };

  const handleSaveEdit = async (messageId) => {
    if (!editText.trim()) return;
    try {
      const response = await api.put(`/batch-chat/${batchId}/messages/${messageId}`, {
        message: editText.trim(),
      });
      const updatedMsg = response.data.message;

      setMessages((prev) => prev.map((m) => (m.id === messageId ? updatedMsg : m)));
      setEditingId(null);
      setEditText('');

      socketRef.current?.emit('edit-batch-message', {
        batchId,
        message: updatedMsg,
      });

      toast.success('Message updated');
    } catch (err) {
      console.error(err);
      toast.error(err.response?.data?.error || 'Failed to update message');
    }
  };

  const handleDeleteMessage = async (messageId) => {
    const msg = messages.find(m => String(m.id) === String(messageId));
    if (msg) {
      const msgAgeMs = Date.now() - new Date(msg.created_at || Date.now()).getTime();
      const isAdmin = user?.role === 'admin' || user?.role === 'sub_admin';
      if (!isAdmin && msgAgeMs > 15 * 60 * 1000) {
        toast.error('Messages can only be deleted within 15 minutes of sending');
        return;
      }
    }
    if (!confirm('Delete this message?')) return;
    try {
      await api.delete(`/batch-chat/${batchId}/messages/${messageId}`);
      setMessages((prev) => prev.filter((m) => String(m.id) !== String(messageId)));
      toast.success('Message deleted');
    } catch (err) {
      console.error(err);
      toast.error(err.response?.data?.error || 'Failed to delete message');
    }
  };

  const formatTime = (ts, _tick) => {
    const date = new Date(ts);
    const now = new Date();
    const diffMins = Math.floor((now - date) / 60000);
    const diffHours = Math.floor(diffMins / 60);
    const diffDays = Math.floor(diffHours / 24);
    if (diffMins < 1) return 'Just now';
    if (diffMins < 60) return `${diffMins}m ago`;
    if (diffHours < 24) return `${diffHours}h ago`;
    if (diffDays < 7) return `${diffDays}d ago`;
    return date.toLocaleDateString();
  };

  const getRoleColor = (role) => {
    switch (role) {
      case 'admin': return '#f87171';
      case 'teacher': return '#60a5fa';
      default: return '#4ade80';
    }
  };

  const getRoleBadge = (role) => {
    switch (role) {
      case 'admin': return '👑 ';
      case 'teacher': return '👨‍🏫 ';
      default: return '';
    }
  };

  const getBaseUrl = () => {
    const url = import.meta.env.VITE_API_URL;
    return url ? url.replace('/api', '') : '';
  };

  return (
    <>
      {/* Header */}
      <div className="meet-panel-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span style={{
            width: '8px', height: '8px', borderRadius: '50%',
            background: isConnected ? '#4ade80' : '#f87171',
            display: 'inline-block',
            animation: isConnected ? 'speaking-pulse-dot 2s ease-in-out infinite' : 'none',
          }} />
          <span>Batch Chat</span>
          <span style={{ fontSize: '10px', color: 'var(--meet-text-muted)', fontWeight: 400 }}>
            ({messages.length} msgs)
          </span>
        </div>
        <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
          <button
            className="meet-panel-close"
            data-testid="close-chat-btn"
            onClick={() => setChatOpen(false)}
            aria-label="Close chat"
          >
            ✕
          </button>
        </div>
      </div>

      {/* Message List */}
      <div className="meet-chat-messages" role="log" aria-live="polite" aria-label="Chat messages">
        {loading && (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '48px 16px', gap: '10px' }}>
            <div className="meet-spinner-small" />
            <p style={{ fontSize: '12px', color: 'var(--meet-text-muted)', margin: 0 }}>Loading chat history…</p>
          </div>
        )}
        {!loading && messages.length === 0 && (
          <div style={{ textAlign: 'center', padding: '48px 16px', color: 'var(--meet-text-muted)' }}>
            <p style={{ fontSize: '28px', margin: '0 0 6px' }}>💬</p>
            <p style={{ fontSize: '12px', margin: 0 }}>No messages yet. Be the first!</p>
          </div>
        )}

        {messages.map((msg, i) => {
          const isOwn = String(msg.user_id) === String(user?.id);
          const isEditing = editingId === msg.id;
          const msgAgeMs = Date.now() - new Date(msg.created_at || Date.now()).getTime();
          const isWithin15Mins = msgAgeMs <= 15 * 60 * 1000;
          const isAdmin = user?.role === 'admin' || user?.role === 'sub_admin';
          const canModify = isAdmin || (isOwn && isWithin15Mins);

          return (
            <div key={msg.id || i} className={`meet-chat-msg ${isOwn ? 'own' : ''}`}
              style={{ opacity: msg._pending ? 0.65 : 1 }}>
              <div className="meet-chat-msg-header" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginBottom: '2px' }}>
                <span className="meet-chat-sender" style={{ color: getRoleColor(msg.user_role), fontSize: '11px', fontWeight: 700 }}>
                  {getRoleBadge(msg.user_role)}{msg.user_name}
                </span>
                <span className="meet-chat-time">{formatTime(msg.created_at, tick)}</span>
              </div>

              <div className="meet-chat-text">
                {isEditing ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', minWidth: '180px' }}>
                    <input
                      type="text"
                      value={editText}
                      onChange={(e) => setEditText(e.target.value)}
                      style={{ padding: '4px 8px', fontSize: '12px', background: '#1e293b', color: '#fff', border: '1px solid #475569', borderRadius: '4px' }}
                      autoFocus
                    />
                    <div style={{ display: 'flex', gap: '6px', justifyContent: 'flex-end' }}>
                      <button onClick={() => setEditingId(null)} style={{ fontSize: '10px', color: '#94a3b8', background: 'none', border: 'none', cursor: 'pointer' }}>Cancel</button>
                      <button onClick={() => handleSaveEdit(msg.id)} style={{ fontSize: '10px', color: '#fff', background: '#2563eb', border: 'none', borderRadius: '3px', padding: '2px 8px', cursor: 'pointer' }}>Save</button>
                    </div>
                  </div>
                ) : (
                  <>
                    {msg.message && <p style={{ margin: 0, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{msg.message}</p>}

                    {msg.media_url && (
                      <div className="meet-chat-media">
                        {msg.media_type === 'image' ? (
                          <img
                            src={`${getBaseUrl()}${msg.media_url}`}
                            alt="attachment"
                            style={{ maxHeight: '180px', width: 'auto', display: 'block', cursor: 'pointer' }}
                            onClick={() => window.open(`${getBaseUrl()}${msg.media_url}`, '_blank')}
                          />
                        ) : msg.media_type === 'video' ? (
                          <video
                            src={`${getBaseUrl()}${msg.media_url}`}
                            controls
                            style={{ maxHeight: '180px', width: '100%' }}
                          />
                        ) : (
                          <a
                            href={`${getBaseUrl()}${msg.media_url}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="meet-chat-file"
                          >
                            <span>📁</span>
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '160px' }}>{msg.media_name || 'File'}</span>
                          </a>
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>

              {msg.is_edited && (
                <span style={{ fontSize: '9px', color: 'var(--meet-text-muted)', fontStyle: 'italic', display: 'block', marginTop: '2px' }}>
                  (edited)
                </span>
              )}

              {canModify && !msg._pending && (
                <div style={{ display: 'flex', gap: '8px', alignSelf: 'flex-end', marginTop: '2px' }}>
                  <button
                    onClick={() => handleStartEdit(msg)}
                    style={{ fontSize: '10px', color: '#60a5fa', background: 'none', border: 'none', cursor: 'pointer', padding: '0' }}
                  >
                    Edit
                  </button>
                  <button
                    onClick={() => handleDeleteMessage(msg.id)}
                    style={{ fontSize: '10px', color: '#f87171', background: 'none', border: 'none', cursor: 'pointer', padding: '0' }}
                  >
                    Delete
                  </button>
                </div>
              )}
            </div>
          );
        })}

        {typingUsers.size > 0 && (
          <div style={{ fontSize: '10px', color: 'var(--meet-text-muted)', fontStyle: 'italic', padding: '4px 8px' }}>
            {Array.from(typingUsers).join(', ')} {typingUsers.size === 1 ? 'is' : 'are'} typing…
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Input Bar */}
      <form
        className="meet-chat-input-form"
        style={{
          display: 'flex',
          gap: '6px',
          paddingTop: '8px',
          paddingBottom: 'calc(8px + var(--safe-bottom))',
          paddingLeft: 'calc(10px + var(--safe-left))',
          paddingRight: 'calc(10px + var(--safe-right))',
          borderTop: '1px solid rgba(255,255,255,0.07)',
          flexShrink: 0,
          alignItems: 'center',
          minWidth: 0,
          boxSizing: 'border-box',
          width: '100%'
        }}
        onSubmit={sendMessage}
      >
        <input
          type="file"
          ref={fileInputRef}
          onChange={handleFileUpload}
          style={{ display: 'none' }}
          accept="image/*,video/*,.pdf,.doc,.docx,.txt"
        />
        {!isEnglishClass && (
          <button
            type="button"
            className="meet-chat-attach"
            onClick={() => fileInputRef.current?.click()}
            disabled={sending}
            title="Attach file"
            style={{ flexShrink: 0, padding: '7px', borderRadius: '50%', background: 'none', border: 'none', color: 'var(--meet-text-muted)', cursor: 'pointer', display: 'flex', alignItems: 'center' }}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M21.44 11.05l-9.19 9.19a6 6 0 01-8.49-8.49l9.19-9.19a4 4 0 015.66 5.66l-9.2 9.19a2 2 0 01-2.83-2.83l8.49-8.48" />
            </svg>
          </button>
        )}
        <input
          type="text"
          className="meet-chat-input"
          style={{ flex: 1, minWidth: 0, width: 0, boxSizing: 'border-box' }}
          value={input}
          onChange={(e) => {
            setInput(e.target.value);
            handleTyping();
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              sendMessage(e);
            }
          }}
          placeholder="Type a message…"
          disabled={sending}
          maxLength={2000}
        />
        <button
          type="submit"
          className="meet-chat-send"
          style={{ flexShrink: 0 }}
          disabled={!input.trim() || sending}
        >
          {sending ? (
            <div className="meet-spinner-small" />
          ) : (
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              <line x1="22" y1="2" x2="11" y2="13" />
              <polygon points="22 2 15 22 11 13 2 9 22 2" />
            </svg>
          )}
        </button>
      </form>
    </>
  );
}

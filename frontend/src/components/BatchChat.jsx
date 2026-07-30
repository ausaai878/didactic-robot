import { useState, useEffect, useRef } from 'react';
import { io } from 'socket.io-client';
import toast from 'react-hot-toast';
import api from '../services/api';
import { useAuthStore } from '../stores/authStore';

export default function BatchChat({ batchId, batchName, type }) {
  const [messages, setMessages] = useState([]);
  const [newMessage, setNewMessage] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [isTyping, setIsTyping] = useState(false);
  const [typingUsers, setTypingUsers] = useState(new Set());
  const [tick, setTick] = useState(0); // increments every minute to refresh relative timestamps
  const messagesEndRef = useRef(null);
  const socketRef = useRef(null);
  const typingTimeoutRef = useRef(null);
  const fileInputRef = useRef(null);
  const user = useAuthStore((state) => state.user);
  const isViewOnly = user?.role === 'channel_partner' && type !== 'internal';
  
  const [members, setMembers] = useState([]);
  const [editingId, setEditingId] = useState(null);
  const [editText, setEditText] = useState('');
  const [showMentionMenu, setShowMentionMenu] = useState(false);
  const [mentionQuery, setMentionQuery] = useState('');

  useEffect(() => {
    fetchMessages();
    fetchMembers();
    initializeSocket();
    
    // Refresh relative timestamps every 60 seconds
    const tickInterval = setInterval(() => setTick(t => t + 1), 60000);

    return () => {
      clearInterval(tickInterval);
      if (socketRef.current) {
        socketRef.current.emit('leave-batch-chat', { batchId, type });
        socketRef.current.disconnect();
      }
    };
  }, [batchId, type]);

  const fetchMembers = async () => {
    try {
      const response = await api.get(`/batch-chat/${batchId}/members${type ? `?type=${type}` : ''}`);
      setMembers(response.data.members || []);
    } catch (err) {
      console.error('Failed to fetch batch members:', err);
    }
  };

  const initializeSocket = () => {
    const socketUrl = import.meta.env.VITE_API_URL?.replace('/api', '') || 'http://localhost:5001';
    socketRef.current = io(socketUrl);

    socketRef.current.on('connect', () => {
      console.log('Connected to batch chat');
      if (user?.id) {
        socketRef.current.emit('register-user', user.id);
        socketRef.current.emit('join-user-room', user.id);
      }
      socketRef.current.emit('join-batch-chat', { batchId, type });
    });

    socketRef.current.on('session-invalidated', () => {
      toast.error('You have been logged in on another device. Please log in again.', { duration: 8000 });
      setTimeout(() => {
        useAuthStore.getState().logout();
        window.location.href = '/login';
      }, 2000);
    });

    socketRef.current.on('message-blocked', (data) => {
      toast.error(data.reason || 'Message blocked: contact info not allowed.', { duration: 5000 });
    });

    socketRef.current.on('user-mentioned', (data) => {
      toast(`🔔 ${data.senderName} tagged you: "${data.message.slice(0, 60)}"`, {
        duration: 5000,
        position: 'top-right',
      });
    });

    socketRef.current.on('new-batch-message', (data) => {
      const messageType = data.type || null;
      const currentType = type || null;
      if (messageType !== currentType) return;

      const messageUserId = data.message.user_id;
      const currentUserId = user?.id;
      
      if (!currentUserId) return;
      
      const isOwnMessage = String(messageUserId) === String(currentUserId);
      
      if (!isOwnMessage) {
        toast.success(`New message from ${data.message.user_name}`, {
          duration: 3,
          position: 'top-right',
        });
      }
      setMessages((prev) => {
        if (prev.some(m => String(m.id) === String(data.message.id))) return prev;
        return [...prev, data.message];
      });
    });

    socketRef.current.on('batch-message-edited', (data) => {
      const updatedMsg = data.message || data;
      setMessages((prev) => prev.map(m => String(m.id) === String(updatedMsg.id) ? updatedMsg : m));
    });

    socketRef.current.on('user-typing-batch', (data) => {
      if (data.userId !== user?.id) {
        setTypingUsers((prev) => new Set(prev).add(data.userName));
        setTimeout(() => {
          setTypingUsers((prev) => {
            const newSet = new Set(prev);
            newSet.delete(data.userName);
            return newSet;
          });
        }, 3000);
      }
    });
  };

  const fetchMessages = async () => {
    try {
      const response = await api.get(`/batch-chat/${batchId}/messages?limit=500${type ? `&type=${type}` : ''}`);
      const msgs = response.data.messages || [];
      setMessages(msgs);
    } catch (error) {
      console.error('Error fetching messages:', error);
      toast.error('Failed to load messages');
    } finally {
      setLoading(false);
    }
  };

  const handleTextChange = (value) => {
    setNewMessage(value);
    handleTyping();

    // Check for @ mention trigger
    const lastAtIndex = value.lastIndexOf('@');
    if (lastAtIndex !== -1) {
      const textAfterAt = value.slice(lastAtIndex + 1);
      if (!textAfterAt.includes(' ')) {
        setShowMentionMenu(true);
        setMentionQuery(textAfterAt.toLowerCase());
        return;
      }
    }
    setShowMentionMenu(false);
  };

  const handleSelectMention = (member) => {
    const lastAtIndex = newMessage.lastIndexOf('@');
    if (lastAtIndex !== -1) {
      const updatedText = newMessage.slice(0, lastAtIndex) + `@${member.name} `;
      setNewMessage(updatedText);
    }
    setShowMentionMenu(false);
  };

  const handleStartEdit = (message) => {
    setEditingId(message.id);
    setEditText(message.message || '');
  };

  const handleSaveEdit = async (messageId) => {
    if (!editText.trim()) return;
    try {
      const response = await api.put(`/batch-chat/${batchId}/messages/${messageId}${type ? `?type=${type}` : ''}`, {
        message: editText.trim()
      });

      const updatedMsg = response.data.message;
      setMessages((prev) => prev.map(m => String(m.id) === String(messageId) ? updatedMsg : m));

      socketRef.current?.emit('edit-batch-message', {
        batchId,
        type,
        message: updatedMsg
      });

      setEditingId(null);
      setEditText('');
      toast.success('Message updated');
    } catch (err) {
      console.error('Error editing message:', err);
      toast.error(err.response?.data?.error || 'Failed to edit message');
    }
  };
  
  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };
  
  const handleTyping = () => {
    if (!isTyping && user?.id) {
      setIsTyping(true);
      socketRef.current?.emit('batch-typing', {
        batchId,
        type,
        userId: user.id,
        userName: user.name
      });
    }
    
    clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = setTimeout(() => {
      setIsTyping(false);
    }, 1000);
  };
  
  const handleSendMessage = async (e) => {
    e.preventDefault();
    
    if (isViewOnly) return;
    if (!newMessage.trim() || sending) return;
    
    setSending(true);
    try {
      const response = await api.post(`/batch-chat/${batchId}/messages${type ? `?type=${type}` : ''}`, {
        message: newMessage.trim()
      });
      
      // Emit to socket for real-time update
      socketRef.current?.emit('send-batch-message', {
        batchId,
        type,
        message: response.data.message
      });
      
      setNewMessage('');
      setIsTyping(false);
    } catch (error) {
      console.error('Error sending message:', error);
      toast.error(error.response?.data?.error || 'Failed to send message');
    } finally {
      setSending(false);
    }
  };
  
  const handleFileUpload = async (e) => {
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
      const response = await api.post(`/batch-chat/${batchId}/upload${type ? `?type=${type}` : ''}`, formData, {
        headers: {
          'Content-Type': 'multipart/form-data'
        }
      });
      
      // Emit to socket for real-time update
      socketRef.current?.emit('send-batch-message', {
        batchId,
        type,
        message: response.data.message
      });
      
    } catch (error) {
      console.error('Error uploading file:', error);
      toast.error(error.response?.data?.error || 'Failed to upload media');
    } finally {
      setSending(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };
  
  const handleDeleteMessage = async (messageId) => {
    if (!confirm('Delete this message?')) return;
    
    try {
      await api.delete(`/batch-chat/${batchId}/messages/${messageId}${type ? `?type=${type}` : ''}`);
      setMessages((prev) => prev.filter((m) => m.id !== messageId));
      toast.success('Message deleted');
    } catch (error) {
      console.error('Error deleting message:', error);
      toast.error('Failed to delete message');
    }
  };
  
  const formatTime = (timestamp, _tick) => {
    // _tick is unused but forces re-render when it changes
    const date = new Date(timestamp);
    const now = new Date();
    const diffMs = now - date;
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMs / 3600000);
    const diffDays = Math.floor(diffMs / 86400000);
    
    if (diffMins < 1) return 'Just now';
    if (diffMins < 60) return `${diffMins}m ago`;
    if (diffHours < 24) return `${diffHours}h ago`;
    if (diffDays < 7) return `${diffDays}d ago`;
    return date.toLocaleDateString();
  };
  
  const getRoleColor = (role) => {
    switch (role) {
      case 'admin': return 'text-red-600';
      case 'teacher': return 'text-blue-600';
      case 'student': return 'text-green-600';
      default: return 'text-gray-600';
    }
  };
  
  const getRoleBadge = (role) => {
    switch (role) {
      case 'admin': return '👑';
      case 'teacher': return '👨‍🏫';
      case 'student': return '👨‍🎓';
      default: return '';
    }
  };
  
  const getBaseUrl = () => {
    const url = import.meta.env.VITE_API_URL;
    return url ? url.replace('/api', '') : '';
  };

  const renderFormattedMessage = (text) => {
    if (!text) return null;
    const parts = text.split(/(@[A-Za-z0-9_.\-\s]+(?=[.,\s]|$))/g);
    return parts.map((part, index) => {
      if (part.startsWith('@')) {
        return (
          <span key={index} className="inline-block font-semibold text-blue-600 bg-blue-50 px-1.5 py-0.5 rounded border border-blue-200 mx-0.5 text-xs">
            {part}
          </span>
        );
      }
      return part;
    });
  };

  const filteredMembers = members.filter(m => 
    m.name?.toLowerCase().includes(mentionQuery) && m.id !== user?.id
  );

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="text-center">
          <div className="text-4xl mb-2">💬</div>
          <div className="text-on-surface-variant">Loading chat...</div>
        </div>
      </div>
    );
  }
  
  return (
    <div className="flex flex-col h-full bg-surface relative">
      {/* Header */}
      <div className="px-4 py-3 border-b border-outline-variant bg-surface-container flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center">
            <svg className="w-4 h-4 text-primary" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
            </svg>
          </div>
          <div>
            <h3 className="font-bold text-sm">{batchName}</h3>
            <p className="text-[10px] text-on-surface-variant">{messages.length} message{messages.length !== 1 ? 's' : ''} (16 days retention)</p>
          </div>
        </div>
      </div>
      
      {/* Messages */}
      <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
        {messages.length === 0 ? (
          <div className="text-center py-12">
            <div className="text-4xl mb-2">💬</div>
            <p className="text-on-surface-variant">No messages yet</p>
            <p className="text-sm text-on-surface-variant">Be the first to say something!</p>
          </div>
        ) : (
          messages.map((message) => {
            const isOwn = user?.id && String(message.user_id) === String(user.id);
            const isEditing = editingId === message.id;
            
            return (
              <div
                key={message.id}
                className={`flex ${isOwn ? 'justify-end' : 'justify-start'}`}
              >
                <div className={`max-w-[70%] ${isOwn ? 'items-end' : 'items-start'} flex flex-col`}>
                  <div className="flex items-center gap-2 mb-1">
                    <span className={`text-xs font-bold ${getRoleColor(message.user_role)}`}>
                      {getRoleBadge(message.user_role)} {message.user_name}
                    </span>
                    <span className="text-[10px] text-on-surface-variant" title={new Date(message.created_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', day: '2-digit', month: 'short', hour12: true })}>
                      {formatTime(message.created_at, tick)}
                    </span>
                    {message.is_edited && (
                      <span className="text-[9px] text-gray-400 italic">(edited)</span>
                    )}
                  </div>
                  
                  <div
                    className={`px-4 py-2 rounded-2xl ${
                      isOwn
                        ? 'bg-gray-800 text-white rounded-br-sm'
                        : 'bg-gray-100 text-gray-900 rounded-bl-sm border border-gray-200'
                    }`}
                  >
                    {isEditing ? (
                      <div className="flex flex-col gap-2 min-w-[220px]">
                        <input
                          type="text"
                          value={editText}
                          onChange={(e) => setEditText(e.target.value)}
                          className="px-3 py-1.5 text-sm text-gray-900 bg-white border border-gray-300 rounded focus:outline-none"
                          autoFocus
                        />
                        <div className="flex gap-2 justify-end">
                          <button
                            onClick={() => setEditingId(null)}
                            className="text-xs text-gray-300 hover:text-white px-2 py-0.5"
                          >
                            Cancel
                          </button>
                          <button
                            onClick={() => handleSaveEdit(message.id)}
                            className="text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 px-3 py-0.5 rounded"
                          >
                            Save
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        {message.message && (
                          <p className="text-sm whitespace-pre-wrap break-words">
                            {renderFormattedMessage(message.message)}
                          </p>
                        )}
                        
                        {message.media_url && (
                          <div className="mt-2 rounded-lg overflow-hidden max-w-full">
                            {message.media_type === 'image' ? (
                              <a href={`${getBaseUrl()}${message.media_url}`} target="_blank" rel="noopener noreferrer">
                                <img 
                                  src={`${getBaseUrl()}${message.media_url}`} 
                                  alt={message.media_name}
                                  className="max-h-64 w-auto object-contain rounded-lg hover:opacity-90 transition-opacity"
                                />
                              </a>
                            ) : message.media_type === 'video' ? (
                              <video 
                                src={`${getBaseUrl()}${message.media_url}`} 
                                controls 
                                className="max-h-64 w-full rounded-lg"
                              />
                            ) : (
                              <a 
                                href={`${getBaseUrl()}${message.media_url}`} 
                                target="_blank" 
                                rel="noopener noreferrer"
                                className="flex items-center gap-2 p-2 bg-black/10 rounded hover:bg-black/20 transition-colors text-xs"
                              >
                                <span>📁</span>
                                <span className="truncate max-w-[150px]">{message.media_name}</span>
                              </a>
                            )}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                  
                  {(() => {
                    const msgAgeMs = Date.now() - new Date(message.created_at || Date.now()).getTime();
                    const isWithin15Mins = msgAgeMs <= 15 * 60 * 1000;
                    const isAdmin = user?.role === 'admin' || user?.role === 'sub_admin';
                    const canModify = isAdmin || (isOwn && isWithin15Mins);

                    return canModify && !isEditing ? (
                      <div className="flex items-center gap-2 mt-1">
                        <button
                          onClick={() => handleStartEdit(message)}
                          className="text-[10px] text-blue-500 hover:underline"
                        >
                          Edit
                        </button>
                        <span className="text-[10px] text-gray-300">•</span>
                        <button
                          onClick={() => handleDeleteMessage(message.id)}
                          className="text-[10px] text-red-600 hover:underline"
                        >
                          Delete
                        </button>
                      </div>
                    ) : null;
                  })()}
                </div>
              </div>
            );
          })
        )}
        
        {typingUsers.size > 0 && (
          <div className="text-xs text-on-surface-variant italic">
            {Array.from(typingUsers).join(', ')} {typingUsers.size === 1 ? 'is' : 'are'} typing...
          </div>
        )}
        
        <div ref={messagesEndRef} />
      </div>
      
      {/* Mention Dropdown Menu */}
      {showMentionMenu && filteredMembers.length > 0 && (
        <div className="absolute bottom-16 left-12 z-50 bg-white border border-gray-200 rounded-xl shadow-xl max-h-48 overflow-y-auto w-64 p-1">
          <div className="text-[10px] font-bold text-gray-400 px-3 py-1 uppercase tracking-wider">Tag Member</div>
          {filteredMembers.map((m) => (
            <button
              key={m.id}
              onClick={() => handleSelectMention(m)}
              className="w-full text-left px-3 py-1.5 hover:bg-blue-50 rounded-lg flex items-center justify-between text-xs transition-colors"
            >
              <span className="font-semibold text-gray-800">@{m.name}</span>
              <span className="text-[10px] text-gray-400 capitalize">{m.role}</span>
            </button>
          ))}
        </div>
      )}

      {/* Input */}
      <div className="px-4 py-3 border-t border-outline-variant bg-surface-container">
        <form onSubmit={handleSendMessage} className="flex gap-2 items-end">
          <input
            type="file"
            ref={fileInputRef}
            onChange={handleFileUpload}
            className="hidden"
            accept="image/*,video/*,.pdf,.doc,.docx,.txt"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={sending || isViewOnly}
            className="p-2.5 rounded-full bg-gray-100 text-gray-600 hover:bg-gray-200 disabled:opacity-40 transition-all shrink-0 shadow-sm"
            title="Upload file"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
            </svg>
          </button>
          
          <input
            type="text"
            value={newMessage}
            onChange={(e) => handleTextChange(e.target.value)}
            onKeyPress={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSendMessage(e);
              }
            }}
            placeholder={isViewOnly ? "Standard chat is view-only. Use Internal Chat to message." : "Type @ to mention someone..."}
            maxLength={2000}
            className="flex-1 px-4 py-2.5 rounded-full border border-outline-variant bg-white focus:outline-none focus:ring-2 focus:ring-primary text-sm disabled:opacity-60"
            disabled={sending || isViewOnly}
          />
          <button
            type="submit"
            disabled={!newMessage.trim() || sending || isViewOnly}
            className="px-3 sm:px-5 py-2.5 rounded-full bg-blue-600 text-white flex items-center gap-1 sm:gap-2 font-bold text-sm hover:bg-blue-700 disabled:opacity-40 disabled:cursor-not-allowed transition-all shrink-0 shadow-sm"
            title="Send message"
          >
            {sending ? (
              <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
            ) : (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 12L3.269 3.126A59.768 59.768 0 0121.485 12 59.77 59.77 0 013.27 20.876L5.999 12zm0 0h7.5" />
              </svg>
            )}
            <span className="hidden sm:inline">{sending ? 'Sending…' : 'Send'}</span>
          </button>
        </form>
        <p className="text-[10px] text-on-surface-variant mt-1.5 px-1">
          {newMessage.length}/2000 · Enter or click Send · Type @ to tag
        </p>
      </div>
    </div>
  );
}

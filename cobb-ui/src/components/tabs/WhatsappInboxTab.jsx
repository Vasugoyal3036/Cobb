import React, { useState, useEffect, useMemo, useRef } from 'react';
import axios from 'axios';
import {
  MessageSquare,
  Send,
  Search,
  RefreshCw,
  CheckCheck,
  User,
  Phone,
  Lock,
  Clock,
  Sparkles,
  ArrowLeft,
  CircleDot
} from 'lucide-react';
import { db } from '../../utils/firebase';
import { resolveStoreDocId, getStoreMeta } from '../../utils/storeTarget';
import {
  collection,
  doc,
  addDoc,
  setDoc,
  onSnapshot,
  query,
  orderBy,
  limit
} from 'firebase/firestore';

const QUICK_REPLIES = [
  'Namaste! Thank you for contacting us. How may we help you today?',
  'Our showroom is open from 10:00 AM to 8:00 PM (all 7 days). We look forward to welcoming you!',
  'We have noted your message. Our store manager will call you shortly.',
  'Thank you for sharing your feedback! We are looking into this right away.'
];

export default function WhatsappInboxTab({
  API_BASE = '',
  activeStore,
  userRole = 'owner',
  userName = 'Store Manager',
  darkMode = true
}) {
  const isAuthorized = userRole === 'owner' || userRole === 'manager';
  const targetStoreId = resolveStoreDocId(activeStore);
  const storeMeta = getStoreMeta(targetStoreId);

  const [threads, setThreads] = useState([]);
  const [selectedPhone, setSelectedPhone] = useState('');
  const [messages, setMessages] = useState([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [filterMode, setFilterMode] = useState('all'); // 'all' | 'unread'
  const [replyText, setReplyText] = useState('');
  const [sending, setSending] = useState(false);
  const [loadingThreads, setLoadingThreads] = useState(true);
  const [statusBanner, setStatusBanner] = useState(null);
  const messagesEndRef = useRef(null);

  const isLocalMode = Boolean(API_BASE);

  // Load initial threads from local backend if running on shop PC
  const fetchLocalThreads = async () => {
    if (!isLocalMode) return;
    try {
      const res = await axios.get(`${API_BASE}/api/whatsapp/inbox/threads`, { timeout: 4000 });
      if (res.data?.success && Array.isArray(res.data.threads)) {
        setThreads(res.data.threads);
      }
    } catch (e) {
      // Firestore listener provides live fallback
    } finally {
      setLoadingThreads(false);
    }
  };

  useEffect(() => {
    if (!isAuthorized) return;
    fetchLocalThreads();
  }, [API_BASE, isAuthorized, targetStoreId]);

  // Real-time Firestore listener for conversation threads (works on both Phone Link & Desktop)
  useEffect(() => {
    if (!isAuthorized || !db || !targetStoreId || targetStoreId === 'ALL') {
      setLoadingThreads(false);
      return;
    }
    const q = query(
      collection(db, 'stores', targetStoreId, 'whatsapp_threads'),
      orderBy('lastUpdatedMs', 'desc'),
      limit(100)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = [];
        snap.forEach((docSnap) => {
          const d = docSnap.data();
          if (d?.phone) list.push(d);
        });
        if (list.length > 0 || !isLocalMode) {
          setThreads(list);
        }
        setLoadingThreads(false);
      },
      () => {
        setLoadingThreads(false);
      }
    );
    return () => unsub();
  }, [isAuthorized, targetStoreId, isLocalMode]);

  // Load selected thread messages (Firestore real-time + local fallback)
  useEffect(() => {
    if (!isAuthorized || !selectedPhone) {
      setMessages([]);
      return;
    }

    if (isLocalMode) {
      axios
        .get(`${API_BASE}/api/whatsapp/inbox/threads/${selectedPhone}`, { timeout: 4000 })
        .then((res) => {
          if (res.data?.success && Array.isArray(res.data.messages)) {
            setMessages(res.data.messages);
          }
        })
        .catch(() => {});
    }

    if (!db || !targetStoreId || targetStoreId === 'ALL') return;
    const msgQ = query(
      collection(db, 'stores', targetStoreId, 'whatsapp_threads', selectedPhone, 'messages'),
      orderBy('createdAtMs', 'asc'),
      limit(200)
    );
    const unsub = onSnapshot(msgQ, (snap) => {
      const msgs = [];
      snap.forEach((d) => msgs.push({ id: d.id, ...d.data() }));
      if (msgs.length > 0 || !isLocalMode) {
        setMessages(msgs);
      }
    });
    return () => unsub();
  }, [isAuthorized, selectedPhone, targetStoreId, API_BASE, isLocalMode]);

  useEffect(() => {
    if (messagesEndRef.current) {
      messagesEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages.length, selectedPhone]);

  const markThreadRead = async (phone) => {
    if (!phone) return;
    setThreads((prev) => prev.map((t) => (t.phone === phone ? { ...t, unreadCount: 0 } : t)));
    if (isLocalMode) {
      axios.post(`${API_BASE}/api/whatsapp/inbox/mark-read`, { phone }).catch(() => {});
    }
    if (db && targetStoreId && targetStoreId !== 'ALL') {
      setDoc(
        doc(db, 'stores', targetStoreId, 'whatsapp_threads', phone),
        { unreadCount: 0 },
        { merge: true }
      ).catch(() => {});
    }
  };

  const handleSelectThread = (phone) => {
    setSelectedPhone(phone);
    setStatusBanner(null);
    markThreadRead(phone);
  };

  const selectedThread = useMemo(
    () => threads.find((t) => t.phone === selectedPhone) || null,
    [threads, selectedPhone]
  );

  const filteredThreads = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return threads.filter((t) => {
      if (filterMode === 'unread' && !(Number(t.unreadCount) > 0)) return false;
      if (!q) return true;
      return (
        String(t.phone || '').includes(q) ||
        String(t.customerName || '').toLowerCase().includes(q) ||
        String(t.lastMessage || '').toLowerCase().includes(q)
      );
    });
  }, [threads, searchTerm, filterMode]);

  const totalUnread = useMemo(
    () => threads.reduce((sum, t) => sum + (Number(t.unreadCount) || 0), 0),
    [threads]
  );

  const handleSendReply = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    const cleanMsg = replyText.trim();
    if (!cleanMsg || !selectedPhone || sending) return;

    setSending(true);
    setStatusBanner(null);
    try {
      if (isLocalMode) {
        const res = await axios.post(`${API_BASE}/api/whatsapp/inbox/reply`, {
          phone: selectedPhone,
          message: cleanMsg,
          customerName: selectedThread?.customerName || '',
          senderRole: userRole,
          senderName: userName
        });
        if (res.data?.success) {
          setReplyText('');
          setStatusBanner({ type: 'success', text: `Reply sent to +91 ${selectedPhone}` });
          if (res.data.thread?.messages) {
            setMessages(res.data.thread.messages);
          }
          fetchLocalThreads();
        }
      } else {
        if (!db) throw new Error('Cloud database unavailable');
        await addDoc(collection(db, 'stores', targetStoreId, 'whatsapp_outbox'), {
          phone: selectedPhone,
          message: cleanMsg,
          customerName: selectedThread?.customerName || '',
          senderRole: userRole,
          senderName: userName,
          status: 'pending',
          createdAt: new Date().toISOString()
        });
        setReplyText('');
        setStatusBanner({
          type: 'success',
          text: `Reply queued to ${storeMeta.shortName} shop PC for WhatsApp delivery`
        });
      }
    } catch (err) {
      setStatusBanner({
        type: 'error',
        text: err.response?.data?.error || err.message || 'Could not send reply'
      });
    } finally {
      setSending(false);
    }
  };

  if (!isAuthorized) {
    return (
      <div className="p-8 flex flex-col items-center justify-center min-h-[420px] text-center">
        <div className="w-14 h-14 rounded-2xl bg-rose-500/15 text-rose-400 flex items-center justify-center mb-4 border border-rose-500/30">
          <Lock className="w-7 h-7" />
        </div>
        <h3 className="text-xl font-bold text-slate-800 dark:text-white">Owner & Manager Access Only</h3>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 max-w-md">
          Customer WhatsApp conversations and reply controls are restricted to Store Owners and Managers.
        </p>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            <h2 className="text-xl sm:text-2xl font-black tracking-tight text-slate-900 dark:text-white flex items-center gap-2">
              <MessageSquare className="w-6 h-6 text-emerald-500" />
              WhatsApp Inbox & Reply
            </h2>
            {totalUnread > 0 && (
              <span className="px-2.5 py-0.5 rounded-full text-xs font-black bg-emerald-500 text-slate-950">
                {totalUnread} unread
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {storeMeta.shortName} • {isLocalMode ? 'Direct Shop Gateway' : 'Cloud Phone Link Live Sync'} • Owner & Manager View
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setFilterMode(filterMode === 'all' ? 'unread' : 'all')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
              filterMode === 'unread'
                ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/40'
                : 'bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800'
            }`}
          >
            {filterMode === 'unread' ? 'Showing Unread Only' : 'All Chats'}
          </button>
          {isLocalMode && (
            <button
              type="button"
              onClick={fetchLocalThreads}
              className="px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800 hover:border-emerald-500/40 flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Refresh
            </button>
          )}
        </div>
      </div>

      {/* Main Split Inbox */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 min-h-[540px]">
        {/* Left: Conversation Threads */}
        <div
          className={`lg:col-span-4 rounded-2xl border overflow-hidden flex flex-col ${
            selectedPhone ? 'hidden lg:flex' : 'flex'
          } ${darkMode ? 'bg-[#0d0e12] border-white/10' : 'bg-white border-slate-200'}`}
        >
          <div className="p-3 border-b border-slate-200 dark:border-white/10">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search customer or phone..."
                className="w-full pl-9 pr-3 py-2 rounded-xl text-xs bg-slate-100 dark:bg-slate-900 text-slate-900 dark:text-white border border-slate-200 dark:border-slate-800 focus:outline-none focus:border-emerald-500"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-white/5 max-h-[540px]">
            {loadingThreads ? (
              <div className="p-8 text-center text-xs text-slate-400">Loading conversations...</div>
            ) : filteredThreads.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400">
                No incoming customer WhatsApp messages recorded yet.
              </div>
            ) : (
              filteredThreads.map((thread) => {
                const active = thread.phone === selectedPhone;
                const unread = Number(thread.unreadCount) || 0;
                return (
                  <button
                    key={thread.phone}
                    type="button"
                    onClick={() => handleSelectThread(thread.phone)}
                    className={`w-full text-left p-3.5 transition flex items-start justify-between gap-2 cursor-pointer ${
                      active
                        ? 'bg-emerald-500/15 border-l-2 border-emerald-500'
                        : 'hover:bg-slate-50 dark:hover:bg-white/[0.03]'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-sm text-slate-900 dark:text-white truncate">
                          {thread.customerName || `+91 ${thread.phone}`}
                        </span>
                        {unread > 0 && (
                          <span className="px-1.5 py-0.5 rounded-full bg-emerald-500 text-slate-950 text-[10px] font-black">
                            {unread}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-400 font-mono mt-0.5">+91 {thread.phone}</div>
                      <p className="text-xs text-slate-600 dark:text-slate-300 truncate mt-1">
                        {thread.lastDirection === 'out' ? 'You: ' : ''}
                        {thread.lastMessage}
                      </p>
                    </div>
                    <span className="text-[10px] text-slate-400 shrink-0">
                      {thread.lastTimestamp
                        ? new Date(thread.lastTimestamp).toLocaleTimeString('en-IN', {
                            hour: '2-digit',
                            minute: '2-digit'
                          })
                        : ''}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right: Active Chat Thread & Reply Composer */}
        <div
          className={`lg:col-span-8 rounded-2xl border overflow-hidden flex flex-col ${
            !selectedPhone ? 'hidden lg:flex' : 'flex'
          } ${darkMode ? 'bg-[#0d0e12] border-white/10' : 'bg-white border-slate-200'}`}
        >
          {!selectedPhone ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
              <div className="w-14 h-14 rounded-2xl bg-emerald-500/10 text-emerald-400 flex items-center justify-center mb-3 border border-emerald-500/20">
                <MessageSquare className="w-7 h-7" />
              </div>
              <h4 className="text-base font-bold text-slate-800 dark:text-white">
                Select a customer chat to view & reply
              </h4>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-sm">
                Every incoming WhatsApp message is captured here automatically so you can reply from the shop PC or Phone Link.
              </p>
            </div>
          ) : (
            <>
              {/* Thread Header */}
              <div className="p-3.5 border-b border-slate-200 dark:border-white/10 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setSelectedPhone('')}
                    className="lg:hidden p-1.5 rounded-lg bg-slate-100 dark:bg-slate-900 text-slate-500"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                  <div className="w-9 h-9 rounded-full bg-emerald-500/15 text-emerald-400 flex items-center justify-center border border-emerald-500/30">
                    <User className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="font-bold text-sm text-slate-900 dark:text-white">
                      {selectedThread?.customerName || 'WhatsApp Customer'}
                    </div>
                    <div className="text-[11px] text-slate-400 font-mono flex items-center gap-1">
                      <Phone className="w-3 h-3" /> +91 {selectedPhone}
                    </div>
                  </div>
                </div>
                <span className="text-[11px] text-emerald-400 flex items-center gap-1 font-semibold">
                  <CircleDot className="w-3 h-3" /> Live Thread
                </span>
              </div>

              {/* Messages List */}
              <div className="flex-1 overflow-y-auto p-4 space-y-3 max-h-[380px] bg-slate-50/50 dark:bg-slate-950/60">
                {messages.length === 0 ? (
                  <div className="text-center text-xs text-slate-400 py-8">No messages in this thread yet.</div>
                ) : (
                  messages.map((m) => {
                    const isOut = m.direction === 'out';
                    return (
                      <div key={m.id} className={`flex ${isOut ? 'justify-end' : 'justify-start'}`}>
                        <div
                          className={`max-w-[82%] rounded-2xl px-3.5 py-2.5 text-xs shadow-xs ${
                            isOut
                              ? 'bg-emerald-600 text-white rounded-br-sm'
                              : darkMode
                                ? 'bg-slate-900 text-slate-100 border border-white/10 rounded-bl-sm'
                                : 'bg-white text-slate-800 border border-slate-200 rounded-bl-sm'
                          }`}
                        >
                          <div className="whitespace-pre-wrap break-words leading-relaxed">{m.body}</div>
                          <div
                            className={`mt-1.5 flex items-center justify-end gap-1.5 text-[10px] ${
                              isOut ? 'text-emerald-100/80' : 'text-slate-400'
                            }`}
                          >
                            {m.source && m.source !== 'whatsapp_inbound' && (
                              <span className="uppercase tracking-wider opacity-75">{m.source.replace(/_/g, ' ')}</span>
                            )}
                            <Clock className="w-2.5 h-2.5" />
                            <span>
                              {m.timestamp
                                ? new Date(m.timestamp).toLocaleTimeString('en-IN', {
                                    hour: '2-digit',
                                    minute: '2-digit'
                                  })
                                : ''}
                            </span>
                            {isOut && <CheckCheck className="w-3 h-3" />}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* Quick Replies */}
              <div className="px-3.5 pt-2.5 pb-1 border-t border-slate-200 dark:border-white/10 flex items-center gap-1.5 overflow-x-auto">
                <Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                {QUICK_REPLIES.map((qr, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setReplyText(qr)}
                    className="shrink-0 px-2.5 py-1 rounded-full text-[11px] bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800 hover:border-emerald-500/40 cursor-pointer truncate max-w-[220px]"
                  >
                    {qr}
                  </button>
                ))}
              </div>

              {/* Status Banner */}
              {statusBanner && (
                <div
                  className={`mx-3.5 mt-2 px-3 py-1.5 rounded-lg text-xs font-medium ${
                    statusBanner.type === 'success'
                      ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                      : 'bg-rose-500/15 text-rose-400 border border-rose-500/30'
                  }`}
                >
                  {statusBanner.text}
                </div>
              )}

              {/* Reply Input */}
              <form onSubmit={handleSendReply} className="p-3.5 flex items-end gap-2">
                <textarea
                  rows={2}
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      handleSendReply();
                    }
                  }}
                  placeholder={`Reply to ${selectedThread?.customerName || selectedPhone} on WhatsApp...`}
                  className="flex-1 rounded-xl px-3.5 py-2.5 text-xs bg-slate-100 dark:bg-slate-900 text-slate-900 dark:text-white border border-slate-200 dark:border-slate-800 focus:outline-none focus:border-emerald-500 resize-none"
                />
                <button
                  type="submit"
                  disabled={!replyText.trim() || sending}
                  className="px-4 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shrink-0"
                >
                  <Send className="w-4 h-4" />
                  <span>{sending ? 'Sending...' : 'Send'}</span>
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

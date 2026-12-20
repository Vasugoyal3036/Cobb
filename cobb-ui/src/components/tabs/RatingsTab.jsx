import React, { useState, useEffect, useMemo } from 'react';
import axios from 'axios';
import { db } from '../../utils/firebase';
import { resolveStoreDocId } from '../../utils/storeTarget';
import { collection, doc, onSnapshot, query, orderBy, limit } from 'firebase/firestore';
import {
  Star,
  RefreshCw,
  Search,
  MessageSquare,
  TrendingUp,
  AlertTriangle,
  CheckCircle,
  ThumbsUp,
  ThumbsDown,
  User,
  Phone,
  Calendar,
  ExternalLink,
  ShieldAlert,
  Send,
  Sparkles,
  Bot,
  ShieldCheck,
  Check,
  X,
  MessageCircle,
  ArrowRight
} from 'lucide-react';

export default function RatingsTab({
  API_BASE = 'http://localhost:5000',
  darkMode = true,
  openCustomerCard,
  activeStore
}) {
  const [ratingsData, setRatingsData] = useState({
    ratings: [],
    summary: { total: 0, average: 0, nps: 0, breakdown: { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 } }
  });
  const [loading, setLoading] = useState(true);
  const [filterStar, setFilterStar] = useState('all'); // 'all', '5', '4', '3', '2', '1', 'grievances'
  const [searchQuery, setSearchQuery] = useState('');
  const [lastRefreshed, setLastRefreshed] = useState(new Date());

  // WhatsApp Review Bot State
  const [botStatus, setBotStatus] = useState(null);
  const [activeView, setActiveView] = useState('ratings'); // 'ratings' | 'polls'
  const [pollFilter, setPollFilter] = useState('all'); // 'all' | 'pending' | 'completed' | 'grievance' | 'expired'
  const [pollSearch, setPollSearch] = useState('');
  const [resendingPhone, setResendingPhone] = useState(null);
  const [isPromptModalOpen, setIsPromptModalOpen] = useState(false);
  const [promptPhone, setPromptPhone] = useState('');
  const [promptName, setPromptName] = useState('');
  const [promptBillNo, setPromptBillNo] = useState('');
  const [promptDelay, setPromptDelay] = useState(0); // 0 = immediate, 30 = 30m
  const [dispatching, setDispatching] = useState(false);
  const [dispatchResult, setDispatchResult] = useState(null);
  const [reminding, setReminding] = useState(false);

  const fetchBotStatus = async () => {
    try {
      const res = await axios.get(`${API_BASE}/api/whatsapp/concierge/reviews/status`, { timeout: 3000 });
      if (res.data) setBotStatus(res.data);
    } catch (e) {
      // ignore offline fallback
    }
  };

  const handleRemindPending = async () => {
    try {
      setReminding(true);
      const res = await axios.post(`${API_BASE}/api/whatsapp/concierge/reviews/remind-pending`);
      fetchBotStatus();
      alert(res.data?.message || 'Review reminder sent to pending survey customers!');
    } catch (err) {
      alert(err.response?.data?.error || err.message || 'Failed to dispatch reminders');
    } finally {
      setReminding(false);
    }
  };

  const handleResendPoll = async (session) => {
    const clean = String(session?.phone || '').replace(/\D/g, '').slice(-10);
    if (clean.length < 10) return;
    try {
      setResendingPhone(clean);
      await axios.post(`${API_BASE}/api/whatsapp/concierge/reviews/send-prompt`, {
        phone: clean,
        customerName: session.customerName || 'Valued Customer',
        billNo: session.billNo || '',
        delayMinutes: 0
      });
      fetchBotStatus();
    } catch (err) {
      alert(err.response?.data?.error || err.message || 'Failed to resend poll');
    } finally {
      setResendingPhone(null);
    }
  };

  const handleSendPrompt = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    const clean = String(promptPhone || '').replace(/\D/g, '').slice(-10);
    if (!clean || clean.length < 10) {
      setDispatchResult({ error: 'Please enter a valid 10-digit mobile number' });
      return;
    }
    try {
      setDispatching(true);
      setDispatchResult(null);
      const res = await axios.post(`${API_BASE}/api/whatsapp/concierge/reviews/send-prompt`, {
        phone: clean,
        customerName: promptName || 'Valued Customer',
        billNo: promptBillNo || '',
        delayMinutes: Number(promptDelay) || 0
      });
      setDispatchResult({
        success: true,
        message: res.data?.message || 'Review survey dispatched successfully via WhatsApp!'
      });
      fetchBotStatus();
      setTimeout(() => {
        setPromptPhone('');
        setPromptName('');
        setPromptBillNo('');
      }, 1500);
    } catch (err) {
      setDispatchResult({
        error: err.response?.data?.error || err.message || 'Failed to dispatch review survey'
      });
    } finally {
      setDispatching(false);
    }
  };

  const fetchRatings = async () => {
    try {
      setLoading(true);
      const res = await axios.get(`${API_BASE}/api/ratings`, { timeout: 4000 });
      if (res.data && res.data.ratings) {
        setRatingsData(res.data);
      }
      fetchBotStatus();
    } catch (e) {
      console.warn('Ratings fetch failed, using offline fallback', e);
    } finally {
      setLoading(false);
      setLastRefreshed(new Date());
    }
  };

  useEffect(() => {
    fetchRatings();
    fetchBotStatus();
    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      fetchRatings();
    }, 15000);
    return () => clearInterval(interval);
  }, [API_BASE]);

  // Real-time Cloud Firestore listener for instant live rating synchronization
  useEffect(() => {
    let unsubDoc = null;
    let unsubCol = null;
    let unsubPollDoc = null;
    const targetStore = resolveStoreDocId(activeStore);
    if (db) {
      try {
        // 0. Sync WhatsApp Poll / Review Bot status & sessions for Phone Link
        const pollDocRef = doc(db, 'stores', targetStore, 'data', 'whatsapp_concierge_reviews_status');
        unsubPollDoc = onSnapshot(pollDocRef, (snap) => {
          if (snap.exists()) {
            const data = snap.data();
            if (data) setBotStatus(prev => ({ ...(prev || {}), ...data }));
          }
        }, () => {});

        // 1. Instant sync from aggregate document stores/{targetStore}/data/ratings
        const docRef = doc(db, 'stores', targetStore, 'data', 'ratings');
        unsubDoc = onSnapshot(docRef, (snap) => {
          if (snap.exists()) {
            const data = snap.data();
            if (data && Array.isArray(data.ratings)) {
              setRatingsData(prev => {
                const existing = prev.ratings || [];
                const mergedMap = new Map();
                existing.forEach(item => mergedMap.set(String(item.id || item.phone), item));
                data.ratings.forEach(item => mergedMap.set(String(item.id || item.phone), item));
                const merged = Array.from(mergedMap.values()).sort((a, b) => new Date(b.timestamp || 0) - new Date(a.timestamp || 0));

                const total = merged.length;
                const avg = total > 0 ? (merged.reduce((sum, r) => sum + (Number(r.rating) || 5), 0) / total).toFixed(1) : 0;
                const promoters = merged.filter(r => (Number(r.rating) || 0) >= 4).length;
                const detractors = merged.filter(r => (Number(r.rating) || 0) <= 2).length;
                const nps = total > 0 ? Math.round(((promoters - detractors) / total) * 100) : 0;

                return {
                  ratings: merged,
                  summary: data.summary || {
                    total,
                    average: parseFloat(avg),
                    nps,
                    breakdown: {
                      5: merged.filter(r => Number(r.rating) === 5).length,
                      4: merged.filter(r => Number(r.rating) === 4).length,
                      3: merged.filter(r => Number(r.rating) === 3).length,
                      2: merged.filter(r => Number(r.rating) === 2).length,
                      1: merged.filter(r => Number(r.rating) === 1).length
                    }
                  }
                };
              });
              setLoading(false);
            }
          }
        }, (err) => {
          console.warn('Firestore ratings doc listener warning:', err.message);
        });

        // 2. Collection listener stores/{targetStore}/ratings
        const q = query(
          collection(db, `stores/${targetStore}/ratings`),
          orderBy('timestamp', 'desc'),
          limit(50)
        );
        unsubCol = onSnapshot(q, (snapshot) => {
          const cloudItems = [];
          snapshot.forEach(docSnap => cloudItems.push({ id: docSnap.id, ...docSnap.data() }));
          if (cloudItems.length > 0) {
            setRatingsData(prev => {
              const existing = prev.ratings || [];
              const mergedMap = new Map();
              existing.forEach(item => mergedMap.set(String(item.id || item.phone), item));
              cloudItems.forEach(item => mergedMap.set(String(item.id || item.phone), item));
              const merged = Array.from(mergedMap.values()).sort((a, b) => new Date(b.timestamp || 0) - new Date(a.timestamp || 0));

              const total = merged.length;
              const avg = total > 0 ? (merged.reduce((sum, r) => sum + (Number(r.rating) || 5), 0) / total).toFixed(1) : 0;
              const promoters = merged.filter(r => (Number(r.rating) || 0) >= 4).length;
              const detractors = merged.filter(r => (Number(r.rating) || 0) <= 2).length;
              const nps = total > 0 ? Math.round(((promoters - detractors) / total) * 100) : 0;

              return {
                ratings: merged,
                summary: {
                  total,
                  average: parseFloat(avg),
                  nps,
                  breakdown: {
                    5: merged.filter(r => Number(r.rating) === 5).length,
                    4: merged.filter(r => Number(r.rating) === 4).length,
                    3: merged.filter(r => Number(r.rating) === 3).length,
                    2: merged.filter(r => Number(r.rating) === 2).length,
                    1: merged.filter(r => Number(r.rating) === 1).length
                  }
                }
              };
            });
            setLoading(false);
          }
        }, (err) => {
          console.warn('Firestore ratings collection listener warning:', err.message);
        });
      } catch (e) {
        console.warn('Firestore ratings sync fallback:', e.message);
      }
    }
    return () => {
      if (unsubDoc) unsubDoc();
      if (unsubCol) unsubCol();
      if (unsubPollDoc) unsubPollDoc();
    };
  }, [activeStore]);

  const summary = ratingsData?.summary || { total: 0, average: 0, nps: 0,
    breakdown: { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 }
  };
  const list = ratingsData?.ratings || [];

  const filteredRatings = useMemo(() => {
    return list.filter(item => {
      // Star filter
      if (filterStar === '5' && item.rating !== 5) return false;
      if (filterStar === '4' && item.rating !== 4) return false;
      if (filterStar === '3' && item.rating !== 3) return false;
      if (filterStar === '2' && item.rating !== 2) return false;
      if (filterStar === '1' && item.rating !== 1) return false;
      if (filterStar === 'grievances' && item.rating > 3) return false;

      // Text search (phone, message, customerName)
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const phoneMatch = String(item.phone || '').toLowerCase().includes(q);
        const msgMatch = String(item.message || '').toLowerCase().includes(q);
        const nameMatch = String(item.customerName || '').toLowerCase().includes(q);
        if (!phoneMatch && !msgMatch && !nameMatch) return false;
      }
      return true;
    });
  }, [list, filterStar, searchQuery]);

  const npsColor =
    summary.nps >= 50
      ? 'text-emerald-400'
      : summary.nps >= 0
      ? 'text-amber-400'
      : 'text-rose-400';

  const npsBadgeBg =
    summary.nps >= 50
      ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
      : summary.nps >= 0
      ? 'bg-amber-500/15 border-amber-500/30 text-amber-300'
      : 'bg-rose-500/15 border-rose-500/30 text-rose-300';

  const npsLabel = summary.total === 0 ? 'No Data' : (summary.nps >= 50 ? 'World-Class' : summary.nps >= 20 ? 'Good' : summary.nps >= 0 ? 'Needs Attention' : 'Critical Detractors');

  const promotersCount = list.filter(r => r.rating >= 4).length;
  const passivesCount = list.filter(r => r.rating === 3).length;
  const detractorsCount = list.filter(r => r.rating <= 2).length;

  const allPollSessions = useMemo(() => {
    const raw = botStatus?.allSessions || botStatus?.recentSessions || [];
    const now = Date.now();
    const TTL_48H = 48 * 60 * 60 * 1000;
    return raw.map(s => {
      const ts = Number(s.updatedAt || s.createdAt || 0);
      const isExpired = s.expired !== undefined ? Boolean(s.expired) : (s.step !== 'completed' && ts > 0 && (now - ts) >= TTL_48H);
      return {
        ...s,
        phone: String(s.phone || '').trim(),
        customerName: String(s.customerName || 'Valued Customer').trim(),
        billNo: String(s.billNo || '').trim(),
        ts,
        isExpired
      };
    }).sort((a, b) => (b.ts || 0) - (a.ts || 0));
  }, [botStatus]);

  const pollStats = useMemo(() => {
    const total = allPollSessions.length;
    const completed = allPollSessions.filter(s => s.step === 'completed').length;
    const grievance = allPollSessions.filter(s => s.step === 'waiting_grievance_detail' && !s.isExpired).length;
    const pending = allPollSessions.filter(s => s.step === 'waiting_rating' && !s.isExpired).length;
    const expired = allPollSessions.filter(s => s.isExpired).length;
    return { total, completed, grievance, pending, expired };
  }, [allPollSessions]);

  const filteredPolls = useMemo(() => {
    return allPollSessions.filter(s => {
      if (pollFilter === 'pending' && !(s.step === 'waiting_rating' && !s.isExpired)) return false;
      if (pollFilter === 'completed' && s.step !== 'completed') return false;
      if (pollFilter === 'grievance' && !(s.step === 'waiting_grievance_detail' && !s.isExpired)) return false;
      if (pollFilter === 'expired' && !s.isExpired) return false;
      if (pollSearch.trim()) {
        const q = pollSearch.toLowerCase().trim();
        const match =
          s.customerName.toLowerCase().includes(q) ||
          s.phone.toLowerCase().includes(q) ||
          s.billNo.toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [allPollSessions, pollFilter, pollSearch]);

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12 animate-fade-in">
      {/* Header Banner */}
      <div className={`p-5 rounded-3xl border flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-xl backdrop-blur-xl ${
        darkMode ? 'bg-gradient-to-r from-slate-900/90 via-amber-950/20 to-slate-900/90 border-amber-500/30 text-white' : 'bg-gradient-to-r from-amber-50 via-white to-amber-50/50 border-amber-200 text-slate-900 shadow-amber-500/5'
      }`}>
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-amber-400 to-orange-500 flex items-center justify-center text-slate-950 shadow-lg shadow-amber-500/30 font-black">
            <Star className="w-6 h-6 fill-slate-950" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-xl font-black tracking-tight">Customer WhatsApp Ratings & NPS</h2>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-amber-500/20 text-amber-400 border border-amber-500/30">
                Live Feedback
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              Automated post-checkout WhatsApp rating ledger, Net Promoter Score (NPS), and 1-3★ owner escalation.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            onClick={fetchRatings}
            disabled={loading}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-all flex items-center gap-2 cursor-pointer active:scale-95 ${
              darkMode
                ? 'bg-slate-800/80 hover:bg-slate-700 border-slate-700 text-slate-200'
                : 'bg-white hover:bg-slate-100 border-slate-300 text-slate-700 shadow-sm'
            }`}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-amber-400' : ''}`} />
            <span>{loading ? 'Refreshing...' : 'Refresh'}</span>
          </button>
          <span className="text-[11px] text-slate-400 hidden sm:inline">
            Updated {lastRefreshed.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
          </span>
        </div>
      </div>

      {/* WhatsApp Review Bot (2-Step Funnel) Control & Health Card */}
      <div className={`p-4 rounded-2xl border transition-all ${
        darkMode ? 'bg-[#0d0e12] border-white/10' : 'bg-white border-slate-200 shadow-sm'
      }`}>
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start sm:items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0">
              <Bot className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-sm font-black tracking-tight">WhatsApp Review Bot Engine</span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  2-Step Funnel Active
                </span>
                {botStatus?.waitingRatingCount > 0 && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-300 border border-amber-500/30">
                    {botStatus.waitingRatingCount} Awaiting Rating
                  </span>
                )}
                {botStatus?.waitingGrievanceCount > 0 && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/15 text-rose-300 border border-rose-500/30">
                    {botStatus.waitingGrievanceCount} In Grievance Recovery
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-400 mt-1">
                <strong className="text-slate-300">Smart Protection:</strong> 4–5★ ratings automatically receive the Google Maps review link, while 1–3★ ratings are intercepted privately to capture grievance reasons and alert store owners.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {botStatus?.waitingRatingCount > 0 && (
              <button
                type="button"
                onClick={handleRemindPending}
                disabled={reminding}
                className={`px-3 py-2 rounded-xl text-xs font-bold border transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50 active:scale-95 ${
                  darkMode ? 'bg-slate-800/80 hover:bg-slate-700/80 border-slate-700 text-slate-200' : 'bg-slate-100 hover:bg-slate-200 border-slate-300 text-slate-800'
                }`}
                title="Send updated prompt with 1-tap reply options to all customers who haven't rated yet"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${reminding ? 'animate-spin' : ''}`} />
                <span>Remind Pending ({botStatus.waitingRatingCount})</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setIsPromptModalOpen(true)}
              className="px-4 py-2 rounded-xl text-xs font-black bg-red-600 hover:bg-red-700 text-white transition-all flex items-center gap-2 cursor-pointer shadow-lg shadow-red-600/30 active:scale-95"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Send Review Survey</span>
            </button>
          </div>
        </div>

        {/* Funnel Flow Visual */}
        <div className={`mt-3.5 pt-3 border-t grid grid-cols-1 md:grid-cols-3 gap-2.5 text-xs ${
          darkMode ? 'border-slate-800/80' : 'border-slate-100'
        }`}>
          <div className={`p-2.5 rounded-xl border flex items-center gap-2.5 ${
            darkMode ? 'bg-slate-900/40 border-slate-800/60 text-slate-300' : 'bg-slate-50 border-slate-200 text-slate-700'
          }`}>
            <span className="w-5 h-5 rounded-full bg-blue-500/20 text-blue-400 flex items-center justify-center font-bold text-[10px]">1</span>
            <span><strong>Prompt:</strong> Asks for 1–5 star rating via WhatsApp</span>
          </div>

          <div className={`p-2.5 rounded-xl border flex items-center gap-2.5 ${
            darkMode ? 'bg-emerald-950/20 border-emerald-500/20 text-emerald-300' : 'bg-emerald-50 border-emerald-200 text-emerald-800'
          }`}>
            <span className="w-5 h-5 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center font-bold text-[10px]">2a</span>
            <span><strong>4–5★ Positive:</strong> 1-Tap Google Maps Review link dispatched</span>
          </div>

          <div className={`p-2.5 rounded-xl border flex items-center gap-2.5 ${
            darkMode ? 'bg-rose-950/20 border-rose-500/20 text-rose-300' : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}>
            <span className="w-5 h-5 rounded-full bg-rose-500/20 text-rose-400 flex items-center justify-center font-bold text-[10px]">2b</span>
            <span><strong>1–3★ Grievance:</strong> Private feedback interception & owner alert</span>
          </div>
        </div>
      </div>

      {/* View Switcher: Customer Ratings vs Sent WhatsApp Polls */}
      <div className={`flex flex-wrap items-center gap-2 p-1.5 rounded-2xl border w-fit ${
        darkMode ? 'bg-[#0d0e12] border-white/10' : 'bg-slate-100 border-slate-200'
      }`}>
        <button
          type="button"
          onClick={() => setActiveView('ratings')}
          className={`px-4 py-2 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center gap-2 ${
            activeView === 'ratings'
              ? 'bg-amber-500 text-slate-950 shadow-md shadow-amber-500/20'
              : darkMode ? 'text-slate-400 hover:text-white' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Star className="w-3.5 h-3.5" />
          <span>Customer Ratings ({list.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveView('polls')}
          className={`px-4 py-2 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center gap-2 ${
            activeView === 'polls'
              ? 'bg-emerald-500 text-slate-950 shadow-md shadow-emerald-500/20'
              : darkMode ? 'text-slate-400 hover:text-white' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <MessageCircle className="w-3.5 h-3.5" />
          <span>Sent Polls & Responses ({pollStats.total})</span>
        </button>
      </div>

      {activeView === 'polls' ? (
        <div className="space-y-4">
          {/* Poll KPI Summary Row */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            {[
              { key: 'all', label: 'Total Sent', count: pollStats.total, cls: 'text-slate-200' },
              { key: 'completed', label: 'Replied', count: pollStats.completed, cls: 'text-emerald-400' },
              { key: 'pending', label: 'Pending (<48h)', count: pollStats.pending, cls: 'text-amber-400' },
              { key: 'grievance', label: 'In Grievance', count: pollStats.grievance, cls: 'text-rose-400' },
              { key: 'expired', label: 'Expired (>48h)', count: pollStats.expired, cls: 'text-slate-400' }
            ].map(k => (
              <button
                key={k.key}
                type="button"
                onClick={() => setPollFilter(k.key)}
                className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer ${
                  pollFilter === k.key
                    ? darkMode ? 'bg-emerald-500/10 border-emerald-500/50' : 'bg-emerald-50 border-emerald-400'
                    : darkMode ? 'bg-[#0f1422] border-slate-800/80 hover:border-slate-700' : 'bg-white border-slate-200 shadow-sm'
                }`}
              >
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">{k.label}</div>
                <div className={`text-2xl font-black mt-1 ${darkMode ? k.cls : 'text-slate-900'}`}>{k.count}</div>
              </button>
            ))}
          </div>

          {/* Search & Filter Bar */}
          <div className={`p-3.5 rounded-2xl border flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 ${
            darkMode ? 'bg-[#0f1422] border-slate-800/80' : 'bg-white border-slate-200 shadow-sm'
          }`}>
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={pollSearch}
                onChange={(e) => setPollSearch(e.target.value)}
                placeholder="Search by customer name, phone, or bill number..."
                className={`w-full pl-9 pr-3 py-2 rounded-xl text-xs border focus:outline-none ${
                  darkMode ? 'bg-slate-900/70 border-slate-800 text-white placeholder-slate-500' : 'bg-slate-50 border-slate-200 text-slate-900'
                }`}
              />
            </div>
            <div className="text-xs text-slate-400 font-semibold shrink-0">
              Showing {filteredPolls.length} of {pollStats.total} polls
            </div>
          </div>

          {/* Sent Polls Table */}
          <div className={`rounded-2xl border overflow-hidden ${
            darkMode ? 'bg-[#0f1422] border-slate-800/80' : 'bg-white border-slate-200 shadow-sm'
          }`}>
            {filteredPolls.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400">
                No WhatsApp poll sessions match your filter.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className={darkMode ? 'bg-slate-900/70 text-slate-400 border-b border-slate-800' : 'bg-slate-50 text-slate-600 border-b border-slate-200'}>
                    <tr>
                      <th className="py-3 px-4 font-bold uppercase tracking-wider">Customer</th>
                      <th className="py-3 px-4 font-bold uppercase tracking-wider">Phone</th>
                      <th className="py-3 px-4 font-bold uppercase tracking-wider">Bill No</th>
                      <th className="py-3 px-4 font-bold uppercase tracking-wider">Sent / Updated</th>
                      <th className="py-3 px-4 font-bold uppercase tracking-wider">Status</th>
                      <th className="py-3 px-4 font-bold uppercase tracking-wider">Rating</th>
                      <th className="py-3 px-4 font-bold uppercase tracking-wider text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className={darkMode ? 'divide-y divide-slate-800/60' : 'divide-y divide-slate-100'}>
                    {filteredPolls.slice(0, 150).map((s, idx) => {
                      const statusBadge =
                        s.step === 'completed'
                          ? { text: 'Replied', cls: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30' }
                          : s.step === 'waiting_grievance_detail' && !s.isExpired
                          ? { text: 'In Grievance', cls: 'bg-rose-500/15 text-rose-400 border-rose-500/30' }
                          : s.isExpired
                          ? { text: 'Expired', cls: 'bg-slate-500/15 text-slate-400 border-slate-500/30' }
                          : { text: 'Pending', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30' };
                      const sentDate = s.ts ? new Date(s.ts).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';
                      return (
                        <tr key={`${s.phone}-${idx}`} className={darkMode ? 'hover:bg-slate-900/40' : 'hover:bg-slate-50'}>
                          <td className="py-2.5 px-4 font-bold">{s.customerName || 'Valued Customer'}</td>
                          <td className="py-2.5 px-4">
                            <button
                              type="button"
                              onClick={() => openCustomerCard && openCustomerCard(s.phone)}
                              className="text-sky-400 hover:underline font-semibold cursor-pointer"
                            >
                              {s.phone}
                            </button>
                          </td>
                          <td className="py-2.5 px-4 text-slate-400">{s.billNo || '—'}</td>
                          <td className="py-2.5 px-4 text-slate-400">{sentDate}</td>
                          <td className="py-2.5 px-4">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${statusBadge.cls}`}>
                              {statusBadge.text}
                            </span>
                          </td>
                          <td className="py-2.5 px-4 font-bold text-amber-400">
                            {s.rating ? `${s.rating} ★` : '—'}
                          </td>
                          <td className="py-2.5 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => handleResendPoll(s)}
                              disabled={resendingPhone === s.phone}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all cursor-pointer disabled:opacity-50 ${
                                darkMode ? 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200' : 'bg-slate-100 hover:bg-slate-200 border-slate-300 text-slate-800'
                              }`}
                            >
                              {resendingPhone === s.phone ? 'Sending...' : 'Resend'}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      ) : (
      <>
      {/* KPI Cards Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* NPS Score */}
        <div className={`p-4 rounded-2xl border transition-all ${
          darkMode ? 'bg-[#0f1422] border-slate-800/80' : 'bg-white border-slate-200 shadow-sm'
        }`}>
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Net Promoter Score (NPS)</span>
            <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase border ${npsBadgeBg}`}>
              {npsLabel}
            </span>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className={`text-3xl font-black ${npsColor}`}>
              {summary.nps > 0 ? `+${summary.nps}` : summary.nps}
            </span>
            <span className="text-xs text-slate-400 font-semibold">/ +100</span>
          </div>
          <div className="mt-2 text-[11px] text-slate-400 flex items-center justify-between">
            <span>Scale: -100 to +100</span>
            <span className="font-bold text-emerald-400">{promotersCount} Promoters</span>
          </div>
        </div>

        {/* Avg Rating */}
        <div className={`p-4 rounded-2xl border transition-all ${
          darkMode ? 'bg-[#0f1422] border-slate-800/80' : 'bg-white border-slate-200 shadow-sm'
        }`}>
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Average Rating</span>
            <div className="flex items-center gap-0.5">
              {[1, 2, 3, 4, 5].map(s => (
                <Star
                  key={s}
                  className={`w-3.5 h-3.5 ${
                    s <= Math.round(Number(summary.average || 5))
                      ? 'fill-amber-400 text-amber-400'
                      : 'text-slate-600'
                  }`}
                />
              ))}
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-3xl font-black text-amber-400">{summary.total > 0 ? summary.average : '0.0'}</span>
            <span className="text-xs text-slate-400 font-semibold">out of 5.0</span>
          </div>
          <p className="mt-2 text-[11px] text-slate-400">
            Across <strong className="text-slate-200">{summary.total} total verified</strong> WhatsApp replies
          </p>
        </div>

        {/* Sentiment Distribution */}
        <div className={`p-4 rounded-2xl border transition-all ${
          darkMode ? 'bg-[#0f1422] border-slate-800/80' : 'bg-white border-slate-200 shadow-sm'
        }`}>
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block mb-2">
            Customer Sentiment
          </span>
          <div className="space-y-1.5 mt-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-emerald-400 font-bold flex items-center gap-1">
                <ThumbsUp className="w-3 h-3" /> Promoters (4-5★)
              </span>
              <span className="font-bold text-slate-200">{promotersCount}</span>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-amber-400 font-bold flex items-center gap-1">
                <Star className="w-3 h-3" /> Passives (3★)
              </span>
              <span className="font-bold text-slate-200">{passivesCount}</span>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-rose-400 font-bold flex items-center gap-1">
                <ThumbsDown className="w-3 h-3" /> Detractors (1-2★)
              </span>
              <span className="font-bold text-rose-400">{detractorsCount}</span>
            </div>
          </div>
        </div>

        {/* Low-Star Escalation Card */}
        <div className={`p-4 rounded-2xl border transition-all ${
          detractorsCount > 0 || passivesCount > 0
            ? darkMode
              ? 'bg-rose-950/20 border-rose-500/30'
              : 'bg-rose-50 border-rose-200'
            : darkMode
            ? 'bg-[#0f1422] border-slate-800/80'
            : 'bg-white border-slate-200 shadow-sm'
        }`}>
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Owner Escalation</span>
            <ShieldAlert className={`w-4 h-4 ${detractorsCount > 0 ? 'text-rose-400 animate-pulse' : 'text-slate-400'}`} />
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className={`text-3xl font-black ${detractorsCount > 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
              {detractorsCount + passivesCount}
            </span>
            <span className="text-xs text-slate-400 font-semibold">reviews ≤ 3★</span>
          </div>
          <p className="mt-2 text-[11px] text-slate-400">
            {detractorsCount > 0
              ? 'Auto-forwarded to Owner phones via WhatsApp for quick recovery.'
              : 'Zero active critical grievances. Store service rating is spotless!'}
          </p>
        </div>
      </div>

      {/* Star Breakdown Chart & Fast Filters */}
      <div className={`p-5 rounded-2xl border ${
        darkMode ? 'bg-[#0f1422] border-slate-800/80' : 'bg-white border-slate-200 shadow-sm'
      }`}>
        <h3 className="text-xs font-black uppercase tracking-wider text-slate-400 mb-3.5">
          Star Distribution & Breakdown
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
          {[5, 4, 3, 2, 1].map(star => {
            const count = summary.breakdown[star] || 0;
            const pct = summary.total > 0 ? Math.round((count / summary.total) * 100) : 0;
            const barColor = star >= 4 ? 'bg-amber-400' : star === 3 ? 'bg-orange-400' : 'bg-rose-500';
            const isSelected = filterStar === String(star);

            return (
              <button
                key={star}
                type="button"
                onClick={() => setFilterStar(isSelected ? 'all' : String(star))}
                className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                  isSelected
                    ? darkMode
                      ? 'bg-amber-500/15 border-amber-500/50 ring-1 ring-amber-500/50'
                      : 'bg-amber-50 border-amber-400 ring-1 ring-amber-400'
                    : darkMode
                    ? 'bg-slate-900/60 hover:bg-slate-800/80 border-slate-800'
                    : 'bg-slate-50 hover:bg-slate-100 border-slate-200'
                }`}
              >
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-black text-amber-400 flex items-center gap-1">
                    {star} <Star className="w-3 h-3 fill-amber-400 inline" />
                  </span>
                  <span className="text-[11px] font-bold text-slate-300">
                    {count} <span className="text-[10px] text-slate-500">({pct}%)</span>
                  </span>
                </div>
                <div className={`h-2 rounded-full overflow-hidden ${darkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                  <div
                    className={`h-full rounded-full ${barColor} transition-all duration-700`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Reviews Ledger & Search */}
      <div className={`rounded-2xl border overflow-hidden ${
        darkMode ? 'bg-[#0f1422] border-slate-800/80' : 'bg-white border-slate-200 shadow-sm'
      }`}>
        {/* Filter bar */}
        <div className={`p-4 border-b flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
          darkMode ? 'border-slate-800 bg-slate-900/40' : 'border-slate-200 bg-slate-50/50'
        }`}>
          {/* Pills */}
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              onClick={() => setFilterStar('all')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                filterStar === 'all'
                  ? 'bg-blue-600 text-white shadow-sm'
                  : darkMode
                  ? 'bg-slate-800/60 text-slate-400 hover:text-white'
                  : 'bg-white text-slate-600 hover:text-slate-900 border border-slate-200'
              }`}
            >
              All Reviews ({list.length})
            </button>
            <button
              onClick={() => setFilterStar('5')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1 ${
                filterStar === '5'
                  ? 'bg-amber-600 text-white shadow-sm'
                  : darkMode
                  ? 'bg-slate-800/60 text-slate-400 hover:text-white'
                  : 'bg-white text-slate-600 hover:text-slate-900 border border-slate-200'
              }`}
            >
              5★ ({summary.breakdown[5] || 0})
            </button>
            <button
              onClick={() => setFilterStar('4')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1 ${
                filterStar === '4'
                  ? 'bg-amber-600 text-white shadow-sm'
                  : darkMode
                  ? 'bg-slate-800/60 text-slate-400 hover:text-white'
                  : 'bg-white text-slate-600 hover:text-slate-900 border border-slate-200'
              }`}
            >
              4★ ({summary.breakdown[4] || 0})
            </button>
            <button
              onClick={() => setFilterStar('3')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1 ${
                filterStar === '3'
                  ? 'bg-orange-600 text-white shadow-sm'
                  : darkMode
                  ? 'bg-slate-800/60 text-slate-400 hover:text-white'
                  : 'bg-white text-slate-600 hover:text-slate-900 border border-slate-200'
              }`}
            >
              3★ ({summary.breakdown[3] || 0})
            </button>
            <button
              onClick={() => setFilterStar('grievances')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                filterStar === 'grievances'
                  ? 'bg-rose-600 text-white shadow-sm'
                  : darkMode
                  ? 'bg-rose-950/40 text-rose-300 hover:text-white border border-rose-500/30'
                  : 'bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200'
              }`}
            >
              <AlertTriangle className="w-3 h-3" />
              <span>Grievances ≤ 3★ ({detractorsCount + passivesCount})</span>
            </button>
          </div>

          {/* Search box */}
          <div className="relative sm:w-72">
            <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-slate-400" />
            <input
              type="text"
              placeholder="Search phone or review text..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className={`w-full pl-9 pr-3 py-1.5 text-xs rounded-xl border focus:outline-none transition-all ${
                darkMode
                  ? 'bg-slate-800/80 border-slate-700 text-white placeholder-slate-500 focus:border-amber-400'
                  : 'bg-white border-slate-300 text-slate-900 placeholder-slate-400 focus:border-amber-500'
              }`}
            />
          </div>
        </div>

        {/* Reviews list */}
        <div className="p-4 space-y-3">
          {filteredRatings.length === 0 ? (
            <div className="py-16 text-center">
              <Star className="w-10 h-10 text-slate-600 mx-auto mb-2 opacity-40" />
              <p className="text-sm font-bold text-slate-400">No ratings found matching this filter</p>
              <p className="text-xs text-slate-500 mt-1">
                When customers reply with 1–5 on WhatsApp, reviews appear here instantly.
              </p>
            </div>
          ) : (
            filteredRatings.map((review, idx) => {
              const isGrievance = review.rating <= 3 || review.category === 'grievance';
              const cleanPhone = String(review.phone || '').replace(/\D/g, '');

              return (
                <div
                  key={review.id || `${review.phone}-${review.timestamp}-${idx}`}
                  className={`p-4 rounded-xl border transition-all ${
                    isGrievance
                      ? darkMode
                        ? 'bg-rose-950/15 border-rose-500/30 hover:border-rose-500/50'
                        : 'bg-rose-50/50 border-rose-200 hover:border-rose-300'
                      : darkMode
                      ? 'bg-slate-900/50 border-slate-800 hover:border-slate-700'
                      : 'bg-slate-50 border-slate-200/80 hover:border-slate-300'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    {/* Left: Star rating + Customer info */}
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        {/* Stars */}
                        <div className="flex items-center gap-0.5">
                          {[1, 2, 3, 4, 5].map(s => (
                            <Star
                              key={s}
                              className={`w-3.5 h-3.5 ${
                                s <= review.rating
                                  ? isGrievance
                                    ? 'fill-rose-400 text-rose-400'
                                    : 'fill-amber-400 text-amber-400'
                                  : 'text-slate-600'
                              }`}
                            />
                          ))}
                        </div>

                        {/* Rating number */}
                        <span className={`text-xs font-black ${isGrievance ? 'text-rose-400' : 'text-amber-400'}`}>
                          {review.rating}.0★
                        </span>

                        {/* Category tag */}
                        <span className={`px-2 py-0.5 rounded text-[9.5px] font-black uppercase tracking-wider border ${
                          isGrievance
                            ? 'bg-rose-500/20 text-rose-300 border-rose-500/30'
                            : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
                        }`}>
                          {isGrievance ? 'Detractor / Issue' : 'Promoter'}
                        </span>

                        {/* Timestamp */}
                        <span className="text-[10px] text-slate-400 flex items-center gap-1">
                          <Calendar className="w-3 h-3" />
                          {review.timestamp ? new Date(review.timestamp).toLocaleString() : 'Just now'}
                        </span>
                      </div>

                      {/* Phone & Name */}
                      <div className="flex items-center gap-2 text-xs font-bold text-slate-300">
                        <Phone className="w-3.5 h-3.5 text-slate-400" />
                        <span>{review.phone}</span>
                        {review.customerName && (
                          <span className="text-slate-400 font-normal">({review.customerName})</span>
                        )}
                        {review.billNo && (
                          <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-slate-800 text-slate-300">
                            Bill #{review.billNo}
                          </span>
                        )}
                      </div>

                      {/* Feedback message */}
                      <p className="text-xs text-slate-200 mt-1 font-medium italic">
                        "{review.comment || review.message || (review.rating >= 4 ? "Positive shopping experience" : "Needs attention")}"
                      </p>
                    </div>

                    {/* Right: Action Buttons */}
                    <div className="flex items-center gap-2 shrink-0">
                      {/* View Profile */}
                      {typeof openCustomerCard === 'function' && review.phone && (
                        <button
                          type="button"
                          onClick={() => openCustomerCard({ Phone: review.phone, FirstName: review.customerName || 'Customer' })}
                          className={`px-2.5 py-1.5 rounded-lg text-xs font-bold border transition-all flex items-center gap-1.5 cursor-pointer ${
                            darkMode
                              ? 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200'
                              : 'bg-white hover:bg-slate-100 border-slate-300 text-slate-700 shadow-sm'
                          }`}
                          title="Open Customer Profile & Purchase History"
                        >
                          <User className="w-3 h-3" />
                          <span>Profile</span>
                        </button>
                      )}

                      {/* WhatsApp Reply */}
                      {cleanPhone && (
                        <a
                          href={`https://wa.me/91${cleanPhone}?text=${encodeURIComponent(
                            isGrievance
                              ? `Dear Customer, we received your feedback regarding your recent visit to Cobb. We sincerely apologize for the inconvenience and would love to resolve this for you right away.`
                              : `Dear Customer, thank you so much for your 5-star rating at Cobb! We look forward to serving you again soon.`
                          )}`}
                          target="_blank"
                          rel="noreferrer"
                          className="px-2.5 py-1.5 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white transition-all flex items-center gap-1.5 cursor-pointer shadow-sm"
                          title="Reply directly to customer via WhatsApp"
                        >
                          <Send className="w-3 h-3" />
                          <span>WhatsApp</span>
                        </a>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
      </>
      )}

      {/* Send Review Prompt Modal */}
      {isPromptModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm animate-fade-in">
          <div
            className={`w-full max-w-md p-6 rounded-3xl border shadow-2xl transition-all ${
              darkMode ? 'bg-[#0f1422] border-slate-800 text-white' : 'bg-white border-slate-200 text-slate-900'
            }`}
          >
            <div className="flex items-center justify-between pb-4 border-b border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-amber-500/20 border border-amber-500/30 text-amber-400 flex items-center justify-center font-black">
                  <Star className="w-5 h-5 fill-amber-400" />
                </div>
                <div>
                  <h3 className="text-base font-black">Dispatch Review Bot Survey</h3>
                  <p className="text-[11px] text-slate-400">Trigger interactive WhatsApp checkbox poll & survey</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsPromptModalOpen(false);
                  setDispatchResult(null);
                }}
                className={`p-1.5 rounded-lg border transition-all cursor-pointer ${
                  darkMode ? 'bg-slate-800 border-slate-700 text-slate-400 hover:text-white' : 'bg-slate-100 border-slate-200 text-slate-600 hover:text-slate-900'
                }`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSendPrompt} className="mt-4 space-y-3.5">
              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1">
                  Customer Mobile Number <span className="text-rose-400">*</span>
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-2.5 text-xs text-slate-500 font-bold">+91</span>
                  <input
                    type="tel"
                    required
                    maxLength={10}
                    placeholder="9876543210"
                    value={promptPhone}
                    onChange={(e) => setPromptPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
                    className={`w-full pl-11 pr-3 py-2 text-xs rounded-xl border focus:outline-none transition-all ${
                      darkMode
                        ? 'bg-slate-900 border-slate-700 text-white placeholder-slate-500 focus:border-amber-400'
                        : 'bg-slate-50 border-slate-300 text-slate-900 placeholder-slate-400 focus:border-amber-500'
                    }`}
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1">
                  Customer Name (Optional)
                </label>
                <input
                  type="text"
                  placeholder="Customer Name (Optional)"
                  value={promptName}
                  onChange={(e) => setPromptName(e.target.value)}
                  className={`w-full px-3 py-2 text-xs rounded-xl border focus:outline-none transition-all ${
                    darkMode
                      ? 'bg-slate-900 border-slate-700 text-white placeholder-slate-500 focus:border-amber-400'
                      : 'bg-slate-50 border-slate-300 text-slate-900 placeholder-slate-400 focus:border-amber-500'
                  }`}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1">
                    Bill / Invoice #
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. 10452"
                    value={promptBillNo}
                    onChange={(e) => setPromptBillNo(e.target.value)}
                    className={`w-full px-3 py-2 text-xs rounded-xl border focus:outline-none transition-all ${
                      darkMode
                        ? 'bg-slate-900 border-slate-700 text-white placeholder-slate-500 focus:border-amber-400'
                        : 'bg-slate-50 border-slate-300 text-slate-900 placeholder-slate-400 focus:border-amber-500'
                    }`}
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1">
                    Dispatch Timing
                  </label>
                  <select
                    value={promptDelay}
                    onChange={(e) => setPromptDelay(Number(e.target.value))}
                    className={`w-full px-3 py-2 text-xs rounded-xl border focus:outline-none transition-all cursor-pointer ${
                      darkMode
                        ? 'bg-slate-900 border-slate-700 text-white focus:border-amber-400'
                        : 'bg-slate-50 border-slate-300 text-slate-900 focus:border-amber-500'
                    }`}
                  >
                    <option value={0}>Send Immediately</option>
                    <option value={15}>In 15 Minutes</option>
                    <option value={30}>In 30 Minutes (Standard)</option>
                    <option value={60}>In 1 Hour</option>
                  </select>
                </div>
              </div>

              {dispatchResult && (
                <div
                  className={`p-3 rounded-xl text-xs font-bold flex items-center gap-2 ${
                    dispatchResult.success
                      ? 'bg-emerald-500/15 border border-emerald-500/30 text-emerald-300'
                      : 'bg-rose-500/15 border border-rose-500/30 text-rose-300'
                  }`}
                >
                  {dispatchResult.success ? <Check className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
                  <span>{dispatchResult.message || dispatchResult.error}</span>
                </div>
              )}

              <div className="pt-2 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setIsPromptModalOpen(false);
                    setDispatchResult(null);
                  }}
                  className={`px-4 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                    darkMode ? 'bg-slate-800 border-slate-700 text-slate-300 hover:text-white' : 'bg-slate-100 border-slate-200 text-slate-700 hover:text-slate-900'
                  }`}
                >
                  Cancel
                </button>

                <button
                  type="submit"
                  disabled={dispatching || !promptPhone}
                  className="px-5 py-2 rounded-xl text-xs font-black bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-slate-950 transition-all flex items-center gap-2 cursor-pointer shadow-lg shadow-amber-500/20 disabled:opacity-50 active:scale-95"
                >
                  {dispatching ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>Dispatching...</span>
                    </>
                  ) : (
                    <>
                      <Send className="w-3.5 h-3.5" />
                      <span>Dispatch Survey</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

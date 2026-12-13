import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Building2,
  RefreshCw,
  Receipt,
  Wallet,
  Smartphone,
  ExternalLink,
  Truck,
  ArrowLeft,
  Clock,
  Users,
  AlertTriangle,
  Search,
  BarChart3,
  Flame,
  ShieldAlert,
  TrendingUp,
  TrendingDown,
  X
} from 'lucide-react';
import { db, authPromise } from '../utils/firebase';
import { doc, getDoc, onSnapshot, collection, query, orderBy, limit } from 'firebase/firestore';
import { PUNDRI_STORE_ID, NIGDHU_STORE_ID, PUNDRI_PHONE_LINK, NIGDHU_PHONE_LINK } from '../utils/storeTarget';

const BRANCHES = [
  {
    id: PUNDRI_STORE_ID,
    shortName: 'Pundri',
    name: 'Cobb Pundri',
    subtitle: 'Flagship Branch',
    badgeClass: 'bg-sky-500/20 text-sky-300 border-sky-400/40',
    accentBarClass: 'bg-sky-400',
    dotClass: 'bg-sky-400',
    link: PUNDRI_PHONE_LINK
  },
  {
    id: NIGDHU_STORE_ID,
    shortName: 'Nigdhu',
    name: 'Cobb Nigdhu',
    subtitle: 'Opp Gurudwara, Nigdhu',
    badgeClass: 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40',
    accentBarClass: 'bg-emerald-400',
    dotClass: 'bg-emerald-400',
    link: NIGDHU_PHONE_LINK
  }
];

function formatINR(value) {
  return `₹${Math.round(Number(value) || 0).toLocaleString('en-IN')}`;
}

function formatCompactINR(value) {
  const num = Number(value) || 0;
  if (num >= 100000) return `₹${(num / 100000).toFixed(1)}L`;
  if (num >= 1000) return `₹${(num / 1000).toFixed(1)}k`;
  return `₹${Math.round(num)}`;
}

function toMillis(ts) {
  if (!ts) return 0;
  if (typeof ts.toMillis === 'function') return ts.toMillis();
  if (typeof ts.seconds === 'number') return ts.seconds * 1000;
  const parsed = Date.parse(ts);
  return Number.isNaN(parsed) ? 0 : parsed;
}

function toLocalDateKey(input) {
  if (!input) return '';
  if (typeof input === 'string' && /^\d{4}-\d{2}-\d{2}/.test(input)) {
    return input.slice(0, 10);
  }
  const d = new Date(input);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function formatRelativeTime(ms) {
  if (!ms) return 'Waiting for sync';
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return new Date(ms).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
}

function formatHourLabel(hourNum) {
  const h = Number(hourNum);
  if (Number.isNaN(h)) return '';
  const suffix = h >= 12 ? 'PM' : 'AM';
  const twelve = h % 12 || 12;
  return `${twelve} ${suffix}`;
}

function computePctDelta(current, previous) {
  const prev = Number(previous) || 0;
  if (prev <= 0) return null;
  return Math.round(((Number(current) - prev) / prev) * 100);
}

function computePaymentMode(bill) {
  const cash = Number(bill.CashAmount || 0);
  const upi = Number(bill.UpiAmount || 0);
  const card = Number(bill.CardAmount || 0);
  if (cash > 0 && (upi > 0 || card > 0)) return 'Split';
  if (upi > 0 && card > 0) return 'Split';
  if (upi > 0) return 'UPI';
  if (card > 0) return 'Card';
  if (cash > 0) return 'Cash';
  return bill.PaymentMode || 'Cash';
}

function extractBranchMetrics(snapshot) {
  const root = snapshot?.root || {};
  const overview = snapshot?.overview || {};
  const config = snapshot?.config || {};
  const expenses = snapshot?.expenses || {};
  const pendingTags = snapshot?.pendingTags || {};
  const leaderboard = snapshot?.leaderboard || {};
  const hourly = Array.isArray(snapshot?.hourly) ? snapshot.hourly : [];
  const dailyMonth = Array.isArray(snapshot?.dailyMonth) ? snapshot.dailyMonth : [];
  const cancelledBills = Array.isArray(snapshot?.cancelledBills) ? snapshot.cancelledBills : [];

  const today = overview.today || {};
  const sales = Number(today.TotalSales ?? root.currentRevenue ?? 0);
  const bills = Number(today.BillCount ?? root.walkins ?? 0);
  const cash = Number(today.CashAmount || 0);
  const upi = Number(today.UPIAmount || today.UpiAmount || 0);
  const card = Number(today.CardAmount || 0);
  const digital = upi + card > 0 ? upi + card : Math.max(0, sales - cash);
  const aov = bills > 0 ? Math.round(sales / bills) : 0;

  const yesterdaySales = Number(overview.yesterday?.TotalSales ?? root.previousRevenue ?? 0);
  const yesterdayBills = Number(overview.yesterday?.BillCount || 0);
  const weekSales = Number(overview.thisWeek?.TotalSales || 0);
  const monthSales = Number(overview.thisMonth?.TotalSales || 0);
  const monthBills = Number(overview.thisMonth?.BillCount || 0);
  const lastMonthSales = Number(overview.lastMonth?.TotalSales || 0);

  const dailyTarget = Number(config.operatingExpenses?.dailyTargetSales || 0);
  const monthlyTarget = Number(config.operatingExpenses?.monthlyTargetSales || 0);
  const todayExpenses = Number(expenses.summary?.totalAmount ?? expenses.totalAmount ?? 0);
  const estNetCash = Math.max(0, cash - todayExpenses);

  const rawPending = Array.isArray(pendingTags.items) ? pendingTags.items : (Array.isArray(pendingTags.tags) ? pendingTags.tags : []);
  const activePendingCount = rawPending.filter(t => !t.isBilled && t.status !== 'billed').length;

  const staffList = Array.isArray(leaderboard.items) ? leaderboard.items : (Array.isArray(leaderboard.leaderboard) ? leaderboard.leaderboard : []);
  const topStaff = staffList[0] || null;

  // Peak rush hour today
  let peakHour = null;
  for (const row of hourly) {
    const rev = Number(row.TotalRevenue || row.TotalSales || 0);
    if (!peakHour || rev > peakHour.revenue) {
      peakHour = {
        hour: formatHourLabel(row.SaleHour ?? row.hour),
        revenue: rev,
        bills: Number(row.TotalBills || row.BillCount || 0)
      };
    }
  }

  // Daily sales map (YYYY-MM-DD -> revenue)
  const dailyMap = {};
  for (const row of dailyMonth) {
    const dk = toLocalDateKey(row.SaleDate || row.date);
    if (dk) dailyMap[dk] = Number(row.TotalSales || 0);
  }
  const todayKey = toLocalDateKey(new Date());
  if (todayKey && sales > 0) {
    dailyMap[todayKey] = sales;
  }

  const todayCancelledCount = cancelledBills.filter(c => toLocalDateKey(c.BillTime || c.BillDate) === todayKey).length;

  const lastSyncMs = Math.max(
    toMillis(overview.lastUpdated),
    toMillis(root.lastHeartbeat),
    toMillis(root.lastUpdated)
  );
  const isRecentlyOnline = root.status === 'online' || (lastSyncMs > 0 && (Date.now() - lastSyncMs) < 10 * 60 * 1000);

  return {
    hasData: Boolean(snapshot?.overview || snapshot?.root),
    sales,
    bills,
    cash,
    upi,
    card,
    digital,
    aov,
    yesterdaySales,
    yesterdayBills,
    dayDeltaPct: computePctDelta(sales, yesterdaySales),
    weekSales,
    monthSales,
    monthBills,
    lastMonthSales,
    dailyTarget,
    monthlyTarget,
    todayExpenses,
    estNetCash,
    activePendingCount,
    topStaff,
    peakHour: peakHour && peakHour.revenue > 0 ? peakHour : null,
    dailyMap,
    cancelledBills,
    todayCancelledCount,
    lastSyncMs,
    isRecentlyOnline,
    liveBills: Array.isArray(snapshot?.liveBills) ? snapshot.liveBills : []
  };
}

export default function HeadquartersPage({ onClose }) {
  const [branchSnapshots, setBranchSnapshots] = useState({
    [PUNDRI_STORE_ID]: {},
    [NIGDHU_STORE_ID]: {}
  });
  const [ibtList, setIbtList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [autoSyncEnabled, setAutoSyncEnabled] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [sectionTab, setSectionTab] = useState('overview'); // 'overview' | 'bills' | 'operations'
  const [billBranchFilter, setBillBranchFilter] = useState('ALL'); // 'ALL' | PUNDRI_STORE_ID | NIGDHU_STORE_ID
  const [billSearch, setBillSearch] = useState('');

  const extractListData = useCallback((d, fallback = []) => (
    Array.isArray(d?.items) ? d.items : (Array.isArray(d) ? d : fallback)
  ), []);

  const updateBranchSlice = useCallback((storeId, key, value) => {
    setBranchSnapshots(prev => ({
      ...prev,
      [storeId]: {
        ...(prev[storeId] || {}),
        [key]: value
      }
    }));
  }, []);

  const loadAllBranches = useCallback(async (isManual = false) => {
    if (!db) {
      setErrorMsg('Cloud connection not configured.');
      setLoading(false);
      return;
    }
    if (isManual) setRefreshing(true);
    setErrorMsg('');

    try {
      if (authPromise) await authPromise;
      await Promise.all(
        BRANCHES.map(async (branch) => {
          const [
            rootSnap,
            overSnap,
            cfgSnap,
            expSnap,
            pendSnap,
            lbSnap,
            liveSnap,
            hourlySnap,
            dailyMonthSnap,
            cancelledSnap
          ] = await Promise.allSettled([
            getDoc(doc(db, 'stores', branch.id)),
            getDoc(doc(db, 'stores', branch.id, 'data', 'sales_overview')),
            getDoc(doc(db, 'stores', branch.id, 'data', 'store_config')),
            getDoc(doc(db, 'stores', branch.id, 'data', 'expenses_today')),
            getDoc(doc(db, 'stores', branch.id, 'data', 'pending-tags')),
            getDoc(doc(db, 'stores', branch.id, 'data', 'staff_leaderboard')),
            getDoc(doc(db, 'stores', branch.id, 'data', 'sales_live')),
            getDoc(doc(db, 'stores', branch.id, 'data', 'analytics_hourly')),
            getDoc(doc(db, 'stores', branch.id, 'data', 'sales_daily-month')),
            getDoc(doc(db, 'stores', branch.id, 'data', 'sales_cancelled'))
          ]);

          const extractItems = (res, fallback) => {
            if (res.status !== 'fulfilled' || !res.value.exists()) return fallback;
            return extractListData(res.value.data(), fallback);
          };

          setBranchSnapshots(prev => ({
            ...prev,
            [branch.id]: {
              ...(prev[branch.id] || {}),
              root: rootSnap.status === 'fulfilled' && rootSnap.value.exists() ? rootSnap.value.data() : prev[branch.id]?.root || null,
              overview: overSnap.status === 'fulfilled' && overSnap.value.exists() ? overSnap.value.data() : prev[branch.id]?.overview || null,
              config: cfgSnap.status === 'fulfilled' && cfgSnap.value.exists() ? cfgSnap.value.data() : prev[branch.id]?.config || null,
              expenses: expSnap.status === 'fulfilled' && expSnap.value.exists() ? expSnap.value.data() : prev[branch.id]?.expenses || null,
              pendingTags: pendSnap.status === 'fulfilled' && pendSnap.value.exists() ? pendSnap.value.data() : prev[branch.id]?.pendingTags || null,
              leaderboard: lbSnap.status === 'fulfilled' && lbSnap.value.exists() ? lbSnap.value.data() : prev[branch.id]?.leaderboard || null,
              liveBills: extractItems(liveSnap, prev[branch.id]?.liveBills || []),
              hourly: extractItems(hourlySnap, prev[branch.id]?.hourly || []),
              dailyMonth: extractItems(dailyMonthSnap, prev[branch.id]?.dailyMonth || []),
              cancelledBills: extractItems(cancelledSnap, prev[branch.id]?.cancelledBills || [])
            }
          }));
        })
      );
    } catch (err) {
      setErrorMsg(err?.message || 'Could not load headquarters data.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [extractListData]);

  useEffect(() => {
    loadAllBranches(false);
    if (!db) return undefined;

    const unsubs = [];
    let cancelled = false;

    (async () => {
      try {
        if (authPromise) await authPromise;
        if (cancelled) return;

        const docSlices = [
          { docId: 'sales_overview', slice: 'overview', isList: false },
          { docId: 'expenses_today', slice: 'expenses', isList: false },
          { docId: 'pending-tags', slice: 'pendingTags', isList: false },
          { docId: 'sales_live', slice: 'liveBills', isList: true },
          { docId: 'sales_cancelled', slice: 'cancelledBills', isList: true },
          { docId: 'analytics_hourly', slice: 'hourly', isList: true }
        ];

        for (const branch of BRANCHES) {
          unsubs.push(onSnapshot(doc(db, 'stores', branch.id), (snap) => {
            if (snap.exists()) updateBranchSlice(branch.id, 'root', snap.data());
          }, () => {}));

          for (const { docId, slice, isList } of docSlices) {
            unsubs.push(onSnapshot(doc(db, 'stores', branch.id, 'data', docId), (snap) => {
              if (!snap.exists()) return;
              const raw = snap.data();
              updateBranchSlice(branch.id, slice, isList ? extractListData(raw, []) : raw);
            }, () => {}));
          }
        }

        const ibtQuery = query(collection(db, 'ibt_requests'), orderBy('timestamp', 'desc'), limit(25));
        unsubs.push(onSnapshot(ibtQuery, (snap) => {
          setIbtList(snap.docs.map(d => ({ id: d.id, ...d.data() })));
        }, () => {}));
      } catch (e) {}
    })();

    return () => {
      cancelled = true;
      unsubs.forEach(fn => { try { fn(); } catch (e) {} });
    };
  }, [loadAllBranches, updateBranchSlice, extractListData]);

  useEffect(() => {
    if (!autoSyncEnabled) return undefined;
    const timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      loadAllBranches(false);
    }, 30000);
    return () => clearInterval(timer);
  }, [autoSyncEnabled, loadAllBranches]);

  const pundri = useMemo(() => extractBranchMetrics(branchSnapshots[PUNDRI_STORE_ID]), [branchSnapshots]);
  const nigdhu = useMemo(() => extractBranchMetrics(branchSnapshots[NIGDHU_STORE_ID]), [branchSnapshots]);

  const combined = useMemo(() => {
    const totalSales = pundri.sales + nigdhu.sales;
    const totalBills = pundri.bills + nigdhu.bills;
    const totalCash = pundri.cash + nigdhu.cash;
    const totalDigital = pundri.digital + nigdhu.digital;
    const totalMonth = pundri.monthSales + nigdhu.monthSales;
    const totalMonthTarget = pundri.monthlyTarget + nigdhu.monthlyTarget;
    const totalYesterday = pundri.yesterdaySales + nigdhu.yesterdaySales;
    const totalExpenses = pundri.todayExpenses + nigdhu.todayExpenses;
    const netCash = pundri.estNetCash + nigdhu.estNetCash;
    const totalCancelledToday = pundri.todayCancelledCount + nigdhu.todayCancelledCount;
    const totalPendingTags = pundri.activePendingCount + nigdhu.activePendingCount;
    const pundriShare = totalSales > 0 ? Math.round((pundri.sales / totalSales) * 100) : 50;
    const nigdhuShare = totalSales > 0 ? (100 - pundriShare) : 50;

    return {
      totalSales,
      totalBills,
      totalCash,
      totalDigital,
      totalMonth,
      totalMonthTarget,
      totalYesterday,
      dayDeltaPct: computePctDelta(totalSales, totalYesterday),
      totalExpenses,
      netCash,
      totalCancelledToday,
      totalPendingTags,
      aov: totalBills > 0 ? Math.round(totalSales / totalBills) : 0,
      pundriShare,
      nigdhuShare
    };
  }, [pundri, nigdhu]);

  // 7-day trend combining Pundri + Nigdhu dailyMap
  const sevenDayTrend = useMemo(() => {
    const days = [];
    const now = new Date();
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(now.getDate() - i);
      const key = toLocalDateKey(d);
      const pVal = pundri.dailyMap[key] || 0;
      const nVal = nigdhu.dailyMap[key] || 0;
      days.push({
        key,
        label: i === 0 ? 'Today' : d.toLocaleDateString('en-IN', { weekday: 'short' }),
        pundri: pVal,
        nigdhu: nVal,
        total: pVal + nVal
      });
    }
    const maxDayTotal = Math.max(1, ...days.map(d => d.total));
    return { days, maxDayTotal };
  }, [pundri.dailyMap, nigdhu.dailyMap]);

  const filteredBills = useMemo(() => {
    const tagged = [
      ...pundri.liveBills.map(b => ({ ...b, branch: BRANCHES[0] })),
      ...nigdhu.liveBills.map(b => ({ ...b, branch: BRANCHES[1] }))
    ];
    const q = billSearch.trim().toLowerCase();
    return tagged
      .filter(b => billBranchFilter === 'ALL' || b.branch.id === billBranchFilter)
      .filter(b => {
        if (!q) return true;
        const text = `${b.BillNumber || b.CM_NO || ''} ${b.CustomerName || b.FirstName || ''} ${b.Phone || ''} ${b.Salesperson || ''}`.toLowerCase();
        return text.includes(q);
      })
      .sort((a, b) => toMillis(b.BillTime || b.BillDate) - toMillis(a.BillTime || a.BillDate))
      .slice(0, sectionTab === 'bills' ? 30 : 10);
  }, [pundri.liveBills, nigdhu.liveBills, billBranchFilter, billSearch, sectionTab]);

  const activeIbtItems = useMemo(
    () => ibtList.filter(item => !item.status || ['active', 'pending', 'in_transit'].includes(String(item.status).toLowerCase())),
    [ibtList]
  );

  const recentCancelledAll = useMemo(() => {
    return [
      ...pundri.cancelledBills.map(c => ({ ...c, branch: BRANCHES[0] })),
      ...nigdhu.cancelledBills.map(c => ({ ...c, branch: BRANCHES[1] }))
    ]
      .sort((a, b) => toMillis(b.BillTime || b.BillDate) - toMillis(a.BillTime || a.BillDate))
      .slice(0, 12);
  }, [pundri.cancelledBills, nigdhu.cancelledBills]);

  return (
    <div className="min-h-screen bg-[#07090E] text-white pb-14">
      {/* Sticky HQ Header */}
      <header className="sticky top-0 z-30 bg-[#090B10]/95 border-b border-white/15 backdrop-blur-md">
        <div className="max-w-5xl mx-auto px-4 py-3.5 space-y-3">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-3">
              {onClose && (
                <button
                  type="button"
                  onClick={onClose}
                  className="p-2 rounded-xl bg-[#12151C] border border-white/15 text-neutral-200 hover:text-white cursor-pointer"
                  title="Back to Store App"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
              )}
              <div className="w-10 h-10 rounded-xl bg-amber-500/20 border border-amber-400/40 flex items-center justify-center shrink-0">
                <Building2 className="w-5 h-5 text-amber-300" />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h1 className="text-base sm:text-lg font-black tracking-tight text-white">
                    COBB <span className="text-amber-400">HEADQUARTERS</span>
                  </h1>
                  <span className="px-2 py-0.5 rounded-md text-[11px] font-black uppercase tracking-wider bg-emerald-500/20 text-emerald-300 border border-emerald-400/40">
                    Both Branches Live
                  </span>
                </div>
                <p className="text-xs font-medium text-neutral-300">
                  Cobb Pundri + Cobb Nigdhu • Executive Brief
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => setAutoSyncEnabled(prev => !prev)}
                className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-all ${
                  autoSyncEnabled
                    ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200 hover:bg-emerald-500/25'
                    : 'bg-[#12151C] border-white/20 text-neutral-300 hover:bg-[#191D28]'
                }`}
                title="Toggle automatic 30-second refresh and live cloud sync"
              >
                <span className={`w-2 h-2 rounded-full ${autoSyncEnabled ? 'bg-emerald-400 animate-pulse' : 'bg-neutral-500'}`} />
                <span>{autoSyncEnabled ? 'Auto-Sync 30s' : 'Auto-Sync Paused'}</span>
              </button>
              <button
                type="button"
                onClick={() => loadAllBranches(true)}
                disabled={refreshing}
                className="px-3.5 py-2 rounded-xl bg-[#12151C] hover:bg-[#191D28] border border-white/20 text-xs font-bold text-white flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                <span>{refreshing ? 'Syncing...' : 'Refresh'}</span>
              </button>
              <a
                href={PUNDRI_PHONE_LINK}
                target="_blank"
                rel="noreferrer"
                className="px-3 py-2 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/35 text-xs font-bold text-sky-200 flex items-center gap-1"
              >
                <span>Pundri</span>
                <ExternalLink className="w-3 h-3" />
              </a>
              <a
                href={NIGDHU_PHONE_LINK}
                target="_blank"
                rel="noreferrer"
                className="px-3 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/35 text-xs font-bold text-emerald-200 flex items-center gap-1"
              >
                <span>Nigdhu</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          </div>

          {/* HQ Section Switcher */}
          <div className="flex items-center gap-2 overflow-x-auto pb-0.5 scrollbar-none">
            {[
              { id: 'overview', label: 'Overview & Branches', icon: BarChart3 },
              { id: 'bills', label: `Live Bills (${pundri.liveBills.length + nigdhu.liveBills.length})`, icon: Receipt },
              { id: 'operations', label: `Transfers & Voids (${activeIbtItems.length + recentCancelledAll.length})`, icon: Truck }
            ].map((tab) => {
              const Icon = tab.icon;
              const isActive = sectionTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSectionTab(tab.id)}
                  className={`shrink-0 px-3.5 py-2 rounded-xl text-xs font-extrabold flex items-center gap-1.5 transition-all cursor-pointer ${
                    isActive
                      ? 'bg-amber-400 text-black shadow-sm'
                      : 'bg-[#12151C] text-neutral-300 border border-white/10 hover:text-white'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 pt-5 space-y-5">
        {errorMsg && (
          <div className="p-4 rounded-2xl bg-rose-500/15 border border-rose-400/40 text-rose-200 text-sm font-medium">
            {errorMsg}
          </div>
        )}

        {/* Alert Watch Banner (Void / Pending Transfers) */}
        {(combined.totalCancelledToday > 0 || activeIbtItems.length > 0) && sectionTab === 'overview' && (
          <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-400/35 flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2.5 text-xs sm:text-sm font-bold text-amber-200 flex-wrap">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
              {combined.totalCancelledToday > 0 && (
                <span>{combined.totalCancelledToday} Void/Cancelled bill(s) today</span>
              )}
              {combined.totalCancelledToday > 0 && activeIbtItems.length > 0 && <span>•</span>}
              {activeIbtItems.length > 0 && (
                <span>{activeIbtItems.length} Unbilled Inter-Branch stock piece(s)</span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setSectionTab('operations')}
              className="px-3 py-1.5 rounded-lg bg-amber-400 text-black text-xs font-black cursor-pointer"
            >
              Inspect Details
            </button>
          </div>
        )}

        {sectionTab === 'overview' && (
          <>
            {/* Combined Both-Branches Hero Summary */}
            <section className="p-5 sm:p-6 rounded-3xl bg-[#101218] border border-white/15 space-y-4">
              <div className="flex items-start justify-between gap-4 flex-wrap">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-extrabold uppercase tracking-wider text-amber-300">
                      Combined Today (Pundri + Nigdhu)
                    </span>
                    {combined.dayDeltaPct !== null && (
                      <span className={`px-2 py-0.5 rounded-full text-[11px] font-black inline-flex items-center gap-1 border ${
                        combined.dayDeltaPct >= 0
                          ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40'
                          : 'bg-rose-500/20 text-rose-300 border-rose-400/40'
                      }`}>
                        {combined.dayDeltaPct >= 0 ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
                        <span>{combined.dayDeltaPct >= 0 ? `+${combined.dayDeltaPct}%` : `${combined.dayDeltaPct}%`} vs Yesterday</span>
                      </span>
                    )}
                  </div>
                  <div className="text-3xl sm:text-4xl font-black text-white mt-1 tabular-nums">
                    {loading && !pundri.hasData && !nigdhu.hasData ? 'Loading...' : formatINR(combined.totalSales)}
                  </div>
                  <div className="text-sm text-neutral-300 mt-1">
                    {combined.totalBills} Bills today • Avg Bill {formatINR(combined.aov)} • Est Net Cash {formatINR(combined.netCash)}
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 w-full sm:w-auto">
                  <div className="p-3 rounded-2xl bg-[#161922] border border-white/10">
                    <div className="text-[11px] font-bold uppercase text-neutral-400">This Month</div>
                    <div className="text-base font-black text-white mt-0.5 tabular-nums">{formatINR(combined.totalMonth)}</div>
                  </div>
                  <div className="p-3 rounded-2xl bg-[#161922] border border-white/10">
                    <div className="text-[11px] font-bold uppercase text-neutral-400">Yesterday</div>
                    <div className="text-base font-black text-neutral-100 mt-0.5 tabular-nums">{formatINR(combined.totalYesterday)}</div>
                  </div>
                  <div className="p-3 rounded-2xl bg-[#161922] border border-white/10 col-span-2 sm:col-span-1">
                    <div className="text-[11px] font-bold uppercase text-neutral-400">Today Expenses</div>
                    <div className="text-base font-black text-rose-300 mt-0.5 tabular-nums">{formatINR(combined.totalExpenses)}</div>
                  </div>
                </div>
              </div>

              {/* Payment Split & Branch Share */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div className="p-3.5 rounded-2xl bg-[#161922] border border-white/10 flex items-center justify-between text-xs sm:text-sm">
                  <span className="flex items-center gap-1.5 font-bold text-emerald-300">
                    <Wallet className="w-4 h-4" /> Cash: {formatINR(combined.totalCash)}
                  </span>
                  <span className="flex items-center gap-1.5 font-bold text-sky-300">
                    <Smartphone className="w-4 h-4" /> UPI / Card: {formatINR(combined.totalDigital)}
                  </span>
                </div>

                <div className="p-3.5 rounded-2xl bg-[#161922] border border-white/10 space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-bold">
                    <span className="text-sky-300">Pundri {combined.pundriShare}%</span>
                    <span className="text-emerald-300">Nigdhu {combined.nigdhuShare}%</span>
                  </div>
                  <div className="w-full h-2.5 rounded-full bg-emerald-500/40 overflow-hidden flex">
                    <div
                      className="h-full bg-sky-400 transition-all duration-500"
                      style={{ width: `${combined.pundriShare}%` }}
                    />
                  </div>
                </div>
              </div>
            </section>

            {/* 7-Day Combined Trend Bars */}
            {sevenDayTrend.days.some(d => d.total > 0) && (
              <section className="p-5 rounded-3xl bg-[#101218] border border-white/15 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <h3 className="text-sm font-black text-white flex items-center gap-2">
                    <BarChart3 className="w-4 h-4 text-amber-400" />
                    <span>7-Day Branch Sales Trend</span>
                  </h3>
                  <div className="flex items-center gap-3 text-[11px] font-bold">
                    <span className="flex items-center gap-1.5 text-sky-300">
                      <span className="w-2.5 h-2.5 rounded-sm bg-sky-400" /> Pundri
                    </span>
                    <span className="flex items-center gap-1.5 text-emerald-300">
                      <span className="w-2.5 h-2.5 rounded-sm bg-emerald-400" /> Nigdhu
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-7 gap-2 items-end h-36 pt-4">
                  {sevenDayTrend.days.map((day) => {
                    const totalH = Math.max(4, Math.round((day.total / sevenDayTrend.maxDayTotal) * 100));
                    const pPct = day.total > 0 ? Math.round((day.pundri / day.total) * 100) : 50;
                    const nPct = day.total > 0 ? (100 - pPct) : 50;
                    return (
                      <div key={day.key} className="flex flex-col items-center gap-1.5 h-full justify-end">
                        <div className="text-[10px] font-bold text-neutral-300 tabular-nums">
                          {day.total > 0 ? formatCompactINR(day.total) : '₹0'}
                        </div>
                        <div
                          className="w-full max-w-[36px] rounded-t-lg overflow-hidden flex flex-col bg-white/5"
                          style={{ height: `${totalH}%` }}
                          title={`${day.label}: Pundri ${formatINR(day.pundri)} + Nigdhu ${formatINR(day.nigdhu)}`}
                        >
                          <div className="w-full bg-emerald-400" style={{ height: `${nPct}%` }} />
                          <div className="w-full bg-sky-400" style={{ height: `${pPct}%` }} />
                        </div>
                        <div className={`text-[11px] font-bold ${day.label === 'Today' ? 'text-amber-300' : 'text-neutral-400'}`}>
                          {day.label}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Side-by-Side Branch Brief Cards */}
            <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {[
                { meta: BRANCHES[0], m: pundri },
                { meta: BRANCHES[1], m: nigdhu }
              ].map(({ meta, m }) => {
                const targetPct = m.dailyTarget > 0 ? Math.min(100, Math.round((m.sales / m.dailyTarget) * 100)) : 0;
                return (
                  <div
                    key={meta.id}
                    className="p-5 rounded-3xl bg-[#101218] border border-white/15 space-y-4 flex flex-col justify-between"
                  >
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <h2 className="text-lg font-black text-white">{meta.name}</h2>
                            <span className={`px-2 py-0.5 rounded-lg text-[11px] font-black border ${meta.badgeClass}`}>
                              {meta.shortName}
                            </span>
                          </div>
                          <p className="text-xs text-neutral-400 mt-0.5">{meta.subtitle}</p>
                        </div>

                        <div className="text-right">
                          <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold border ${
                            m.isRecentlyOnline
                              ? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/35'
                              : 'bg-neutral-800 text-neutral-300 border-white/10'
                          }`}>
                            <span className={`w-2 h-2 rounded-full ${m.isRecentlyOnline ? 'bg-emerald-400 animate-pulse' : 'bg-neutral-500'}`} />
                            <span>{formatRelativeTime(m.lastSyncMs)}</span>
                          </span>
                        </div>
                      </div>

                      {/* Primary Sales & Bills */}
                      <div className="p-4 rounded-2xl bg-[#161922] border border-white/10 flex items-baseline justify-between gap-3">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="text-[11px] font-bold uppercase text-neutral-400">Today's Sales</span>
                            {m.dayDeltaPct !== null && (
                              <span className={`text-[11px] font-black ${m.dayDeltaPct >= 0 ? 'text-emerald-300' : 'text-rose-300'}`}>
                                {m.dayDeltaPct >= 0 ? `+${m.dayDeltaPct}%` : `${m.dayDeltaPct}%`}
                              </span>
                            )}
                          </div>
                          <div className="text-2xl sm:text-3xl font-black text-white mt-0.5 tabular-nums">
                            {formatINR(m.sales)}
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="text-sm font-black text-amber-300">{m.bills} Bills</div>
                          <div className="text-xs text-neutral-300">Avg {formatINR(m.aov)}</div>
                        </div>
                      </div>

                      {/* Target Bar */}
                      {m.dailyTarget > 0 && (
                        <div className="space-y-1">
                          <div className="flex justify-between text-xs font-bold">
                            <span className="text-neutral-300">Daily Target ({formatINR(m.dailyTarget)})</span>
                            <span className={targetPct >= 100 ? 'text-emerald-300' : 'text-amber-300'}>{targetPct}%</span>
                          </div>
                          <div className="w-full h-2 rounded-full bg-white/10 overflow-hidden">
                            <div className={`h-full ${meta.accentBarClass}`} style={{ width: `${targetPct}%` }} />
                          </div>
                        </div>
                      )}

                      {/* Payment Split */}
                      <div className="grid grid-cols-3 gap-2 text-center">
                        <div className="p-2.5 rounded-xl bg-[#161922] border border-white/10">
                          <div className="text-[11px] font-bold text-neutral-400">Cash</div>
                          <div className="text-xs sm:text-sm font-black text-emerald-300 mt-0.5">{formatINR(m.cash)}</div>
                        </div>
                        <div className="p-2.5 rounded-xl bg-[#161922] border border-white/10">
                          <div className="text-[11px] font-bold text-neutral-400">UPI</div>
                          <div className="text-xs sm:text-sm font-black text-sky-300 mt-0.5">{formatINR(m.upi)}</div>
                        </div>
                        <div className="p-2.5 rounded-xl bg-[#161922] border border-white/10">
                          <div className="text-[11px] font-bold text-neutral-400">Card</div>
                          <div className="text-xs sm:text-sm font-black text-purple-300 mt-0.5">{formatINR(m.card)}</div>
                        </div>
                      </div>

                      {/* Operational Brief */}
                      <div className="grid grid-cols-2 gap-2 text-xs">
                        <div className="p-3 rounded-xl bg-[#161922] border border-white/10 flex items-center justify-between">
                          <span className="text-neutral-400 font-semibold">Yesterday</span>
                          <span className="font-black text-white">{formatINR(m.yesterdaySales)}</span>
                        </div>
                        <div className="p-3 rounded-xl bg-[#161922] border border-white/10 flex items-center justify-between">
                          <span className="text-neutral-400 font-semibold">This Month</span>
                          <span className="font-black text-white">{formatINR(m.monthSales)}</span>
                        </div>
                        <div className="p-3 rounded-xl bg-[#161922] border border-white/10 flex items-center justify-between">
                          <span className="text-neutral-400 font-semibold">Net Cash Est.</span>
                          <span className="font-black text-emerald-300">{formatINR(m.estNetCash)}</span>
                        </div>
                        <div className="p-3 rounded-xl bg-[#161922] border border-white/10 flex items-center justify-between">
                          <span className="text-neutral-400 font-semibold">Pending Tags</span>
                          <span className="font-black text-amber-300">{m.activePendingCount}</span>
                        </div>
                      </div>

                      {m.peakHour && (
                        <div className="px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-400/25 flex items-center justify-between text-xs">
                          <span className="text-amber-200 flex items-center gap-1.5 font-semibold">
                            <Flame className="w-3.5 h-3.5 text-amber-400" />
                            Peak Rush: <strong>{m.peakHour.hour}</strong>
                          </span>
                          <span className="font-black text-amber-300">
                            {formatINR(m.peakHour.revenue)} ({m.peakHour.bills} bills)
                          </span>
                        </div>
                      )}

                      {m.topStaff && (
                        <div className="px-3 py-2 rounded-xl bg-white/5 border border-white/10 flex items-center justify-between text-xs">
                          <span className="text-neutral-300 flex items-center gap-1.5 font-semibold">
                            <Users className="w-3.5 h-3.5 text-amber-300" />
                            Top Staff: <strong className="text-white">{m.topStaff.Salesperson || m.topStaff.name}</strong>
                          </span>
                          <span className="font-black text-emerald-300">
                            {formatINR(m.topStaff.TotalSales || m.topStaff.totalSales || 0)}
                          </span>
                        </div>
                      )}
                    </div>

                    <a
                      href={meta.link}
                      target="_blank"
                      rel="noreferrer"
                      className="w-full py-2.5 px-4 rounded-xl bg-[#161922] hover:bg-[#1E2330] border border-white/15 text-xs font-bold text-white flex items-center justify-center gap-1.5 transition-all"
                    >
                      <span>Open Full {meta.name} App</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                );
              })}
            </section>
          </>
        )}

        {/* Merged Live Bills Section (Shown in Overview bottom AND dedicated Bills tab) */}
        {(sectionTab === 'overview' || sectionTab === 'bills') && (
          <section className="p-5 rounded-3xl bg-[#101218] border border-white/15 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h3 className="text-sm sm:text-base font-black text-white flex items-center gap-2">
                <Receipt className="w-4 h-4 text-amber-400" />
                <span>Latest Bills Across Both Branches</span>
              </h3>

              <div className="flex items-center gap-1.5 flex-wrap">
                {[
                  { id: 'ALL', label: 'All Branches' },
                  { id: PUNDRI_STORE_ID, label: 'Pundri Only' },
                  { id: NIGDHU_STORE_ID, label: 'Nigdhu Only' }
                ].map(f => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setBillBranchFilter(f.id)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-bold cursor-pointer transition-all ${
                      billBranchFilter === f.id
                        ? 'bg-amber-400 text-black'
                        : 'bg-[#161922] text-neutral-300 border border-white/10 hover:text-white'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            {sectionTab === 'bills' && (
              <div className="relative">
                <Search className="w-4 h-4 text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={billSearch}
                  onChange={(e) => setBillSearch(e.target.value)}
                  placeholder="Search customer, bill no, mobile, or staff..."
                  className="w-full pl-10 pr-9 py-2.5 rounded-xl bg-[#161922] border border-white/15 text-sm text-white placeholder-neutral-400 focus:outline-none focus:border-amber-400"
                />
                {billSearch && (
                  <button
                    type="button"
                    onClick={() => setBillSearch('')}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-white cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            )}

            {filteredBills.length === 0 ? (
              <div className="p-6 text-center text-sm text-neutral-400">
                No live bills match the current filter.
              </div>
            ) : (
              <div className="divide-y divide-white/10">
                {filteredBills.map((bill, idx) => {
                  const amt = Math.round(Number(bill.Amount || bill.NET_AMOUNT || 0));
                  const billNo = String(bill.BillNumber || bill.CM_NO || 'N/A').trim();
                  const cust = (bill.CustomerName || bill.FirstName || '').trim() || 'Walk-in';
                  const pay = computePaymentMode(bill);
                  const staff = bill.Salesperson || 'Staff';
                  const timeMs = toMillis(bill.BillTime || bill.BillDate);
                  const timeLabel = timeMs
                    ? new Date(timeMs).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })
                    : '';
                  const discPct = Number(bill.DiscountPercent || 0);

                  return (
                    <div
                      key={`${bill.branch.id}-${bill.BillId || billNo}-${idx}`}
                      className="py-3 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className={`px-2 py-0.5 rounded-md text-[10px] font-black uppercase border ${bill.branch.badgeClass}`}>
                            {bill.branch.shortName}
                          </span>
                          <span className="text-sm font-black text-white truncate">{cust}</span>
                          <span className="text-xs font-mono text-neutral-400">#{billNo}</span>
                          {discPct >= 30 && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-black bg-amber-500/20 text-amber-300 border border-amber-400/30">
                              {discPct}% OFF
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-neutral-400">
                          {pay} • {staff}{timeLabel ? ` • ${timeLabel}` : ''}
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <div className="text-base font-black text-emerald-300 tabular-nums">{formatINR(amt)}</div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* Transfers & Voids Watch Tab */}
        {sectionTab === 'operations' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Inter-Branch Transfers */}
            <section className="p-5 rounded-3xl bg-[#101218] border border-white/15 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm sm:text-base font-black text-white flex items-center gap-2">
                  <Truck className="w-4 h-4 text-amber-400" />
                  <span>Active Inter-Branch Stock ({activeIbtItems.length})</span>
                </h3>
              </div>

              {activeIbtItems.length === 0 ? (
                <div className="p-6 text-center text-sm text-neutral-400">
                  No unbilled stock currently in transit between Pundri & Nigdhu.
                </div>
              ) : (
                <div className="space-y-2">
                  {activeIbtItems.map((item) => (
                    <div key={item.id} className="p-3 rounded-2xl bg-[#161922] border border-white/10 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-black text-white truncate">
                          {item.itemName || item.articleNo || item.barcode}
                        </span>
                        <span className="px-2 py-0.5 rounded text-[10px] font-black uppercase bg-amber-500/20 text-amber-300 border border-amber-400/30 shrink-0">
                          {item.directionLabel || item.direction || 'Transfer'}
                        </span>
                      </div>
                      <div className="text-xs text-neutral-400 flex items-center justify-between">
                        <span>
                          #{item.barcode || item.articleNo} {item.size ? `• Size ${item.size}` : ''} {item.color ? `• ${item.color}` : ''}
                        </span>
                        {item.mrp ? <span className="font-bold text-neutral-200">{formatINR(item.mrp)}</span> : null}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Void / Cancelled Bills Watch */}
            <section className="p-5 rounded-3xl bg-[#101218] border border-white/15 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm sm:text-base font-black text-white flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 text-rose-400" />
                  <span>Cancelled / Void Watch (7 Days)</span>
                </h3>
              </div>

              {recentCancelledAll.length === 0 ? (
                <div className="p-6 text-center text-sm text-neutral-400">
                  No cancelled bills recorded across either branch in the last 7 days.
                </div>
              ) : (
                <div className="space-y-2">
                  {recentCancelledAll.map((c, idx) => (
                    <div key={`${c.branch.id}-${c.BillId || c.BillNumber}-${idx}`} className="p-3 rounded-2xl bg-[#161922] border border-rose-500/25 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className={`px-2 py-0.5 rounded text-[10px] font-black uppercase border ${c.branch.badgeClass}`}>
                            {c.branch.shortName}
                          </span>
                          <span className="text-xs font-mono font-bold text-white">#{c.BillNumber || 'N/A'}</span>
                        </div>
                        <div className="text-xs text-neutral-400 truncate mt-0.5">
                          {(c.CustomerName || c.FirstName || '').trim() || 'Walk-in'}
                        </div>
                      </div>
                      <span className="text-sm font-black text-rose-300 shrink-0">{formatINR(c.Amount)}</span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}
      </main>
    </div>
  );
}

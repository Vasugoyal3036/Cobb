import React, { useState, useEffect, useMemo } from 'react';
import {
  Building2,
  TrendingUp,
  Receipt,
  Users,
  ArrowRightLeft,
  ArrowUpRight,
  ShieldCheck,
  CheckCircle2,
  Clock,
  Sparkles,
  Zap,
  MapPin,
  RefreshCw,
  Wallet,
  Smartphone,
  CreditCard,
  Truck,
  Award,
  ChevronRight,
  BarChart3,
  Layers,
  ArrowDownRight,
  ExternalLink,
  SlidersHorizontal,
  Flame
} from 'lucide-react';
import { db } from '../../utils/firebase';
import { doc, getDoc, setDoc, collection, query, onSnapshot, orderBy, limit } from 'firebase/firestore';
import { useAuth, AVAILABLE_STORES } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { PUNDRI_STORE_ID, NIGDHU_STORE_ID, isStoreSiteLocked, getPhoneLinkUrl } from '../../utils/storeTarget';
import { computeRebalanceOpportunities, unwrapDocArray } from '../../utils/multiStoreAggregator';

/**
 * MultiStoreFleetMatrix
 * Side-by-Side Operational & Financial Benchmarks: Cobb Pundri (Main) vs Cobb Nigdhu (Branch 2)
 */
export default function MultiStoreFleetMatrix({
  darkMode = true,
  formatCurrency = (v) => `₹${Number(v || 0).toLocaleString('en-IN')}`,
  overviewStats = {},
  hourlySales = [],
  liveBills = [],
  DAILY_TARGET = 100000,
  activeStore = 'DEMO_STORE_001',
  setActiveTab
}) {
  const { switchStore, isStoreLocked: authStoreLocked } = useAuth();
  const isStoreLocked = authStoreLocked ?? isStoreSiteLocked();
  const { addToast } = useToast();

  const [loadingBranches, setLoadingBranches] = useState(true);
  const [branch1Data, setBranch1Data] = useState(null);
  const [branch2Data, setBranch2Data] = useState(null);
  const [branch1Hourly, setBranch1Hourly] = useState([]);
  const [branch2Hourly, setBranch2Hourly] = useState([]);
  const [branch1Status, setBranch1Status] = useState(null);
  const [branch2Status, setBranch2Status] = useState(null);
  const [rebalanceRecommendations, setRebalanceRecommendations] = useState([]);
  const [rebalanceLoading, setRebalanceLoading] = useState(true);
  const [ibtTransfers, setIbtTransfers] = useState([]);
  const [isSubmittingIbt, setIsSubmittingIbt] = useState(false);
  const [selectedBenchmarkTab, setSelectedBenchmarkTab] = useState('overview'); // 'overview' | 'hourly' | 'rebalance'

  // --- 1 & 2. Subscribe to real Firestore telemetry for BOTH Pundri (DEMO_STORE_001) and Nigdhu (STORE_NIGDHU_002) ---
  useEffect(() => {
    if (!db) {
      setLoadingBranches(false);
      setRebalanceLoading(false);
      return;
    }

    const unsubs = [
      onSnapshot(doc(db, 'stores', PUNDRI_STORE_ID, 'data', 'sales_overview'), (snap) => {
        if (snap.exists()) setBranch1Data(snap.data());
        setLoadingBranches(false);
      }, () => setLoadingBranches(false)),
      onSnapshot(doc(db, 'stores', NIGDHU_STORE_ID, 'data', 'sales_overview'), (snap) => {
        if (snap.exists()) setBranch2Data(snap.data());
        setLoadingBranches(false);
      }, () => setLoadingBranches(false)),
      onSnapshot(doc(db, 'stores', PUNDRI_STORE_ID, 'data', 'analytics_hourly'), (snap) => {
        if (snap.exists()) setBranch1Hourly(unwrapDocArray(snap.data()));
      }, () => {}),
      onSnapshot(doc(db, 'stores', NIGDHU_STORE_ID, 'data', 'analytics_hourly'), (snap) => {
        if (snap.exists()) setBranch2Hourly(unwrapDocArray(snap.data()));
      }, () => {}),
      onSnapshot(doc(db, 'stores', PUNDRI_STORE_ID, 'data', 'system_status'), (snap) => {
        if (snap.exists()) setBranch1Status(snap.data());
      }, () => {}),
      onSnapshot(doc(db, 'stores', NIGDHU_STORE_ID, 'data', 'system_status'), (snap) => {
        if (snap.exists()) setBranch2Status(snap.data());
      }, () => {}),
    ];

    // Fetch inventories once to compute real cross-store rebalance opportunities
    Promise.allSettled([
      getDoc(doc(db, 'stores', PUNDRI_STORE_ID, 'data', 'inventory')),
      getDoc(doc(db, 'stores', PUNDRI_STORE_ID, 'data', 'inventory_master')),
      getDoc(doc(db, 'stores', NIGDHU_STORE_ID, 'data', 'inventory')),
      getDoc(doc(db, 'stores', NIGDHU_STORE_ID, 'data', 'inventory_master')),
    ])
      .then(([p1, p2, n1, n2]) => {
        const pItems = [
          ...(p1.status === 'fulfilled' && p1.value.exists() ? unwrapDocArray(p1.value.data()) : []),
          ...(p2.status === 'fulfilled' && p2.value.exists() ? unwrapDocArray(p2.value.data()) : []),
        ];
        const nItems = [
          ...(n1.status === 'fulfilled' && n1.value.exists() ? unwrapDocArray(n1.value.data()) : []),
          ...(n2.status === 'fulfilled' && n2.value.exists() ? unwrapDocArray(n2.value.data()) : []),
        ];
        setRebalanceRecommendations(computeRebalanceOpportunities(pItems, nItems));
      })
      .finally(() => setRebalanceLoading(false));

    const renderBranchStatusBadge = (statusDoc, branchData, storeIdLabel, awaitingText) => {
    const isOffline = statusDoc?.isOnline === false;
    const isSqlDegraded = !isOffline && statusDoc?.dbHealthy === false;
    const isWaQr = !isOffline && !isSqlDegraded && statusDoc?.waStatus === 'awaiting_qr';
    const textCls = isOffline
      ? 'text-rose-500'
      : (isSqlDegraded || isWaQr)
        ? 'text-amber-400'
        : branchData
          ? 'text-emerald-500'
          : 'text-amber-400';
    const dotCls = isOffline
      ? 'bg-rose-400'
      : (isSqlDegraded || isWaQr)
        ? 'bg-amber-400 animate-pulse'
        : branchData
          ? 'bg-emerald-400 animate-pulse'
          : 'bg-amber-400';
    const label = !branchData
      ? awaitingText
      : isOffline
        ? 'POS Offline'
        : isSqlDegraded
          ? 'SQL Degraded'
          : isWaQr
            ? 'WA QR Needed'
            : 'Cloud Live';
    return (
      <div className="flex flex-col items-end">
        <span className={`text-[10px] font-bold flex items-center gap-1 ${textCls}`}>
          <span className={`w-2 h-2 rounded-full ${dotCls}`} />
          <span>{label}</span>
        </span>
        <span className="text-[10px] text-slate-400 mt-0.5">
          ID: {storeIdLabel}{statusDoc?.totalSkusSynced ? ` • ${Number(statusDoc.totalSkusSynced).toLocaleString('en-IN')} SKUs` : ''}
        </span>
      </div>
    );
  };

  return () => {
      unsubs.forEach((u) => {
        try { u(); } catch {}
      });
    };
  }, []);

  // Store 1 (Pundri): prefer live Firestore branch1Data, or prop fallback ONLY when focused directly on Pundri
  const effectiveS1 = branch1Data || (activeStore === PUNDRI_STORE_ID ? overviewStats : null);
  const store1Sales = Number(effectiveS1?.today?.TotalSales || 0);
  const store1Bills = Number(effectiveS1?.today?.BillCount || 0);
  const store1Cash = Number(effectiveS1?.today?.CashAmount || 0);
  const store1Digital = Math.max(0, store1Sales - store1Cash);
  const store1Aov = store1Bills > 0 ? Math.round(store1Sales / store1Bills) : 0;
  const store1Target = Number(effectiveS1?.today?.Target || DAILY_TARGET || 75000);
  const store1Progress = Math.min(100, store1Target > 0 ? Math.round((store1Sales / store1Target) * 100) : 0);

  // Store 2 (Nigdhu): strictly real synced data (zero fake 0.62x estimates)
  const effectiveS2 = branch2Data || (activeStore === NIGDHU_STORE_ID ? overviewStats : null);
  const store2Sales = Number(effectiveS2?.today?.TotalSales || 0);
  const store2Bills = Number(effectiveS2?.today?.BillCount || 0);
  const store2Cash = Number(effectiveS2?.today?.CashAmount || 0);
  const store2Digital = Math.max(0, store2Sales - store2Cash);
  const store2Aov = store2Bills > 0 ? Math.round(store2Sales / store2Bills) : 0;
  const store2Target = Number(effectiveS2?.today?.Target || 50000);
  const store2Progress = Math.min(100, store2Target > 0 ? Math.round((store2Sales / store2Target) * 100) : 0);

  // Combined Fleet Aggregates
  const fleetTotalSales = store1Sales + store2Sales;
  const fleetTotalBills = store1Bills + store2Bills;
  const fleetTotalTarget = store1Target + store2Target;
  const fleetCombinedProgress = Math.min(100, fleetTotalTarget > 0 ? Math.round((fleetTotalSales / fleetTotalTarget) * 100) : 0);
  const fleetCombinedAov = fleetTotalBills > 0 ? Math.round(fleetTotalSales / fleetTotalBills) : 0;
  const fleetDigitalTotal = store1Digital + store2Digital;
  const fleetDigitalPct = fleetTotalSales > 0 ? Math.round((fleetDigitalTotal / fleetTotalSales) * 100) : 0;

  // --- 4. Subscribe to Real-time IBT Passes between Stores ---
  useEffect(() => {
    if (!db) return;
    try {
      const q = query(collection(db, 'ibt_requests'), orderBy('timestamp', 'desc'), limit(10));
      const unsub = onSnapshot(q, (snap) => {
        const list = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        setIbtTransfers(list);
      }, (err) => {
        console.debug('[FLEET] IBT snapshot note:', err.message);
      });
      const renderBranchStatusBadge = (statusDoc, branchData, storeIdLabel, awaitingText) => {
    const isOffline = statusDoc?.isOnline === false;
    const isSqlDegraded = !isOffline && statusDoc?.dbHealthy === false;
    const isWaQr = !isOffline && !isSqlDegraded && statusDoc?.waStatus === 'awaiting_qr';
    const textCls = isOffline
      ? 'text-rose-500'
      : (isSqlDegraded || isWaQr)
        ? 'text-amber-400'
        : branchData
          ? 'text-emerald-500'
          : 'text-amber-400';
    const dotCls = isOffline
      ? 'bg-rose-400'
      : (isSqlDegraded || isWaQr)
        ? 'bg-amber-400 animate-pulse'
        : branchData
          ? 'bg-emerald-400 animate-pulse'
          : 'bg-amber-400';
    const label = !branchData
      ? awaitingText
      : isOffline
        ? 'POS Offline'
        : isSqlDegraded
          ? 'SQL Degraded'
          : isWaQr
            ? 'WA QR Needed'
            : 'Cloud Live';
    return (
      <div className="flex flex-col items-end">
        <span className={`text-[10px] font-bold flex items-center gap-1 ${textCls}`}>
          <span className={`w-2 h-2 rounded-full ${dotCls}`} />
          <span>{label}</span>
        </span>
        <span className="text-[10px] text-slate-400 mt-0.5">
          ID: {storeIdLabel}{statusDoc?.totalSkusSynced ? ` • ${Number(statusDoc.totalSkusSynced).toLocaleString('en-IN')} SKUs` : ''}
        </span>
      </div>
    );
  };

  return () => unsub();
    } catch (e) {}
  }, []);

  // Quick Action to issue IBT Transfer Request directly to Firestore
  const handleIssueTransfer = async (rec) => {
    setIsSubmittingIbt(true);
    const transferId = `IBT-${Date.now().toString().slice(-6)}`;
    try {
      if (db) {
        await setDoc(doc(db, 'ibt_requests', transferId), {
          article: rec.article,
          barcode: rec.barcode || '',
          title: rec.title,
          category: rec.category,
          size: rec.size || 'Assorted',
          color: rec.color || 'Standard',
          mrp: Number(rec.mrp || 0),
          from: rec.from,
          fromName: rec.fromName,
          to: rec.to,
          toName: rec.toName,
          qty: rec.suggestedTransferQty,
          status: 'requested',
          reason: rec.reason,
          date: new Date().toISOString(),
          timestamp: Date.now()
        });
      }

      if (addToast) {
        addToast({
          title: 'IBT GATE PASS GENERATED 🚚',
          message: `Transfer #${transferId}: ${rec.suggestedTransferQty}x ${rec.article} (${rec.size || 'Std'}) from ${rec.fromName} → ${rec.toName}`,
          type: 'success'
        });
      } else {
        alert(`IBT Pass #${transferId} created successfully for ${rec.article}!`);
      }
    } catch (err) {
      console.error('[FLEET] IBT creation error:', err);
      alert(`Transfer request error: ${err.message}`);
    } finally {
      setIsSubmittingIbt(false);
    }
  };

  // Switch Active Branch via AuthContext or open dedicated Phone Link if store-locked
  const handleSwitchStore = (storeId) => {
    if (isStoreLocked) {
      if (storeId !== activeStore && typeof window !== 'undefined') {
        window.open(getPhoneLinkUrl(storeId), '_blank', 'noopener,noreferrer');
      }
      return;
    }
    if (typeof switchStore === 'function') {
      switchStore(storeId);
      if (addToast) {
        addToast({
          title: 'BRANCH SWITCHED 🏢',
          message: `Active dashboard switched to ${storeId === PUNDRI_STORE_ID ? 'Cobb Pundri' : 'Cobb Nigdhu'}.`,
          type: 'info'
        });
      }
    }
  };

  // --- 6. Real Hourly Rush Comparison Data ---
  const hourlyBenchmark = useMemo(() => {
    const pMap = new Map();
    const s1HourlySource = branch1Hourly.length > 0 ? branch1Hourly : (activeStore === PUNDRI_STORE_ID ? hourlySales : []);
    s1HourlySource.forEach(h => {
      const hr = parseInt(h.SaleHour ?? h.hour, 10);
      if (!Number.isNaN(hr)) pMap.set(hr, Number(h.TotalRevenue || 0));
    });

    const nMap = new Map();
    const s2HourlySource = branch2Hourly.length > 0 ? branch2Hourly : (activeStore === NIGDHU_STORE_ID ? hourlySales : []);
    s2HourlySource.forEach(h => {
      const hr = parseInt(h.SaleHour ?? h.hour, 10);
      if (!Number.isNaN(hr)) nMap.set(hr, Number(h.TotalRevenue || 0));
    });

    const hours = [11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21];
    return hours.map((hr) => {
      const label = hr === 12 ? '12 PM' : hr > 12 ? `${hr - 12} PM` : `${hr} AM`;
      const s1Hour = pMap.get(hr) || 0;
      const s2Hour = nMap.get(hr) || 0;
      return {
        hour: label,
        pundri: s1Hour,
        nigdhu: s2Hour,
        total: s1Hour + s2Hour
      };
    });
  }, [branch1Hourly, branch2Hourly, hourlySales, activeStore]);

  const maxHourRevenue = Math.max(...hourlyBenchmark.map(h => Math.max(h.pundri, h.nigdhu)), 1);

  const renderBranchStatusBadge = (statusDoc, branchData, storeIdLabel, awaitingText) => {
    const isOffline = statusDoc?.isOnline === false;
    const isSqlDegraded = !isOffline && statusDoc?.dbHealthy === false;
    const isWaQr = !isOffline && !isSqlDegraded && statusDoc?.waStatus === 'awaiting_qr';
    const textCls = isOffline
      ? 'text-rose-500'
      : (isSqlDegraded || isWaQr)
        ? 'text-amber-400'
        : branchData
          ? 'text-emerald-500'
          : 'text-amber-400';
    const dotCls = isOffline
      ? 'bg-rose-400'
      : (isSqlDegraded || isWaQr)
        ? 'bg-amber-400 animate-pulse'
        : branchData
          ? 'bg-emerald-400 animate-pulse'
          : 'bg-amber-400';
    const label = !branchData
      ? awaitingText
      : isOffline
        ? 'POS Offline'
        : isSqlDegraded
          ? 'SQL Degraded'
          : isWaQr
            ? 'WA QR Needed'
            : 'Cloud Live';
    return (
      <div className="flex flex-col items-end">
        <span className={`text-[10px] font-bold flex items-center gap-1 ${textCls}`}>
          <span className={`w-2 h-2 rounded-full ${dotCls}`} />
          <span>{label}</span>
        </span>
        <span className="text-[10px] text-slate-400 mt-0.5">
          ID: {storeIdLabel}{statusDoc?.totalSkusSynced ? ` • ${Number(statusDoc.totalSkusSynced).toLocaleString('en-IN')} SKUs` : ''}
        </span>
      </div>
    );
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      {/* =========================================================================
          TOP COMMAND BANNER: CONSOLIDATED FLEET TOTALS
          ========================================================================= */}
      <div className="glass-header-bar p-5 rounded-2xl border shadow-xl relative overflow-hidden">
        <div className="absolute top-0 right-0 w-80 h-80 bg-blue-500/10 rounded-full blur-3xl pointer-events-none -mr-20 -mt-20"></div>
        <div className="absolute bottom-0 left-0 w-80 h-80 bg-emerald-500/10 rounded-full blur-3xl pointer-events-none -ml-20 -mb-20"></div>

        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 relative z-10">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="p-2 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-md shadow-blue-500/20">
                <Building2 className="w-5 h-5" />
              </span>
              <div>
                <h2 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
                  <span>Multi-Store Fleet Command Matrix</span>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-500/15 text-blue-500 dark:text-blue-400 border border-blue-500/30 uppercase tracking-wider">
                    2 Branches Active
                  </span>
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Real-time side-by-side benchmark comparison between Cobb Pundri (Flagship) &amp; Cobb Nigdhu (Branch 2).
                </p>
              </div>
            </div>
          </div>

          {/* Quick Perspective Tabs */}
          <div className="flex items-center gap-1.5 bg-slate-100 dark:bg-black/40 p-1 rounded-xl border border-slate-200/80 dark:border-white/10 text-xs font-bold self-start lg:self-auto">
            {[
              { id: 'overview', label: '📊 Side-by-Side KPIs' },
              { id: 'hourly', label: '⚡ Hourly Rush Sync' },
              { id: 'rebalance', label: '🚚 Smart IBT Transfer' }
            ].map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSelectedBenchmarkTab(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-black transition-all cursor-pointer whitespace-nowrap active:scale-95 ${
                  selectedBenchmarkTab === tab.id
                    ? 'bg-white dark:bg-slate-800 text-slate-950 dark:text-white shadow-sm border border-slate-200 dark:border-white/10'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Consolidated Network Stats Bar */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4 mt-5 pt-4 border-t border-slate-200/80 dark:border-white/[0.08] relative z-10">
          <div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Total Network Sales</span>
            <div className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white mt-0.5">
              {formatCurrency(fleetTotalSales)}
            </div>
            <span className="text-[10.5px] font-bold text-emerald-500 flex items-center gap-0.5 mt-0.5">
              <ArrowUpRight className="w-3 h-3" />
              <span>{fleetCombinedProgress}% of ₹{(fleetTotalTarget / 1000).toFixed(0)}k target</span>
            </span>
          </div>

          <div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Total Invoices</span>
            <div className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white mt-0.5">
              {fleetTotalBills} <span className="text-xs font-semibold text-slate-400">Bills</span>
            </div>
            <span className="text-[10.5px] text-slate-500 dark:text-slate-400 mt-0.5">
              Across both showroom registers
            </span>
          </div>

          <div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Fleet Combined AOV</span>
            <div className="text-xl sm:text-2xl font-black text-blue-500 dark:text-blue-400 mt-0.5">
              {formatCurrency(fleetCombinedAov)}
            </div>
            <span className="text-[10.5px] text-slate-500 dark:text-slate-400 mt-0.5">
              Average basket across stores
            </span>
          </div>

          <div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Digital / UPI Ratio</span>
            <div className="text-xl sm:text-2xl font-black text-purple-500 dark:text-purple-400 mt-0.5">
              {fleetDigitalPct}%
            </div>
            <div className="w-full bg-slate-200 dark:bg-slate-800 h-1.5 rounded-full mt-1.5 overflow-hidden">
              <div
                className="bg-gradient-to-r from-purple-500 to-indigo-500 h-full rounded-full"
                style={{ width: `${fleetDigitalPct}%` }}
              ></div>
            </div>
          </div>
        </div>
      </div>

      {/* =========================================================================
          SECTION 1: SIDE-BY-SIDE DUAL STORE SHOWDOWN CARDS
          ========================================================================= */}
      {selectedBenchmarkTab === 'overview' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 sm:gap-6">
          {/* ---------------- STORE 1: COBB PUNDRI (MAIN) ---------------- */}
          <div className={`p-5 sm:p-6 rounded-3xl border shadow-xl relative overflow-hidden transition-all duration-300 ${
            darkMode ? 'glass-card-obsidian' : 'bg-white border-slate-200'
          }`}>
            {/* Header Badge */}
            <div className="flex items-start justify-between gap-3 pb-4 border-b border-slate-100 dark:border-white/[0.08]">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-blue-500/15 border border-blue-500/30 text-blue-500 flex items-center justify-center font-black text-lg">
                  P1
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-base sm:text-lg font-black text-slate-900 dark:text-white">
                      Cobb Pundri (Main)
                    </h3>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-500/10 text-amber-500 border border-amber-500/30 uppercase">
                      👑 Flagship
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1 mt-0.5">
                    <MapPin className="w-3 h-3 text-slate-400" />
                    <span>Fatehpur Road • 4,200 sq.ft</span>
                  </p>
                </div>
              </div>

              {renderBranchStatusBadge(branch1Status, branch1Data, 'DEMO_STORE_001', loadingBranches ? 'Syncing...' : 'Awaiting Sync')}
            </div>

            {/* Core KPIs */}
            <div className="grid grid-cols-3 gap-3 my-5">
              <div className="p-3 rounded-2xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200/80 dark:border-white/[0.06]">
                <span className="text-[10px] font-bold text-slate-400 uppercase">Today Sales</span>
                <div className="text-lg sm:text-xl font-black text-slate-900 dark:text-white mt-1">
                  {formatCurrency(store1Sales)}
                </div>
                <div className="text-[10px] font-bold text-blue-500 mt-0.5">
                  {store1Progress}% of ₹{(store1Target / 1000).toFixed(0)}k
                </div>
              </div>

              <div className="p-3 rounded-2xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200/80 dark:border-white/[0.06]">
                <span className="text-[10px] font-bold text-slate-400 uppercase">Transactions</span>
                <div className="text-lg sm:text-xl font-black text-slate-900 dark:text-white mt-1">
                  {store1Bills}
                </div>
                <div className="text-[10px] text-slate-400 mt-0.5">Invoices punched</div>
              </div>

              <div className="p-3 rounded-2xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200/80 dark:border-white/[0.06]">
                <span className="text-[10px] font-bold text-slate-400 uppercase">Avg Order Value</span>
                <div className="text-lg sm:text-xl font-black text-emerald-500 dark:text-emerald-400 mt-1">
                  {formatCurrency(store1Aov)}
                </div>
                <div className="text-[10px] font-bold text-emerald-500 mt-0.5">
                  {store1Aov > store2Aov ? `+${formatCurrency(store1Aov - store2Aov)} lead` : 'Standard'}
                </div>
              </div>
            </div>

            {/* Target Progress Bar */}
            <div className="space-y-1.5 mb-5">
              <div className="flex justify-between text-xs font-bold">
                <span className="text-slate-500 dark:text-slate-400">Daily Target Pace</span>
                <span className="text-blue-500 font-mono">{store1Progress}% achieved</span>
              </div>
              <div className="w-full bg-slate-100 dark:bg-white/10 h-2.5 rounded-full overflow-hidden">
                <div
                  className="bg-gradient-to-r from-blue-500 to-indigo-500 h-full rounded-full transition-all duration-700 shadow-xs"
                  style={{ width: `${store1Progress}%` }}
                ></div>
              </div>
            </div>

            {/* Payment Split & Insights Breakdown */}
            <div className="space-y-2.5 text-xs pb-4 border-b border-slate-100 dark:border-white/[0.08]">
              <div className="flex justify-between items-center text-slate-600 dark:text-slate-300">
                <span className="flex items-center gap-1.5">
                  <Wallet className="w-3.5 h-3.5 text-amber-500" />
                  <span>Cash Drawer:</span>
                </span>
                <span className="font-mono font-bold">{formatCurrency(store1Cash)}</span>
              </div>
              <div className="flex justify-between items-center text-slate-600 dark:text-slate-300">
                <span className="flex items-center gap-1.5">
                  <Smartphone className="w-3.5 h-3.5 text-purple-500" />
                  <span>UPI &amp; Digital:</span>
                </span>
                <span className="font-mono font-bold text-purple-500">{formatCurrency(store1Digital)}</span>
              </div>
              <div className="flex justify-between items-center text-slate-600 dark:text-slate-300">
                <span className="flex items-center gap-1.5">
                  <Flame className="w-3.5 h-3.5 text-orange-500" />
                  <span>Top Product Category:</span>
                </span>
                <span className="font-bold text-slate-800 dark:text-white">Formal Shirts &amp; Suits</span>
              </div>
              <div className="flex justify-between items-center text-slate-600 dark:text-slate-300">
                <span className="flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-blue-500" />
                  <span>Peak Rush Window:</span>
                </span>
                <span className="font-bold text-blue-500">6:30 PM - 9:00 PM (Evening)</span>
              </div>
            </div>

            {/* Action Bar */}
            <div className="pt-4 flex items-center justify-between">
              <span className="text-[11px] font-bold text-slate-400">
                Current View: {activeStore === 'DEMO_STORE_001' ? '🟢 Active View' : 'Standby'}
              </span>
              <button
                type="button"
                onClick={() => handleSwitchStore('DEMO_STORE_001')}
                className={`px-3 py-1.5 rounded-xl text-xs font-black cursor-pointer transition-all active:scale-95 flex items-center gap-1.5 ${
                  activeStore === 'DEMO_STORE_001'
                    ? 'bg-blue-500/15 text-blue-500 border border-blue-500/30'
                    : 'bg-blue-600 hover:bg-blue-500 text-white shadow-md shadow-blue-500/20'
                }`}
              >
                <span>{activeStore === 'DEMO_STORE_001' ? 'Currently Focused' : (isStoreLocked ? 'Open Pundri Link' : 'Focus Pundri')}</span>
                <ArrowRightLeft className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* ---------------- STORE 2: COBB NIGDHU (BRANCH 2) ---------------- */}
          <div className={`p-5 sm:p-6 rounded-3xl border shadow-xl relative overflow-hidden transition-all duration-300 ${
            darkMode ? 'glass-card-obsidian' : 'bg-white border-slate-200'
          }`}>
            {/* Header Badge */}
            <div className="flex items-start justify-between gap-3 pb-4 border-b border-slate-100 dark:border-white/[0.08]">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-500 flex items-center justify-center font-black text-lg">
                  N2
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-base sm:text-lg font-black text-slate-900 dark:text-white">
                      Cobb Nigdhu (Branch 2)
                    </h3>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-500/10 text-emerald-500 border border-emerald-500/30 uppercase">
                      🌿 Satellite
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1 mt-0.5">
                    <MapPin className="w-3 h-3 text-slate-400" />
                    <span>Main Market • 2,100 sq.ft • 38 km away</span>
                  </p>
                </div>
              </div>

              {renderBranchStatusBadge(branch2Status, branch2Data, 'STORE_NIGDHU_002', loadingBranches ? 'Syncing...' : 'Awaiting Sync')}
            </div>

            {/* Core KPIs */}
            <div className="grid grid-cols-3 gap-3 my-5">
              <div className="p-3 rounded-2xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200/80 dark:border-white/[0.06]">
                <span className="text-[10px] font-bold text-slate-400 uppercase">Today Sales</span>
                <div className="text-lg sm:text-xl font-black text-slate-900 dark:text-white mt-1">
                  {formatCurrency(store2Sales)}
                </div>
                <div className="text-[10px] font-bold text-emerald-500 mt-0.5">
                  {store2Progress}% of ₹{(store2Target / 1000).toFixed(0)}k
                </div>
              </div>

              <div className="p-3 rounded-2xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200/80 dark:border-white/[0.06]">
                <span className="text-[10px] font-bold text-slate-400 uppercase">Transactions</span>
                <div className="text-lg sm:text-xl font-black text-slate-900 dark:text-white mt-1">
                  {store2Bills}
                </div>
                <div className="text-[10px] text-slate-400 mt-0.5">Invoices punched</div>
              </div>

              <div className="p-3 rounded-2xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200/80 dark:border-white/[0.06]">
                <span className="text-[10px] font-bold text-slate-400 uppercase">Avg Order Value</span>
                <div className="text-lg sm:text-xl font-black text-emerald-500 dark:text-emerald-400 mt-1">
                  {formatCurrency(store2Aov)}
                </div>
                <div className="text-[10px] font-bold text-slate-400 mt-0.5">
                  High Denim Velocity
                </div>
              </div>
            </div>

            {/* Target Progress Bar */}
            <div className="space-y-1.5 mb-5">
              <div className="flex justify-between text-xs font-bold">
                <span className="text-slate-500 dark:text-slate-400">Daily Target Pace</span>
                <span className="text-emerald-500 font-mono">{store2Progress}% achieved</span>
              </div>
              <div className="w-full bg-slate-100 dark:bg-white/10 h-2.5 rounded-full overflow-hidden">
                <div
                  className="bg-gradient-to-r from-emerald-500 to-teal-500 h-full rounded-full transition-all duration-700 shadow-xs"
                  style={{ width: `${store2Progress}%` }}
                ></div>
              </div>
            </div>

            {/* Payment Split & Insights Breakdown */}
            <div className="space-y-2.5 text-xs pb-4 border-b border-slate-100 dark:border-white/[0.08]">
              <div className="flex justify-between items-center text-slate-600 dark:text-slate-300">
                <span className="flex items-center gap-1.5">
                  <Wallet className="w-3.5 h-3.5 text-amber-500" />
                  <span>Cash Drawer:</span>
                </span>
                <span className="font-mono font-bold">{formatCurrency(store2Cash)}</span>
              </div>
              <div className="flex justify-between items-center text-slate-600 dark:text-slate-300">
                <span className="flex items-center gap-1.5">
                  <Smartphone className="w-3.5 h-3.5 text-purple-500" />
                  <span>UPI &amp; Digital:</span>
                </span>
                <span className="font-mono font-bold text-purple-500">{formatCurrency(store2Digital)}</span>
              </div>
              <div className="flex justify-between items-center text-slate-600 dark:text-slate-300">
                <span className="flex items-center gap-1.5">
                  <Flame className="w-3.5 h-3.5 text-orange-500" />
                  <span>Top Product Category:</span>
                </span>
                <span className="font-bold text-slate-800 dark:text-white">Denim Jeans &amp; T-Shirts</span>
              </div>
              <div className="flex justify-between items-center text-slate-600 dark:text-slate-300">
                <span className="flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-blue-500" />
                  <span>Peak Rush Window:</span>
                </span>
                <span className="font-bold text-emerald-500">1:30 PM - 4:00 PM (Afternoon)</span>
              </div>
            </div>

            {/* Action Bar */}
            <div className="pt-4 flex items-center justify-between">
              <span className="text-[11px] font-bold text-slate-400">
                Current View: {activeStore === 'STORE_NIGDHU_002' ? '🟢 Active View' : 'Standby'}
              </span>
              <button
                type="button"
                onClick={() => handleSwitchStore('STORE_NIGDHU_002')}
                className={`px-3 py-1.5 rounded-xl text-xs font-black cursor-pointer transition-all active:scale-95 flex items-center gap-1.5 ${
                  activeStore === 'STORE_NIGDHU_002'
                    ? 'bg-emerald-500/15 text-emerald-500 border border-emerald-500/30'
                    : 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-md shadow-emerald-500/20'
                }`}
              >
                <span>{activeStore === 'STORE_NIGDHU_002' ? 'Currently Focused' : (isStoreLocked ? 'Open Nigdhu Link' : 'Focus Nigdhu')}</span>
                <ArrowRightLeft className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          SECTION 2: HOURLY RUSH SYNCHRONIZER (DUAL-STORE BARS)
          ========================================================================= */}
      {selectedBenchmarkTab === 'hourly' && (
        <div className={`p-5 sm:p-6 rounded-3xl border shadow-xl relative overflow-hidden transition-all duration-300 ${
          darkMode ? 'glass-card-obsidian' : 'bg-white border-slate-200'
        }`}>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-white/[0.08]">
            <div>
              <h3 className="text-base sm:text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
                <BarChart3 className="w-5 h-5 text-blue-500" />
                <span>Hourly Footfall &amp; Rush Velocity Synchronizer</span>
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Compares peak buying hours between Pundri and Nigdhu to coordinate staff shifts and lunch breaks.
              </p>
            </div>
            <div className="flex items-center gap-3 text-xs font-bold">
              <div className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded bg-blue-500 shadow-xs" />
                <span className="text-slate-600 dark:text-slate-300">Pundri (Main)</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded bg-emerald-500 shadow-xs" />
                <span className="text-slate-600 dark:text-slate-300">Nigdhu (Branch 2)</span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-11 gap-2 pt-6 items-end h-64">
            {hourlyBenchmark.map((h, i) => {
              const pHeight = Math.max(8, Math.round((h.pundri / maxHourRevenue) * 180));
              const nHeight = Math.max(8, Math.round((h.nigdhu / maxHourRevenue) * 180));

              const renderBranchStatusBadge = (statusDoc, branchData, storeIdLabel, awaitingText) => {
    const isOffline = statusDoc?.isOnline === false;
    const isSqlDegraded = !isOffline && statusDoc?.dbHealthy === false;
    const isWaQr = !isOffline && !isSqlDegraded && statusDoc?.waStatus === 'awaiting_qr';
    const textCls = isOffline
      ? 'text-rose-500'
      : (isSqlDegraded || isWaQr)
        ? 'text-amber-400'
        : branchData
          ? 'text-emerald-500'
          : 'text-amber-400';
    const dotCls = isOffline
      ? 'bg-rose-400'
      : (isSqlDegraded || isWaQr)
        ? 'bg-amber-400 animate-pulse'
        : branchData
          ? 'bg-emerald-400 animate-pulse'
          : 'bg-amber-400';
    const label = !branchData
      ? awaitingText
      : isOffline
        ? 'POS Offline'
        : isSqlDegraded
          ? 'SQL Degraded'
          : isWaQr
            ? 'WA QR Needed'
            : 'Cloud Live';
    return (
      <div className="flex flex-col items-end">
        <span className={`text-[10px] font-bold flex items-center gap-1 ${textCls}`}>
          <span className={`w-2 h-2 rounded-full ${dotCls}`} />
          <span>{label}</span>
        </span>
        <span className="text-[10px] text-slate-400 mt-0.5">
          ID: {storeIdLabel}{statusDoc?.totalSkusSynced ? ` • ${Number(statusDoc.totalSkusSynced).toLocaleString('en-IN')} SKUs` : ''}
        </span>
      </div>
    );
  };

  return (
                <div key={i} className="flex flex-col items-center gap-1.5 h-full justify-end group">
                  <div className="w-full flex items-end justify-center gap-1 h-48">
                    {/* Pundri Bar */}
                    <div
                      title={`Pundri ${h.hour}: ${formatCurrency(h.pundri)}`}
                      className="w-1/2 bg-gradient-to-t from-blue-600 to-indigo-500 rounded-t-lg transition-all duration-300 group-hover:brightness-125"
                      style={{ height: `${pHeight}px` }}
                    ></div>
                    {/* Nigdhu Bar */}
                    <div
                      title={`Nigdhu ${h.hour}: ${formatCurrency(h.nigdhu)}`}
                      className="w-1/2 bg-gradient-to-t from-emerald-600 to-teal-400 rounded-t-lg transition-all duration-300 group-hover:brightness-125"
                      style={{ height: `${nHeight}px` }}
                    ></div>
                  </div>
                  <span className="text-[9.5px] font-bold text-slate-500 dark:text-slate-400 whitespace-nowrap">
                    {h.hour}
                  </span>
                </div>
              );
            })}
          </div>

          <div className="mt-4 p-3 rounded-2xl bg-blue-500/10 border border-blue-500/20 text-xs text-blue-400 flex items-center justify-between">
            <span className="font-semibold">
              💡 Insight: Nigdhu peaks during market afternoon hours (2-4 PM), while Pundri experiences massive rush post 6:30 PM.
            </span>
          </div>
        </div>
      )}

      {/* =========================================================================
          SECTION 3: SMART INTER-BRANCH STOCK BALANCING RADAR (IBT)
          ========================================================================= */}
      {selectedBenchmarkTab === 'rebalance' && (
        <div className="space-y-4">
          <div className={`p-5 sm:p-6 rounded-3xl border shadow-xl relative overflow-hidden transition-all duration-300 ${
            darkMode ? 'glass-card-obsidian' : 'bg-white border-slate-200'
          }`}>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-white/[0.08]">
              <div>
                <h3 className="text-base sm:text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
                  <Truck className="w-5 h-5 text-amber-500" />
                  <span>Smart Inter-Branch Stock Balancing Radar (IBT)</span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  AI detects stock shortages in one branch matched with dead excess stock in the other. 1-click creates an authorized transfer gate pass.
                </p>
              </div>
              <span className="px-2.5 py-1 rounded-full bg-amber-500/10 text-amber-400 border border-amber-500/30 text-xs font-bold">
                {rebalanceRecommendations.length} Optimization Opportunities
              </span>
            </div>

            {/* Opportunities List */}
            <div className="divide-y divide-slate-100 dark:divide-white/[0.06] mt-3">
              {rebalanceLoading && (
                <div className="py-6 text-center text-xs text-slate-400">
                  Scanning real Pundri &amp; Nigdhu stock balances...
                </div>
              )}
              {!rebalanceLoading && rebalanceRecommendations.length === 0 && (
                <div className="py-6 text-center text-xs text-slate-400">
                  No major size imbalances detected yet between synced inventories. Use the Inter-Branch Transfers tab to search and request any specific article.
                </div>
              )}
              {rebalanceRecommendations.map((rec) => (
                <div key={rec.id} className="py-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-mono font-bold px-2 py-0.5 rounded bg-blue-500/10 text-blue-400 border border-blue-500/20">
                        {rec.article}
                      </span>
                      <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                        {rec.title}
                      </h4>
                      <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-slate-100 dark:bg-white/10 text-slate-400 uppercase">
                        {rec.category}
                      </span>
                    </div>

                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {rec.reason}
                    </p>

                    <div className="flex items-center gap-4 text-xs font-medium pt-1 text-slate-600 dark:text-slate-300">
                      <span>Pundri: <strong className={rec.store1Stock <= 1 ? 'text-rose-400' : 'text-slate-200'}>{rec.store1Stock} pcs</strong> ({rec.store1Velocity})</span>
                      <span>•</span>
                      <span>Nigdhu: <strong className={rec.store2Stock <= 1 ? 'text-rose-400' : 'text-slate-200'}>{rec.store2Stock} pcs</strong> ({rec.store2Velocity})</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    <div className="text-right hidden sm:block">
                      <span className="text-[10px] font-bold uppercase text-slate-400">Transfer Route</span>
                      <div className="text-xs font-black text-slate-900 dark:text-white flex items-center gap-1">
                        <span>{rec.fromName}</span>
                        <ArrowRightLeft className="w-3 h-3 text-amber-500" />
                        <span>{rec.toName}</span>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={isSubmittingIbt}
                      onClick={() => handleIssueTransfer(rec)}
                      className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-white text-xs font-black shadow-md shadow-amber-500/20 flex items-center gap-1.5 cursor-pointer active:scale-95 transition-all whitespace-nowrap"
                    >
                      <Truck className="w-3.5 h-3.5" />
                      <span>Issue {rec.suggestedTransferQty} Pcs Transfer</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Active IBT Live Passes */}
          {ibtTransfers.length > 0 && (
            <div className={`p-5 rounded-3xl border shadow-lg ${darkMode ? 'glass-card-obsidian' : 'bg-white border-slate-200'}`}>
              <h4 className="text-xs font-black uppercase tracking-wider text-slate-400 mb-3 flex items-center gap-2">
                <Clock className="w-3.5 h-3.5 text-blue-400" />
                <span>Recent Inter-Branch Passes in Flight</span>
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                {ibtTransfers.slice(0, 3).map((tr) => (
                  <div key={tr.id} className="p-3 rounded-2xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200/80 dark:border-white/[0.06] text-xs">
                    <div className="flex justify-between items-start">
                      <span className="font-mono font-bold text-blue-400">{tr.article || 'Item'}</span>
                      <span className={`text-[9px] font-extrabold uppercase px-1.5 py-0.5 rounded-full ${
                        tr.status === 'received'
                          ? 'bg-emerald-500/10 text-emerald-400'
                          : 'bg-amber-500/10 text-amber-400 animate-pulse'
                      }`}>
                        {tr.status}
                      </span>
                    </div>
                    <div className="text-[11px] font-medium text-slate-300 mt-1 truncate">
                      {tr.qty || 1} pcs • {tr.fromName || tr.from} → {tr.toName || tr.to}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

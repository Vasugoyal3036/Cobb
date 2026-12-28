import React, { useState, useMemo, useEffect } from 'react';
import {
  TrendingUp,
  ArrowRight,
  Settings,
  Scale,
  Calendar,
  CheckCircle2,
  ShieldCheck,
  Zap,
  Sparkles,
  Sliders,
  X,
  Maximize2,
  LineChart,
  RotateCcw,
  Target
} from 'lucide-react';
import AppleWatchRings from './AppleWatchRings';
import DynamicBreakevenTrendChart from './DynamicBreakevenTrendChart';
import { calculateDynamicBreakeven } from '../../utils/dynamicBreakevenEngine';
import { isLiteEdition } from '../../utils/edition';

const ExecutiveKpiStrip = ({
  darkMode,
  formatCurrency,
  overviewStats,
  DAILY_TARGET,
  targetProgress,
  averageOrderValue = 0,
  userRole,
  setActiveTab,
  setShowReconModal,
  topCardRef,
  pnlData,
  dailySales = []
}) => {
  const liteMode = isLiteEdition();
  const [localExpConfig, setLocalExpConfig] = useState(() => {
    try {
      const raw = localStorage.getItem('cobb_store_config');
      return raw ? JSON.parse(raw)?.operatingExpenses : null;
    } catch (e) {
      return null;
    }
  });

  useEffect(() => {
    const handleUpdate = (e) => {
      try {
        const raw = localStorage.getItem('cobb_store_config');
        const parsed = e?.detail || (raw ? JSON.parse(raw)?.operatingExpenses : null);
        if (parsed) setLocalExpConfig(parsed);
      } catch (err) { }
    };
    const handleOpenChart = () => setShowTrendChartModal(true);
    const handleFocusBreakeven = () => {
      const el = document.getElementById('dashboard-breakeven-card');
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    };

    window.addEventListener('cobb_store_config_updated', handleUpdate);
    window.addEventListener('cobb_open_breakeven_chart', handleOpenChart);
    window.addEventListener('cobb_focus_breakeven', handleFocusBreakeven);

    return () => {
      window.removeEventListener('cobb_store_config_updated', handleUpdate);
      window.removeEventListener('cobb_open_breakeven_chart', handleOpenChart);
      window.removeEventListener('cobb_focus_breakeven', handleFocusBreakeven);
    };
  }, []);

  // Merge with precedence given to immediate local edits over pnlData
  const expCfg = {
    ...(pnlData?.operatingExpenses || {}),
    ...(localExpConfig || {})
  };
  const targetMargin = Number(expCfg?.targetMarginPct ?? 27);
  const marginFrac = targetMargin / 100;

  const totalMonthlyExp = Number(expCfg?.totalExpenses ?? 101000);
  const DAILY_EXPENSE = Number(
    expCfg?.dailyExpense ??
    expCfg?.dailyOpEx ??
    expCfg?.dailyAmortizedExpense ??
    Math.round(totalMonthlyExp / 30)
  );
  const bep = Number(
    expCfg?.dailyBreakEvenSales ??
    (marginFrac > 0 ? Math.round(DAILY_EXPENSE / marginFrac) : Math.round(DAILY_EXPENSE / 0.27))
  );

  const dynamicBEPData = useMemo(() => {
    return calculateDynamicBreakeven({
      dailySales,
      storeConfig: localExpConfig ? { operatingExpenses: localExpConfig } : null,
      pnlData,
      overviewStats
    });
  }, [dailySales, localExpConfig, pnlData, overviewStats]);

  // --- Dynamic Daily Breakeven Figures ---
  const todayAdjustedBEP = dynamicBEPData?.today?.adjustedBEPToday !== undefined
    ? dynamicBEPData.today.adjustedBEPToday
    : bep;
  const isSurplus = dynamicBEPData?.today?.isSurplus;
  const isDeficit = dynamicBEPData?.today?.isDeficit;
  const surplusProfit = dynamicBEPData?.today?.surplusProfit || 0;
  const carriedDeficit = dynamicBEPData?.today?.carriedDeficit || 0;
  const salesAdjustmentAmount = dynamicBEPData?.today?.salesAdjustmentAmount || Math.round((carriedDeficit || surplusProfit) / (marginFrac || 0.27));

  const todaySales = Number(overviewStats?.today?.TotalSales || 0);
  const isTodayBreakevenMet = todaySales >= todayAdjustedBEP;
  const remainingTodayBEP = Math.max(0, todayAdjustedBEP - todaySales);
  const todayBEPProgressPct = todayAdjustedBEP > 0
    ? Math.min(100, Math.round((todaySales / todayAdjustedBEP) * 100))
    : 100;
  const todayGrossProfit = Math.round(todaySales * marginFrac);
  const todayNetProfit = todayGrossProfit - DAILY_EXPENSE;
  const isTodayProfitable = todayNetProfit >= 0;

  // Real-time store operating pace estimate (store opens 10:00, closes 20:30)
  const now = new Date();
  const currentHourFloat = now.getHours() + (now.getMinutes() / 60);
  const storeClosingHour = 20.5;
  const storeOpeningHour = 10.0;
  const hoursLeftToday = Math.max(1, Math.min(10.5, storeClosingHour - Math.max(storeOpeningHour, currentHourFloat)));
  const hourlyRunRateNeeded = Math.round(remainingTodayBEP / hoursLeftToday);
  const billsNeededEstimate = Math.ceil(remainingTodayBEP / 3500);

  // --- Daily Target Figures ---
  const remainingTarget = Math.max(0, DAILY_TARGET - todaySales);
  const hourlyTargetPace = Math.round(remainingTarget / hoursLeftToday);
  const isTargetMet = todaySales >= DAILY_TARGET;

  // --- Monthly Breakeven Figures ---
  const monthlyFixedOpEx = totalMonthlyExp;
  const monthlyBEP = marginFrac > 0
    ? Math.round(monthlyFixedOpEx / marginFrac)
    : Math.round(monthlyFixedOpEx / 0.27);
  const mtdSales = Number(overviewStats?.thisMonth?.TotalSales || 0);
  const isMonthBEPMet = mtdSales >= monthlyBEP;
  const remainingMonthBEP = Math.max(0, monthlyBEP - mtdSales);
  const monthBEPProgressPct = monthlyBEP > 0
    ? Math.min(100, Math.round((mtdSales / monthlyBEP) * 100))
    : 100;
  const monthRollingBalance = dynamicBEPData?.monthSummary?.rollingNetBalance !== undefined
    ? dynamicBEPData.monthSummary.rollingNetBalance
    : (Math.round(mtdSales * marginFrac) - monthlyFixedOpEx);
  const isMonthProfitable = monthRollingBalance >= 0;

  const currentDayOfMonth = now.getDate();
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const daysRemainingInMonth = Math.max(1, daysInMonth - currentDayOfMonth);
  const dailyPaceNeededForMonth = Math.round(remainingMonthBEP / daysRemainingInMonth);
  const projectedMonthSales = Math.round((mtdSales / Math.max(1, currentDayOfMonth)) * daysInMonth);
  const mtdMarginEarned = Math.round(mtdSales * marginFrac);
  const costCoveredPct = monthlyFixedOpEx > 0 ? Math.min(100, Math.round((mtdMarginEarned / monthlyFixedOpEx) * 100)) : 100;

  const profitDaysCount = dynamicBEPData?.monthSummary?.profitDaysCount || 0;
  const lossDaysCount = dynamicBEPData?.monthSummary?.lossDaysCount || 0;
  const totalDaysTracked = dynamicBEPData?.monthSummary?.daysTracked || Math.max(1, currentDayOfMonth);

  // Component States
  const [targetViewMode, setTargetViewMode] = useState('rings');
  const [showWhatIf, setShowWhatIf] = useState(false);
  const [simExtraSales, setSimExtraSales] = useState(5000);
  const [showTrendChartModal, setShowTrendChartModal] = useState(false);

  // --- Feature 3: Live Breakeven Celebration Fanfare Engine ---
  const todayDateStr = now.toISOString().slice(0, 10);

  const triggerBreakevenCelebration = (isManual = false) => {
    window.dispatchEvent(new CustomEvent('cobb_celebrate', {
      detail: {
        title: '🏆 DAILY BREAKEVEN CONQUERED!',
        subtitle: `Store cleared today's hurdle of ${formatCurrency(todayAdjustedBEP)}! Current sales hit ${formatCurrency(todaySales)}. All further sales are 100% PURE PROFIT!`,
        badge: 'Pure Profit Zone',
        type: 'breakeven_cleared'
      }
    }));
  };

  useEffect(() => {
    if (isTodayBreakevenMet && todaySales > 0 && todayAdjustedBEP > 0) {
      const fanfareKey = `cobb_bep_celebrated_${todayDateStr}`;
      if (!localStorage.getItem(fanfareKey)) {
        localStorage.setItem(fanfareKey, 'true');
        triggerBreakevenCelebration(false);
      }
    }
  }, [isTodayBreakevenMet, todaySales, todayAdjustedBEP, todayDateStr]);

  // --- Feature 5: What-If Simulator Real-Time Computation ---
  const simTotalSales = todaySales + Number(simExtraSales || 0);
  const simExtraMargin = Math.round(Number(simExtraSales || 0) * marginFrac);
  const simTodayNetProfit = todayNetProfit + simExtraMargin;

  const carriedBalanceBeforeToday = dynamicBEPData?.today?.carriedBalance !== undefined
    ? dynamicBEPData.today.carriedBalance
    : (isDeficit ? -carriedDeficit : surplusProfit);

  const simRollingBalanceAfter = carriedBalanceBeforeToday + simTodayNetProfit;

  let simTomorrowCost = DAILY_EXPENSE;
  if (simRollingBalanceAfter < 0) {
    simTomorrowCost = DAILY_EXPENSE + Math.abs(simRollingBalanceAfter);
  } else if (simRollingBalanceAfter > 0) {
    simTomorrowCost = Math.max(0, DAILY_EXPENSE - simRollingBalanceAfter);
  }
  const simTomorrowBEP = marginFrac > 0 ? Math.round(simTomorrowCost / marginFrac) : 0;
  const isSimTomorrowPrePaid = simTomorrowBEP === 0;

  // --- Week-over-Week (WoW) Day-Matched Benchmark (e.g. This Thursday vs Last Thursday) ---
  const wowDayBenchmark = useMemo(() => {
    const today = new Date();
    const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const currentDayName = overviewStats?.lastWeekSameDay?.DayName || dayNames[today.getDay()];

    // Calculate 7 days ago date string in YYYY-MM-DD
    const lwDate = new Date(today);
    lwDate.setDate(lwDate.getDate() - 7);
    const lwYear = lwDate.getFullYear();
    const lwMonth = String(lwDate.getMonth() + 1).padStart(2, '0');
    const lwDay = String(lwDate.getDate()).padStart(2, '0');
    const lwDateStr = `${lwYear}-${lwMonth}-${lwDay}`;

    let lastWeekSales = Number(overviewStats?.lastWeekSameDay?.TotalSales || 0);
    let lastWeekBills = Number(overviewStats?.lastWeekSameDay?.BillCount || 0);

    // Fallback: If overviewStats doesn't have lastWeekSameDay or it is 0, check dailySales history
    if (lastWeekSales === 0 && Array.isArray(dailySales) && dailySales.length > 0) {
      const match = dailySales.find(d => {
        const dStr = (d.SaleDate || d.date || '').slice(0, 10);
        return dStr === lwDateStr || dStr === overviewStats?.lastWeekSameDay?.DateStr;
      });
      if (match) {
        lastWeekSales = Number(match.TotalSales || match.sales || match.amount || 0);
        lastWeekBills = Number(match.BillCount || match.bills || 0);
      }
    }

    const currentSales = Number(overviewStats?.today?.TotalSales || 0);
    const diff = currentSales - lastWeekSales;
    const pctChange = lastWeekSales > 0
      ? Number(((diff / lastWeekSales) * 100).toFixed(1))
      : (currentSales > 0 ? 100 : 0);
    const isAhead = diff >= 0;

    return {
      dayName: currentDayName,
      lastWeekSales,
      lastWeekBills,
      diff,
      pctChange,
      isAhead,
      hasBenchmark: lastWeekSales > 0 || currentSales > 0
    };
  }, [overviewStats, dailySales]);

  if (liteMode) {
    const todayBillsCount = Number(overviewStats?.today?.BillCount || 0);
    const computedAov = Number(averageOrderValue) || (todayBillsCount > 0 ? Math.round(todaySales / todayBillsCount) : 0);
    const cashAmt = Number(overviewStats?.today?.CashAmount || 0);
    const upiAmt = Number(overviewStats?.today?.UPIAmount || 0);
    const cardAmt = Number(overviewStats?.today?.CardAmount || 0);
    const yesterdaySales = Number(overviewStats?.yesterday?.TotalSales || 0);
    const yesterdayBills = Number(overviewStats?.yesterday?.BillCount || 0);
    const thisWeekSales = Number(overviewStats?.thisWeek?.TotalSales || 0);
    const thisMonthSales = Number(overviewStats?.thisMonth?.TotalSales || 0);
    const yestPct = yesterdaySales > 0 ? (((todaySales - yesterdaySales) / yesterdaySales) * 100).toFixed(1) : (todaySales > 0 ? '100.0' : '0.0');
    const isUpYest = Number(yestPct) >= 0;

    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4 lg:gap-5">
        {/* Card 1: Today's Sales & Payment Split */}
        <div ref={topCardRef} className="cobb-counter-card col-span-1 sm:col-span-2 p-4 sm:p-5 flex flex-col justify-between transition-all">
          <div className="flex justify-between items-start gap-2">
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Today&apos;s Sales</span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold cobb-red-badge">
                  <Calendar className="w-2.5 h-2.5" />
                  {wowDayBenchmark.dayName}
                </span>
              </div>
              <h3 className="text-2xl sm:text-3xl lg:text-4xl font-extrabold font-mono tracking-tight text-white mt-1">
                {formatCurrency(todaySales)}
              </h3>
            </div>
            <div className={`px-2.5 py-1 rounded-xl text-xs font-mono font-bold flex items-center gap-1 ${isUpYest ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/25' : 'bg-rose-500/15 text-rose-400 border border-rose-500/25'}`}>
              <TrendingUp className="w-3.5 h-3.5" />
              <span>{isUpYest ? '+' : ''}{yestPct}% vs yest</span>
            </div>
          </div>

          <div className="pt-3 mt-3 border-t border-white/10 grid grid-cols-3 gap-2 text-xs">
            <div className="flex flex-col justify-center items-center py-2 px-2 rounded-xl bg-white/5 border border-white/5">
              <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">Cash</span>
              <span className="text-sm font-mono font-bold text-emerald-400 mt-0.5">{formatCurrency(cashAmt)}</span>
            </div>
            <div className="flex flex-col justify-center items-center py-2 px-2 rounded-xl bg-white/5 border border-white/5">
              <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">UPI</span>
              <span className="text-sm font-mono font-bold text-sky-400 mt-0.5">{formatCurrency(upiAmt)}</span>
            </div>
            <div className="flex flex-col justify-center items-center py-2 px-2 rounded-xl bg-white/5 border border-white/5">
              <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">Card</span>
              <span className="text-sm font-mono font-bold text-purple-400 mt-0.5">{formatCurrency(cardAmt)}</span>
            </div>
          </div>
        </div>

        {/* Card 2: Today's Bills & Average Order Value */}
        <div className="cobb-counter-card col-span-1 p-4 sm:p-5 flex flex-col justify-between transition-all">
          <div>
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">Bills &amp; Avg Ticket (AOV)</span>
            <h3 className="text-2xl sm:text-3xl font-extrabold font-mono tracking-tight text-white mt-1">
              {todayBillsCount} <span className="text-sm font-semibold text-slate-400">Bills</span>
            </h3>
          </div>
          <div className="mt-3 pt-3 border-t border-white/10 space-y-1.5 text-xs font-mono">
            <div className="flex justify-between items-center">
              <span className="text-slate-400">Avg Bill Value:</span>
              <span className="font-bold text-amber-400">{formatCurrency(computedAov)}</span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-slate-400">Yesterday:</span>
              <span className="font-bold text-slate-300">{yesterdayBills} Bills ({formatCurrency(yesterdaySales)})</span>
            </div>
          </div>
        </div>

        {/* Card 3: Week & Month Overview */}
        <div className="cobb-counter-card col-span-1 p-4 sm:p-5 flex flex-col justify-between transition-all">
          <div>
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">Month-to-Date Sales</span>
            <h3 className="text-2xl sm:text-3xl font-extrabold font-mono tracking-tight text-white mt-1">
              {formatCurrency(thisMonthSales)}
            </h3>
          </div>
          <div className="mt-3 pt-3 border-t border-white/10 space-y-1.5 text-xs font-mono">
            <div className="flex justify-between items-center">
              <span className="text-slate-400">This Week:</span>
              <span className="font-bold text-emerald-400">{formatCurrency(thisWeekSales)}</span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-slate-400">Last {wowDayBenchmark.dayName}:</span>
              <span className="font-bold text-slate-300">{formatCurrency(wowDayBenchmark.lastWeekSales)}</span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4 lg:gap-5">
        {/* =========================================================================
            CARD 1: REVENUE CARD WITH TRENDS & PAYMENT BREAKDOWN
            ========================================================================= */}
        <div ref={topCardRef} className="cobb-counter-card col-span-1 p-4 sm:p-5 flex flex-col justify-between transition-all">
          <div className="flex justify-between items-start gap-2">
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">Showroom Revenue</span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold cobb-red-badge">
                  <Calendar className="w-2.5 h-2.5" />
                  {wowDayBenchmark.dayName}
                </span>
              </div>
              <h3 className="text-2xl sm:text-3xl lg:text-4xl font-extrabold font-mono tracking-tight text-white mt-1">
                {formatCurrency(todaySales)}
              </h3>
            </div>
            <div className={`p-2 rounded-xl shrink-0 ${wowDayBenchmark.isAhead
              ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
              : 'bg-rose-500/10 text-rose-400 border border-rose-500/20'
              }`}>
              <TrendingUp className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
          </div>

          {/* WoW Day-Matched Benchmark Delta (e.g. Today vs Last Thursday) */}
          <div className="mt-2.5 px-3 py-2 rounded-xl bg-[#181d27] border border-white/6 transition-all">
            <div className="flex items-center justify-between gap-1 flex-wrap text-[11px]">
              <div className="flex items-center gap-1.5">
                <span className={`w-2 h-2 rounded-full ${wowDayBenchmark.isAhead ? 'bg-emerald-500' : 'bg-rose-500'}`} />
                <span className="text-slate-400 font-medium text-[11px]">
                  vs Last {wowDayBenchmark.dayName}:
                </span>
                <span className="font-mono font-bold text-white text-[11px]">
                  {formatCurrency(wowDayBenchmark.lastWeekSales)}
                </span>
              </div>
              <div className="flex items-center gap-1 font-mono">
                <span className={`px-2 py-0.5 rounded-full text-[10.5px] font-bold ${wowDayBenchmark.isAhead
                  ? 'text-emerald-300 bg-emerald-500/15'
                  : 'text-rose-300 bg-rose-500/15'
                  }`}>
                  {wowDayBenchmark.isAhead ? '+' : ''}{wowDayBenchmark.pctChange}% {wowDayBenchmark.isAhead ? '▲' : '▼'}
                </span>
                <span className={`text-[10.5px] font-bold ${wowDayBenchmark.isAhead ? 'text-emerald-400' : 'text-rose-400'
                  }`}>
                  ({wowDayBenchmark.diff >= 0 ? '+' : '-'}{formatCurrency(Math.abs(wowDayBenchmark.diff))})
                </span>
              </div>
            </div>
          </div>

          <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs mb-1">
            {/* vs Yesterday */}
            <div className="flex items-center gap-1.5">
              {(() => {
                const diff = (overviewStats?.yesterday?.TotalSales || 0) > 0
                  ? ((((overviewStats?.today?.TotalSales || 0) - (overviewStats?.yesterday?.TotalSales || 0)) / (overviewStats?.yesterday?.TotalSales || 0)) * 100).toFixed(1)
                  : (overviewStats?.today?.TotalSales || 0) > 0 ? 100 : 0;
                const isUp = diff >= 0;
                return (
                  <>
                    <span className={`font-mono font-bold text-[11px] px-1.5 py-0.5 rounded-md ${isUp
                      ? 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/10'
                      : 'text-rose-600 dark:text-rose-400 bg-rose-500/10'
                      }`}>
                      {isUp ? '↑' : '↓'} {Math.abs(diff)}%
                    </span>
                    <span className="text-slate-400 text-xs font-medium">vs yest</span>
                  </>
                );
              })()}
            </div>
            {/* vs Last Week (7d total) */}
            <div className="flex items-center gap-1.5">
              {(() => {
                const thisW = overviewStats?.thisWeek?.TotalSales || 0;
                const lastW = overviewStats?.lastWeek?.TotalSales || 0;
                const diff = lastW > 0 ? (((thisW - lastW) / lastW) * 100).toFixed(1) : (thisW > 0 ? 100 : 0);
                const isUp = diff >= 0;
                return (
                  <>
                    <span className={`font-mono font-bold text-[11px] px-1.5 py-0.5 rounded-md ${isUp
                      ? 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/10'
                      : 'text-rose-600 dark:text-rose-400 bg-rose-500/10'
                      }`}>
                      {isUp ? '↑' : '↓'} {Math.abs(diff)}%
                    </span>
                    <span className="text-slate-400 text-xs font-medium">WoW</span>
                  </>
                );
              })()}
            </div>
            {/* vs Last Month */}
            <div className="flex items-center gap-1.5">
              {(() => {
                const thisM = overviewStats?.thisMonth?.TotalSales || 0;
                const lastM = overviewStats?.lastMonth?.TotalSales || 0;
                const diff = lastM > 0 ? (((thisM - lastM) / lastM) * 100).toFixed(1) : (thisM > 0 ? 100 : 0);
                const isUp = diff >= 0;
                return (
                  <>
                    <span className={`font-mono font-bold text-[11px] px-1.5 py-0.5 rounded-md ${isUp
                      ? 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/10'
                      : 'text-rose-600 dark:text-rose-400 bg-rose-500/10'
                      }`}>
                      {isUp ? '↑' : '↓'} {Math.abs(diff)}%
                    </span>
                    <span className="text-slate-400 text-xs font-medium">MoM</span>
                  </>
                );
              })()}
            </div>
          </div>

          <div className="pt-2.5 mt-2 border-t border-slate-100 dark:border-white/10 grid grid-cols-3 gap-1.5 text-xs">
            <div className="flex flex-col justify-center items-center py-1.5 px-1 rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-100 dark:border-white/5">
              <span className="text-[9.5px] font-semibold text-slate-400 uppercase tracking-wider">Cash</span>
              <span className="text-xs sm:text-sm font-mono font-bold text-slate-800 dark:text-slate-200">{formatCurrency((overviewStats?.today?.CashAmount || 0))}</span>
            </div>
            <div className="flex flex-col justify-center items-center py-1.5 px-1 rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-100 dark:border-white/5">
              <span className="text-[9.5px] font-semibold text-slate-400 uppercase tracking-wider">UPI</span>
              <span className="text-xs sm:text-sm font-mono font-bold text-slate-800 dark:text-slate-200">{formatCurrency((overviewStats?.today?.UPIAmount || 0))}</span>
            </div>
            <div className="flex flex-col justify-center items-center py-1.5 px-1 rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-100 dark:border-white/5">
              <span className="text-[9.5px] font-semibold text-slate-400 uppercase tracking-wider">Card</span>
              <span className="text-xs sm:text-sm font-mono font-bold text-slate-800 dark:text-slate-200">{formatCurrency((overviewStats?.today?.CardAmount || 0))}</span>
            </div>
          </div>

          {setShowReconModal && (
            <div className="pt-2 mt-1 border-t border-slate-100 dark:border-white/10 flex justify-between items-center text-[10px]">
              <span className="text-slate-400 font-medium">Counter Drawer</span>
              <button
                type="button"
                onClick={() => setShowReconModal(true)}
                className="text-[#007aff] hover:opacity-80 font-bold flex items-center gap-1 cursor-pointer transition-opacity"
              >
                <span>Reconcile</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            </div>
          )}
        </div>

        {/* =========================================================================
            CARD 2: DAILY SALES TARGET / PACE (APPLE WATCH RINGS OR BAR)
            ========================================================================= */}
        <div className="cobb-counter-card col-span-1 p-4 sm:p-5 flex flex-col justify-between transition-all relative overflow-hidden">
          <div className="space-y-2 relative z-10">
            {/* Header */}
            <div className="flex justify-between items-start">
              <div>
                <div className="flex items-center gap-1.5">
                  <Target className="w-3.5 h-3.5 text-rose-500" />
                  <span className="text-[10px] sm:text-xs font-bold text-slate-400 uppercase tracking-wider block">Showroom Target</span>
                  {userRole === 'owner' && (
                    <button
                      type="button"
                      onClick={() => {
                        if (typeof setActiveTab === 'function') setActiveTab('owner_hub');
                        else window.dispatchEvent(new CustomEvent('cobb_open_owner_hub'));
                      }}
                      className="p-0.5 rounded text-slate-400 hover:text-rose-400 transition-colors cursor-pointer"
                      title="Click to edit Daily Target & Store Inputs directly on mobile"
                    >
                      <Settings className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
                    </button>
                  )}
                </div>
                <h3 className="text-xl sm:text-2xl lg:text-3xl font-extrabold font-mono tracking-tight text-white mt-0.5">
                  {formatCurrency(DAILY_TARGET)}
                </h3>
              </div>

              <div className="flex flex-col items-end gap-1">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setTargetViewMode((m) => (m === 'rings' ? 'bar' : 'rings'))}
                    className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-white/10 hover:bg-white/20 text-slate-300 transition-all cursor-pointer"
                    title={targetViewMode === 'rings' ? 'Switch to Bar View' : 'Switch to 3-Ring Activity Halo'}
                  >
                    {targetViewMode === 'rings' ? '⭕ Rings' : '📊 Bar'}
                  </button>
                  <span className="text-[10px] sm:text-xs font-bold font-mono px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-400 border border-rose-500/25">
                    {targetProgress.toFixed(0)}%
                  </span>
                </div>
                <span className="text-[10px] font-mono text-slate-400">
                  {isTargetMet ? '🎯 Target Hit' : `Gap: ${formatCurrency(remainingTarget)}`}
                </span>
              </div>
            </div>

            {targetViewMode === 'rings' ? (
              <div className="py-1 relative z-10 flex flex-col items-center justify-center">
                <AppleWatchRings
                  size={84}
                  layout="col"
                  todaySales={overviewStats?.today?.TotalSales || 0}
                  dailyTarget={DAILY_TARGET}
                  todayBills={overviewStats?.today?.BillCount || 0}
                  expectedBills={Math.max(15, Math.round(DAILY_TARGET / 3500))}
                  targetMargin={targetMargin}
                  actualMargin={targetMargin}
                  formatCurrency={formatCurrency}
                  showLegend={true}
                />
              </div>
            ) : (
              <>
                {/* Detailed Target Sub-Grid (Achieved vs Gap) */}
                <div className="grid grid-cols-2 gap-1.5 pt-1 text-xs font-mono">
                  <div className="p-2.5 rounded-xl bg-[#181d27] border border-white/6 flex flex-col justify-center">
                    <span className="text-[9px] text-slate-400 uppercase font-bold">Achieved Today</span>
                    <span className="font-bold text-white mt-0.5">+{formatCurrency(todaySales)}</span>
                    <span className="text-[9px] text-slate-400">{overviewStats?.today?.BillCount || 0} Bills</span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[#181d27] border border-white/6 flex flex-col justify-center">
                    <span className="text-[9px] text-slate-400 uppercase font-bold">Remaining Gap</span>
                    <span className={`font-bold mt-0.5 ${isTargetMet ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {isTargetMet ? '🎯 Conquered' : formatCurrency(remainingTarget)}
                    </span>
                    <span className="text-[9px] text-slate-400">Pace: ~{formatCurrency(hourlyTargetPace)}/hr</span>
                  </div>
                </div>

                {/* Progress Bar & Gap Info */}
                <div className="pt-1">
                  <div className="w-full bg-white/10 rounded-full h-2 overflow-hidden">
                    <div
                      className="bg-rose-500 h-full rounded-full transition-all duration-700"
                      style={{ width: `${Math.min(100, targetProgress)}%` }}
                    ></div>
                  </div>
                  <div className="flex justify-between items-center text-[10.5px] mt-1.5 font-medium">
                    <span className="text-slate-400 font-mono">
                      Sales: {formatCurrency(todaySales)} <span className="font-bold text-slate-300">({targetProgress.toFixed(0)}%)</span>
                    </span>
                    {isTargetMet ? (
                      <span className="text-emerald-400 font-bold flex items-center gap-1">
                        <CheckCircle2 className="w-3 h-3" /> Target Met!
                      </span>
                    ) : (
                      <span className="text-rose-400 font-mono font-bold">
                        {formatCurrency(remainingTarget)} left
                      </span>
                    )}
                  </div>
                </div>

                {/* Pacing Info */}
                <div className="text-[10px] text-slate-400 flex items-center justify-between font-mono pt-0.5">
                  <span className="text-slate-400">
                    Pace needed: <strong className="text-slate-300">~{formatCurrency(hourlyTargetPace)}/hr</strong> ({hoursLeftToday.toFixed(1)}h left)
                  </span>
                  <span className={`font-semibold ${isTargetMet ? 'text-emerald-400' : 'text-slate-400'}`}>
                    {isTargetMet ? 'Pacing: 100%+' : 'On Target Run'}
                  </span>
                </div>
              </>
            )}
          </div>

          {/* Footer */}
          <div className="pt-2 mt-2 border-t border-white/6 text-[10.5px] flex justify-between items-center text-slate-400 relative z-10">
            <span className="font-medium font-mono text-slate-400">
              Run Rate: <strong className="text-slate-300">~{formatCurrency(hourlyTargetPace)}/hr</strong>
            </span>
            <button
              type="button"
              onClick={() => window.dispatchEvent(new Event('cobb_open_store_expenses'))}
              className="font-bold text-rose-400 hover:text-rose-300 flex items-center gap-0.5 cursor-pointer transition-colors"
              title="Edit Store Expenses & Target"
            >
              <span>Target</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          </div>
        </div>

        {/* =========================================================================
            CARD 3: DAILY BREAKEVEN (DETAILED 2-WAY DYNAMIC METRIC ENGINE + SIMULATOR)
            ========================================================================= */}
        <div id="dashboard-breakeven-card" className="cobb-counter-card col-span-1 p-4 sm:p-5 flex flex-col justify-between transition-all relative overflow-hidden">
          <div className="space-y-2 relative z-10">
            {/* Header */}
            <div className="flex justify-between items-start">
              <div>
                <div className="flex items-center gap-1.5">
                  <Scale className="w-3.5 h-3.5 text-amber-500" />
                  <span className="text-[10px] sm:text-xs font-bold text-slate-400 uppercase tracking-wider block">Showroom Breakeven (Daily)</span>
                  {userRole === 'owner' && (
                    <button
                      type="button"
                      onClick={() => {
                        if (typeof setActiveTab === 'function') setActiveTab('owner_hub');
                        else window.dispatchEvent(new CustomEvent('cobb_open_owner_hub'));
                      }}
                      className="p-0.5 rounded text-slate-400 hover:text-amber-500 transition-colors cursor-pointer"
                      title="Click to edit Daily OpEx & Margin % directly on mobile"
                    >
                      <Settings className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
                    </button>
                  )}
                </div>
                <h3 className="text-xl sm:text-2xl lg:text-3xl font-extrabold font-mono tracking-tight text-white mt-0.5">
                  {todayAdjustedBEP === 0 ? '₹0 (Pre-Paid 🎉)' : formatCurrency(todayAdjustedBEP)}
                </h3>
              </div>

              <div className="flex flex-col items-end gap-1">
                {isTodayBreakevenMet ? (
                  <button
                    type="button"
                    onClick={() => triggerBreakevenCelebration(true)}
                    className="px-2 py-0.5 rounded-full bg-emerald-500 text-white font-bold text-[10px] flex items-center gap-1 cursor-pointer hover:opacity-90 transition-opacity"
                    title="Replay Breakeven Fanfare & Confetti Explosion"
                  >
                    <Sparkles className="w-3 h-3 fill-white" /> Met 🎉
                  </button>
                ) : (
                  <span className={`text-[10px] font-bold font-mono px-2 py-0.5 rounded-full ${isSurplus
                    ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                    : isDeficit
                      ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                      : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                    }`}>
                    {isSurplus
                      ? `+${formatCurrency(surplusProfit)} Cushion`
                      : isDeficit
                        ? `+${formatCurrency(carriedDeficit)} Deficit`
                        : 'Base Target'}
                  </span>
                )}
                <span className="text-[10px] font-mono text-slate-400">
                  Base: {formatCurrency(bep)}
                </span>
              </div>
            </div>

            {/* Feature 5: Expandable What-If Simulator Panel */}
            {showWhatIf ? (
              <div className="p-3 rounded-xl border border-amber-500/40 bg-slate-950/90 space-y-2 animate-fade-in font-mono text-xs">
                <div className="flex justify-between items-center">
                  <span className="text-[10px] font-bold uppercase text-amber-400 flex items-center gap-1">
                    <Sliders className="w-3 h-3 text-amber-400" /> What-If Sales Simulator
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowWhatIf(false)}
                    className="text-slate-400 hover:text-white cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-slate-400">Extra Sales Today:</span>
                    <span className="font-bold text-amber-300">+{formatCurrency(simExtraSales)}</span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="50000"
                    step="1000"
                    value={simExtraSales}
                    onChange={(e) => setSimExtraSales(Number(e.target.value))}
                    className="w-full accent-amber-500 cursor-pointer h-1.5 bg-slate-800 rounded-lg"
                  />
                  <div className="flex gap-1 pt-0.5">
                    {[2000, 5000, 10000, 20000].map((amt) => (
                      <button
                        key={amt}
                        type="button"
                        onClick={() => setSimExtraSales(amt)}
                        className={`px-1.5 py-0.5 rounded text-[9.5px] border cursor-pointer ${simExtraSales === amt
                          ? 'bg-amber-500 text-slate-950 font-bold border-amber-400'
                          : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-slate-200'
                          }`}
                      >
                        +₹{amt / 1000}k
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => setSimExtraSales(0)}
                      className="px-1.5 py-0.5 rounded text-[9.5px] border bg-slate-900 text-slate-400 border-slate-800 hover:text-slate-200 ml-auto cursor-pointer flex items-center gap-0.5"
                    >
                      <RotateCcw className="w-2.5 h-2.5" /> 0
                    </button>
                  </div>
                </div>

                {/* Simulated Impact Box */}
                <div className="p-2 rounded-lg bg-slate-900 border border-slate-800 text-[10px] space-y-1">
                  <div className="flex justify-between">
                    <span className="text-slate-400">Simulated Today Sales:</span>
                    <span className="font-bold text-slate-200">{formatCurrency(simTotalSales)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Today Net Profit:</span>
                    <span className={`font-bold ${simTodayNetProfit >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {simTodayNetProfit >= 0 ? `+${formatCurrency(simTodayNetProfit)}` : `-${formatCurrency(Math.abs(simTodayNetProfit))}`}
                    </span>
                  </div>
                  <div className="flex justify-between border-t border-slate-800 pt-1">
                    <span className="text-amber-400 font-bold">Tomorrow's New BEP:</span>
                    <span className={`font-bold ${isSimTomorrowPrePaid ? 'text-emerald-400' : 'text-amber-300'}`}>
                      {isSimTomorrowPrePaid ? '₹0 (100% Pre-Paid 🎉)' : formatCurrency(simTomorrowBEP)}
                    </span>
                  </div>
                </div>
              </div>
            ) : (
              <>
                {/* Detailed Financial Sub-Grid (OpEx Cost vs Gross Margin) */}
                <div className="grid grid-cols-2 gap-1.5 pt-1 text-xs font-mono">
                  <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-100 dark:border-white/5 flex flex-col justify-center">
                    <span className="text-[9px] text-slate-400 uppercase font-bold">Base Daily OpEx</span>
                    <span className="font-bold text-slate-800 dark:text-slate-200 mt-0.5">₹{DAILY_EXPENSE.toLocaleString('en-IN')}/day</span>
                    <span className="text-[9px] text-slate-400">Fixed Cost ({targetMargin}% Margin)</span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-100 dark:border-white/5 flex flex-col justify-center">
                    <span className="text-[9px] text-slate-400 uppercase font-bold">Margin Earned</span>
                    <span className="font-bold text-slate-800 dark:text-slate-200 mt-0.5">+{formatCurrency(todayGrossProfit)}</span>
                    <span className="text-[9px] text-slate-400">{Math.round((todaySales * marginFrac) > 0 ? ((todaySales * marginFrac) / DAILY_EXPENSE) * 100 : 0)}% of Daily OpEx</span>
                  </div>
                </div>

                {/* Progress Bar & Gap Info */}
                <div className="pt-1">
                  <div className="w-full bg-slate-100 dark:bg-white/10 rounded-full h-2 overflow-hidden">
                    <div
                      className="bg-amber-500 h-full rounded-full transition-all duration-700"
                      style={{ width: `${Math.min(100, todayBEPProgressPct)}%` }}
                    ></div>
                  </div>
                  <div className="flex justify-between items-center text-[10.5px] mt-1.5 font-medium">
                    <span className="text-slate-400 font-mono">
                      Sales: {formatCurrency(todaySales)} <span className="font-bold text-slate-700 dark:text-slate-300">({todayBEPProgressPct}%)</span>
                    </span>
                    {isTodayBreakevenMet ? (
                      <span className="text-emerald-500 font-bold flex items-center gap-1">
                        <CheckCircle2 className="w-3 h-3" /> Met Today
                      </span>
                    ) : (
                      <span className="text-amber-500 font-mono font-bold">
                        {formatCurrency(remainingTodayBEP)} left
                      </span>
                    )}
                  </div>
                </div>

                {/* Pacing / Pure Profit Indicator */}
                <div className="text-[10px] text-slate-400 flex items-center justify-between font-mono pt-0.5">
                  {isTodayBreakevenMet ? (
                    <span className="text-emerald-500 font-bold flex items-center gap-1">
                      <Zap className="w-3 h-3 fill-emerald-500" /> Pure Profit Mode Active!
                    </span>
                  ) : (
                    <span className="text-slate-400">
                      Pace needed: <strong className="text-slate-700 dark:text-slate-300">~{formatCurrency(hourlyRunRateNeeded)}/hr</strong> ({billsNeededEstimate} bills)
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowWhatIf(true)}
                    className="text-[10px] font-bold text-amber-500 hover:text-amber-600 dark:hover:text-amber-400 cursor-pointer flex items-center gap-0.5"
                    title="Simulate extra sales impact on tomorrow's BEP"
                  >
                    <Sliders className="w-2.5 h-2.5" /> What-If
                  </button>
                </div>
              </>
            )}
          </div>

          {/* Footer info: Net P&L & Quick Actions */}
          <div className="pt-2 mt-2 border-t border-slate-100 dark:border-white/10 text-[10.5px] flex justify-between items-center text-slate-400 relative z-10">
            <div className="flex items-center gap-1 font-mono font-bold">
              <span className="text-slate-400 font-normal">Today Net:</span>
              <span className={isTodayProfitable ? 'text-emerald-500 font-bold' : 'text-rose-500 font-bold'}>
                {isTodayProfitable ? `+${formatCurrency(todayNetProfit)}` : `-${formatCurrency(Math.abs(todayNetProfit))}`}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowTrendChartModal(true)}
                className="font-bold text-slate-400 hover:text-slate-600 dark:hover:text-white flex items-center gap-0.5 cursor-pointer transition-colors"
                title="View Visual Compounding Curve Chart"
              >
                <LineChart className="w-3 h-3 text-slate-400" />
                <span>Chart</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab ? setActiveTab('pocket_khata') : window.dispatchEvent(new Event('cobb_open_store_expenses'))}
                className="font-bold text-rose-400 hover:text-rose-300 flex items-center gap-0.5 cursor-pointer transition-colors"
                title="Open Dynamic Breakeven Ledger"
              >
                <span>Ledger</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            </div>
          </div>
        </div>

        {/* =========================================================================
            CARD 4: MONTHLY BREAKEVEN (DETAILED MTD OPEX RECOVERY & CUMULATIVE HEALTH)
            ========================================================================= */}
        <div className="cobb-counter-card col-span-1 p-4 sm:p-5 flex flex-col justify-between transition-all relative overflow-hidden">
          <div className="space-y-2 relative z-10">
            {/* Header */}
            <div className="flex justify-between items-start">
              <div>
                <div className="flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-rose-500" />
                  <span className="text-[10px] sm:text-xs font-bold text-slate-400 uppercase tracking-wider block">Showroom Breakeven (Monthly)</span>
                </div>
                <h3 className="text-xl sm:text-2xl lg:text-3xl font-extrabold font-mono tracking-tight text-white mt-0.5">
                  {formatCurrency(monthlyBEP)}
                </h3>
              </div>
              <div className="flex flex-col items-end gap-1">
                <span className="text-[10px] font-bold font-mono px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-400 border border-rose-500/25">
                  Day {currentDayOfMonth}/{daysInMonth} ({monthBEPProgressPct}%)
                </span>
                <span className="text-[10px] font-mono text-slate-400">
                  OpEx: ₹{Math.round(monthlyFixedOpEx / 1000)}k/mo
                </span>
              </div>
            </div>

            {/* Detailed Financial Sub-Grid (Fixed OpEx vs MTD Margin Earned) */}
            <div className="grid grid-cols-2 gap-1.5 pt-1 text-xs font-mono">
              <div className="p-2.5 rounded-xl bg-[#181d27] border border-white/6 flex flex-col justify-center">
                <span className="text-[9px] text-slate-400 uppercase font-bold">Monthly OpEx</span>
                <span className="font-bold text-white mt-0.5">₹{monthlyFixedOpEx.toLocaleString('en-IN')}</span>
                <span className="text-[9px] text-slate-400">
                  {expCfg?.rent ? `Rent ₹${Math.round(expCfg.rent / 1000)}k • Staff ₹${Math.round((expCfg.staffSalary || 45000) / 1000)}k` : 'Store Fixed Cost'}
                </span>
              </div>
              <div className="p-2.5 rounded-xl bg-[#181d27] border border-white/6 flex flex-col justify-center">
                <span className="text-[9px] text-slate-400 uppercase font-bold">MTD Margin Retained</span>
                <span className="font-bold text-white mt-0.5">+{formatCurrency(mtdMarginEarned)}</span>
                <span className="text-[9px] text-slate-400">{costCoveredPct}% OpEx Covered</span>
              </div>
            </div>

            {/* Monthly Progress Bar & Gap Info */}
            <div className="pt-1">
              <div className="w-full bg-white/10 rounded-full h-2 overflow-hidden">
                <div
                  className="bg-rose-500 h-full rounded-full transition-all duration-700"
                  style={{ width: `${Math.min(100, monthBEPProgressPct)}%` }}
                ></div>
              </div>
              <div className="flex justify-between items-center text-[10.5px] mt-1.5 font-medium">
                <span className="text-slate-400 font-mono">
                  MTD: {formatCurrency(mtdSales)} <span className="font-bold text-slate-300">({monthBEPProgressPct}%)</span>
                </span>
                {isMonthBEPMet ? (
                  <span className="text-emerald-400 font-bold flex items-center gap-1">
                    <CheckCircle2 className="w-3 h-3" /> BEP Covered!
                  </span>
                ) : (
                  <span className="text-rose-400 font-mono font-bold">
                    {formatCurrency(remainingMonthBEP)} left
                  </span>
                )}
              </div>
            </div>

            {/* Pacing / Projected Month-End Health */}
            <div className="text-[10px] text-slate-400 flex items-center justify-between font-mono pt-0.5">
              {isMonthBEPMet ? (
                <span className="text-emerald-400 font-bold flex items-center gap-1">
                  <ShieldCheck className="w-3 h-3 text-emerald-400" /> Full Month Cost Covered!
                </span>
              ) : (
                <span className="text-slate-400">
                  Pace needed: <strong className="text-slate-300">{formatCurrency(dailyPaceNeededForMonth)}/day</strong> ({daysRemainingInMonth}d left)
                </span>
              )}
              <span className="text-slate-500">Pacing: {formatCurrency(projectedMonthSales)}</span>
            </div>
          </div>

          {/* Footer info: Month Rolling P&L & Link to Financial Details */}
          <div className="pt-2 mt-2 border-t border-white/6 text-[10.5px] flex justify-between items-center text-slate-400 relative z-10">
            <div className="flex items-center gap-1 font-mono font-bold">
              <span className="text-slate-400 font-normal">Month:</span>
              <span className={isMonthProfitable ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'}>
                {isMonthProfitable ? `+${formatCurrency(monthRollingBalance)}` : `-${formatCurrency(Math.abs(monthRollingBalance))}`}
              </span>
              <span className="text-[9.5px] text-slate-500 font-normal">
                ({profitDaysCount}W/{lossDaysCount}L)
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowTrendChartModal(true)}
                className="font-bold text-slate-400 hover:text-white flex items-center gap-0.5 cursor-pointer transition-colors"
                title="View Visual Compounding Curve Chart"
              >
                <LineChart className="w-3 h-3 text-slate-400" />
                <span>Chart</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab ? setActiveTab('pocket_khata') : setActiveTab('pnl')}
                className="font-bold text-rose-400 hover:text-rose-300 flex items-center gap-0.5 cursor-pointer transition-colors"
                title="View Monthly Financial Ledger"
              >
                <span>Overview</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Feature 4: Modal Trend Chart Overlay */}
      {showTrendChartModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/90 animate-fade-in">
          <div className="w-full max-w-4xl max-h-[90vh] overflow-y-auto custom-scrollbar animate-slide-up">
            <DynamicBreakevenTrendChart
              history={dynamicBEPData?.history || []}
              baseDailyBEP={bep}
              baseDailyOpEx={DAILY_EXPENSE}
              targetMarginPct={targetMargin}
              darkMode={darkMode}
              formatCurrency={formatCurrency}
              onClose={() => setShowTrendChartModal(false)}
            />
          </div>
        </div>
      )}
    </>
  );
};

export default ExecutiveKpiStrip;

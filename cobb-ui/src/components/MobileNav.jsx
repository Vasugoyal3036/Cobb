import React, { useState } from 'react';
import {
  LayoutDashboard,
  Receipt,
  Search,
  Trophy,
  Menu,
  Wallet,
  Scissors,
  FileText,
  LineChart,
  Calculator,
  ChevronDown,
  ChevronUp,
  Sparkles,
  Smartphone,
  Sliders,
  Tag,
  ArrowLeftRight,
  MessageSquare,
  Star
} from 'lucide-react';

export default function MobileNav({
  activeTab,
  setActiveTab,
  setShowCommandBar,
  setShowActionCenter,
  setIsMobileMenuOpen,
  handleGenerateEodReport,
  setShowReconModal,
  darkMode
}) {
  const [showQuickDock, setShowQuickDock] = useState(true);

  const quickActions = [
    {
      id: 'whatsapp_inbox',
      label: 'WA Inbox',
      icon: MessageSquare,
      color: 'teal',
      onClick: () => setActiveTab('whatsapp_inbox')
    },
    {
      id: 'ratings',
      label: 'Ratings & Polls',
      icon: Star,
      color: 'amber',
      onClick: () => setActiveTab('ratings')
    },
    {
      id: 'pending_tags',
      label: 'Pending Tags',
      icon: Tag,
      color: 'amber',
      onClick: () => setActiveTab('pending_tags')
    },
    {
      id: 'ibt',
      label: 'Branch Transfer',
      icon: ArrowLeftRight,
      color: 'blue',
      onClick: () => setActiveTab('ibt')
    },
    {
      id: 'owner_hub',
      label: 'Store Inputs',
      icon: Sliders,
      color: 'purple',
      onClick: () => setActiveTab('owner_hub')
    },
    {
      id: 'stock_explorer',
      label: 'Stock Query',
      icon: Sparkles,
      color: 'teal',
      onClick: () => setActiveTab('stock_explorer')
    },
    {
      id: 'stock_checker',
      label: 'Stock Check',
      icon: Smartphone,
      color: 'amber',
      onClick: () => setActiveTab('stock_checker')
    },
    {
      id: 'pocket_khata',
      label: 'Pocket Khata',
      icon: Wallet,
      color: 'amber',
      onClick: () => setActiveTab('pocket_khata')
    },
    {
      id: 'alterations',
      label: 'Alterations',
      icon: Scissors,
      color: 'indigo',
      onClick: () => setActiveTab('alterations')
    },
    {
      id: 'eod',
      label: 'EOD Digest',
      icon: FileText,
      color: 'blue',
      onClick: () => {
        if (typeof handleGenerateEodReport === 'function') {
          handleGenerateEodReport();
        } else {
          window.dispatchEvent(new CustomEvent('cobb_open_eod'));
        }
      }
    },
    {
      id: 'breakeven',
      label: 'Breakeven',
      icon: LineChart,
      color: 'yellow',
      onClick: () => {
        if (activeTab !== 'dashboard') {
          setActiveTab('dashboard');
        }
        setTimeout(() => {
          window.dispatchEvent(new CustomEvent('cobb_open_breakeven_chart'));
          window.dispatchEvent(new CustomEvent('cobb_focus_breakeven'));
        }, 120);
      }
    },
    {
      id: 'cash_recon',
      label: 'Cash Recon',
      icon: Calculator,
      color: 'teal',
      onClick: () => {
        if (typeof setShowReconModal === 'function') {
          setShowReconModal(true);
        } else {
          window.dispatchEvent(new CustomEvent('cobb_open_recon'));
        }
      }
    }
  ];

  const navItems = [
    {
      id: 'dashboard',
      label: 'Home',
      icon: LayoutDashboard,
      onClick: () => setActiveTab('dashboard')
    },
    {
      id: 'live',
      label: 'Bills',
      icon: Receipt,
      onClick: () => setActiveTab('live')
    },
    {
      id: 'search',
      label: 'Search',
      icon: Search,
      isAction: true,
      highlight: true,
      onClick: () => setShowCommandBar(true)
    },
    {
      id: 'staff_leaderboard',
      label: 'Floor Race',
      icon: Trophy,
      onClick: () => setActiveTab('staff_leaderboard')
    },
    {
      id: 'menu',
      label: 'More',
      icon: Menu,
      isAction: true,
      onClick: () => {
        if (typeof setIsMobileMenuOpen === 'function') {
          setIsMobileMenuOpen(true);
        }
      }
    }
  ];

  return (
    <div
      role="navigation"
      aria-label="Mobile Navigation"
      className="lg:hidden fixed bottom-0 left-0 right-0 z-[60] select-none pointer-events-none"
    >
      {/* ── Ergonomic Quick Action Capsule Strip ── */}
      <div className="pointer-events-auto px-2.5 pb-1 flex flex-col items-center">
        {/* Compact Toggle Handle */}
        <div className="flex items-center justify-between w-full max-w-md px-1 mb-0.5">
          <div className="flex items-center gap-1.5">
            <span className="flex h-1.5 w-1.5 rounded-full bg-emerald-400" />
            <span className={`text-[9.5px] font-black uppercase tracking-wider ${
              darkMode ? 'text-slate-400' : 'text-slate-500'
            }`}>
              Quick Shortcuts
            </span>
          </div>
          <button
            type="button"
            onClick={() => setShowQuickDock(prev => !prev)}
            className={`px-1.5 py-0.5 rounded-full text-[9px] font-bold flex items-center gap-0.5 transition-colors cursor-pointer ${
              darkMode
                ? 'bg-white/[0.06] hover:bg-white/[0.1] text-slate-400 hover:text-slate-200'
                : 'bg-slate-200/70 hover:bg-slate-300 text-slate-600'
            }`}
            title={showQuickDock ? "Hide Quick Dock" : "Show Quick Dock"}
          >
            <span>{showQuickDock ? 'Hide' : 'Show'}</span>
            {showQuickDock ? <ChevronDown className="w-2.5 h-2.5" /> : <ChevronUp className="w-2.5 h-2.5" />}
          </button>
        </div>

        {/* Scrollable Action Capsule Bar */}
        {showQuickDock && (
          <div className={`w-full max-w-md py-1.5 px-2 rounded-2xl border shadow-xl flex items-center gap-2 overflow-x-auto no-scrollbar transition-colors duration-200 ${
            darkMode
              ? 'bg-[#0a0d16] border-white/10 text-white shadow-black/60'
              : 'bg-white border-slate-200/90 text-slate-900 shadow-slate-300/40'
          }`}>
            {quickActions.map(action => {
              const Icon = action.icon;
              const isActive = activeTab === action.id;

              return (
                <button
                  key={action.id}
                  type="button"
                  onClick={action.onClick}
                  className={`px-2.5 py-1.5 rounded-xl border text-[11px] font-black flex items-center gap-1.5 shrink-0 transition-all cursor-pointer active:scale-95 shadow-xs ${
                    isActive
                      ? action.color === 'emerald'
                        ? 'bg-emerald-600 text-white border-emerald-400 shadow-emerald-500/30'
                        : action.color === 'amber'
                          ? 'bg-amber-600 text-white border-amber-400 shadow-amber-500/30'
                          : action.color === 'indigo'
                            ? 'bg-indigo-600 text-white border-indigo-400 shadow-indigo-500/30'
                            : action.color === 'blue'
                              ? 'bg-blue-600 text-white border-blue-400 shadow-blue-500/30'
                              : 'bg-teal-600 text-white border-teal-400 shadow-teal-500/30'
                      : darkMode
                        ? 'bg-white/[0.05] hover:bg-white/[0.09] text-slate-200 border-white/[0.08]'
                        : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-200'
                  }`}
                >
                  <Icon className={`w-3.5 h-3.5 ${
                    isActive
                      ? 'text-white'
                      : action.color === 'emerald'
                        ? 'text-emerald-400'
                        : action.color === 'amber'
                          ? 'text-amber-400'
                          : action.color === 'indigo'
                            ? 'text-indigo-400'
                            : action.color === 'blue'
                              ? 'text-blue-400'
                              : 'text-amber-300'
                  }`} />
                  <span className="whitespace-nowrap">{action.label}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* ── Primary 5-Tab Bottom Dock ── */}
      <nav
        className={`pointer-events-auto border-t transition-colors duration-200 ${
          darkMode
            ? 'bg-[#050505]/95 backdrop-blur-md border-white/8 text-zinc-400'
            : 'bg-white border-[#e5e5ea] text-slate-500 shadow-xs'
        }`}
      >
        <div className="flex items-center justify-around px-3 pt-1 pb-safe">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;

            // Raised Center Universal Action Orb (Spotlight Search)
            if (item.highlight) {
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={item.onClick}
                  className="relative -mt-5 flex flex-col items-center justify-center group cursor-pointer focus:outline-none"
                  title="Universal Search (Ctrl+K)"
                >
                  <div className="relative">
                    {/* Elevated Button Tile */}
                    <div className="relative w-11 h-11 cobb-emblem-red text-white flex items-center justify-center shadow-lg border border-white/20 transform active:scale-92 transition-transform duration-150">
                      <Icon className="w-5 h-5 text-white" />
                    </div>
                  </div>
                  <span className="text-[9.5px] font-black text-red-500 mt-0.5 tracking-tight uppercase">
                    {item.label}
                  </span>
                </button>
              );
            }

            return (
              <button
                key={item.id}
                type="button"
                onClick={item.onClick}
                className={`flex-1 py-1 flex flex-col items-center justify-center transition-all cursor-pointer focus:outline-none active:scale-92 ${
                  isActive
                    ? 'text-red-500 font-bold'
                    : darkMode
                      ? 'text-zinc-400 hover:text-zinc-200'
                      : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <div
                  className={`relative p-1 rounded-xl transition-all duration-200 ${
                    isActive
                      ? 'bg-red-500/15 text-red-500'
                      : ''
                  }`}
                >
                  <Icon className="w-4.5 h-4.5" />
                  {isActive && (
                    <span
                      className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-1.5 h-1.5 rounded-full bg-red-500"
                    />
                  )}
                </div>
                <span
                  className={`text-[9.5px] mt-0.5 tracking-tight ${
                    isActive ? 'font-bold' : 'font-medium'
                  }`}
                >
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}

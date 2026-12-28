import React, { useState, useEffect, Suspense, lazy } from 'react';
import RolePinModal from './RolePinModal';
import axios from 'axios';
import OrsLogo from './OrsLogo';
import PwaInstallBanner from './PwaInstallBanner';

// Lazy-loaded heavy administrative and DevOps modals to minimize bundle size
const SetupWizardModal = lazy(() => import('./SetupWizardModal'));
const SystemHealthModal = lazy(() => import('./SystemHealthModal'));
const StoreExpensesModal = lazy(() => import('./StoreExpensesModal'));
import {
  User,
  MessageCircle,
  Users,
  UserPlus,
  AlertCircle,
  MessageSquare,
  LayoutDashboard,
  Receipt,
  TrendingUp,
  Package,
  Terminal,
  Play,
  Square,
  Radio,
  Clock,
  Archive,
  Send,
  ChevronDown,
  ChevronUp,
  Layers,
  Tag,
  Calendar,
  BarChart3,
  Search,
  X,
  MoreHorizontal,
  UserCheck,
  ShoppingBag,
  Sparkles,
  Wand2,
  TrendingDown,
  Activity,
  Megaphone,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  Star,
  Sun,
  Moon,
  Shirt,
  Scissors,
  Calculator,
  Database,
  FileText,
  Grid,
  DollarSign,
  CheckCircle2,
  Menu,
  Barcode,
  Scan,
  Flame,
  Award,
  Trophy,
  RotateCcw,
  Map,
  Crown,
  ThumbsUp,
  Upload,
  Percent,
  CheckCircle,
  AlertTriangle,
  ClipboardList,
  Wallet,
  AlarmClock,
  Truck,
  Printer,
  Bell,
  BellRing,
  Volume2,
  Banknote,
  Lock,
  Smartphone,
  Fingerprint,
  Sliders
} from 'lucide-react';
const BiometricModal = lazy(() => import('./BiometricModal'));
const GlobalCommandBar = lazy(() => import('./GlobalCommandBar'));
const ActionCenterModal = lazy(() => import('./ActionCenterModal'));
const RackAuditModal = lazy(() => import('./RackAuditModal'));
import MobileNav from './MobileNav';
import { getEnrolledPasskey } from '../utils/webauthn';
import { THEMES } from './DashboardBackground';

const navigationItems = [
  {
    category: "Overview & P&L", items: [
      { id: "dashboard", label: "Dashboard", icon: LayoutDashboard, colorClass: "text-sky-500 dark:text-sky-400 font-bold", activeColorClass: "bg-sky-500/15 text-sky-600 dark:text-sky-400 font-bold border-l-2 border-sky-500 shadow-sm shadow-sky-500/20" },
      { id: "owner_hub", label: "📱 Store Control Hub", icon: Sliders, colorClass: "text-purple-600 dark:text-purple-400 hover:bg-slate-900 hover:text-white font-bold", activeColorClass: "bg-purple-500/15 text-purple-600 dark:text-purple-400 font-bold border-l-2 border-purple-500 shadow-sm shadow-purple-500/20" },
      { id: "pnl", label: "Sales & P&L Statement", icon: DollarSign, colorClass: "text-green-600 dark:text-green-400 hover:bg-slate-900 hover:text-white", activeColorClass: "bg-green-500/15 text-green-600 dark:text-green-400 font-bold border-l-2 border-green-500 shadow-sm shadow-green-500/20" },
      { id: "gst", label: "GST & Tax Summary", icon: FileText, colorClass: "text-emerald-600 dark:text-emerald-400 hover:bg-slate-900 hover:text-white", activeColorClass: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-bold border-l-2 border-emerald-500 shadow-sm shadow-emerald-500/20" },
      { id: "analytics", label: "Visual Rush Chart", icon: Clock, colorClass: "text-cyan-600 dark:text-cyan-400", activeColorClass: "bg-cyan-500/15 text-cyan-600 dark:text-cyan-400 font-bold border-l-2 border-cyan-500 shadow-sm shadow-cyan-500/20" },
      { id: "monthly", label: "Monthly Products", icon: Calendar, colorClass: "text-indigo-600 dark:text-indigo-400", activeColorClass: "bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 font-bold border-l-2 border-indigo-500 shadow-sm shadow-indigo-500/20" },
    ]
  },

  {
    category: "Operations", items: [
      { id: "live", label: "Transactions & Bills", icon: Receipt, colorClass: "text-blue-600 dark:text-blue-400 hover:bg-slate-900 hover:text-white", activeColorClass: "bg-blue-500/15 text-blue-600 dark:text-blue-400 font-bold border-l-2 border-blue-500 shadow-sm shadow-blue-500/20" },
      { id: "staff_leaderboard", label: "Staff Leaderboard & Incentives", icon: Trophy, colorClass: "text-yellow-600 dark:text-yellow-400 hover:bg-slate-900 hover:text-white", activeColorClass: "bg-yellow-500/15 text-yellow-600 dark:text-yellow-400 font-bold border-l-2 border-yellow-500 shadow-sm shadow-yellow-500/20" },
      { id: "pocket_khata", label: "Daily Expenses & Net Earned", icon: Wallet, colorClass: "text-amber-600 dark:text-amber-400 hover:bg-slate-900 hover:text-white", activeColorClass: "bg-amber-500/15 text-amber-600 dark:text-amber-400 font-bold border-l-2 border-amber-500 shadow-sm shadow-amber-500/20" },
      { id: "denomination", label: "Cash Drawer Denomination", icon: Banknote, colorClass: "text-emerald-600 dark:text-emerald-400 hover:bg-slate-900 hover:text-white", activeColorClass: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-bold border-l-2 border-emerald-500 shadow-sm shadow-emerald-500/20" },
      { id: "hold_desk", label: "Hold & Reserve Desk", icon: AlarmClock, colorClass: "text-amber-600 dark:text-amber-400 hover:bg-slate-900 hover:text-white", activeColorClass: "bg-amber-500/15 text-amber-600 dark:text-amber-400 font-bold border-l-2 border-amber-500 shadow-sm shadow-amber-500/20" },
      { id: "pending_tags", label: "🏷️ Pending Tags", icon: Tag, colorClass: "text-rose-600 dark:text-rose-400 hover:bg-slate-900 hover:text-white font-bold", activeColorClass: "bg-rose-500/15 text-rose-600 dark:text-rose-400 font-bold border-l-2 border-rose-500 shadow-sm shadow-rose-500/20" },
      { id: "stock_checker", label: "📱 Staff Stock Checker", icon: Smartphone, colorClass: "text-lime-600 dark:text-lime-400 hover:bg-slate-900 hover:text-white font-bold", activeColorClass: "bg-lime-500/15 text-lime-600 dark:text-lime-400 font-bold border-l-2 border-lime-500 shadow-sm shadow-lime-500/20" },
      { id: "inventory_agent", label: "🔎 Inventory Search Agent", icon: Sparkles, colorClass: "text-sky-600 dark:text-sky-400 hover:bg-slate-900 hover:text-white font-bold", activeColorClass: "bg-sky-500/15 text-sky-600 dark:text-sky-400 font-bold border-l-2 border-sky-500 shadow-sm shadow-sky-500/20" },
      { id: "returns", label: "Product Exchanges", icon: RotateCcw, colorClass: "text-orange-600 dark:text-orange-400 hover:bg-slate-900 hover:text-white", activeColorClass: "bg-orange-500/15 text-orange-600 dark:text-orange-400 font-bold border-l-2 border-orange-500 shadow-sm shadow-orange-500/20" },
      { id: "alterations", label: "Alteration Desk", icon: Scissors, colorClass: "text-indigo-600 dark:text-indigo-400 hover:bg-slate-900 hover:text-white", activeColorClass: "bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 font-bold border-l-2 border-indigo-500 shadow-sm shadow-indigo-500/20" },
      { id: "topmovers", label: "Top Movers & Size Demand", icon: Flame, colorClass: "text-rose-600 dark:text-rose-400 hover:bg-slate-900 hover:text-white", activeColorClass: "bg-rose-500/15 text-rose-600 dark:text-rose-400 font-bold border-l-2 border-rose-500 shadow-sm shadow-rose-500/20" },
      { id: "sizematrix", label: "Size Matrix Heatmap", icon: Grid, colorClass: "text-blue-600 dark:text-blue-400 hover:bg-slate-900 hover:text-white", activeColorClass: "bg-blue-500/15 text-blue-600 dark:text-blue-400 font-bold border-l-2 border-blue-500 shadow-sm shadow-blue-500/20" },
      { id: "transit", label: "Goods In Transit", icon: Truck, colorClass: "text-orange-600 dark:text-orange-400 hover:bg-slate-900 hover:text-white", activeColorClass: "bg-orange-500/15 text-orange-600 dark:text-orange-400 font-bold border-l-2 border-orange-500 shadow-sm shadow-orange-500/20" },
      { id: "ibt", label: "Inter-Branch Transfers", icon: Truck, colorClass: "text-indigo-600 dark:text-indigo-400 hover:bg-slate-900 hover:text-white font-bold", activeColorClass: "bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 font-bold border-l-2 border-indigo-500 shadow-sm shadow-indigo-500/20" },
      { id: "stock_explorer", label: "🔎 Stock Explorer", icon: Search, colorClass: "text-teal-500 hover:bg-slate-900 hover:text-white font-bold", activeColorClass: "bg-teal-500/15 text-teal-400 font-bold border-l-2 border-teal-500 shadow-sm shadow-teal-500/20" },
      { id: "deadstock", label: "Inventory Explorer", icon: Package, colorClass: "text-teal-600 dark:text-teal-400 hover:bg-slate-900 hover:text-white", activeColorClass: "bg-teal-500/15 text-teal-600 dark:text-teal-400 font-bold border-l-2 border-teal-500 shadow-sm shadow-teal-500/20" },
      { id: "reorder", label: "Warehouse Reorder", icon: ClipboardList, colorClass: "text-blue-600 dark:text-blue-400 hover:bg-slate-900 hover:text-white", activeColorClass: "bg-blue-500/15 text-blue-600 dark:text-blue-400 font-bold border-l-2 border-blue-500 shadow-sm shadow-blue-500/20" },
    ]
  },
  {
    category: "Marketing & CRM", items: [
      { id: "whatsapp_inbox", label: "💬 WhatsApp Inbox & Reply", icon: MessageSquare, colorClass: "text-emerald-500 hover:bg-slate-900 hover:text-white font-bold", activeColorClass: "bg-emerald-500/15 text-emerald-500 font-bold border-l-2 border-emerald-500 shadow-sm shadow-emerald-500/20" },
      { id: "ratings", label: "⭐ Customer Ratings & NPS", icon: Star, colorClass: "text-amber-500 hover:bg-slate-900 hover:text-white font-bold", activeColorClass: "bg-amber-500/15 text-amber-500 font-bold border-l-2 border-amber-500 shadow-sm shadow-amber-500/20" },
      { id: "loyalty", label: "Loyalty & Points", icon: Crown, colorClass: "text-amber-600 dark:text-amber-400 hover:bg-slate-900 hover:text-white", activeColorClass: "bg-amber-500/15 text-amber-600 dark:text-amber-400 font-bold border-l-2 border-amber-500 shadow-sm shadow-amber-500/20" },
      { id: "broadcast", label: "Mass Offer Broadcast", icon: Send, colorClass: "text-emerald-600 dark:text-emerald-400 hover:bg-slate-900 hover:text-white", activeColorClass: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-bold border-l-2 border-emerald-500 shadow-sm shadow-emerald-500/20" },
      { id: "vip", label: "VIP Profiles", icon: Users, colorClass: "text-purple-600 dark:text-purple-400 hover:bg-slate-900 hover:text-white", activeColorClass: "bg-purple-500/15 text-purple-600 dark:text-purple-400 font-bold border-l-2 border-purple-500 shadow-sm shadow-purple-500/20" },
      { id: "dormant", label: "Dormant Clients", icon: AlertCircle, colorClass: "text-rose-600 dark:text-rose-400 hover:bg-slate-900 hover:text-white", activeColorClass: "bg-rose-500/15 text-rose-600 dark:text-rose-400 font-bold border-l-2 border-rose-500 shadow-sm shadow-rose-500/20" },
    ]
  },
  {
    category: "System", items: [
      { id: "automation", label: "Automation Engine", icon: Terminal, colorClass: "text-emerald-600 dark:text-emerald-400 hover:bg-slate-900 hover:text-white", activeColorClass: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-bold border-l-2 border-emerald-500 shadow-sm shadow-emerald-500/20" },
    ]
  }
];

import { useAuth, AVAILABLE_STORES, ROLE_PERMISSIONS, ROLE_LABELS } from '../context/AuthContext';
import { isLiteEdition, isTabAllowedInEdition } from '../utils/edition';
import {
  Building2,
  Store,
  ShieldCheck,
  ShieldAlert
} from 'lucide-react';

const Layout = ({
  children,
  isMobileMenuOpen,
  setIsMobileMenuOpen,
  activeTab,
  setActiveTab,
  searchQuery,
  setSearchQuery,
  handleGlobalSearch,
  setShowReconModal,
  handleGenerateEodReport,
  darkMode,
  setDarkMode,
  dashTheme,
  setDashTheme,
  isGatewayRunning,
  isListenerRunning,
  userRole: propUserRole,
  openThermalModal,
  API_BASE,
  notificationsEnabled = false,
  onEnableNotifications,
  onTestNotification,
  playCheckoutChime,
  systemStatus = null,
  onTriggerSystemTest,
  onTriggerTestAlert,
  globalCustomers = [],
  liveBills = [],
  inventory = [],
  deadStock = [],
  vips = [],
  dormant = [],
  openCustomerCard,
  toggleBillExpansion,
  onSwitchSubDesk
}) => {

  const {
    role: contextRole, switchRole, activeStore, isStoreLocked, switchStore, user,
    verifyPin, changePin, roleRequiresPin, rememberOwner, setRememberOwner,
    AVAILABLE_STORES: dynamicStores
  } = useAuth();
  const currentRole = contextRole || propUserRole || 'owner';
  const AVAILABLE_STORES = dynamicStores || [];
  const liteMode = isLiteEdition();
  const canSwitchStore = !liteMode && !isStoreLocked && currentRole === 'owner';

  // ── PIN modal state ───────────────────────────────────────
  const [pinModal, setPinModal] = useState(null); // { targetRole: 'owner'|'manager' } | null

  const handleRoleSwitch = (targetRole) => {
    if (roleRequiresPin(targetRole)) {
      setPinModal({ targetRole });
    } else {
      switchRole(targetRole);
    }
  };
  // ─────────────────────────────────────────────────────────
  const [showSetupModal, setShowSetupModal] = useState(false);
  const [showHealthModal, setShowHealthModal] = useState(false);
  const [showAlertModal, setShowAlertModal] = useState(false);
  const [showExpensesModal, setShowExpensesModal] = useState(false);
  const [showThemePicker, setShowThemePicker] = useState(false);
  const [healthStatus, setHealthStatus] = useState({ overall: 'healthy', inboundAlertsCount: 0 });
  const [showBiometricModal, setShowBiometricModal] = useState(false);
  const [showCommandBar, setShowCommandBar] = useState(false);
  const [showActionCenter, setShowActionCenter] = useState(false);
  const [showRackAuditModal, setShowRackAuditModal] = useState(false);
  const [showBiometricBanner, setShowBiometricBanner] = useState(() => {
    try { return !getEnrolledPasskey(); } catch { return false; }
  });

  useEffect(() => {
    const handleOpenRackAudit = () => setShowRackAuditModal(true);
    window.addEventListener('cobb_open_rack_audit', handleOpenRackAudit);
    return () => window.removeEventListener('cobb_open_rack_audit', handleOpenRackAudit);
  }, []);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
        e.preventDefault();
        setShowCommandBar(true);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  useEffect(() => {
    const handleOpenExpenses = () => setShowExpensesModal(true);
    window.addEventListener('cobb_open_store_expenses', handleOpenExpenses);
    return () => window.removeEventListener('cobb_open_store_expenses', handleOpenExpenses);
  }, []);
  const [isLeftSidebarCollapsed, setIsLeftSidebarCollapsed] = useState(() => {
    try { return localStorage.getItem('cobb_left_sidebar_collapsed') === 'true'; } catch (e) { return false; }
  });

  const toggleLeftSidebar = () => {
    setIsLeftSidebarCollapsed(prev => {
      const next = !prev;
      try { localStorage.setItem('cobb_left_sidebar_collapsed', String(next)); } catch (e) { }
      return next;
    });
  };

  const [isRightSidebarCollapsed, setIsRightSidebarCollapsed] = useState(() => {
    try {
      return localStorage.getItem('cobb_right_sidebar_collapsed') === 'true';
    } catch (e) {
      return false;
    }
  });

  const toggleRightSidebar = () => {
    setIsRightSidebarCollapsed(prev => {
      const next = !prev;
      try {
        localStorage.setItem('cobb_right_sidebar_collapsed', String(next));
      } catch (e) { }
      return next;
    });
  };

  useEffect(() => {
    if (!API_BASE) {
      setHealthStatus({ overall: 'healthy', inboundAlertsCount: 0 });
      return;
    }
    const fetchHealth = async () => {
      try {
        const res = await axios.get(`${API_BASE}/api/system/health`);
        setHealthStatus(res.data || { overall: 'healthy' });
      } catch (e) {
        setHealthStatus({ overall: 'attention_required', inboundAlertsCount: 0 });
      }
    };
    fetchHealth();
    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      fetchHealth();
    }, 60000);
    return () => clearInterval(interval);
  }, [API_BASE]);

  // RBAC: Filter navigation items based on role using ROLE_PERMISSIONS map
  // owner → null (all tabs), manager → operational set, cashier → counter-only set
  const allowedTabs = ROLE_PERMISSIONS[currentRole] ?? null; // null means all

  const filteredNavigation = navigationItems.map(cat => ({
    ...cat,
    items: cat.items.filter(item =>
      (allowedTabs === null || allowedTabs.includes(item.id)) && isTabAllowedInEdition(item.id)
    )
  })).filter(cat => cat.items.length > 0);

  const roleInfo = ROLE_LABELS[currentRole] || ROLE_LABELS.owner;


  useEffect(() => {
    const handleKeyDown = (e) => {
      // Ctrl + / to focus search
      if (e.ctrlKey && e.key === '/') {
        e.preventDefault();
        const input = document.querySelector('input[placeholder*="Search"]');
        if (input) {
          setIsRightSidebarCollapsed(false);
          setTimeout(() => input.focus(), 100);
        }
      }
      // Ctrl + B to toggle right sidebar
      else if (e.ctrlKey && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        toggleRightSidebar();
      }
      // Ctrl + M to toggle left sidebar
      else if (e.ctrlKey && e.key.toLowerCase() === 'm') {
        e.preventDefault();
        setIsLeftSidebarCollapsed(p => !p);
      }
      // Alt + 1, 2, 3 for roles
      else if (e.altKey && e.key === '1') {
        e.preventDefault();
        handleRoleSwitch('owner');
      }
      else if (e.altKey && e.key === '2') {
        e.preventDefault();
        handleRoleSwitch('manager');
      }
      else if (e.altKey && e.key === '3') {
        e.preventDefault();
        handleRoleSwitch('cashier');
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isRightSidebarCollapsed]);

  return (
    <>
      {/* Mobile Drawer Overlay */}
      {isMobileMenuOpen && (
        <div
          onClick={() => setIsMobileMenuOpen(false)}
          className="fixed inset-0 bg-slate-950/80 z-30 lg:hidden"
        />
      )}

      {/* Sidebar Navigation - Crisp Solid Low-CPU Theme */}
      <div className={`fixed lg:static inset-y-0 left-0 lg:my-4 lg:ml-4 lg:mr-2 lg:h-[calc(100vh-32px)] lg:rounded-[2rem] flex flex-col z-40 transition-all duration-300 ${isMobileMenuOpen ? 'translate-x-0 shadow-2xl' : '-translate-x-full lg:translate-x-0'} ${isLeftSidebarCollapsed ? 'w-[80px]' : 'w-[85vw] max-w-xs lg:w-64'} ${darkMode ? 'bg-[#0c0e14] border-r lg:border border-white/[0.08] shadow-[0_8px_24px_0_rgba(0,0,0,0.6)]' : 'bg-white border-r lg:border border-slate-200/80 shadow-[0_8px_24px_rgb(0,0,0,0.06)]'}`}>
        <div className={`p-4 lg:p-5 pb-3 flex items-center border-b transition-all duration-500 pt-safe ${isLeftSidebarCollapsed ? 'justify-center px-2' : 'justify-between'} ${darkMode ? 'border-white/[0.06]' : 'border-slate-100'}`}>
          <div className="flex items-center gap-2.5">
            {/* Authentic Cobb Official Logo Emblem */}
            <div className="w-10 h-10 rounded-xl bg-black border border-red-600/30 overflow-hidden flex items-center justify-center shrink-0 select-none shadow-md shadow-red-600/20">
              <img src="/cobb-logo.png" alt="Cobb Italy" className="w-full h-full object-contain" />
            </div>
            <div className={`flex-1 min-w-0 transition-all duration-500 ease-[cubic-bezier(0.34,1.56,0.64,1)] ${isLeftSidebarCollapsed ? 'w-0 opacity-0 pointer-events-none blur-md -translate-y-4' : 'w-full opacity-100 blur-0 translate-y-0'}`}>
              <div className="flex items-center gap-1.5">
                <span className="text-lg font-black tracking-wider leading-none uppercase text-white">COB</span>
                <span className="text-lg font-black tracking-wider leading-none uppercase text-red-600 -ml-1">B</span>
                <span className="text-[8px] font-black tracking-widest uppercase px-1.5 py-0.5 rounded bg-red-600/20 border border-red-600/40 text-red-400">ITALY</span>
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]" title="Showroom Counter Live" />
              </div>
              <p className="text-[8.5px] font-semibold tracking-tight truncate mt-0.5 text-zinc-400 flex items-center gap-1">
                <span className="text-red-500 font-bold">flying colors of fashion</span>
                <span className="text-zinc-600">•</span>
                <span>{AVAILABLE_STORES.find(s => s.id === activeStore)?.shortName || (liteMode ? 'Store' : 'Nigdhu')}</span>
              </p>
            </div>
          </div>
          <button
            onClick={() => setIsMobileMenuOpen(false)}
            className={`lg:hidden p-2 rounded-xl active:scale-90 transition-all ${darkMode ? 'text-slate-300 hover:text-white bg-white/5' : 'text-slate-600 hover:text-slate-900 bg-slate-100'}`}
            title="Close menu"
          >
            <X className="w-5 h-5" />
          </button>
          <button
            onClick={toggleLeftSidebar}
            className={`hidden lg:flex p-1.5 rounded-xl border transition-all duration-300 cursor-pointer shrink-0 ${darkMode ? 'bg-[#0b0f19] border-[#1c2436] text-slate-400 hover:text-white hover:bg-[#141a2c]' : 'bg-slate-100 border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-200'
              }`}
          >
            <Menu className="w-4 h-4 transition-transform duration-500 hover:scale-110" />
          </button>
        </div>

        {/* Mobile Quick Control Grid (App Mode Only) */}
        <div className="lg:hidden px-3 pt-3 pb-1 border-b border-white/[0.06] space-y-2">
          {/* Active Store & Role Switch */}
          <div className="flex items-center justify-between gap-1.5">
            {!liteMode && (
              <button
                onClick={() => handleRoleSwitch(currentRole === 'owner' ? 'manager' : 'owner')}
                className={`flex-1 py-1.5 px-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 border transition-all active:scale-95 ${
                  currentRole === 'owner'
                    ? (darkMode ? 'bg-amber-500/15 text-amber-300 border-amber-500/30' : 'bg-amber-50 text-amber-800 border-amber-200')
                    : (darkMode ? 'bg-blue-500/15 text-blue-300 border-blue-500/30' : 'bg-blue-50 text-blue-800 border-blue-200')
                }`}
              >
                <span>{currentRole === 'owner' ? '👑 Owner' : '👔 Manager'}</span>
                <span className="text-[10px] opacity-60 underline">Switch</span>
              </button>
            )}

            {/* Dark / Light Toggle */}
            <button
              onClick={() => setDarkMode(!darkMode)}
              className={`p-2 rounded-xl border transition-all active:scale-95 ${
                darkMode ? 'bg-white/5 border-white/10 text-amber-400' : 'bg-slate-100 border-slate-200 text-slate-700'
              }`}
              title="Toggle theme"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            {!liteMode && (
              <>
                {/* Biometric Passkey */}
                <button
                  onClick={() => { setShowBiometricModal(true); setIsMobileMenuOpen(false); }}
                  className={`p-2 rounded-xl border transition-all active:scale-95 ${
                    darkMode ? 'bg-white/5 border-white/10 text-emerald-400' : 'bg-slate-100 border-slate-200 text-emerald-700'
                  }`}
                  title="Phone Biometrics"
                >
                  <Fingerprint className="w-4 h-4" />
                </button>

                {/* Expenses */}
                <button
                  onClick={() => { setShowExpensesModal(true); setIsMobileMenuOpen(false); }}
                  className={`p-2 rounded-xl border transition-all active:scale-95 ${
                    darkMode ? 'bg-white/5 border-white/10 text-rose-400' : 'bg-slate-100 border-slate-200 text-rose-700'
                  }`}
                  title="Quick Expense Logger"
                >
                  <Wallet className="w-4 h-4" />
                </button>
              </>
            )}
          </div>
        </div>

        <nav className="flex-1 px-3 space-y-4 mt-4 lg:mt-6 overflow-y-auto custom-scrollbar">
          {filteredNavigation.map((cat, catIdx) => (
            <div key={catIdx} className="space-y-1">
              <p className={`px-4 text-[10px] font-bold uppercase tracking-wider mb-2 transition-all duration-500 ease-[cubic-bezier(0.34,1.56,0.64,1)] overflow-hidden whitespace-nowrap ${isLeftSidebarCollapsed ? 'h-0 opacity-0 my-0 py-0' : 'h-4 opacity-100'
                } ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>{cat.category}</p>
              {cat.items.map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;

                const baseColorText = item.colorClass
                  ? (darkMode && item.colorClass.includes('dark:')
                      ? item.colorClass.split('dark:')[1].split(' ')[0]
                      : item.colorClass.split(' ')[0])
                  : (darkMode ? 'text-sky-400' : 'text-sky-600');

                const normalColor = darkMode
                  ? "text-zinc-400 hover:bg-white/5 hover:text-white rounded-xl font-medium"
                  : "text-slate-600 hover:bg-black/5 hover:text-slate-900 rounded-xl font-medium";

                const activeColor = item.activeColorClass || (darkMode
                  ? "bg-red-600/15 text-white border-l-2 border-red-600 font-bold rounded-xl shadow-xs shadow-red-600/20"
                  : "bg-red-50 text-red-700 border-l-2 border-red-600 font-bold rounded-xl shadow-xs");

                return (
                  <button
                    key={item.id}
                    onClick={() => { setActiveTab(item.id); setSearchQuery(''); setIsMobileMenuOpen(false); }}
                    className={`w-full flex items-center ${isLeftSidebarCollapsed ? 'justify-center px-0' : 'px-4'} py-2.5 transition-all duration-200 cursor-pointer relative group text-[13px] ${isActive ? activeColor : normalColor}`}
                  >
                    <Icon className={`w-[18px] h-[18px] transition-colors shrink-0 ${isLeftSidebarCollapsed ? '' : 'mr-4'} ${isActive ? baseColorText : `opacity-75 group-hover:opacity-100 ${baseColorText}`}`} />
                    <span className={`truncate whitespace-nowrap transition-all duration-500 delay-[0ms] ease-[cubic-bezier(0.34,1.56,0.64,1)] ${isLeftSidebarCollapsed ? 'w-0 opacity-0 pointer-events-none blur-md -translate-y-4' : 'w-full opacity-100 blur-0 translate-y-0'
                      }`}>{item.label}</span>
                  </button>
                );
              })}
            </div>
          ))}
          <div className="pb-4"></div>
        </nav>

        {/* Bottom Post Button, Theme Picker & Profile (X Style) */}
        <div className="mt-auto p-4 space-y-3">
          <button className={`${isLeftSidebarCollapsed ? 'w-12 h-12 flex items-center justify-center mx-auto' : 'w-full py-3.5'} rounded-full font-black text-sm tracking-wide shadow-lg transition-all duration-300 hover:scale-[1.02] active:scale-95 ${darkMode ? 'bg-white text-black shadow-white/10' : 'bg-[#0f1419] text-white shadow-black/10'}`}>
            {isLeftSidebarCollapsed ? <span className="text-2xl leading-none -mt-0.5">+</span> : 'Post Update'}
          </button>

          {/* Profile & Settings Navigation */}
          <button
            onClick={() => setActiveTab('profile')}
            title="Profile & Settings"
            className={`w-full flex items-center ${isLeftSidebarCollapsed ? 'justify-center p-1' : 'gap-3 p-2.5'} rounded-full cursor-pointer transition-all ${
              activeTab === 'profile' 
                ? (darkMode ? 'bg-white/10 ring-1 ring-white/20' : 'bg-slate-200 ring-1 ring-slate-300') 
                : (darkMode ? 'hover:bg-white/10' : 'hover:bg-slate-200/50')
            }`}
          >
            <div className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 border ${darkMode ? 'bg-gradient-to-tr from-slate-800 to-slate-700 border-white/20' : 'bg-gradient-to-tr from-slate-200 to-slate-300 border-slate-300'}`}>
              <User className={`w-5 h-5 ${darkMode ? 'text-white' : 'text-slate-800'}`} />
            </div>
            <div className={`flex flex-1 items-center overflow-hidden transition-all duration-500 ease-[cubic-bezier(0.34,1.56,0.64,1)] ${isLeftSidebarCollapsed ? 'w-0 opacity-0' : 'w-full opacity-100'}`}>
              <div className="flex-1 min-w-0 text-left">
                <p className={`text-sm font-bold truncate leading-tight ${darkMode ? 'text-white' : 'text-slate-900'}`}>
                  {currentRole === 'owner' ? 'Store Owner' : 'Store Manager'}
                </p>
                <p className={`text-xs truncate ${darkMode ? 'text-slate-500' : 'text-slate-500'}`}>
                  Settings & Preferences
                </p>
              </div>
              <ChevronRight className={`w-5 h-5 shrink-0 ${darkMode ? 'text-slate-500' : 'text-slate-400'}`} />
            </div>
          </button>
        </div>
      </div>

      {/* Main Content Area */}
      <div className={`flex-1 overflow-auto relative min-w-0 pb-28 lg:pb-0 transition-colors duration-200 lg:my-4 lg:mx-2 lg:rounded-[2rem] border ${darkMode ? 'bg-[#050505] border-white/[0.05] shadow-[inset_0_0_40px_rgba(0,0,0,0.5)]' : 'bg-white border-slate-200/50 shadow-sm'}`}>

        {/* Top App Bar (Mobile Only — Native Mobile App Bar with Crisp Controls) */}
        <header className={`lg:hidden px-3.5 py-2.5 border-b sticky top-0 z-30 transition-colors select-none pt-safe ${
          darkMode ? 'bg-[#050505]/95 backdrop-blur-md border-white/[0.08] text-white shadow-sm' : 'bg-white border-slate-200/90 text-slate-800 shadow-xs'
        }`}>
          <div className="flex items-center justify-between gap-2 max-w-full">
            {/* Left: Hamburger Drawer + Branch Name & Live Indicator */}
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={() => typeof setIsMobileMenuOpen === 'function' && setIsMobileMenuOpen(true)}
                className={`p-1.5 rounded-xl transition-all cursor-pointer active:scale-95 shrink-0 ${
                  darkMode ? 'bg-white/[0.06] text-white hover:bg-white/10' : 'bg-slate-100 text-slate-800 hover:bg-slate-200'
                }`}
                title="Open Navigation Menu"
              >
                <Menu className="w-5 h-5" />
              </button>

              <div className="flex items-center gap-2 min-w-0">
                <div className="w-7 h-7 rounded-lg bg-black border border-red-600/30 overflow-hidden flex items-center justify-center shrink-0 select-none shadow-xs">
                  <img src="/cobb-logo.png" alt="Cobb" className="w-full h-full object-contain" />
                </div>
                <div className="min-w-0 leading-tight">
                  <div className="flex items-center gap-1.5">
                    <span className="font-black text-xs tracking-tight truncate">
                      <span className="text-white">COB</span><span className="text-red-600">B</span> <span className="text-zinc-400 font-normal">• {AVAILABLE_STORES.find(s => s.id === activeStore)?.shortName || 'Nigdhu Showroom'}</span>
                    </span>
                    <span className="relative flex h-2 w-2 shrink-0">
                      <span className={`relative inline-flex rounded-full h-2 w-2 ${(systemStatus?.isOnline ?? true) ? 'bg-emerald-500 shadow-[0_0_6px_rgba(16,185,129,0.8)]' : 'bg-red-500'}`} />
                    </span>
                  </div>
                  <span className="text-[9px] font-bold text-red-500 tracking-wider uppercase block truncate">
                    {currentRole === 'owner' ? '👑 Owner' : currentRole === 'manager' ? '👔 Manager' : '🧾 Cashier'} • Showroom POS Live
                  </span>
                </div>
              </div>
            </div>

            {/* Right: Clean Native App Actions (Spotlight Search, Alerts, Store Switcher) */}
            <div className="flex items-center gap-1.5 shrink-0 ml-auto">
              {!liteMode && (
                <>
                  {/* Handheld Gun Scanner F3 Button */}
                  <button
                    type="button"
                    onClick={() => window.dispatchEvent(new CustomEvent('cobb_open_gun_scanner'))}
                    className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl transition-all cursor-pointer active:scale-95 text-xs font-bold ${
                      darkMode 
                        ? 'bg-blue-500/15 text-blue-400 hover:bg-blue-500/25 border border-blue-500/30' 
                        : 'bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-200'
                    }`}
                    title="Handheld Gun Scanner (Press F3)"
                  >
                    <Barcode className="w-4 h-4 text-blue-500" />
                    <span className="hidden sm:inline">Scanner</span>
                    <span className="px-1 py-0.2 rounded text-[10px] font-mono font-black bg-blue-500 text-white dark:bg-blue-400 dark:text-slate-950">F3</span>
                  </button>

                  {/* Universal Spotlight Search Button */}
                  <button
                    type="button"
                    onClick={() => setShowCommandBar(true)}
                    className={`p-2 rounded-xl transition-all cursor-pointer active:scale-95 ${
                      darkMode ? 'bg-white/[0.06] text-slate-300 hover:text-white' : 'bg-slate-100 text-slate-600 hover:text-slate-900'
                    }`}
                    title="Universal Search (Ctrl+K)"
                  >
                    <Search className="w-4 h-4 text-blue-400" />
                  </button>
                </>
              )}

              {/* Notification Alerts Bell */}
              <button
                type="button"
                onClick={async () => {
                  if (notificationsEnabled) {
                    setShowActionCenter(true);
                  } else {
                    if (typeof onEnableNotifications === 'function') await onEnableNotifications();
                  }
                }}
                className={`relative p-2 rounded-xl transition-all cursor-pointer active:scale-95 ${
                  darkMode ? 'bg-white/[0.06] text-slate-300 hover:text-white' : 'bg-slate-100 text-slate-600 hover:text-slate-900'
                }`}
                title="Notification alerts"
              >
                {notificationsEnabled ? <BellRing className="w-4 h-4 text-indigo-400" /> : <Bell className="w-4 h-4 text-slate-400" />}
                <span className={`absolute top-1.5 right-1.5 w-2 h-2 rounded-full ${
                  notificationsEnabled ? 'bg-emerald-500' : 'bg-amber-500'
                }`} />
              </button>

              {/* Active Branch Pill (Single-Store Locked Badge vs Multi-Store Switcher) */}
              <div className={`flex items-center px-2 py-1 rounded-xl border text-[10.5px] font-bold ${canSwitchStore ? 'cursor-pointer active:scale-95' : 'select-none'} ${
                darkMode ? 'bg-blue-500/10 border-blue-500/30 text-blue-300' : 'bg-blue-50 border-blue-200 text-blue-700'
              }`}>
                {canSwitchStore ? (
                  <select
                    value={activeStore}
                    onChange={(e) => {
                      const val = e.target.value;
                      switchStore(val);
                      if (val === 'ALL' && typeof window !== 'undefined') {
                        window.dispatchEvent(new CustomEvent('cobb_open_fleet_benchmark'));
                      }
                    }}
                    className="bg-transparent font-bold focus:outline-none cursor-pointer text-inherit max-w-[55px] truncate text-center"
                    title="Switch Branch"
                  >
                    {AVAILABLE_STORES.map(store => (
                      <option key={store.id} value={store.id} className={darkMode ? 'bg-[#0b0e17] text-white' : 'bg-white text-slate-800'}>
                        {store.shortName || store.name.split(' ')[0]}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className="truncate max-w-[85px] select-none">
                    {AVAILABLE_STORES.find(s => s.id === activeStore)?.shortName || (liteMode ? 'Store' : (activeStore === 'DEMO_STORE_001' ? 'Cobb Pundri' : 'Cobb Nigdhu'))}
                  </span>
                )}
              </div>
            </div>
          </div>
        </header>


        <div className={
          ['copilot', 'transit', 'vip', 'dormant', 'inventory', 'reorder', 'loyalty', 'smart_bundles', 'stock_checker'].includes(activeTab)
            ? 'p-0 sm:p-4 lg:p-6 mx-auto w-full h-full'
            : 'p-3 sm:p-6 lg:p-8 max-w-7xl mx-auto'
        }>
          {/* 1-Tap Biometric Setup Banner on Mobile & Desktop if not yet enrolled */}
          {!liteMode && showBiometricBanner && (
            <div className="mb-4 p-3 sm:p-4 rounded-2xl bg-gradient-to-r from-amber-950 via-slate-900 to-blue-950 border border-amber-500/40 flex items-center justify-between gap-3 shadow-lg">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-amber-500/20 border border-amber-500/30 flex items-center justify-center text-amber-400 shrink-0">
                  <Fingerprint className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-extrabold text-white truncate">Enable 1-Tap Face ID & Fingerprint Login</p>
                  <p className="text-[11px] text-slate-300 truncate">Register this phone's Face ID or fingerprint sensor to sign in without passwords next time.</p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowBiometricModal(true)}
                  className="px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black transition-all active:scale-95 shadow-md shadow-amber-500/20 cursor-pointer"
                >
                  Register Now
                </button>
                <button
                  type="button"
                  onClick={() => setShowBiometricBanner(false)}
                  className="p-1 rounded-lg text-slate-400 hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Multi-Store Executive HQ Mode Banner (Owner Exclusive) */}
          {activeStore === 'ALL' && currentRole === 'owner' && (
            <div className="mb-5 p-4 rounded-2xl bg-gradient-to-r from-blue-950 via-indigo-950 to-purple-950 border border-blue-500/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xl">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-blue-600 text-white font-black text-xs flex items-center justify-center shadow-lg shadow-blue-500/30 shrink-0">
                  HQ
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h4 className="font-black text-white text-xs tracking-wider uppercase">Multi-Store Executive HQ Mode Active</h4>
                    <span className="px-2 py-0.5 rounded text-[9px] font-extrabold bg-blue-500/20 text-blue-300 border border-blue-500/40 uppercase">Consolidated</span>
                  </div>
                  <p className="text-[11px] text-slate-300 mt-0.5">Aggregating real-time POS revenue, inventory velocity & customer intelligence across all Cobb outlets.</p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowExpensesModal(true)}
                  className="px-3 py-1.5 rounded-xl bg-emerald-950/80 hover:bg-emerald-900 text-emerald-200 border border-emerald-500/40 text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer shadow-sm"
                  title="Configure Store Expenses & Targets"
                >
                  <DollarSign className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Store Overheads</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowHealthModal(true)}
                  className="px-3 py-1.5 rounded-xl bg-slate-800/80 hover:bg-slate-700 text-slate-200 border border-slate-600/40 text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer"
                >
                  <Activity className="transition-transform duration-700 group-hover:rotate-[360deg] w-3.5 h-3.5 text-blue-400" />
                  <span>Network Health</span>
                </button>
              </div>
            </div>
          )}

          {children}
        </div>
      </div>

      {/* Right Operations & Telemetry Rail (Double Sidebar Layout) */}
      <aside
        style={{ contain: 'paint' }}
        className={`hidden lg:flex flex-col shrink-0 z-30 transition-[width] duration-500 ease-[cubic-bezier(0.34,1.56,0.64,1)] will-change-[width] transform-gpu relative p-[2.5px] ${isRightSidebarCollapsed ? 'w-[80px]  opacity-80' : 'w-[280px]  opacity-100'
          } lg:my-4 lg:mr-4 lg:ml-2 lg:h-[calc(100vh-32px)] lg:rounded-[2rem] overflow-hidden ${darkMode
            ? 'shadow-[0_8px_32px_0_rgba(0,0,0,0.6)] text-white'
            : 'shadow-[0_8px_30px_rgb(0,0,0,0.08)] text-slate-800'
          }`}
      >
        {/* Static accent border without heavy infinite rotation */}
        <div className="absolute inset-0 pointer-events-none overflow-hidden rounded-[2rem]">
          <div className="absolute inset-0 rounded-[2rem] border border-cyan-500/20" />
        </div>

        {/* Inner Solid Rail Shell */}
        <div className={`relative flex flex-col h-full w-full rounded-[calc(2rem-1.5px)] overflow-hidden z-10 ${darkMode ? 'bg-[#0d121f]' : 'bg-white'
          }`}>
          {/* Top Header / Collapse Toggle */}
          <div className={`p-3.5 pb-3 flex items-center justify-between border-b gap-2 relative z-10 ${darkMode ? 'border-white/[0.06] bg-[#0d121f]' : 'border-slate-100 bg-white'
            }`}>
            <div className={`flex items-center gap-2 min-w-0 overflow-hidden transition-opacity duration-200 ${isRightSidebarCollapsed ? 'w-0 opacity-0 pointer-events-none' : 'w-full opacity-100'
              }`}>
              <div className="relative w-8 h-8 rounded-xl bg-blue-500/15 border border-blue-500/30 flex items-center justify-center text-blue-400 shrink-0">
                <Activity className="w-4 h-4 relative z-10" />
              </div>
              <div className="min-w-0 whitespace-nowrap">
                <span className="font-black text-xs uppercase tracking-wider block leading-none">Operations</span>
                <span className="text-[9px] font-bold text-slate-400 uppercase tracking-tight block mt-0.5">Control Rail</span>
              </div>
            </div>
            <button
              type="button"
              onClick={toggleRightSidebar}
              className={`p-1.5 rounded-xl border transition-all duration-300 cursor-pointer shrink-0 ${isRightSidebarCollapsed ? 'mx-auto' : ''
                } ${darkMode ? 'bg-[#0b0f19] border-[#1c2436] text-slate-400 hover:text-white hover:bg-[#141a2c]' : 'bg-slate-100 border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-200'
                }`}
              title={isRightSidebarCollapsed ? "Expand sidebar rail" : "Collapse sidebar rail"}
            >
              <ChevronRight className={`w-4 h-4 transition-transform duration-500 ease-[cubic-bezier(0.34,1.56,0.64,1)] ${isRightSidebarCollapsed ? 'rotate-180' : 'rotate-0'
                }`} />
            </button>
          </div>

          {/* Scrollable Rail Content */}
          <div className="flex-1 overflow-y-auto custom-scrollbar p-3 space-y-3.5 transition-opacity duration-300 ease-in-out relative z-10">
            {/* 1. Store Selector */}
            <div
              onClick={() => { if (isRightSidebarCollapsed) setIsRightSidebarCollapsed(false); }}
              className={`p-2 rounded-2xl border transition-all duration-300 flex items-center gap-2 overflow-hidden group relative ${isRightSidebarCollapsed ? 'cursor-pointer hover:border-blue-400/50 justify-center' : ''
                } ${darkMode ? 'bg-[#0b0e17]/80 border-white/[0.06]' : 'bg-slate-50 border-slate-200/80'
                }`}
              title={canSwitchStore ? `Active Store: ${AVAILABLE_STORES.find(s => s.id === activeStore)?.name || 'Store'} (Click to switch)` : `Active Store: ${AVAILABLE_STORES.find(s => s.id === activeStore)?.name || 'Store'} (Dedicated Store Link)`}
            >
              <div className="pointer-events-none absolute -inset-full bg-gradient-to-r from-transparent via-white/[0.06] to-transparent -translate-x-[150%] group-hover:translate-x-[150%] transition-transform duration-1000 transform -skew-x-25" />
              <div className="w-8 h-8 rounded-xl bg-blue-500/15 border border-blue-500/30 flex items-center justify-center text-blue-400 shrink-0">
                <Store className="w-4 h-4" />
              </div>
              <div className={`flex-1 min-w-0 transition-all duration-500 delay-[35ms] ease-[cubic-bezier(0.34,1.56,0.64,1)] ${isRightSidebarCollapsed ? 'w-0 opacity-0 pointer-events-none blur-md -translate-y-4' : 'w-full opacity-100 blur-0 translate-y-0'
                }`}>
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Store Outlet</span>
                  <span className="text-[9px] font-mono font-bold px-1.5 py-0.2 rounded bg-blue-500/20 text-blue-400 border border-blue-500/30 flex items-center gap-1">
                    {!canSwitchStore && <Lock className="w-2.5 h-2.5 text-blue-400" />}
                    <span>{AVAILABLE_STORES.find(s => s.id === activeStore)?.shortName || 'STORE'}</span>
                  </span>
                </div>
                {canSwitchStore ? (
                  <select
                    value={activeStore}
                    onChange={(e) => {
                      const val = e.target.value;
                      switchStore(val);
                      if (val === 'ALL' && typeof window !== 'undefined') {
                        window.dispatchEvent(new CustomEvent('cobb_open_fleet_benchmark'));
                      }
                    }}
                    className={`w-full text-xs font-bold rounded-lg py-1 px-1.5 focus:outline-none cursor-pointer border ${darkMode ? 'border-[#1e2638] text-white bg-[#0f1422]' : 'border-slate-200 text-slate-800 bg-white shadow-xs'
                      }`}
                    title="Switch Cobb Store Branch (Owner Exclusive)"
                  >
                    {AVAILABLE_STORES.map(store => (
                      <option key={store.id} value={store.id} className={darkMode ? "bg-[#0b0f19] text-white py-1" : "bg-white text-slate-800 py-1"}>
                        {store.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <div 
                    className={`w-full text-xs font-bold rounded-lg py-1 px-2 border flex items-center justify-between opacity-90 select-none ${darkMode ? 'border-[#1e2638] text-slate-300 bg-[#0f1422]' : 'border-slate-200 text-slate-700 bg-slate-50'}`}
                    title={isStoreLocked ? 'Dedicated store link (branch switching disabled)' : 'Store Manager access is locked to this branch'}
                  >
                    <span className="truncate">{AVAILABLE_STORES.find(s => s.id === activeStore)?.name || (liteMode ? 'Partner Store' : (activeStore === 'DEMO_STORE_001' ? 'Cobb Pundri' : 'Cobb Nigdhu'))}</span>
                    <span className="px-1.5 py-0.5 rounded text-[9px] font-extrabold uppercase bg-slate-500/10 text-slate-400 border border-slate-500/20 shrink-0 flex items-center gap-1 ml-1">
                      <Lock className="w-2.5 h-2.5 text-slate-400" />
                      <span>Locked</span>
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* 1.5 Store Expenses Button for Owner */}
            {!liteMode && currentRole === 'owner' && (
              <button
                type="button"
                onClick={() => setShowExpensesModal(true)}
                className={`p-2 rounded-2xl border transition-all duration-300 flex items-center gap-2 overflow-hidden group relative cursor-pointer active:scale-98 ${isRightSidebarCollapsed ? 'justify-center' : 'w-full'
                  } ${darkMode ? 'bg-emerald-500/10 border-emerald-500/20 hover:border-emerald-500/40 text-emerald-300' : 'bg-emerald-50 border-emerald-200 hover:border-emerald-300 text-emerald-800'}`}
                title="Edit Store Operating Expenses (Rent, Salaries, Electricity, Margin %)"
              >
                <div className="w-8 h-8 rounded-xl bg-emerald-500/20 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
                  <Calculator className="w-4 h-4" />
                </div>
                <div className={`flex-1 min-w-0 text-left transition-all duration-500 ${isRightSidebarCollapsed ? 'w-0 opacity-0 pointer-events-none' : 'w-full opacity-100'}`}>
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-black uppercase tracking-wider">Store Expenses</span>
                    <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                      EDIT
                    </span>
                  </div>
                  <p className="text-[9px] text-slate-400 truncate mt-0.5">Rent, Salaries &amp; Targets</p>
                </div>
              </button>
            )}

            {/* 2. Role Switcher Pill */}
            {!liteMode && (
            <div
              className={`p-2 rounded-2xl border flex items-center gap-2 overflow-hidden transition-all duration-300 group relative ${isRightSidebarCollapsed ? 'justify-center cursor-pointer' : 'justify-between'
                } ${darkMode ? 'bg-[#0b0e17]/80 border-white/[0.06]' : 'bg-slate-50 border-slate-200/80'}`}
              onClick={() => {
                if (isRightSidebarCollapsed) {
                  const cycle = { owner: 'manager', manager: 'cashier', cashier: 'owner' };
                  handleRoleSwitch(cycle[currentRole] || 'owner');
                }
              }}
              title={`Role: ${currentRole} (Click to switch)`}
            >
              <div className="pointer-events-none absolute -inset-full bg-gradient-to-r from-transparent via-white/[0.06] to-transparent -translate-x-[150%] group-hover:translate-x-[150%] transition-transform duration-1000 transform -skew-x-25" />
              <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 border ${currentRole === 'owner'
                  ? 'bg-amber-500/15 border-amber-500/30 text-amber-400'
                  : currentRole === 'manager'
                    ? 'bg-blue-500/15 border-blue-500/30 text-blue-400'
                    : 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400'
                }`}>
                {currentRole === 'owner' ? <ShieldCheck className="w-4 h-4" /> : <ShieldAlert className="w-4 h-4" />}
              </div>
              <div className={`flex-1 min-w-0 flex items-center justify-between gap-1 transition-all duration-500 delay-[70ms] ease-[cubic-bezier(0.34,1.56,0.64,1)] ${isRightSidebarCollapsed ? 'w-0 opacity-0 pointer-events-none blur-md -translate-y-4' : 'w-full opacity-100 blur-0 translate-y-0'
                }`}>
                <div className="min-w-0">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-0.5">Role Access</span>
                  <span className={`text-xs font-black truncate block ${currentRole === 'owner' ? 'text-amber-400' : currentRole === 'manager' ? 'text-blue-400' : 'text-emerald-400'
                    }`}>
                    {currentRole === 'owner' ? '👑 Owner' : currentRole === 'manager' ? '👔 Manager' : '🧾 Cashier'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    const cycle = { owner: 'manager', manager: 'cashier', cashier: 'owner' };
                    handleRoleSwitch(cycle[currentRole] || 'owner');
                  }}
                  className={`px-2 py-1 rounded-xl text-[10px] font-bold border transition-all cursor-pointer shrink-0 ${darkMode ? 'bg-white/10 hover:bg-white/20 text-slate-200 border-white/15' : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-300 shadow-xs'
                    }`}
                  title="Switch Role (PIN protected)"
                >
                  PIN Switch
                </button>
              </div>
            </div>
            )}

            {/* 3. Global Search */}
            {!liteMode && (
            <div
              onClick={() => {
                if (isRightSidebarCollapsed) setIsRightSidebarCollapsed(false);
                setShowCommandBar(true);
              }}
              className={`relative flex items-center p-2 rounded-2xl border transition-all duration-300 overflow-hidden group cursor-pointer ${isRightSidebarCollapsed ? 'justify-center hover:border-slate-500' : 'hover:border-blue-500/50'
                } ${darkMode ? 'bg-[#0b0e17]/80 border-white/[0.06]' : 'bg-slate-50 border-slate-200/80'
                }`}
              title="Universal Search (Ctrl+K): Bill / Item / Customer Phone"
            >
              <div className="w-8 h-8 rounded-xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center text-blue-400 shrink-0">
                <Search className="w-4 h-4" />
              </div>
              <div className={`flex-1 min-w-0 relative ml-2 transition-all duration-500 delay-[105ms] ease-[cubic-bezier(0.34,1.56,0.64,1)] ${isRightSidebarCollapsed ? 'w-0 opacity-0 pointer-events-none blur-md -translate-y-4' : 'w-full opacity-100 blur-0 translate-y-0'
                }`}>
                <input
                  type="text"
                  placeholder="Universal Search (Ctrl+K)..."
                  value={searchQuery}
                  onFocus={() => setShowCommandBar(true)}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') setShowCommandBar(true);
                  }}
                  className={`w-full pr-8 py-1 text-xs font-medium focus:outline-none bg-transparent cursor-pointer ${darkMode ? 'text-white placeholder-slate-500' : 'text-slate-800 placeholder-slate-400'
                    }`}
                />
                <kbd className={`absolute right-0 top-1 px-1.5 py-0.5 text-[9px] font-mono font-semibold rounded border pointer-events-none ${darkMode ? 'bg-[#151b2a] border-[#252f44] text-slate-400' : 'bg-slate-200 border-slate-300 text-slate-600'
                  }`}>
                  ⌘K
                </kbd>
              </div>
            </div>
            )}

            {/* 4. Live Systems Telemetry */}
            <div className="space-y-2">
              <p className={`text-[10px] font-bold uppercase tracking-wider px-1 transition-all duration-500 ease-[cubic-bezier(0.34,1.56,0.64,1)] overflow-hidden whitespace-nowrap ${isRightSidebarCollapsed ? 'h-0 opacity-0 my-0 py-0' : 'h-4 opacity-100'
                } ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                Hardware & Telemetry
              </p>

              {/* POS Power & Online Status */}
              <button
                type="button"
                onClick={() => setShowHealthModal(true)}
                className={`w-full p-2 rounded-2xl border transition-all duration-300 flex items-center gap-2 overflow-hidden text-left cursor-pointer group relative ${isRightSidebarCollapsed ? 'justify-center' : 'justify-between'
                  } ${(systemStatus?.isOnline ?? true)
                    ? darkMode
                      ? 'bg-emerald-500/10 hover:bg-emerald-500/20 border-emerald-500/30 text-emerald-400'
                      : 'bg-emerald-50 hover:bg-emerald-100 border-emerald-200 text-emerald-700'
                    : systemStatus?.status === 'unresponsive'
                      ? darkMode
                        ? 'bg-amber-500/15 hover:bg-amber-500/25 border-amber-500/30 text-amber-300'
                        : 'bg-amber-50 hover:bg-amber-100 border-amber-200 text-amber-700'
                      : darkMode
                        ? 'bg-rose-500/15 hover:bg-rose-500/25 border-rose-500/30 text-rose-300'
                        : 'bg-rose-50 hover:bg-rose-100 border-rose-200 text-rose-700'
                  }`}
                title="Store POS Hardware & Power Status"
              >
                <div className="pointer-events-none absolute -inset-full bg-gradient-to-r from-transparent via-white/[0.08] to-transparent -translate-x-[150%] group-hover:translate-x-[150%] transition-transform duration-1000 transform -skew-x-25" />
                <div className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0">
                  <span className="relative flex h-3 w-3">
                    <span className={`relative inline-flex rounded-full h-3 w-3 ${(systemStatus?.isOnline ?? true) ? 'bg-emerald-500' : systemStatus?.status === 'unresponsive' ? 'bg-amber-500' : 'bg-rose-500'
                      }`}></span>
                  </span>
                </div>
                <div className={`flex-1 min-w-0 flex items-center justify-between transition-all duration-500 delay-[140ms] ease-[cubic-bezier(0.34,1.56,0.64,1)] ${isRightSidebarCollapsed ? 'w-0 opacity-0 pointer-events-none blur-md -translate-y-4' : 'w-full opacity-100 blur-0 translate-y-0'
                  }`}>
                  <div className="min-w-0">
                    <p className="text-xs font-black tracking-tight truncate">
                      {(systemStatus?.isOnline ?? true) ? 'POS Online' : systemStatus?.status === 'unresponsive' ? 'POS Power Cut' : 'POS Closed'}
                    </p>
                    <p className="text-[9.5px] opacity-70 truncate">Hardware & Power</p>
                  </div>
                  <ChevronRight className="w-3.5 h-3.5 opacity-60 group-hover:opacity-100 transition-opacity shrink-0" />
                </div>
              </button>

              {/* Systems Watchdog & Health */}
              <button
                type="button"
                onClick={() => setShowHealthModal(true)}
                className={`w-full p-2 rounded-2xl border transition-all duration-300 flex items-center gap-2 overflow-hidden text-left cursor-pointer group relative ${isRightSidebarCollapsed ? 'justify-center' : 'justify-between'
                  } ${darkMode ? 'bg-[#0b0e17]/80 hover:bg-[#121828] border-white/[0.06]' : 'bg-slate-50 hover:bg-slate-100 border-slate-200/80'
                  }`}
                title="System Health, Watchdog & Backups"
              >
                <div className="pointer-events-none absolute -inset-full bg-gradient-to-r from-transparent via-white/[0.08] to-transparent -translate-x-[150%] group-hover:translate-x-[150%] transition-transform duration-1000 transform -skew-x-25" />
                <div className="w-8 h-8 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400 shrink-0 relative">
                  <Activity className="transition-transform duration-700 group-hover:rotate-[360deg] w-4 h-4" />
                  <span className={`absolute -top-1 -right-1 w-2 h-2 rounded-full shadow-[0_0_6px_rgba(16,185,129,0.8)] ${healthStatus.overall === 'healthy' ? 'bg-emerald-500' : 'bg-amber-500'
                    }`} />
                </div>
                <div className={`flex-1 min-w-0 flex items-center justify-between transition-all duration-500 delay-[175ms] ease-[cubic-bezier(0.34,1.56,0.64,1)] ${isRightSidebarCollapsed ? 'w-0 opacity-0 pointer-events-none blur-md -translate-y-4' : 'w-full opacity-100 blur-0 translate-y-0'
                  }`}>
                  <div className="min-w-0">
                    <p className={`text-xs font-bold uppercase tracking-wider truncate ${healthStatus.overall === 'healthy' ? 'text-emerald-400' : healthStatus.overall === 'needs_qr_scan' ? 'text-amber-400' : 'text-rose-400'
                      }`}>
                      {healthStatus.overall === 'healthy' ? 'Systems Healthy' : healthStatus.overall === 'needs_qr_scan' ? 'Scan QR' : 'Attention'}
                    </p>
                    <p className="text-[9.5px] text-slate-400 truncate">DevOps Watchdog</p>
                  </div>
                  {healthStatus.inboundAlertsCount > 0 ? (
                    <span className="px-1.5 py-0.5 text-[9px] font-black rounded-full bg-rose-500 text-white shrink-0">
                      {healthStatus.inboundAlertsCount}
                    </span>
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5 text-slate-400 opacity-60 group-hover:opacity-100 transition-opacity shrink-0" />
                  )}
                </div>
              </button>

              {/* Push & Notification Bar Alert Pill */}
              <button
                type="button"
                onClick={() => setShowAlertModal(true)}
                className={`w-full p-2 rounded-2xl border transition-all duration-300 flex items-center gap-2 overflow-hidden text-left cursor-pointer group active:scale-[0.98] relative ${isRightSidebarCollapsed ? 'justify-center' : 'justify-between'
                  } ${notificationsEnabled
                    ? darkMode
                      ? 'bg-emerald-500/10 hover:bg-emerald-500/20 border-emerald-500/30 text-emerald-400'
                      : 'bg-emerald-50 hover:bg-emerald-100 border-emerald-200 text-emerald-700'
                    : darkMode
                      ? 'bg-amber-500/15 hover:bg-amber-500/25 border-amber-500/30 text-amber-300'
                      : 'bg-amber-50 hover:bg-amber-100 border-amber-200 text-amber-700'
                  }`}
                title="Phone Notification Bar Alerts (Click to test / view)"
              >
                <div className="pointer-events-none absolute -inset-full bg-gradient-to-r from-transparent via-white/[0.08] to-transparent -translate-x-[150%] group-hover:translate-x-[150%] transition-transform duration-1000 transform -skew-x-25" />
                <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${notificationsEnabled ? 'text-emerald-400 bg-emerald-500/20' : 'text-amber-400 bg-amber-500/20'
                  }`}>
                  {notificationsEnabled ? <BellRing className="w-4 h-4" /> : <Bell className="w-4 h-4" />}
                </div>
                <div className={`flex-1 min-w-0 flex items-center justify-between transition-all duration-500 delay-[210ms] ease-[cubic-bezier(0.34,1.56,0.64,1)] ${isRightSidebarCollapsed ? 'w-0 opacity-0 pointer-events-none blur-md -translate-y-4' : 'w-full opacity-100 blur-0 translate-y-0'
                  }`}>
                  <div className="min-w-0">
                    <p className="text-xs font-bold truncate">
                      {notificationsEnabled ? 'Push Alerts Live' : 'Enable Alerts'}
                    </p>
                    <p className="text-[9.5px] opacity-75 truncate">Firebase Notification Bar</p>
                  </div>
                  <span className={`w-2 h-2 rounded-full shrink-0 ${notificationsEnabled ? 'bg-emerald-500' : 'bg-amber-500'}`} />
                </div>
              </button>
            </div>

            {/* 5. Quick Actions Dock */}
            <div className="space-y-2">
              <p className={`text-[10px] font-bold uppercase tracking-wider px-1 transition-all duration-500 ease-[cubic-bezier(0.34,1.56,0.64,1)] overflow-hidden whitespace-nowrap ${isRightSidebarCollapsed ? 'h-0 opacity-0 my-0 py-0' : 'h-4 opacity-100'
                } ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                Quick Actions
              </p>

              {/* EOD Cash Recon */}
              {!liteMode && (
              <button
                type="button"
                onClick={() => setShowReconModal(true)}
                className={`w-full p-2 rounded-2xl font-bold text-xs bg-emerald-600 hover:bg-emerald-500 text-white flex items-center gap-2.5 transition-all duration-300 shadow-xs cursor-pointer overflow-hidden group relative ${isRightSidebarCollapsed ? 'justify-center' : ''
                  }`}
                title="EOD Cash Register Reconciliation"
              >
                <div className="pointer-events-none absolute -inset-full bg-gradient-to-r from-transparent via-white/[0.15] to-transparent -translate-x-[150%] group-hover:translate-x-[150%] transition-transform duration-1000 transform -skew-x-25" />
                <div className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0">
                  <Calculator className="transition-transform duration-700 group-hover:rotate-[360deg] w-4 h-4" />
                </div>
                <span className={`truncate whitespace-nowrap transition-all duration-500 delay-[280ms] ease-[cubic-bezier(0.34,1.56,0.64,1)] ${isRightSidebarCollapsed ? 'w-0 opacity-0 pointer-events-none blur-md -translate-y-4' : 'w-full opacity-100 blur-0 translate-y-0'
                  }`}>
                  EOD Cash Recon
                </span>
              </button>
              )}

              {/* Daily EOD Report */}
              {!liteMode && (
              <button
                type="button"
                onClick={handleGenerateEodReport}
                className={`w-full p-2 rounded-2xl font-bold text-xs bg-indigo-600 hover:bg-indigo-500 text-white flex items-center gap-2.5 transition-all duration-300 shadow-xs cursor-pointer overflow-hidden group relative ${isRightSidebarCollapsed ? 'justify-center' : ''
                  }`}
                title="Generate Daily EOD Report for Owner"
              >
                <div className="pointer-events-none absolute -inset-full bg-gradient-to-r from-transparent via-white/[0.15] to-transparent -translate-x-[150%] group-hover:translate-x-[150%] transition-transform duration-1000 transform -skew-x-25" />
                <div className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0">
                  <Send className="w-4 h-4" />
                </div>
                <span className={`truncate whitespace-nowrap transition-all duration-500 delay-[315ms] ease-[cubic-bezier(0.34,1.56,0.64,1)] ${isRightSidebarCollapsed ? 'w-0 opacity-0 pointer-events-none blur-md -translate-y-4' : 'w-full opacity-100 blur-0 translate-y-0'
                  }`}>
                  Daily EOD Report
                </span>
              </button>
              )}

              {/* POS Setup & DB */}
              <button
                type="button"
                onClick={() => setShowSetupModal(true)}
                className={`w-full p-2 rounded-2xl font-bold text-xs flex items-center gap-2.5 transition-all duration-300 border cursor-pointer overflow-hidden group relative ${isRightSidebarCollapsed ? 'justify-center' : ''
                  } ${darkMode
                    ? 'bg-[#0b0f19] text-blue-400 hover:bg-[#121828] hover:text-white border-[#1e2638]'
                    : 'bg-blue-50 text-blue-700 hover:bg-blue-100 border-blue-200'
                  }`}
                title="Configure Database, Presets & Store Profile"
              >
                <div className="pointer-events-none absolute -inset-full bg-gradient-to-r from-transparent via-white/[0.08] to-transparent -translate-x-[150%] group-hover:translate-x-[150%] transition-transform duration-1000 transform -skew-x-25" />
                <div className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0">
                  <Database className="transition-transform duration-700 group-hover:rotate-[360deg] w-4 h-4 text-blue-400" />
                </div>
                <span className={`truncate whitespace-nowrap transition-all duration-500 delay-[350ms] ease-[cubic-bezier(0.34,1.56,0.64,1)] ${isRightSidebarCollapsed ? 'w-0 opacity-0 pointer-events-none blur-md -translate-y-4' : 'w-full opacity-100 blur-0 translate-y-0'
                  }`}>
                  POS Setup & DB
                </span>
              </button>

              {/* Phone Biometrics / Passkey */}
              {!liteMode && (
              <button
                type="button"
                onClick={() => setShowBiometricModal(true)}
                className={`w-full p-2 rounded-2xl font-bold text-xs flex items-center gap-2.5 transition-all duration-300 border cursor-pointer overflow-hidden group relative ${isRightSidebarCollapsed ? 'justify-center' : ''
                  } ${darkMode
                    ? 'bg-[#0b0f19] text-amber-400 hover:bg-[#121828] hover:text-white border-[#1e2638]'
                    : 'bg-amber-50 text-amber-700 hover:bg-amber-100 border-amber-200'
                  }`}
                title="Register / Manage Phone Biometrics (Face ID / Fingerprint)"
              >
                <div className="pointer-events-none absolute -inset-full bg-gradient-to-r from-transparent via-white/[0.08] to-transparent -translate-x-[150%] group-hover:translate-x-[150%] transition-transform duration-1000 transform -skew-x-25" />
                <div className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0">
                  <Fingerprint className="transition-transform duration-700 group-hover:rotate-[360deg] w-4 h-4 text-amber-400" />
                </div>
                <span className={`truncate whitespace-nowrap transition-all duration-500 delay-[360ms] ease-[cubic-bezier(0.34,1.56,0.64,1)] ${isRightSidebarCollapsed ? 'w-0 opacity-0 pointer-events-none blur-md -translate-y-4' : 'w-full opacity-100 blur-0 translate-y-0'
                  }`}>
                  Phone Biometrics
                </span>
              </button>
              )}
            </div>
          </div>

          {/* Footer / Theme & Dark Mode Controls */}
          <div className={`p-2.5 border-t mt-auto relative z-10 ${darkMode ? 'border-white/[0.06] bg-[#0c101c]' : 'border-slate-100 bg-slate-50'
            }`}>
            <div
              onClick={() => setDarkMode(!darkMode)}
              className={`p-1.5 rounded-xl border flex items-center gap-2 cursor-pointer transition-all duration-300 overflow-hidden group relative ${isRightSidebarCollapsed ? 'justify-center' : 'justify-between'
                } ${darkMode ? 'bg-[#0b0f19] hover:bg-[#121828] border-[#1e2638] text-amber-400' : 'bg-slate-100 hover:bg-slate-200 border-slate-200 text-slate-700'
                }`}
              title={darkMode ? "Switch to Light Mode" : "Switch to Dark Mode"}
            >
              <div className="pointer-events-none absolute -inset-full bg-gradient-to-r from-transparent via-white/[0.06] to-transparent -translate-x-[150%] group-hover:translate-x-[150%] transition-transform duration-1000 transform -skew-x-25" />
              <div className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0">
                {darkMode ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-slate-600" />}
              </div>
              <span className={`text-xs font-semibold whitespace-nowrap transition-all duration-500 delay-[385ms] ease-[cubic-bezier(0.34,1.56,0.64,1)] ${isRightSidebarCollapsed ? 'w-0 opacity-0 pointer-events-none blur-md -translate-y-4' : 'w-full opacity-100 blur-0 translate-y-0'
                } ${darkMode ? 'text-slate-300' : 'text-slate-700'}`}>
                {darkMode ? 'Dark Mode' : 'Light Mode'}
              </span>
            </div>
          </div>
        </div>
      </aside>

      {/* PIN Auth Modal for Role Switching */}
      {pinModal && (
        <RolePinModal
          targetRole={pinModal.targetRole}
          darkMode={darkMode}
          verifyPin={verifyPin}
          changePin={changePin}
          rememberOwner={rememberOwner}
          setRememberOwner={setRememberOwner}
          onSuccess={() => {
            switchRole(pinModal.targetRole);
            setPinModal(null);
          }}
          onCancel={() => setPinModal(null)}
        />
      )}

      {/* Multi-Store & Database Setup Wizard */}
      {showSetupModal && (
        <Suspense fallback={null}>
          <SetupWizardModal
            isOpen={showSetupModal}
            onClose={() => setShowSetupModal(false)}
            onConfigSaved={() => {
              setShowSetupModal(false);
              window.location.reload();
            }}
          />
        </Suspense>
      )}

      {/* System Health & DevOps Watchdog Modal */}
      {showHealthModal && (
        <Suspense fallback={null}>
          <SystemHealthModal
            isOpen={showHealthModal}
            onClose={() => setShowHealthModal(false)}
            API_BASE={API_BASE}
            darkMode={darkMode}
          />
        </Suspense>
      )}

      {/* Store Expenses & Financial Targets Configuration Modal */}
      {showExpensesModal && (
        <Suspense fallback={null}>
          <StoreExpensesModal
            isOpen={showExpensesModal}
            onClose={() => setShowExpensesModal(false)}
            API_BASE={API_BASE}
            activeStore={activeStore}
            darkMode={darkMode}
            onConfigSaved={(savedExpenses) => {
              window.dispatchEvent(new CustomEvent('cobb_store_config_updated', { detail: savedExpenses }));
            }}
          />
        </Suspense>
      )}

      {/* Checkout Push Notification Info & Controls Modal */}
      {showAlertModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 animate-fade-in"
          onClick={() => setShowAlertModal(false)}
        >
          <div
            className={`relative w-full max-w-md rounded-3xl p-6 shadow-2xl border ${darkMode ? 'bg-[#0f1422] border-white/10 text-white' : 'bg-white border-slate-200 text-slate-900'
              }`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-4 border-b border-white/10">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
                  <BellRing className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-extrabold text-base leading-tight">Checkout Push Alerts</h3>
                  <p className="text-xs text-slate-400">Firebase Link Live Notification Service</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowAlertModal(false)}
                className="p-1.5 rounded-xl hover:bg-white/10 text-slate-400 hover:text-white transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="py-4 space-y-4">
              <div className="flex items-center justify-between p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/20">
                <div className="flex items-center gap-2.5">
                  <span className="relative flex h-2.5 w-2.5">
                    <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500"></span>
                  </span>
                  <span className="text-xs font-bold text-emerald-300">
                    {notificationsEnabled ? 'Device Connected & Active' : 'Permission Pending'}
                  </span>
                </div>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300">
                  FCM + WebSockets
                </span>
              </div>

              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2">Notification Format Preview</p>
                <div className="p-3.5 rounded-2xl bg-slate-800/60 border border-white/10 space-y-1">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-black text-emerald-400 font-mono">🧾 ₹4,599 — Amit Sharma (98123-45678)</span>
                  </div>
                  <p className="text-xs text-slate-300">
                    👤 Customer: Amit Sharma (98123-45678) • Bill #1042
                  </p>
                  <p className="text-[11px] text-slate-400">
                    💳 Pay: UPI • Staff: Rahul • 🛍️ 3 Items: Casual Shirt, Chino
                  </p>
                  <p className="text-[10px] text-emerald-400/90 pt-1 font-medium">
                    👉 Tapping notification in phone status bar immediately opens this bill.
                  </p>
                </div>
              </div>

              <div className="pt-2 flex flex-col gap-2">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Trigger Real-time Push Alert Tests</p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (typeof onTriggerTestAlert === 'function') onTriggerTestAlert('vip');
                      else if (typeof onTestNotification === 'function') onTestNotification();
                    }}
                    className="py-2 px-3 rounded-xl font-bold text-[11px] bg-purple-600/30 hover:bg-purple-600/50 text-purple-200 border border-purple-500/40 transition-all flex items-center justify-center gap-1.5 cursor-pointer active:scale-95"
                  >
                    <span>💎 VIP Sale</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (typeof onTriggerTestAlert === 'function') onTriggerTestAlert('discount');
                    }}
                    className="py-2 px-3 rounded-xl font-bold text-[11px] bg-amber-600/30 hover:bg-amber-600/50 text-amber-200 border border-amber-500/40 transition-all flex items-center justify-center gap-1.5 cursor-pointer active:scale-95"
                  >
                    <span>⚠️ Heavy Discount</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (typeof onTriggerTestAlert === 'function') onTriggerTestAlert('cancelled');
                    }}
                    className="py-2 px-3 rounded-xl font-bold text-[11px] bg-rose-600/30 hover:bg-rose-600/50 text-rose-200 border border-rose-500/40 transition-all flex items-center justify-center gap-1.5 cursor-pointer active:scale-95"
                  >
                    <span>🚫 Voided Sale</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (typeof onTriggerTestAlert === 'function') onTriggerTestAlert('eod');
                    }}
                    className="py-2 px-3 rounded-xl font-bold text-[11px] bg-cyan-600/30 hover:bg-cyan-600/50 text-cyan-200 border border-cyan-500/40 transition-all flex items-center justify-center gap-1.5 cursor-pointer active:scale-95"
                  >
                    <span>📊 EOD Digest</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={async () => {
                    if (typeof onTestNotification === 'function') {
                      await onTestNotification();
                    }
                  }}
                  className="w-full py-2 rounded-xl font-bold text-xs bg-slate-800 hover:bg-slate-700 text-slate-200 border border-white/10 transition-all flex items-center justify-center gap-2 cursor-pointer shadow-xs active:scale-[0.98] mt-1"
                >
                  <Sparkles className="transition-transform duration-700 group-hover:rotate-[360deg] w-3.5 h-3.5 text-amber-400" />
                  <span>Test Standard Sale Alert</span>
                </button>

                {!notificationsEnabled ? (
                  <button
                    type="button"
                    onClick={async () => {
                      if (typeof onEnableNotifications === 'function') {
                        await onEnableNotifications();
                      }
                    }}
                    className="w-full py-2.5 rounded-xl font-bold text-xs bg-emerald-600 hover:bg-emerald-500 text-white transition-all flex items-center justify-center gap-2 cursor-pointer shadow-md shadow-emerald-600/30"
                  >
                    <Bell className="w-4 h-4" />
                    <span>Grant Notification Permission</span>
                  </button>
                ) : (
                  <div className="flex items-center justify-between p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-xs font-bold">
                    <div className="flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
                      <span>Push &amp; In-App Alerts Active</span>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        if (typeof onEnableNotifications === 'function') {
                          await onEnableNotifications();
                        }
                      }}
                      className="text-[10px] text-emerald-300 underline cursor-pointer hover:text-white"
                    >
                      Re-sync
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div className="pt-2 border-t border-white/10 flex justify-end">
              <button
                type="button"
                onClick={() => setShowAlertModal(false)}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Store POS System & Power Modal */}
      {/* Phone Biometrics / Passkey Modal */}
      {showBiometricModal && (
        <Suspense fallback={null}>
          <BiometricModal
            isOpen={showBiometricModal}
            onClose={() => setShowBiometricModal(false)}
          />
        </Suspense>
      )}

      {/* Universal Physical Rack Inventory Audit / Cycle Count Modal */}
      {showRackAuditModal && (
        <Suspense fallback={null}>
          <RackAuditModal
            isOpen={showRackAuditModal}
            onClose={() => setShowRackAuditModal(false)}
            API_BASE={API_BASE}
            darkMode={darkMode}
            activeStore={activeStore}
          />
        </Suspense>
      )}

      {/* Universal Global Command Bar (Ctrl+K) */}
      {showCommandBar && (
        <Suspense fallback={null}>
          <GlobalCommandBar 
            isOpen={showCommandBar} 
            onClose={() => setShowCommandBar(false)} 
            darkMode={darkMode}
            globalCustomers={globalCustomers}
            liveBills={liveBills}
            inventory={deadStock || inventory}
            vips={vips}
            dormant={dormant}
            setActiveTab={setActiveTab}
            openCustomerCard={openCustomerCard}
            toggleBillExpansion={toggleBillExpansion}
            API_BASE={API_BASE}
            initialQuery={searchQuery}
            setSearchQuery={setSearchQuery}
          />
        </Suspense>
      )}

      {/* Action Center Drawer */}
      {showActionCenter && (
        <Suspense fallback={null}>
          <ActionCenterModal 
            isOpen={showActionCenter} 
            onClose={() => setShowActionCenter(false)} 
            darkMode={darkMode} 
          />
        </Suspense>
      )}

      {/* Mobile Bottom Navigation */}
      <MobileNav 
        activeTab={activeTab} 
        setActiveTab={setActiveTab} 
        setShowCommandBar={setShowCommandBar} 
        setShowActionCenter={setShowActionCenter} 
        setIsMobileMenuOpen={setIsMobileMenuOpen}
        handleGenerateEodReport={handleGenerateEodReport}
        setShowReconModal={setShowReconModal}
        darkMode={darkMode} 
      />

      {/* Progressive Web App Install Banner */}
      <PwaInstallBanner darkMode={darkMode} />
    </>
  );
};

export default Layout;

import React, { useState, useEffect, useRef, Suspense, lazy } from 'react';
import DashboardBackground, { getThemeCardCSS } from './components/DashboardBackground';
import { useToast } from './context/ToastContext';
const DashboardTab = lazy(() => import('./components/tabs/DashboardTab'));

// Lazy-loaded secondary tabs & heavy modals for instant startup & lightweight bundle
const InventoryTab = lazy(() => import('./components/tabs/InventoryTab'));
const CustomerInsightsTab = lazy(() => import('./components/tabs/CustomerInsightsTab'));
const LiveBillsTab = lazy(() => import('./components/tabs/LiveBillsTab'));
const AutomationEngineTab = lazy(() => import('./components/tabs/AutomationEngineTab'));
const ReorderTab = lazy(() => import('./components/tabs/ReorderTab'));
const LoyaltyTab = lazy(() => import('./components/tabs/LoyaltyTab'));
const ExchangeTab = lazy(() => import('./components/tabs/ExchangeTab'));
const PocketKhataTab = lazy(() => import('./components/tabs/PocketKhataTab'));
const HoldDeskTab = lazy(() => import('./components/tabs/HoldDeskTab'));
const PendingTagsTab = lazy(() => import('./components/tabs/PendingTagsTab'));
const AlterationsTab = lazy(() => import('./components/tabs/AlterationsTab'));
const GoodsInTransitTab = lazy(() => import('./components/tabs/GoodsInTransitTab'));
const InterBranchTransferTab = lazy(() => import('./components/tabs/InterBranchTransferTab'));
const StaffLeaderboardTab = lazy(() => import('./components/tabs/StaffLeaderboardTab'));
const ThermalReceiptModal = lazy(() => import('./components/ThermalReceiptModal'));
const CustomerProfileModal = lazy(() => import('./components/CustomerProfileModal'));
const RatingsTab = lazy(() => import('./components/tabs/RatingsTab'));
const ProfileTab = lazy(() => import('./components/tabs/ProfileTab'));
const SetupScreen = lazy(() => import('./components/SetupScreen'));
const DenominationModal = lazy(() => import('./components/DenominationModal'));
const GodModeModal = lazy(() => import('./components/GodModeModal'));
const GunScannerModal = lazy(() => import('./components/GunScannerModal'));
const CustomerFeedbackPage = lazy(() => import('./components/CustomerFeedbackPage'));
const StaffStockCheckerPage = lazy(() => import('./components/StaffStockCheckerPage'));
const OwnerHubTab = lazy(() => import('./components/tabs/OwnerHubTab'));
const HeadquartersPage = lazy(() => import('./components/HeadquartersPage'));

import { fetchWithOfflineFallback, subscribeToData } from './utils/offlineDb';

import Layout from './components/Layout';
import LoginScreen from './components/LoginScreen';
import ThreadSnapBreach from './components/ThreadSnapBreach';
import CheckoutNotificationToast from './components/CheckoutNotificationToast';
import {
  subscribeToCheckoutNotifications,
  registerForPushNotifications,
  disablePushNotificationsForDevice,
  isSilentStandaloneRoute,
  isNotificationGranted,
  playCheckoutChime,
  triggerTestCheckoutNotification,
  triggerTestSystemStatusAlert,
  triggerTestBigTicketAlert,
  triggerTestHeavyDiscountAlert,
  triggerTestCancelledBillAlert,
  triggerTestEodSummaryAlert
} from './utils/checkoutNotifications';
import { subscribeToSystemWatchdog } from './utils/systemWatchdog';
import { useAuth, ROLE_PERMISSIONS, AVAILABLE_STORES } from './context/AuthContext';
import { hasConfig } from './utils/firebase';
import { getLockedStoreId, resolveStoreTarget } from './utils/storeTarget';
import axios from 'axios';
import {
  Bell,
  LineChart,
  MessageCircle,
  Users,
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
  UserCheck,
  ShoppingBag,
  Sparkles,
  TrendingDown,
  Activity,
  Megaphone,
  Target,
  Zap,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  Star,
  Sun,
  Moon,
  Shirt,
  Scissors,
  Calculator,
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
  Camera,
  Percent,
  CheckCircle,
  AlertTriangle,
  Copy,
  Share2,
  CreditCard,
  Smartphone,
  Coins,
  Eye,
  Wallet
} from 'lucide-react';

const isElectron = window.location.protocol === 'app:' || window.location.protocol === 'file:' || (typeof navigator !== 'undefined' && navigator.userAgent.toLowerCase().includes('electron'));
const isLocalhost = isElectron || window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1' || window.location.hostname.startsWith('192.168.');
const isTunnel = window.location.hostname.includes('trycloudflare.com') || window.location.hostname.includes('ngrok') || window.location.hostname.includes('loca.lt');
const isLocalEnvironment = isLocalhost || isTunnel;

const resolveApiBase = () => {
  // 1. Electron Desktop App: ALWAYS connect directly to local POS backend on 127.0.0.1:5000
  if (isElectron) return 'http://127.0.0.1:5000';

  // 2. Tunnel access in browser
  if (isTunnel) return window.location.origin;

  // 3. Phone Link (Firebase Hosting / Vercel): ALWAYS use Cloud SaaS Firestore mode (never cross-store ngrok)
  if (typeof window !== 'undefined') {
    const host = window.location.hostname;
    if (host.includes('web.app') || host.includes('firebaseapp.com') || host.includes('vercel.app')) {
      return '';
    }
  }

  // 4. Environment variable override (for local/LAN dev only)
  if (import.meta.env.VITE_API_URL && typeof import.meta.env.VITE_API_URL === 'string' && import.meta.env.VITE_API_URL.trim() !== '') {
    return import.meta.env.VITE_API_URL.trim();
  }
  if (import.meta.env.VITE_API_BASE && typeof import.meta.env.VITE_API_BASE === 'string' && import.meta.env.VITE_API_BASE.trim() !== '') {
    return import.meta.env.VITE_API_BASE.trim();
  }

  // 5. Local LAN / localhost resolution
  if (typeof window !== 'undefined') {
    const host = window.location.hostname;
    // Local LAN (e.g. tablet on store Wi-Fi)
    if (host.startsWith('192.168.') || host.startsWith('10.') || host.startsWith('172.')) {
      return `http://${host}:5000`;
    }
    if (host === 'localhost' || host === '127.0.0.1') {
      return 'http://127.0.0.1:5000';
    }
  }
  return 'http://127.0.0.1:5000';
};
const API_BASE = resolveApiBase();



axios.defaults.headers.common['Bypass-Tunnel-Reminder'] = 'true';
axios.defaults.headers.common['ngrok-skip-browser-warning'] = '69420';

// --- CLOUD SAAS INTERCEPTOR ---
// When the app is accessed via the web (not local desktop), automatically route GET requests
// to the Firebase Cloud Database instead of the local SQL API.
import { db, authPromise } from './utils/firebase';
import { doc, getDoc, onSnapshot } from 'firebase/firestore';
import { computeCustomerFitProfile, DEMO_FIT_PROFILES } from './utils/customerFit';

const getActiveStoreId = () => {
  try {
    const target = resolveStoreTarget();
    if (target.isLocked) return target.storeId;
    const s = localStorage.getItem('cobb_active_store');
    if (s && s !== 'ALL') return s;
    return target.storeId;
  } catch (e) {
    return getLockedStoreId();
  }
};

const originalAxiosGet = axios.get;

axios.get = async (url, config) => {
  let targetUrl = url;
  if (!targetUrl.startsWith('http')) {
    targetUrl = API_BASE ? `${API_BASE}${url}` : url;
  }
  // Standardize localhost to 127.0.0.1 in Electron to avoid IPv6 loopback hiccups
  if (isElectron && targetUrl.includes('localhost:5000')) {
    targetUrl = targetUrl.replace('localhost:5000', '127.0.0.1:5000');
  }

  // In Desktop Electron, ALWAYS bypass cloud interceptors and fetch straight from local backend
  if (isElectron) {
    return originalAxiosGet(targetUrl, config);
  }

  // 1. If we have an active live tunnel API_BASE (ngrok/Cloudflare) or are local, prioritize live real-time backend!
  // This guarantees the phone link receives real-time, 100% updated data directly from the POS.
  if (API_BASE && (API_BASE.includes('ngrok') || API_BASE.includes('trycloudflare') || isLocalEnvironment)) {
    try {
      const liveRes = await originalAxiosGet(targetUrl, { ...config, timeout: 6000 });
      if (liveRes && liveRes.status === 200) {
        return liveRes;
      }
    } catch (liveErr) {
      // If live tunnel failed or is momentarily unreachable, fall through to Firestore cloud cache
    }
  }

  // 2. Fallback to Firestore Cloud Cache when running on remote phone without live tunnel
  if (!isLocalEnvironment && db && url.includes('/api/')) {
    // Dynamic handler for /api/inventory/quick-scan & /api/staff/stock-check on remote Phone Link / cloud sessions
    if (url.includes('/api/inventory/quick-scan') || url.includes('/api/staff/stock-check')) {
      try {
        if (authPromise) await authPromise;
        const targetStore = getActiveStoreId();
        const searchParams = new URLSearchParams(url.split('?')[1] || '');
        const rawQ = (searchParams.get('q') || '').trim();
        const qLower = rawQ.toLowerCase();

        if (!rawQ) {
          return { data: { success: false, message: 'Query is required' }, status: 200, statusText: 'OK' };
        }

        // Fetch inventory documents from Firestore (combines Part 1 and Part 2 for full catalog)
        const invDocRef = doc(db, 'stores', targetStore, 'data', 'inventory');
        const invSnap = await getDoc(invDocRef);
        let items = [];
        if (invSnap.exists()) {
          const invData = invSnap.data();
          items = Array.isArray(invData) ? invData : (invData.items || []);
        }

        try {
          const masterSnap = await getDoc(doc(db, 'stores', targetStore, 'data', 'inventory_master'));
          if (masterSnap.exists()) {
            const mData = masterSnap.data();
            const masterItems = Array.isArray(mData) ? mData : (mData.items || []);
            if (masterItems.length > 0) {
              items = items.concat(masterItems);
            }
          }
        } catch (e) {}

        const qClean = qLower.replace(/^0+/, '');
        // 1. Match in inventory by exact SKU, barcode, or ArticleNo (with leading zeroes support)
        let matched = items.filter(it => {
          const sku = String(it.SKU || it.barcode || '').trim().toLowerCase();
          const art = String(it.ArticleNo || it.articleNo || '').trim().toLowerCase();
          const skuClean = sku.replace(/^0+/, '');
          return sku === qLower || art === qLower || (qClean && skuClean === qClean);
        });

        // 2. If no exact match, match by prefix or itemName
        if (matched.length === 0) {
          matched = items.filter(it => {
            const art = String(it.ArticleNo || it.articleNo || '').trim().toLowerCase();
            const name = String(it.ItemName || it.itemName || '').trim().toLowerCase();
            const sku = String(it.SKU || it.barcode || '').trim().toLowerCase();
            const skuClean = sku.replace(/^0+/, '');
            return (art && art.startsWith(qLower)) || (name && name.includes(qLower)) || (sku && sku.includes(qLower)) || (qClean && skuClean.includes(qClean));
          });
        }

        // 3. Match in sales_live if not found in catalog
        let liveBillItems = [];
        try {
          const liveSnap = await getDoc(doc(db, 'stores', targetStore, 'data', 'sales_live'));
          if (liveSnap.exists()) {
            const lData = liveSnap.data();
            const bills = Array.isArray(lData) ? lData : (lData.items || []);
            bills.forEach(b => {
              if (Array.isArray(b.Items)) {
                b.Items.forEach(bi => liveBillItems.push(bi));
              }
            });
          }
        } catch (e) {}

        if (matched.length === 0 && liveBillItems.length > 0) {
          matched = liveBillItems.filter(bi => {
            const bcode = String(bi.Barcode || '').trim().toLowerCase();
            const artNo = String(bi.ArticleNo || '').trim().toLowerCase();
            const artName = String(bi.ArticleName || '').trim().toLowerCase();
            return bcode === qLower || artNo === qLower || artNo.startsWith(qLower) || artName.includes(qLower);
          }).map(bi => ({
            SKU: bi.Barcode,
            ArticleNo: bi.ArticleNo,
            ItemName: bi.ArticleName,
            ProductType: bi.Category || 'Apparel',
            subSectionName: bi.SubCategory || '',
            Color: bi.Color || 'Standard',
            Size: bi.Size || 'Standard',
            CurrentStock: 1,
            MRP: bi.MRP || bi.NetPrice || 1499
          }));
        }

        // 4. Inbound Transit Challan (parcels_transit) fallback before MRR completes
        if (matched.length === 0) {
          try {
            const parcelSnap = await getDoc(doc(db, 'stores', targetStore, 'data', 'parcels_transit'));
            if (parcelSnap.exists()) {
              const pData = parcelSnap.data() || {};
              const parcels = Array.isArray(pData.allParcels) ? pData.allParcels : (Array.isArray(pData.activeInTransit) ? pData.activeInTransit : []);
              const transitItems = [];
              parcels.forEach(p => {
                if (Array.isArray(p.items)) p.items.forEach(it => transitItems.push(it));
              });
              matched = transitItems.filter(it => {
                const code = String(it.code || '').trim().toLowerCase();
                const codeClean = code.replace(/^0+/, '');
                const art = String(it.article || '').trim().toLowerCase();
                return code === qLower || (qClean && codeClean === qClean) || art === qLower;
              }).map(it => ({
                SKU: it.code,
                ArticleNo: it.article || '',
                ItemName: it.desc || 'Apparel (Inbound GIT)',
                ProductType: 'Apparel',
                subSectionName: '',
                Color: it.p1 || 'Standard',
                Size: it.p2 || 'Standard',
                CurrentStock: Number(it.qty || 1),
                MRP: Number(it.mrp || 0)
              }));
            }
          } catch (parcelErr) {}
        }

        if (matched.length > 0) {
          const targetArticle = matched[0].ArticleNo || matched[0].articleNo;
          const targetArticleNorm = String(targetArticle || '').trim().toUpperCase();
          const allVariants = items.filter(it => String(it.ArticleNo || it.articleNo || '').trim().toUpperCase() === targetArticleNorm);
          const variantsList = allVariants.length > 0 ? allVariants : matched;
          const first = variantsList[0];
          const itemName = first.ItemName || first.itemName || first.ProductType || targetArticle;
          const isBlazer = String(itemName).toUpperCase().includes('BLAZER') || String(first.ProductType || '').toUpperCase().includes('BLAZER') || String(targetArticle).toUpperCase().startsWith('BLZ');
          const sectionName = first.ProductType || first.sectionName || (isBlazer ? 'BLAZERS & JACKETS' : 'Apparel');
          const subSectionName = first.subSectionName || (isBlazer ? 'EXECUTIVE BLAZER' : '');
          const totalStock = variantsList.reduce((sum, it) => sum + Math.max(0, Number(it.CurrentStock || it.stock || 0)), 0);

          // Fetch pending tags from Firestore
          let activePendingTags = [];
          try {
            const ptagsSnap = await getDoc(doc(db, 'stores', targetStore, 'data', 'pending_tags'));
            if (ptagsSnap.exists()) {
              const ptData = ptagsSnap.data();
              const rawTags = Array.isArray(ptData) ? ptData : (ptData.tags || ptData.items || []);
              activePendingTags = rawTags.filter(t => t.status === 'active');
            }
          } catch (e) {}

          const targetArtUpper = String(targetArticle || '').trim().toUpperCase();
          const variantBarcodes = new Set(variantsList.map(v => String(v.SKU || v.barcode || '').trim().toUpperCase()).filter(Boolean));

          const matchingPendingTags = activePendingTags.filter(t => {
            const tArt = String(t.articleNo || '').trim().toUpperCase();
            const tBc = String(t.barcode || '').trim().toUpperCase();
            return (tArt && tArt === targetArtUpper) || (tBc && variantBarcodes.has(tBc));
          });

          const getPendingForVariant = (clr, sz, barcodes = []) => {
            const normClr = String(clr || 'Standard').trim().toUpperCase();
            const normSz = String(sz || 'Standard').trim().toUpperCase();
            const tokenSz = normSz.split(/[\s(]/)[0];
            const bcodeSet = new Set(barcodes.map(b => String(b || '').trim().toUpperCase()).filter(Boolean));

            return matchingPendingTags.filter(t => {
              const tBc = String(t.barcode || '').trim().toUpperCase();
              if (tBc && bcodeSet.has(tBc)) return true;
              const tClr = String(t.color || 'Standard').trim().toUpperCase();
              if (tClr !== normClr && tClr !== 'STANDARD' && normClr !== 'STANDARD') return false;
              const tSz = String(t.size || 'Standard').trim().toUpperCase();
              const tToken = tSz.split(/[\s(]/)[0];
              return tSz === normSz || (tokenSz && tToken === tokenSz);
            });
          };

          // Group by Color and combine sizes (including active pending tags)
          const colorMap = {};
          variantsList.forEach(v => {
            const clr = (v.Color || v.color || 'Standard').trim();
            if (!colorMap[clr]) colorMap[clr] = { color: clr, totalStock: 0, pendingTagsCount: 0, sizeMap: {} };
            const stock = Math.max(0, Number(v.CurrentStock || v.stock || 0));
            colorMap[clr].totalStock += stock;

            const sz = (v.Size || v.size || 'Standard').trim();
            const matchingPending = getPendingForVariant(clr, sz, [v.SKU || v.barcode]);
            const pCount = matchingPending.length;

            if (stock > 0 || pCount > 0) {
              if (!colorMap[clr].sizeMap[sz]) {
                colorMap[clr].sizeMap[sz] = {
                  size: sz,
                  stock: 0,
                  pendingTagsCount: pCount,
                  hasPendingTag: pCount > 0,
                  pendingTagDetails: matchingPending,
                  barcode: v.SKU || v.barcode || '',
                  barcodes: []
                };
              }
              colorMap[clr].sizeMap[sz].stock += stock;
              colorMap[clr].sizeMap[sz].pendingTagsCount = pCount;
              colorMap[clr].sizeMap[sz].hasPendingTag = pCount > 0;
              colorMap[clr].sizeMap[sz].pendingTagDetails = matchingPending;
              const bc = v.SKU || v.barcode;
              if (bc && !colorMap[clr].sizeMap[sz].barcodes.includes(bc)) {
                colorMap[clr].sizeMap[sz].barcodes.push(bc);
              }
            }
          });

          // Also include pending tags that might have colors/sizes not currently in variantsList
          matchingPendingTags.forEach(t => {
            const clr = (t.color || 'Standard').trim();
            const sz = (t.size || 'Standard').trim();
            if (!colorMap[clr]) colorMap[clr] = { color: clr, totalStock: 0, pendingTagsCount: 0, sizeMap: {} };
            if (!colorMap[clr].sizeMap[sz]) {
              const matchingPending = getPendingForVariant(clr, sz, [t.barcode]);
              colorMap[clr].sizeMap[sz] = {
                size: sz,
                stock: 0,
                pendingTagsCount: matchingPending.length,
                hasPendingTag: true,
                pendingTagDetails: matchingPending,
                barcode: t.barcode || '',
                barcodes: t.barcode ? [t.barcode] : []
              };
            }
          });

          const colors = Object.values(colorMap).map(c => {
            const sizeList = Object.values(c.sizeMap);
            const colorPendingCount = sizeList.reduce((sum, s) => sum + (s.pendingTagsCount || 0), 0);
            return {
              color: c.color,
              totalStock: c.totalStock,
              pendingTagsCount: colorPendingCount,
              hasPendingTags: colorPendingCount > 0,
              sizes: sizeList
            };
          });

          // Group by Size
          const sizeMap = {};
          variantsList.forEach(v => {
            const sz = (v.Size || v.size || 'Standard').trim();
            if (!sizeMap[sz]) sizeMap[sz] = { size: sz, stock: 0, pendingTagsCount: 0, hasPendingTag: false, barcode: v.SKU || v.barcode || '' };
            sizeMap[sz].stock += Math.max(0, Number(v.CurrentStock || v.stock || 0));
          });

          colors.forEach(c => {
            (c.sizes || []).forEach(s => {
              if (!sizeMap[s.size]) {
                sizeMap[s.size] = {
                  size: s.size,
                  stock: 0,
                  pendingTagsCount: 0,
                  hasPendingTag: false,
                  barcode: s.barcode
                };
              }
              sizeMap[s.size].pendingTagsCount += (s.pendingTagsCount || 0);
              sizeMap[s.size].hasPendingTag = sizeMap[s.size].pendingTagsCount > 0;
            });
          });

          // Resolve MRP
          let resolvedMrp = Number(first.MRP || first.mrp || 0);
          if (!resolvedMrp) {
            const billMatch = liveBillItems.find(bi => bi.ArticleNo === targetArticle || bi.Barcode === rawQ);
            if (billMatch) resolvedMrp = Number(billMatch.MRP || billMatch.NetPrice || 0);
          }
          if (!resolvedMrp) {
            resolvedMrp = isBlazer ? 4999 : 1499;
          }

          let soldToday = 0;
          let sold7 = 0;
          let sold30 = 0;
          liveBillItems.filter(bi => bi.ArticleNo === targetArticle || bi.Barcode === rawQ).forEach(bi => {
            const qty = Number(bi.Quantity || 1);
            sold30 += qty;
            sold7 += qty;
            soldToday += qty;
          });

          const scannedVariant = variantsList.find(it => {
            const s = String(it.SKU || it.barcode || '').trim().toLowerCase();
            return s === qLower;
          }) || variantsList[0];

          return {
            data: {
              success: true,
              articleNo: targetArticle,
              itemName: itemName,
              sectionName: sectionName,
              subSectionName: subSectionName,
              color: scannedVariant?.Color || scannedVariant?.color || Object.keys(colorMap)[0] || 'Standard',
              matchedBarcode: scannedVariant?.SKU || scannedVariant?.barcode || rawQ,
              matchedColor: scannedVariant?.Color || scannedVariant?.color || Object.keys(colorMap)[0] || 'Standard',
              matchedSize: scannedVariant?.Size || scannedVariant?.size || 'Standard',
              matchedStock: Math.max(0, Number(scannedVariant?.CurrentStock || scannedVariant?.stock || 0)),
              mrp: resolvedMrp,
              totalStock: totalStock,
              hasPendingTags: matchingPendingTags.length > 0,
              totalPendingTags: matchingPendingTags.length,
              pendingTagsList: matchingPendingTags.map(t => ({
                id: t.id,
                barcode: t.barcode,
                articleNo: t.articleNo || targetArticle,
                articleName: t.articleName || itemName,
                color: t.color,
                size: t.size,
                status: t.status,
                notes: t.notes || '',
                salesperson: t.salesperson || '',
                mrp: t.mrp || resolvedMrp,
                soldPrice: t.soldPrice,
                createdAt: t.createdAt
              })),
              soldToday: soldToday,
              soldLast7Days: sold7,
              soldLast30Days: sold30,
              lastSoldDate: null,
              scannedBarcode: rawQ,
              sizes: Object.values(sizeMap),
              colors: colors,
              variants: variantsList.map(v => ({
                barcode: v.SKU || v.barcode || '',
                articleNo: targetArticle,
                itemName: itemName,
                color: v.Color || v.color || 'Standard',
                size: v.Size || v.size || 'Standard',
                mrp: Number(v.MRP || v.mrp || resolvedMrp),
                stock: Math.max(0, Number(v.CurrentStock || v.stock || 0))
              }))
            },
            status: 200,
            statusText: 'OK'
          };
        } else {
          return {
            data: { success: false, message: `No item found matching "${rawQ}"` },
            status: 200,
            statusText: 'OK'
          };
        }
      } catch (quickErr) {
        console.error('[SaaS Interceptor] quick-scan error:', quickErr);
      }
    }

    // Dynamic handler for /api/loyalty/customer/:phone and /api/customers/fit-profile/:phone on remote Phone Link
    if (url.includes('/api/loyalty/customer/') || url.includes('/api/customers/fit-profile/')) {
      try {
        if (authPromise) await authPromise;
        const targetStore = getActiveStoreId();
        const cleanPhone = (url.split('?')[0].split('/').pop() || '').replace(/[^0-9]/g, '');

        let fitProfile = targetStore === 'DEMO_STORE_001' ? (DEMO_FIT_PROFILES[cleanPhone] || null) : null;
        let customerItems = [];

        // Check customers_vip_history
        try {
          const vipHistRef = doc(db, 'stores', targetStore, 'data', 'customers_vip_history');
          const vipHistSnap = await getDoc(vipHistRef);
          if (vipHistSnap.exists()) {
            const histData = vipHistSnap.data();
            customerItems = histData[cleanPhone] || histData.items?.[cleanPhone] || [];
            if (customerItems.length > 0) {
              const liveFit = computeCustomerFitProfile(customerItems);
              if (liveFit && liveFit.hasHistory) {
                fitProfile = liveFit;
              }
            }
          }
        } catch (vipErr) {}

        // Fallback: check sales_live for recent purchases by this customer
        if (!fitProfile || !fitProfile.hasHistory) {
          try {
            const liveSnap = await getDoc(doc(db, 'stores', targetStore, 'data', 'sales_live'));
            if (liveSnap.exists()) {
              const lData = liveSnap.data();
              const bills = Array.isArray(lData) ? lData : (lData.items || []);
              const matchingBills = bills.filter(b => String(b.CustomerPhone || b.CustomerCode || '').replace(/[^0-9]/g, '') === cleanPhone);
              const liveItems = [];
              matchingBills.forEach(b => {
                if (Array.isArray(b.Items)) b.Items.forEach(it => liveItems.push(it));
              });
              if (liveItems.length > 0) {
                const liveFit = computeCustomerFitProfile(liveItems);
                if (liveFit && liveFit.hasHistory) {
                  fitProfile = liveFit;
                }
              }
            }
          } catch (liveErr) {}
        }

        if (!fitProfile && targetStore === 'DEMO_STORE_001' && cleanPhone === '9812044810') {
          fitProfile = DEMO_FIT_PROFILES['9812044810'];
        }

        if (url.includes('/api/customers/fit-profile/')) {
          return {
            data: {
              phone: cleanPhone,
              customerName: (targetStore === 'DEMO_STORE_001' && cleanPhone === '9812044810') ? 'Vikramjit Singh' : 'Valued Shopper',
              fitProfile: fitProfile || {
                summaryText: 'No previous size history',
                categories: {},
                totalGarmentsPurchased: 0,
                hasHistory: false
              }
            },
            status: 200,
            statusText: 'OK'
          };
        } else {
          return {
            data: {
              phone: cleanPhone,
              customerName: cleanPhone === '9812044810' ? 'Vikramjit Singh' : 'Loyal VIP Guest',
              lifetimeSpend: 28500,
              totalVisits: 6,
              points: 285,
              pointsValue: 285,
              tier: 'Gold',
              nextTier: 'Platinum',
              spendToNextTier: 21500,
              tierColor: '#FFD700',
              fitProfile: fitProfile || {
                summaryText: 'New customer size profile',
                categories: {},
                totalGarmentsPurchased: 0,
                hasHistory: false
              }
            },
            status: 200,
            statusText: 'OK'
          };
        }
      } catch (custErr) {
        console.error('[SaaS Interceptor] customer loyalty/fit-profile error:', custErr);
      }
    }

    // Dynamic handler for /api/expenses/tea on remote Phone Link
    if (url.includes('/api/expenses/tea')) {
      try {
        if (authPromise) await authPromise;
        const targetStore = getActiveStoreId();
        const teaSnap = await getDoc(doc(db, 'stores', targetStore, 'data', 'tea_expenses'));
        if (teaSnap.exists()) {
          return { data: { success: true, record: teaSnap.data() }, status: 200, statusText: 'OK' };
        } else {
          return {
            data: {
              success: true,
              record: {
                date: new Date().toISOString().split('T')[0],
                ratePerCup: 10,
                totalCups: 0,
                totalAmount: 0,
                salesmen: {
                  'Store Counter': { name: 'Store Counter', cups: 0, amount: 0, lastLogged: null }
                },
                logs: [],
                lastUpdated: new Date().toISOString()
              }
            },
            status: 200,
            statusText: 'OK'
          };
        }
      } catch (teaErr) {
        console.warn('[SaaS Interceptor] tea_expenses error:', teaErr);
      }
    }

    const cleanPath = url.includes('/api/') ? url.split('/api/')[1].split('?')[0] : url.replace(API_BASE, '').split('?')[0];
    let docName = cleanPath.replace(/\//g, '_');
    try {
      // Await anonymous authentication before hitting Firestore to satisfy security rules
      if (authPromise) await authPromise;

      const targetStore = getActiveStoreId();
      let docRef = doc(db, 'stores', targetStore, 'data', docName);
      let docSnap = await getDoc(docRef);
      if (!docSnap.exists() && docName.includes('-')) {
        const altRef = doc(db, 'stores', targetStore, 'data', docName.replace(/-/g, '_'));
        const altSnap = await getDoc(altRef);
        if (altSnap.exists()) docSnap = altSnap;
      } else if (!docSnap.exists() && docName.includes('_')) {
        const altRef = doc(db, 'stores', targetStore, 'data', docName.replace(/_/g, '-'));
        const altSnap = await getDoc(altRef);
        if (altSnap.exists()) docSnap = altSnap;
      }
      if (docSnap.exists()) {
        let data = docSnap.data();
        // Unwrap arrays if the sync agent wrapped them
        if (data && Array.isArray(data.items)) {
          data = data.items;
        }
        return { data, status: 200, statusText: 'OK' };
      } else {
        // Fallback for VIP customer history: check combined customers_vip_history doc
        if (docName.startsWith('customers_') && docName.endsWith('_history')) {
          const phoneKey = docName.replace('customers_', '').replace('_history', '').replace(/[^0-9]/g, '');
          try {
            const vipHistRef = doc(db, 'stores', targetStore, 'data', 'customers_vip_history');
            const vipHistSnap = await getDoc(vipHistRef);
            if (vipHistSnap.exists()) {
              const histData = vipHistSnap.data();
              const customerItems = histData[phoneKey] || histData.items?.[phoneKey] || [];
              return { data: customerItems, status: 200, statusText: 'OK' };
            }
          } catch (histLookupErr) {
            console.warn('[SaaS Interceptor] customers_vip_history lookup note:', histLookupErr.message);
          }
        }
        console.warn(`[SaaS Interceptor] Missing Firestore document for ${targetStore}: ${docName}`);
        return { data: { error: 'Not synced to cloud yet', empty: true }, status: 404, statusText: 'Not Found' };
      }
    } catch (e) {
      console.error("Firebase SaaS Interceptor error:", e);
      return { data: { error: e.message }, status: 500 };
    }
  }
  return originalAxiosGet(targetUrl, config);
};

// Local Cache Helpers for Instant 0ms Page Renders (Store-isolated Cache Version v5)
const getCachePrefix = () => `cobb_cache_v5_${getActiveStoreId()}_`;
const getLocalCache = (key, fallback) => {
  try {
    if (localStorage.getItem('cobb_cache_' + key)) {
      localStorage.removeItem('cobb_cache_' + key);
    }
    if (localStorage.getItem('cobb_cache_v4_' + key)) {
      localStorage.removeItem('cobb_cache_v4_' + key);
    }
    const item = localStorage.getItem(getCachePrefix() + key);
    return item ? JSON.parse(item) : fallback;
  } catch (e) {
    return fallback;
  }
};

const setLocalCache = (key, val) => {
  try {
    localStorage.setItem(getCachePrefix() + key, JSON.stringify(val));
  } catch (e) { }
};

// Lightweight skeleton fallback for lazy-loaded tabs
const TabFallback = () => (
  <div className="w-full min-h-[420px] flex flex-col items-center justify-center p-8 space-y-3 animate-pulse">
    <div className="w-10 h-10 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
      <div className="w-5 h-5 border-2 border-emerald-400 border-t-transparent rounded-full animate-spin" />
    </div>
    <div className="h-3 w-32 bg-slate-700/30 rounded-full" />
  </div>
);

export default function App() {
  const { user, role, activeStore, switchStore, switchRole, AVAILABLE_STORES: dynamicStores } = useAuth();
  const currentRole = role || user?.role || 'owner';
  const storeList = dynamicStores || AVAILABLE_STORES || [];
  const [showSetup, setShowSetup] = useState(false);
  const [prevUser, setPrevUser] = useState(user);
  const [showCurtainWipe, setShowCurtainWipe] = useState(false);

  // Synchronous state adjustment during render: ensures CurtainWipe renders on the exact first frame upon login
  if (prevUser !== user) {
    setPrevUser(user);
    if (!prevUser && user) {
      setShowCurtainWipe(true);
    }
  }

  useEffect(() => {
    // If accessed via legacy /crm or /shop endpoint, seamlessly rewrite address bar back to root /
    if (typeof window !== 'undefined' && (window.location.pathname.includes('/crm') || window.location.pathname.includes('/shop'))) {
      window.history.replaceState(null, '', '/' + window.location.search);
    }
  }, []);

  let [vips, setVips] = useState(() => getLocalCache('vips', [])); if (!Array.isArray(vips)) vips = [];
  let [dormant, setDormant] = useState(() => getLocalCache('dormant', [])); if (!Array.isArray(dormant)) dormant = [];

  const [darkMode, setDarkMode] = useState(true);
  const [dashTheme, setDashTheme] = useState(() => localStorage.getItem('dashTheme') || 'modern');

  useEffect(() => {
    localStorage.setItem('dashTheme', dashTheme);
  }, [dashTheme]);

  const [pendingTagsInitialSubDesk, setPendingTagsInitialSubDesk] = useState('tags');

  useEffect(() => {
    localStorage.setItem('theme', darkMode ? 'dark' : 'light');
    if (darkMode) {
      document.documentElement.classList.add('dark', 'dark-mode');
    } else {
      document.documentElement.classList.remove('dark', 'dark-mode');
    }
  }, [darkMode]);

  const [overviewStats, setOverviewStats] = useState(() => getLocalCache('overviewStats', {
    today: { TotalSales: 0, BillCount: 0 },
    yesterday: { TotalSales: 0, BillCount: 0 },
    thisWeek: { TotalSales: 0, BillCount: 0 },
    lastWeek: { TotalSales: 0, BillCount: 0 },
    thisMonth: { TotalSales: 0, BillCount: 0 },
    lastMonth: { TotalSales: 0, BillCount: 0 }
  }));

  const [returnsData, setReturnsData] = useState(() => getLocalCache('returnsData', null));

  // Thermal Slip Modal State
  const [thermalModalConfig, setThermalModalConfig] = useState({
    isOpen: false,
    receiptType: 'bill',
    billData: null,
    alterationData: null,
    exchangeData: null
  });

  const openThermalModal = (cfg = {}) => {
    setThermalModalConfig({
      isOpen: true,
      receiptType: cfg.receiptType || 'bill',
      billData: cfg.billData || null,
      alterationData: cfg.alterationData || null,
      exchangeData: cfg.exchangeData || null
    });
  };

  const closeThermalModal = () => {
    setThermalModalConfig(prev => ({ ...prev, isOpen: false }));
  };

  // Customer Profile History Handler (formerly wardrobe passport)
  const openWardrobePassport = (phone = '', name = '') => {};

  // Smart Bundling State
  let [bundles, setBundles] = useState(() => getLocalCache('bundles', [])); if (!Array.isArray(bundles)) bundles = [];
  const [isLoadingBundles, setIsLoadingBundles] = useState(false);


  const fetchBundles = async () => {
    setIsLoadingBundles(true);
    try {
      const res = await axios.get(`${API_BASE}/api/smart-bundles`);
      setBundles(res.data);
    } catch (err) {
      console.error("Failed to fetch bundles:", err);
    } finally {
      setIsLoadingBundles(false);
    }
  };

  let [globalCustomers, setGlobalCustomers] = useState([]); if (!Array.isArray(globalCustomers)) globalCustomers = [];
  const [isSearchingCustomers, setIsSearchingCustomers] = useState(false);
  let [liveBills, setLiveBills] = useState([]); if (!Array.isArray(liveBills)) liveBills = [];
  const { addToast } = useToast();
  const prevLiveBillsRef = useRef([]);
  let [inventory, setInventory] = useState(() => getLocalCache('inventory', [])); if (!Array.isArray(inventory)) inventory = [];
  let [deadStock, setDeadStock] = useState([]); if (!Array.isArray(deadStock)) deadStock = [];
  let [hourlySales, setHourlySales] = useState(() => getLocalCache('hourlySales', [])); if (!Array.isArray(hourlySales)) hourlySales = [];
  let [dailySales, setDailySales] = useState(() => getLocalCache('dailySales', [])); if (!Array.isArray(dailySales)) dailySales = [];
  let [monthlyProducts, setMonthlyProducts] = useState(() => getLocalCache('monthlyProducts', [])); if (!Array.isArray(monthlyProducts)) monthlyProducts = [];
  const [gstSummary, setGstSummary] = useState(() => getLocalCache('gstSummary', { today: { TaxCollected: 0, TaxableSales: 0, GrossSales: 0 }, monthly: { TaxCollected: 0, TaxableSales: 0, GrossSales: 0 }, history: [] }));
  const [gstRateSlab, setGstRateSlab] = useState(5);
  const [gstCopied, setGstCopied] = useState(false);
  let [sizeMatrix, setSizeMatrix] = useState(() => getLocalCache('sizeMatrix', [])); if (!Array.isArray(sizeMatrix)) sizeMatrix = [];
  let [wardrobeProfiles, setWardrobeProfiles] = useState(() => getLocalCache('wardrobeProfiles', [])); if (!Array.isArray(wardrobeProfiles)) wardrobeProfiles = [];
  const [pnlData, setPnlData] = useState(() => getLocalCache('pnlData', null));
  const [retentionData, setRetentionData] = useState(() => getLocalCache('retentionData', null));
  const [reconData, setReconData] = useState(null);
  const [countedCashInput, setCountedCashInput] = useState('');
  const [reconNotes, setReconNotes] = useState('');
  const [showReconModal, setShowReconModal] = useState(false);
  const [reconPettyCash, setReconPettyCash] = useState({ totalSpent: 0, items: [] });
  useEffect(() => {
    if (showReconModal) {
      axios.get(`${API_BASE}/api/expenses/today?storeId=${activeStore}`)
        .then(res => {
          if (res.data?.success) {
            setReconPettyCash(res.data.summary);
          }
        })
        .catch(console.error);
    }
  }, [showReconModal, activeStore]);
  const [showEodModal, setShowEodModal] = useState(false);
  const [eodSummaryText, setEodSummaryText] = useState('');
  const [eodSummaryData, setEodSummaryData] = useState(null);
  const [eodSelectedDate, setEodSelectedDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [eodActiveTab, setEodActiveTab] = useState('visual');
  const [isLoadingEod, setIsLoadingEod] = useState(false);
  const [eodCopied, setEodCopied] = useState(false);
  const [isSendingEod, setIsSendingEod] = useState(false);
  const [eodSendResult, setEodSendResult] = useState('');
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [matrixCategoryFilter, setMatrixCategoryFilter] = useState('ALL');
  const [showGunScannerModal, setShowGunScannerModal] = useState(false);

  const [isListenerRunning, setIsListenerRunning] = useState(false);
  const [isTogglingListener, setIsTogglingListener] = useState(false);
  let [listenerLogs, setListenerLogs] = useState([]); if (!Array.isArray(listenerLogs)) listenerLogs = [];
  const [automationDispatches, setAutomationDispatches] = useState({
    totalAttempted: 0,
    sentCount: 0,
    checkoutsSent: 0,
    exchangesSent: 0,
    notOnWhatsAppCount: 0,
    failedCount: 0,
    noPhoneCount: 0,
    latestReason: "Monitoring checkouts & exchanges...",
    events: []
  });
  const [isGatewayRunning, setIsGatewayRunning] = useState(false);
  const [isTogglingGateway, setIsTogglingGateway] = useState(false);
  const [isGatewayReady, setIsGatewayReady] = useState(false);
  const [gatewayQr, setGatewayQr] = useState(null);
  let [gatewayLogs, setGatewayLogs] = useState([]); if (!Array.isArray(gatewayLogs)) gatewayLogs = [];
  const [testPhone, setTestPhone] = useState('');
  const [testMsg, setTestMsg] = useState('');
  const [isSendingTestWa, setIsSendingTestWa] = useState(false);

  let [broadcastGroup, setBroadcastGroup] = useState(() => getLocalCache('broadcastGroup', [])); if (!Array.isArray(broadcastGroup)) broadcastGroup = [];
  const [broadcastGroupCount, setBroadcastGroupCount] = useState(0);
  const [broadcastStatus, setBroadcastStatus] = useState({ isRunning: false, total: 0, sentCount: 0, failedCount: 0, currentIndex: 0, status: 'idle', logs: [] });
  const [broadcastMsg, setBroadcastMsg] = useState('🎉 *SPECIAL OFFER!* 🎉\n\nHello *{name}*! 👋\n\nEnjoy our exclusive deals this week! 🏷️✨\n\n-----------------------------------\nVisit us in-store to claim your offer!\n-----------------------------------\n\nShow this WhatsApp message at counter.\n\nWarm Regards,\nYour Store Team');
  const [isStartingBroadcast, setIsStartingBroadcast] = useState(false);
  const [isSyncingGroup, setIsSyncingGroup] = useState(false);
  const [groupSearchQuery, setGroupSearchQuery] = useState('');
  const [topMoversData, setTopMoversData] = useState(() => getLocalCache('topMoversData', { topArticles: [], sizeDemand: [] }));

  const [activeTab, setActiveTab] = useState('dashboard');

  // RBAC Tab Protection Guard — uses ROLE_PERMISSIONS to redirect if current tab is not allowed
  useEffect(() => {
    const allowed = ROLE_PERMISSIONS[currentRole];
    if (allowed !== null && allowed !== undefined && !allowed.includes(activeTab)) {
      // Redirect to the first allowed tab for this role, defaulting to 'live'
      const fallback = allowed.includes('live') ? 'live' : allowed[0] || 'live';
      setActiveTab(fallback);
    }
  }, [currentRole, activeTab]);

  const [activeConsole, setActiveConsole] = useState('listener');
  const [searchQuery, setSearchQuery] = useState('');

  const [selectedCustomer, setSelectedCustomer] = useState(null);
  let [customerHistory, setCustomerHistory] = useState([]); if (!Array.isArray(customerHistory)) customerHistory = [];
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [customerPersona, setCustomerPersona] = useState('');
  const [loadingPersona, setLoadingPersona] = useState(false);
  const [aiMessageType, setAiMessageType] = useState('cross-sell');
  const [generatedMsg, setGeneratedMsg] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);

  const generateWhatsAppDraft = async (customer) => {
    setLoadingPersona(true);
    try {
      const res = await axios.post(`${API_BASE}/api/ai/whatsapp-draft`, {
        customerName: customer.CustomerName,
        pastPurchases: "Assorted Casuals and Formals",
        stylePreferences: customer.PrimaryStyle || "Unknown"
      });
      setGeneratedMsg(res.data.message);
    } catch (err) {
      console.error(err);
      setGeneratedMsg("Failed to generate message.");
    } finally {
      setLoadingPersona(false);
    }
  };
  const [activeOutfitMatch, setActiveOutfitMatch] = useState(null);
  const [outfitPitch, setOutfitPitch] = useState('');
  const [isGeneratingOutfit, setIsGeneratingOutfit] = useState(false);

  // Removed AI state
  const [openMonth, setOpenMonth] = useState(null);
  const [selectedCalendarDay, setSelectedCalendarDay] = useState(null);
  const [expandedBillId, setExpandedBillId] = useState(null);
  const [billItemsCache, setBillItemsCache] = useState({});
  const [loadingBillItems, setLoadingBillItems] = useState(false);

  const [activeCheckoutAlert, setActiveCheckoutAlert] = useState(null);
  const [targetHighlightBill, setTargetHighlightBill] = useState(null);
  const isSilentStandalone = isSilentStandaloneRoute();
  const [notificationsEnabled, setNotificationsEnabled] = useState(() => !isSilentStandalone && isNotificationGranted());
  const [showNotificationPromptBanner, setShowNotificationPromptBanner] = useState(() => {
    if (typeof window === 'undefined' || isSilentStandaloneRoute()) return false;
    return 'Notification' in window && Notification.permission === 'default';
  });
  const [updateAvailable, setUpdateAvailable] = useState(false);

  // Automatic live-update check (Electron & Phone Link): checks /version.json every 5m when visible
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (import.meta.env?.MODE === 'test') return;
    if (window.location.protocol === 'app:' || window.location.protocol === 'file:') return;
    const currentBuildId = typeof __COBB_BUILD_ID__ !== 'undefined' ? __COBB_BUILD_ID__ : null;
    if (!currentBuildId) return;

    let cancelled = false;
    const checkVersion = async () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      try {
        const res = await fetch(`${window.location.origin}/version.json?t=${Date.now()}`, { cache: 'no-store' });
        if (!res.ok) return;
        const data = await res.json();
        if (!cancelled && data?.buildId && data.buildId !== currentBuildId) {
          setUpdateAvailable(true);
        }
      } catch {}
    };

    const initialTimer = setTimeout(checkVersion, 15000);
    const interval = setInterval(checkVersion, 5 * 60 * 1000);
    return () => {
      cancelled = true;
      clearTimeout(initialTimer);
      clearInterval(interval);
    };
  }, []);

  // On Staff Stock Checker / public routes: never register notifications and clear any old staff device push token.
  // On owner/CRM routes: automatically ensure service worker and FCM token registration if permission is granted.
  useEffect(() => {
    const storeId = (!activeStore || activeStore === 'ALL' || activeStore === 'STORE_01') ? (import.meta.env.VITE_DEFAULT_STORE_ID || 'STORE_NIGDHU_002') : activeStore;
    if (isSilentStandalone) {
      disablePushNotificationsForDevice(storeId).catch(() => {});
      setNotificationsEnabled(false);
      return;
    }
    if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
      registerForPushNotifications(storeId, false).catch(() => { });
      setNotificationsEnabled(true);
    }
  }, [activeStore, isSilentStandalone]);

  // Deep-link routing via URL parameters (e.g. ?tab=livebills&bill=1042)
  useEffect(() => {
    try {
      const searchParams = new URLSearchParams(window.location.search);
      const urlTab = searchParams.get('tab');
      const urlBill = searchParams.get('bill') || searchParams.get('billId');

      if (urlTab === 'livebills' || urlTab === 'live') {
        setActiveTab('live');
      }
      if (urlTab === 'stock' || urlTab === 'stock_checker' || urlTab === 'checker') {
        setActiveTab('stock_checker');
      }
      if (urlBill) {
        setTargetHighlightBill(String(urlBill).trim());
      }
    } catch (e) { }
  }, []);

  const [isRefreshingPnl, setIsRefreshingPnl] = useState(false);
  const [isRefreshingMonthly, setIsRefreshingMonthly] = useState(false);

  const [localExpConfig, setLocalExpConfig] = useState(() => {
    try {
      const raw = localStorage.getItem('cobb_store_config');
      return raw ? JSON.parse(raw)?.operatingExpenses : null;
    } catch (e) {
      return null;
    }
  });

  const fetchPnl = async () => {
    setIsRefreshingPnl(true);
    try {
      const res = await axios.get(`${API_BASE}/api/financials/pnl?refresh=true&t=${Date.now()}`);
      if (!res?.data?.error && res?.data) {
        let merged = res.data;
        try {
          const raw = localStorage.getItem('cobb_store_config');
          if (raw) {
            const exp = JSON.parse(raw)?.operatingExpenses;
            if (exp) {
              merged = {
                ...merged,
                operatingExpenses: {
                  ...(merged.operatingExpenses || {}),
                  ...exp
                }
              };
            }
          }
        } catch (e) { }

        setPnlData(merged);
        setLocalCache('pnlData', merged);
      }
      return res.data;
    } catch (e) {
      console.error('[PNL] Refresh error:', e);
    } finally {
      setIsRefreshingPnl(false);
    }
  };

  // Listen for live store expenses and configuration updates from modal
  useEffect(() => {
    const handleConfigUpdate = (e) => {
      try {
        const raw = localStorage.getItem('cobb_store_config');
        const parsed = e?.detail || (raw ? JSON.parse(raw)?.operatingExpenses : null);
        if (parsed) {
          setLocalExpConfig(parsed);
          setPnlData(prev => ({
            ...(prev || {}),
            operatingExpenses: {
              ...(prev?.operatingExpenses || {}),
              ...parsed
            }
          }));
        }
      } catch (err) { }
      fetchPnl();
    };
    window.addEventListener('cobb_store_config_updated', handleConfigUpdate);
    return () => window.removeEventListener('cobb_store_config_updated', handleConfigUpdate);
  }, []);

  const fetchMonthlyProducts = async () => {
    setIsRefreshingMonthly(true);
    try {
      const res = await axios.get(`${API_BASE}/api/analytics/monthly-products`);
      if (!res?.data?.error && Array.isArray(res.data)) {
        setMonthlyProducts(res.data);
        setLocalCache('monthlyProducts', res.data);
      }
      return res.data;
    } catch (e) {
      console.error('[MONTHLY] Refresh error:', e);
    } finally {
      setIsRefreshingMonthly(false);
    }
  };

  const handleOpenBillFromNotification = (alertData) => {
    setActiveCheckoutAlert(null);
    if (alertData?.type === 'eod_summary') {
      handleGenerateEodReport();
      return;
    }
    const billNo = alertData?.billNumber || alertData?.billId;
    setActiveTab('live');
    if (billNo) {
      const cleanNo = String(billNo).replace(/^cancelled_/, '').trim();
      setTargetHighlightBill(cleanNo);
      const matched = (Array.isArray(liveBills) ? liveBills : []).find(b =>
        String(b.BillNumber || '').trim().toLowerCase() === cleanNo.toLowerCase() ||
        String(b.BillId || '').trim().toLowerCase() === cleanNo.toLowerCase()
      );
      if (matched) {
        toggleBillExpansion(matched.BillId);
      }
    }
  };

  const handleEnablePushNotifications = async () => {
    const storeId = (!activeStore || activeStore === 'ALL' || activeStore === 'STORE_01') ? (import.meta.env.VITE_DEFAULT_STORE_ID || 'STORE_NIGDHU_002') : activeStore;
    const res = await registerForPushNotifications(storeId, true);
    if (res.success) {
      setNotificationsEnabled(true);
      setShowNotificationPromptBanner(false);
    }
    return res;
  };

  const handleTestCheckoutNotification = async () => {
    const storeId = (!activeStore || activeStore === 'ALL' || activeStore === 'STORE_01') ? (import.meta.env.VITE_DEFAULT_STORE_ID || 'STORE_NIGDHU_002') : activeStore;
    const testAlert = await triggerTestCheckoutNotification(storeId);
    setActiveCheckoutAlert(testAlert);
    return testAlert;
  };

  const handleTriggerTestAlert = async (type) => {
    const storeId = (!activeStore || activeStore === 'ALL' || activeStore === 'STORE_01') ? (import.meta.env.VITE_DEFAULT_STORE_ID || 'STORE_NIGDHU_002') : activeStore;
    let testAlert;
    if (type === 'vip') {
      testAlert = await triggerTestBigTicketAlert(storeId);
    } else if (type === 'discount') {
      testAlert = await triggerTestHeavyDiscountAlert(storeId);
    } else if (type === 'cancelled') {
      testAlert = await triggerTestCancelledBillAlert(storeId);
    } else if (type === 'eod') {
      testAlert = await triggerTestEodSummaryAlert(storeId);
    } else if (type === 'online' || type === 'offline') {
      testAlert = await triggerTestSystemStatusAlert(type, storeId);
    } else {
      testAlert = await triggerTestCheckoutNotification(storeId);
    }
    setActiveCheckoutAlert(testAlert);
    return testAlert;
  };

  // Store POS System Hardware & Power Status
  const [systemStatus, setSystemStatus] = useState({
    status: 'online',
    isOnline: true,
    lastBootTimeFormatted: 'Recently',
    lastShutdownTimeFormatted: 'None',
    machineName: 'Store POS'
  });

  const handleTriggerSystemTest = async (type) => {
    const storeId = (!activeStore || activeStore === 'ALL' || activeStore === 'STORE_01') ? (import.meta.env.VITE_DEFAULT_STORE_ID || 'STORE_NIGDHU_002') : activeStore;
    const testAlert = await triggerTestSystemStatusAlert(type, storeId);
    setActiveCheckoutAlert(testAlert);
    return testAlert;
  };

  // System Watchdog: Listens to POS heartbeat and triggers alerts on power cuts / crash
  useEffect(() => {
    if (isSilentStandalone) return undefined;
    const storeId = (!activeStore || activeStore === 'ALL' || activeStore === 'STORE_01') ? (import.meta.env.VITE_DEFAULT_STORE_ID || 'STORE_NIGDHU_002') : activeStore;
    const unsubscribe = subscribeToSystemWatchdog(storeId, (statusData) => {
      setSystemStatus(statusData);
    }, (powerCutAlert) => {
      setActiveCheckoutAlert(powerCutAlert);
    });

    return () => {
      if (typeof unsubscribe === 'function') unsubscribe();
    };
  }, [activeStore, isSilentStandalone]);

  // Real-time Firestore checkout listener for instant in-app alerts and chimes
  useEffect(() => {
    if (isSilentStandalone) return undefined;
    const storeId = (!activeStore || activeStore === 'ALL' || activeStore === 'STORE_01') ? (import.meta.env.VITE_DEFAULT_STORE_ID || 'STORE_NIGDHU_002') : activeStore;
    const unsubscribe = subscribeToCheckoutNotifications(storeId, (alertData, isDirectSystemClick) => {
      if (isDirectSystemClick) {
        handleOpenBillFromNotification(alertData);
      } else {
        setActiveCheckoutAlert(alertData);
      }
    });

    return () => {
      if (typeof unsubscribe === 'function') unsubscribe();
    };
  }, [activeStore, isSilentStandalone]);

  // Auto-expand bill when targetHighlightBill matches loaded liveBills
  useEffect(() => {
    if (!targetHighlightBill || !Array.isArray(liveBills) || liveBills.length === 0) return;
    const target = String(targetHighlightBill).trim().toLowerCase();
    const matched = liveBills.find(b =>
      String(b.BillNumber || '').trim().toLowerCase() === target ||
      String(b.BillId || '').trim().toLowerCase() === target
    );
    if (matched) {
      if (expandedBillId !== matched.BillId) {
        toggleBillExpansion(matched.BillId);
      }
    }
  }, [targetHighlightBill, liveBills]);

  const DAILY_TARGET = Number(
    localExpConfig?.dailyTargetSales ??
    pnlData?.operatingExpenses?.dailyTargetSales ??
    50000
  );

  const processedBills = useRef(new Set());
  const initialLoadRef = useRef(true);

  // Automated Checkout WhatsApp Trigger
  useEffect(() => {
    if (!liveBills || liveBills.length === 0) return;

    if (initialLoadRef.current) {
      liveBills.forEach(b => processedBills.current.add(b.VOUCHER_NO));
      initialLoadRef.current = false;
      return;
    }

    liveBills.forEach(bill => {
      if (bill.VOUCHER_NO && !processedBills.current.has(bill.VOUCHER_NO)) {
        processedBills.current.add(bill.VOUCHER_NO);
        if (bill.MOBILE1 && bill.MOBILE1.length >= 10) {
          const custName = bill.CUSTOMER_FNAME || bill.CustomerName || 'Valued Customer';
          const mobile = bill.MOBILE1;
          const storeObj = dynamicStores?.find(s => s.id === activeStore);
          const storeNameStr = storeObj?.name || (activeStore === 'DEMO_STORE_001' ? 'Cobb Pundri' : 'Cobb Nigdhu');
          const message = `🛍️ *${storeNameStr.toUpperCase()} — DIGITAL RECEIPT*\n━━━━━━━━━━━━━━━━━━━━━━━━\n👤 *Customer:* *${custName}* (📱 *${mobile}*)\n━━━━━━━━━━━━━━━━━━━━━━━━\n\nDear *${custName}*,\nThank you for shopping at *${storeNameStr}*! We hope you loved our collection and had a wonderful experience with us. ✨\n\nWarm Regards,\n*${storeNameStr} Team*\n${storeNameStr}`;
          import('./utils/firebase.js').then(({ queueWhatsAppMessage }) => {
            if (queueWhatsAppMessage) queueWhatsAppMessage(bill.MOBILE1, message);
          }).catch(console.error);
        }
      }
    });
  }, [liveBills]);

  // Desktop Automation: Listen to WhatsApp Queue
  useEffect(() => {
    const isDesktop = navigator.userAgent.toLowerCase().includes('electron') || (window.process && window.process.type);
    if (!isDesktop) return;

    import('./utils/firebase.js').then(({ db, hasConfig }) => {
      if (!hasConfig || !db) return;
      import('firebase/firestore').then(({ collection, query, where, onSnapshot, doc, updateDoc }) => {
        const q = query(collection(db, 'whatsapp_queue'), where('status', '==', 'pending'));

        const unsubscribe = onSnapshot(q, (snapshot) => {
          snapshot.docChanges().forEach((change) => {
            if (change.type === 'added') {
              const data = change.doc.data();
              const docId = change.doc.id;

              axios.post(`${API_BASE}/api/whatsapp/send`, {
                phone: data.phone,
                message: data.message
              }).then(() => {
                updateDoc(doc(db, 'whatsapp_queue', docId), { status: 'sent' });
              }).catch(err => {
                console.error('Failed to dispatch queue message:', err);
                updateDoc(doc(db, 'whatsapp_queue', docId), { status: 'failed', error: err.message });
              });
            }
          });
        });
      });
    }).catch(console.error);
  }, []);

  // Real-time Cloud Sync for VIP profiles on remote/phone sessions
  useEffect(() => {
    if (isElectron || !db) return;
    let unsubscribe;
    import('firebase/firestore').then(({ doc, onSnapshot }) => {
      const targetStore = getActiveStoreId();
      const vipDocRef = doc(db, 'stores', targetStore, 'data', 'customers_vip');
      unsubscribe = onSnapshot(vipDocRef, (snap) => {
        if (snap.exists()) {
          const data = snap.data();
          const items = Array.isArray(data.items) ? data.items : (Array.isArray(data) ? data : null);
          if (items && items.length > 0) {
            setVips(items);
            setLocalCache('vips', items);
          }
        }
      }, (err) => console.warn('[VIP Sync] Real-time onSnapshot notice:', err.message));
    }).catch(console.error);

    return () => {
      if (unsubscribe) unsubscribe();
    };
  }, []);

  // Real-time Phone Link Firestore Sync for live sales overview and bills
  useEffect(() => {
    if (isLocalEnvironment || isSilentStandalone || !db) return undefined;
    const targetStore = getActiveStoreId();
    const unsubOverview = onSnapshot(
      doc(db, 'stores', targetStore, 'data', 'sales_overview'),
      (snap) => {
        if (!snap.exists()) return;
        const ovData = snap.data();
        if (ovData && !ovData.error && ovData.today) {
          setOverviewStats(ovData);
          setLocalCache('overviewStats', ovData);
        }
      },
      (err) => console.warn('[Phone Link Sync] Overview notice:', err.message)
    );
    const unsubLiveBills = onSnapshot(
      doc(db, 'stores', targetStore, 'data', 'sales_live'),
      (snap) => {
        if (!snap.exists()) return;
        const lData = snap.data();
        const bills = Array.isArray(lData) ? lData : (Array.isArray(lData?.items) ? lData.items : null);
        if (bills) {
          setLiveBills(bills);
        }
      },
      (err) => console.warn('[Phone Link Sync] Live bills notice:', err.message)
    );

    return () => {
      unsubOverview();
      unsubLiveBills();
    };
  }, [activeStore, isSilentStandalone]);

  // Core dashboard metrics needed on mount for alerts and command center
  // Staggered fetching to prevent flooding the SQL connection pool
  useEffect(() => {
    // Priority 1: The absolute fastest queries first — fire immediately
    axios.get(`${API_BASE}/api/sales/overview`).then(res => {
      if (res.data && !res?.data?.error) {
        console.log('[RENDERER] Overview Stats loaded:', res.data);
        setOverviewStats(res.data);
        setLocalCache('overviewStats', res.data);
      }
    }).catch(err => console.error('[RENDERER] Overview fetch failed:', err));

    axios.get(`${API_BASE}/api/sales/live`).then(res => {
      if (res.data && !res?.data?.error) {
        const bills = Array.isArray(res.data) ? res.data : [];
        console.log(`[RENDERER] Live Bills loaded: ${bills.length} bills`);
        setLiveBills(bills);
        const itemsCache = {};
        bills.forEach(bill => {
          if (bill.Items && bill.Items.length > 0) {
            itemsCache[bill.BillId] = bill.Items;
          }
        });
        if (Object.keys(itemsCache).length > 0) {
          setBillItemsCache(prev => ({ ...prev, ...itemsCache }));
        }
      }
    }).catch(err => console.error('[RENDERER] Live bills fetch failed:', err));

    axios.get(`${API_BASE}/api/analytics/hourly`).then(res => {
      if (!res?.data?.error) {
        setHourlySales(res.data);
        setLocalCache('hourlySales', res.data);
      }
    }).catch(console.error);

    // Priority 2: Staggered at 300ms
    setTimeout(() => {
      axios.get(`${API_BASE}/api/sales/daily-month`).then(res => {
        if (!res?.data?.error) {
          setDailySales(res.data);
          setLocalCache('dailySales', res.data);
        }
      }).catch(console.error);
      axios.get(`${API_BASE}/api/reconciliation/latest`).then(res => { if (!res?.data?.error) setReconData(res.data); }).catch(console.error);
      axios.get(`${API_BASE}/api/financials/pnl`).then(res => {
        if (!res?.data?.error && res?.data) {
          setPnlData(res.data);
          setLocalCache('pnlData', res.data);
        }
      }).catch(console.error);
      axios.get(`${API_BASE}/api/analytics/monthly-products`).then(res => {
        if (!res?.data?.error && Array.isArray(res.data)) {
          setMonthlyProducts(res.data);
          setLocalCache('monthlyProducts', res.data);
        }
      }).catch(console.error);

      // Fetch P&L telemetry & operating expense benchmarks for executive dashboard
      fetchPnl();
    }, 300);
  }, [activeStore]);

  // Lazy load data on-demand strictly when its tab becomes active
  useEffect(() => {
    if (['inventory', 'deadstock'].includes(activeTab) && (!deadStock || deadStock.length === 0)) {
      subscribeToData('dead-stock', `${API_BASE}/api/inventory/dead-stock`, setDeadStock);
    }
    if (['inventory', 'deadstock'].includes(activeTab) && (!inventory || inventory.length === 0)) {
      axios.get(`${API_BASE}/api/inventory`).then(res => {
        if (!res?.data?.error && Array.isArray(res.data) && res.data.length > 0) {
          setInventory(res.data);
          setLocalCache('inventory', res.data);
        }
      }).catch(console.error);
    }
    if (activeTab === 'monthly') {
      axios.get(`${API_BASE}/api/analytics/monthly-products`).then(res => {
        if (!res?.data?.error && Array.isArray(res.data)) {
          setMonthlyProducts(res.data);
          setLocalCache('monthlyProducts', res.data);
        }
      }).catch(console.error);
    }
    if (activeTab === 'gst') {
      if (!gstSummary?.history || gstSummary.history.length === 0 || !gstSummary.lastFetched) {
        setGstSummary(prev => ({ ...(prev || {}), fetching: true }));
        axios.get(`${API_BASE}/api/financials/gst-summary`).then(res => {
          if (!res?.data?.error && res?.data) {
            const payload = { ...res.data, lastFetched: Date.now(), fetching: false };
            setGstSummary(payload);
            setLocalCache('gstSummary', payload);
          } else {
            setGstSummary(prev => ({ ...(prev || {}), fetching: false }));
          }
        }).catch(err => {
          console.error("GST Fetch error:", err);
          setGstSummary(prev => ({ ...(prev || {}), fetching: false }));
        });
      }
    }
    if (activeTab === 'sizematrix' && (!sizeMatrix || sizeMatrix.length === 0)) {
      axios.get(`${API_BASE}/api/inventory/size-matrix`).then(res => {
        if (!res?.data?.error) {
          setSizeMatrix(res.data);
          setLocalCache('sizeMatrix', res.data);
        }
      }).catch(console.error);
    }
    if (activeTab === 'topmovers' && (!topMoversData || !topMoversData.topArticles || topMoversData.topArticles.length === 0)) {
      axios.get(`${API_BASE}/api/analytics/top-movers`).then(res => {
        if (!res?.data?.error && res.data?.topArticles) {
          setTopMoversData(res.data);
          setLocalCache('topMoversData', res.data);
        }
      }).catch(console.error);
    }
    if (activeTab === 'returns' && !returnsData) {
      axios.get(`${API_BASE}/api/sales/returns`).then(res => {
        if (res.data && typeof res.data === 'object' && !res?.data?.error && res.data.today) {
          setReturnsData(res.data);
          setLocalCache('returnsData', res.data);
        }
      }).catch(console.error);
    }
    if (activeTab === 'broadcast' && (!broadcastGroup || broadcastGroup.length === 0)) {
      axios.get(`${API_BASE}/api/broadcast/group`).then(res => {
        if (!res?.data?.error && res.data?.contacts) {
          setBroadcastGroup(res.data.contacts);
          setBroadcastGroupCount(res.data.totalCount || 0);
          setLocalCache('broadcastGroup', res.data.contacts);
        }
      }).catch(console.error);
    }
    if (activeTab === 'pnl') {
      axios.get(`${API_BASE}/api/financials/pnl`).then(res => {
        if (!res?.data?.error && res?.data) {
          setPnlData(res.data);
          setLocalCache('pnlData', res.data);
        }
      }).catch(console.error);
    }
    if (activeTab === 'wardrobe' && (!wardrobeProfiles || wardrobeProfiles.length === 0)) {
      axios.get(`${API_BASE}/api/analytics/wardrobe-profiles`).then(res => {
        if (!res?.data?.error) {
          setWardrobeProfiles(res.data);
          setLocalCache('wardrobeProfiles', res.data);
        }
      }).catch(console.error);
    }
    if (['vip', 'dormant', 'customerinsights'].includes(activeTab)) {
      // Stale-While-Revalidate: display cache immediately, but always fetch latest data in background
      axios.get(`${API_BASE}/api/customers/vip`).then(res => {
        if (!res?.data?.error && Array.isArray(res.data) && res.data.length > 0) {
          setVips(res.data);
          setLocalCache('vips', res.data);
        }
      }).catch(console.error);

      axios.get(`${API_BASE}/api/customers/dormant`).then(res => {
        if (!res?.data?.error && Array.isArray(res.data) && res.data.length > 0) {
          setDormant(res.data);
          setLocalCache('dormant', res.data);
        }
      }).catch(console.error);
    }
  }, [activeTab]);

  // Hardware Barcode Scanner Listener (HID Emulation)
  const barcodeBufferRef = useRef('');
  const lastKeyTimeRef = useRef(0);

  // Global Customer Search Debouncer
  useEffect(() => {
    if ((activeTab !== 'vip' && activeTab !== 'dormant') || !searchQuery.trim()) {
      setGlobalCustomers([]);
      return;
    }
    const delayDebounceFn = setTimeout(async () => {
      setIsSearchingCustomers(true);
      try {
        const res = await axios.get(`${API_BASE}/api/customers/search?q=${encodeURIComponent(searchQuery.trim())}`);
        setGlobalCustomers(res.data);
      } catch (err) {
        console.error('Customer search error:', err);
      } finally {
        setIsSearchingCustomers(false);
      }
    }, 500);

    return () => clearTimeout(delayDebounceFn);
  }, [searchQuery, activeTab]);

  // Global POS Force Sync Trigger
  const forceSyncOverviewAndBills = async () => {
    try {
      // 1. Proactively trigger Cloud Sync Agent (instant bidirectional sync)
      if (isLocalEnvironment || isElectron) {
        await axios.post(`${API_BASE}/api/sync/trigger`, { source: 'desktop_dashboard' }, { timeout: 2500 }).catch(() => {});
      } else {
        // On Phone Link, write trigger to Firestore doc so Counter PC sync agent executes immediately
        try {
          const { db } = await import('./utils/firebase.js');
          if (db) {
            const { doc, setDoc } = await import('firebase/firestore');
            const targetStore = getActiveStoreId();
            await setDoc(doc(db, 'stores', targetStore, 'data', 'sync_trigger'), {
              triggeredAt: new Date().toISOString(),
              source: 'phone_link_force_sync'
            }, { merge: true }).catch(() => {});
            // Give Counter PC cloud_sync.js a brief window to push fresh SQL metrics
            await new Promise((r) => setTimeout(r, 2500));
          }
        } catch (trigErr) {}
      }

      // 2. Fetch fresh core dashboard metrics (bypassing server cache)
      let localSqlLoaded = false;
      if (API_BASE) {
        const [overviewRes, liveRes, dailyRes, hourlyRes] = await Promise.allSettled([
          axios.get(`${API_BASE}/api/sales/overview?refresh=true&t=${Date.now()}`, { timeout: 6000 }),
          axios.get(`${API_BASE}/api/sales/live?refresh=true&t=${Date.now()}`, { timeout: 6000 }),
          axios.get(`${API_BASE}/api/sales/daily-month?refresh=true&t=${Date.now()}`, { timeout: 6000 }),
          axios.get(`${API_BASE}/api/analytics/hourly?refresh=true&t=${Date.now()}`, { timeout: 6000 })
        ]);
        if (overviewRes.status === 'fulfilled' && overviewRes.value?.data && !overviewRes.value.data.error) {
          localSqlLoaded = true;
          setOverviewStats(overviewRes.value.data);
          setLocalCache('overviewStats', overviewRes.value.data);
        }
        if (liveRes.status === 'fulfilled' && liveRes.value?.data && !liveRes.value.data.error) {
          const bills = Array.isArray(liveRes.value.data) ? liveRes.value.data : [];
          setLiveBills(bills);
        }
        if (dailyRes.status === 'fulfilled' && dailyRes.value?.data && !dailyRes.value.data.error) {
          const raw = dailyRes.value.data;
          const dailyData = Array.isArray(raw) ? raw : (Array.isArray(raw?.items) ? raw.items : null);
          if (dailyData && dailyData.length > 0) {
            localSqlLoaded = true;
            setDailySales(dailyData);
            setLocalCache('dailySales', dailyData);
          }
        }
        if (hourlyRes.status === 'fulfilled' && hourlyRes.value?.data && !hourlyRes.value.data.error) {
          const hData = Array.isArray(hourlyRes.value.data) ? hourlyRes.value.data : (hourlyRes.value.data?.hours || []);
          if (typeof setHourlySales === 'function') setHourlySales(hData);
        }
      }

      // 3. Firestore Cloud sync fallback ONLY when local SQL API was not loaded (Phone Link / offline)
      if (!localSqlLoaded) {
        try {
          const { db } = await import('./utils/firebase.js');
          if (db) {
            const { doc, getDoc } = await import('firebase/firestore');
            const targetStore = getActiveStoreId();

            // Overview fallback
            const ovSnap = await getDoc(doc(db, 'stores', targetStore, 'data', 'sales_overview'));
            if (ovSnap.exists()) {
              const ovData = ovSnap.data();
              if (ovData && !ovData.error && ovData.today) {
                setOverviewStats(ovData);
                setLocalCache('overviewStats', ovData);
              }
            }

            // Live bills fallback
            const liveSnap = await getDoc(doc(db, 'stores', targetStore, 'data', 'sales_live'));
            if (liveSnap.exists()) {
              const lData = liveSnap.data();
              const bills = Array.isArray(lData) ? lData : (Array.isArray(lData?.items) ? lData.items : []);
              if (bills.length > 0) setLiveBills(bills);
            }

            // Daily calendar fallback
            let snap = await getDoc(doc(db, 'stores', targetStore, 'data', 'sales_daily-month'));
            if (!snap.exists()) {
              snap = await getDoc(doc(db, 'stores', targetStore, 'data', 'sales_daily_month'));
            }
            if (snap.exists()) {
              const data = snap.data();
              const items = Array.isArray(data.items) ? data.items : (Array.isArray(data) ? data : null);
              if (items && items.length > 0) {
                setDailySales(items);
                setLocalCache('dailySales', items);
              }
            }
          }
        } catch (cloudErr) {
          console.warn('[SYNC] Cloud sync fallback notice:', cloudErr.message);
        }
      }

      setToasts(prev => [
        ...prev,
        { id: Date.now(), title: 'CLOUD SYNC COMPLETE 🔄', message: 'Sales, live invoices, daily calendar & MTD synced successfully!' }
      ]);
    } catch (e) {
      console.error('[SYNC] Force sync error:', e);
    }
  };

  useEffect(() => {
    const handleForceSync = () => forceSyncOverviewAndBills();
    const handleOpenEod = () => handleGenerateEodReport();
    const handleOpenAlteration = () => setActiveTab('alterations');
    const handleOpenKhata = () => setActiveTab('pocket_khata');
    const handleOpenDenomination = () => setActiveTab('denomination');
    const handleOpenRecon = () => setShowReconModal(true);
    const handleOpenGunScanner = () => setShowGunScannerModal(true);
    const handleCloseGunScanner = () => setShowGunScannerModal(false);
    const handleToggleGunScanner = () => setShowGunScannerModal(prev => !prev);

    window.addEventListener('cobb_force_sync', handleForceSync);
    const handleOpenOwnerHub = () => setActiveTab('owner_hub');
    window.addEventListener('cobb_open_owner_hub', handleOpenOwnerHub);
    window.addEventListener('cobb_open_eod', handleOpenEod);
    window.addEventListener('cobb_open_alteration', handleOpenAlteration);
    window.addEventListener('cobb_open_khata', handleOpenKhata);
    window.addEventListener('cobb_open_denomination', handleOpenDenomination);
    window.addEventListener('cobb_open_recon', handleOpenRecon);
    window.addEventListener('cobb_open_gun_scanner', handleOpenGunScanner);
    window.addEventListener('cobb_close_gun_scanner', handleCloseGunScanner);
    window.addEventListener('cobb_toggle_gun_scanner', handleToggleGunScanner);

    return () => {
      window.removeEventListener('cobb_force_sync', handleForceSync);
      window.removeEventListener('cobb_open_owner_hub', handleOpenOwnerHub);
      window.removeEventListener('cobb_open_eod', handleOpenEod);
      window.removeEventListener('cobb_open_alteration', handleOpenAlteration);
      window.removeEventListener('cobb_open_khata', handleOpenKhata);
      window.removeEventListener('cobb_open_denomination', handleOpenDenomination);
      window.removeEventListener('cobb_open_recon', handleOpenRecon);
      window.removeEventListener('cobb_open_gun_scanner', handleOpenGunScanner);
      window.removeEventListener('cobb_close_gun_scanner', handleCloseGunScanner);
      window.removeEventListener('cobb_toggle_gun_scanner', handleToggleGunScanner);
    };
  }, [API_BASE]);

  useEffect(() => {
    const handleKeyDown = (e) => {
      // 1. Function-key Counter Speed Shortcuts (F2 Bills, F3 Scanner, F4 Pending Tags, F6 IBT, F8 Sync, F9 Hub)
      if (!e.shiftKey && !e.ctrlKey && !e.altKey) {
        if (e.key === 'F2' || e.code === 'F2') {
          e.preventDefault();
          setActiveTab('live');
          return;
        }
        if (e.key === 'F3' || e.code === 'F3') {
          e.preventDefault();
          setShowGunScannerModal(prev => !prev);
          return;
        }
        if (e.key === 'F4' || e.code === 'F4') {
          e.preventDefault();
          setActiveTab('pending_tags');
          return;
        }
        if (e.key === 'F6' || e.code === 'F6') {
          e.preventDefault();
          setActiveTab('ibt');
          return;
        }
        if (e.key === 'F8' || e.code === 'F8') {
          e.preventDefault();
          forceSyncOverviewAndBills();
          return;
        }
        if (e.key === 'F9' || e.code === 'F9') {
          e.preventDefault();
          setActiveTab('owner_hub');
          return;
        }
        if (e.key === 'Escape') {
          setShowGunScannerModal(false);
          setShowReconModal(false);
        }
      }

      // 3. Ctrl+S / Cmd+S: Gun Barcode Scanner (Focus or Open Modal)
      if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'S')) {
        e.preventDefault();
        setShowGunScannerModal(true);
        window.dispatchEvent(new CustomEvent('cobb_focus_scanner'));
        return;
      }

      // 3. Ctrl+Shift+R / Cmd+Shift+R: Force Cloud & POS Sync
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'r' || e.key === 'R')) {
        e.preventDefault();
        forceSyncOverviewAndBills();
        return;
      }

      const activeTag = document.activeElement ? document.activeElement.tagName.toLowerCase() : '';
      if (activeTag === 'input' || activeTag === 'textarea' || activeTag === 'select') {
        return;
      }

      const currentTime = Date.now();
      const timeDiff = currentTime - lastKeyTimeRef.current;
      lastKeyTimeRef.current = currentTime;

      if (e.key === 'Enter') {
        if (barcodeBufferRef.current.length >= 3) {
          const scannedCode = barcodeBufferRef.current.trim();
          setSearchQuery(scannedCode);
          if (/^[6-9]\d{9}$/.test(scannedCode)) {
            setActiveTab('vip');
          } else {
            setActiveTab('inventory');
          }

          setToasts(prev => [
            ...prev,
            { id: Date.now(), title: 'BARCODE SCANNED 📷', message: `Scanned Tag: ${scannedCode}` }
          ]);
        }
        barcodeBufferRef.current = '';
      } else if (e.key.length === 1) {
        if (timeDiff > 100) {
          barcodeBufferRef.current = '';
        }
        barcodeBufferRef.current += e.key;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeTab, API_BASE]);

  const toggleBillExpansion = async (billId) => {
    if (expandedBillId === billId) {
      setExpandedBillId(null);
      return;
    }
    setExpandedBillId(billId);
    if (!billItemsCache[billId]) {
      // Check if the bill has inline Items from the enriched /api/sales/live response
      const bill = liveBills.find(b => b.BillId === billId);
      if (bill && bill.Items && bill.Items.length > 0) {
        setBillItemsCache(prev => ({ ...prev, [billId]: bill.Items }));
        return;
      }
      // Fallback: fetch from dedicated endpoint (desktop/local only)
      setLoadingBillItems(true);
      try {
        const res = await axios.get(`${API_BASE}/api/sales/bill/${billId}/items`);
        if (Array.isArray(res.data)) {
          setBillItemsCache(prev => ({ ...prev, [billId]: res.data }));
        }
      } catch (err) {
        console.error("Failed to fetch bill items:", err);
      } finally {
        setLoadingBillItems(false);
      }
    }
  };

  useEffect(() => {
    const fetchAutomationStatus = () => {
      // 1. Fetch backend automation status
      axios.get(`${API_BASE}/api/automation/status`)
        .then(res => {
          setIsListenerRunning(res.data.isRunning);
          setListenerLogs(res.data.logs);
          if (res.data?.dispatches) {
            setAutomationDispatches(res.data.dispatches);
          }
        })
        .catch(console.error);


      // 2. Fetch WhatsApp gateway status
      axios.get(`${API_BASE}/api/gateway/status`)
        .then(res => {
          setIsGatewayRunning(res.data.isRunning);
          setIsGatewayReady(res.data.isReady);
          setGatewayQr(res.data.qrCodeUrl);
          setGatewayLogs(res.data.logs);
        })
        .catch(console.error);

      // 3. Fetch broadcast status
      axios.get(`${API_BASE}/api/broadcast/status`)
        .then(res => { if (!res?.data?.error) setBroadcastStatus(res.data); })
        .catch(console.error);

      // Removed heavy polling of dashboard metrics (now relies on mount fetch and manual refresh)
      // Only polling live sales for the Live POS Checkout Alerts
      axios.get(`${API_BASE}/api/sales/live`)
        .then(res => {
          const oldBills = prevLiveBillsRef.current;
          const newBills = res.data;

          if (oldBills.length > 0 && newBills.length > 0) {
            const oldBillNumbers = new Set(oldBills.map(b => b.BillNumber.trim()));
            const hasNewBill = newBills.some(bill => !oldBillNumbers.has(bill.BillNumber.trim()));
            if (hasNewBill && isLocalEnvironment) {
              axios.get(`${API_BASE}/api/sales/overview?t=${Date.now()}`, { timeout: 6000 })
                .then(ovRes => {
                  if (ovRes?.data && !ovRes.data.error && typeof setOverviewStats === 'function') {
                    setOverviewStats(ovRes.data);
                  }
                })
                .catch(() => {});
              if (typeof window !== 'undefined') {
                window.dispatchEvent(new CustomEvent('cobb_new_checkout'));
              }
            }
          }

          prevLiveBillsRef.current = newBills;
          setLiveBills(newBills);

          const itemsCache = {};
          (Array.isArray(newBills) ? newBills : []).forEach(bill => {
            if (bill.Items && bill.Items.length > 0) {
              itemsCache[bill.BillId] = bill.Items;
            }
          });
          if (Object.keys(itemsCache).length > 0) {
            setBillItemsCache(prev => ({ ...prev, ...itemsCache }));
          }
        })
        .catch(console.error);
    };

    // Auto-start Automation Engine & WhatsApp Gateway if stopped (Local POS server only)
    const autoStartServicesOnLoad = async () => {
      if (!isLocalEnvironment) return; // Do not attempt to trigger local background daemons from remote phone browser
      try {
        const autoRes = await axios.get(`${API_BASE}/api/automation/status`);
        if (!autoRes.data.isRunning) {
          console.log("Auto-starting Automation Listener Engine on frontend mount...");
          await axios.post(`${API_BASE}/api/automation/start`);
        }
        const gwRes = await axios.get(`${API_BASE}/api/gateway/status`);
        if (!gwRes.data.isRunning) {
          console.log("Auto-starting WhatsApp Gateway on frontend mount...");
          await axios.post(`${API_BASE}/api/gateway/start`);
        }
      } catch (err) {
        console.error("Auto-start services error:", err);
      }
    };

    autoStartServicesOnLoad();
    fetchAutomationStatus();

    // Smart, lightweight polling:
    // On remote phones (Firebase link), Firestore onSnapshot pushes checkout, sales & watchdog events in real-time.
    // We poll every 30s as a fallback and pause completely when the user minimizes or locks their phone screen.
    const pollIntervalTime = isLocalEnvironment ? 10000 : 30000;
    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return; // Save mobile battery and data
      fetchAutomationStatus();
    }, pollIntervalTime);
    return () => clearInterval(interval);
  }, []);

  // Fast-poll WhatsApp QR/status every 2s while user is on the Automation Engine tab waiting to scan
  useEffect(() => {
    if (!isLocalEnvironment || activeTab !== 'automation' || isGatewayReady) return;
    const fastInterval = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      axios.get(`${API_BASE}/api/gateway/status`)
        .then(res => {
          setIsGatewayRunning(res.data.isRunning);
          setIsGatewayReady(res.data.isReady);
          setGatewayQr(res.data.qrCodeUrl);
          setGatewayLogs(res.data.logs);
        })
        .catch(() => {});
    }, 2000);
    return () => clearInterval(fastInterval);
  }, [isLocalEnvironment, activeTab, isGatewayReady, API_BASE]);



  const toggleListener = async () => {
    if (isTogglingListener) return;
    setIsTogglingListener(true);
    try {
      const endpoint = isListenerRunning ? 'stop' : 'start';
      await axios.post(`${API_BASE}/api/automation/${endpoint}`);
      const res = await axios.get(`${API_BASE}/api/automation/status`);
      setIsListenerRunning(res.data.isRunning);
      setListenerLogs(res.data.logs || []);
    } catch (err) {
      console.error("Toggle Listener error:", err);
      alert(`Listener operation failed: ${err.response?.data?.error || err.message}`);
    } finally {
      setIsTogglingListener(false);
    }
  };

  const toggleGateway = async () => {
    if (isTogglingGateway) return;
    setIsTogglingGateway(true);
    try {
      const endpoint = isGatewayRunning ? 'stop' : 'start';
      await axios.post(`${API_BASE}/api/gateway/${endpoint}`);
      const res = await axios.get(`${API_BASE}/api/gateway/status`);
      setIsGatewayRunning(res.data.isRunning);
      setIsGatewayReady(res.data.isReady);
      setGatewayQr(res.data.qrCodeUrl);
      setGatewayLogs(res.data.logs || []);
    } catch (err) {
      console.error("Toggle Gateway error:", err);
      alert(`Gateway operation failed: ${err.response?.data?.error || err.message}`);
    } finally {
      setIsTogglingGateway(false);
    }
  };

  const resetGateway = async () => {
    if (!confirm("⚠️ Are you sure you want to reset the WhatsApp session?\n\nThis will clear cached locks, wipe corrupted data, and generate a fresh QR code if re-pairing is needed.")) return;
    setIsTogglingGateway(true);
    try {
      await axios.post(`${API_BASE}/api/gateway/reset`);
      const res = await axios.get(`${API_BASE}/api/gateway/status`);
      setIsGatewayRunning(res.data.isRunning);
      setIsGatewayReady(res.data.isReady);
      setGatewayQr(res.data.qrCodeUrl);
      setGatewayLogs(res.data.logs || []);
      alert("✅ WhatsApp Gateway has been reset. Please check the dashboard for the fresh status/QR.");
    } catch (err) {
      console.error("Reset Gateway error:", err);
      alert(`Gateway reset failed: ${err.response?.data?.error || err.message}`);
    } finally {
      setIsTogglingGateway(false);
    }
  };

  const handleSendTestWhatsApp = async () => {
    if (!testPhone) return alert("Please enter a target 10-digit mobile number.");
    setIsSendingTestWa(true);
    try {
      await axios.post(`${API_BASE}/api/whatsapp/send`, {
        phone: testPhone,
        message: testMsg || 'Hello! 👋 This is a live test message sent from your Store Automation Engine via local WhatsApp Gateway.'
      });
      alert(`✅ WhatsApp message sent successfully to ${testPhone}!`);
      setTestMsg('');
    } catch (err) {
      alert(`Failed to send WhatsApp message: ${err.response?.data?.error || err.message}`);
    } finally {
      setIsSendingTestWa(false);
    }
  };

  const handleSyncBroadcastGroup = async () => {
    setIsSyncingGroup(true);
    try {
      const res = await axios.post(`${API_BASE}/api/broadcast/sync`);
      alert(`✅ ${res.data.message}`);
      const groupRes = await axios.get(`${API_BASE}/api/broadcast/group`);
      setBroadcastGroup(groupRes.data.contacts || []);
      setBroadcastGroupCount(groupRes.data.totalCount || 0);
    } catch (err) {
      alert(`Sync failed: ${err.response?.data?.error || err.message}`);
    } finally {
      setIsSyncingGroup(false);
    }
  };

  const handleStartBroadcast = async (customConfig = {}) => {
    if (!broadcastMsg.trim()) return alert("Please enter a broadcast offer message.");
    if (!isGatewayReady && !isGatewayRunning) {
      if (!confirm("WhatsApp Gateway seems offline. Proceeding will fail unless Gateway is started. Continue anyway?")) return;
    }
    if (!confirm(`🛡️ Launch Anti-Ban WhatsApp Broadcast to ${broadcastGroupCount} customers?\n\n• Human-pacing delays (20-38s)\n• Batch limit (20 per batch) with 3-min cool-downs\n• Unsubscribe footer to prevent spam reports.`)) return;

    setIsStartingBroadcast(true);
    try {
      const res = await axios.post(`${API_BASE}/api/broadcast/start`, {
        message: broadcastMsg,
        safetyMode: customConfig.safetyMode || 'ultra',
        batchSize: customConfig.batchSize || 20,
        cooldownSeconds: customConfig.cooldownSeconds || 180,
        includeOptOut: customConfig.includeOptOut !== false
      });
      alert(`✅ ${res.data.message}`);
    } catch (err) {
      alert(`Broadcast failed to start: ${err.response?.data?.error || err.message}`);
    } finally {
      setIsStartingBroadcast(false);
    }
  };

  const handleStopBroadcast = async () => {
    try {
      await axios.post(`${API_BASE}/api/broadcast/stop`);
      alert("⏹️ Broadcast stop request sent.");
    } catch (err) {
      alert(`Failed to stop broadcast: ${err.message}`);
    }
  };

  const handleExportGroupCsv = () => {
    if (broadcastGroup.length === 0) return alert("Group is empty.");
    let csv = "Phone Number,Customer Name,Total Invoices,Total Spent (INR),Last Billed Date\n";
    broadcastGroup.forEach(c => {
      csv += `"${c.phone}","${c.customerName || 'Valued Customer'}","${c.totalBills || 1}","${c.totalSpent || 0}","${c.lastBilledAt || ''}"\n`;
    });
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cobb_billed_customer_group_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
  };

  const openCustomerCard = (customer) => {
    setSelectedCustomer(customer);
    setLoadingHistory(true);
    setGeneratedMsg('');
    setCustomerPersona('');

    const cleanPhone = (customer.Phone || '').replace(/[^0-9]/g, '');

    // Pre-seed Persona from wardrobeProfiles if already classified
    const matchedProfile = Array.isArray(wardrobeProfiles)
      ? wardrobeProfiles.find(w => (w.Phone || '').replace(/[^0-9]/g, '') === cleanPhone)
      : null;
    if (matchedProfile?.Persona) {
      setCustomerPersona(matchedProfile.Persona);
    }

    axios.get(`${API_BASE}/api/customers/${cleanPhone}/history`)
      .then(res => {
        const histData = Array.isArray(res.data) ? res.data : [];
        setCustomerHistory(histData);
        if (histData.length > 0) {
          setLoadingPersona(true);
          const recentItems = histData.slice(0, 5).map(i => i.ArticleName).join(", ");
          axios.post(`${API_BASE}/api/ai/persona`, { purchases: recentItems })
            .then(pRes => {
              if (pRes?.data?.persona) setCustomerPersona(pRes.data.persona);
            })
            .catch(() => {
              // Local fallback classifier if AI post is unreachable (e.g. on remote phone link)
              const p = recentItems.toLowerCase();
              let fallback = matchedProfile?.Persona || "Essentials Buyer";
              if (p.includes('suit') || p.includes('formal') || p.includes('blazer') || p.includes('trouser') || p.includes('shirt')) {
                fallback = "Corporate Professional";
              } else if (p.includes('jean') || p.includes('denim')) {
                fallback = "Denim Enthusiast";
              } else if (p.includes('cargo') || p.includes('tshirt') || p.includes('t-shirt') || p.includes('shorts') || p.includes('lower')) {
                fallback = "Weekend Casual";
              } else if (p.includes('shacket') || p.includes('jacket') || p.includes('oversized') || p.includes('hoodie')) {
                fallback = "Trendsetter";
              }
              setCustomerPersona(fallback);
            })
            .finally(() => setLoadingPersona(false));
        }
      })
      .catch(console.error)
      .finally(() => setLoadingHistory(false));
  };

  const handleGenerateAI = async () => {
    if (!selectedCustomer) return;
    setIsGenerating(true);
    const recentItems = customerHistory.slice(0, 3).map(i => i.ArticleName).join(", ") || "General Menswear";
    const uniqueSizes = [...new Set(customerHistory.map(i => i.Size).filter(s => s && s !== 'Standard'))].join(", ") || "Standard";

    try {
      const res = await axios.post(`${API_BASE}/api/campaigns/generate`, {
        customerName: selectedCustomer.FirstName,
        pastPurchases: recentItems,
        type: aiMessageType,
        sizes: uniqueSizes
      });
      setGeneratedMsg(res.data.message);
    } catch (err) {
      alert(`AI Failed: ${err.response?.data?.error || err.message}`);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleGenerateOutfitMatch = async (item) => {
    setActiveOutfitMatch(item.SKU);
    setIsGeneratingOutfit(true);
    try {
      const res = await axios.post(`${API_BASE}/api/ai/outfit-matcher`, {
        deadStockItem: item.ItemName
      });
      setOutfitPitch(res.data.message);
    } catch (err) {
      alert(`AI Failed: ${err.response?.data?.error || err.message}`);
    } finally {
      setIsGeneratingOutfit(false);
    }
  };

  const handleSaveReconciliation = async () => {
    const counted = parseFloat(countedCashInput) || 0;
    const system = overviewStats.today.CashAmount || 0;
    const variance = counted - system;

    try {
      const res = await axios.post(`${API_BASE}/api/reconciliation/save`, {
        systemCash: system,
        countedCash: counted,
        variance,
        notes: reconNotes,
        managerName: 'Store Manager'
      });
      setReconData(res.data.record);
      setShowReconModal(false);
      setCountedCashInput('');
      setReconNotes('');
    } catch (err) {
      alert(`Failed to save reconciliation: ${err.message}`);
    }
  };

  const handleGenerateEodReport = async (dateParam = null) => {
    setIsLoadingEod(true);
    try {
      const storeId = (!activeStore || activeStore === 'ALL' || activeStore === 'STORE_01') ? (import.meta.env.VITE_DEFAULT_STORE_ID || 'STORE_NIGDHU_002') : activeStore;
      const target = dateParam !== null ? dateParam : eodSelectedDate;
      if (dateParam !== null) {
        setEodSelectedDate(dateParam);
      }
      const dateQuery = target ? `?date=${encodeURIComponent(target)}` : '';

      if (isLocalhost || isTunnel) {
        const res = await axios.get(`${API_BASE}/api/reports/eod-summary${dateQuery}`);
        setEodSummaryText(res.data?.text || '');
        setEodSummaryData(res.data?.summary || null);
      } else {
        const docRef = doc(db, "stores", storeId, "data", "reports_eod-summary");
        const docSnap = await getDoc(docRef);
        if (docSnap.exists()) {
          const docData = docSnap.data();
          setEodSummaryText(docData.text || '');
          setEodSummaryData(docData.summary || null);
        } else {
          setEodSummaryText("EOD Report is still being synced from the store. Please try again later.");
          setEodSummaryData(null);
        }
      }
      setShowEodModal(true);
    } catch (err) {
      alert(`Failed to generate report: ${err.message}`);
    } finally {
      setIsLoadingEod(false);
    }
  };

  const handleDispatchEodReport = async () => {
    setIsSendingEod(true);
    setEodSendResult('');

    // Helper: open URL in system browser (Electron uses IPC shell.openExternal)
    const openUrl = (url) => {
      if (isElectron && window.electronAPI?.openExternal) {
        window.electronAPI.openExternal(url);
      } else {
        window.open(url, '_blank');
      }
    };

    try {
      if (isLocalhost || isTunnel) {
        const res = await axios.post(`${API_BASE}/api/reports/eod-summary/send`, { date: eodSelectedDate });
        if (res.data?.success) {
          if (res.data?.mode === 'group') {
            setEodSendResult(`✅ Closing digest sent strictly to WhatsApp Group "${res.data.groupName || 'Nigdhu Alert Group'}"!`);
          } else {
            setEodSendResult('✅ Closing digest successfully dispatched to all store owners on WhatsApp!');
          }
        } else {
          setEodSendResult('⚠️ Dispatched with partial response. Please verify numbers.');
        }
      } else {
        const cleanText = encodeURIComponent(eodSummaryText);
        openUrl(`https://wa.me/?text=${cleanText}`);
        setEodSendResult('✅ Opened WhatsApp to dispatch Daily Digest!');
      }
    } catch (err) {
      console.error('Failed to dispatch EOD report:', err);
      const cleanText = encodeURIComponent(eodSummaryText);
      openUrl(`https://wa.me/?text=${cleanText}`);
      setEodSendResult('📲 Opening WhatsApp share...');
    } finally {
      setIsSendingEod(false);
    }
  };

  const handleMasterRestock = () => {
    const lowStockItems = inventory.filter(i => i.CurrentStock <= 3);
    if (lowStockItems.length === 0) {
      return alert("Great news! You have no low-stock items (< 3 units) right now.");
    }

    const grouped = lowStockItems.reduce((acc, curr) => {
      const type = curr.ProductType || 'Other';
      if (!acc[type]) acc[type] = [];
      acc[type].push(curr);
      return acc;
    }, {});

    let message = `Hello Supplier, please process the following stock replenishment for our store:\n\n`;
    Object.entries(grouped).forEach(([type, items]) => {
      message += `*${type}*\n`;
      items.forEach(i => {
        message += `- [${i.ArticleNo}] ${i.ItemName} (${i.Color}, Size: ${i.Size}) - Only ${i.CurrentStock} left.\n`;
      });
      message += `\n`;
    });

    message += `Please confirm availability and expected dispatch date.\nRegards,\n${activeStore === 'DEMO_STORE_001' ? 'Parbhat Goyal' : 'Cobb Nigdhu Management'}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(message)}`, '_blank');
  };

  const formatCurrency = (amount) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(amount || 0);

  const filteredInventory = inventory.filter(item => {
    const q = searchQuery.toLowerCase().trim();
    const cleanQ = q.replace(/^0+/, '');
    return (
      item.ArticleNo?.toLowerCase().includes(q) ||
      item.ItemName?.toLowerCase().includes(q) ||
      item.ProductType?.toLowerCase().includes(q) ||
      item.Color?.toLowerCase().includes(q) ||
      item.SKU?.toLowerCase().includes(q) ||
      (cleanQ.length > 2 && item.SKU?.toLowerCase().includes(cleanQ))
    );
  });

  const groupedByType = filteredInventory.reduce((acc, item) => {
    const type = item.ProductType || 'Uncategorized';
    if (!acc[type]) acc[type] = [];
    acc[type].push(item);
    return acc;
  }, {});

  const MASTER_CATEGORIES = [
    { id: 'Shirts', label: 'Shirts', icon: '👔' },
    { id: 'T-Shirts', label: 'T-Shirts & Polos', icon: '👕' },
    { id: 'Jeans', label: 'Jeans & Denims', icon: '👖' },
    { id: 'Formals', label: 'Formals & Trousers', icon: '🕴️' },
    { id: 'Accessories', label: 'Accessories (Belts, Wallets, Hanky, etc.)', icon: '⌚' },
    { id: 'Other Products', label: 'Other Products', icon: '🛍️' },
  ];

  const classifySubCategory = (articleName = '', productType = '') => {
    const name = `${articleName} ${productType}`.toLowerCase();
    if (name.includes('jean') || name.includes('denim')) return 'Jeans';
    if (name.includes('t-shirt') || name.includes('tshirt') || name.includes('tee') || name.includes('polo') || name.includes('half sleeve')) return 'T-Shirts';
    if (name.includes('shirt')) return 'Shirts';
    if (name.includes('trouser') || name.includes('formal') || name.includes('suit') || name.includes('blazer') || name.includes('pant') || name.includes('chinos')) return 'Formals';
    if (name.includes('belt') || name.includes('wallet') || name.includes('tie') || name.includes('sock') || name.includes('perfume') || name.includes('deo') || name.includes('cap') || name.includes('hanky') || name.includes('handkerchief')) return 'Accessories';
    return 'Other Products';
  };

  const groupedByMonth = (Array.isArray(monthlyProducts) ? monthlyProducts : []).reduce((acc, curr) => {
    const month = curr.SaleMonth || 'Unknown';
    const subCat = classifySubCategory(curr.ArticleName, curr.ProductType);

    if (!acc[month]) {
      acc[month] = {
        data: { 'Shirts': [], 'T-Shirts': [], 'Jeans': [], 'Formals': [], 'Accessories': [], 'Other Products': [] },
        totalUnits: 0,
        totalRevenue: 0
      };
    }

    acc[month].data[subCat].push(curr);
    acc[month].totalUnits += (curr.TotalUnitsSold || 0);
    acc[month].totalRevenue += (curr.TotalRevenue || 0);
    return acc;
  }, {});

  const totalMonthlyUnits = (Array.isArray(monthlyProducts) ? monthlyProducts : []).reduce((acc, curr) => acc + (curr.TotalUnitsSold || 0), 0);
  const totalMonthlyRevenue = (Array.isArray(monthlyProducts) ? monthlyProducts : []).reduce((acc, curr) => acc + (curr.TotalRevenue || 0), 0);
  const maxHourlyRevenue = Math.max(...(Array.isArray(hourlySales) ? hourlySales : []).map(h => h.TotalRevenue), 1);
  const averageOrderValue = overviewStats?.today?.BillCount > 0 ? (overviewStats?.today?.TotalSales / overviewStats?.today?.BillCount) : 0;
  const targetProgress = Math.min((overviewStats?.today?.TotalSales / DAILY_TARGET) * 100, 100);

  const handleGlobalSearch = async (e) => {
    if (e.key === 'Enter' && searchQuery.trim() !== '') {
      const query = searchQuery.trim().toLowerCase();
      const isAmount = /^\d+(\.\d{1,2})?$/.test(query);
      const isPhone = /^[0-9]{10}$/.test(query);

      // 1. Check if it matches an Invoice/Bill in memory
      const matchedBill = (liveBills || []).find(b => 
        String(b.BillNo || b.id || '').toLowerCase().includes(query) ||
        String(b.Phone || '').includes(query)
      );
      if (matchedBill) {
        setActiveTab('live');
        if (typeof toggleBillExpansion === 'function') {
          toggleBillExpansion(matchedBill.BillId || matchedBill.id || matchedBill.BillNo);
        }
        setToasts(prev => [
          ...prev,
          { id: Date.now(), title: 'BILL FOUND 🧾', message: `Opening Invoice #${matchedBill.BillNo || matchedBill.id}` }
        ]);
        return;
      }

      // 2. Check local VIP/Dormant lists first for quick customer matches
      const matchedCustomer = [...vips, ...dormant].find(c =>
        `${c.FirstName || ''} ${c.LastName || ''}`.toLowerCase().includes(query) ||
        String(c.Phone || '').includes(query) ||
        (isAmount && Math.round(c.LifetimeSpend) === Math.round(parseFloat(query)))
      );

      if (matchedCustomer) {
        if (typeof openCustomerCard === 'function') {
          openCustomerCard(matchedCustomer);
        }
        setActiveTab('vip');
        setToasts(prev => [
          ...prev,
          { id: Date.now(), title: 'CUSTOMER FOUND 🔍', message: `Found profile for: ${matchedCustomer.FirstName || matchedCustomer.Phone}` }
        ]);
        return;
      }

      // 3. If not found locally, ask the backend directly for customers
      try {
        const res = await axios.get(`${API_BASE}/api/customers/search?q=${encodeURIComponent(query)}`);
        const foundCustomers = res.data;

        if (foundCustomers && foundCustomers.length > 0) {
          setGlobalCustomers(foundCustomers);
          if (foundCustomers.length === 1 && typeof openCustomerCard === 'function') {
            openCustomerCard(foundCustomers[0]);
          }
          setActiveTab('vip');
          setToasts(prev => [
            ...prev,
            { id: Date.now(), title: 'CUSTOMER SEARCH 🔍', message: `Found ${foundCustomers.length} database match(es) for: ${query}` }
          ]);
          return;
        }
      } catch (err) {
        console.error('Customer search error:', err);
      }

      // 4. Ask the backend for past invoices / bill lookup
      if (query.length >= 3) {
        try {
          const bRes = await axios.get(`${API_BASE}/api/sales/bill-lookup/${encodeURIComponent(query)}`);
          if (bRes.data?.bills && bRes.data.bills.length > 0) {
            setActiveTab('live');
            if (typeof toggleBillExpansion === 'function') {
              toggleBillExpansion(bRes.data.bills[0].BillId);
            }
            setToasts(prev => [
              ...prev,
              { id: Date.now(), title: 'INVOICE FOUND 🧾', message: `Found Invoice #${bRes.data.bills[0].BillNumber} in database` }
            ]);
            return;
          }
        } catch (bErr) {
          console.warn('Bill search error:', bErr);
        }
      }

      // 5. If still no customer/bill found, route as an inventory search
      setActiveTab('inventory');
      setToasts(prev => [
        ...prev,
        { id: Date.now(), title: 'STOCK SEARCH 📦', message: `Filtering inventory for: ${query}` }
      ]);
    }
  };

  const renderLogLine = (logText, idx) => {
    let textColor = "text-slate-300";
    let badgeColor = "bg-slate-850 text-slate-400 border border-slate-800";
    let badgeText = "INFO";

    const text = String(logText);

    if (text.includes("[SUCCESS]")) {
      textColor = "text-emerald-300";
      badgeColor = "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20";
      badgeText = "SUCCESS";
    } else if (text.includes("[FAILED]") || text.includes("[ERROR]") || text.includes("[FATAL]")) {
      textColor = "text-rose-300";
      badgeColor = "bg-rose-500/10 text-rose-400 border border-rose-500/20";
      badgeText = "ERROR";
    } else if (text.includes("[SKIPPED]")) {
      textColor = "text-amber-300";
      badgeColor = "bg-amber-500/10 text-amber-400 border border-amber-500/20";
      badgeText = "SKIP";
    } else if (text.includes("[NEW BILL DETECTED]")) {
      textColor = "text-cyan-300 font-semibold";
      badgeColor = "bg-cyan-500/10 text-cyan-400 border border-cyan-500/20";
      badgeText = "BILL";
    }

    const cleanText = text
      .replace(/\[SUCCESS\]|\[FAILED\]|\[ERROR\]|\[FATAL\]|\[SKIPPED\]|\[NEW BILL DETECTED\]/g, "")
      .trim();


    return (
      <div key={idx} className={`py-1.5 px-3 rounded-lg hover:bg-slate-900/50 transition-colors flex items-start gap-3 border border-transparent hover:border-slate-850 font-mono text-[11px] ${textColor}`}>
        <span className={`inline-block px-1.5 py-0.5 rounded text-[8px] font-black tracking-wider uppercase ${badgeColor} flex-shrink-0`}>
          {badgeText}
        </span>
        <span className="flex-1 whitespace-pre-wrap">{cleanText}</span>
      </div>
    );
  };

  const appState = {
    userRole: currentRole,
    activeStore,
    switchStore,
    switchRole,
    totalMonthlyUnits: typeof totalMonthlyUnits !== 'undefined' ? totalMonthlyUnits : undefined,
    totalMonthlyRevenue: typeof totalMonthlyRevenue !== 'undefined' ? totalMonthlyRevenue : undefined,
    maxHourlyRevenue: typeof maxHourlyRevenue !== 'undefined' ? maxHourlyRevenue : undefined,
    averageOrderValue: typeof averageOrderValue !== 'undefined' ? averageOrderValue : undefined,
    DAILY_TARGET: typeof DAILY_TARGET !== "undefined" ? DAILY_TARGET : undefined,
    targetProgress: typeof targetProgress !== "undefined" ? targetProgress : undefined,
    API_BASE: typeof API_BASE !== 'undefined' ? API_BASE : undefined,
    vips: typeof vips !== 'undefined' ? vips : undefined,
    setVips: typeof setVips !== 'undefined' ? setVips : undefined,
    dormant: typeof dormant !== 'undefined' ? dormant : undefined,
    setDormant: typeof setDormant !== 'undefined' ? setDormant : undefined,
    darkMode: typeof darkMode !== 'undefined' ? darkMode : undefined,
    setDarkMode: typeof setDarkMode !== 'undefined' ? setDarkMode : undefined,
    overviewStats: typeof overviewStats !== 'undefined' ? overviewStats : undefined,
    setOverviewStats: typeof setOverviewStats !== 'undefined' ? setOverviewStats : undefined,
    returnsData: typeof returnsData !== 'undefined' ? returnsData : undefined,
    setReturnsData: typeof setReturnsData !== 'undefined' ? setReturnsData : undefined,
    bundles: typeof bundles !== 'undefined' ? bundles : undefined,
    setBundles: typeof setBundles !== 'undefined' ? setBundles : undefined,
    isLoadingBundles: typeof isLoadingBundles !== 'undefined' ? isLoadingBundles : undefined,
    setIsLoadingBundles: typeof setIsLoadingBundles !== 'undefined' ? setIsLoadingBundles : undefined,
    fetchBundles: typeof fetchBundles !== 'undefined' ? fetchBundles : undefined,
    globalCustomers: typeof globalCustomers !== 'undefined' ? globalCustomers : undefined,
    setGlobalCustomers: typeof setGlobalCustomers !== 'undefined' ? setGlobalCustomers : undefined,
    isSearchingCustomers: typeof isSearchingCustomers !== 'undefined' ? isSearchingCustomers : undefined,
    setIsSearchingCustomers: typeof setIsSearchingCustomers !== 'undefined' ? setIsSearchingCustomers : undefined,
    liveBills: typeof liveBills !== 'undefined' ? liveBills : undefined,
    setLiveBills: typeof setLiveBills !== 'undefined' ? setLiveBills : undefined,
    inventory: typeof inventory !== 'undefined' ? inventory : undefined,
    setInventory: typeof setInventory !== 'undefined' ? setInventory : undefined,
    deadStock: typeof deadStock !== 'undefined' ? deadStock : undefined,
    setDeadStock: typeof setDeadStock !== 'undefined' ? setDeadStock : undefined,
    hourlySales: typeof hourlySales !== 'undefined' ? hourlySales : undefined,
    setHourlySales: typeof setHourlySales !== 'undefined' ? setHourlySales : undefined,
    dailySales: typeof dailySales !== 'undefined' ? dailySales : undefined,
    setDailySales: typeof setDailySales !== 'undefined' ? setDailySales : undefined,
    monthlyProducts: typeof monthlyProducts !== 'undefined' ? monthlyProducts : undefined,
    setMonthlyProducts: typeof setMonthlyProducts !== 'undefined' ? setMonthlyProducts : undefined,
    gstSummary: typeof gstSummary !== 'undefined' ? gstSummary : undefined,
    setGstSummary: typeof setGstSummary !== 'undefined' ? setGstSummary : undefined,
    gstRateSlab: typeof gstRateSlab !== 'undefined' ? gstRateSlab : undefined,
    setGstRateSlab: typeof setGstRateSlab !== 'undefined' ? setGstRateSlab : undefined,
    gstCopied: typeof gstCopied !== 'undefined' ? gstCopied : undefined,
    setGstCopied: typeof setGstCopied !== 'undefined' ? setGstCopied : undefined,
    sizeMatrix: typeof sizeMatrix !== 'undefined' ? sizeMatrix : undefined,
    setSizeMatrix: typeof setSizeMatrix !== 'undefined' ? setSizeMatrix : undefined,
    wardrobeProfiles: typeof wardrobeProfiles !== 'undefined' ? wardrobeProfiles : undefined,
    setWardrobeProfiles: typeof setWardrobeProfiles !== 'undefined' ? setWardrobeProfiles : undefined,
    openWardrobePassport,
    onOpenWardrobePassport: openWardrobePassport,
    pnlData: typeof pnlData !== 'undefined' ? pnlData : undefined,
    setPnlData: typeof setPnlData !== 'undefined' ? setPnlData : undefined,
    fetchPnl,
    isRefreshingPnl,
    fetchMonthlyProducts,
    isRefreshingMonthly,
    retentionData: typeof retentionData !== 'undefined' ? retentionData : undefined,
    setRetentionData: typeof setRetentionData !== 'undefined' ? setRetentionData : undefined,
    reconData: typeof reconData !== 'undefined' ? reconData : undefined,
    setReconData: typeof setReconData !== 'undefined' ? setReconData : undefined,
    countedCashInput: typeof countedCashInput !== 'undefined' ? countedCashInput : undefined,
    setCountedCashInput: typeof setCountedCashInput !== 'undefined' ? setCountedCashInput : undefined,
    reconNotes: typeof reconNotes !== 'undefined' ? reconNotes : undefined,
    setReconNotes: typeof setReconNotes !== 'undefined' ? setReconNotes : undefined,
    showReconModal: typeof showReconModal !== 'undefined' ? showReconModal : undefined,
    setShowReconModal: typeof setShowReconModal !== 'undefined' ? setShowReconModal : undefined,
    showEodModal: typeof showEodModal !== 'undefined' ? showEodModal : undefined,
    setShowEodModal: typeof setShowEodModal !== 'undefined' ? setShowEodModal : undefined,
    eodSummaryText: typeof eodSummaryText !== 'undefined' ? eodSummaryText : undefined,
    setEodSummaryText: typeof setEodSummaryText !== 'undefined' ? setEodSummaryText : undefined,
    eodCopied: typeof eodCopied !== 'undefined' ? eodCopied : undefined,
    setEodCopied: typeof setEodCopied !== 'undefined' ? setEodCopied : undefined,
    isMobileMenuOpen: typeof isMobileMenuOpen !== 'undefined' ? isMobileMenuOpen : undefined,
    setIsMobileMenuOpen: typeof setIsMobileMenuOpen !== 'undefined' ? setIsMobileMenuOpen : undefined,
    matrixCategoryFilter: typeof matrixCategoryFilter !== 'undefined' ? matrixCategoryFilter : undefined,
    setMatrixCategoryFilter: typeof setMatrixCategoryFilter !== 'undefined' ? setMatrixCategoryFilter : undefined,
    isListenerRunning: typeof isListenerRunning !== 'undefined' ? isListenerRunning : undefined,
    setIsListenerRunning: typeof setIsListenerRunning !== 'undefined' ? setIsListenerRunning : undefined,
    isTogglingListener: typeof isTogglingListener !== 'undefined' ? isTogglingListener : undefined,
    setIsTogglingListener: typeof setIsTogglingListener !== 'undefined' ? setIsTogglingListener : undefined,
    listenerLogs: typeof listenerLogs !== 'undefined' ? listenerLogs : undefined,
    setListenerLogs: typeof setListenerLogs !== 'undefined' ? setListenerLogs : undefined,
    automationDispatches: typeof automationDispatches !== 'undefined' ? automationDispatches : undefined,
    setAutomationDispatches: typeof setAutomationDispatches !== 'undefined' ? setAutomationDispatches : undefined,
    isGatewayRunning: typeof isGatewayRunning !== 'undefined' ? isGatewayRunning : undefined,
    setIsGatewayRunning: typeof setIsGatewayRunning !== 'undefined' ? setIsGatewayRunning : undefined,
    isTogglingGateway: typeof isTogglingGateway !== 'undefined' ? isTogglingGateway : undefined,
    setIsTogglingGateway: typeof setIsTogglingGateway !== 'undefined' ? setIsTogglingGateway : undefined,
    isGatewayReady: typeof isGatewayReady !== 'undefined' ? isGatewayReady : undefined,
    setIsGatewayReady: typeof setIsGatewayReady !== 'undefined' ? setIsGatewayReady : undefined,
    gatewayQr: typeof gatewayQr !== 'undefined' ? gatewayQr : undefined,
    setGatewayQr: typeof setGatewayQr !== 'undefined' ? setGatewayQr : undefined,
    gatewayLogs: typeof gatewayLogs !== 'undefined' ? gatewayLogs : undefined,
    setGatewayLogs: typeof setGatewayLogs !== 'undefined' ? setGatewayLogs : undefined,
    testPhone: typeof testPhone !== 'undefined' ? testPhone : undefined,
    setTestPhone: typeof setTestPhone !== 'undefined' ? setTestPhone : undefined,
    testMsg: typeof testMsg !== 'undefined' ? testMsg : undefined,
    setTestMsg: typeof setTestMsg !== 'undefined' ? setTestMsg : undefined,
    isSendingTestWa: typeof isSendingTestWa !== 'undefined' ? isSendingTestWa : undefined,
    setIsSendingTestWa: typeof setIsSendingTestWa !== 'undefined' ? setIsSendingTestWa : undefined,
    broadcastGroup: typeof broadcastGroup !== 'undefined' ? broadcastGroup : undefined,
    setBroadcastGroup: typeof setBroadcastGroup !== 'undefined' ? setBroadcastGroup : undefined,
    broadcastGroupCount: typeof broadcastGroupCount !== 'undefined' ? broadcastGroupCount : undefined,
    setBroadcastGroupCount: typeof setBroadcastGroupCount !== 'undefined' ? setBroadcastGroupCount : undefined,
    broadcastStatus: typeof broadcastStatus !== 'undefined' ? broadcastStatus : undefined,
    setBroadcastStatus: typeof setBroadcastStatus !== 'undefined' ? setBroadcastStatus : undefined,
    broadcastMsg: typeof broadcastMsg !== 'undefined' ? broadcastMsg : undefined,
    setBroadcastMsg: typeof setBroadcastMsg !== 'undefined' ? setBroadcastMsg : undefined,
    isStartingBroadcast: typeof isStartingBroadcast !== 'undefined' ? isStartingBroadcast : undefined,
    setIsStartingBroadcast: typeof setIsStartingBroadcast !== 'undefined' ? setIsStartingBroadcast : undefined,
    isSyncingGroup: typeof isSyncingGroup !== 'undefined' ? isSyncingGroup : undefined,
    setIsSyncingGroup: typeof setIsSyncingGroup !== 'undefined' ? setIsSyncingGroup : undefined,
    groupSearchQuery: typeof groupSearchQuery !== 'undefined' ? groupSearchQuery : undefined,
    setGroupSearchQuery: typeof setGroupSearchQuery !== 'undefined' ? setGroupSearchQuery : undefined,
    topMoversData: typeof topMoversData !== 'undefined' ? topMoversData : undefined,
    setTopMoversData: typeof setTopMoversData !== 'undefined' ? setTopMoversData : undefined,
    activeTab: typeof activeTab !== 'undefined' ? activeTab : undefined,
    setActiveTab: typeof setActiveTab !== 'undefined' ? setActiveTab : undefined,
    activeConsole: typeof activeConsole !== 'undefined' ? activeConsole : undefined,
    setActiveConsole: typeof setActiveConsole !== 'undefined' ? setActiveConsole : undefined,
    searchQuery: typeof searchQuery !== 'undefined' ? searchQuery : undefined,
    setSearchQuery: typeof setSearchQuery !== 'undefined' ? setSearchQuery : undefined,
    selectedCustomer: typeof selectedCustomer !== 'undefined' ? selectedCustomer : undefined,
    setSelectedCustomer: typeof setSelectedCustomer !== 'undefined' ? setSelectedCustomer : undefined,
    customerHistory: typeof customerHistory !== 'undefined' ? customerHistory : undefined,
    setCustomerHistory: typeof setCustomerHistory !== 'undefined' ? setCustomerHistory : undefined,
    loadingHistory: typeof loadingHistory !== 'undefined' ? loadingHistory : undefined,
    setLoadingHistory: typeof setLoadingHistory !== 'undefined' ? setLoadingHistory : undefined,
    customerPersona: typeof customerPersona !== 'undefined' ? customerPersona : undefined,
    setCustomerPersona: typeof setCustomerPersona !== 'undefined' ? setCustomerPersona : undefined,
    loadingPersona: typeof loadingPersona !== 'undefined' ? loadingPersona : undefined,
    setLoadingPersona: typeof setLoadingPersona !== 'undefined' ? setLoadingPersona : undefined,
    aiMessageType: typeof aiMessageType !== 'undefined' ? aiMessageType : undefined,
    setAiMessageType: typeof setAiMessageType !== 'undefined' ? setAiMessageType : undefined,
    generatedMsg: typeof generatedMsg !== 'undefined' ? generatedMsg : undefined,
    setGeneratedMsg: typeof setGeneratedMsg !== 'undefined' ? setGeneratedMsg : undefined,
    isGenerating: typeof isGenerating !== 'undefined' ? isGenerating : undefined,
    setIsGenerating: typeof setIsGenerating !== 'undefined' ? setIsGenerating : undefined,
    generateWhatsAppDraft: typeof generateWhatsAppDraft !== 'undefined' ? generateWhatsAppDraft : undefined,
    activeOutfitMatch: typeof activeOutfitMatch !== 'undefined' ? activeOutfitMatch : undefined,
    setActiveOutfitMatch: typeof setActiveOutfitMatch !== 'undefined' ? setActiveOutfitMatch : undefined,
    outfitPitch: typeof outfitPitch !== 'undefined' ? outfitPitch : undefined,
    setOutfitPitch: typeof setOutfitPitch !== 'undefined' ? setOutfitPitch : undefined,
    isGeneratingOutfit: typeof isGeneratingOutfit !== 'undefined' ? isGeneratingOutfit : undefined,
    setIsGeneratingOutfit: typeof setIsGeneratingOutfit !== 'undefined' ? setIsGeneratingOutfit : undefined,
    openMonth: typeof openMonth !== 'undefined' ? openMonth : undefined,
    setOpenMonth: typeof setOpenMonth !== 'undefined' ? setOpenMonth : undefined,
    selectedCalendarDay: typeof selectedCalendarDay !== 'undefined' ? selectedCalendarDay : undefined,
    setSelectedCalendarDay: typeof setSelectedCalendarDay !== 'undefined' ? setSelectedCalendarDay : undefined,
    expandedBillId: typeof expandedBillId !== 'undefined' ? expandedBillId : undefined,
    setExpandedBillId: typeof setExpandedBillId !== 'undefined' ? setExpandedBillId : undefined,
    targetHighlightBill: typeof targetHighlightBill !== 'undefined' ? targetHighlightBill : undefined,
    setTargetHighlightBill: typeof setTargetHighlightBill !== 'undefined' ? setTargetHighlightBill : undefined,
    billItemsCache: typeof billItemsCache !== 'undefined' ? billItemsCache : undefined,
    setBillItemsCache: typeof setBillItemsCache !== 'undefined' ? setBillItemsCache : undefined,
    loadingBillItems: typeof loadingBillItems !== 'undefined' ? loadingBillItems : undefined,
    setLoadingBillItems: typeof setLoadingBillItems !== 'undefined' ? setLoadingBillItems : undefined,
    handleKeyDown: typeof handleKeyDown !== 'undefined' ? handleKeyDown : undefined,
    toggleBillExpansion: typeof toggleBillExpansion !== 'undefined' ? toggleBillExpansion : undefined,
    fetchAutomationStatus: typeof fetchAutomationStatus !== 'undefined' ? fetchAutomationStatus : undefined,
    toggleListener: typeof toggleListener !== 'undefined' ? toggleListener : undefined,
    toggleGateway: typeof toggleGateway !== 'undefined' ? toggleGateway : undefined,
    resetGateway: typeof resetGateway !== 'undefined' ? resetGateway : undefined,
    handleSendTestWhatsApp: typeof handleSendTestWhatsApp !== 'undefined' ? handleSendTestWhatsApp : undefined,
    handleSyncBroadcastGroup: typeof handleSyncBroadcastGroup !== 'undefined' ? handleSyncBroadcastGroup : undefined,
    handleStartBroadcast: typeof handleStartBroadcast !== 'undefined' ? handleStartBroadcast : undefined,
    handleStopBroadcast: typeof handleStopBroadcast !== 'undefined' ? handleStopBroadcast : undefined,
    handleExportGroupCsv: typeof handleExportGroupCsv !== 'undefined' ? handleExportGroupCsv : undefined,
    openCustomerCard: typeof openCustomerCard !== 'undefined' ? openCustomerCard : undefined,
    handleGenerateAI: typeof handleGenerateAI !== 'undefined' ? handleGenerateAI : undefined,
    handleGenerateOutfitMatch: typeof handleGenerateOutfitMatch !== 'undefined' ? handleGenerateOutfitMatch : undefined,
    handleSaveReconciliation: typeof handleSaveReconciliation !== 'undefined' ? handleSaveReconciliation : undefined,
    handleGenerateEodReport: typeof handleGenerateEodReport !== 'undefined' ? handleGenerateEodReport : undefined,
    handleMasterRestock: typeof handleMasterRestock !== 'undefined' ? handleMasterRestock : undefined,
    formatCurrency: typeof formatCurrency !== 'undefined' ? formatCurrency : undefined,
    MASTER_CATEGORIES: typeof MASTER_CATEGORIES !== 'undefined' ? MASTER_CATEGORIES : undefined,
    classifySubCategory: typeof classifySubCategory !== 'undefined' ? classifySubCategory : undefined,
    handleGlobalSearch: typeof handleGlobalSearch !== 'undefined' ? handleGlobalSearch : undefined,
    renderLogLine: typeof renderLogLine !== 'undefined' ? renderLogLine : undefined,
    persona: typeof persona !== 'undefined' ? persona : undefined,
    openThermalModal
  };

  if (showSetup) {
    return (
      <Suspense fallback={<TabFallback />}>
        <SetupScreen onComplete={() => setShowSetup(false)} />
      </Suspense>
    );
  }

  // Public Customer Feedback Page (Direct Link from WhatsApp / QR / SMS)
  const isFeedbackPage = typeof window !== 'undefined' && (
    window.location.pathname.includes('/feedback') ||
    window.location.pathname.includes('/review') ||
    window.location.search.includes('feedback') ||
    window.location.search.includes('review') ||
    window.location.hash.includes('feedback') ||
    window.location.hash.includes('review')
  );

  if (isFeedbackPage) {
    return (
      <Suspense fallback={<div className="min-h-screen bg-slate-950 flex items-center justify-center text-amber-400 font-bold">Loading Cobb Review Portal...</div>}>
        <CustomerFeedbackPage onClose={() => { window.location.href = '/'; }} />
      </Suspense>
    );
  }

  // Direct Staff Stock Checker Page (For floor staff on personal mobile devices)
  const isStaffStockPage = typeof window !== 'undefined' && (
    window.location.pathname.includes('/stock') ||
    window.location.pathname.includes('/checker') ||
    window.location.pathname.includes('/staff') ||
    window.location.search.includes('stock') ||
    window.location.search.includes('checker') ||
    window.location.search.includes('staff') ||
    window.location.hash.includes('stock') ||
    window.location.hash.includes('checker') ||
    window.location.hash.includes('staff')
  );

  if (isStaffStockPage) {
    return (
      <Suspense fallback={<div className="min-h-screen bg-slate-950 flex items-center justify-center text-amber-400 font-bold">Loading Cobb Stock Checker...</div>}>
        <StaffStockCheckerPage
          API_BASE={API_BASE}
          activeStore={activeStore}
          darkMode={darkMode}
          onClose={() => { window.location.href = '/'; }}
        />
      </Suspense>
    );
  }

  // Direct Headquarters Page (Combined Brief for Both Cobb Pundri & Cobb Nigdhu)
  const isHeadquartersPage = typeof window !== 'undefined' && (
    window.location.hostname.toLowerCase().includes('cobb-hq') ||
    window.location.pathname.includes('/hq') ||
    window.location.search.includes('hq') ||
    window.location.hash.includes('hq')
  );

  if (isHeadquartersPage) {
    const isDedicatedHqHost = typeof window !== 'undefined' && window.location.hostname.toLowerCase().includes('cobb-hq');
    return (
      <Suspense fallback={<div className="min-h-screen bg-[#07090E] flex items-center justify-center text-amber-400 font-bold">Loading Cobb Headquarters...</div>}>
        <HeadquartersPage
          onClose={isDedicatedHqHost ? undefined : () => { window.location.href = '/'; }}
        />
      </Suspense>
    );
  }

  // Direct Owner Swiss Boutique Hub (For store owners on mobile/desktop)
  const isOwnerHubPage = typeof window !== 'undefined' && (
    window.location.pathname.includes('/owner') ||
    window.location.search.includes('owner') ||
    window.location.hash.includes('owner')
  );

  if (isOwnerHubPage) {
    return (
      <Suspense fallback={<div className="min-h-screen bg-black flex items-center justify-center text-amber-400 font-bold">Loading Cobb Owner Desk...</div>}>
        <OwnerHubTab
          API_BASE={API_BASE}
          activeStore={activeStore}
          darkMode={darkMode}
          isStandaloneMobile={true}
          onClose={() => { window.location.href = '/'; }}
        />
      </Suspense>
    );
  }

  if (!user) {
    return <LoginScreen onSetup={() => setShowSetup(true)} />;
  }

  return (
    <div className={`flex h-screen ${darkMode ? 'dark' : ''} font-sans transition-colors duration-300 overflow-hidden relative ${darkMode ? 'dark-mode text-white' : 'bg-slate-50 text-slate-800'}`}>
      {showCurtainWipe && (
        <ThreadSnapBreach onComplete={() => setShowCurtainWipe(false)} />
      )}

      {darkMode && <DashboardBackground theme={dashTheme} />}
      <style>{`
        @keyframes slideIn {
          from {
            transform: translateY(1.5rem);
            opacity: 0;
          }
          to {
            transform: translateY(0);
            opacity: 1;
          }
        }

        /* Static low-CPU utility classes */
        .animate-slide-in {
          animation: slideIn 0.3s cubic-bezier(0.16, 1, 0.3, 1) forwards;
        }
        .custom-scrollbar::-webkit-scrollbar {
          width: 6px;
          height: 6px;
        }
        .custom-scrollbar::-webkit-scrollbar-track {
          background: transparent;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb {
          background: #1e293b;
          border-radius: 9999px;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb:hover {
          background: #334155;
        }

        /* WALLPAPER GLASS THEME: transparent root so image shows through */
        html.dark, .dark-mode, .dark-mode body, html.dark body, html.dark #root, .dark-mode #root {
          color-scheme: dark !important;
          background-color: transparent !important;
          color: #ffffff !important;
        }
        .dark-mode body {
          background-color: transparent !important;
        }
        
        ${getThemeCardCSS(dashTheme)}

        /* EXECUTIVE KPI METRIC TILES (Crisp Low-CPU Obsidian Surfaces with Signature Accents) */
        .dark-mode .kpi-card-revenue {
          background: rgba(11, 20, 22, 0.94) !important;
          border: 1px solid rgba(16, 185, 129, 0.28) !important;
          border-radius: 1.5rem !important;
          box-shadow: 0 4px 18px 0 rgba(0, 0, 0, 0.45), inset 0 1px 0 0 rgba(255, 255, 255, 0.05) !important;
        }
        .dark-mode .kpi-card-target {
          background: rgba(11, 18, 34, 0.94) !important;
          border: 1px solid rgba(59, 130, 246, 0.28) !important;
          border-radius: 1.5rem !important;
          box-shadow: 0 4px 18px 0 rgba(0, 0, 0, 0.45), inset 0 1px 0 0 rgba(255, 255, 255, 0.05) !important;
        }
        .dark-mode .kpi-card-daily-bep {
          background: rgba(24, 18, 12, 0.94) !important;
          border: 1px solid rgba(245, 158, 11, 0.3) !important;
          border-radius: 1.5rem !important;
          box-shadow: 0 4px 18px 0 rgba(0, 0, 0, 0.45), inset 0 1px 0 0 rgba(255, 255, 255, 0.05) !important;
        }
        .dark-mode .kpi-card-monthly-bep {
          background: rgba(16, 16, 36, 0.94) !important;
          border: 1px solid rgba(99, 102, 241, 0.3) !important;
          border-radius: 1.5rem !important;
          box-shadow: 0 4px 18px 0 rgba(0, 0, 0, 0.45), inset 0 1px 0 0 rgba(255, 255, 255, 0.05) !important;
        }
        .dark-mode .kpi-card-revenue:hover {
          border-color: rgba(16, 185, 129, 0.45) !important;
          box-shadow: 0 8px 32px 0 rgba(0, 0, 0, 0.5), 0 0 28px -2px rgba(16, 185, 129, 0.2) !important;
        }
        .dark-mode .kpi-card-target:hover {
          border-color: rgba(59, 130, 246, 0.45) !important;
          box-shadow: 0 8px 32px 0 rgba(0, 0, 0, 0.5), 0 0 28px -2px rgba(59, 130, 246, 0.2) !important;
        }
        .dark-mode .kpi-card-daily-bep:hover {
          border-color: rgba(245, 158, 11, 0.45) !important;
          box-shadow: 0 8px 32px 0 rgba(0, 0, 0, 0.5), 0 0 28px -2px rgba(245, 158, 11, 0.2) !important;
        }
        .dark-mode .kpi-card-monthly-bep:hover {
          border-color: rgba(99, 102, 241, 0.45) !important;
          box-shadow: 0 8px 32px 0 rgba(0, 0, 0, 0.5), 0 0 28px -2px rgba(99, 102, 241, 0.2) !important;
        }

        /* RECESSED SUB-TILES, INNER BOXES & CONTAINERS */
        .dark-mode .bg-slate-50, .dark-mode .bg-gray-50 {
          background-color: transparent !important;
          color: #ffffff !important;
        }
        .dark-mode .bg-slate-100:not([class*="rounded-full"]):not([class*="h-"]),
        .dark-mode .bg-gray-100:not([class*="rounded-full"]):not([class*="h-"]),
        .dark-mode [class*="bg-slate-100"]:not([class*="rounded-full"]):not([class*="h-"]),
        .dark-mode .bg-slate-200:not([class*="rounded-full"]):not([class*="h-"]),
        .dark-mode .bg-gray-200:not([class*="rounded-full"]):not([class*="h-"]),
        .dark-mode [class*="bg-slate-200"]:not([class*="rounded-full"]):not([class*="h-"]),
        .dark-mode [class*="bg-slate-800"]:not([class*="rounded-full"]):not([class*="h-"]),
        .dark-mode [class*="bg-slate-850"]:not([class*="rounded-full"]):not([class*="h-"]),
        .dark-mode [class*="bg-gray-800"]:not([class*="rounded-full"]):not([class*="h-"]) {
          background-color: rgba(255, 255, 255, 0.02) !important;
          border-radius: 1rem !important;
          color: #e2e8f0 !important;
          border-color: rgba(255, 255, 255, 0.05) !important;
        }
        .dark-mode .bg-white\/85, .dark-mode .bg-white\/80, .dark-mode .bg-white\/90 {
          background-color: rgba(16, 20, 30, 0.94) !important;
          border-color: rgba(255, 255, 255, 0.1) !important;
        }

        /* HIGHLIGHTED TYPOGRAPHY (Max High Contrast against Pitch Black) */
        /* Crisp, Pure Radiant White for Headings without custom color overrides */
        .dark-mode h1:not([class*="text-"]),
        .dark-mode h2:not([class*="text-"]),
        .dark-mode h3:not([class*="text-"]),
        .dark-mode h4:not([class*="text-"]),
        .dark-mode h5:not([class*="text-"]),
        .dark-mode h6:not([class*="text-"]),
        .dark-mode .text-slate-900:not([class*="text-amber"]):not([class*="text-indigo"]):not([class*="text-emerald"]):not([class*="text-blue"]):not([class*="text-rose"]),
        .dark-mode .text-slate-950, .dark-mode .text-gray-900, .dark-mode .text-black,
        .dark-mode .text-white {
          color: #ffffff;
        }
        .dark-mode .font-black, .dark-mode .font-extrabold {
          color: #ffffff;
        }

        /* High Visibility Secondary Titles */
        .dark-mode .text-slate-800, .dark-mode .text-gray-800 {
          color: #f8fafc !important;
        }

        /* Readable Body Text */
        .dark-mode .text-slate-700, .dark-mode .text-gray-700 {
          color: #e2e8f0 !important;
        }
        .dark-mode .text-slate-650, .dark-mode .text-slate-600, .dark-mode .text-gray-600 {
          color: #cbd5e1 !important;
        }

        /* Highlighted Secondary Labels & Metrics Subtext (Platinum clarity, not dark gray) */
        .dark-mode .text-slate-500, .dark-mode .text-gray-500 {
          color: #94a3b8 !important;
        }
        .dark-mode .text-slate-400, .dark-mode .text-gray-400 {
          color: #94a3b8 !important;
        }

        /* BOLD SLEEK SOLID BOUNDARY LINES FOR EVERY TILE & DIVIDER */
        .dark-mode .border,
        .dark-mode .border-t,
        .dark-mode .border-b,
        .dark-mode .border-l,
        .dark-mode .border-r,
        .dark-mode [class*="border-slate-"],
        .dark-mode [class*="border-gray-"] {
          border-color: #354259 !important;
        }
        .dark-mode .divide-slate-100 > * + *,
        .dark-mode .divide-slate-200 > * + *,
        .dark-mode .divide-slate-700 > * + *,
        .dark-mode .divide-slate-800 > * + *,
        .dark-mode [class*="divide-slate-"] > * + *,
        .dark-mode [class*="divide-gray-"] > * + * {
          border-color: #232d3f !important;
        }

        /* Form Inputs, Selects, and Textareas */
        .dark-mode input, .dark-mode select, .dark-mode textarea {
          background-color: #070a12 !important;
          border-color: #3b475c !important;
          color: #ffffff !important;
        }
        .dark-mode input:focus, .dark-mode select:focus, .dark-mode textarea:focus {
          border-color: #a855f7 !important;
          background-color: #070a12 !important;
          box-shadow: 0 0 0 2px rgba(168, 85, 247, 0.35) !important;
        }
        .dark-mode select option {
          background-color: #070a12 !important;
          color: #ffffff !important;
        }
        .dark-mode input::placeholder, .dark-mode textarea::placeholder {
          color: #64748b !important;
        }

        /* Tables with Bold Sleek Separation Lines */
        .dark-mode table th {
          background-color: #0a0e18 !important;
          color: #f1f5f9 !important;
          font-weight: 700 !important;
          border-bottom: 1.5px solid #3b475c !important;
        }
        .dark-mode table tr {
          background-color: #111625 !important;
          border-color: #1e2638 !important;
        }
        .dark-mode table tr:hover {
          background-color: #161c2e !important;
        }
        .dark-mode table td {
          border-color: #1e2638 !important;
          color: #e2e8f0 !important;
        }

        /* Hover States */
        .dark-mode .hover\:bg-slate-50:hover,
        .dark-mode .hover\:bg-slate-100:hover,
        .dark-mode .hover\:bg-white:hover {
          background-color: #161c2e !important;
        }
        .dark-mode .hover\:bg-blue-50\/30:hover {
          background-color: rgba(59, 130, 246, 0.15) !important;
        }

        /* LUMINOUS STATUS PILLS & ACCENT HIGHLIGHTS */
        /* Green / Emerald (Sales, Revenue, Profit, Success) */
        .dark-mode .bg-green-50, .dark-mode .bg-emerald-50, .dark-mode .bg-emerald-500\/10 {
          background-color: rgba(16, 185, 129, 0.15) !important;
          color: #34d399 !important;
          border-color: rgba(52, 211, 153, 0.4) !important;
        }
        .dark-mode .text-green-600, .dark-mode .text-green-700, .dark-mode .text-emerald-600, .dark-mode .text-emerald-700, .dark-mode .text-emerald-800, .dark-mode .text-emerald-500 {
          color: #34d399 !important;
        }
        .dark-mode .border-emerald-200, .dark-mode .border-green-200 {
          border-color: rgba(52, 211, 153, 0.4) !important;
        }

        /* Blue / Sky (Bills, Orders, Units, Scanner) */
        .dark-mode .bg-blue-50, .dark-mode .bg-sky-50, .dark-mode .bg-blue-500\/10 {
          background-color: rgba(14, 165, 233, 0.15) !important;
          color: #38bdf8 !important;
          border-color: rgba(56, 189, 248, 0.4) !important;
        }
        .dark-mode .text-blue-600, .dark-mode .text-blue-700, .dark-mode .text-blue-800, .dark-mode .text-blue-900, .dark-mode .text-blue-500 {
          color: #38bdf8 !important;
        }
        .dark-mode .border-blue-200, .dark-mode .border-sky-200 {
          border-color: rgba(56, 189, 248, 0.4) !important;
        }

        /* Purple / Violet (VIP, UPI, Copilot) */
        .dark-mode .bg-purple-50, .dark-mode .bg-violet-50, .dark-mode .bg-purple-500\/10 {
          background-color: rgba(168, 85, 247, 0.16) !important;
          color: #c084fc !important;
          border-color: rgba(192, 132, 252, 0.4) !important;
        }
        .dark-mode .text-purple-600, .dark-mode .text-purple-700, .dark-mode .text-purple-800, .dark-mode .text-purple-500 {
          color: #c084fc !important;
        }
        .dark-mode .border-purple-200 {
          border-color: rgba(192, 132, 252, 0.4) !important;
        }

        /* Amber / Gold (Target, Warning, Khata) */
        .dark-mode .bg-amber-50, .dark-mode .bg-yellow-50, .dark-mode .bg-amber-500\/10 {
          background-color: rgba(245, 158, 11, 0.15) !important;
          color: #fbbf24 !important;
          border-color: rgba(251, 191, 36, 0.4) !important;
        }
        .dark-mode .text-amber-600, .dark-mode .text-amber-700, .dark-mode .text-amber-800, .dark-mode .text-amber-900, .dark-mode .text-amber-500 {
          color: #fbbf24 !important;
        }
        .dark-mode .border-amber-200 {
          border-color: rgba(251, 191, 36, 0.4) !important;
        }

        /* Rose / Red (Loss, Drop trends, Alerts, Top Movers) */
        .dark-mode .bg-red-50, .dark-mode .bg-rose-50, .dark-mode .bg-rose-500\/10 {
          background-color: rgba(244, 63, 94, 0.15) !important;
          color: #fb7185 !important;
          border-color: rgba(251, 113, 133, 0.4) !important;
        }
        .dark-mode .text-red-500, .dark-mode .text-red-600, .dark-mode .text-red-700, .dark-mode .text-rose-500, .dark-mode .text-rose-600, .dark-mode .text-rose-700 {
          color: #fb7185 !important;
        }
        .dark-mode .border-red-100, .dark-mode .border-red-200, .dark-mode .border-rose-200 {
          border-color: rgba(251, 113, 133, 0.4) !important;
        }

        /* Indigo (Analytics, Forecasts) */
        .dark-mode .bg-indigo-50, .dark-mode .bg-indigo-500\/10 {
          background-color: rgba(99, 102, 241, 0.15) !important;
          color: #a5b4fc !important;
          border-color: rgba(165, 180, 252, 0.4) !important;
        }
        .dark-mode .text-indigo-600, .dark-mode .text-indigo-700, .dark-mode .text-indigo-800, .dark-mode .text-indigo-500 {
          color: #a5b4fc !important;
        }
        .dark-mode .border-indigo-200 {
          border-color: rgba(165, 180, 252, 0.4) !important;
        }

        /* Modals & Surfaces */
        .dark-mode .bg-slate-50\/80 {
          background-color: rgba(0, 0, 0, 0.85) !important;
        }
        .dark-mode .bg-indigo-950, .dark-mode .bg-indigo-900 {
          background-color: #111625 !important;
          border-color: #3b475c !important;
        }
        .dark-mode .from-slate-900, .dark-mode .to-indigo-950 {
          background-image: none !important;
          background-color: #111625 !important;
          border-color: #3b475c !important;
        }
        .dark-mode .dark-toggle-btn {
          background-color: #070a12 !important;
          border-color: #3b475c !important;
          color: #fbbf24 !important;
        }
        .dark-mode .dark-toggle-btn:hover {
          background-color: #111625 !important;
        }
        .dark-mode .status-badge {
          background-color: #070a12 !important;
          border-color: #3b475c !important;
          color: #ffffff !important;
        }
      `}</style>

      {/* Floating Phone Notification Bar Alert Prompt */}
      {showNotificationPromptBanner && !notificationsEnabled && (
        <aside
          aria-label="Phone notification permission prompt"
          className="fixed top-3 inset-x-3 sm:inset-x-auto sm:right-6 sm:w-96 z-50"
        >
          <div className={`p-3.5 rounded-2xl shadow-2xl border flex items-center justify-between gap-3 ${darkMode
              ? 'bg-[#0f172a]/95 border-indigo-500/40 text-white shadow-indigo-950/50'
              : 'bg-white/95 border-indigo-200 text-slate-900 shadow-indigo-100'
            }`}>
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-indigo-600 to-violet-500 flex items-center justify-center shrink-0 shadow-md shadow-indigo-500/30 text-white">
                <Bell className="w-5 h-5" />
              </div>
              <div>
                <p className="text-[10px] font-black tracking-tight text-indigo-500 uppercase">Phone Alert System</p>
                <h4 className="text-xs font-bold leading-snug">Enable Phone Notification Bar Alerts</h4>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={handleEnablePushNotifications}
                className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs shadow-md shadow-indigo-600/30 transition-all cursor-pointer"
              >
                Enable
              </button>
              <button
                type="button"
                onClick={() => setShowNotificationPromptBanner(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-200 text-xs cursor-pointer"
                title="Dismiss"
              >
                ✕
              </button>
            </div>
          </div>
        </aside>
      )}

      {updateAvailable && (
        <aside className="fixed bottom-20 right-4 z-50 max-w-sm rounded-2xl border border-emerald-500/40 bg-slate-950/95 text-white shadow-2xl px-4 py-3 flex items-center gap-3 backdrop-blur-xl">
          <Sparkles className="w-5 h-5 text-emerald-400 shrink-0 animate-pulse" />
          <div className="flex-1 min-w-0">
            <p className="text-xs font-black text-emerald-300">New App Update Live</p>
            <p className="text-[11px] text-slate-300">Refresh to load the latest features & fixes.</p>
          </div>
          <button
            type="button"
            onClick={async () => {
              try {
                if ('caches' in window) {
                  const keys = await caches.keys();
                  await Promise.all(keys.map(k => caches.delete(k)));
                }
              } catch {}
              window.location.reload();
            }}
            className="px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-black cursor-pointer shrink-0"
          >
            Refresh
          </button>
          <button
            type="button"
            onClick={() => setUpdateAvailable(false)}
            className="p-1 text-slate-400 hover:text-white text-xs cursor-pointer"
            title="Later"
          >
            ✕
          </button>
        </aside>
      )}

      <Layout
        userRole={currentRole}
        isMobileMenuOpen={isMobileMenuOpen}
        setIsMobileMenuOpen={setIsMobileMenuOpen}
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        searchQuery={searchQuery}
        setSearchQuery={setSearchQuery}
        handleGlobalSearch={handleGlobalSearch}
        setShowReconModal={setShowReconModal}
        handleGenerateEodReport={handleGenerateEodReport}
        darkMode={darkMode}
        setDarkMode={setDarkMode}
        dashTheme={dashTheme}
        setDashTheme={setDashTheme}
        isGatewayRunning={isGatewayRunning}
        isListenerRunning={isListenerRunning}
        openThermalModal={openThermalModal}
        API_BASE={API_BASE}
        notificationsEnabled={notificationsEnabled}
        onEnableNotifications={handleEnablePushNotifications}
        onTestNotification={handleTestCheckoutNotification}
        playCheckoutChime={playCheckoutChime}
        systemStatus={systemStatus}
        onTriggerSystemTest={handleTriggerSystemTest}
        onTriggerTestAlert={handleTriggerTestAlert}
        globalCustomers={globalCustomers}
        liveBills={liveBills}
        inventory={deadStock}
        deadStock={deadStock}
        vips={vips}
        dormant={dormant}
        openCustomerCard={openCustomerCard}
        toggleBillExpansion={toggleBillExpansion}
        onSwitchSubDesk={(sd) => setPendingTagsInitialSubDesk(sd)}
      >

        {/* Dynamic Views */}
        <div>
          <Suspense fallback={<TabFallback />}>
            {/* 1. COMMAND CENTER */}
            {['dashboard', 'pnl', 'gst', 'analytics', 'monthly', 'topmovers', 'sizematrix', 'broadcast', 'wardrobe'].includes(activeTab) && (
              <DashboardTab {...appState} />
            )}

            {/* 4. DEAD STOCK WITH AI OUTFIT MATCHER */}
            {['deadstock', 'inventory'].includes(activeTab) && (
              <InventoryTab {...appState} />
            )}

            {/* WAREHOUSE REORDER */}
            {activeTab === 'reorder' && (
              <ReorderTab {...appState} />
            )}



            {/* NO-APP CUSTOMER LOYALTY */}
            {activeTab === 'loyalty' && (
              <LoyaltyTab {...appState} />
            )}

            {/* CUSTOMER RATINGS & NPS TAB */}
            {activeTab === 'ratings' && (
              <RatingsTab {...appState} openCustomerCard={openCustomerCard} />
            )}

            {/* PROFILE TAB */}
            {activeTab === 'profile' && (
              <ProfileTab 
                darkMode={darkMode}
                setDarkMode={setDarkMode}
                dashTheme={dashTheme}
                setDashTheme={setDashTheme}
                notificationsEnabled={notificationsEnabled}
                onEnableNotifications={handleEnablePushNotifications}
                playCheckoutChime={playCheckoutChime}
              />
            )}

            {/* 6. AI CAMPAIGN BUILDER */}
            
            {/* 7. AUTOMATION ENGINE */}
            {['automationengine', 'automation'].includes(activeTab) && (
              <AutomationEngineTab {...appState} />
            )}

            {/* 8. LIVE BILLS */}
            {['livebills', 'live'].includes(activeTab) && (
              <LiveBillsTab {...appState} />
            )}

            {/* PRODUCT EXCHANGES & REPLACEMENTS */}
            {['returns', 'exchanges'].includes(activeTab) && (
              <ExchangeTab {...appState} />
            )}

            {/* 9. VIP & DORMANT */}
            {['customerinsights', 'vip', 'dormant'].includes(activeTab) && (
              <CustomerInsightsTab {...appState} />
            )}

            {/* 10. POCKET KHATA (COUNTER PETTY CASH & EXPENSE JOURNAL) */}
            {activeTab === 'pocket_khata' && (
              <PocketKhataTab {...appState} />
            )}

            {/* 11. CASH DRAWER DENOMINATION & NIGHT CLOSING */}
            {activeTab === 'denomination' && (
              <DenominationModal
                isOpen={true}
                onClose={() => setActiveTab('pocket_khata')}
                API_BASE={API_BASE}
              />
            )}



            {/* 12. HOLD & RESERVE DESK */}
            {activeTab === 'hold_desk' && (
              <HoldDeskTab darkMode={darkMode} />
            )}

            {/* 12b. PENDING TAGS DESK (B1G2 SINGLE-PIECE MANAGER) */}
            {activeTab === 'pending_tags' && (
              <PendingTagsTab
                darkMode={darkMode}
                activeStore={activeStore}
                setActiveTab={setActiveTab}
                initialSubDesk={pendingTagsInitialSubDesk}
              />
            )}




            {/* 15. COBB RETAIL AI COPILOT / CHATBOT */}
            


            {/* 18. ALTERATIONS DESK */}
            {activeTab === 'alterations' && (
              <AlterationsTab
                darkMode={darkMode}
                activeStore={activeStore}
                API_BASE={API_BASE}
                formatCurrency={formatCurrency}
                openThermalModal={openThermalModal}
              />
            )}

            {/* 19. STAFF LEADERBOARD & INCENTIVES */}
            {activeTab === 'staff_leaderboard' && (
              <StaffLeaderboardTab API_BASE={API_BASE} />
            )}

            {/* 20. GOODS IN TRANSIT */}
            {activeTab === 'transit' && (
              <GoodsInTransitTab darkMode={darkMode} API_BASE={API_BASE} activeStore={activeStore} />
            )}

            {/* 20B. INTER-BRANCH TRANSFERS */}
            {activeTab === 'ibt' && (
              <InterBranchTransferTab API_BASE={API_BASE} darkMode={darkMode} activeStore={activeStore} />
            )}

            {/* 22. STAFF STOCK CHECKER */}
            {activeTab === 'stock_checker' && (
              <StaffStockCheckerPage
                API_BASE={API_BASE}
                activeStore={activeStore}
                darkMode={darkMode}
                onClose={() => setActiveTab('dashboard')}
              />
            )}

            {/* 23. STORE CONTROL HUB / MOBILE INPUTS */}
            {activeTab === 'owner_hub' && (
              <OwnerHubTab
                API_BASE={API_BASE}
                activeStore={activeStore}
                darkMode={darkMode}
                formatCurrency={formatCurrency}
              />
            )}

            {/* 21. DEAD-STOCK DEPRECIATION CLOCK & CLEARANCE MATRIX */}
            

            {/* DIGITAL WARDROBE PASSPORT MODAL (Available globally) */}{!['vip', 'dormant'].includes(activeTab) && <CustomerProfileModal {...appState} />}
          </Suspense>
        </div>

        {/* EOD CASH RECONCILIATION MODAL WITH POCKET KHATA INTEGRATION */}
        {showReconModal && (
          <div className="fixed inset-0 bg-slate-950/80 z-[100] flex items-center justify-center p-4 animate-in fade-in">
            <div className={`rounded-2xl p-6 w-full max-w-md shadow-2xl border ${darkMode ? 'bg-[#000000] border-[#1a1a1f] text-white' : 'bg-white border-slate-200 text-slate-800'}`}>
              <div className="flex justify-between items-start mb-2">
                <h3 className={`text-xl font-black flex items-center gap-2 ${darkMode ? 'text-white' : 'text-slate-900'}`}>
                  <Calculator className="w-6 h-6 text-emerald-500" /> Cash Reconciliation
                </h3>
                <button onClick={() => setShowReconModal(false)} className={`p-1.5 rounded-lg ${darkMode ? 'text-slate-400 hover:text-white hover:bg-white/[0.08]' : 'text-slate-400 hover:text-slate-700 hover:bg-slate-100'}`}>
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className={`text-xs mb-4 ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                Physical drawer balance audit automatically factoring Pocket Khata counter expenses.
              </p>

              {/* Tally Breakdown Box */}
              {(() => {
                const systemCashSales = overviewStats?.today?.CashAmount || 0;
                const pettyCashSpent = reconPettyCash?.totalSpent || 0;
                const netExpectedCash = Math.max(0, systemCashSales - pettyCashSpent);
                const counted = parseFloat(countedCashInput) || 0;
                const variance = counted - netExpectedCash;

                return (
                  <div className="space-y-4">
                    <div className={`p-3.5 rounded-xl border space-y-2 text-xs ${darkMode ? 'bg-[#000000] border-[#1a1a1f]' : 'bg-slate-50 border-slate-200'}`}>
                      <div className="flex justify-between items-center">
                        <span className="text-slate-400">System Cash Sales:</span>
                        <span className="font-bold font-mono text-white">{formatCurrency(systemCashSales)}</span>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className="text-amber-400 flex items-center gap-1">☕ Less: Pocket Khata Spent:</span>
                        <span className="font-bold font-mono text-rose-400">- {formatCurrency(pettyCashSpent)}</span>
                      </div>
                      <div className={`pt-2 border-t flex justify-between items-center text-sm font-black ${darkMode ? 'border-[#1a1a1f] text-emerald-400' : 'border-slate-200 text-emerald-600'}`}>
                        <span>Net Expected In Drawer:</span>
                        <span className="font-mono">{formatCurrency(netExpectedCash)}</span>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-bold uppercase tracking-wider mb-1.5 text-slate-400">
                        Physical Cash Counted in Register (₹)
                      </label>
                      <input
                        type="number"
                        step="any"
                        value={countedCashInput}
                        onChange={e => setCountedCashInput(e.target.value)}
                        placeholder="0.00"
                        className={`w-full p-3.5 text-xl font-bold rounded-xl border focus:outline-none focus:ring-2 focus:ring-emerald-500 ${darkMode ? 'bg-[#000000] border-[#1a1a1f] text-white placeholder-slate-500' : 'bg-slate-50 border-slate-200 text-slate-900 placeholder-slate-400'
                          }`}
                        autoFocus
                      />
                    </div>

                    {countedCashInput && (
                      <div className={`p-3 rounded-xl border flex items-center justify-between text-xs font-bold ${Math.abs(variance) < 1
                          ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                          : variance > 0
                            ? 'bg-blue-500/10 border-blue-500/30 text-blue-400'
                            : 'bg-rose-500/10 border-rose-500/30 text-rose-400'
                        }`}>
                        <span>Variance Status:</span>
                        <span className="font-mono">
                          {Math.abs(variance) < 1 ? '✅ Exact Match (₹0)' : variance > 0 ? `▲ Surplus +${formatCurrency(variance)}` : `▼ Shortage ${formatCurrency(variance)}`}
                        </span>
                      </div>
                    )}

                    <div>
                      <label className="block text-xs font-bold uppercase tracking-wider mb-1.5 text-slate-400">
                        Manager Notes (Optional)
                      </label>
                      <textarea
                        value={reconNotes}
                        onChange={e => setReconNotes(e.target.value)}
                        placeholder="Explain reason for any variance..."
                        className={`w-full p-2.5 rounded-xl text-xs border h-20 focus:outline-none focus:ring-2 focus:ring-emerald-500 ${darkMode ? 'bg-[#000000] border-[#1a1a1f] text-white placeholder-slate-500' : 'bg-slate-50 border-slate-200 text-slate-800 placeholder-slate-400'
                          }`}
                      />
                    </div>

                    <div className="flex justify-end gap-3 mt-4">
                      <button
                        onClick={() => setShowReconModal(false)}
                        className={`px-4 py-2 rounded-xl text-xs font-bold transition-colors ${darkMode ? 'text-slate-400 hover:bg-white/[0.08]' : 'text-slate-500 hover:bg-slate-100'}`}
                      >
                        Cancel
                      </button>
                      <button
                        onClick={async () => {
                          try {
                            const res = await axios.post(`${API_BASE}/api/reconciliation/save`, {
                              systemCash: netExpectedCash,
                              countedCash: counted,
                              variance,
                              notes: reconNotes,
                              managerName: 'Store Manager'
                            });
                            setReconData(res.data.record);
                            setShowReconModal(false);
                            alert(`Reconciliation complete. Variance: ₹${variance}`);
                          } catch (e) {
                            alert(e.message);
                          }
                        }}
                        className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-lg shadow-emerald-600/30 transition-all flex items-center gap-2 cursor-pointer"
                      >
                        <CheckCircle2 className="w-4 h-4" /> Confirm & Reconcile
                      </button>
                    </div>
                  </div>
                );
              })()}
            </div>
          </div>
        )}

        {/* EOD WHATSAPP REPORT MODAL */}
        {showEodModal && (
          <div className="fixed inset-0 bg-slate-950/80 z-[100] flex items-center justify-center p-3 sm:p-4 animate-in fade-in">
            <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 sm:p-6 w-full max-w-2xl shadow-2xl border border-slate-200 dark:border-slate-800 space-y-4 max-h-[90vh] overflow-y-auto custom-scrollbar">
              {/* Header */}
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="p-2 bg-amber-500/10 text-amber-600 dark:text-amber-400 rounded-xl">
                      <FileText className="w-5 h-5" />
                    </span>
                    <div>
                      <h3 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white tracking-tight">
                        Store Closing Digest (EOD)
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {dynamicStores?.find(s => s.id === activeStore)?.location || (activeStore === 'DEMO_STORE_001' ? 'Cobb Apparels, Fatehpur Road, Pundri' : 'Cobb Apparels, Opp Gurudwara, Nigdhu')}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-bold px-2.5 py-1 bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800/50 rounded-full flex items-center gap-1">
                    ⏰ Auto Close
                  </span>
                  <button
                    onClick={() => { setShowEodModal(false); setEodSendResult(''); }}
                    className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              {/* Date Selector & Mode Tabs */}
              <div className="flex flex-wrap items-center justify-between gap-2.5 bg-slate-50 dark:bg-slate-800/50 p-2.5 rounded-2xl border border-slate-100 dark:border-slate-800">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <button
                    type="button"
                    onClick={() => {
                      const today = new Date().toISOString().split('T')[0];
                      handleGenerateEodReport(today);
                    }}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${eodSelectedDate === new Date().toISOString().split('T')[0]
                        ? 'bg-blue-600 text-white shadow-xs'
                        : 'bg-white dark:bg-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100'
                      }`}
                  >
                    Today
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const yest = new Date(Date.now() - 86400000).toISOString().split('T')[0];
                      handleGenerateEodReport(yest);
                    }}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${eodSelectedDate === new Date(Date.now() - 86400000).toISOString().split('T')[0]
                        ? 'bg-blue-600 text-white shadow-xs'
                        : 'bg-white dark:bg-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100'
                      }`}
                  >
                    Yesterday
                  </button>
                  <div className="flex items-center gap-1 bg-white dark:bg-slate-700 px-2 py-1 rounded-xl border border-slate-200 dark:border-slate-600">
                    <Calendar className="w-3.5 h-3.5 text-slate-400" />
                    <input
                      type="date"
                      value={eodSelectedDate}
                      onChange={(e) => handleGenerateEodReport(e.target.value)}
                      className="text-xs font-semibold text-slate-700 dark:text-slate-200 bg-transparent focus:outline-none cursor-pointer"
                    />
                  </div>
                </div>

                <div className="flex items-center gap-1 bg-slate-200/70 dark:bg-slate-700/60 p-1 rounded-xl">
                  <button
                    type="button"
                    onClick={() => setEodActiveTab('visual')}
                    className={`px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${eodActiveTab === 'visual'
                        ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-xs'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-800'
                      }`}
                  >
                    📊 Visual Digest
                  </button>
                  <button
                    type="button"
                    onClick={() => setEodActiveTab('text')}
                    className={`px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${eodActiveTab === 'text'
                        ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-xs'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-800'
                      }`}
                  >
                    💬 WhatsApp Text
                  </button>
                </div>
              </div>

              {isLoadingEod ? (
                <div className="py-12 flex flex-col items-center justify-center gap-3">
                  <RefreshCw className="w-6 h-6 text-blue-500 animate-spin" />
                  <p className="text-xs text-slate-500 font-semibold">Compiling store metrics from POS...</p>
                </div>
              ) : eodActiveTab === 'visual' && eodSummaryData ? (
                <div className="space-y-3.5">
                  {/* Hero Total Sales Card */}
                  <div className="p-4 sm:p-5 rounded-2xl bg-gradient-to-br from-indigo-900 via-slate-900 to-slate-950 text-white shadow-lg border border-indigo-500/20 relative overflow-hidden">
                    <div className="absolute top-0 right-0 w-48 h-48 bg-indigo-500/10 rounded-full blur-3xl pointer-events-none" />
                    <div className="relative flex flex-wrap items-center justify-between gap-4">
                      <div>
                        <span className="text-[10px] font-extrabold uppercase tracking-widest text-indigo-300">
                          Total Net Daily Sales
                        </span>
                        <h2 className="text-3xl sm:text-4xl font-black text-emerald-400 tracking-tight mt-0.5">
                          ₹{Number(eodSummaryData.grossSales || 0).toLocaleString('en-IN')}
                        </h2>
                        <p className="text-xs text-slate-400 mt-1">
                          Processed across <strong className="text-white font-bold">{eodSummaryData.billCount || 0} Customer Bills</strong>
                        </p>
                      </div>

                      <div className="flex sm:flex-col items-end gap-1.5 sm:gap-2">
                        <div className="px-3 py-1.5 bg-white/10 rounded-xl border border-white/10 text-right">
                          <span className="text-[9px] uppercase tracking-wider text-slate-300 block">Avg Ticket (ABV)</span>
                          <span className="text-sm font-black text-amber-300">
                            ₹{eodSummaryData.billCount > 0 ? Math.round((eodSummaryData.grossSales || 0) / eodSummaryData.billCount).toLocaleString('en-IN') : 0}
                          </span>
                        </div>
                        {eodSummaryData.discounts > 0 && (
                          <div className="px-3 py-1 bg-amber-500/20 border border-amber-400/30 rounded-lg text-amber-300 text-[11px] font-bold">
                            ₹{Number(eodSummaryData.discounts).toLocaleString('en-IN')} Discounts Given
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* 4-Stat Cards */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {/* Drawer Cash */}
                    <div className="p-3.5 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200/80 dark:border-emerald-800/40">
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-[10px] font-black uppercase tracking-wider text-emerald-700 dark:text-emerald-300 flex items-center gap-1">
                          <Coins className="w-3.5 h-3.5" /> Net Drawer Cash
                        </span>
                        <span className="text-[10px] font-bold text-emerald-600 bg-emerald-100 dark:bg-emerald-900/50 px-1.5 py-0.5 rounded">
                          Expected
                        </span>
                      </div>
                      <div className="text-xl font-black text-emerald-800 dark:text-emerald-200">
                        ₹{Number(eodSummaryData.netExpectedDrawerCash ?? (eodSummaryData.cash || 0)).toLocaleString('en-IN')}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 flex items-center justify-between">
                        <span>Gross Cash: ₹{Number(eodSummaryData.cash || 0).toLocaleString('en-IN')}</span>
                        {eodSummaryData.pettyCashSpent > 0 && (
                          <span className="text-rose-600 font-bold">-₹{Number(eodSummaryData.pettyCashSpent).toLocaleString('en-IN')} Khata</span>
                        )}
                      </div>
                    </div>

                    {/* UPI Online */}
                    <div className="p-3.5 rounded-2xl bg-blue-50/70 dark:bg-blue-950/20 border border-blue-200/80 dark:border-blue-800/40">
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-[10px] font-black uppercase tracking-wider text-blue-700 dark:text-blue-300 flex items-center gap-1">
                          <Smartphone className="w-3.5 h-3.5" /> UPI / QR
                        </span>
                        <span className="text-[10px] font-bold text-blue-600 bg-blue-100 dark:bg-blue-900/50 px-1.5 py-0.5 rounded">
                          Digital
                        </span>
                      </div>
                      <div className="text-xl font-black text-blue-800 dark:text-blue-200">
                        ₹{Number(eodSummaryData.upi || 0).toLocaleString('en-IN')}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                        Instant Bank Credit
                      </div>
                    </div>

                    {/* Card Swipes */}
                    <div className="p-3.5 rounded-2xl bg-purple-50/70 dark:bg-purple-950/20 border border-purple-200/80 dark:border-purple-800/40">
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-[10px] font-black uppercase tracking-wider text-purple-700 dark:text-purple-300 flex items-center gap-1">
                          <CreditCard className="w-3.5 h-3.5" /> Card Swipe
                        </span>
                        <span className="text-[10px] font-bold text-purple-600 bg-purple-100 dark:bg-purple-900/50 px-1.5 py-0.5 rounded">
                          POS
                        </span>
                      </div>
                      <div className="text-xl font-black text-purple-800 dark:text-purple-200">
                        ₹{Number(eodSummaryData.card || 0).toLocaleString('en-IN')}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                        Credit / Debit Terminals
                      </div>
                    </div>
                  </div>

                  {/* Highlights Bar */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="p-3 bg-slate-50 dark:bg-slate-800/40 rounded-xl border border-slate-200/70 dark:border-slate-700/60 flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="p-1.5 bg-amber-500/20 text-amber-600 dark:text-amber-400 rounded-lg">
                          <Trophy className="w-4 h-4" />
                        </span>
                        <div>
                          <span className="text-[10px] font-bold uppercase text-slate-400 block">Best Seller Today</span>
                          <span className="text-xs font-black text-slate-800 dark:text-white">
                            {eodSummaryData.topCategory || 'Apparel'}
                          </span>
                        </div>
                      </div>
                      <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
                        {eodSummaryData.topCategoryUnits || 0} units
                      </span>
                    </div>

                    <div className="p-3 bg-slate-50 dark:bg-slate-800/40 rounded-xl border border-slate-200/70 dark:border-slate-700/60 flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="p-1.5 bg-indigo-500/20 text-indigo-600 dark:text-indigo-400 rounded-lg">
                          <RotateCcw className="w-4 h-4" />
                        </span>
                        <div>
                          <span className="text-[10px] font-bold uppercase text-slate-400 block">Exchanges & Upsell</span>
                          <span className="text-xs font-black text-slate-800 dark:text-white">
                            {eodSummaryData.exchangeBills || 0} Replacement Bills
                          </span>
                        </div>
                      </div>
                      <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400">
                        {Number(eodSummaryData.upsellCollected || 0) >= 0 ? '+' : ''}₹{Number(eodSummaryData.upsellCollected || 0).toLocaleString('en-IN')}
                      </span>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  {/* Recipient list card */}
                  <div className="p-3 bg-slate-50 dark:bg-slate-800/50 rounded-xl border border-slate-200/80 dark:border-slate-700">
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        Configured Store Owners (4 Numbers)
                      </span>
                      <span className="text-[10px] font-semibold text-emerald-600">Active</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5 font-mono text-xs font-bold text-slate-700 dark:text-slate-200">
                      <span className="px-2 py-0.5 bg-white dark:bg-slate-700 rounded border border-slate-200 dark:border-slate-600">9138122820</span>
                      <span className="px-2 py-0.5 bg-white dark:bg-slate-700 rounded border border-slate-200 dark:border-slate-600">8708788707</span>
                      <span className="px-2 py-0.5 bg-white dark:bg-slate-700 rounded border border-slate-200 dark:border-slate-600">9034522000</span>
                      <span className="px-2 py-0.5 bg-white dark:bg-slate-700 rounded border border-slate-200 dark:border-slate-600">9466422821</span>
                    </div>
                  </div>

                  {/* Live Preview textarea */}
                  <textarea
                    value={eodSummaryText}
                    readOnly
                    className="w-full h-56 p-4 bg-slate-950 text-emerald-400 font-mono text-xs rounded-2xl focus:outline-none custom-scrollbar leading-relaxed border border-slate-800"
                  />
                </div>
              )}

              {eodSendResult && (
                <div className={`p-3 rounded-xl text-xs font-semibold ${eodSendResult.startsWith('✅')
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-800'
                    : 'bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200 border border-rose-200 dark:border-rose-800'
                  }`}>
                  {eodSendResult}
                </div>
              )}

              {/* Footer Actions */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  onClick={() => { setShowEodModal(false); setEodSendResult(''); }}
                  className="px-4 py-2.5 text-slate-500 font-bold text-xs rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  Close
                </button>

                <div className="flex items-center gap-2 flex-wrap">
                  {typeof navigator !== 'undefined' && 'share' in navigator && (
                    <button
                      onClick={async () => {
                        try {
                          await navigator.share({
                            title: 'Cobb Store Closing Digest',
                            text: eodSummaryText
                          });
                        } catch (e) { }
                      }}
                      className="px-3.5 py-2.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-700 dark:text-slate-200 rounded-xl font-bold text-xs transition-all flex items-center gap-1.5 cursor-pointer"
                    >
                      <Share2 className="w-4 h-4 text-blue-500" />
                      <span>Share</span>
                    </button>
                  )}

                  <button
                    onClick={() => {
                      navigator.clipboard.writeText(eodSummaryText);
                      setEodCopied(true);
                      setTimeout(() => setEodCopied(false), 2000);
                    }}
                    className="px-4 py-2.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-700 dark:text-slate-200 rounded-xl font-bold text-xs transition-all flex items-center gap-1.5 cursor-pointer"
                  >
                    {eodCopied ? <CheckCircle2 className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                    {eodCopied ? 'Copied!' : 'Copy Text'}
                  </button>

                  <button
                    onClick={handleDispatchEodReport}
                    disabled={isSendingEod}
                    className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold text-xs shadow-md shadow-emerald-600/20 transition-all flex items-center gap-2 disabled:opacity-50 cursor-pointer"
                  >
                    {isSendingEod ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                    <span>{isSendingEod ? 'Dispatching...' : 'Send WhatsApp Closing'}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* BOTTOM NAVIGATION BAR (Android Material Design — MOBILE ONLY) */}
        <div className={`lg:hidden fixed bottom-0 left-0 right-0 z-50 flex items-end justify-around px-2 pb-safe pt-1 ${darkMode
            ? 'bg-[#0d1017] border-t border-white/[0.06] shadow-[0_-8px_24px_rgba(0,0,0,0.4)]'
            : 'bg-white border-t border-slate-200/80 shadow-[0_-4px_20px_rgba(0,0,0,0.06)]'
          }`} style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 20px) + 8px)' }}>

          {/* DASHBOARD */}
          <button
            onClick={() => { setActiveTab('dashboard'); setIsMobileMenuOpen(false); }}
            className="flex flex-col items-center justify-center flex-1 py-1.5 gap-0.5 cursor-pointer group active:scale-95 transition-transform"
          >
            <div className={`flex items-center justify-center w-12 h-7 rounded-full transition-all duration-200 ${activeTab === 'dashboard'
                ? darkMode ? 'bg-indigo-500/20 shadow-[0_0_12px_rgba(99,102,241,0.25)]' : 'bg-indigo-100 shadow-sm'
                : 'bg-transparent'
              }`}>
              <LayoutDashboard className={`w-5 h-5 transition-colors ${activeTab === 'dashboard'
                  ? darkMode ? 'text-indigo-400' : 'text-indigo-600'
                  : darkMode ? 'text-slate-400' : 'text-slate-500'
                }`} />
            </div>
            <span className={`text-[10px] font-bold transition-colors ${activeTab === 'dashboard'
                ? darkMode ? 'text-indigo-400' : 'text-indigo-600'
                : darkMode ? 'text-slate-500' : 'text-slate-400'
              }`}>Dash</span>
          </button>

          {/* SALES */}
          <button
            onClick={() => { setActiveTab('live'); setIsMobileMenuOpen(false); }}
            className="flex flex-col items-center justify-center flex-1 py-1.5 gap-0.5 cursor-pointer group active:scale-95 transition-transform"
          >
            <div className={`flex items-center justify-center w-12 h-7 rounded-full transition-all duration-200 ${activeTab === 'live'
                ? darkMode ? 'bg-blue-500/20 shadow-[0_0_12px_rgba(59,130,246,0.25)]' : 'bg-blue-100 shadow-sm'
                : 'bg-transparent'
              }`}>
              <Receipt className={`w-5 h-5 transition-colors ${activeTab === 'live'
                  ? darkMode ? 'text-blue-400' : 'text-blue-600'
                  : darkMode ? 'text-slate-400' : 'text-slate-500'
                }`} />
            </div>
            <span className={`text-[10px] font-bold transition-colors ${activeTab === 'live'
                ? darkMode ? 'text-blue-400' : 'text-blue-600'
                : darkMode ? 'text-slate-500' : 'text-slate-400'
              }`}>Sales</span>
          </button>

          {/* STOCK */}
          <button
            onClick={() => { setActiveTab('inventory'); setIsMobileMenuOpen(false); }}
            className="flex flex-col items-center justify-center flex-1 py-1.5 gap-0.5 cursor-pointer group active:scale-95 transition-transform"
          >
            <div className={`flex items-center justify-center w-12 h-7 rounded-full transition-all duration-200 ${activeTab === 'inventory'
                ? darkMode ? 'bg-amber-500/20 shadow-[0_0_12px_rgba(245,158,11,0.25)]' : 'bg-amber-100 shadow-sm'
                : 'bg-transparent'
              }`}>
              <Package className={`w-5 h-5 transition-colors ${activeTab === 'inventory'
                  ? darkMode ? 'text-amber-400' : 'text-amber-600'
                  : darkMode ? 'text-slate-400' : 'text-slate-500'
                }`} />
            </div>
            <span className={`text-[10px] font-bold transition-colors ${activeTab === 'inventory'
                ? darkMode ? 'text-amber-400' : 'text-amber-600'
                : darkMode ? 'text-slate-500' : 'text-slate-400'
              }`}>Stock</span>
          </button>

          {/* KHATA */}
          <button
            onClick={() => { setActiveTab('pocket_khata'); setIsMobileMenuOpen(false); }}
            className="flex flex-col items-center justify-center flex-1 py-1.5 gap-0.5 cursor-pointer group active:scale-95 transition-transform"
          >
            <div className={`flex items-center justify-center w-12 h-7 rounded-full transition-all duration-200 ${activeTab === 'pocket_khata'
                ? darkMode ? 'bg-emerald-500/20 shadow-[0_0_12px_rgba(16,185,129,0.25)]' : 'bg-emerald-100 shadow-sm'
                : 'bg-transparent'
              }`}>
              <Wallet className={`w-5 h-5 transition-colors ${activeTab === 'pocket_khata'
                  ? darkMode ? 'text-emerald-400' : 'text-emerald-600'
                  : darkMode ? 'text-slate-400' : 'text-slate-500'
                }`} />
            </div>
            <span className={`text-[10px] font-bold transition-colors ${activeTab === 'pocket_khata'
                ? darkMode ? 'text-emerald-400' : 'text-emerald-600'
                : darkMode ? 'text-slate-500' : 'text-slate-400'
              }`}>Expenses</span>
          </button>

          {/* MORE / MENU */}
          <button
            onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
            className="flex flex-col items-center justify-center flex-1 py-1.5 gap-0.5 cursor-pointer group active:scale-95 transition-transform"
          >
            <div className={`flex items-center justify-center w-12 h-7 rounded-full transition-all duration-200 relative ${isMobileMenuOpen
                ? darkMode ? 'bg-slate-500/20 shadow-[0_0_12px_rgba(148,163,184,0.25)]' : 'bg-slate-200 shadow-sm'
                : 'bg-transparent'
              }`}>
              {isMobileMenuOpen
                ? <X className={`w-5 h-5 ${darkMode ? 'text-slate-300' : 'text-slate-700'}`} />
                : <Menu className={`w-5 h-5 ${darkMode ? 'text-slate-400' : 'text-slate-500'}`} />
              }
            </div>
            <span className={`text-[10px] font-bold transition-colors ${isMobileMenuOpen
                ? darkMode ? 'text-slate-300' : 'text-slate-700'
                : darkMode ? 'text-slate-500' : 'text-slate-400'
              }`}>Menu</span>
          </button>
        </div>

        {/* ESC/POS Thermal Receipt Modal */}
        {thermalModalConfig.isOpen && (
          <Suspense fallback={null}>
            <ThermalReceiptModal
              isOpen={thermalModalConfig.isOpen}
              onClose={closeThermalModal}
              receiptType={thermalModalConfig.receiptType}
              billData={thermalModalConfig.billData}
              alterationData={thermalModalConfig.alterationData}
              exchangeData={thermalModalConfig.exchangeData}
            />
          </Suspense>
        )}

        {/* Real-time Checkout Push Notification Banner (Suppressed on Stock Checker tab) */}
        <CheckoutNotificationToast
          notification={activeTab === 'stock_checker' ? null : activeCheckoutAlert}
          onClose={() => setActiveCheckoutAlert(null)}
          onOpenBill={handleOpenBillFromNotification}
          onOpenEod={() => handleGenerateEodReport()}
        />

        {/* Secret God Mode / Store Boss Easter Egg (Type 'cobb', Ctrl+Shift+C, or Konami Code) */}
        <Suspense fallback={null}>
          <GodModeModal
            overviewStats={overviewStats}
            pnlData={pnlData}
            formatCurrency={formatCurrency}
            darkMode={darkMode}
          />
        </Suspense>

        {/* Handheld Gun Barcode Scanner Modal Window (F3) */}
        {showGunScannerModal && (
          <Suspense fallback={null}>
            <GunScannerModal
              isOpen={showGunScannerModal}
              onClose={() => setShowGunScannerModal(false)}
              API_BASE={API_BASE}
              inventory={inventory}
              liveBills={liveBills}
              activeStore={activeStore}
              formatCurrency={formatCurrency}
              darkMode={darkMode}
              setActiveTab={setActiveTab}
            />
          </Suspense>
        )}
      </Layout>
    </div>
  );
}

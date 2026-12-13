import React, { useState, useEffect, useCallback, useMemo } from 'react';
import axios from 'axios';
import {
  Tag,
  Barcode,
  Plus,
  Trash2,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Search,
  Copy,
  Check,
  Percent,
  DollarSign,
  Package,
  Layers,
  X,
  Printer,
  Sparkles,
  Zap,
  ShoppingBag,
  Clock,
  User,
  Phone,
  ArrowRight,
  Receipt,
  CheckSquare,
  Square,
  ArrowUp,
  ArrowDown,
  ArrowUpDown,
  List,
  LayoutGrid,
  ShieldAlert,
  Truck,
  Scissors,
  Lock,
  ExternalLink,
  Eye,
  FileCheck,
  Briefcase,
  RotateCcw,
  ArrowLeftRight,
  Pencil,
  MessageCircle,
  Download,
  Database
} from 'lucide-react';
const ThermalTagModal = React.lazy(() => import('../ThermalTagModal'));
import PaginationControls, { usePagination } from '../PaginationControls';
const ReportDefectModal = React.lazy(() => import('../ReportDefectModal'));
import { db } from '../../utils/firebase';
import { doc, onSnapshot, setDoc, getDoc, getDocs, collection } from 'firebase/firestore';
import { useAuth } from '../../context/AuthContext';
import { resolveStoreDocId } from '../../utils/storeTarget';
import { triggerDamageSlipPrint, triggerCustomerHoldBagPrint, renderCustomerHoldBagSlipHtml, DEFECT_TYPES } from '../../utils/thermalTagPrinter';

const API_BASE = window.location.protocol === 'app:' || window.location.hostname === 'localhost'
  ? 'http://localhost:5000'
  : window.location.origin;

// Common retail discount presets for B1G2 single-piece sales
// --- Barcode Normalization & Duplication Prevention Helpers ---
export function normalizeBarcode(val) {
  if (!val) return '';
  return String(val).trim().toUpperCase();
}

export function cleanBarcodeDigits(val) {
  const norm = normalizeBarcode(val).replace(/[\s\-_]/g, '');
  if (/^0+$/.test(norm)) return '0';
  return norm.replace(/^0+/, '');
}

export function isBarcodeDuplicate(b1, b2) {
  const s1 = normalizeBarcode(b1);
  const s2 = normalizeBarcode(b2);
  if (!s1 || !s2) return false;
  if (s1 === s2) return true;

  const c1 = cleanBarcodeDigits(b1);
  const c2 = cleanBarcodeDigits(b2);
  if (c1 && c2 && c1 === c2) return true;

  return false;
}

export const TARGET_WHATSAPP_PHONE = '8708788707';

export function generatePendingTagsWhatsAppMessage(items = [], storeName = 'Cobb Apparels') {
  if (!items || items.length === 0) return '';

  const now = new Date();
  const dateStr = now.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  });
  const timeStr = now.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  });

  const totalMrp = items.reduce((sum, t) => sum + (Number(t.mrp) || 0), 0);
  const totalSold = items.reduce((sum, t) => sum + (Number(t.soldPrice) || 0), 0);

  let message = `🏷️ *COBB PENDING TAGS BRIEF*\n`;
  message += `📅 *Date:* ${dateStr}, ${timeStr}\n`;
  message += `📦 *Total Articles:* ${items.length} pcs\n`;
  message += `💰 *Total MRP:* ₹${totalMrp.toLocaleString('en-IN')}`;
  if (totalSold > 0) {
    message += ` | *Cash Realized:* ₹${totalSold.toLocaleString('en-IN')}`;
  }
  message += `\n`;
  message += `━━━━━━━━━━━━━━━━━━━━━\n\n`;

  items.forEach((item, index) => {
    const num = index + 1;
    const barcode = item.barcode || 'N/A';
    const artNo = item.articleNo || 'Standard';
    const artName = item.articleName || item.itemName || 'Garment';
    const size = item.size || 'Free';
    const color = item.color || 'Standard';
    const mrp = Number(item.mrp || 0).toLocaleString('en-IN');
    const sold = Number(item.soldPrice || 0).toLocaleString('en-IN');
    const disc = item.discountPercent ? `${item.discountPercent}% OFF` : '';

    message += `${num}. *Barcode:* \`${barcode}\`\n`;
    message += `   • *Article:* ${artNo} (${artName})\n`;
    message += `   • *Size/Color:* ${size} | ${color}\n`;
    message += `   • *MRP:* ₹${mrp}`;
    if (Number(item.soldPrice) > 0) {
      message += ` | *Sold Price:* ₹${sold}`;
    }
    if (disc) {
      message += ` (${disc})`;
    }
    message += `\n`;

    if (item.holdForCustomer) {
      const cust = item.holdCustomerName || item.customerName || 'Customer';
      const bag = item.holdBagNo ? ` [${item.holdBagNo}]` : '';
      message += `   • *Customer Hold:* ${cust}${bag}\n`;
    } else if (item.customerName) {
      message += `   • *Customer:* ${item.customerName}\n`;
    }

    if (item.salesperson && item.salesperson !== 'Cashier') {
      message += `   • *Staff:* ${item.salesperson}\n`;
    }

    message += `\n`;
  });

  message += `━━━━━━━━━━━━━━━━━━━━━\n`;
  message += `📲 *Target:* +91 ${TARGET_WHATSAPP_PHONE}\n`;
  message += `🏪 *Store:* ${storeName}\n`;

  return message;
}

const DISCOUNT_PRESETS = [
  { label: 'Flat 50%', value: 50 },
  { label: '60% Off', value: 60 },
  { label: '65% Off', value: 65 },
  { label: 'B1G2 Rate (66.7%)', value: 66.67 },
  { label: '70% Off', value: 70 }
];

async function assertApiSuccess(res) {
  if (!res || typeof res.data !== 'object' || !res.data?.success) {
    throw new Error('Local backend unavailable or returned non-JSON response');
  }
  return res;
}

const cloudCatalogCache = new Map();
const CLOUD_CATALOG_CACHE_TTL_MS = 2 * 60 * 1000;

async function getCachedCloudCatalog(storeId) {
  const cached = cloudCatalogCache.get(storeId);
  if (cached && (Date.now() - cached.ts) < CLOUD_CATALOG_CACHE_TTL_MS) {
    return cached;
  }
  const [invSnap, masterSnap, parcelSnap] = await Promise.allSettled([
    getDoc(doc(db, 'stores', storeId, 'data', 'inventory')),
    getDoc(doc(db, 'stores', storeId, 'data', 'inventory_master')),
    getDoc(doc(db, 'stores', storeId, 'data', 'parcels_transit'))
  ]);
  let allItems = [];
  if (invSnap.status === 'fulfilled' && invSnap.value.exists()) {
    const d = invSnap.value.data();
    allItems = allItems.concat(Array.isArray(d) ? d : (d.items || []));
  }
  if (masterSnap.status === 'fulfilled' && masterSnap.value.exists()) {
    const d = masterSnap.value.data();
    allItems = allItems.concat(Array.isArray(d) ? d : (d.items || []));
  }
  let parcels = [];
  if (parcelSnap.status === 'fulfilled' && parcelSnap.value.exists()) {
    const pData = parcelSnap.value.data() || {};
    parcels = Array.isArray(pData.allParcels) ? pData.allParcels : (Array.isArray(pData.activeInTransit) ? pData.activeInTransit : []);
  }
  const entry = { ts: Date.now(), allItems, parcels };
  cloudCatalogCache.set(storeId, entry);
  return entry;
}

async function lookupBarcodeInCloudFallback(q, activeStore) {
  if (!db || !q) return null;
  try {
    const storeId = resolveStoreDocId(activeStore);
    const { allItems, parcels } = await getCachedCloudCatalog(storeId);
    const qLower = q.trim().toLowerCase();
    const match = allItems.find(it => {
      const sku = String(it.SKU || it.barcode || '').trim();
      const art = String(it.ArticleNo || it.articleNo || '').trim().toLowerCase();
      return isBarcodeDuplicate(sku, q) || art === qLower;
    });
    if (match) {
      return {
        barcode: match.SKU || match.barcode || q,
        articleNo: match.ArticleNo || match.articleNo || '',
        itemName: match.ItemName || match.itemName || 'Apparel Item',
        size: match.Size || match.size || 'Free',
        color: match.Color || match.color || 'Standard',
        sectionName: match.ProductType || match.sectionName || match.subSectionName || 'Apparel',
        mrp: Number(match.MRP || match.mrp || 0)
      };
    }

    // Fallback to Goods-In-Transit Challan items (parcels_transit) before MRR syncs to catalog
    for (const p of parcels) {
      for (const it of (p.items || [])) {
        const code = String(it.code || '').trim();
        const art = String(it.article || '').trim().toLowerCase();
        if (isBarcodeDuplicate(code, q) || (art && art === qLower)) {
          return {
            barcode: code || q,
            articleNo: it.article || '',
            itemName: it.desc || 'Apparel (Inbound GIT)',
            size: it.p2 || 'Free',
            color: it.p1 || 'Standard',
            sectionName: 'Apparel',
            mrp: Number(it.mrp || 0)
          };
        }
      }
    }

    return null;
  } catch (e) {
    return null;
  }
}

export default function PendingTagsTab({ darkMode, activeStore = resolveStoreDocId(), setActiveTab, onOpenSpeedBilling, initialSubDesk = 'tags' }) {
  const [tags, setTags] = useState([]);
  const [selectedTagIds, setSelectedTagIds] = useState([]);
  const [summary, setSummary] = useState({
    activeCount: 0,
    billedCount: 0,
    activeMrpValue: 0,
    activeRealizedValue: 0,
    avgDiscountPct: '0.0',
    billedTodayCount: 0
  });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('active'); // 'active' | 'billed' | 'all'
  const [sortBy, setSortBy] = useState('newest'); // 'low_to_high' | 'high_to_low' | 'sold_asc' | 'sold_desc' | 'discount_desc' | 'discount_asc' | 'newest' | 'oldest'
  const [viewMode, setViewMode] = useState('list'); // 'list' | 'grid'
  const [selectedMrpFilter, setSelectedMrpFilter] = useState(null); // null means All MRPs
  const [tripletBreakdownModal, setTripletBreakdownModal] = useState(null);
  const [thermalTagModalData, setThermalTagModalData] = useState(null); // B1G2 Triplet discount review modal
  const [showAddModal, setShowAddModal] = useState(false);
  const [showDefectModal, setShowDefectModal] = useState(false);
  const [whatsAppModal, setWhatsAppModal] = useState(null); // { message, count, phone }
  const [copiedId, setCopiedId] = useState(null);
  const [toast, setToast] = useState(null);
  const [isSyncingDamages, setIsSyncingDamages] = useState(false);
  const [showBackupModal, setShowBackupModal] = useState(false);
  const [backupsList, setBackupsList] = useState([]);
  const [backupsLoading, setBackupsLoading] = useState(false);
  const [backupActionLoading, setBackupActionLoading] = useState(false);

  // --- Bulk Add Multiple Tags State ---
  const [showBulkAddModal, setShowBulkAddModal] = useState(false);
  const [bulkAddMode, setBulkAddMode] = useState('scan'); // 'scan' | 'paste'
  const [bulkAddItems, setBulkAddItems] = useState([]);
  const [bulkAddScanQuery, setBulkAddScanQuery] = useState('');
  const [bulkAddScanLoading, setBulkAddScanLoading] = useState(false);
  const [bulkAddScanError, setBulkAddScanError] = useState('');
  const [bulkAddStagedItem, setBulkAddStagedItem] = useState(null);
  const [bulkAddPasteText, setBulkAddPasteText] = useState('');
  const [bulkAddPasteLoading, setBulkAddPasteLoading] = useState(false);
  const [bulkAddShared, setBulkAddShared] = useState({
    discountPercent: 60,
    salesperson: 'Cashier',
    customerName: '',
    customerPhone: '',
    notes: ''
  });

  // --- Batch Actions State ---
  const [showBatchDiscountModal, setShowBatchDiscountModal] = useState(false);
  const [batchNewDiscount, setBatchNewDiscount] = useState(60);

  // --- Customer Hold Bag History State (persisted for released bags + derived for billed bags) ---
  const [holdBagHistory, setHoldBagHistory] = useState([]);
  const [showHoldHistory, setShowHoldHistory] = useState(false);
  const [editingHoldBag, setEditingHoldBag] = useState(null);
  const [editHoldForm, setEditHoldForm] = useState({ customerName: '', customerPhone: '', bagNo: '', notes: '' });
  const [savingEditBag, setSavingEditBag] = useState(false);
  const [bagPrintPaperSize, setBagPrintPaperSize] = useState('58mm');

  // --- Photo Viewer State (Damage Desk) ---
  const [fullScreenPhoto, setFullScreenPhoto] = useState(null); // { url, item }

  // Form State for Adding Pending Tag
  const [form, setForm] = useState({
    barcode: '',
    articleNo: '',
    articleName: '',
    size: '',
    color: '',
    section: 'Men Apparel',
    mrp: '',
    discountPercent: 60,
    soldPrice: '',
    customerName: '',
    customerPhone: '',
    salesperson: 'Cashier',
    notes: ''
  });
  const [scanQuery, setScanQuery] = useState('');
  const [isSearchingBarcode, setIsSearchingBarcode] = useState(false);
  const [verifiedDbItem, setVerifiedDbItem] = useState(null);
  const [stagedBagItem, setStagedBagItem] = useState(null);
  const [barcodeMatchError, setBarcodeMatchError] = useState('');
  const [posBilledInfo, setPosBilledInfo] = useState(null);
  const [posVerifiedUnbilled, setPosVerifiedUnbilled] = useState(false);

  // --- Exchange / Item Swap State ---
  const [exchangeModal, setExchangeModal] = useState(null); // { tag } or null
  const [exchangeNewBarcode, setExchangeNewBarcode] = useState('');
  const [exchangeNewItem, setExchangeNewItem] = useState(null); // fetched item from quick-scan
  const [exchangeNewSoldPrice, setExchangeNewSoldPrice] = useState('');
  const [exchangeSearching, setExchangeSearching] = useState(false);
  const [exchangeSearchError, setExchangeSearchError] = useState('');
  const [exchangeResult, setExchangeResult] = useState(null); // success banner data

  const findBlockingPendingTag = (tagsList, candidate, posConfirmedAvailable = false) => {
    const q = (candidate || '').trim();
    if (!q || !Array.isArray(tagsList)) return null;
    const activeMatch = tagsList.find(t => t.status === 'active' && isBarcodeDuplicate(t.barcode, q));
    if (activeMatch) return activeMatch;
    if (posConfirmedAvailable) return null;
    return tagsList.find(t => t.status === 'billed' && !t.returnedToStock && isBarcodeDuplicate(t.barcode, q)) || null;
  };

  // Real-time detection of duplicate or already-billed tag in Add Modal
  const duplicateTag = useMemo(() => {
    const candidate = (form.barcode || scanQuery || form.articleNo || '').trim();
    return findBlockingPendingTag(tags, candidate, posVerifiedUnbilled);
  }, [form.barcode, scanQuery, form.articleNo, tags, posVerifiedUnbilled]);
  const duplicateActiveTag = duplicateTag;

  // --- Dedicated Customer Hold Bags State ---
  const [showHoldModal, setShowHoldModal] = useState(false);
  const [showNewBagModal, setShowNewBagModal] = useState(false);
  const [customerBagModalData, setCustomerBagModalData] = useState(null); // Thermal slip review modal
  const [activeCustomerHoldFilter, setActiveCustomerHoldFilter] = useState(null); // null or batchId
  const [holdForm, setHoldForm] = useState({
    customerName: '',
    customerPhone: '',
    bagNo: '',
    notes: ''
  });

  // Dedicated Bulk Scanning State for "+ Customer Hold Bag"
  const [newBagForm, setNewBagForm] = useState({
    customerName: '',
    customerPhone: '',
    bagNo: '',
    notes: ''
  });
  const [newBagScannedItems, setNewBagScannedItems] = useState([]);
  const [newBagScanQuery, setNewBagScanQuery] = useState('');
  const [newBagScanLoading, setNewBagScanLoading] = useState(false);
  const [newBagScanError, setNewBagScanError] = useState('');
  const [savingNewBag, setSavingNewBag] = useState(false);

  // --- Add/Remove Items for Existing Customer Hold Bag ---
  const [bagToAddItemTo, setBagToAddItemTo] = useState(null); // When opening "+ Add Item" modal for an existing bag
  const [itemToRemoveFromBag, setItemToRemoveFromBag] = useState(null); // { item, bag } when confirming removal
  const [addBagTab, setAddBagTab] = useState('scan'); // 'scan' | 'rack'
  const [addBagScanQuery, setAddBagScanQuery] = useState('');
  const [addBagScanLoading, setAddBagScanLoading] = useState(false);
  const [addBagScanError, setAddBagScanError] = useState('');
  const [addBagStagedItem, setAddBagStagedItem] = useState(null);
  const [rackSearchQuery, setRackSearchQuery] = useState('');
  const [bagMutationLoading, setBagMutationLoading] = useState(false);

  // Unassigned active tags currently on general counter rack (eligible to move into customer bags)
  const unassignedRackTags = useMemo(() => {
    return tags.filter(t => t.status === 'active' && !t.holdForCustomer);
  }, [tags]);

  const filteredUnassignedRackTags = useMemo(() => {
    if (!rackSearchQuery.trim()) return unassignedRackTags;
    const q = rackSearchQuery.trim().toLowerCase();
    return unassignedRackTags.filter(t =>
      (t.barcode && t.barcode.toLowerCase().includes(q)) ||
      (t.articleNo && t.articleNo.toLowerCase().includes(q)) ||
      (t.articleName && t.articleName.toLowerCase().includes(q)) ||
      (t.size && t.size.toLowerCase().includes(q))
    );
  }, [unassignedRackTags, rackSearchQuery]);

  // --- Grouped Customer Hold Bags Calculation ---
  const customerHolds = useMemo(() => {
    const active = tags.filter(t => t.status === 'active' && t.holdForCustomer === true);
    const map = {};
    active.forEach(t => {
      const key = t.holdBatchId || ('cust_' + (t.holdCustomerPhone || t.holdCustomerName || 'unnamed'));
      if (!map[key]) {
        map[key] = {
          batchId: key,
          customerName: t.holdCustomerName || t.customerName || 'Valued Customer',
          customerPhone: t.holdCustomerPhone || t.customerPhone || '',
          bagNo: t.holdBagNo || '',
          notes: t.holdNotes || t.notes || '',
          createdAt: t.holdCreatedAt || t.createdAt,
          tags: []
        };
      }
      map[key].tags.push(t);
    });
    return Object.values(map).map(b => ({
      ...b,
      count: b.tags.length,
      totalMrp: b.tags.reduce((s, x) => s + (Number(x.mrp) || 0), 0),
      totalCollected: b.tags.reduce((s, x) => s + (Number(x.soldPrice) || 0), 0)
    })).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  }, [tags]);

  const customerHoldTagsCount = useMemo(() => {
    return tags.filter(t => t.status === 'active' && t.holdForCustomer === true).length;
  }, [tags]);

  const liveBagToAddItemTo = useMemo(() => {
    if (!bagToAddItemTo) return null;
    return customerHolds.find(b => b.batchId === bagToAddItemTo.batchId) || bagToAddItemTo;
  }, [bagToAddItemTo, customerHolds]);

  const openNewHoldBagModal = useCallback(() => {
    setNewBagForm({
      customerName: '',
      customerPhone: '',
      bagNo: `BAG-${customerHolds.length + 1}`,
      notes: ''
    });
    setNewBagScannedItems([]);
    setNewBagScanQuery('');
    setNewBagScanError('');
    setStagedBagItem(null);
    setSavingNewBag(false);
    setShowNewBagModal(true);
  }, [customerHolds.length]);

  // --- Admin Damage & Defect Desk State ---
  const [subDesk, setSubDesk] = useState(initialSubDesk || 'tags'); // 'tags' | 'damages'
  useEffect(() => {
    if (initialSubDesk) setSubDesk(initialSubDesk);
  }, [initialSubDesk]);
  const [damages, setDamages] = useState([]);
  const [damagesSummary, setDamagesSummary] = useState({
    totalCount: 0,
    quarantinedCount: 0,
    quarantinedMrp: 0,
    dispatchedCount: 0,
    settledCount: 0,
    repairedCount: 0
  });
  const [damagesFilter, setDamagesFilter] = useState('quarantine'); // 'quarantine' | 'all' | 'repaired' | 'dispatched_rtv' | 'settled'
  const [damagesSeverityFilter, setDamagesSeverityFilter] = useState('all'); // 'all' | 'minor' | 'major'
  const [damagesSearch, setDamagesSearch] = useState('');
  const [selectedDamageIds, setSelectedDamageIds] = useState([]);
  const [rtvBatchModal, setRtvBatchModal] = useState({ isOpen: false, itemIds: [], transportName: '', destination: 'Cobb Head Office / Factory' });
  const [repairNotesModal, setRepairNotesModal] = useState({ isOpen: false, damage: null, notes: '' });
  const [settleModal, setSettleModal] = useState({ isOpen: false, damage: null, creditNoteNo: '', settledAmount: '', notes: '' });
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState(null);

  // Authenticated Role (Admin, Owner, Manager have mutation rights)
  let currentRole = 'owner';
  let currentUser = null;
  let storeMeta = null;
  try {
    const auth = useAuth();
    if (auth) {
      currentRole = auth.role || auth.user?.role || 'owner';
      currentUser = auth.user;
      const list = Array.isArray(auth.storesList) ? auth.storesList : [];
      storeMeta = list.find(s => s.id === (activeStore === 'ALL' || activeStore === 'STORE_01' ? 'DEMO_STORE_001' : activeStore)) || null;
    }
  } catch (e) {}

  const targetStoreId = resolveStoreDocId(activeStore);

  const activeStoreBrand = storeMeta?.brand || 'GOYAL - HOUSE OF FASHION';
  const activeStoreDisplay = storeMeta?.shortName ? `COBB • ${storeMeta.shortName.toUpperCase()}` : 'COBB STORE';

  // Load persisted released Hold Bag History for this store
  useEffect(() => {
    try {
      const saved = localStorage.getItem(`cobb_hold_bag_history_${targetStoreId}`);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) setHoldBagHistory(parsed);
      }
    } catch (e) {}
  }, [targetStoreId]);

  const appendHoldBagHistory = useCallback((entry) => {
    setHoldBagHistory(prev => {
      const next = [entry, ...prev].slice(0, 50);
      try {
        localStorage.setItem(`cobb_hold_bag_history_${targetStoreId}`, JSON.stringify(next));
      } catch (e) {}
      return next;
    });
  }, [targetStoreId]);

  // Combine persisted released/manual history with billed customer bags derived from live tags
  const combinedHoldBagHistory = useMemo(() => {
    const billedMap = {};
    tags.filter(t => t.status === 'billed' && t.holdForCustomer === true).forEach(t => {
      const key = t.holdBatchId || ('billed_' + (t.holdBagNo || t.holdCustomerName || t.id));
      if (!billedMap[key]) {
        billedMap[key] = {
          batchId: key,
          bagNo: t.holdBagNo || 'BAG',
          customerName: t.holdCustomerName || t.customerName || 'Valued Customer',
          customerPhone: t.holdCustomerPhone || t.customerPhone || '',
          count: 0,
          totalMrp: 0,
          billedAt: t.billedAt || t.resolvedAt || t.updatedAt || t.createdAt,
          billNo: t.billedInBillNo || '',
          action: 'billed'
        };
      }
      billedMap[key].count += 1;
      billedMap[key].totalMrp += (Number(t.mrp) || 0);
    });
    const derivedBilled = Object.values(billedMap);
    const seenKeys = new Set(derivedBilled.map(b => `${b.batchId}|billed`));
    const merged = [
      ...derivedBilled,
      ...holdBagHistory.filter(h => !seenKeys.has(`${h.batchId}|${h.action}`))
    ];
    return merged
      .sort((a, b) => new Date(b.billedAt || b.releasedAt || 0) - new Date(a.billedAt || a.releasedAt || 0))
      .slice(0, 50);
  }, [tags, holdBagHistory]);

  const showToastMsg = (msg, type = 'success') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3500);
  };

  // --- 1-Click Fast Transfer to Zero-Mouse Speed Billing POS ---
  const handleBillInSpeedBilling = (itemsToBill, promo = 'b1g2', customerOverride = null) => {
    if (!itemsToBill || itemsToBill.length === 0) return;

    const cartItems = itemsToBill.map(t => ({
      barcode: t.barcode,
      name: t.articleName || t.articleNo || 'Garment',
      size: t.size || 'M',
      category: t.section || 'Apparel',
      mrp: Number(t.mrp) || 1999,
      qty: 1,
      discountPct: 0,
      discountFlat: 0,
      gstPct: 5,
      stock: 1,
      staff: t.salesperson || 'Cashier',
      pendingTagId: t.id
    }));

    const payload = {
      items: cartItems,
      promo,
      customerName: customerOverride?.name || itemsToBill[0]?.holdCustomerName || itemsToBill[0]?.customerName || 'Walk-in Guest',
      customerPhone: customerOverride?.phone || itemsToBill[0]?.holdCustomerPhone || itemsToBill[0]?.customerPhone || ''
    };

    // 1. Dispatch custom event for active SpeedBillingModal listeners
    window.dispatchEvent(new CustomEvent('cobb_load_speed_billing', { detail: payload }));

    // 2. Call parent callback if passed
    if (typeof onOpenSpeedBilling === 'function') {
      onOpenSpeedBilling(payload);
    } else if (typeof setActiveTab === 'function') {
      setActiveTab('speed_billing');
    }

    showToastMsg(`⚡ Loaded ${cartItems.length} garment(s) into Speed Billing with ${promo.toUpperCase()} offer!`, 'success');
  };

  // --- Open Triplet Breakdown & Discount Preview ---
  const openTripletBreakdown = (items, section = 'General') => {
    if (!items || items.length === 0) return;

    // Sort descending by MRP (highest MRP is the paid piece in B1G2)
    const sorted = [...items].sort((a, b) => (Number(b.mrp) || 0) - (Number(a.mrp) || 0));
    const highestMrp = Number(sorted[0].mrp) || 0;
    const totalMrp = sorted.reduce((s, it) => s + (Number(it.mrp) || 0), 0);
    const totalCollected = sorted.reduce((s, it) => s + (Number(it.soldPrice) || 0), 0);
    const totalDiscount = Math.max(0, totalMrp - highestMrp);
    const overallDiscountPct = totalMrp > 0 ? ((totalDiscount / totalMrp) * 100).toFixed(1) : '0.0';

    // Itemized discount breakdown for each of the 3 articles
    const breakdownItems = sorted.map((item, idx) => {
      const mrp = Number(item.mrp) || 0;
      const isPaid = idx === 0;
      const b1g2DiscFlat = isPaid ? 0 : mrp;
      const b1g2DiscPct = isPaid ? 0 : 100;
      const b1g2Net = isPaid ? mrp : 0;
      
      // Proportional discount across triplet (for GST invoices)
      const propDiscFlat = totalMrp > 0 ? Math.round(mrp * (totalDiscount / totalMrp)) : 0;
      const propNet = mrp - propDiscFlat;

      return {
        ...item,
        isPaid,
        b1g2DiscFlat,
        b1g2DiscPct,
        b1g2Net,
        propDiscFlat,
        propNet,
        tagDiscount: Number(item.discountPercent) || 0,
        tagSoldPrice: Number(item.soldPrice) || 0
      };
    });

    setTripletBreakdownModal({
      section,
      items: breakdownItems,
      totalMrp,
      highestMrp,
      totalDiscount,
      overallDiscountPct,
      totalCollected,
      variance: totalCollected - highestMrp
    });
  };

  const handleMarkTripletBilled = async (items) => {
    if (!items || items.length === 0) return;
    const billNo = window.prompt('Enter Bill No (or leave blank for B1G2-COMBO):', 'B1G2-COMBO');
    if (billNo === null) return;
    try {
      for (const it of items) {
        await handleMarkBilled(it.id, billNo);
      }
      setTripletBreakdownModal(null);
      showToastMsg('All 3 tags in triplet marked as billed in ' + billNo + '!', 'success');
    } catch (err) {
      showToastMsg('Failed to mark triplet billed: ' + err.message, 'error');
    }
  };

  const toggleSelectTag = (id) => {
    setSelectedTagIds(prev =>
      prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
    );
  };

  const clearSelection = () => {
    setSelectedTagIds([]);
  };

  // --- Create Customer Hold from Selected Tags ---
  const handleCreateCustomerHold = async (e) => {
    if (e) e.preventDefault();
    if (!holdForm.customerName.trim()) {
      showToastMsg('Customer Name is required to hold tags', 'error');
      return;
    }
    if (selectedTagIds.length === 0) {
      showToastMsg('Please select at least one tag to hold', 'error');
      return;
    }

    const batchId = 'hold_batch_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5);
    const bagNo = holdForm.bagNo.trim() || `BAG-${customerHolds.length + 1}`;
    const now = new Date().toISOString();

    try {
      try {
        const res = await axios.post(`${API_BASE}/api/pending-tags/create-customer-hold`, {
          tagIds: selectedTagIds,
          customerName: holdForm.customerName.trim(),
          customerPhone: holdForm.customerPhone.trim(),
          bagNo,
          notes: holdForm.notes.trim()
        });
        await assertApiSuccess(res);
        fetchTags();
      } catch (apiErr) {
        if (db) {
          const docRef = doc(db, 'stores', targetStoreId, 'data', 'pending_tags');
          const snap = await getDoc(docRef);
          if (snap.exists()) {
            const list = snap.data().tags || [];
            const updated = list.map(t => selectedTagIds.includes(t.id) ? {
              ...t,
              holdForCustomer: true,
              holdBatchId: batchId,
              holdCustomerName: holdForm.customerName.trim(),
              holdCustomerPhone: holdForm.customerPhone.replace(/[^0-9]/g, '').slice(-10),
              holdBagNo: bagNo,
              holdNotes: holdForm.notes.trim(),
              holdCreatedAt: now,
              updatedAt: now
            } : t);
            await setDoc(docRef, { tags: updated, activeCount: updated.filter(x => x.status === 'active').length, lastUpdated: now }, { merge: true });
            setTags(updated);
          }
        } else {
          throw apiErr;
        }
      }

      showToastMsg(`Held ${selectedTagIds.length} tag(s) for "${holdForm.customerName}" in ${bagNo}!`, 'success');
      setShowHoldModal(false);
      clearSelection();
      setHoldForm({ customerName: '', customerPhone: '', bagNo: '', notes: '' });
      setStatusFilter('holds');
    } catch (err) {
      showToastMsg('Failed to hold tags: ' + (err.response?.data?.error || err.message), 'error');
    }
  };

  // --- Release Customer Hold back to General Rack ---
  const handleReleaseCustomerHold = async (batchId, customerName, batchSnapshot = null) => {
    if (!window.confirm(`Release hold for ${customerName || 'this customer'}? All garments will return to the general pending rack.`)) return false;

    try {
      try {
        const res = await axios.post(`${API_BASE}/api/pending-tags/release-customer-hold`, { holdBatchId: batchId });
        await assertApiSuccess(res);
        fetchTags();
      } catch (apiErr) {
        if (db) {
          const docRef = doc(db, 'stores', targetStoreId, 'data', 'pending_tags');
          const snap = await getDoc(docRef);
          if (snap.exists()) {
            const list = snap.data().tags || [];
            const now = new Date().toISOString();
            const updated = list.map(t => t.holdBatchId === batchId ? {
              ...t,
              holdForCustomer: false,
              holdBatchId: null,
              holdCustomerName: null,
              holdCustomerPhone: null,
              holdBagNo: null,
              holdNotes: null,
              holdCreatedAt: null,
              updatedAt: now
            } : t);
            await setDoc(docRef, { tags: updated, activeCount: updated.filter(x => x.status === 'active').length, lastUpdated: now }, { merge: true });
            setTags(updated);
          }
        } else {
          throw apiErr;
        }
      }

      if (batchSnapshot) {
        appendHoldBagHistory({
          ...batchSnapshot,
          releasedAt: new Date().toISOString(),
          action: 'released'
        });
      }
      showToastMsg('Customer hold released. Garments returned to general rack.', 'success');
      if (activeCustomerHoldFilter === batchId) setActiveCustomerHoldFilter(null);
      return true;
    } catch (err) {
      showToastMsg('Failed to release hold: ' + err.message, 'error');
      return false;
    }
  };

  // --- Edit Customer Hold Bag Details ---
  const openEditHoldBagModal = (bag) => {
    if (!bag) return;
    setEditingHoldBag(bag);
    setEditHoldForm({
      customerName: bag.customerName || '',
      customerPhone: bag.customerPhone || '',
      bagNo: bag.bagNo || '',
      notes: bag.notes || ''
    });
  };

  const handleUpdateCustomerHold = async (e) => {
    if (e) e.preventDefault();
    if (!editingHoldBag || savingEditBag) return;
    if (!editHoldForm.customerName.trim()) {
      showToastMsg('Customer Name is required', 'error');
      return;
    }

    setSavingEditBag(true);
    const now = new Date().toISOString();
    const cleanName = editHoldForm.customerName.trim();
    const cleanPhone = editHoldForm.customerPhone.replace(/[^0-9]/g, '').slice(-10);
    const cleanBagNo = editHoldForm.bagNo.trim();
    const cleanNotes = editHoldForm.notes.trim();

    try {
      try {
        const res = await axios.post(`${API_BASE}/api/pending-tags/update-customer-hold`, {
          holdBatchId: editingHoldBag.batchId,
          customerName: cleanName,
          customerPhone: cleanPhone,
          bagNo: cleanBagNo,
          notes: cleanNotes
        });
        await assertApiSuccess(res);
        await fetchTags();
      } catch (apiErr) {
        if (db) {
          const docRef = doc(db, 'stores', targetStoreId, 'data', 'pending_tags');
          const snap = await getDoc(docRef);
          if (snap.exists()) {
            const list = snap.data().tags || [];
            const updated = list.map(t => (t.holdBatchId === editingHoldBag.batchId && t.status === 'active') ? {
              ...t,
              holdForCustomer: true,
              holdCustomerName: cleanName,
              holdCustomerPhone: cleanPhone,
              holdBagNo: cleanBagNo,
              holdNotes: cleanNotes,
              customerName: cleanName,
              customerPhone: cleanPhone,
              notes: cleanNotes,
              updatedAt: now
            } : t);
            await setDoc(docRef, { tags: updated, activeCount: updated.filter(x => x.status === 'active').length, lastUpdated: now }, { merge: true });
            setTags(updated);
          }
        } else {
          throw apiErr;
        }
      }

      showToastMsg(`Updated ${cleanBagNo || 'Hold Bag'} for ${cleanName}!`, 'success');
      setEditingHoldBag(null);
    } catch (err) {
      showToastMsg('Failed to update hold bag: ' + (err.response?.data?.error || err.message), 'error');
    } finally {
      setSavingEditBag(false);
    }
  };

  // --- Send Polite Customer Hold WhatsApp Reminder / Bag Summary ---
  const handleWhatsAppHoldCustomer = (bag) => {
    const cleanPhone = String(bag?.customerPhone || '').replace(/[^0-9]/g, '').slice(-10);
    if (cleanPhone.length !== 10) {
      showToastMsg('Please add a valid 10-digit customer mobile number first (use Edit Bag).', 'error');
      return;
    }
    const itemsText = (bag.tags || [])
      .map((t, i) => `${i + 1}. *${t.articleName || t.articleNo}* (Size ${t.size || 'Free'}) — MRP ₹${Number(t.mrp || 0).toLocaleString('en-IN')}`)
      .join('\n');
    const message =
      `Hello *${bag.customerName || 'Valued Guest'}*! 👋\n\n` +
      `Your *${bag.bagNo ? `Bag #${bag.bagNo}` : 'Customer Hold Bag'}* (${bag.count} garment${bag.count > 1 ? 's' : ''}) is safely reserved at *${activeStoreDisplay}*:\n\n` +
      `${itemsText}\n\n` +
      `💰 *Total MRP:* ₹${Number(bag.totalMrp || 0).toLocaleString('en-IN')}\n` +
      `Let us know whenever you're ready for checkout or trial! 😊`;

    try {
      navigator.clipboard?.writeText(message).catch(() => {});
    } catch (e) {}
    try {
      window.open(`https://wa.me/91${cleanPhone}?text=${encodeURIComponent(message)}`, '_blank');
    } catch (e) {}
    showToastMsg(`Opened WhatsApp for ${bag.customerName} (${cleanPhone}) & copied summary!`, 'success');
  };

  // --- Bill All Tags in Customer Hold ---
  const handleBillCustomerHold = async (batch, mode = 'speed_billing') => {
    if (!batch || !batch.tags || batch.tags.length === 0) return;

    if (mode === 'speed_billing') {
      handleBillInSpeedBilling(batch.tags, 'b1g2', {
        name: batch.customerName,
        phone: batch.customerPhone
      });
      return;
    }

    const billNo = window.prompt(`Enter RPD / POS Bill No for ${batch.customerName}'s hold:`, 'HOLD-' + (batch.bagNo || 'COMBO'));
    if (billNo === null || !billNo.trim()) return;

    try {
      try {
        const res = await axios.post(`${API_BASE}/api/pending-tags/bill-customer-hold`, {
          holdBatchId: batch.batchId,
          billNo: billNo.trim()
        });
        await assertApiSuccess(res);
        fetchTags();
      } catch (apiErr) {
        if (db) {
          const docRef = doc(db, 'stores', targetStoreId, 'data', 'pending_tags');
          const snap = await getDoc(docRef);
          if (snap.exists()) {
            const list = snap.data().tags || [];
            const now = new Date().toISOString();
            const updated = list.map(t => (t.holdBatchId === batch.batchId && t.status === 'active') ? {
              ...t,
              status: 'billed',
              billedInBillNo: billNo.trim(),
              billedAt: now,
              autoResolved: false,
              resolvedAt: now,
              updatedAt: now
            } : t);
            await setDoc(docRef, { tags: updated, activeCount: updated.filter(x => x.status === 'active').length, lastUpdated: now }, { merge: true });
            setTags(updated);
          }
        } else {
          throw apiErr;
        }
      }

      appendHoldBagHistory({
        ...batch,
        billNo: billNo.trim(),
        billedAt: new Date().toISOString(),
        action: 'billed'
      });
      showToastMsg(`Marked ${batch.tags.length} tag(s) as billed in ${billNo.trim()}!`, 'success');
    } catch (err) {
      showToastMsg('Failed to bill hold: ' + err.message, 'error');
    }
  };

  // --- Step 1: Rapid Scanner & DB Detail Retrieval for Customer Hold Bag ---
  const handleFetchItemForNewBag = async (e) => {
    if (e) e.preventDefault();
    const candidate = newBagScanQuery.trim();
    if (!candidate) return;

    if (newBagScannedItems.some(it => isBarcodeDuplicate(it.barcode, candidate))) {
      setNewBagScanError(`This barcode (${candidate}) has already been added to this bag!`);
      return;
    }

    const activeExisting = tags.find(t => t.status === 'active' && isBarcodeDuplicate(t.barcode, candidate));
    if (activeExisting) {
      if (activeExisting.holdForCustomer) {
        const holder = activeExisting.holdCustomerName || 'another customer';
        const bagLabel = activeExisting.holdBagNo ? `Bag #${activeExisting.holdBagNo}` : 'another hold bag';
        setNewBagScanError(`Already Held: Barcode "${candidate}" is currently in ${bagLabel} (${holder})!`);
        return;
      }

      // Existing general counter rack tag: auto-pull straight into this new customer hold bag
      const rackBagItem = {
        id: 'rack_' + activeExisting.id,
        existingRackTagId: activeExisting.id,
        fromRack: true,
        barcode: activeExisting.barcode || candidate,
        articleNo: activeExisting.articleNo || candidate,
        articleName: activeExisting.articleName || 'Cobb Apparel Item',
        size: activeExisting.size || 'Free',
        color: activeExisting.color || 'Standard',
        section: activeExisting.section || 'Men Apparel',
        mrp: Number(activeExisting.mrp) || 0,
        discountPercent: Number(activeExisting.discountPercent) || 60,
        soldPrice: Number(activeExisting.soldPrice) || 0,
        salesperson: activeExisting.salesperson || 'Floor Staff',
        fromDb: true
      };
      setNewBagScannedItems(prev => [rackBagItem, ...prev]);
      setStagedBagItem(null);
      setNewBagScanQuery('');
      setNewBagScanError('');
      showToastMsg(`Pulled rack garment "${rackBagItem.articleName}" (${rackBagItem.size}) into bag!`, 'success');
      return;
    }
    const unreturnedBilled = tags.find(t => t.status === 'billed' && !t.returnedToStock && isBarcodeDuplicate(t.barcode, candidate));

    setNewBagScanLoading(true);
    setNewBagScanError('');
    setStagedBagItem(null);

    try {
      let matchedData = null;
      let posVerifiedForBag = false;
      try {
        const res = await axios.get(`${API_BASE}/api/inventory/quick-scan?q=${encodeURIComponent(candidate)}&mode=single`, { timeout: 12000 });
        if (res.data?.isBilled || res.data?.variants?.[0]?.isBilled) {
          const bInfo = res.data?.billedInfo || res.data?.variants?.[0]?.billedInfo;
          setNewBagScanError(`Already Billed in POS: Barcode "${candidate}" was billed in Bill #${bInfo?.billNo || 'POS-BILL'}! Cannot add an already billed garment.`);
          return;
        }
        if (res.data?.success && res.data.variants && res.data.variants.length > 0) {
          matchedData = res.data.variants.find(v => isBarcodeDuplicate(v.barcode, candidate)) || res.data.variants[0];
          posVerifiedForBag = !matchedData?.isBilled;
        } else if (res.data?.success && res.data.data) {
          matchedData = res.data.data;
          posVerifiedForBag = !matchedData?.isBilled;
        }
      } catch (err) {
        if (!unreturnedBilled) {
          matchedData = await lookupBarcodeInCloudFallback(candidate, activeStore);
        }
      }
      if (unreturnedBilled && !posVerifiedForBag) {
        setNewBagScanError(`Already Billed: Barcode "${candidate}" was already billed in POS (${unreturnedBilled.billedInBillNo ? 'Bill #' + unreturnedBilled.billedInBillNo : 'Billed'} • ${unreturnedBilled.articleName})! Cannot hold an already billed garment.`);
        return;
      }
      if (!matchedData) {
        matchedData = await lookupBarcodeInCloudFallback(candidate, activeStore);
      }

      const mrpVal = Number(matchedData?.mrp || 2999);
      const discVal = 60;
      const soldVal = Math.round(mrpVal * (1 - discVal / 100));

      const staged = {
        id: 'new_item_' + Date.now() + '_' + Math.random().toString(36).substr(2, 4),
        barcode: matchedData?.barcode || candidate,
        articleNo: matchedData?.articleNo || candidate,
        articleName: matchedData?.itemName || 'Cobb Apparel Item',
        size: matchedData?.size || 'Free',
        color: matchedData?.color || 'Standard',
        section: matchedData?.sectionName || matchedData?.subSectionName || 'Men Apparel',
        mrp: mrpVal,
        discountPercent: discVal,
        soldPrice: soldVal,
        salesperson: 'Floor Staff',
        fromDb: !!matchedData
      };

      if (matchedData) {
        // Auto-add verified DB item directly to the bag for fast 1-step scanning
        setNewBagScannedItems(prev => [staged, ...prev]);
        setStagedBagItem(null);
        setNewBagScanQuery('');
        setNewBagScanError('');
        showToastMsg(`Added ${staged.articleName} (${staged.size}) • ₹${mrpVal} to bag!`, 'success');
      } else {
        // Unknown barcode: pause on review card so staff can verify before adding
        setStagedBagItem(staged);
        setNewBagScanError(`Notice: Item not found in catalog for "${candidate}". Verify details below and click "+ Add to Customer Bag".`);
      }
    } catch (err) {
      setNewBagScanError('Error searching database: ' + err.message);
    } finally {
      setNewBagScanLoading(false);
    }
  };

  // --- Step 2: Add Staged Item into Customer Hold Bag after Details are Retrieved ---
  const handleAddStagedItemToBag = () => {
    if (!stagedBagItem) return;
    setNewBagScannedItems(prev => [stagedBagItem, ...prev]);
    showToastMsg(`Added ${stagedBagItem.articleName} (${stagedBagItem.size}) to customer bag!`, 'success');
    setStagedBagItem(null);
    setNewBagScanQuery('');
    setNewBagScanError('');
  };

  // Legacy fallback alias for form submission
  const handleScanItemIntoNewBag = handleFetchItemForNewBag;

  const handleRemoveItemFromNewBag = (id) => {
    setNewBagScannedItems(prev => prev.filter(it => it.id !== id));
  };

  // --- Save All Scanned Items as Customer Hold Bag (Atomic Batch) ---
  const handleSaveNewCustomerBag = async () => {
    if (savingNewBag) return;
    if (!newBagForm.customerName.trim()) {
      setNewBagScanError('Customer Name is required! Please enter the customer name above.');
      return;
    }
    if (newBagScannedItems.length === 0) {
      setNewBagScanError('Please scan at least one garment into the bag!');
      return;
    }
    if (stagedBagItem) {
      setNewBagScanError(`You have an unconfirmed item (${stagedBagItem.barcode}) below. Click "+ Add to Customer Bag" or "Cancel" before saving.`);
      return;
    }

    const batchId = 'hold_batch_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5);
    const bagNo = newBagForm.bagNo.trim() || `BAG-${customerHolds.length + 1}`;
    const cleanPhone = newBagForm.customerPhone.replace(/[^0-9]/g, '').slice(-10);
    const now = new Date().toISOString();

    const sharedHoldMeta = {
      customerName: newBagForm.customerName.trim(),
      customerPhone: cleanPhone,
      salesperson: 'Floor Staff',
      notes: newBagForm.notes.trim(),
      holdForCustomer: true,
      holdBatchId: batchId,
      holdCustomerName: newBagForm.customerName.trim(),
      holdCustomerPhone: cleanPhone,
      holdBagNo: bagNo,
      holdNotes: newBagForm.notes.trim(),
      holdCreatedAt: now
    };

    const existingRackTagIds = newBagScannedItems
      .filter(it => it.existingRackTagId)
      .map(it => it.existingRackTagId);
    const newItemsToCreate = newBagScannedItems
      .filter(it => !it.existingRackTagId)
      .map(item => ({
        barcode: item.barcode,
        articleNo: item.articleNo,
        articleName: item.articleName,
        size: item.size,
        color: item.color,
        section: item.section,
        mrp: item.mrp,
        discountPercent: item.discountPercent,
        soldPrice: item.soldPrice
      }));

    setSavingNewBag(true);
    setNewBagScanError('');

    try {
      try {
        const res = await axios.post(`${API_BASE}/api/pending-tags/batch-add`, {
          items: newItemsToCreate,
          existingRackTagIds,
          shared: sharedHoldMeta
        });
        await assertApiSuccess(res);
      } catch (apiErr) {
        if (apiErr.response?.status === 409 || apiErr.response?.data?.duplicate || apiErr.response?.data?.billed) {
          throw apiErr;
        }
        if (db) {
          const docRef = doc(db, 'stores', targetStoreId, 'data', 'pending_tags');
          const snap = await getDoc(docRef);
          const curTags = snap.exists() ? (snap.data().tags || []) : [];
          let updated = curTags.map(t => existingRackTagIds.includes(t.id) ? {
            ...t,
            ...sharedHoldMeta,
            updatedAt: now
          } : t);

          const addedEntries = newItemsToCreate.map(item => ({
            id: 'ptag_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6),
            ...item,
            ...sharedHoldMeta,
            status: 'active',
            createdAt: now,
            updatedAt: now,
            date: now.split('T')[0]
          }));
          updated = [...addedEntries, ...updated];

          await setDoc(docRef, {
            tags: updated,
            activeCount: updated.filter(t => t.status === 'active').length,
            lastUpdated: now
          }, { merge: true });
          setTags(updated);
        } else {
          throw apiErr;
        }
      }

      await fetchTags();
      showToastMsg(`Created ${bagNo} for ${newBagForm.customerName.trim()} with ${newBagScannedItems.length} garment(s)!`, 'success');
      setShowNewBagModal(false);
      setNewBagScannedItems([]);
      setStagedBagItem(null);
      setNewBagScanQuery('');
      setNewBagForm({ customerName: '', customerPhone: '', bagNo: '', notes: '' });
      setStatusFilter('holds');
    } catch (err) {
      setNewBagScanError('Failed to save bag: ' + (err.response?.data?.error || err.message));
    } finally {
      setSavingNewBag(false);
    }
  };

  // --- Remove Item from Customer Bag (Release to Counter or Delete Completely) ---
  const handleRemoveItemFromBag = async (item, bag, mode = 'release') => {
    if (!item || !bag) return;
    setBagMutationLoading(true);
    const now = new Date().toISOString();

    try {
      if (mode === 'release') {
        try {
          const res = await axios.post(`${API_BASE}/api/pending-tags/release-customer-hold`, {
            tagIds: [item.id]
          });
          await assertApiSuccess(res);
        } catch (apiErr) {
          if (db) {
            const docRef = doc(db, 'stores', targetStoreId, 'data', 'pending_tags');
            const snap = await getDoc(docRef);
            if (snap.exists()) {
              const list = snap.data().tags || [];
              const updated = list.map(t => t.id === item.id ? {
                ...t,
                holdForCustomer: false,
                holdBatchId: null,
                holdCustomerName: null,
                holdCustomerPhone: null,
                holdBagNo: null,
                holdNotes: null,
                holdCreatedAt: null,
                updatedAt: now
              } : t);
              await setDoc(docRef, { tags: updated, activeCount: updated.filter(x => x.status === 'active').length, lastUpdated: now }, { merge: true });
              setTags(updated);
            }
          } else {
            throw apiErr;
          }
        }
        showToastMsg(`Released "${item.articleName || item.barcode}" back to counter rack!`, 'success');
      } else {
        try {
          const res = await axios.delete(`${API_BASE}/api/pending-tags/${item.id}`);
          await assertApiSuccess(res);
        } catch (apiErr) {
          if (db) {
            const docRef = doc(db, 'stores', targetStoreId, 'data', 'pending_tags');
            const snap = await getDoc(docRef);
            if (snap.exists()) {
              const list = snap.data().tags || [];
              const updated = list.filter(t => t.id !== item.id);
              await setDoc(docRef, { tags: updated, activeCount: updated.filter(x => x.status === 'active').length, lastUpdated: now }, { merge: true });
              setTags(updated);
            }
          } else {
            throw apiErr;
          }
        }
        showToastMsg(`Deleted tag "${item.barcode}" permanently.`, 'success');
      }

      fetchTags();
      setItemToRemoveFromBag(null);
    } catch (err) {
      showToastMsg(`Action failed: ${err.message}`, 'error');
    } finally {
      setBagMutationLoading(false);
    }
  };

  // --- Shared helper: commit a scanned/staged garment into an existing Customer Hold Bag ---
  const commitItemToExistingBag = async (itemData, targetBag) => {
    if (!itemData || !targetBag) return;
    setBagMutationLoading(true);
    setAddBagScanError('');
    const now = new Date().toISOString();

    try {
      if (itemData.existingRackTagId) {
        await handleAssignRackTagToExistingBag(itemData, targetBag);
        setAddBagStagedItem(null);
        setAddBagScanQuery('');
        return;
      }

      const payload = {
        barcode: itemData.barcode,
        articleNo: itemData.articleNo,
        articleName: itemData.articleName,
        size: itemData.size,
        color: itemData.color,
        section: itemData.section,
        mrp: itemData.mrp,
        discountPercent: itemData.discountPercent,
        soldPrice: itemData.soldPrice,
        customerName: targetBag.customerName,
        customerPhone: targetBag.customerPhone,
        salesperson: 'Floor Staff',
        notes: targetBag.notes,
        holdForCustomer: true,
        holdBatchId: targetBag.batchId,
        holdCustomerName: targetBag.customerName,
        holdCustomerPhone: targetBag.customerPhone,
        holdBagNo: targetBag.bagNo,
        holdNotes: targetBag.notes,
        holdCreatedAt: targetBag.createdAt || now
      };

      try {
        const res = await axios.post(`${API_BASE}/api/pending-tags/add`, payload);
        await assertApiSuccess(res);
      } catch (apiErr) {
        if (apiErr.response?.status === 409 || apiErr.response?.data?.duplicate || apiErr.response?.data?.billed) {
          throw apiErr;
        }
        if (db) {
          const docRef = doc(db, 'stores', targetStoreId, 'data', 'pending_tags');
          const snap = await getDoc(docRef);
          const curTags = snap.exists() ? (snap.data().tags || []) : [];
          const newEntry = {
            id: 'ptag_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6),
            ...payload,
            status: 'active',
            createdAt: now,
            updatedAt: now,
            date: now.split('T')[0]
          };
          const updated = [...curTags, newEntry];
          await setDoc(docRef, {
            tags: updated,
            activeCount: updated.filter(t => t.status === 'active').length,
            lastUpdated: now
          }, { merge: true });
          setTags(updated);
        } else {
          throw apiErr;
        }
      }

      await fetchTags();
      showToastMsg(`Added "${itemData.articleName}" to ${targetBag.customerName}'s bag!`, 'success');
      setAddBagStagedItem(null);
      setAddBagScanQuery('');
    } catch (err) {
      setAddBagScanError('Failed to add garment: ' + (err.response?.data?.error || err.message));
    } finally {
      setBagMutationLoading(false);
    }
  };

  // --- Scan New Garment for an Existing Customer Bag ---
  const handleScanItemForExistingBag = async (e) => {
    if (e) e.preventDefault();
    const targetBag = liveBagToAddItemTo;
    if (!targetBag) return;
    const candidate = addBagScanQuery.trim();
    if (!candidate) return;

    if (targetBag.tags.some(it => isBarcodeDuplicate(it.barcode, candidate))) {
      setAddBagScanError(`This barcode (${candidate}) is already in this customer bag!`);
      return;
    }

    const activeExisting = tags.find(t => t.status === 'active' && isBarcodeDuplicate(t.barcode, candidate));
    if (activeExisting) {
      if (activeExisting.holdForCustomer && activeExisting.holdBatchId !== targetBag.batchId) {
        const holder = activeExisting.holdCustomerName || 'another customer';
        const bagLabel = activeExisting.holdBagNo ? `Bag #${activeExisting.holdBagNo}` : 'another hold bag';
        setAddBagScanError(`Already Held: Barcode "${candidate}" is currently in ${bagLabel} (${holder})!`);
        return;
      }
      if (!activeExisting.holdForCustomer) {
        await commitItemToExistingBag({ ...activeExisting, existingRackTagId: activeExisting.id }, targetBag);
        return;
      }
    }

    setAddBagScanLoading(true);
    setAddBagScanError('');
    setAddBagStagedItem(null);

    try {
      let matchedData = null;
      try {
        const res = await axios.get(`${API_BASE}/api/inventory/quick-scan?q=${encodeURIComponent(candidate)}&mode=single`, { timeout: 12000 });
        if (res.data?.isBilled || res.data?.variants?.[0]?.isBilled) {
          const bInfo = res.data?.billedInfo || res.data?.variants?.[0]?.billedInfo;
          setAddBagScanError(`Already Billed in POS: Barcode "${candidate}" was billed in Bill #${bInfo?.billNo || 'POS-BILL'}! Cannot add an already billed garment.`);
          return;
        }
        if (res.data?.success && res.data.variants && res.data.variants.length > 0) {
          matchedData = res.data.variants.find(v => isBarcodeDuplicate(v.barcode, candidate)) || res.data.variants[0];
        } else if (res.data?.success && res.data.data) {
          matchedData = res.data.data;
        }
      } catch (err) {
        matchedData = await lookupBarcodeInCloudFallback(candidate, activeStore);
      }
      if (!matchedData) {
        matchedData = await lookupBarcodeInCloudFallback(candidate, activeStore);
      }

      const mrpVal = Number(matchedData?.mrp || 2999);
      const discVal = 60;
      const soldVal = Math.round(mrpVal * (1 - discVal / 100));

      const staged = {
        barcode: matchedData?.barcode || candidate,
        articleNo: matchedData?.articleNo || candidate,
        articleName: matchedData?.itemName || 'Cobb Apparel Item',
        size: matchedData?.size || 'Free',
        color: matchedData?.color || 'Standard',
        section: matchedData?.sectionName || matchedData?.subSectionName || 'Men Apparel',
        mrp: mrpVal,
        discountPercent: discVal,
        soldPrice: soldVal,
        salesperson: 'Floor Staff',
        fromDb: !!matchedData
      };

      if (matchedData) {
        await commitItemToExistingBag(staged, targetBag);
      } else {
        setAddBagStagedItem(staged);
        setAddBagScanError(`Notice: Item not in catalog for "${candidate}". Details estimated below. Click "+ Confirm & Add" to proceed.`);
      }
    } catch (err) {
      setAddBagScanError('Error searching inventory: ' + err.message);
    } finally {
      setAddBagScanLoading(false);
    }
  };

  // --- Add Staged Scanned Item to Existing Customer Bag ---
  const handleAddStagedItemToExistingBag = async () => {
    await commitItemToExistingBag(addBagStagedItem, liveBagToAddItemTo);
  };

  // --- Assign Existing Rack Tag into Customer Bag ---
  const handleAssignRackTagToExistingBag = async (rackTag, bag) => {
    if (!rackTag || !bag) return;
    setBagMutationLoading(true);
    const now = new Date().toISOString();
    const targetTagId = rackTag.id || rackTag.existingRackTagId;

    try {
      try {
        const res = await axios.post(`${API_BASE}/api/pending-tags/create-customer-hold`, {
          tagIds: [targetTagId],
          customerName: bag.customerName,
          customerPhone: bag.customerPhone,
          bagNo: bag.bagNo,
          notes: bag.notes,
          holdBatchId: bag.batchId
        });
        await assertApiSuccess(res);
      } catch (apiErr) {
        if (db) {
          const docRef = doc(db, 'stores', targetStoreId, 'data', 'pending_tags');
          const snap = await getDoc(docRef);
          if (snap.exists()) {
            const list = snap.data().tags || [];
            const updated = list.map(t => t.id === targetTagId ? {
              ...t,
              holdForCustomer: true,
              holdBatchId: bag.batchId,
              holdCustomerName: bag.customerName,
              holdCustomerPhone: bag.customerPhone,
              holdBagNo: bag.bagNo,
              holdNotes: bag.notes,
              holdCreatedAt: bag.createdAt || now,
              updatedAt: now
            } : t);
            await setDoc(docRef, { tags: updated, activeCount: updated.filter(x => x.status === 'active').length, lastUpdated: now }, { merge: true });
            setTags(updated);
          }
        } else {
          throw apiErr;
        }
      }

      fetchTags();
      showToastMsg(`Added "${rackTag.articleName || rackTag.barcode}" into ${bag.customerName}'s bag!`, 'success');
    } catch (err) {
      showToastMsg('Failed to add rack tag: ' + err.message, 'error');
    } finally {
      setBagMutationLoading(false);
    }
  };

  // --- 1. Fetch from Local Backend API (with Cloud Firestore Fallback & Transparent Sync Report) ---
  const fetchTags = useCallback(async (isManual = false) => {
    if (isManual) setRefreshing(true);
    try {
      const url = isManual
        ? `${API_BASE}/api/pending-tags?sync=true`
        : `${API_BASE}/api/pending-tags`;
      const res = await axios.get(url);
      if (res.data?.success) {
        setTags(res.data.tags || []);
        if (res.data.summary) setSummary(res.data.summary);

        if (isManual && res.data.syncReport) {
          const sr = res.data.syncReport;
          const parts = [];
          if (sr.mergedFromCloudCount > 0) parts.push(`recovered ${sr.mergedFromCloudCount} from cloud`);
          if (sr.restoredCount > 0) parts.push(`restored ${sr.restoredCount} cancelled POS bill(s)`);
          if (sr.resolvedCount > 0) {
            const details = sr.resolvedTags.slice(0, 3).map(r => `${r.barcode}→${r.billNo}`).join(', ');
            parts.push(`${sr.resolvedCount} billed in POS (${details})`);
          }
          if (parts.length > 0) {
            showToastMsg(`POS Sync: ${parts.join(' • ')}. Active count: ${sr.activeCountAfter}.`, 'success');
          } else {
            showToastMsg(`POS Sync Verified: Checked ${sr.checkedActiveCount} active tag(s) — 0 billed, all ${sr.activeCountAfter} safe!`, 'success');
          }
        } else if (isManual) {
          showToastMsg('Synced with POS database successfully!', 'success');
        }
        return;
      }
      throw new Error('Non-JSON backend response');
    } catch (e) {
      console.warn('[PendingTagsTab] Local API fetch warning:', e.message);
      if (db) {
        try {
          const snap = await getDoc(doc(db, 'stores', targetStoreId, 'data', 'pending_tags'));
          if (snap.exists() && Array.isArray(snap.data().tags)) {
            const cloudList = snap.data().tags;
            setTags(cloudList);
            const active = cloudList.filter(t => t.status === 'active');
            const billed = cloudList.filter(t => t.status === 'billed');
            const activeMrp = active.reduce((s, t) => s + (Number(t.mrp) || 0), 0);
            const activeReal = active.reduce((s, t) => s + (Number(t.soldPrice) || 0), 0);
            const avgDisc = active.length > 0
              ? (active.reduce((s, t) => s + (Number(t.discountPercent) || 0), 0) / active.length).toFixed(1)
              : '0.0';
            setSummary(prev => ({
              ...prev,
              activeCount: active.length,
              billedCount: billed.length,
              activeMrpValue: activeMrp,
              activeRealizedValue: activeReal,
              avgDiscountPct: avgDisc
            }));
            if (isManual) {
              showToastMsg(`Cloud Sync: Loaded ${active.length} active tag(s) from Firestore.`, 'success');
            }
          }
        } catch (cloudErr) { }
      }
    } finally {
      setLoading(false);
      if (isManual) setRefreshing(false);
    }
  }, [targetStoreId]);

  // Poll backend every 45s (with document.hidden guard)
  useEffect(() => {
    fetchTags();
    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      fetchTags();
    }, 45000);
    return () => clearInterval(interval);
  }, [fetchTags]);

  // --- 2. Real-Time Cloud Firestore Sync (Guarantees Phone Link Support) ---
  useEffect(() => {
    let unsubscribe = null;
    if (db) {
      try {
        const docRef = doc(db, 'stores', targetStoreId, 'data', 'pending_tags');
        unsubscribe = onSnapshot(docRef, (snap) => {
          if (snap.exists()) {
            const data = snap.data();
            if (Array.isArray(data.tags)) {
              setTags(data.tags);
              const active = data.tags.filter(t => t.status === 'active');
              const billed = data.tags.filter(t => t.status === 'billed');
              const activeMrp = active.reduce((s, t) => s + (Number(t.mrp) || 0), 0);
              const activeReal = active.reduce((s, t) => s + (Number(t.soldPrice) || 0), 0);
              const avgDisc = active.length > 0
                ? (active.reduce((s, t) => s + (Number(t.discountPercent) || 0), 0) / active.length).toFixed(1)
                : '0.0';
              setSummary(prev => ({
                ...prev,
                activeCount: active.length,
                billedCount: billed.length,
                activeMrpValue: activeMrp,
                activeRealizedValue: activeReal,
                avgDiscountPct: avgDisc
              }));
              setLoading(false);
            }
          }
        }, (err) => {
          console.warn('[PendingTagsTab] Firestore listener warning:', err.message);
        });
      } catch (e) { }
    }
    return () => {
      if (unsubscribe) unsubscribe();
    };
  }, [targetStoreId]);

  // --- 3. Fetch Damage Records (Admin Quarantine Desk) ---
  const fetchDamages = useCallback(async (manualSync = false) => {
    if (manualSync) setIsSyncingDamages(true);
    try {
      let loadedFromLocal = false;
      if (API_BASE) {
        try {
          const url = `${API_BASE}/api/damages${manualSync ? '?sync=true' : ''}`;
          const res = await axios.get(url, { timeout: 7000 });
          if (res.data?.success) {
            const list = res.data.damages || [];
            setDamages(list);
            if (res.data.summary) setDamagesSummary(res.data.summary);
            loadedFromLocal = true;
            if (manualSync) {
              const clearedCount = Number(res.data.autoClearedCount || 0);
              const qCount = res.data.summary?.quarantinedCount ?? list.filter(d => d.status === 'quarantine').length;
              const clearedNote = clearedCount > 0 ? ` — ${clearedCount} out-of-stock item(s) cleared!` : '';
              const mergedNote = res.data.mergedFromCloudCount > 0 ? ` (${res.data.mergedFromCloudCount} from Cloud)` : '';
              showToastMsg(`Damages synced (${qCount} still in quarantine)${clearedNote}${mergedNote}`, 'success');
            }
          }
        } catch (apiErr) {
          console.warn('[PendingTagsTab] Damages API fallback to Cloud:', apiErr.message);
        }
      }

      if (!loadedFromLocal && db) {
        const snap = await getDoc(doc(db, 'stores', targetStoreId, 'data', 'damage_records'));
        if (snap.exists()) {
          const data = snap.data() || {};
          const all = Array.isArray(data.damages) ? data.damages : [];
          setDamages(all);
          const quarantined = all.filter(d => d.status === 'quarantine');
          setDamagesSummary({
            totalCount: all.length,
            quarantinedCount: quarantined.length,
            quarantinedMrp: quarantined.reduce((sum, d) => sum + (Number(d.mrp) || 0), 0),
            dispatchedCount: all.filter(d => d.status === 'dispatched_rtv').length,
            settledCount: all.filter(d => d.status === 'settled').length,
            repairedCount: all.filter(d => d.status === 'repaired').length
          });
          if (manualSync) {
            showToastMsg(`Synced ${all.length} damage record(s) from Cloud!`, 'success');
          }
        } else if (manualSync) {
          showToastMsg('No cloud damage records found yet.', 'error');
        }
      }
    } catch (e) {
      console.warn('[PendingTagsTab] Damages sync error:', e.message);
      if (manualSync) {
        showToastMsg('Failed to sync damages: ' + e.message, 'error');
      }
    } finally {
      if (manualSync) setIsSyncingDamages(false);
    }
  }, [targetStoreId]);

  // --- Backup & Restore Helpers (Local + Cloud Firestore) ---
  const triggerFileDownload = (filename, content, mimeType) => {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleExportPendingTagsBackup = () => {
    try {
      const now = new Date();
      const dayKey = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().split('T')[0];
      const list = Array.isArray(tags) ? tags : [];
      const jsonPayload = JSON.stringify({ exportedAt: now.toISOString(), storeId: targetStoreId, count: list.length, tags: list }, null, 2);
      triggerFileDownload(`cobb_pending_tags_backup_${dayKey}.json`, jsonPayload, 'application/json');

      const csvHeaders = ['ID', 'Status', 'Barcode', 'ArticleNo', 'ItemName', 'Color', 'Size', 'MRP', 'SoldPrice', 'DiscountPct', 'HoldBagNo', 'HoldCustomerName', 'HoldCustomerPhone', 'CreatedAt', 'BilledInBillNo', 'ResolvedAt'];
      const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const csvRows = list.map((t) => [
        t.id, t.status, t.barcode, t.articleNo, t.itemName || t.category, t.color, t.size,
        t.mrp, t.soldPrice, t.discountPercent, t.holdBagNo, t.holdCustomerName, t.holdCustomerPhone,
        t.createdAt, t.billedInBillNo, t.resolvedAt
      ].map(esc).join(','));
      triggerFileDownload(`cobb_pending_tags_backup_${dayKey}.csv`, [csvHeaders.join(','), ...csvRows].join('\n'), 'text/csv;charset=utf-8;');
      showToastMsg(`Exported JSON + CSV backup (${list.length} tags)!`, 'success');
    } catch (e) {
      showToastMsg('Export failed: ' + e.message, 'error');
    }
  };

  const fetchBackupsList = useCallback(async () => {
    setBackupsLoading(true);
    try {
      let loaded = false;
      try {
        const res = await axios.get(`${API_BASE}/api/pending-tags/backups`, { timeout: 6000 });
        if (res.data?.success && Array.isArray(res.data.backups)) {
          setBackupsList(res.data.backups);
          loaded = true;
        }
      } catch {}

      if (!loaded && db) {
        const snap = await getDocs(collection(db, 'stores', targetStoreId, 'data'));
        const cloudList = [];
        snap.forEach((d) => {
          if (!d.id.startsWith('pending_tags_backup_')) return;
          const data = d.data() || {};
          const dateKey = data.backupDate || d.id.replace('pending_tags_backup_', '');
          const arr = Array.isArray(data.tags) ? data.tags : [];
          cloudList.push({
            id: `cloud_${dateKey}`,
            docId: d.id,
            date: dateKey,
            source: 'cloud',
            totalCount: Number(data.totalCount ?? arr.length),
            activeCount: Number(data.activeCount ?? arr.filter(t => t && t.status === 'active').length),
            createdAt: data.createdAt || null,
          });
        });
        cloudList.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
        setBackupsList(cloudList);
      }
    } catch (e) {
      showToastMsg('Could not load backups: ' + e.message, 'error');
    } finally {
      setBackupsLoading(false);
    }
  }, [targetStoreId]);

  const handleOpenBackupModal = () => {
    setShowBackupModal(true);
    fetchBackupsList();
  };

  const handleCreateBackupNow = async () => {
    setBackupActionLoading(true);
    try {
      let created = false;
      try {
        const res = await axios.post(`${API_BASE}/api/pending-tags/backups/create`, {}, { timeout: 7000 });
        if (res.data?.success) {
          showToastMsg(res.data.message || 'Backup snapshot created!', 'success');
          created = true;
        }
      } catch {}

      if (!created && db) {
        const now = new Date();
        const dayKey = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().split('T')[0];
        await setDoc(doc(db, 'stores', targetStoreId, 'data', `pending_tags_backup_${dayKey}`), {
          backupDate: dayKey,
          tags: Array.isArray(tags) ? tags : [],
          totalCount: tags.length,
          activeCount: tags.filter(t => t.status === 'active').length,
          createdAt: now.toISOString(),
        }, { merge: true });
        showToastMsg(`Cloud backup saved for ${dayKey} (${tags.length} tags)!`, 'success');
      }
      await fetchBackupsList();
    } catch (e) {
      showToastMsg('Backup failed: ' + e.message, 'error');
    } finally {
      setBackupActionLoading(false);
    }
  };

  const handleRestoreBackup = async (snap) => {
    if (!window.confirm(`Restore Pending Tags from ${snap.source.toUpperCase()} backup (${snap.date}) with ${snap.totalCount} records (${snap.activeCount} active)? A safety copy of current tags will be saved first.`)) {
      return;
    }
    setBackupActionLoading(true);
    try {
      let restored = false;
      try {
        const res = await axios.post(`${API_BASE}/api/pending-tags/backups/restore`, {
          date: snap.date,
          source: snap.source,
          userRole: currentRole,
        }, {
          headers: { 'x-user-role': currentRole },
          timeout: 8000,
        });
        if (res.data?.success) {
          showToastMsg(res.data.message || 'Backup restored!', 'success');
          restored = true;
        }
      } catch (apiErr) {
        if (apiErr?.response?.status === 403 || apiErr?.response?.status === 404) {
          throw new Error(apiErr.response?.data?.error || apiErr.message);
        }
      }

      if (!restored && db) {
        const bSnap = await getDoc(doc(db, 'stores', targetStoreId, 'data', snap.docId || `pending_tags_backup_${snap.date}`));
        if (!bSnap.exists() || !Array.isArray(bSnap.data()?.tags)) {
          throw new Error(`Cloud backup for ${snap.date} not found.`);
        }
        const restoredTags = bSnap.data().tags;
        await setDoc(doc(db, 'stores', targetStoreId, 'data', 'pending_tags'), {
          tags: restoredTags,
          activeCount: restoredTags.filter(t => t && t.status === 'active').length,
          lastUpdated: new Date().toISOString(),
        }, { merge: true });
        showToastMsg(`Restored ${restoredTags.length} tags from Cloud backup (${snap.date})!`, 'success');
      }

      setShowBackupModal(false);
      await fetchTags(false);
    } catch (e) {
      showToastMsg('Restore failed: ' + e.message, 'error');
    } finally {
      setBackupActionLoading(false);
    }
  };

  useEffect(() => {
    fetchDamages();
  }, [fetchDamages]);

  // Cloud Firestore listener for real-time damage sync (Phone Link)
  useEffect(() => {
    let unsub = null;
    if (db) {
      try {
        const docRef = doc(db, 'stores', targetStoreId, 'data', 'damage_records');
        unsub = onSnapshot(docRef, (snap) => {
          if (snap.exists()) {
            const data = snap.data();
            if (Array.isArray(data.damages)) {
              setDamages(data.damages);
              const all = data.damages;
              const quarantined = all.filter(d => d.status === 'quarantine');
              const quarantinedMrp = quarantined.reduce((sum, d) => sum + (Number(d.mrp) || 0), 0);
              setDamagesSummary({
                totalCount: all.length,
                quarantinedCount: quarantined.length,
                quarantinedMrp,
                dispatchedCount: all.filter(d => d.status === 'dispatched_rtv').length,
                settledCount: all.filter(d => d.status === 'settled').length,
                repairedCount: all.filter(d => d.status === 'repaired').length
              });
            }
          }
        }, (err) => {
          console.warn('[PendingTagsTab] Damage Cloud sync note:', err.message);
        });
      } catch (err) {}
    }
    return () => { if (unsub) unsub(); };
  }, [targetStoreId]);

  // Admin exclusive damage actions (requires owner/admin role)
  const handleRepairRestock = async (id, notes = '') => {
    if (!id) return;
    try {
      const res = await axios.post(`${API_BASE}/api/damages/repair-restock`, {
        id,
        repairNotes: notes || 'Repaired in-house by tailor and cleared for sales rack',
        repairedBy: currentUser?.name || 'Store Admin'
      }, {
        headers: { 'x-user-role': currentRole }
      });
      if (res.data?.success) {
        showToastMsg('Garment tailor-repaired & restored to sales rack inventory!', 'success');
        setRepairNotesModal({ isOpen: false, damage: null, notes: '' });
        fetchDamages();
      }
    } catch (err) {
      if (db) {
        try {
          const docRef = doc(db, 'stores', targetStoreId, 'data', 'damage_records');
          const snap = await getDoc(docRef);
          if (snap.exists()) {
            const list = snap.data()?.damages || [];
            const idx = list.findIndex(d => d.id === id);
            if (idx !== -1) {
              list[idx].status = 'repaired';
              list[idx].repairedAt = new Date().toISOString();
              list[idx].repairNotes = notes || 'Repaired in-house by tailor';
              list[idx].repairedBy = currentUser?.name || 'Store Admin';
              await setDoc(docRef, {
                damages: list,
                quarantinedCount: list.filter(d => d.status === 'quarantine').length,
                lastUpdated: new Date().toISOString()
              }, { merge: true });
              showToastMsg('Garment tailor-repaired & restored to sales rack!', 'success');
              setRepairNotesModal({ isOpen: false, damage: null, notes: '' });
              return;
            }
          }
        } catch (fbErr) {}
      }
      showToastMsg('Restock failed: ' + (err.response?.data?.error || err.message), 'error');
    }
  };

  const handleCreateRtvBatch = async (itemIds, transportName, destination) => {
    if (!itemIds || itemIds.length === 0) return;
    try {
      const res = await axios.post(`${API_BASE}/api/damages/create-rtv-batch`, {
        itemIds,
        transportName: transportName || 'Self / Courier',
        destination: destination || 'Cobb Head Office / Factory'
      }, {
        headers: { 'x-user-role': currentRole }
      });
      if (res.data?.success) {
        showToastMsg(`RTV Batch ${res.data.rtvBatchNo} created for ${res.data.updatedCount} items!`, 'success');
        setSelectedDamageIds([]);
        setRtvBatchModal({ isOpen: false, itemIds: [], transportName: '', destination: 'Cobb Head Office / Factory' });
        fetchDamages();
      }
    } catch (err) {
      if (db) {
        try {
          const docRef = doc(db, 'stores', targetStoreId, 'data', 'damage_records');
          const snap = await getDoc(docRef);
          if (snap.exists()) {
            const list = snap.data()?.damages || [];
            const rtvBatchNo = 'RTV-' + Date.now().toString().slice(-6);
            const nowIso = new Date().toISOString();
            let count = 0;
            list.forEach(d => {
              if (itemIds.includes(d.id) && d.status === 'quarantine') {
                d.status = 'dispatched_rtv';
                d.rtvBatchNo = rtvBatchNo;
                d.dispatchedAt = nowIso;
                d.transportName = transportName || 'Self / Courier';
                d.destination = destination || 'Cobb Head Office / Factory';
                count++;
              }
            });
            await setDoc(docRef, {
              damages: list,
              quarantinedCount: list.filter(d => d.status === 'quarantine').length,
              lastUpdated: nowIso
            }, { merge: true });
            showToastMsg(`RTV Batch ${rtvBatchNo} created for ${count} items!`, 'success');
            setSelectedDamageIds([]);
            setRtvBatchModal({ isOpen: false, itemIds: [], transportName: '', destination: 'Cobb Head Office / Factory' });
            return;
          }
        } catch (fbErr) {}
      }
      showToastMsg('RTV Dispatch failed: ' + (err.response?.data?.error || err.message), 'error');
    }
  };

  const handleSettleCreditNote = async (id, creditNoteNo, settledAmount, notes) => {
    if (!id) return;
    try {
      const res = await axios.post(`${API_BASE}/api/damages/settle`, {
        id,
        creditNoteNo,
        settledAmount,
        notes
      }, {
        headers: { 'x-user-role': currentRole }
      });
      if (res.data?.success) {
        showToastMsg(`Claim settled via Credit Note #${creditNoteNo}!`, 'success');
        setSettleModal({ isOpen: false, damage: null, creditNoteNo: '', settledAmount: '', notes: '' });
        fetchDamages();
      }
    } catch (err) {
      showToastMsg('Settlement failed: ' + (err.response?.data?.error || err.message), 'error');
    }
  };

  const handleDeleteDamage = async (id) => {
    if (!window.confirm('Are you sure you want to permanently delete this defect record? Only Store Admin has authority to discard records.')) return;
    try {
      const res = await axios.delete(`${API_BASE}/api/damages/${id}`, {
        headers: { 'x-user-role': currentRole }
      });
      if (res.data?.success) {
        showToastMsg('Defect record removed by Store Admin', 'success');
        fetchDamages();
      }
    } catch (err) {
      if (db) {
        try {
          const docRef = doc(db, 'stores', targetStoreId, 'data', 'damage_records');
          const snap = await getDoc(docRef);
          if (snap.exists()) {
            const list = (snap.data()?.damages || []).filter(d => d.id !== id);
            await setDoc(docRef, {
              damages: list,
              quarantinedCount: list.filter(d => d.status === 'quarantine').length,
              lastUpdated: new Date().toISOString()
            }, { merge: true });
            showToastMsg('Defect record removed by Store Admin', 'success');
            return;
          }
        } catch (fbErr) {}
      }
      showToastMsg('Delete failed: ' + (err.response?.data?.error || err.message), 'error');
    }
  };

  const toggleSelectDamage = (id) => {
    setSelectedDamageIds(prev =>
      prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
    );
  };

  const filteredDamages = useMemo(() => {
    return damages.filter(d => {
      if (damagesFilter !== 'all' && d.status !== damagesFilter) return false;
      if (damagesSeverityFilter !== 'all' && d.severity !== damagesSeverityFilter) return false;
      if (damagesSearch) {
        const q = damagesSearch.toLowerCase().trim();
        const b = (d.barcode || '').toLowerCase();
        const art = (d.articleNo || '').toLowerCase();
        const desc = (d.defectDesc || '').toLowerCase();
        const by = (d.reportedBy || '').toLowerCase();
        const typ = (d.defectType || '').toLowerCase();
        if (!b.includes(q) && !art.includes(q) && !desc.includes(q) && !by.includes(q) && !typ.includes(q)) {
          return false;
        }
      }
      return true;
    });
  }, [damages, damagesFilter, damagesSeverityFilter, damagesSearch]);

    // --- Barcode / Article Fast Lookup ---
  const closeAddModal = () => {
    setShowAddModal(false);
    setIsSubmitting(false);
    setPosVerifiedUnbilled(false);
    setPosBilledInfo(null);
    setVerifiedDbItem(null);
    setBarcodeMatchError('');
  };

  const handleQuickLookup = async (code) => {
    const q = (code || form.barcode || scanQuery).trim();
    if (!q) return;
    setIsSearchingBarcode(true);
    setBarcodeMatchError('');
    setVerifiedDbItem(null);
    setPosBilledInfo(null);
    setPosVerifiedUnbilled(false);

    // 1. Always block if an ACTIVE tag with this barcode is already on the pending rack
    const existingActive = tags.find(t => t.status === 'active' && isBarcodeDuplicate(t.barcode, q));
    if (existingActive) {
      setForm(prev => ({
        ...prev,
        barcode: existingActive.barcode || q,
        articleNo: existingActive.articleNo || '',
        articleName: existingActive.articleName || 'Apparel Item',
        size: existingActive.size || 'Free',
        color: existingActive.color || 'Standard',
        section: existingActive.section || 'Men Apparel',
        mrp: existingActive.mrp || 0,
        discountPercent: existingActive.discountPercent || 60,
        soldPrice: existingActive.soldPrice || 0,
        salesperson: existingActive.salesperson || 'Cashier'
      }));
      setVerifiedDbItem({
        barcode: existingActive.barcode || q,
        articleNo: existingActive.articleNo || '',
        itemName: existingActive.articleName || 'Apparel Item',
        size: existingActive.size || 'Free',
        color: existingActive.color || 'Standard',
        sectionName: existingActive.section || 'Men Apparel',
        mrp: existingActive.mrp || 0
      });
      setBarcodeMatchError(`This tag has already been added in the tab (Tag #${existingActive.id} • ${existingActive.articleName || 'Item'} • MRP ₹${existingActive.mrp} • Size ${existingActive.size})`);
      showToastMsg(`This tag has already been added in the tab! (Tag #${existingActive.id})`, 'error');
      setIsSearchingBarcode(false);
      return;
    }

    // Track unreturned historical billed tag, but verify live POS stock/sales first in case garment was returned/exchanged
    const unreturnedBilled = tags.find(t => t.status === 'billed' && !t.returnedToStock && isBarcodeDuplicate(t.barcode, q));

    const applyHistoricalBilledBlock = (billedTag) => {
      const billNotice = billedTag.billedInBillNo ? `Bill #${billedTag.billedInBillNo}` : 'POS Billing';
      setPosVerifiedUnbilled(false);
      setPosBilledInfo({
        billNo: billedTag.billedInBillNo || 'POS-BILL',
        billTime: billedTag.billedAt || billedTag.resolvedAt || null,
        articleName: billedTag.articleName
      });
      setBarcodeMatchError(`🚫 This barcode has ALREADY BEEN BILLED in POS (${billNotice} • Tag #${billedTag.id} • ${billedTag.articleName || 'Item'}). Already billed items cannot be added as pending tags!`);
      showToastMsg(`Cannot add: Barcode was already billed in ${billNotice}!`, 'error');
    };

    const applyMatchedItem = (exact, sourceLabel = 'database') => {
      const mrpVal = Number(exact.mrp || 0);
      const discVal = Number(form.discountPercent || 60);
      const calcPrice = mrpVal > 0 ? Math.round(mrpVal * (1 - (discVal / 100))) : '';

      setForm(prev => ({
        ...prev,
        barcode: exact.barcode || q,
        articleNo: exact.articleNo || '',
        articleName: exact.itemName || 'Apparel Item',
        size: exact.size || 'Free',
        color: exact.color || 'Standard',
        section: exact.sectionName || exact.subSectionName || 'Apparel',
        mrp: mrpVal,
        soldPrice: calcPrice
      }));
      setVerifiedDbItem(exact);
      showToastMsg(`Retrieved details (${sourceLabel}): ${exact.itemName} (MRP ₹${mrpVal})`, 'success');
    };

    try {
      const res = await axios.get(`${API_BASE}/api/inventory/quick-scan?q=${encodeURIComponent(q)}&mode=single`, { timeout: 12000 });
      if (res.data?.success && res.data.variants && res.data.variants.length > 0) {
        const exact = res.data.variants.find(v => isBarcodeDuplicate(v.barcode, q)) || res.data.variants[0];

        // Check if quick-scan returned isBilled: true from POS database
        if (res.data.isBilled || exact.isBilled) {
          const bInfo = res.data.billedInfo || exact.billedInfo;
          setPosVerifiedUnbilled(false);
          setPosBilledInfo(bInfo);
          const billNo = bInfo?.billNo || 'POS-BILL';
          setBarcodeMatchError(`🚫 This barcode was ALREADY BILLED in POS (Bill #${billNo})! Already billed items cannot be added as pending tags.`);
          showToastMsg(`Cannot add: Item was already billed in POS (Bill #${billNo})!`, 'error');
          setIsSearchingBarcode(false);
          return;
        }
        // Live POS confirmed stock > 0 / not billed (e.g. returned/exchanged back to store stock)
        setPosVerifiedUnbilled(true);
        setPosBilledInfo(null);
        setBarcodeMatchError('');
        applyMatchedItem(exact, unreturnedBilled ? 'POS Returned / In Stock' : 'POS Database');
      } else if (unreturnedBilled) {
        applyHistoricalBilledBlock(unreturnedBilled);
      } else {
        const cloudFallback = await lookupBarcodeInCloudFallback(q, activeStore);
        if (cloudFallback) {
          applyMatchedItem(cloudFallback, 'Cloud Catalog');
        } else {
          const existingInTags = findBlockingPendingTag(tags, q, false);
          if (existingInTags) {
            setBarcodeMatchError(`This tag has already been added in the tab (Tag #${existingInTags.id} • ${existingInTags.articleName || 'Item'} • Status: ${existingInTags.status})`);
          } else {
            setBarcodeMatchError(`No product found matching "${q}". You can enter details manually.`);
          }
        }
      }
    } catch (err) {
      if (unreturnedBilled) {
        applyHistoricalBilledBlock(unreturnedBilled);
      } else {
        const cloudFallback = await lookupBarcodeInCloudFallback(q, activeStore);
        if (cloudFallback) {
          applyMatchedItem(cloudFallback, 'Cloud Catalog');
        } else {
          const existingInTags = findBlockingPendingTag(tags, q, false);
          if (existingInTags) {
            setBarcodeMatchError(`This tag has already been added in the tab (Tag #${existingInTags.id} • ${existingInTags.articleName || 'Item'} • Status: ${existingInTags.status})`);
          } else {
            setBarcodeMatchError('Quick scan lookup timed out. Enter details manually.');
          }
        }
      }
    } finally {
      setIsSearchingBarcode(false);
    }
  };

  // When discount percentage or MRP changes, recalculate sold price
  const updateDiscount = (pct) => {
    const numPct = parseFloat(pct) || 0;
    const numMrp = parseFloat(form.mrp) || 0;
    const calcPrice = numMrp > 0 ? Math.round(numMrp * (1 - (numPct / 100))) : '';
    setForm(prev => ({
      ...prev,
      discountPercent: numPct,
      soldPrice: calcPrice
    }));
  };

  // When sold price is manually typed, recalculate discount %
  const updateSoldPrice = (price) => {
    const numPrice = parseFloat(price) || 0;
    const numMrp = parseFloat(form.mrp) || 0;
    let disc = 0;
    if (numMrp > 0 && numPrice <= numMrp) {
      disc = Number((((numMrp - numPrice) / numMrp) * 100).toFixed(1));
    }
    setForm(prev => ({
      ...prev,
      soldPrice: price,
      discountPercent: disc
    }));
  };

  // --- Exchange / Item Swap Handlers ---
  const handleExchangeLookup = async (barcode) => {
    if (!barcode?.trim()) return;
    setExchangeSearching(true);
    setExchangeSearchError('');
    setExchangeNewItem(null);
    try {
      const res = await axios.get(`${API_BASE}/api/inventory/quick-scan?q=${encodeURIComponent(barcode.trim())}&mode=single`, { timeout: 12000 });
      if (res.data?.success && res.data.variants?.length > 0) {
        const item = res.data.variants.find(v => isBarcodeDuplicate(v.barcode, barcode.trim())) || res.data.variants[0];
        if (item.isBilled) {
          setExchangeSearchError(`🚫 Barcode "${barcode}" is already billed in POS (Bill #${item.billedInfo?.billNo || 'POS'}). Cannot exchange to a billed item.`);
          return;
        }
        setExchangeNewItem(item);
        const disc = exchangeModal?.tag?.discountPercent || 60;
        const newSold = item.mrp > 0 ? Math.round(item.mrp * (1 - disc / 100)) : '';
        setExchangeNewSoldPrice(String(newSold));
      } else {
        setExchangeSearchError(`No product found for "${barcode}". Enter details manually.`);
      }
    } catch (err) {
      setExchangeSearchError('Lookup failed: ' + (err.message || 'Network error'));
    } finally {
      setExchangeSearching(false);
    }
  };

  const handleConfirmExchange = async () => {
    if (!exchangeModal?.tag || !exchangeNewItem) return;
    const tag = exchangeModal.tag;
    const disc = tag.discountPercent || 60;
    const soldPrice = Number(exchangeNewSoldPrice) || Math.round((exchangeNewItem.mrp || 0) * (1 - disc / 100));
    try {
      const res = await axios.post(`${API_BASE}/api/pending-tags/${tag.id}/exchange`, {
        newBarcode: exchangeNewItem.barcode,
        newArticleNo: exchangeNewItem.articleNo || '',
        newArticleName: exchangeNewItem.itemName || '',
        newSize: exchangeNewItem.size || '',
        newColor: exchangeNewItem.color || '',
        newSection: exchangeNewItem.sectionName || tag.section || '',
        newMrp: exchangeNewItem.mrp || 0,
        newSoldPrice: soldPrice,
        newDiscountPercent: disc,
        exchangedBy: tag.salesperson || 'Cashier'
      });
      if (res.data?.success) {
        const diff = soldPrice - (Number(tag.soldPrice) || 0);
        setExchangeResult({
          tag,
          exchangeRecord: res.data.exchangeRecord,
          newItem: exchangeNewItem,
          soldPrice,
          diff,
          diffType: Math.abs(diff) < 1 ? 'even' : diff > 0 ? 'extra' : 'refund',
          customerPhone: tag.customerPhone || tag.holdCustomerPhone || '',
          customerName: tag.customerName || tag.holdCustomerName || ''
        });
        setExchangeModal(null);
        setExchangeNewBarcode('');
        setExchangeNewItem(null);
        fetchTags();
      } else {
        showToastMsg('Exchange failed: ' + (res.data?.error || 'Unknown error'), 'error');
      }
    } catch (err) {
      showToastMsg('Exchange error: ' + (err.response?.data?.error || err.message), 'error');
    }
  };

    // --- Submit New Pending Tag ---
  const handleAddTag = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;

    const barcodeVal = (form.barcode || scanQuery || '').trim();
    const articleVal = (form.articleNo || '').trim();
    const candidate = barcodeVal || articleVal;

    if (!candidate) {
      showToastMsg('Barcode or Article No is required!', 'error');
      return;
    }

    const mrpNum = parseFloat(form.mrp) || 0;
    if (mrpNum <= 0) {
      showToastMsg('Please enter a valid Original MRP (₹)!', 'error');
      return;
    }

    setIsSubmitting(true);

    try {
      const discPercent = parseFloat(form.discountPercent) || 60;
      const calcPrice = parseFloat(form.soldPrice) || Math.round(mrpNum * (1 - discPercent / 100));

      const payload = {
        ...form,
        barcode: barcodeVal || articleVal,
        articleNo: articleVal || barcodeVal,
        mrp: mrpNum,
        discountPercent: discPercent,
        soldPrice: calcPrice,
        forceAdd: true,
        forceRestock: true
      };

      let newTagAdded = null;

      // 1. Try local API first with 5000ms timeout
      try {
        const res = await axios.post(`${API_BASE}/api/pending-tags/add`, payload, { timeout: 5000 });
        if (res.data && typeof res.data === 'object' && res.data.success) {
          newTagAdded = res.data.tag;
          showToastMsg(res.data.message || 'Pending Tag Created!', 'success');
        } else {
          throw new Error(res.data?.error || 'Local API non-success');
        }
      } catch (apiErr) {
        // Fallback directly to Cloud Firestore (for Phone Link / network error)
        if (db) {
          try {
            const docRef = doc(db, 'stores', targetStoreId, 'data', 'pending_tags');
            const snap = await getDoc(docRef);
            const curTags = snap.exists() ? (snap.data().tags || []) : [];

            const now = new Date();
            const normalizedCurTags = curTags.map(t =>
              (t.status === 'billed' && !t.returnedToStock && isBarcodeDuplicate(t.barcode, candidate))
                ? { ...t, returnedToStock: true, returnedToStockAt: now.toISOString(), updatedAt: now.toISOString() }
                : t
            );
            const newEntry = {
              id: 'ptag_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6),
              ...payload,
              status: 'active',
              createdAt: now.toISOString(),
              updatedAt: now.toISOString(),
              date: now.toISOString().split('T')[0]
            };
            const updated = [newEntry, ...normalizedCurTags];
            await setDoc(docRef, {
              tags: updated,
              activeCount: updated.filter(t => t.status === 'active').length,
              lastUpdated: now.toISOString()
            }, { merge: true });
            newTagAdded = newEntry;
            showToastMsg('Pending Tag saved to Cloud Firestore!', 'success');
          } catch (cloudErr) {
            console.warn('[PendingTagsTab] Cloud save note:', cloudErr.message);
          }
        } else if (!newTagAdded) {
          throw apiErr;
        }
      }

      // Optimistic local state update so the new tag appears in the view immediately
      const createdTag = newTagAdded || {
        id: 'ptag_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6),
        ...payload,
        status: 'active',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        date: new Date().toISOString().split('T')[0]
      };

      setTags(prev => [createdTag, ...prev.filter(t => t.id !== createdTag.id)]);
      setSummary(prev => ({
        ...prev,
        activeCount: (prev.activeCount || 0) + 1,
        activeMrpValue: (prev.activeMrpValue || 0) + (Number(createdTag.mrp) || 0),
        activeRealizedValue: (prev.activeRealizedValue || 0) + (Number(createdTag.soldPrice) || 0)
      }));

      closeAddModal();
      setStatusFilter('active');
      setScanQuery('');
      setForm({
        barcode: '',
        articleNo: '',
        articleName: '',
        size: '',
        color: '',
        section: 'Men Apparel',
        mrp: '',
        discountPercent: 60,
        soldPrice: '',
        customerName: '',
        customerPhone: '',
        salesperson: 'Cashier',
        notes: ''
      });
      fetchTags();
    } catch (err) {
      showToastMsg('Failed to save pending tag: ' + (err.response?.data?.error || err.message), 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  // --- Bulk Add: Scan a barcode into the bulk add queue ---
  const handleBulkAddScan = async (e) => {
    if (e) e.preventDefault();
    const candidate = bulkAddScanQuery.trim();
    if (!candidate) return;

    if (bulkAddItems.some(it => isBarcodeDuplicate(it.barcode, candidate))) {
      setBulkAddScanError(`Barcode "${candidate}" is already in this batch!`);
      return;
    }
    const activeExisting = tags.find(t => t.status === 'active' && isBarcodeDuplicate(t.barcode, candidate));
    if (activeExisting) {
      setBulkAddScanError(`Active Duplicate: "${candidate}" is already on the pending rack (Tag #${activeExisting.id})!`);
      return;
    }
    const unreturnedBilled = tags.find(t => t.status === 'billed' && !t.returnedToStock && isBarcodeDuplicate(t.barcode, candidate));

    setBulkAddScanLoading(true);
    setBulkAddScanError('');
    setBulkAddStagedItem(null);

    try {
      let matchedData = null;
      let posConfirmedUnbilled = false;
      try {
        const res = await axios.get(`${API_BASE}/api/inventory/quick-scan?q=${encodeURIComponent(candidate)}&mode=single`, { timeout: 12000 });
        if (res.data?.isBilled || res.data?.variants?.[0]?.isBilled) {
          setBulkAddScanError(`Already Billed in POS: "${candidate}" cannot be added.`);
          setBulkAddScanLoading(false);
          return;
        }
        if (res.data?.success && res.data.variants?.length > 0) {
          matchedData = res.data.variants.find(v => isBarcodeDuplicate(v.barcode, candidate)) || res.data.variants[0];
          posConfirmedUnbilled = true;
        }
      } catch (err) {
        matchedData = await lookupBarcodeInCloudFallback(candidate, activeStore);
      }
      if (!posConfirmedUnbilled && unreturnedBilled) {
        setBulkAddScanError(`Already Billed: "${candidate}" was already billed (${unreturnedBilled.billedInBillNo || 'POS'}) and cannot be added!`);
        setBulkAddScanLoading(false);
        return;
      }
      if (!matchedData) {
        matchedData = await lookupBarcodeInCloudFallback(candidate, activeStore);
      }
      if (!matchedData) {
        setBulkAddScanError(`Invalid Barcode: "${candidate}" was not found in POS or store inventory.`);
        setBulkAddScanLoading(false);
        return;
      }

      const mrpVal = Number(matchedData?.mrp || 0);
      const discVal = Number(bulkAddShared.discountPercent || 60);
      const soldVal = mrpVal > 0 ? Math.round(mrpVal * (1 - discVal / 100)) : 0;

      const staged = {
        id: 'bulk_' + Date.now() + '_' + Math.random().toString(36).substr(2, 4),
        barcode: matchedData?.barcode || candidate,
        articleNo: matchedData?.articleNo || candidate,
        articleName: matchedData?.itemName || 'Cobb Apparel Item',
        size: matchedData?.size || 'Free',
        color: matchedData?.color || 'Standard',
        section: matchedData?.sectionName || 'Men Apparel',
        mrp: mrpVal,
        discountPercent: discVal,
        soldPrice: soldVal,
        fromDb: !!matchedData
      };

      // Auto-add to queue (continuous scan mode)
      setBulkAddItems(prev => [staged, ...prev]);
      showToastMsg(`Added ${staged.articleName} (₹${mrpVal}) to batch`, 'success');
      setBulkAddScanQuery('');
      setBulkAddScanError('');
    } catch (err) {
      setBulkAddScanError('Lookup error: ' + err.message);
    } finally {
      setBulkAddScanLoading(false);
    }
  };

  // --- Bulk Add: Paste multiple barcodes ---
  const handleBulkAddPaste = async () => {
    const lines = bulkAddPasteText.split(/[,\n\r;]+/).map(s => s.trim()).filter(Boolean);
    if (lines.length === 0) {
      setBulkAddScanError('No barcodes detected. Separate with commas or newlines.');
      return;
    }
    setBulkAddPasteLoading(true);
    setBulkAddScanError('');
    let added = 0, skipped = 0;

    for (const code of lines) {
      if (bulkAddItems.some(it => isBarcodeDuplicate(it.barcode, code))) { skipped++; continue; }
      if (tags.find(t => t.status === 'active' && isBarcodeDuplicate(t.barcode, code))) { skipped++; continue; }
      const unreturnedBilled = tags.find(t => t.status === 'billed' && !t.returnedToStock && isBarcodeDuplicate(t.barcode, code));

      let matchedData = null;
      let posConfirmedUnbilled = false;
      try {
        const res = await axios.get(`${API_BASE}/api/inventory/quick-scan?q=${encodeURIComponent(code)}&mode=single`, { timeout: 8000 });
        if (res.data?.isBilled || res.data?.variants?.[0]?.isBilled) { skipped++; continue; }
        if (res.data?.success && res.data.variants?.length > 0) {
          matchedData = res.data.variants.find(v => isBarcodeDuplicate(v.barcode, code)) || res.data.variants[0];
          posConfirmedUnbilled = true;
        }
      } catch (err) {
        matchedData = await lookupBarcodeInCloudFallback(code, activeStore);
      }
      if (!posConfirmedUnbilled && unreturnedBilled) { skipped++; continue; }
      if (!matchedData) matchedData = await lookupBarcodeInCloudFallback(code, activeStore);
      if (!matchedData) { skipped++; continue; }

      const mrpVal = Number(matchedData?.mrp || 0);
      const discVal = Number(bulkAddShared.discountPercent || 60);
      const soldVal = mrpVal > 0 ? Math.round(mrpVal * (1 - discVal / 100)) : 0;

      setBulkAddItems(prev => [{
        id: 'bulk_' + Date.now() + '_' + Math.random().toString(36).substr(2, 4),
        barcode: matchedData?.barcode || code,
        articleNo: matchedData?.articleNo || code,
        articleName: matchedData?.itemName || 'Cobb Apparel Item',
        size: matchedData?.size || 'Free',
        color: matchedData?.color || 'Standard',
        section: matchedData?.sectionName || 'Men Apparel',
        mrp: mrpVal,
        discountPercent: discVal,
        soldPrice: soldVal,
        fromDb: !!matchedData
      }, ...prev]);
      added++;
    }

    setBulkAddPasteLoading(false);
    setBulkAddPasteText('');
    showToastMsg(`Processed ${lines.length} barcodes: ${added} added, ${skipped} skipped (duplicates/billed)`, added > 0 ? 'success' : 'error');
  };

  // --- Bulk Add: Remove item from queue ---
  const handleBulkRemoveItem = (id) => {
    setBulkAddItems(prev => prev.filter(it => it.id !== id));
  };

  // --- Bulk Add: Update individual item override ---
  const handleBulkUpdateItem = (id, field, value) => {
    setBulkAddItems(prev => prev.map(it => {
      if (it.id !== id) return it;
      const updated = { ...it, [field]: value };
      if (field === 'discountPercent') {
        const disc = parseFloat(value) || 0;
        const mrp = parseFloat(it.mrp) || 0;
        updated.soldPrice = mrp > 0 ? Math.round(mrp * (1 - disc / 100)) : 0;
      }
      if (field === 'mrp') {
        const mrp = parseFloat(value) || 0;
        const disc = parseFloat(it.discountPercent) || 0;
        updated.soldPrice = mrp > 0 ? Math.round(mrp * (1 - disc / 100)) : 0;
      }
      return updated;
    }));
  };

  // --- Bulk Add: Apply shared discount to all ---
  const handleBulkApplySharedDiscount = (disc) => {
    const numDisc = parseFloat(disc) || 0;
    setBulkAddShared(prev => ({ ...prev, discountPercent: numDisc }));
    setBulkAddItems(prev => prev.map(it => ({
      ...it,
      discountPercent: numDisc,
      soldPrice: parseFloat(it.mrp) > 0 ? Math.round(parseFloat(it.mrp) * (1 - numDisc / 100)) : 0
    })));
  };

  // --- Bulk Add: Submit all items ---
  const handleBulkAddSubmitAll = async () => {
    if (bulkAddItems.length === 0) {
      showToastMsg('No items to add!', 'error');
      return;
    }
    let success = 0, failed = 0;

    // 1. Try atomic batch API first
    try {
      const res = await axios.post(`${API_BASE}/api/pending-tags/batch-add`, {
        items: bulkAddItems,
        shared: {
          discountPercent: bulkAddShared.discountPercent,
          salesperson: bulkAddShared.salesperson || 'Cashier',
          customerName: bulkAddShared.customerName.trim(),
          customerPhone: bulkAddShared.customerPhone.trim(),
          notes: bulkAddShared.notes.trim()
        }
      });
      if (res.data?.success) {
        success = res.data.addedCount || 0;
        failed = res.data.skippedCount || 0;
        fetchTags();
        showToastMsg(`Bulk Add: ${success} tag(s) added successfully!${failed > 0 ? ` (${failed} skipped duplicates)` : ''}`, 'success');
        setShowBulkAddModal(false);
        setBulkAddItems([]);
        setBulkAddScanQuery('');
        setBulkAddScanError('');
        setBulkAddPasteText('');
        return;
      }
    } catch (batchErr) {
      console.warn('Batch add API fallback to individual/firestore:', batchErr.message);
    }

    // 2. Fallback to individual items / Firestore
    for (const item of bulkAddItems) {
      const payload = {
        barcode: item.barcode,
        articleNo: item.articleNo,
        articleName: item.articleName,
        size: item.size,
        color: item.color,
        section: item.section,
        mrp: parseFloat(item.mrp) || 0,
        discountPercent: parseFloat(item.discountPercent) || 0,
        soldPrice: parseFloat(item.soldPrice) || 0,
        customerName: bulkAddShared.customerName.trim(),
        customerPhone: bulkAddShared.customerPhone.trim(),
        salesperson: bulkAddShared.salesperson || 'Cashier',
        notes: bulkAddShared.notes.trim()
      };
      try {
        const res = await axios.post(`${API_BASE}/api/pending-tags/add`, payload);
        await assertApiSuccess(res);
        success++;
      } catch (apiErr) {
        if (apiErr.response?.status === 409 || apiErr.response?.data?.duplicate || apiErr.response?.data?.billed) {
          failed++;
          continue;
        }
        if (db) {
          try {
            const docRef = doc(db, 'stores', targetStoreId, 'data', 'pending_tags');
            const snap = await getDoc(docRef);
            const curTags = snap.exists() ? (snap.data().tags || []) : [];
            const now = new Date().toISOString();
            const newEntry = {
              id: 'ptag_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6),
              ...payload,
              status: 'active',
              createdAt: now,
              updatedAt: now,
              date: now.split('T')[0]
            };
            const updated = [newEntry, ...curTags];
            await setDoc(docRef, {
              tags: updated,
              activeCount: updated.filter(t => t.status === 'active').length,
              lastUpdated: now
            }, { merge: true });
            success++;
          } catch (fbErr) { failed++; }
        } else {
          failed++;
        }
      }
    }
    fetchTags();
    showToastMsg(`Bulk Add Complete: ${success} saved, ${failed} failed`, success > 0 ? 'success' : 'error');
    if (success > 0) {
      setShowBulkAddModal(false);
      setBulkAddItems([]);
      setBulkAddScanQuery('');
      setBulkAddScanError('');
      setBulkAddPasteText('');
    }
  };

  // --- Batch Actions: Bulk Mark Billed ---
  const handleBatchMarkBilled = async () => {
    if (selectedTagIds.length === 0) return;
    const billNo = window.prompt(`Mark ${selectedTagIds.length} tag(s) as billed. Enter Bill No:`, 'B1G2-BATCH');
    if (billNo === null) return;
    let count = 0;

    // Try batch API first
    try {
      const res = await axios.post(`${API_BASE}/api/pending-tags/batch-mark-billed`, {
        tagIds: selectedTagIds,
        billNo
      });
      if (res.data?.success) {
        count = res.data.billedCount || selectedTagIds.length;
        fetchTags();
        clearSelection();
        showToastMsg(`Marked ${count} tag(s) as billed in ${billNo}!`, 'success');
        return;
      }
    } catch (batchErr) {
      console.warn('Batch mark-billed fallback:', batchErr.message);
    }

    // Fallback: individual calls
    for (const id of selectedTagIds) {
      try { await handleMarkBilled(id, billNo); count++; } catch (e) {}
    }
    clearSelection();
    showToastMsg(`Marked ${count} tag(s) as billed in ${billNo}!`, 'success');
  };

  // --- Batch Actions: Bulk Delete ---
  const handleBatchDelete = async () => {
    if (selectedTagIds.length === 0) return;
    if (!window.confirm(`Delete ${selectedTagIds.length} selected tag(s)? This cannot be undone.`)) return;
    let count = 0;

    // Try batch delete API first
    try {
      const res = await axios.post(`${API_BASE}/api/pending-tags/batch-delete`, {
        tagIds: selectedTagIds
      });
      if (res.data?.success) {
        count = res.data.deletedCount || selectedTagIds.length;
        fetchTags();
        clearSelection();
        showToastMsg(`Deleted ${count} tag(s)`, 'success');
        return;
      }
    } catch (batchErr) {
      console.warn('Batch delete fallback:', batchErr.message);
    }

    // Fallback: individual deletes
    for (const id of selectedTagIds) {
      try {
        try {
          const res = await axios.delete(`${API_BASE}/api/pending-tags/${id}`);
          await assertApiSuccess(res);
          count++;
        } catch (apiErr) {
          if (db) {
            const docRef = doc(db, 'stores', targetStoreId, 'data', 'pending_tags');
            const snap = await getDoc(docRef);
            if (snap.exists()) {
              const list = snap.data().tags || [];
              const updated = list.filter(t => t.id !== id);
              await setDoc(docRef, {
                tags: updated,
                activeCount: updated.filter(t => t.status === 'active').length,
                lastUpdated: new Date().toISOString()
              }, { merge: true });
              count++;
            }
          }
        }
      } catch (e) {}
    }
    fetchTags();
    clearSelection();
    showToastMsg(`Deleted ${count} tag(s)`, 'success');
  };

  // --- Batch Actions: Bulk Change Discount ---
  const handleBatchChangeDiscount = async () => {
    if (selectedTagIds.length === 0) return;
    const numDisc = parseFloat(batchNewDiscount) || 0;
    let count = 0;
    try {
      try {
        const res = await axios.post(`${API_BASE}/api/pending-tags/batch-update-discount`, {
          tagIds: selectedTagIds,
          discountPercent: numDisc
        });
        if (res.data?.success) {
          count = res.data.updatedCount || selectedTagIds.length;
          fetchTags();
        }
      } catch (apiErr) {
        if (db) {
          const docRef = doc(db, 'stores', targetStoreId, 'data', 'pending_tags');
          const snap = await getDoc(docRef);
          if (snap.exists()) {
            const list = snap.data().tags || [];
            const now = new Date().toISOString();
            const updated = list.map(t => {
              if (!selectedTagIds.includes(t.id) || t.status !== 'active') return t;
              const mrp = parseFloat(t.mrp) || 0;
              return {
                ...t,
                discountPercent: numDisc,
                soldPrice: mrp > 0 ? Math.round(mrp * (1 - numDisc / 100)) : t.soldPrice,
                updatedAt: now
              };
            });
            await setDoc(docRef, {
              tags: updated,
              lastUpdated: now
            }, { merge: true });
            setTags(updated);
            count = selectedTagIds.length;
          }
        }
      }
    } catch (e) {}
    clearSelection();
    setShowBatchDiscountModal(false);
    showToastMsg(`Updated discount to ${numDisc}% for ${count} tag(s)`, 'success');
  };

  // --- Hold Bag History: Track released bags (only after confirmation succeeds) ---
  const handleReleaseCustomerHoldWithHistory = async (batchId, customerName) => {
    const bag = customerHolds.find(b => b.batchId === batchId) || null;
    await handleReleaseCustomerHold(batchId, customerName, bag);
  };

  // --- Mark Tag as Billed (Manual Settlement) ---
  const handleMarkBilled = async (tagId, billNoPrompt) => {
    const billNo = billNoPrompt || window.prompt('Enter Bill No (or leave blank for manual combo):', 'B1G2-COMBO');
    if (billNo === null) return;

    try {
      try {
        const res = await axios.post(`${API_BASE}/api/pending-tags/${tagId}/mark-billed`, { billNo });
        await assertApiSuccess(res);
        fetchTags();
      } catch (apiErr) {
        if (db) {
          const docRef = doc(db, 'stores', targetStoreId, 'data', 'pending_tags');
          const snap = await getDoc(docRef);
          if (snap.exists()) {
            const list = snap.data().tags || [];
            const nowIso = new Date().toISOString();
            const updated = list.map(t => t.id === tagId ? {
              ...t,
              status: 'billed',
              billedInBillNo: billNo,
              billedAt: nowIso,
              resolvedAt: nowIso,
              updatedAt: nowIso
            } : t);
            await setDoc(docRef, {
              tags: updated,
              activeCount: updated.filter(t => t.status === 'active').length,
              lastUpdated: nowIso
            }, { merge: true });
            setTags(updated);
          }
        }
      }
      showToastMsg(`Tag resolved and marked as billed in ${billNo}!`, 'success');
    } catch (err) {
      showToastMsg('Failed to update tag: ' + err.message, 'error');
    }
  };

  // --- Restore Billed Tag Back to Active Pending (1-Click Failproof Recovery) ---
  const handleRestoreActive = async (tag) => {
    if (!tag?.id) return;
    if (!window.confirm(`Restore "${tag.articleName || tag.barcode}" (${tag.barcode}) back to Active Pending?`)) return;

    try {
      try {
        const res = await axios.post(`${API_BASE}/api/pending-tags/${tag.id}/restore-active`, {
          reason: 'Restored via Pending Tags Desk'
        });
        await assertApiSuccess(res);
        fetchTags();
      } catch (apiErr) {
        if (db) {
          const docRef = doc(db, 'stores', targetStoreId, 'data', 'pending_tags');
          const snap = await getDoc(docRef);
          if (snap.exists()) {
            const list = snap.data().tags || [];
            const nowIso = new Date().toISOString();
            const updated = list.map(t => t.id === tag.id ? {
              ...t,
              status: 'active',
              restoredFromBillNo: t.billedInBillNo || null,
              billedInBillNo: null,
              billedAt: null,
              billedNet: null,
              autoResolved: false,
              resolvedAt: null,
              manualRestoreAt: nowIso,
              updatedAt: nowIso
            } : t);
            await setDoc(docRef, {
              tags: updated,
              activeCount: updated.filter(x => x.status === 'active').length,
              lastUpdated: nowIso
            }, { merge: true });
            setTags(updated);
          }
        }
      }
      showToastMsg(`Restored ${tag.barcode} (${tag.articleName || 'Garment'}) back to Active Pending!`, 'success');
    } catch (err) {
      showToastMsg('Failed to restore tag: ' + err.message, 'error');
    }
  };

  // --- Delete Tag ---
  const handleDeleteTag = async (tagId) => {
    if (!window.confirm('Are you sure you want to remove this pending tag?')) return;
    try {
      try {
        const res = await axios.delete(`${API_BASE}/api/pending-tags/${tagId}`);
        await assertApiSuccess(res);
        fetchTags();
      } catch (apiErr) {
        if (db) {
          const docRef = doc(db, 'stores', targetStoreId, 'data', 'pending_tags');
          const snap = await getDoc(docRef);
          if (snap.exists()) {
            const list = snap.data().tags || [];
            const nowIso = new Date().toISOString();
            const updated = list.filter(t => t.id !== tagId);
            await setDoc(docRef, {
              tags: updated,
              activeCount: updated.filter(t => t.status === 'active').length,
              lastUpdated: nowIso
            }, { merge: true });
            setTags(updated);
          }
        }
      }
      showToastMsg('Tag removed.', 'success');
    } catch (err) {
      showToastMsg('Failed to remove tag: ' + err.message, 'error');
    }
  };

  // --- Copy Barcode to Clipboard ---
  const handleCopyBarcode = (barcode, id) => {
    if (!barcode) return;
    navigator.clipboard.writeText(barcode);
    setCopiedId(id);
    showToastMsg(`Barcode ${barcode} copied to clipboard!`, 'success');
    setTimeout(() => setCopiedId(null), 2500);
  };

    // --- Print 58mm/80mm Thermal Garment Tag ---
  const handlePrintSlip = (tag) => {
    setThermalTagModalData(tag);
  };

  // --- Copy WhatsApp Summary Brief to 8708788707 ---
  const handleCopyAllWhatsApp = async (customItems = null) => {
    const itemsToCopy = customItems || (filteredTags.length > 0 ? filteredTags : tags.filter(t => t.status === 'active'));

    if (!itemsToCopy || itemsToCopy.length === 0) {
      showToastMsg('No pending tags available to copy!', 'error');
      return;
    }

    const message = generatePendingTagsWhatsAppMessage(itemsToCopy, activeStore || 'Cobb Store');
    const targetPhone = TARGET_WHATSAPP_PHONE;

    // 1. Copy to clipboard
    let copied = false;
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(message);
        copied = true;
      }
    } catch (err) {
      console.warn('Clipboard write failed, using fallback', err);
    }

    if (!copied && typeof document !== 'undefined') {
      try {
        const textArea = document.createElement('textarea');
        textArea.value = message;
        textArea.style.position = 'fixed';
        textArea.style.opacity = '0';
        document.body.appendChild(textArea);
        textArea.focus();
        textArea.select();
        copied = document.execCommand('copy');
        document.body.removeChild(textArea);
      } catch (e) {}
    }

    // 2. Open WhatsApp link or chat
    const encoded = encodeURIComponent(message);
    const waUrl = encoded.length < 3000
      ? `https://wa.me/91${targetPhone}?text=${encoded}`
      : `https://wa.me/91${targetPhone}`;

    try {
      if (typeof window !== 'undefined' && window.open) {
        window.open(waUrl, '_blank');
      }
    } catch (e) {
      console.warn('Popup blocked, WhatsApp modal available', e);
    }

    // 3. Set preview modal & toast
    showToastMsg(`Copied WhatsApp brief for ${itemsToCopy.length} article(s)! (Target: ${targetPhone})`, 'success');
    setWhatsAppModal({
      message,
      count: itemsToCopy.length,
      phone: targetPhone
    });
  };

  // --- Filtering & Sorting ---
  // --- Aging Helper: calculates days pending and returns color class ---
  const getAgingInfo = (createdAt) => {
    if (!createdAt) return { days: 0, label: '', colorClass: '' };
    const days = Math.floor((Date.now() - new Date(createdAt).getTime()) / 86400000);
    if (days >= 4) return { days, label: `${days}d`, colorClass: 'bg-red-500/20 text-red-400 border-red-500/30' };
    if (days >= 2) return { days, label: `${days}d`, colorClass: 'bg-amber-500/20 text-amber-400 border-amber-500/30' };
    if (days >= 1) return { days, label: `${days}d`, colorClass: 'bg-slate-500/20 text-slate-400 border-slate-500/30' };
    return { days: 0, label: 'Today', colorClass: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/20' };
  };

  const filteredTags = useMemo(() => {
    let result = tags.filter(tag => {
      if (statusFilter === 'active') {
        if (tag.status !== 'active') return false;
        if (activeCustomerHoldFilter && tag.holdBatchId !== activeCustomerHoldFilter) return false;
      }
      if (statusFilter === 'holds') {
        if (tag.status !== 'active' || !tag.holdForCustomer) return false;
        if (activeCustomerHoldFilter && tag.holdBatchId !== activeCustomerHoldFilter) return false;
      }
      if (statusFilter === 'billed') {
        if (tag.status !== 'billed') return false;
        if (activeCustomerHoldFilter && tag.holdBatchId !== activeCustomerHoldFilter) return false;
      }

      if (selectedMrpFilter !== null && (Number(tag.mrp) || 0) !== Number(selectedMrpFilter)) {
        return false;
      }

      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase();
      return (
        (tag.barcode && tag.barcode.toLowerCase().includes(q)) ||
        (tag.articleNo && tag.articleNo.toLowerCase().includes(q)) ||
        (tag.articleName && tag.articleName.toLowerCase().includes(q)) ||
        (tag.customerPhone && tag.customerPhone.includes(q)) ||
        (tag.holdCustomerName && tag.holdCustomerName.toLowerCase().includes(q)) ||
        (tag.holdCustomerPhone && tag.holdCustomerPhone.includes(q)) ||
        (tag.holdBagNo && tag.holdBagNo.toLowerCase().includes(q)) ||
        (tag.salesperson && tag.salesperson.toLowerCase().includes(q)) ||
        (tag.billedInBillNo && tag.billedInBillNo.toLowerCase().includes(q))
      );
    });

    result = [...result].sort((a, b) => {
      const mrpA = Number(a.mrp) || 0;
      const mrpB = Number(b.mrp) || 0;
      const soldA = Number(a.soldPrice) || 0;
      const soldB = Number(b.soldPrice) || 0;
      const discA = Number(a.discountPercent) || 0;
      const discB = Number(b.discountPercent) || 0;
      const dateA = new Date(a.createdAt || 0).getTime();
      const dateB = new Date(b.createdAt || 0).getTime();

      switch (sortBy) {
        case 'low_to_high':
        case 'price_asc':
          return mrpA - mrpB;
        case 'high_to_low':
        case 'price_desc':
          return mrpB - mrpA;
        case 'sold_asc':
          return soldA - soldB;
        case 'sold_desc':
          return soldB - soldA;
        case 'discount_desc':
          return discB - discA;
        case 'discount_asc':
          return discA - discB;
        case 'oldest':
          return dateA - dateB;
        case 'newest':
        default:
          return dateB - dateA;
      }
    });

    return result;
  }, [tags, statusFilter, searchQuery, sortBy, selectedMrpFilter, activeCustomerHoldFilter]);

  const tagsResetKey = `${statusFilter}|${activeCustomerHoldFilter || ''}|${selectedMrpFilter ?? ''}|${searchQuery}|${sortBy}`;
  const {
    page: tagsPage,
    setPage: setTagsPage,
    totalItems: totalTagsCount,
    totalPages: totalTagsPages,
    startIndex: tagsStartIdx,
    endIndex: tagsEndIdx,
    pageItems: pagedTags
  } = usePagination(filteredTags, 25, tagsResetKey);

  // --- Quick MRP Group Summary (e.g. ₹1,899 (4 pcs), ₹2,499 (3 pcs - Combo Ready!)) ---
  const mrpGroups = useMemo(() => {
    const relevantTags = tags.filter(t => {
      if (statusFilter === 'active') return t.status === 'active';
      if (statusFilter === 'billed') return t.status === 'billed';
      return true;
    });

    const groups = {};
    relevantTags.forEach(t => {
      const mrp = Number(t.mrp) || 0;
      if (!groups[mrp]) {
        groups[mrp] = { mrp, count: 0, items: [] };
      }
      groups[mrp].count += 1;
      groups[mrp].items.push(t);
    });

    return Object.values(groups).sort((a, b) => a.mrp - b.mrp);
  }, [tags, statusFilter]);

  // --- Smart B1G2 Combo Suggester (Find sets of 3 pending tags in similar category) ---
  // Rule: Only suggest combos for items with ≥65% discount (true B1G2 territory)
  const comboSuggestions = useMemo(() => {
    // Exclude customer hold tags so they NEVER mix in generic store combos!
    // Also exclude items with discount < 65% — below that it's not a real B1G2 deal
    const active = tags.filter(t => t.status === 'active' && !t.holdForCustomer && (Number(t.discountPercent) || 0) >= 65);
    const grouped = {};
    active.forEach(t => {
      const key = t.section || 'General';
      if (!grouped[key]) grouped[key] = [];
      grouped[key].push(t);
    });
    const triplets = [];
    Object.entries(grouped).forEach(([section, list]) => {
      const sortedList = [...list].sort((a, b) => (Number(b.mrp) || 0) - (Number(a.mrp) || 0));
      if (sortedList.length >= 3) {
        for (let i = 0; i + 2 < sortedList.length; i += 3) {
          triplets.push({
            section,
            items: [sortedList[i], sortedList[i + 1], sortedList[i + 2]],
            totalMrp: (Number(sortedList[i].mrp) || 0) + (Number(sortedList[i + 1].mrp) || 0) + (Number(sortedList[i + 2].mrp) || 0),
            totalCollected: (Number(sortedList[i].soldPrice) || 0) + (Number(sortedList[i + 1].soldPrice) || 0) + (Number(sortedList[i + 2].soldPrice) || 0)
          });
        }
      }
    });
    return triplets;
  }, [tags]);

  return (
    <div className="space-y-6 pb-12">
      {/* Toast Notification */}
      {toast && (
        <div className={`fixed bottom-6 right-6 z-50 flex items-center gap-2 px-4 py-3 rounded-xl shadow-2xl text-sm font-semibold transition-all ${
          toast.type === 'error'
            ? 'bg-rose-500 text-white'
            : 'bg-emerald-500 text-white'
        }`}>
          {toast.type === 'error' ? <AlertTriangle className="w-5 h-5" /> : <CheckCircle2 className="w-5 h-5" />}
          <span>{toast.msg}</span>
        </div>
      )}

      {/* Top Banner & Title Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 p-6 rounded-2xl bg-gradient-to-r from-slate-900 via-slate-800 to-rose-950/40 border border-slate-700/60 shadow-xl text-white">
        <div>
          <div className="flex flex-wrap items-center gap-2.5 mb-2">
            <div className={`p-2 rounded-lg border ${
              subDesk === 'damages'
                ? 'bg-red-500/20 text-red-400 border-red-500/30'
                : 'bg-rose-500/20 text-rose-400 border-rose-500/30'
            }`}>
              {subDesk === 'damages' ? <ShieldAlert className="w-6 h-6 text-red-400" /> : <Tag className="w-6 h-6" />}
            </div>
            <h1 className="text-2xl font-black tracking-tight">
              {subDesk === 'damages' ? 'Damage & Quarantine Desk' : 'Pending Tag Desk'}
            </h1>
            <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
              subDesk === 'damages'
                ? 'bg-red-500/20 text-red-300 border-red-500/30'
                : 'bg-amber-500/20 text-amber-300 border-amber-500/30'
            }`}>
              {subDesk === 'damages' ? 'Store Admin Exclusive Control' : 'B1G2 Single-Piece Manager'}
            </span>

            {/* Sub-Desk Switcher */}
            <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-800/80 border border-slate-700/80 ml-2">
              <button
                type="button"
                onClick={() => setSubDesk('tags')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-2 ${
                  subDesk === 'tags'
                    ? 'bg-rose-600 text-white shadow-md shadow-rose-500/25'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <Tag className="w-3.5 h-3.5" />
                <span>🏷️ B1G2 Pending Tags</span>
                <span className="px-1.5 py-0.2 rounded-full text-[10px] font-extrabold bg-white/20 text-white">
                  {summary.activeCount}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setSubDesk('damages')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-2 ${
                  subDesk === 'damages'
                    ? 'bg-red-600 text-white shadow-md shadow-red-500/25'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <ShieldAlert className="w-3.5 h-3.5" />
                <span>⚠️ Damage & Quarantine Desk</span>
                {damagesSummary.quarantinedCount > 0 ? (
                  <span className="px-1.5 py-0.2 rounded-full text-[10px] font-extrabold bg-white text-red-700">
                    {damagesSummary.quarantinedCount}
                  </span>
                ) : (
                  <span className="px-1.5 py-0.2 rounded-full text-[10px] font-extrabold bg-white/20 text-white">
                    0
                  </span>
                )}
              </button>
            </div>
          </div>
          <p className="text-xs text-slate-300">
            {subDesk === 'damages'
              ? 'Quarantined defective apparel vault. Only Store Admin has authority to tailor-restock, RTV-dispatch to Cobb HO, or discard records.'
              : 'Track single pieces sold at custom discount percentages under the Buy 1 Get 2 Free scheme. Auto-clears when billed into POS!'}
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          {subDesk === 'tags' ? (
            <>
              <button
                onClick={() => fetchTags(true)}
                disabled={refreshing}
                className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-slate-800/80 hover:bg-slate-700 border border-slate-600/60 text-xs font-semibold text-slate-200 transition-all active:scale-95 disabled:opacity-50"
                title="Auto-checks against live POS billing database"
              >
                <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin text-rose-400' : ''}`} />
                <span>{refreshing ? 'Checking POS...' : 'Sync with POS'}</span>
              </button>

              <button
                type="button"
                onClick={() => handleCopyAllWhatsApp()}
                className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white text-xs font-bold shadow-lg shadow-emerald-500/25 transition-all active:scale-95 cursor-pointer"
                title="Create and copy WhatsApp message to 8708788707 with barcode briefs of all pending tags"
              >
                <Copy className="w-4 h-4" />
                <span>Copy All (WhatsApp)</span>
              </button>

              <button
                type="button"
                onClick={handleExportPendingTagsBackup}
                className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-slate-800/80 hover:bg-slate-700 border border-slate-600/60 text-xs font-semibold text-emerald-300 transition-all active:scale-95 cursor-pointer"
                title="Download Pending Tags backup (JSON + CSV)"
              >
                <Download className="w-4 h-4" />
                <span>Export Backup</span>
              </button>

              {['owner', 'admin', 'manager'].includes(String(currentRole || '').toLowerCase()) && (
                <button
                  type="button"
                  onClick={handleOpenBackupModal}
                  className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-slate-800/80 hover:bg-slate-700 border border-amber-500/40 text-xs font-semibold text-amber-300 transition-all active:scale-95 cursor-pointer"
                  title="View daily local & Cloud snapshots or restore"
                >
                  <Database className="w-4 h-4" />
                  <span>Backups</span>
                </button>
              )}

              <button
                onClick={() => setThermalTagModalData({ isQuickCategoryMrp: true })}
                className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white text-xs font-bold shadow-lg shadow-blue-500/25 transition-all active:scale-95"
                title="Print replacement price tag for any garment by Category and MRP"
              >
                <Printer className="w-4 h-4" />
                <span>Print Any Tag (Cat + MRP)</span>
              </button>

              <button
                onClick={() => setShowDefectModal(true)}
                className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-gradient-to-r from-red-600 to-rose-600 hover:from-red-700 hover:to-rose-700 text-white text-xs font-bold shadow-lg shadow-red-500/25 transition-all active:scale-95"
                title="Quarantine a damaged or defective garment"
              >
                <ShieldAlert className="w-4 h-4" />
                <span>Report Damage</span>
              </button>

              <button
                type="button"
                onClick={openNewHoldBagModal}
                className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-700 hover:to-indigo-700 text-white text-xs font-bold shadow-lg shadow-purple-500/25 transition-all active:scale-95"
                title="Create a dedicated hold bag and scan multiple tags directly for a specific customer"
              >
                <Briefcase className="w-4 h-4" />
                <span>+ Hold for Customer</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setBulkAddItems([]);
                  setBulkAddScanQuery('');
                  setBulkAddScanError('');
                  setBulkAddPasteText('');
                  setShowBulkAddModal(true);
                }}
                className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 text-white text-xs font-bold shadow-lg shadow-amber-500/25 transition-all active:scale-95"
                title="Rapid continuous scan or paste multiple barcodes at once"
              >
                <Layers className="w-4 h-4" />
                <span>+ Multi-Tag Rapid Add</span>
              </button>

              <button
                onClick={() => setShowAddModal(true)}
                className="flex items-center gap-2 px-4 py-2 rounded-xl bg-gradient-to-r from-rose-500 to-amber-500 hover:from-rose-600 hover:to-amber-600 text-white text-xs font-bold shadow-lg shadow-rose-500/25 transition-all active:scale-95"
              >
                <Plus className="w-4 h-4" />
                <span>Add Pending Tag</span>
              </button>
            </>
          ) : (
            <>
              <button
                onClick={() => fetchDamages(true)}
                disabled={isSyncingDamages}
                className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-slate-800/80 hover:bg-slate-700 border border-slate-600/60 text-xs font-semibold text-slate-200 transition-all active:scale-95 disabled:opacity-50"
                title="Sync damage records between POS & Cloud"
              >
                <RefreshCw className={`w-4 h-4 ${isSyncingDamages ? 'animate-spin' : ''}`} />
                <span>{isSyncingDamages ? 'Syncing...' : 'Sync Damages'}</span>
              </button>

              <button
                onClick={() => setShowDefectModal(true)}
                className="flex items-center gap-2 px-4 py-2 rounded-xl bg-gradient-to-r from-red-600 to-rose-600 hover:from-red-700 hover:to-rose-700 text-white text-xs font-bold shadow-lg shadow-red-500/25 transition-all active:scale-95"
                title="Quarantine a damaged or defective garment"
              >
                <ShieldAlert className="w-4 h-4" />
                <span>+ Quarantine Garment</span>
              </button>
            </>
          )}
        </div>
      </div>

      {subDesk === 'tags' && (
        <div className="space-y-6">

      {/* Bento Metric Cards */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3.5">
        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 font-medium mb-1">
            <span>Active Pending</span>
            <span className="relative flex h-2 w-2">
              <span className="relative inline-flex rounded-full h-2 w-2 bg-rose-500"></span>
            </span>
          </div>
          <div className="text-2xl font-black text-rose-600 dark:text-rose-400">
            {summary.activeCount}
          </div>
          <div className="text-[10px] text-slate-400 mt-1">Tags at counter waiting for combo</div>
        </div>

        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
          <div className="text-xs text-slate-500 dark:text-slate-400 font-medium mb-1">Total Pending MRP</div>
          <div className="text-2xl font-black text-slate-800 dark:text-slate-100">
            ₹{Number(summary.activeMrpValue || 0).toLocaleString('en-IN')}
          </div>
          <div className="text-[10px] text-slate-400 mt-1">Retail value of physical tags</div>
        </div>

        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
          <div className="text-xs text-slate-500 dark:text-slate-400 font-medium mb-1">Cash Realized</div>
          <div className="text-2xl font-black text-emerald-600 dark:text-emerald-400">
            ₹{Number(summary.activeRealizedValue || 0).toLocaleString('en-IN')}
          </div>
          <div className="text-[10px] text-slate-400 mt-1">Money collected from single pcs</div>
        </div>

        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
          <div className="text-xs text-slate-500 dark:text-slate-400 font-medium mb-1">Avg Discount %</div>
          <div className="text-2xl font-black text-amber-600 dark:text-amber-400">
            {summary.avgDiscountPct}%
          </div>
          <div className="text-[10px] text-slate-400 mt-1">Single piece discount rate</div>
        </div>

        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm col-span-2 md:col-span-1">
          <div className="text-xs text-slate-500 dark:text-slate-400 font-medium mb-1">Billed Today</div>
          <div className="text-2xl font-black text-blue-600 dark:text-blue-400">
            {summary.billedTodayCount}
          </div>
          <div className="text-[10px] text-slate-400 mt-1">Auto-detected in POS bills</div>
        </div>
      </div>

      {/* Smart B1G2 Combo Suggester Card (When 3 pieces in category are ready) */}
      {comboSuggestions.length > 0 && statusFilter !== 'billed' && (
        <div className="p-4 rounded-2xl bg-gradient-to-r from-amber-500/15 via-amber-500/5 to-transparent border border-amber-500/30 dark:border-amber-500/20 shadow-sm">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 mb-2">
            <div className="flex items-center gap-2 text-amber-600 dark:text-amber-400 font-bold text-sm">
              <Sparkles className="w-4 h-4 animate-spin text-amber-500" />
              <span>Ready for B1G2 Billing! ({comboSuggestions.length} Combos can be generated)</span>
            </div>
            <span className="text-[11px] text-amber-700/80 dark:text-amber-300/80 font-medium">
              1-Click loads all 3 into Speed POS & applies B1G2 Free
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mt-2">
            {comboSuggestions.map((combo, idx) => (
              <div key={idx} className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-amber-300/70 dark:border-amber-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs shadow-sm">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-slate-800 dark:text-slate-200">{combo.section} Triplet:</span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                      B1G2 Ready
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 mt-2 flex-wrap">
                    <span className="text-[10px] uppercase font-black text-amber-700 dark:text-amber-400">MRPs:</span>
                    {combo.items.map((it, i) => (
                      <span key={i} className="px-2 py-0.5 rounded-md bg-amber-500/20 border border-amber-500/30 text-amber-900 dark:text-amber-200 font-black text-xs">
                        ₹{Number(it.mrp || 0).toLocaleString('en-IN')}
                      </span>
                    ))}
                    <span className="text-slate-400 font-bold text-xs">=</span>
                    <span className="font-black text-slate-900 dark:text-white text-xs">
                      ₹{combo.totalMrp.toLocaleString('en-IN')} Total MRP
                    </span>
                  </div>
                  <div className="text-slate-500 dark:text-slate-400 text-[11px] mt-1">
                    <span>3 Tags</span>
                    <span>•</span>
                    <span className="text-rose-500 font-bold">
                      Discount: -₹{(combo.totalMrp - Math.max(...combo.items.map(x => Number(x.mrp) || 0))).toLocaleString('en-IN')} ({Math.round(((combo.totalMrp - Math.max(...combo.items.map(x => Number(x.mrp) || 0))) / combo.totalMrp) * 100)}% Off)
                    </span>
                    <span>•</span>
                    <span>Single-piece cash: <strong className="text-emerald-600 dark:text-emerald-400">₹{combo.totalCollected.toLocaleString('en-IN')}</strong></span>
                  </div>
                  <div className="flex items-center gap-1.5 mt-1 font-mono text-[10px] text-slate-400">
                    {combo.items.map(it => it.barcode).join(' • ')}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    onClick={() => {
                      const codes = combo.items.map(x => x.barcode).join(' | ');
                      navigator.clipboard.writeText(codes);
                      showToastMsg(`Copied 3 Barcodes: ${codes}`, 'success');
                    }}
                    className="p-2 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 transition-all"
                    title="Copy 3 barcodes"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => openTripletBreakdown(combo.items, `${combo.section} Triplet`)}
                    className="px-3 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-slate-950 font-black text-xs flex items-center gap-1.5 shadow-md shadow-amber-500/20 transition-all active:scale-95"
                    title="Transfer these 3 garments directly into Speed Billing POS under B1G2 promo"
                  >
                    <Zap className="w-3.5 h-3.5 fill-current" />
                    <span>Bill Triplet</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Filter, Sort and Search Bar */}
      <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
        {/* Status Filter Tabs - iOS Segmented Control */}
        <div className="flex items-center bg-slate-200/60 dark:bg-white/10 p-1 rounded-xl overflow-x-auto">
          <button
            type="button"
            onClick={() => { setStatusFilter('active'); setActiveCustomerHoldFilter(null); }}
            className={`flex-1 sm:flex-none px-4 py-1.5 rounded-lg text-xs font-semibold transition-all whitespace-nowrap ${
              statusFilter === 'active'
                ? 'bg-[#181d27] text-white border border-rose-500/40 shadow-xs'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            Active Pending ({summary.activeCount})
          </button>

          <button
            type="button"
            onClick={() => { setStatusFilter('holds'); setActiveCustomerHoldFilter(null); }}
            className={`flex-1 sm:flex-none px-4 py-1.5 rounded-lg text-xs font-semibold transition-all whitespace-nowrap flex items-center gap-1.5 ${
              statusFilter === 'holds'
                ? 'bg-[#181d27] text-white border border-rose-500/40 shadow-xs'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Briefcase className="w-3.5 h-3.5 text-rose-500" />
            <span>Customer Hold Bags ({customerHolds.length} Bags / {customerHoldTagsCount} Pcs)</span>
          </button>

          <button
            type="button"
            onClick={() => { setStatusFilter('billed'); setActiveCustomerHoldFilter(null); }}
            className={`flex-1 sm:flex-none px-4 py-1.5 rounded-lg text-xs font-semibold transition-all whitespace-nowrap ${
              statusFilter === 'billed'
                ? 'bg-[#181d27] text-white border border-rose-500/40 shadow-xs'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            Auto-Billed / Resolved ({summary.billedCount})
          </button>

          <button
            onClick={() => setStatusFilter('all')}
            className={`flex-1 sm:flex-none px-4 py-1.5 rounded-lg text-xs font-semibold transition-all whitespace-nowrap ${
              statusFilter === 'all'
                ? 'bg-[#181d27] text-white border border-rose-500/40 shadow-xs'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            All Tags ({tags.length})
          </button>
        </div>

        {/* Sort Controls & Search Bar */}
        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
          {/* Quick 1-Click Low to High / High to Low Buttons */}
          <div className="flex items-center bg-slate-100 dark:bg-slate-800/80 p-1 rounded-xl border border-slate-200 dark:border-slate-700 shrink-0">
            <button
              onClick={() => setSortBy('low_to_high')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all ${
                sortBy === 'low_to_high'
                  ? 'bg-rose-500 text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
              title="Sort articles by Price: Low to High"
            >
              <ArrowUp className="w-3.5 h-3.5" />
              <span>Low to High</span>
            </button>
            <button
              onClick={() => setSortBy('high_to_low')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all ${
                sortBy === 'high_to_low'
                  ? 'bg-rose-500 text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
              title="Sort articles by Price: High to Low"
            >
              <ArrowDown className="w-3.5 h-3.5" />
              <span>High to Low</span>
            </button>
          </div>

          {/* Advanced Sort Dropdown */}
          <div className="relative shrink-0">
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              className="pl-2.5 pr-8 py-1.5 text-xs font-semibold rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-rose-500 appearance-none cursor-pointer"
              title="Choose sorting criteria"
            >
              <option value="newest">🕒 Newest First</option>
              <option value="oldest">🕒 Oldest First</option>
              <option value="low_to_high">⬆️ MRP: Low to High</option>
              <option value="high_to_low">⬇️ MRP: High to Low</option>
              <option value="sold_asc">⬆️ Sold Price: Low to High</option>
              <option value="sold_desc">⬇️ Sold Price: High to Low</option>
              <option value="discount_desc">⬇️ Discount %: High to Low</option>
              <option value="discount_asc">⬆️ Discount %: Low to High</option>
            </select>
            <ArrowUpDown className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>

          {/* View Mode Toggle: List vs Grid */}
          <div className="flex items-center bg-slate-100 dark:bg-slate-800/80 p-1 rounded-xl border border-slate-200 dark:border-slate-700 shrink-0">
            <button
              onClick={() => setViewMode('list')}
              className={`p-1.5 rounded-lg text-xs font-bold flex items-center gap-1 transition-all ${
                viewMode === 'list'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-400 hover:text-slate-600 dark:hover:text-slate-200'
              }`}
              title="Compact List View"
            >
              <List className="w-4 h-4" />
              <span className="hidden sm:inline text-[11px]">List</span>
            </button>
            <button
              onClick={() => setViewMode('grid')}
              className={`p-1.5 rounded-lg text-xs font-bold flex items-center gap-1 transition-all ${
                viewMode === 'grid'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-400 hover:text-slate-600 dark:hover:text-slate-200'
              }`}
              title="Card Grid View"
            >
              <LayoutGrid className="w-4 h-4" />
              <span className="hidden sm:inline text-[11px]">Cards</span>
            </button>
          </div>

          {/* Search Box */}
          <div className="relative flex-1 sm:w-56 min-w-[160px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search barcode, article..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-rose-500"
            />
          </div>

          {/* Quick Copy All WhatsApp Button */}
          <button
            type="button"
            onClick={() => handleCopyAllWhatsApp()}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white text-xs font-bold transition-all active:scale-95 shrink-0 shadow-sm cursor-pointer"
            title="Copy WhatsApp summary of current articles with barcodes to 8708788707"
          >
            <Copy className="w-3.5 h-3.5" />
            <span>Copy All</span>
          </button>
        </div>
      </div>

      {/* Quick MRP Group Filter Chips (e.g. ₹1,899 [4 pcs], ₹2,499 [3 pcs - Combo Ready!]) */}
      {mrpGroups.length > 0 && (
        <div className="flex items-center gap-2 overflow-x-auto pb-1 pt-0.5 no-scrollbar">
          <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 font-bold shrink-0 mr-1">
            <Tag className="w-3.5 h-3.5 text-amber-500" />
            <span>MRP Groups:</span>
          </div>

          {/* All MRPs button */}
          <button
            onClick={() => setSelectedMrpFilter(null)}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 flex items-center gap-1.5 ${
              selectedMrpFilter === null
                ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900 shadow-sm'
                : 'bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300'
            }`}
          >
            <span>All MRPs</span>
            <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-bold ${
              selectedMrpFilter === null
                ? 'bg-white/20 text-white dark:bg-slate-900/20 dark:text-slate-900'
                : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
            }`}>
              {mrpGroups.reduce((s, g) => s + g.count, 0)}
            </span>
          </button>

          {/* Individual MRP Group Chips */}
          {mrpGroups.map((group) => {
            const isReadyForCombo = group.count >= 3;
            const isSelected = selectedMrpFilter === group.mrp;
            const comboCount = Math.floor(group.count / 3);

            return (
              <div key={group.mrp} className="flex items-center gap-1 shrink-0">
                <button
                  onClick={() => setSelectedMrpFilter(isSelected ? null : group.mrp)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-2 border ${
                    isSelected
                      ? 'bg-amber-500 text-slate-950 border-amber-400 shadow-md shadow-amber-500/20 ring-2 ring-amber-400/50'
                      : isReadyForCombo
                      ? 'bg-amber-500/10 hover:bg-amber-500/20 text-amber-900 dark:text-amber-200 border-amber-400/50 dark:border-amber-500/40'
                      : 'bg-white dark:bg-slate-800/80 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                  }`}
                  title={isReadyForCombo ? `${comboCount} B1G2 Combo(s) can be made with this exact MRP!` : `Filter by ₹${group.mrp.toLocaleString('en-IN')}`}
                >
                  <span className="font-mono font-black text-sm">
                    ₹{group.mrp.toLocaleString('en-IN')}
                  </span>
                  
                  <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-bold ${
                    isSelected
                      ? 'bg-slate-950 text-amber-300'
                      : isReadyForCombo
                      ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-500/30 font-black'
                      : 'bg-slate-100 dark:bg-slate-700 text-slate-500 dark:text-slate-400'
                  }`}>
                    {group.count} {group.count === 1 ? 'pc' : 'pcs'}
                  </span>

                  {isReadyForCombo && (
                    <span className="flex items-center gap-0.5 text-[10px] font-black text-amber-600 dark:text-amber-400">
                      <Sparkles className="w-3 h-3 animate-spin text-amber-500" />
                      <span>{comboCount} Combo{comboCount > 1 ? 's' : ''} Ready!</span>
                    </span>
                  )}
                </button>

                {/* 1-Click Bill 3 button for Ready MRP groups */}
                {isReadyForCombo && statusFilter !== 'billed' && (
                  <button
                    onClick={() => {
                      const firstThree = group.items.slice(0, 3);
                      openTripletBreakdown(firstThree, `₹${group.mrp.toLocaleString('en-IN')} MRP Group`);
                    }}
                    className="px-2 py-1.5 rounded-lg bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-slate-950 text-[11px] font-black flex items-center gap-1 shadow-sm active:scale-95 transition-all"
                    title={`1-Click: Bill 3 pieces of ₹${group.mrp.toLocaleString('en-IN')} under B1G2 in Speed Billing`}
                  >
                    <Zap className="w-3 h-3 fill-current" />
                    <span>Bill 3</span>
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Customer Hold Bags Vault View */}
      {statusFilter === 'holds' && (
        <div className="space-y-4">
          <div className="p-4 rounded-2xl bg-gradient-to-r from-purple-950/40 via-slate-900 to-indigo-950/40 border border-purple-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-purple-500/20 text-purple-300 border border-purple-500/30">
                <Briefcase className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-extrabold text-sm text-purple-200">
                  Customer Hold Vault — Dedicated Garment Bags ({customerHolds.length} Bags Active)
                </h3>
                <p className="text-slate-400 text-[11px] mt-0.5">
                  Garments in this vault are held together for specific customers. They are 100% isolated from general rack pieces and excluded from random store combos!
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => setShowHoldHistory(prev => !prev)}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all border shrink-0 ${
                  showHoldHistory
                    ? 'bg-purple-500/25 text-purple-200 border-purple-400'
                    : 'bg-slate-800 text-slate-300 border-slate-700 hover:text-white'
                }`}
                title="View log of past released or billed customer hold bags"
              >
                <Clock className="w-3.5 h-3.5" />
                <span>Bag History {combinedHoldBagHistory.length > 0 ? `(${combinedHoldBagHistory.length})` : ''}</span>
              </button>

              <button
                type="button"
                onClick={openNewHoldBagModal}
                className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white font-bold text-xs flex items-center gap-1.5 shadow-md shadow-purple-500/20 active:scale-95 transition-all shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span>+ New Customer Hold Bag</span>
              </button>
            </div>
          </div>

          {/* Customer Hold Bag Historical Log Drawer */}
          {showHoldHistory && (
            <div className="p-4 rounded-2xl bg-slate-900 border border-purple-500/30 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Clock className="w-4 h-4 text-purple-400" />
                  <span className="text-xs font-bold text-purple-200 uppercase tracking-wide">
                    Recent Customer Hold Bag History ({combinedHoldBagHistory.length})
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowHoldHistory(false)}
                  className="p-1 rounded-lg text-slate-400 hover:text-white text-xs"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {combinedHoldBagHistory.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-500">
                  No completed or released bags yet. Released or billed bags will be archived here.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {combinedHoldBagHistory.map((hb, idx) => (
                    <div key={hb.batchId + '_' + idx} className="p-3 rounded-xl bg-slate-800/80 border border-slate-700/80 text-xs space-y-2">
                      <div className="flex items-start justify-between">
                        <div>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-bold text-white">{hb.bagNo || 'BAG'}</span>
                            <span className={`px-1.5 py-0.2 rounded text-[10px] font-bold ${
                              hb.action === 'billed'
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : 'bg-slate-700 text-slate-300'
                            }`}>
                              {hb.action === 'billed' ? `✅ Billed${hb.billNo ? ` (${hb.billNo})` : ''}` : '↩️ Released to Rack'}
                            </span>
                          </div>
                          <div className="text-slate-300 font-semibold mt-0.5">{hb.customerName}</div>
                          {hb.customerPhone && <div className="text-slate-400 text-[10px]">{hb.customerPhone}</div>}
                        </div>
                        <div className="text-right">
                          <span className="font-bold text-purple-400">{hb.count || hb.tags?.length || 0} pcs</span>
                          <div className="text-[10px] text-slate-400">₹{(hb.totalMrp || 0).toLocaleString('en-IN')}</div>
                        </div>
                      </div>
                      <div className="text-[10px] text-slate-500 border-t border-slate-700/60 pt-1">
                        Archived: {new Date(hb.billedAt || hb.releasedAt || Date.now()).toLocaleString('en-IN', { dateStyle: 'short', timeStyle: 'short' })}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {customerHolds.length === 0 ? (
            <div className="py-16 text-center border-2 border-dashed border-purple-500/30 rounded-2xl bg-purple-500/5">
              <Briefcase className="w-12 h-12 text-purple-400 mx-auto mb-3" />
              <h3 className="text-sm font-bold text-slate-800 dark:text-slate-200">
                No Customer Hold Bags Active
              </h3>
              <p className="text-xs text-slate-500 max-w-sm mx-auto mt-1 mb-4">
                When a customer picks a large quantity of garments, hold their tags together so they do not mix with other store tags.
              </p>
              <button
                type="button"
                onClick={openNewHoldBagModal}
                className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold transition-all shadow-md"
              >
                + Create First Customer Hold Bag
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {customerHolds.map((bag) => {
                const aging = getAgingInfo(bag.createdAt);
                return (
                <div
                  key={bag.batchId}
                  className="p-5 rounded-2xl border border-red-500/25 bg-[#0D0E12] shadow-xl hover:border-red-500/40 transition-all flex flex-col justify-between space-y-4"
                >
                  <div className="space-y-3">
                    {/* Header */}
                    <div className="flex items-start justify-between gap-2 border-b border-white/8 pb-3">
                      <div>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="px-2.5 py-0.5 rounded-md text-xs font-black bg-red-600 text-white shadow-xs">
                            {bag.bagNo ? `BAG #${bag.bagNo}` : 'HOLD BAG'}
                          </span>
                          {aging.label && (
                            <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${aging.colorClass}`}>
                              {aging.label}
                            </span>
                          )}
                          <span className="text-xs font-semibold text-slate-400">
                            {new Date(bag.createdAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 mt-1.5">
                          <h4 className="text-base font-extrabold text-white flex items-center gap-1.5">
                            <User className="w-4 h-4 text-red-500" />
                            <span>{bag.customerName}</span>
                          </h4>
                          <button
                            type="button"
                            onClick={() => openEditHoldBagModal(bag)}
                            className="p-1 rounded-lg text-slate-500 hover:text-amber-400 hover:bg-white/5 transition-colors"
                            title="Edit customer name, phone, bag #, or notes"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        {bag.customerPhone && (
                          <div className="text-xs text-slate-400 flex items-center gap-1 mt-0.5">
                            <Phone className="w-3 h-3 text-slate-400" />
                            <span>{bag.customerPhone}</span>
                          </div>
                        )}
                      </div>
                      <div className="text-right">
                        <div className="text-xl font-black text-red-500">
                          {bag.count} <span className="text-xs font-semibold text-slate-400">pcs</span>
                        </div>
                        <div className="text-xs font-extrabold text-slate-200 mt-0.5">
                          ₹{bag.totalMrp.toLocaleString('en-IN')} MRP
                        </div>
                      </div>
                    </div>

                    {/* Notes if any */}
                    {bag.notes && (
                      <div className="p-2 rounded-lg bg-red-500/10 border border-red-500/20 text-[11px] text-red-300 font-medium">
                        📝 {bag.notes}
                      </div>
                    )}

                    {/* Items List in Bag Header + Add Item Action */}
                    <div className="flex items-center justify-between pt-1 pb-0.5 border-t border-white/5">
                      <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                        Garments in Bag ({bag.count})
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setBagToAddItemTo(bag);
                          setAddBagTab('scan');
                          setAddBagScanQuery('');
                          setAddBagScanError('');
                          setAddBagStagedItem(null);
                          setRackSearchQuery('');
                        }}
                        className="px-2 py-0.5 rounded-lg bg-red-600/15 hover:bg-red-600 text-red-500 hover:text-white border border-red-500/30 text-[10px] font-bold flex items-center gap-1 transition-all"
                        title="Add garments into this customer bag"
                      >
                        <Plus className="w-3 h-3" />
                        <span>+ Add Item</span>
                      </button>
                    </div>

                    {/* Items List in Bag */}
                    <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                      {bag.tags.map((item, idx) => (
                        <div
                          key={item.id || idx}
                          className="flex items-center justify-between p-2 rounded-xl bg-black/40 border border-white/5 text-xs hover:border-white/10 transition-colors"
                        >
                          <div className="min-w-0 pr-2">
                            <div className="font-bold text-slate-200 truncate">
                              {item.articleName || item.articleNo}
                            </div>
                            <div className="flex items-center gap-1.5 text-[10px] text-slate-400 font-mono mt-0.5">
                              <span className="text-white/80">{item.barcode}</span>
                              <span>•</span>
                              <span>Size {item.size || 'Free'}</span>
                              {item.color && (
                                <>
                                  <span>•</span>
                                  <span>{item.color}</span>
                                </>
                              )}
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <div className="text-right">
                              <div className="font-black text-white">
                                ₹{Number(item.mrp || 0).toLocaleString('en-IN')}
                              </div>
                              <div className="text-[10px] text-red-400 font-bold">
                                ₹{Number(item.soldPrice || 0).toLocaleString('en-IN')}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => setItemToRemoveFromBag({ item, bag })}
                              className="p-1 rounded-lg text-slate-500 hover:text-red-400 hover:bg-red-500/10 transition-colors"
                              title="Remove garment from this customer bag"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Actions Footer */}
                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleBillCustomerHold(bag, 'speed_billing')}
                      className="flex-1 min-w-[115px] py-2 px-3 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-slate-950 font-black text-xs flex items-center justify-center gap-1.5 shadow-md shadow-amber-500/20 active:scale-95 transition-all"
                      title="Send all garments of this customer directly to Speed Billing POS under B1G2"
                    >
                      <Zap className="w-3.5 h-3.5 fill-current" />
                      <span>Bill This Bag</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleBillCustomerHold(bag, 'manual')}
                      className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-emerald-500/20 hover:text-emerald-400 text-slate-700 dark:text-slate-200 transition-colors"
                      title="Mark bag as already billed in RPD / POS (enter Bill No)"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                    </button>

                    <button
                      type="button"
                      onClick={() => setCustomerBagModalData(bag)}
                      className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition-colors"
                      title="Print 58mm/80mm Thermal Slip for this Garment Bag"
                    >
                      <Printer className="w-4 h-4" />
                    </button>

                    {bag.customerPhone && (
                      <button
                        type="button"
                        onClick={() => handleWhatsAppHoldCustomer(bag)}
                        className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-emerald-500/20 hover:text-emerald-400 text-emerald-500 transition-colors"
                        title={`Send polite hold reminder to customer on WhatsApp (${bag.customerPhone})`}
                      >
                        <MessageCircle className="w-4 h-4" />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => handleCopyAllWhatsApp(bag.tags)}
                      className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-blue-500/20 hover:text-blue-400 text-slate-700 dark:text-slate-200 transition-colors"
                      title="Copy WhatsApp brief for internal store group (8708788707)"
                    >
                      <Copy className="w-4 h-4" />
                    </button>

                    <button
                      type="button"
                      onClick={() => handleReleaseCustomerHoldWithHistory(bag.batchId, bag.customerName)}
                      className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-rose-500/20 hover:text-rose-500 text-slate-400 transition-colors text-xs font-semibold"
                      title="Release tags back to general pending rack"
                    >
                      <RotateCcw className="w-4 h-4" />
                    </button>
                  </div>
                </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Main Tags List (hidden in Customer Hold Bags vault view to prevent duplicate listing) */}
      {statusFilter !== 'holds' && (
      <>
      {loading ? (
        <div className="py-20 text-center text-slate-400 text-sm">
          <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-2 text-rose-500" />
          Loading pending tags...
        </div>
      ) : filteredTags.length === 0 ? (
        <div className="py-16 text-center border-2 border-dashed border-slate-200 dark:border-slate-800 rounded-2xl">
          <Tag className="w-12 h-12 text-slate-300 dark:text-slate-700 mx-auto mb-3" />
          <h3 className="text-sm font-bold text-slate-700 dark:text-slate-300">
            {statusFilter === 'active' ? 'No Active Pending Tags at Counter' : 'No matching tags found'}
          </h3>
          <p className="text-xs text-slate-400 max-w-sm mx-auto mt-1 mb-4">
            {statusFilter === 'active'
              ? 'When a single piece is sold from a Buy 1 Get 2 Free offer, add its physical tag here to track it until billed.'
              : 'Try adjusting your search query or filter.'}
          </p>
          {statusFilter === 'active' && (
            <button
              onClick={() => setShowAddModal(true)}
              className="px-4 py-2 rounded-xl bg-rose-500 hover:bg-rose-600 text-white text-xs font-bold transition-all shadow-md"
            >
              Add First Pending Tag
            </button>
          )}
        </div>
      ) : viewMode === 'list' ? (
        <div className="obsidian-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#181d27] border-b border-white/8 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  <th className="py-3 px-3 w-10 text-center">
                    <button
                      onClick={() => {
                        const activeIds = filteredTags.filter(t => t.status === 'active').map(t => t.id);
                        if (selectedTagIds.length === activeIds.length && activeIds.length > 0) {
                          clearSelection();
                        } else {
                          setSelectedTagIds(activeIds);
                        }
                      }}
                      className="text-slate-400 hover:text-amber-500 transition-colors"
                      title="Select all active tags"
                    >
                      {selectedTagIds.length > 0 && selectedTagIds.length === filteredTags.filter(t => t.status === 'active').length ? (
                        <CheckSquare className="w-4 h-4 text-amber-500" />
                      ) : (
                        <Square className="w-4 h-4" />
                      )}
                    </button>
                  </th>
                  <th className="py-3 px-4 text-rose-400 font-bold cursor-pointer select-none" onClick={() => setSortBy(sortBy === 'low_to_high' ? 'high_to_low' : 'low_to_high')} title="Click to sort by MRP">
                    <div className="flex items-center gap-1.5">
                      <span>TAG MRP</span>
                      {sortBy === 'low_to_high' ? (
                        <span className="text-[10px] text-rose-400 font-bold flex items-center">↑ Low</span>
                      ) : sortBy === 'high_to_low' ? (
                        <span className="text-[10px] text-rose-400 font-bold flex items-center">↓ High</span>
                      ) : (
                        <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" />
                      )}
                    </div>
                  </th>
                  <th className="py-3 px-4">Article & Category</th>
                  <th className="py-3 px-3 text-center">Size</th>
                  <th className="py-3 px-4 font-mono">Barcode</th>
                  <th className="py-3 px-4">Sold Deal</th>
                  <th className="py-3 px-3">Salesperson</th>
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/6 text-xs">
                {pagedTags.map((tag, idx) => {
                  const isBilled = tag.status === 'billed';
                  const isSelected = selectedTagIds.includes(tag.id);
                  return (
                    <tr
                      key={tag.id}
                      className={`transition-colors hover:bg-[#181d27]/70 ${idx >= 12 ? 'deferred-row' : ''} ${
                        isSelected
                          ? 'bg-amber-500/10'
                          : isBilled
                          ? 'bg-white/5 opacity-70'
                          : ''
                      }`}
                    >
                      {/* Checkbox */}
                      <td className="py-3 px-3 text-center">
                        {!isBilled ? (
                          <button
                            onClick={() => toggleSelectTag(tag.id)}
                            className="text-slate-400 hover:text-amber-500 transition-colors"
                            title={isSelected ? "Deselect" : "Select tag to bill"}
                          >
                            {isSelected ? (
                              <CheckSquare className="w-4 h-4 text-amber-500" />
                            ) : (
                              <Square className="w-4 h-4" />
                            )}
                          </button>
                        ) : (
                          <span className="w-2 h-2 rounded-full bg-slate-300 dark:bg-slate-700 inline-block" />
                        )}
                      </td>

                      {/* HERO MRP COLUMN - LARGE & FOCUSED */}
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2">
                          <span className="text-lg sm:text-xl font-black font-mono tracking-tight text-slate-900 dark:text-white">
                            ₹{Number(tag.mrp || 0).toLocaleString('en-IN')}
                          </span>
                        </div>
                      </td>

                      {/* Article Details */}
                      <td className="py-3 px-4">
                        <div className="font-bold text-slate-900 dark:text-slate-100 line-clamp-1 flex items-center gap-2">
                          <span>{tag.articleName || tag.articleNo || 'Apparel'}</span>
                          {tag.holdForCustomer && (
                            <span
                              onClick={() => {
                                setStatusFilter('holds');
                                setActiveCustomerHoldFilter(tag.holdBatchId);
                              }}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-purple-500/20 text-purple-700 dark:text-purple-300 border border-purple-500/30 cursor-pointer hover:bg-purple-500/30 transition-colors shrink-0"
                              title={`Held for ${tag.holdCustomerName || tag.customerName} in ${tag.holdBagNo || 'Bag'}. Click to view bag.`}
                            >
                              <Briefcase className="w-3 h-3 text-purple-600 dark:text-purple-400" />
                              <span>{tag.holdBagNo ? `Bag #${tag.holdBagNo}` : 'Held'}: {tag.holdCustomerName || tag.customerName}</span>
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          <span>{tag.section}</span>
                          {tag.articleNo && tag.articleName && (
                            <>
                              <span>•</span>
                              <span className="font-mono text-[10px] text-slate-400">{tag.articleNo}</span>
                            </>
                          )}
                          {tag.color && (
                            <>
                              <span>•</span>
                              <span>{tag.color}</span>
                            </>
                          )}
                        </div>
                      </td>

                      {/* Size Badge */}
                      <td className="py-3 px-3 text-center">
                        <span className="px-2.5 py-1 rounded-md bg-purple-500/15 text-purple-700 dark:text-purple-300 font-black text-xs border border-purple-500/20 whitespace-nowrap">
                          {tag.size || 'Free'}
                        </span>
                      </td>

                      {/* Barcode Strip */}
                      <td className="py-3 px-4 font-mono">
                        <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs">
                          <span className="font-bold tracking-wider text-slate-800 dark:text-slate-200">
                            {tag.barcode}
                          </span>
                          <button
                            onClick={() => handleCopyBarcode(tag.barcode, tag.id)}
                            className="p-0.5 hover:text-amber-500 text-slate-400 transition-colors"
                            title="Copy Barcode"
                          >
                            {copiedId === tag.id ? (
                              <Check className="w-3.5 h-3.5 text-emerald-500" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      </td>

                      {/* Deal / Sold Price */}
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          <span className="px-1.5 py-0.5 rounded-md text-[10px] font-black bg-rose-500 text-white shadow-xs">
                            -{tag.discountPercent}%
                          </span>
                          <span className="font-black text-emerald-600 dark:text-emerald-400 text-sm font-mono">
                            ₹{Number(tag.soldPrice || 0).toLocaleString('en-IN')}
                          </span>
                        </div>
                      </td>

                      {/* Salesperson & Date */}
                      <td className="py-3 px-3 whitespace-nowrap text-slate-600 dark:text-slate-400">
                        <div className="font-semibold text-xs text-slate-800 dark:text-slate-200">
                          {tag.salesperson || 'Cashier'}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {new Date(tag.createdAt).toLocaleDateString('en-IN', {
                            day: 'numeric',
                            month: 'short',
                            hour: '2-digit',
                            minute: '2-digit'
                          })}
                        </div>
                      </td>

                      {/* Status */}
                      <td className="py-3 px-3 whitespace-nowrap">
                        {isBilled ? (
                          <div className="flex flex-col">
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 flex items-center gap-1 w-fit">
                              <CheckCircle2 className="w-3 h-3" />
                              <span>Billed</span>
                            </span>
                            {tag.billedInBillNo && (
                              <span className="text-[10px] text-slate-400 font-mono mt-0.5">
                                #{tag.billedInBillNo}
                              </span>
                            )}
                          </div>
                        ) : (
                          <div className="flex flex-col gap-1">
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/30 flex items-center gap-1 w-fit">
                              <Clock className="w-3 h-3" />
                              <span>Pending</span>
                            </span>
                            {(() => {
                              const aging = getAgingInfo(tag.createdAt);
                              return aging.label ? (
                                <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold border w-fit ${aging.colorClass}`} title={`Pending for ${aging.days} day(s)`}>
                                  {aging.days >= 4 ? '🔴' : aging.days >= 2 ? '🟡' : aging.days >= 1 ? '⏳' : '🟢'} {aging.label}
                                </span>
                              ) : null;
                            })()}
                          </div>
                        )}
                      </td>

                      {/* Actions */}
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            onClick={() => handlePrintSlip(tag)}
                            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
                            title="Print thermal slip"
                          >
                            <Printer className="w-3.5 h-3.5" />
                          </button>

                          {isBilled ? (
                            <button
                              onClick={() => handleRestoreActive(tag)}
                              className="px-2.5 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-600 dark:text-amber-400 text-xs font-bold flex items-center gap-1 transition-all cursor-pointer"
                              title="Restore this tag back to Active Pending"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>Restore</span>
                            </button>
                          ) : (
                            <>
                              <button
                                onClick={() => handleBillInSpeedBilling([tag], 'b1g2')}
                                className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs flex items-center gap-1 shadow-sm shadow-rose-950/40 active:scale-95 transition-all"
                                title="Bill this item in Speed Billing POS"
                              >
                                <Zap className="w-3.5 h-3.5 fill-current" />
                                <span>Bill</span>
                              </button>

                              <button
                                onClick={() => handleMarkBilled(tag.id)}
                                className="px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-400 text-xs font-bold"
                                title="Mark as billed manually"
                              >
                                Mark Billed
                              </button>
                            </>
                          )}

                          {tag.status === 'active' && (
                            <button
                              onClick={() => { setExchangeModal({ tag }); setExchangeNewBarcode(''); setExchangeNewItem(null); setExchangeSearchError(''); setExchangeNewSoldPrice(''); }}
                              className="p-1.5 rounded-lg hover:bg-rose-500/15 text-slate-400 hover:text-rose-400 transition-colors"
                              title="Exchange item (swap unbilled garment)"
                            >
                              <ArrowLeftRight className="w-3.5 h-3.5" />
                            </button>
                          )}

                          <button
                            onClick={() => handleDeleteTag(tag.id)}
                            className="p-1.5 rounded-lg hover:bg-rose-500/15 text-slate-400 hover:text-rose-500 transition-colors"
                            title="Delete / Void tag"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {pagedTags.map((tag, idx) => {
            const isBilled = tag.status === 'billed';
            return (
              <div
                key={tag.id}
                className={`cobb-swing-tag p-4 transition-all relative ${idx >= 12 ? 'deferred-row' : ''} ${
                  isBilled
                    ? 'opacity-60'
                    : 'hover:border-rose-500/30'
                }`}
              >
                {/* Cobb Brand Header Strip on Physical Swing Tag */}
                <div className="flex items-center justify-between pb-2 mb-2 border-b border-white/8 text-[10px]">
                  <div className="flex items-center gap-1.5">
                    <span className="px-1.5 py-0.5 rounded bg-red-600 text-[8px] font-black tracking-widest text-white uppercase shadow-xs">
                      COBB APPAREL
                    </span>
                    <span className="text-[10px] text-zinc-400 font-semibold tracking-wide">
                      AUTHENTIC GARMENT
                    </span>
                  </div>
                  {isBilled ? (
                    <span className="px-2 py-0.5 rounded-full text-[9.5px] font-black bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 flex items-center gap-1">
                      <CheckCircle2 className="w-3 h-3" />
                      <span>Billed</span>
                    </span>
                  ) : (
                    <div className="flex items-center gap-1.5">
                      <span className="px-2 py-0.5 rounded-full text-[9.5px] font-black bg-red-500/15 text-red-400 border border-red-500/30 flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        <span>Pending</span>
                      </span>
                      {(() => {
                        const aging = getAgingInfo(tag.createdAt);
                        return aging.label ? (
                          <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold border ${aging.colorClass}`} title={`Pending for ${aging.days} day(s)`}>
                            {aging.days >= 4 ? '🔴' : aging.days >= 2 ? '🟡' : aging.days >= 1 ? '⏳' : '🟢'} {aging.label}
                          </span>
                        ) : null;
                      })()}
                    </div>
                  )}
                </div>

                {/* Header: Article Name & Details */}
                <div className="flex items-start justify-between gap-2 mb-2">
                  <div className="flex items-start gap-2.5 flex-1">
                    {!isBilled && (
                      <button
                        onClick={() => toggleSelectTag(tag.id)}
                        className="mt-0.5 text-slate-400 hover:text-red-500 transition-colors shrink-0"
                        title={selectedTagIds.includes(tag.id) ? "Deselect" : "Select tag to bill"}
                      >
                        {selectedTagIds.includes(tag.id) ? (
                          <CheckSquare className="w-5 h-5 text-red-500" />
                        ) : (
                          <Square className="w-5 h-5" />
                        )}
                      </button>
                    )}
                    <div className="flex-1 min-w-0">
                      <h4 className="font-bold text-sm sm:text-base text-white truncate">
                        {tag.articleName || tag.articleNo || 'Apparel'}
                      </h4>
                      <div className="flex items-center gap-1.5 mt-1 text-[11px] flex-wrap">
                        <span className="px-2 py-0.5 rounded-md bg-white/5 text-slate-300 font-semibold border border-white/10">
                          {tag.section}
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-red-500/15 text-red-300 font-bold border border-red-500/30">
                          Size: {tag.size}
                        </span>
                        {tag.color && (
                          <span className="px-2 py-0.5 rounded-md bg-white/5 text-slate-400">
                            {tag.color}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {/* HERO FOCUS: COBB RETAIL MRP TICKET */}
                <div className="my-2.5 p-3 rounded-xl bg-[#0d0e12] border border-white/10 shadow-sm">
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="flex items-center gap-1.5">
                        <span className="text-[9.5px] font-black uppercase tracking-wider text-red-400 bg-red-950/40 px-1.5 py-0.5 rounded border border-red-600/40 font-mono">
                          COBB MRP
                        </span>
                        <span className="text-[10.5px] text-slate-400 font-semibold">Retail Price</span>
                      </div>
                      <div className="text-2xl sm:text-3xl font-black text-white tracking-tight mt-1 font-mono">
                        ₹{Number(tag.mrp || 0).toLocaleString('en-IN')}
                      </div>
                    </div>

                    <div className="flex flex-col items-end justify-center">
                      <span className="px-2 py-0.5 rounded-lg text-xs font-black cobb-emblem-red text-white shadow-xs">
                        -{tag.discountPercent}% OFF
                      </span>
                      <div className="text-xs text-slate-400 mt-1.5 font-medium">
                        Sold At: <span className="font-black text-emerald-400 text-sm font-mono">₹{Number(tag.soldPrice || 0).toLocaleString('en-IN')}</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Barcode Strip with 1-Click Copy */}
                <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700/80 font-mono my-2 text-xs">
                  <div className="flex items-center gap-2">
                    <Tag className="w-3.5 h-3.5 text-slate-400" />
                    <span className="font-black tracking-widest text-slate-800 dark:text-slate-100 text-xs sm:text-sm">{tag.barcode}</span>
                  </div>
                  <button
                    onClick={() => handleCopyBarcode(tag.barcode, tag.id)}
                    className="px-2 py-1 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 text-[11px] font-bold flex items-center gap-1 transition-all"
                    title="Copy barcode to paste into Speed Billing"
                  >
                    {copiedId === tag.id ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-500" />
                        <span className="text-emerald-500">Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                </div>

                {/* Bill Resolution details if billed */}
                {isBilled && (
                  <div className="p-2 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-[11px] text-emerald-700 dark:text-emerald-300 my-2 flex items-center justify-between">
                    <span className="font-semibold flex items-center gap-1">
                      <Receipt className="w-3.5 h-3.5" />
                      {tag.billedInBillNo}
                    </span>
                    <span className="text-[10px] text-emerald-600/80">
                      {tag.autoResolved ? 'Auto-detected in POS' : 'Manually Settled'}
                    </span>
                  </div>
                )}

                {/* Meta details */}
                <div className="flex items-center justify-between text-[11px] text-slate-400 mt-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <div className="flex items-center gap-1">
                    <User className="w-3.5 h-3.5" />
                    <span>{tag.salesperson || 'Cashier'}</span>
                  </div>
                  <span>
                    {new Date(tag.createdAt).toLocaleDateString('en-IN', {
                      day: 'numeric',
                      month: 'short',
                      hour: '2-digit',
                      minute: '2-digit'
                    })}
                  </span>
                </div>

                {/* Card Actions Bar */}
                <div className="flex items-center justify-between gap-1.5 mt-3 pt-2">
                  <button
                    onClick={() => handlePrintSlip(tag)}
                    className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 text-xs font-medium flex items-center gap-1 transition-all"
                    title="Print 58mm thermal tag slip for physical stapling"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>Slip</span>
                  </button>

                  <div className="flex items-center gap-1.5">
                    {isBilled ? (
                      <button
                        onClick={() => handleRestoreActive(tag)}
                        className="px-2.5 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-600 dark:text-amber-400 text-xs font-bold flex items-center gap-1 transition-all cursor-pointer"
                        title="Restore this tag back to Active Pending"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Restore Active</span>
                      </button>
                    ) : (
                      <>
                        <button
                          onClick={() => handleBillInSpeedBilling([tag], 'b1g2')}
                          className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs flex items-center gap-1 shadow-sm shadow-rose-950/40 active:scale-95 transition-all"
                          title="Load this garment into Speed Billing POS"
                        >
                          <Zap className="w-3.5 h-3.5 fill-current" />
                          <span>Speed Bill</span>
                        </button>

                        <button
                          onClick={() => handleMarkBilled(tag.id)}
                          className="px-2.5 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-400 text-xs font-bold transition-all"
                          title="Mark as billed if manually combined in POS"
                        >
                          Mark Billed
                        </button>
                      </>
                    )}

                    {tag.status === 'active' && (
                      <button
                        onClick={() => { setExchangeModal({ tag }); setExchangeNewBarcode(''); setExchangeNewItem(null); setExchangeSearchError(''); setExchangeNewSoldPrice(''); }}
                        className="p-1.5 rounded-lg hover:bg-rose-500/15 text-slate-400 hover:text-rose-400 transition-all"
                        title="Exchange item (swap unbilled garment)"
                      >
                        <ArrowLeftRight className="w-3.5 h-3.5" />
                      </button>
                    )}

                    <button
                      onClick={() => handleDeleteTag(tag.id)}
                      className="p-1.5 rounded-lg hover:bg-rose-500/15 text-slate-400 hover:text-rose-500 transition-all"
                      title="Void / Delete tag"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <PaginationControls
        page={tagsPage}
        totalPages={totalTagsPages}
        totalItems={totalTagsCount}
        startIndex={tagsStartIdx}
        endIndex={tagsEndIdx}
        onPageChange={setTagsPage}
        darkMode={darkMode}
        itemLabel="tags"
        className="mt-4"
      />
      </>
      )}

      {/* Floating Bottom Action Dock for Multi-Tag Speed Billing */}
      {selectedTagIds.length > 0 && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-40 bg-slate-900 text-white px-5 py-3 rounded-2xl shadow-2xl border border-slate-700 flex items-center gap-4">
          <div className="flex items-center gap-2">
            <span className="w-6 h-6 rounded-full bg-amber-500 text-slate-950 font-black text-xs flex items-center justify-center">
              {selectedTagIds.length}
            </span>
            <span className="text-xs font-semibold">
              Tags Selected ({selectedTagIds.length % 3 === 0 ? `${selectedTagIds.length / 3} B1G2 Combo(s)` : `${selectedTagIds.length} garments`})
            </span>
          </div>

          <div className="h-5 w-px bg-slate-700" />

          <button
            type="button"
            onClick={() => {
              setHoldForm({
                customerName: '',
                customerPhone: '',
                bagNo: `BAG-${customerHolds.length + 1}`,
                notes: ''
              });
              setShowHoldModal(true);
            }}
            className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-700 hover:to-indigo-700 text-white font-bold text-xs flex items-center gap-1.5 shadow-lg shadow-purple-500/25 transition-all active:scale-95"
            title="Hold these tags together in a dedicated bag for a specific customer"
          >
            <Briefcase className="w-4 h-4" />
            <span>Hold for Customer</span>
          </button>

          <button
            type="button"
            onClick={handleBatchMarkBilled}
            className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-emerald-400 border border-emerald-500/30 font-bold text-xs flex items-center gap-1.5 transition-all active:scale-95 shrink-0"
            title="Mark all selected tags as billed"
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>Mark Billed</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setBatchNewDiscount(60);
              setShowBatchDiscountModal(true);
            }}
            className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-rose-300 border border-rose-500/30 font-bold text-xs flex items-center gap-1.5 transition-all active:scale-95 shrink-0"
            title="Bulk update discount % on all selected tags"
          >
            <Percent className="w-3.5 h-3.5" />
            <span>Change Disc %</span>
          </button>

          <button
            type="button"
            onClick={handleBatchDelete}
            className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-red-950 text-red-400 border border-red-500/30 font-bold text-xs flex items-center gap-1.5 transition-all active:scale-95 shrink-0"
            title="Delete or void all selected tags"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Delete</span>
          </button>

          <div className="h-5 w-px bg-slate-700" />

          <button
            type="button"
            onClick={() => {
              const selectedItems = tags.filter(t => selectedTagIds.includes(t.id));
              handleCopyAllWhatsApp(selectedItems);
            }}
            className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white font-bold text-xs flex items-center gap-1.5 shadow-lg shadow-emerald-500/25 transition-all active:scale-95 cursor-pointer"
            title="Copy WhatsApp summary of selected tags to 8708788707"
          >
            <Copy className="w-4 h-4" />
            <span>Copy Selected ({selectedTagIds.length})</span>
          </button>

          <button
            onClick={() => {
              const selectedItems = tags.filter(t => selectedTagIds.includes(t.id));
              if (selectedItems.length === 3) {
                openTripletBreakdown(selectedItems, 'Selected 3-Piece Triplet');
              } else {
                handleBillInSpeedBilling(selectedItems, 'b1g2');
              }
            }}
            className="px-4 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-slate-950 font-black text-xs flex items-center gap-1.5 shadow-lg shadow-amber-500/30 transition-all active:scale-95"
          >
            <Zap className="w-4 h-4 fill-current" />
            <span>Bill Selected ({selectedTagIds.length}) in Speed Billing</span>
          </button>

          <button
            onClick={clearSelection}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white transition-colors text-xs"
            title="Clear Selection"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
      </div>
      )}

      {/* ========================================================================= */}
      {/* ⚠️ ADMIN DAMAGE & QUARANTINE DESK VIEW */}
      {/* ========================================================================= */}
      {subDesk === 'damages' && (
        <div className="space-y-6">
          {/* Top Admin Notice */}
          <div className="p-3.5 rounded-2xl bg-gradient-to-r from-red-950/80 via-slate-900 to-amber-950/40 border border-red-500/40 text-xs flex flex-col md:flex-row items-start md:items-center justify-between gap-3 shadow-lg">
            <div className="flex items-center gap-2.5">
              <div className="p-1.5 rounded-lg bg-red-500/20 text-red-400 border border-red-500/30">
                <Lock className="w-4 h-4" />
              </div>
              <div>
                <span className="font-extrabold text-red-300 uppercase tracking-wide mr-2">
                  🔒 Role-Based Defect Vault:
                </span>
                <span className="text-slate-300">
                  Floor staff are restricted to reporting defects via mobile camera scan. Only Store Admin, Owner, or Manager can un-quarantine, tailor-repair, dispatch RTV batches, or delete defect records.
                </span>
              </div>
            </div>
            <span className="px-2.5 py-1 rounded-lg bg-slate-800 border border-slate-700 text-[11px] font-bold text-amber-300 shrink-0">
              Active Desk Role: {currentRole?.toUpperCase()}
            </span>
          </div>

          {/* Bento Metric Cards for Damages */}
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3.5">
            {/* Quarantined in Store Bin */}
            <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-red-300 dark:border-red-900/60 shadow-sm relative overflow-hidden">
              <div className="flex items-center justify-between text-xs text-red-600 dark:text-red-400 font-bold mb-1">
                <span>Quarantined in Bin</span>
                <span className="relative flex h-2 w-2">
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-red-500"></span>
                </span>
              </div>
              <div className="text-2xl font-black text-red-600 dark:text-red-400">
                {damagesSummary.quarantinedCount}
              </div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-1">
                ₹{Number(damagesSummary.quarantinedMrp || 0).toLocaleString('en-IN')} MRP Value
              </div>
            </div>

            {/* Minor Defect (Store Tailor) */}
            <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
              <div className="text-xs text-amber-600 dark:text-amber-400 font-bold mb-1">Store Tailor Fix</div>
              <div className="text-2xl font-black text-amber-600 dark:text-amber-400">
                {damages.filter(d => d.status === 'quarantine' && (d.severity === 'minor' || d.actionPlan === 'local_repair')).length}
              </div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-1">Minor zipper/stitch defects</div>
            </div>

            {/* Major Defect (Cobb HO RTV) */}
            <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
              <div className="text-xs text-purple-600 dark:text-purple-400 font-bold mb-1">Pending RTV Return</div>
              <div className="text-2xl font-black text-purple-600 dark:text-purple-400">
                {damages.filter(d => d.status === 'quarantine' && (d.severity === 'major' || d.actionPlan === 'rtv_vendor')).length}
              </div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-1">Awaiting factory dispatch</div>
            </div>

            {/* Dispatched to Cobb HO */}
            <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
              <div className="text-xs text-indigo-600 dark:text-indigo-400 font-bold mb-1">Dispatched to HO</div>
              <div className="text-2xl font-black text-indigo-600 dark:text-indigo-400">
                {damagesSummary.dispatchedCount}
              </div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-1">In transit / at factory</div>
            </div>

            {/* Settled Claims */}
            <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
              <div className="text-xs text-emerald-600 dark:text-emerald-400 font-bold mb-1">Settled Claims</div>
              <div className="text-2xl font-black text-emerald-600 dark:text-emerald-400">
                {damagesSummary.settledCount}
              </div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-1">Credit note issued by HO</div>
            </div>
          </div>

          {/* Search, Filter, and Bulk Dispatch Bar */}
          <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
            {/* Search Input */}
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search defective article, barcode, defect reason, or reporter..."
                value={damagesSearch}
                onChange={(e) => setDamagesSearch(e.target.value)}
                className="w-full pl-10 pr-4 py-2 text-xs rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-red-500/50"
              />
              {damagesSearch && (
                <button
                  type="button"
                  onClick={() => setDamagesSearch('')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white text-xs"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Status Pills */}
            <div className="flex items-center gap-1 overflow-x-auto pb-1 md:pb-0">
              {[
                { id: 'quarantine', label: 'Quarantined', count: damagesSummary.quarantinedCount, color: 'text-red-500' },
                { id: 'all', label: 'All Records', count: damagesSummary.totalCount, color: 'text-slate-400' },
                { id: 'repaired', label: 'Repaired', count: damagesSummary.repairedCount, color: 'text-emerald-500' },
                { id: 'dispatched_rtv', label: 'Dispatched RTV', count: damagesSummary.dispatchedCount, color: 'text-indigo-500' },
                { id: 'settled', label: 'Settled', count: damagesSummary.settledCount, color: 'text-cyan-500' }
              ].map(f => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setDamagesFilter(f.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 flex items-center gap-1.5 ${
                    damagesFilter === f.id
                      ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 shadow-sm'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  <span>{f.label}</span>
                  <span className={`text-[10px] px-1.5 py-0.2 rounded-full bg-slate-200 dark:bg-slate-700/80 ${f.color}`}>
                    {f.count}
                  </span>
                </button>
              ))}
            </div>

            {/* Bulk Action: Dispatch to Cobb HO */}
            {selectedDamageIds.length > 0 && (
              <button
                type="button"
                onClick={() => setRtvBatchModal({
                  isOpen: true,
                  itemIds: selectedDamageIds,
                  transportName: 'DTDC / Transport',
                  destination: 'Cobb Head Office / Factory'
                })}
                className="px-4 py-2 rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-700 hover:to-purple-700 text-white text-xs font-bold shadow-lg shadow-indigo-500/25 flex items-center gap-2 transition-all active:scale-95 shrink-0"
              >
                <Truck className="w-4 h-4" />
                <span>Dispatch RTV Batch ({selectedDamageIds.length})</span>
              </button>
            )}
          </div>

          {/* Quarantined Records List / Cards */}
          {filteredDamages.length === 0 ? (
            <div className="p-12 text-center rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <ShieldAlert className="w-12 h-12 text-slate-300 dark:text-slate-600 mx-auto mb-3" />
              <h3 className="text-base font-bold text-slate-800 dark:text-slate-200">
                No Damaged Garments in this View
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto mt-1">
                {damagesFilter === 'quarantine'
                  ? 'Great news! There are currently no defective pieces quarantined in the store damage bin.'
                  : 'Try selecting a different status filter or clear your search query.'}
              </p>
              <button
                type="button"
                onClick={() => setShowDefectModal(true)}
                className="mt-4 px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold shadow transition-all"
              >
                + Quarantine a Defective Garment
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredDamages.map(d => {
                const isSelected = selectedDamageIds.includes(d.id);
                const isQuarantine = d.status === 'quarantine';
                const isRepaired = d.status === 'repaired';
                const isDispatched = d.status === 'dispatched_rtv';
                const isSettled = d.status === 'settled';

                return (
                  <div
                    key={d.id}
                    className={`rounded-2xl border transition-all duration-200 overflow-hidden flex flex-col justify-between ${
                      isSelected
                        ? 'ring-2 ring-indigo-500 border-indigo-500 bg-indigo-50/20 dark:bg-indigo-950/20'
                        : isQuarantine
                        ? 'bg-white dark:bg-slate-900 border-red-200 dark:border-red-950/60 shadow-sm hover:border-red-400'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 shadow-sm opacity-90'
                    }`}
                  >
                    {/* Card Top: Details & Photo */}
                    <div className="p-4 space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        {/* Checkbox for RTV batch */}
                        {isQuarantine && (
                          <button
                            type="button"
                            onClick={() => toggleSelectDamage(d.id)}
                            className="text-slate-400 hover:text-indigo-600 transition-colors mt-0.5"
                          >
                            {isSelected ? (
                              <CheckSquare className="w-5 h-5 text-indigo-600 dark:text-indigo-400 fill-current" />
                            ) : (
                              <Square className="w-5 h-5" />
                            )}
                          </button>
                        )}

                        {/* Article Info */}
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-sm font-black text-slate-900 dark:text-white truncate">
                              #{d.articleNo}
                            </span>
                            <span className="px-2 py-0.5 rounded text-[10px] font-extrabold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                              {d.size}
                            </span>
                            <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400">
                              {d.color}
                            </span>
                          </div>
                          <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                            {d.articleName}
                          </p>
                          <div className="flex items-center gap-2 text-[11px] font-mono text-slate-400 mt-1">
                            <span>{d.barcode}</span>
                            <button
                              type="button"
                              onClick={() => {
                                navigator.clipboard?.writeText(d.barcode);
                                showToastMsg('Barcode copied!', 'success');
                              }}
                              className="hover:text-white"
                              title="Copy Barcode"
                            >
                              <Copy className="w-3 h-3" />
                            </button>
                          </div>
                        </div>

                        {/* Photo Thumbnail */}
                        {d.photo ? (
                          <button
                            type="button"
                            onClick={() => setPhotoPreviewUrl({ url: d.photo, item: d })}
                            className="w-14 h-14 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 relative group shrink-0"
                            title="Click to view full-screen defect evidence"
                          >
                            <img src={d.photo} alt="Defect" className="w-full h-full object-cover group-hover:scale-110 transition-transform" />
                            <div className="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white transition-opacity">
                              <Eye className="w-4 h-4" />
                            </div>
                          </button>
                        ) : (
                          <div className="text-right shrink-0">
                            <span className="text-sm font-black text-slate-900 dark:text-white">
                              ₹{Number(d.mrp || 0).toLocaleString('en-IN')}
                            </span>
                            <span className="block text-[10px] text-slate-400">MRP</span>
                          </div>
                        )}
                      </div>

                      {/* Defect Reasons & Description */}
                      <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/60 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wide bg-red-500/15 text-red-600 dark:text-red-400 border border-red-500/30">
                            {DEFECT_TYPES[d.defectType]?.label || d.defectType?.replace('_', ' ')}
                          </span>
                          <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                            d.severity === 'minor'
                              ? 'bg-amber-500/15 text-amber-500 border border-amber-500/30'
                              : 'bg-purple-500/15 text-purple-400 border border-purple-500/30'
                          }`}>
                            {d.severity === 'minor' ? '🪡 Minor (Tailor)' : '🚚 Major (RTV)'}
                          </span>
                        </div>
                        {d.defectDesc && (
                          <p className="text-xs text-slate-700 dark:text-slate-300 leading-snug">
                            "{d.defectDesc}"
                          </p>
                        )}
                        <div className="flex items-center justify-between text-[10px] text-slate-400 pt-1 border-t border-slate-200/60 dark:border-slate-700/60">
                          <span>Reported by: <strong className="text-slate-600 dark:text-slate-300">{d.reportedBy || 'Staff'}</strong></span>
                          <span>{d.date || (d.reportedAt ? new Date(d.reportedAt).toLocaleDateString() : '')}</span>
                        </div>
                      </div>

                      {/* Status Badges & Resolution Meta */}
                      {isQuarantine && (
                        <div className="p-2 rounded-xl bg-red-500/10 border border-red-500/30 text-[11px] font-bold text-red-600 dark:text-red-400 flex items-center justify-between">
                          <span className="flex items-center gap-1.5">
                            <span className="h-2 w-2 rounded-full bg-red-500"></span>
                            <span>Quarantined in Damage Bin</span>
                          </span>
                          <span className="text-[10px] text-red-400/80">POS Billing Blocked</span>
                        </div>
                      )}

                      {isRepaired && (
                        <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-400 space-y-1">
                          <div className="flex items-center gap-1.5 font-bold">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                            <span>Restocked by Tailor</span>
                          </div>
                          {d.repairNotes && <p className="text-[11px] text-emerald-300/80">"{d.repairNotes}"</p>}
                        </div>
                      )}

                      {isDispatched && (
                        <div className="p-2.5 rounded-xl bg-indigo-500/10 border border-indigo-500/30 text-xs text-indigo-400 space-y-1">
                          <div className="flex items-center justify-between">
                            <span className="font-bold flex items-center gap-1.5">
                              <Truck className="w-3.5 h-3.5" />
                              <span>{d.rtvBatchNo}</span>
                            </span>
                            <span className="text-[10px]">{d.transportName || 'Courier'}</span>
                          </div>
                          <p className="text-[10px] text-indigo-300/80">Dispatched to Cobb HO</p>
                        </div>
                      )}

                      {isSettled && (
                        <div className="p-2.5 rounded-xl bg-cyan-500/10 border border-cyan-500/30 text-xs text-cyan-400 space-y-1">
                          <div className="flex items-center justify-between font-bold">
                            <span>CN: #{d.creditNoteNo}</span>
                            <span>₹{Number(d.settledAmount || 0).toLocaleString('en-IN')}</span>
                          </div>
                          <p className="text-[10px] text-cyan-300/80">Settled via Credit Note</p>
                        </div>
                      )}
                    </div>

                    {/* Card Bottom: Admin Exclusive Action Dock */}
                    <div className="p-3 bg-slate-50 dark:bg-slate-800/40 border-t border-slate-200 dark:border-slate-800/80 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => triggerDamageSlipPrint(d, { paperSize: '58mm' })}
                          className="px-2.5 py-1.5 rounded-lg bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 text-slate-800 dark:text-slate-200 text-xs font-bold flex items-center gap-1 transition-all active:scale-95"
                          title="Print 2-inch ESC/POS thermal slip to tape on polybag"
                        >
                          <Printer className="w-3 h-3" />
                          <span>Slip</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleDeleteDamage(d.id)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-500/15 transition-all"
                          title="[ADMIN ONLY] Permanently delete defect record"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="flex items-center gap-1.5">
                        {isQuarantine && (
                          <>
                            <button
                              type="button"
                              onClick={() => setRepairNotesModal({ isOpen: true, damage: d, notes: '' })}
                              className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1 shadow-sm transition-all active:scale-95"
                              title="[ADMIN ONLY] Approve tailor repair and restore garment to sales rack"
                            >
                              <Scissors className="w-3 h-3" />
                              <span>Restock</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => setRtvBatchModal({
                                isOpen: true,
                                itemIds: [d.id],
                                transportName: 'DTDC Courier',
                                destination: 'Cobb Head Office / Factory'
                              })}
                              className="px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1 shadow-sm transition-all active:scale-95"
                              title="[ADMIN ONLY] Dispatch garment to Cobb HO via RTV"
                            >
                              <Truck className="w-3 h-3" />
                              <span>RTV Return</span>
                            </button>
                          </>
                        )}

                        {isDispatched && (
                          <button
                            type="button"
                            onClick={() => setSettleModal({
                              isOpen: true,
                              damage: d,
                              creditNoteNo: 'CN-' + Math.floor(100000 + Math.random() * 900000),
                              settledAmount: String(d.mrp || 0),
                              notes: ''
                            })}
                            className="px-2.5 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-700 text-white text-xs font-bold flex items-center gap-1 shadow-sm transition-all active:scale-95"
                            title="[ADMIN ONLY] Record Credit Note received from HO"
                          >
                            <FileCheck className="w-3 h-3" />
                            <span>Settle CN</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* --- THERMAL GARMENT REPLACEMENT TAG MODAL (Lazy Loaded) --- */}
      {thermalTagModalData && (
        <React.Suspense fallback={null}>
          <ThermalTagModal
            isOpen={Boolean(thermalTagModalData)}
            onClose={() => setThermalTagModalData(null)}
            tagData={thermalTagModalData}
            onPrintSuccess={(pt) => {
              showToastMsg(`Replacement tag printed for #${pt.barcode}`, 'success');
            }}
          />
        </React.Suspense>
      )}

      {/* --- REPORT DEFECT & DAMAGE MODAL (Lazy Loaded) --- */}
      {showDefectModal && (
        <React.Suspense fallback={null}>
          <ReportDefectModal
            isOpen={showDefectModal}
            onClose={() => setShowDefectModal(false)}
            userRole={currentRole}
            onQuarantineSuccess={(d) => {
              showToastMsg(`Garment #${d.articleNo} (${d.size}) quarantined in Damage Bin!`, 'success');
              fetchDamages();
            }}
          />
        </React.Suspense>
      )}

      {/* --- ADD PENDING TAG MODAL --- */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
            {/* Modal Header */}
            <div className="p-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-gradient-to-r from-rose-500/10 to-amber-500/10">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-rose-500 text-white shadow-md">
                  <Tag className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-base text-slate-900 dark:text-white">Add Pending Tag</h3>
                  <p className="text-[11px] text-slate-500">Record a single-piece sold under the B1G2 promo</p>
                </div>
              </div>
              <button
                onClick={closeAddModal}
                className="p-1.5 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 transition-all"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Body */}
            <form onSubmit={handleAddTag} className="p-5 space-y-4 overflow-y-auto flex-1">
              {/* Quick Barcode Scanner / Article Finder */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                  <Zap className="w-3.5 h-3.5 text-amber-500" />
                  <span>Scan Barcode or Search Article</span>
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    placeholder="Scan barcode (e.g. 0079734971)..."
                    value={scanQuery}
                    onChange={(e) => {
                      const val = e.target.value;
                      setScanQuery(val);
                      setForm(prev => ({ ...prev, barcode: val }));
                      setVerifiedDbItem(null);
                      setPosVerifiedUnbilled(false);
                      setPosBilledInfo(null);
                      const trimmed = val.trim();
                      if (trimmed) {
                        const match = findBlockingPendingTag(tags, trimmed, false);
                        if (match) {
                          if (match.status === 'billed') {
                            setBarcodeMatchError(`🚫 This barcode has ALREADY BEEN BILLED in POS (${match.billedInBillNo ? 'Bill #' + match.billedInBillNo : 'Billed'} • Tag #${match.id}). Cannot be added!`);
                          } else {
                            setBarcodeMatchError(`This tag has already been added in the tab (Tag #${match.id} • ${match.articleName || 'Item'} • MRP ₹${match.mrp} • Size ${match.size})`);
                          }
                        } else if (barcodeMatchError && (barcodeMatchError.includes('already been added in the tab') || barcodeMatchError.includes('ALREADY BEEN BILLED'))) {
                          setBarcodeMatchError('');
                        }
                      } else {
                        setBarcodeMatchError('');
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleQuickLookup(scanQuery || form.barcode);
                      }
                    }}
                    autoFocus
                    className="flex-1 px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white font-mono focus:outline-none focus:ring-2 focus:ring-rose-500"
                  />
                  <button
                    type="button"
                    onClick={() => handleQuickLookup(scanQuery || form.barcode)}
                    disabled={isSearchingBarcode || !(scanQuery || form.barcode).trim()}
                    className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold disabled:opacity-50 transition-all flex items-center gap-1.5 shadow-sm"
                  >
                    {isSearchingBarcode ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
                    <span>Find</span>
                  </button>
                </div>
                {barcodeMatchError && (
                  <div className={`mt-2 p-2.5 rounded-xl text-xs flex items-center gap-2 ${
                    barcodeMatchError.includes('ALREADY BEEN BILLED') || barcodeMatchError.includes('ALREADY BILLED')
                      ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30 font-bold shadow-sm'
                      : barcodeMatchError.includes('already been added in the tab')
                      ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-300 dark:border-rose-800 font-bold shadow-sm'
                      : 'text-amber-500'
                  }`}>
                    {(barcodeMatchError.includes('already been added in the tab') || barcodeMatchError.includes('ALREADY')) && (
                      <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                    )}
                    <span>{barcodeMatchError}</span>
                  </div>
                )}
              </div>

              {/* Product Details Form Row with Dedicated Get Item Details from Database Button */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                    <Barcode className="w-3.5 h-3.5 text-rose-500" />
                    <span>Barcode Number *</span>
                  </label>
                  <span className="text-[10px] text-slate-400 font-medium">Auto-fetches garment on click</span>
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    required
                    value={form.barcode}
                    onChange={(e) => {
                      const val = e.target.value;
                      setForm(prev => ({ ...prev, barcode: val }));
                      setScanQuery(val);
                      setVerifiedDbItem(null);
                      setPosVerifiedUnbilled(false);
                      setPosBilledInfo(null);
                      setBarcodeMatchError('');
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleQuickLookup(form.barcode || scanQuery);
                      }
                    }}
                    placeholder="Barcode / SKU"
                    className="flex-1 min-w-0 px-3.5 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono font-bold focus:outline-none focus:ring-2 focus:ring-rose-500 shadow-xs"
                  />
                  <button
                    type="button"
                    onClick={() => handleQuickLookup(form.barcode || scanQuery)}
                    disabled={isSearchingBarcode || !(form.barcode || scanQuery).trim()}
                    className="px-4 py-2 rounded-xl bg-gradient-to-r from-rose-600 to-amber-600 hover:from-rose-700 hover:to-amber-700 text-white text-xs font-bold shadow-md shadow-rose-500/20 disabled:opacity-50 flex items-center justify-center gap-1.5 shrink-0 active:scale-95 transition-all cursor-pointer whitespace-nowrap"
                    title="Fetch garment details from SQL Server / Cloud Database"
                  >
                    {isSearchingBarcode ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
                    <span>Get Item Details from Database</span>
                  </button>
                </div>
              </div>

              {/* Article No & Article Name Row */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">Article No</label>
                  <input
                    type="text"
                    value={form.articleNo}
                    onChange={(e) => setForm({ ...form, articleNo: e.target.value })}
                    placeholder="e.g. CFS-0192"
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">Article Name</label>
                  <input
                    type="text"
                    value={form.articleName}
                    onChange={(e) => setForm({ ...form, articleName: e.target.value })}
                    placeholder="e.g. Formal Cotton Shirt Slim Fit"
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100"
                  />
                </div>
              </div>

              {/* Verified Item Details from Database Banner */}
              {verifiedDbItem && (
                <div className="p-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-800 text-xs text-emerald-900 dark:text-emerald-100 space-y-1.5 animate-in fade-in shadow-sm">
                  <div className="flex items-center justify-between">
                    <span className="font-extrabold text-[11px] text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                      <span>Item Details Retrieved from Database</span>
                    </span>
                    <span className="text-[9px] uppercase font-mono font-bold px-2 py-0.5 rounded-full bg-emerald-200 dark:bg-emerald-900 text-emerald-800 dark:text-emerald-200">
                      Verified in DB
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-[11px] pt-0.5">
                    <div>
                      <span className="text-slate-500 dark:text-slate-400 text-[10px] block font-semibold">Article & Name:</span>
                      <strong className="text-slate-900 dark:text-white">{verifiedDbItem.itemName || form.articleName}</strong> ({verifiedDbItem.articleNo || form.articleNo})
                    </div>
                    <div>
                      <span className="text-slate-500 dark:text-slate-400 text-[10px] block font-semibold">Size & Color:</span>
                      <strong className="text-slate-900 dark:text-white">{verifiedDbItem.size || form.size} • {verifiedDbItem.color || form.color}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500 dark:text-slate-400 text-[10px] block font-semibold">Section:</span>
                      <span>{verifiedDbItem.sectionName || form.section}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 dark:text-slate-400 text-[10px] block font-semibold">Database MRP:</span>
                      <strong className="text-emerald-700 dark:text-emerald-400 font-mono text-xs">₹{Number(verifiedDbItem.mrp || form.mrp).toLocaleString('en-IN')}</strong>
                    </div>
                  </div>
                </div>
              )}

              {/* Real-time already-billed barcode banner */}
              {(posBilledInfo || duplicateTag?.status === 'billed') && (
                <div className="p-3.5 rounded-2xl bg-rose-500/15 border border-rose-500/40 text-rose-800 dark:text-rose-200 text-xs flex flex-col gap-2 animate-in fade-in shadow-sm">
                  <div className="flex items-start gap-2.5">
                    <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
                    <div className="flex-1 min-w-0">
                      <div className="font-bold text-rose-700 dark:text-rose-300 flex items-center gap-1.5 flex-wrap">
                        <span>🚫 Barcode Already Billed in POS</span>
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-rose-200 dark:bg-rose-900 text-rose-900 dark:text-rose-100 font-mono font-bold">
                          {posBilledInfo?.billNo ? `Bill #${posBilledInfo.billNo}` : (duplicateTag?.billedInBillNo ? `Bill #${duplicateTag.billedInBillNo}` : 'POS-BILLED')}
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] leading-relaxed text-rose-600 dark:text-rose-300">
                        This garment was recorded as billed in POS{posBilledInfo?.billTime ? ` on ${new Date(posBilledInfo.billTime).toLocaleDateString()}` : ''}. If this item was returned by a customer or restocked, tap below to unlock and save:
                      </p>
                    </div>
                  </div>
                  <div className="pl-6.5 pt-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        setPosVerifiedUnbilled(true);
                        setPosBilledInfo(null);
                        setBarcodeMatchError('');
                        showToastMsg('Restock unblocked! You can now save this pending tag.', 'success');
                      }}
                      className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold shadow-xs flex items-center gap-1.5 active:scale-95 transition-all cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Allow Restock & Save Tag</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Real-time duplicate active barcode banner */}
              {duplicateTag && duplicateTag.status === 'active' && (
                <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-xs flex flex-col gap-2 animate-in fade-in shadow-sm">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                    <div className="flex-1 min-w-0">
                      <div className="font-bold text-amber-800 dark:text-amber-300 flex items-center gap-1.5 flex-wrap">
                        <span>⚠️ This tag has already been added in the tab</span>
                        <span className="text-[10px] px-1.5 py-0.2 rounded bg-amber-200 dark:bg-amber-900 text-amber-900 dark:text-amber-100 font-mono">
                          #{duplicateTag.id}
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] leading-relaxed text-amber-700 dark:text-amber-300">
                        Item <strong>{duplicateTag.articleName || duplicateTag.articleNo || 'Garment'}</strong> (MRP ₹{duplicateTag.mrp}, {duplicateTag.size}) is already registered as an active pending tag with barcode <span className="font-mono font-bold">{duplicateTag.barcode}</span>. If you have an additional piece of this item:
                      </p>
                    </div>
                  </div>
                  <div className="pl-6.5 pt-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        setPosVerifiedUnbilled(true);
                        setBarcodeMatchError('');
                        showToastMsg('Additional piece unblocked! You can now save another tag.', 'success');
                      }}
                      className="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold shadow-xs flex items-center gap-1.5 active:scale-95 transition-all cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add as Additional Piece</span>
                    </button>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-3 gap-3">
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">Size</label>
                  <input
                    type="text"
                    value={form.size}
                    onChange={(e) => setForm({ ...form, size: e.target.value })}
                    placeholder="38, 40, L, etc."
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 uppercase"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">Color</label>
                  <input
                    type="text"
                    value={form.color}
                    onChange={(e) => setForm({ ...form, color: e.target.value })}
                    placeholder="Blue, Black..."
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">Original MRP (₹) *</label>
                  <input
                    type="number"
                    required
                    value={form.mrp}
                    onChange={(e) => {
                      const newMrp = e.target.value;
                      setForm(prev => {
                        const numMrp = parseFloat(newMrp) || 0;
                        const numDisc = parseFloat(prev.discountPercent) || 0;
                        return {
                          ...prev,
                          mrp: newMrp,
                          soldPrice: numMrp > 0 ? Math.round(numMrp * (1 - (numDisc / 100))) : ''
                        };
                      });
                    }}
                    placeholder="2999"
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 font-bold"
                  />
                </div>
              </div>

              {/* Discount Percentage Option (Key User Requirement!) */}
              <div className="p-3.5 rounded-2xl bg-rose-50/50 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-900/50 space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-rose-700 dark:text-rose-300 flex items-center gap-1.5">
                    <Percent className="w-3.5 h-3.5" />
                    <span>Select Discount Percentage Given</span>
                  </label>
                  <span className="text-xs font-black text-rose-600 dark:text-rose-400">
                    {form.discountPercent}% OFF
                  </span>
                </div>

                {/* Quick Preset Buttons */}
                <div className="grid grid-cols-5 gap-1.5">
                  {DISCOUNT_PRESETS.map((preset) => (
                    <button
                      key={preset.value}
                      type="button"
                      onClick={() => updateDiscount(preset.value)}
                      className={`py-1.5 px-1 text-center rounded-lg text-[11px] font-bold transition-all ${
                        Number(form.discountPercent) === preset.value
                          ? 'bg-rose-500 text-white shadow-sm'
                          : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-rose-100 dark:hover:bg-slate-700'
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>

                {/* Custom Percentage or Sold Price Inputs */}
                <div className="grid grid-cols-2 gap-3 pt-1">
                  <div>
                    <label className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                      Custom Discount %
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      min="0"
                      max="100"
                      value={form.discountPercent}
                      onChange={(e) => updateDiscount(e.target.value)}
                      className="w-full px-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 font-bold"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                      Sold At Price (₹)
                    </label>
                    <input
                      type="number"
                      value={form.soldPrice}
                      onChange={(e) => updateSoldPrice(e.target.value)}
                      placeholder="e.g. 1200"
                      className="w-full px-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-emerald-600 dark:text-emerald-400 font-black text-sm"
                    />
                  </div>
                </div>

                {/* Live Realization Preview */}
                {form.mrp && form.soldPrice && (
                  <div className="flex items-center justify-between text-xs pt-1.5 border-t border-rose-200/60 dark:border-rose-900/40 text-slate-600 dark:text-slate-300">
                    <span>MRP: <strong className="text-slate-900 dark:text-white font-black text-sm">₹{form.mrp}</strong></span>
                    <span>Paid: <strong className="text-emerald-600 dark:text-emerald-400 font-black">₹{form.soldPrice}</strong></span>
                    <span>Saved: <strong className="text-rose-600 dark:text-rose-400 font-bold">₹{Math.max(0, form.mrp - form.soldPrice)}</strong></span>
                  </div>
                )}
              </div>

              {/* Staff and Customer Details (Optional) */}
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">Salesperson</label>
                  <input
                    type="text"
                    value={form.salesperson}
                    onChange={(e) => setForm({ ...form, salesperson: e.target.value })}
                    placeholder="Staff name"
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">Customer Phone</label>
                  <input
                    type="tel"
                    value={form.customerPhone}
                    onChange={(e) => setForm({ ...form, customerPhone: e.target.value })}
                    placeholder="10-digit mobile"
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100"
                  />
                </div>
              </div>

              {/* Submit Buttons */}
              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={closeAddModal}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-all"
                >
                  Cancel
                </button>
                <button
                    type="submit"
                    disabled={isSubmitting || Boolean((duplicateTag || posBilledInfo) && !posVerifiedUnbilled)}
                    className="px-5 py-2 rounded-xl bg-gradient-to-r from-rose-500 to-amber-500 hover:from-rose-600 hover:to-amber-600 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-bold shadow-lg shadow-rose-500/20 transition-all active:scale-95 flex items-center gap-1.5 cursor-pointer"
                    title={
                      isSubmitting
                        ? 'Saving tag...'
                        : (posBilledInfo || duplicateTag?.status === 'billed') && !posVerifiedUnbilled
                        ? 'Click "Allow Restock & Save Tag" above to add this barcode'
                        : duplicateTag && !posVerifiedUnbilled
                        ? 'Click "Add as Additional Piece" above to add duplicate barcode'
                        : 'Save Pending Tag'
                    }
                  >
                    {isSubmitting ? (
                      <>
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        <span>Saving Tag...</span>
                      </>
                    ) : (posBilledInfo || duplicateTag?.status === 'billed') && !posVerifiedUnbilled ? (
                      'Already Billed in POS'
                    ) : duplicateTag && !posVerifiedUnbilled ? (
                      'Duplicate Barcode'
                    ) : (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Save Pending Tag</span>
                      </>
                    )}
                  </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* --- MULTI-TAG RAPID ADD MODAL --- */}
      {showBulkAddModal && (
        <div className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-3 sm:p-4 animate-in fade-in duration-200">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl max-w-2xl w-full max-h-[92vh] flex flex-col overflow-hidden">
            {/* Header */}
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-gradient-to-r from-amber-500/10 via-rose-500/10 to-transparent flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-2xl bg-gradient-to-tr from-amber-500 to-rose-600 text-white shadow-md shadow-amber-500/30">
                  <Layers className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-lg font-black text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
                    <span>Multi-Tag Rapid Add</span>
                    <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-amber-500/20 text-amber-400 border border-amber-500/30">
                      {bulkAddItems.length} queued
                    </span>
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Scan continuously or paste multiple barcodes with shared deal settings
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShowBulkAddModal(false)}
                className="p-2 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Mode Switcher + Shared Defaults */}
            <div className="p-4 bg-slate-50 dark:bg-slate-950/50 border-b border-slate-200 dark:border-slate-800 space-y-3">
              {/* Mode Switcher Tabs */}
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-1.5 p-1 rounded-xl bg-slate-200 dark:bg-slate-800">
                  <button
                    type="button"
                    onClick={() => setBulkAddMode('scan')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${
                      bulkAddMode === 'scan'
                        ? 'bg-amber-500 text-slate-950 shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <Zap className="w-3.5 h-3.5" />
                    <span>Rapid Scanner</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setBulkAddMode('paste')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${
                      bulkAddMode === 'paste'
                        ? 'bg-amber-500 text-slate-950 shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <List className="w-3.5 h-3.5" />
                    <span>Paste Multiple Barcodes</span>
                  </button>
                </div>

                {/* Shared Discount Selector */}
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">Shared Deal:</span>
                  <div className="flex items-center gap-1">
                    {[50, 60, 65, 70].map(d => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => handleBulkApplySharedDiscount(d)}
                        className={`px-2 py-1 rounded-lg text-[10px] font-black transition-all ${
                          Number(bulkAddShared.discountPercent) === d
                            ? 'bg-rose-500 text-white shadow-xs'
                            : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:border-rose-400'
                        }`}
                      >
                        {d}%
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Shared Metadata Inputs */}
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 pt-1 text-xs">
                <div>
                  <label className="text-[10px] font-bold text-slate-500 mb-0.5 block">Default Disc %</label>
                  <input
                    type="number"
                    value={bulkAddShared.discountPercent}
                    onChange={(e) => handleBulkApplySharedDiscount(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-bold"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-500 mb-0.5 block">Salesperson</label>
                  <input
                    type="text"
                    value={bulkAddShared.salesperson}
                    onChange={(e) => setBulkAddShared({ ...bulkAddShared, salesperson: e.target.value })}
                    placeholder="Cashier / Staff"
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-500 mb-0.5 block">Customer Phone</label>
                  <input
                    type="tel"
                    value={bulkAddShared.customerPhone}
                    onChange={(e) => setBulkAddShared({ ...bulkAddShared, customerPhone: e.target.value })}
                    placeholder="10-digit mobile"
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-500 mb-0.5 block">Customer Name</label>
                  <input
                    type="text"
                    value={bulkAddShared.customerName}
                    onChange={(e) => setBulkAddShared({ ...bulkAddShared, customerName: e.target.value })}
                    placeholder="Name (optional)"
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                  />
                </div>
              </div>
            </div>

            {/* Input Form Area based on Active Mode */}
            <div className="p-4 border-b border-slate-200 dark:border-slate-800">
              {bulkAddMode === 'scan' ? (
                <form onSubmit={handleBulkAddScan} className="flex gap-2">
                  <input
                    type="text"
                    value={bulkAddScanQuery}
                    onChange={(e) => setBulkAddScanQuery(e.target.value)}
                    placeholder="Scan barcode and press Enter (continuous scan enabled)..."
                    autoFocus
                    className="flex-1 px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-mono text-xs focus:ring-2 focus:ring-amber-500 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={bulkAddScanLoading || !bulkAddScanQuery.trim()}
                    className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-xs flex items-center gap-1.5 disabled:opacity-50 transition-all shadow-sm shrink-0"
                  >
                    {bulkAddScanLoading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                    <span>Add to Queue</span>
                  </button>
                </form>
              ) : (
                <div className="space-y-2">
                  <textarea
                    rows="3"
                    value={bulkAddPasteText}
                    onChange={(e) => setBulkAddPasteText(e.target.value)}
                    placeholder="Paste multiple barcodes separated by newlines, commas, or spaces (e.g. 0079734971, 0079734972)..."
                    className="w-full p-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-mono text-xs focus:ring-2 focus:ring-amber-500 focus:outline-none resize-none"
                  />
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] text-slate-500">
                      {bulkAddPasteText ? `${bulkAddPasteText.split(/[,\n\r;]+/).filter(Boolean).length} barcodes detected` : 'Comma or newline separated'}
                    </span>
                    <button
                      type="button"
                      onClick={handleBulkAddPaste}
                      disabled={bulkAddPasteLoading || !bulkAddPasteText.trim()}
                      className="px-4 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-xs flex items-center gap-1.5 disabled:opacity-50 transition-all shadow-sm"
                    >
                      {bulkAddPasteLoading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Layers className="w-3.5 h-3.5" />}
                      <span>Lookup & Queue All</span>
                    </button>
                  </div>
                </div>
              )}

              {bulkAddScanError && (
                <div className="mt-2 p-2 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                  <span>{bulkAddScanError}</span>
                </div>
              )}
            </div>

            {/* Queued Items List */}
            <div className="flex-1 overflow-y-auto p-4 space-y-2 max-h-[40vh]">
              {bulkAddItems.length === 0 ? (
                <div className="py-12 text-center text-slate-400 space-y-2">
                  <Layers className="w-10 h-10 text-slate-600 mx-auto" />
                  <p className="text-xs font-semibold">No garments in batch queue yet</p>
                  <p className="text-[11px] text-slate-500">Scan barcodes with your handheld scanner or paste barcodes above</p>
                </div>
              ) : (
                bulkAddItems.map((item, idx) => (
                  <div
                    key={item.id || idx}
                    className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-3 text-xs"
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <span className="w-5 h-5 rounded-full bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300 font-bold text-[10px] flex items-center justify-center shrink-0">
                        {idx + 1}
                      </span>
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900 dark:text-white truncate">
                          {item.articleName}
                        </div>
                        <div className="flex items-center gap-2 text-[10px] text-slate-500 font-mono mt-0.5">
                          <span className="font-bold text-slate-700 dark:text-slate-300">{item.barcode}</span>
                          <span>•</span>
                          <span>Size {item.size}</span>
                          <span>•</span>
                          <span>MRP ₹{item.mrp}</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <div className="flex items-center gap-1">
                        <label className="text-[10px] text-slate-500">Disc%:</label>
                        <input
                          type="number"
                          value={item.discountPercent}
                          onChange={(e) => handleBulkUpdateItem(item.id, 'discountPercent', e.target.value)}
                          className="w-14 px-1.5 py-1 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-center font-bold text-xs"
                        />
                      </div>
                      <div className="text-right w-16">
                        <div className="font-black text-emerald-500 font-mono text-xs">
                          ₹{item.soldPrice}
                        </div>
                        <span className="text-[9px] text-slate-400">Sold Price</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleBulkRemoveItem(item.id)}
                        className="p-1 rounded-lg text-slate-400 hover:text-red-400 hover:bg-red-500/10 transition-colors"
                        title="Remove from queue"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Footer Summary + Submit */}
            <div className="p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/80 flex items-center justify-between gap-3">
              <div className="text-xs space-y-0.5">
                <div className="font-bold text-slate-900 dark:text-white">
                  Total: <span className="text-amber-500 font-black">{bulkAddItems.length}</span> Garments
                </div>
                <div className="text-[11px] text-slate-500">
                  MRP ₹{bulkAddItems.reduce((s, it) => s + (Number(it.mrp) || 0), 0).toLocaleString('en-IN')} •
                  Realized ₹{bulkAddItems.reduce((s, it) => s + (Number(it.soldPrice) || 0), 0).toLocaleString('en-IN')}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowBulkAddModal(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-all"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleBulkAddSubmitAll}
                  disabled={bulkAddItems.length === 0}
                  className="px-5 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-rose-600 hover:from-amber-600 hover:to-rose-700 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-bold shadow-lg shadow-amber-500/25 transition-all active:scale-95 flex items-center gap-1.5"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Save All ({bulkAddItems.length}) Tags</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* --- BATCH DISCOUNT UPDATE MODAL --- */}
      {showBatchDiscountModal && (
        <div className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-rose-500 text-white">
                  <Percent className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-sm text-slate-900 dark:text-white">Batch Change Discount</h3>
                  <p className="text-[11px] text-slate-500">Update discount for {selectedTagIds.length} selected tags</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowBatchDiscountModal(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
                Select Discount Preset
              </label>
              <div className="grid grid-cols-5 gap-1.5">
                {[50, 60, 65, 66.67, 70].map(p => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setBatchNewDiscount(p)}
                    className={`py-2 px-1 text-center rounded-xl text-xs font-bold transition-all ${
                      Number(batchNewDiscount) === p
                        ? 'bg-rose-500 text-white shadow-md shadow-rose-500/20'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-rose-100 dark:hover:bg-slate-700'
                    }`}
                  >
                    {p === 66.67 ? 'B1G2' : `${p}%`}
                  </button>
                ))}
              </div>

              <div>
                <label className="text-[10px] font-bold text-slate-500 block mb-1">Custom Discount %</label>
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  max="100"
                  value={batchNewDiscount}
                  onChange={(e) => setBatchNewDiscount(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-bold text-sm"
                />
              </div>

              <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-xs text-amber-300">
                Note: Updating the discount percentage will automatically recalculate the Sold Price for all {selectedTagIds.length} active tags based on their individual MRPs.
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setShowBatchDiscountModal(false)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleBatchChangeDiscount}
                className="px-5 py-2 rounded-xl bg-rose-500 hover:bg-rose-600 text-white font-bold text-xs shadow-md shadow-rose-500/20"
              >
                Apply to {selectedTagIds.length} Tags
              </button>
            </div>
          </div>
        </div>
      )}

      {/* --- EXCHANGE / ITEM SWAP MODAL --- */}
      {exchangeModal && (
        <div className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-3 sm:p-4 animate-in fade-in duration-200">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl max-w-lg w-full max-h-[92vh] flex flex-col overflow-hidden">
            {/* Header */}
            <div className="px-6 py-5 border-b border-slate-200 dark:border-slate-800 bg-gradient-to-r from-blue-500/10 via-indigo-500/10 to-transparent flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-2xl bg-gradient-to-tr from-blue-500 to-indigo-600 text-white shadow-md shadow-blue-500/30">
                  <ArrowLeftRight className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-lg font-black text-slate-900 dark:text-white tracking-tight">Exchange / Swap Item</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Swap unbilled pending garment for a different one</p>
                </div>
              </div>
              <button onClick={() => setExchangeModal(null)} className="p-2 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-5">
              {/* Original Item */}
              <div className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-900/20 border border-rose-200/80 dark:border-rose-700/40">
                <div className="text-[11px] font-black text-rose-500 uppercase tracking-wider mb-2">🔴 Original (Being Returned)</div>
                <div className="font-bold text-slate-900 dark:text-white text-sm">{exchangeModal.tag.articleName || '—'}</div>
                <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 flex flex-wrap gap-2">
                  <span>BC: {exchangeModal.tag.barcode}</span>
                  <span>Size: {exchangeModal.tag.size || '—'}</span>
                  <span>MRP: ₹{(exchangeModal.tag.mrp || 0).toLocaleString('en-IN')}</span>
                  <span>Sold: ₹{(exchangeModal.tag.soldPrice || 0).toLocaleString('en-IN')}</span>
                </div>
              </div>

              {/* New Item Scan */}
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-2">📦 New Replacement Item Barcode</label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={exchangeNewBarcode}
                    onChange={e => setExchangeNewBarcode(e.target.value)}
                    onKeyDown={e => e.key === 'Enter' && handleExchangeLookup(exchangeNewBarcode)}
                    placeholder="Scan or type barcode..."
                    className="flex-1 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                    autoFocus
                  />
                  <button
                    onClick={() => handleExchangeLookup(exchangeNewBarcode)}
                    disabled={exchangeSearching || !exchangeNewBarcode.trim()}
                    className="px-4 py-2 rounded-xl bg-blue-500 text-white font-bold text-sm hover:bg-blue-600 disabled:opacity-50 transition-colors flex items-center gap-1"
                  >
                    {exchangeSearching ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
                    Find
                  </button>
                </div>
                {exchangeSearchError && (
                  <div className="mt-2 p-2.5 rounded-xl bg-rose-50 dark:bg-rose-900/20 border border-rose-200 dark:border-rose-700/40 text-rose-600 dark:text-rose-400 text-xs">{exchangeSearchError}</div>
                )}
              </div>

              {/* New Item Preview */}
              {exchangeNewItem && (
                <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-900/20 border border-emerald-200/80 dark:border-emerald-700/40 space-y-3">
                  <div className="text-[11px] font-black text-emerald-600 dark:text-emerald-400 uppercase tracking-wider">✅ New Replacement Item Found</div>
                  <div className="font-bold text-slate-900 dark:text-white text-sm">{exchangeNewItem.itemName || '—'}</div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap gap-2">
                    <span>BC: {exchangeNewItem.barcode}</span>
                    <span>Size: {exchangeNewItem.size || '—'}</span>
                    <span>MRP: ₹{(exchangeNewItem.mrp || 0).toLocaleString('en-IN')}</span>
                  </div>

                  {/* Price Difference Badge */}
                  {(() => {
                    const disc = exchangeModal.tag.discountPercent || 60;
                    const proposed = Number(exchangeNewSoldPrice) || Math.round((exchangeNewItem.mrp || 0) * (1 - disc / 100));
                    const diff = proposed - (Number(exchangeModal.tag.soldPrice) || 0);
                    const absD = Math.abs(diff);
                    if (absD < 1) return <div className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-300 text-xs font-bold">⚖️ Even Exchange</div>;
                    if (diff > 0) return <div className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400 text-xs font-bold">⬆️ Collect Extra ₹{absD.toLocaleString('en-IN')}</div>;
                    return <div className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-400 text-xs font-bold">⬇️ Refund ₹{absD.toLocaleString('en-IN')}</div>;
                  })()}

                  {/* Sold Price Override */}
                  <div>
                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-400 mb-1">Sold Price for New Item (₹)</label>
                    <input
                      type="number"
                      value={exchangeNewSoldPrice}
                      onChange={e => setExchangeNewSoldPrice(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                      min="0"
                    />
                    <div className="text-[10px] text-slate-400 dark:text-slate-500 mt-1">Auto-calculated at {exchangeModal.tag.discountPercent || 60}% discount. Override if needed.</div>
                  </div>
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 flex gap-3 justify-end bg-slate-50/50 dark:bg-slate-900/50">
              <button
                onClick={() => setExchangeModal(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-300 text-sm font-bold hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleConfirmExchange}
                disabled={!exchangeNewItem}
                className="px-5 py-2 rounded-xl bg-blue-500 text-white font-black text-sm hover:bg-blue-600 disabled:opacity-50 disabled:cursor-not-allowed transition-colors flex items-center gap-2"
              >
                <ArrowLeftRight className="w-4 h-4" />
                Confirm Exchange
              </button>
            </div>
          </div>
        </div>
      )}

      {/* --- EXCHANGE SUCCESS BANNER --- */}
      {exchangeResult && (
        <div className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-3 sm:p-4 animate-in fade-in duration-200">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl max-w-md w-full overflow-hidden">
            {/* Success Header */}
            <div className="px-6 py-6 bg-gradient-to-br from-emerald-500/15 via-blue-500/10 to-transparent text-center border-b border-slate-200 dark:border-slate-800">
              <div className="text-4xl mb-2">🔄</div>
              <h2 className="text-xl font-black text-slate-900 dark:text-white">Exchange Successful!</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {exchangeResult.customerName && `${exchangeResult.customerName} · `}Pending tag updated
              </p>
            </div>

            <div className="p-6 space-y-4">
              {/* Old → New */}
              <div className="flex items-center gap-3">
                <div className="flex-1 p-3 rounded-xl bg-rose-50 dark:bg-rose-900/20 border border-rose-200/80 dark:border-rose-700/40">
                  <div className="text-[10px] font-black text-rose-500 uppercase mb-1">Returned</div>
                  <div className="text-xs font-bold text-slate-800 dark:text-white truncate">{exchangeResult.exchangeRecord.previousArticleName || exchangeResult.tag.barcode}</div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">₹{(exchangeResult.exchangeRecord.previousSoldPrice || 0).toLocaleString('en-IN')}</div>
                </div>
                <ArrowLeftRight className="w-5 h-5 text-slate-400 flex-shrink-0" />
                <div className="flex-1 p-3 rounded-xl bg-emerald-50 dark:bg-emerald-900/20 border border-emerald-200/80 dark:border-emerald-700/40">
                  <div className="text-[10px] font-black text-emerald-600 dark:text-emerald-400 uppercase mb-1">New Item</div>
                  <div className="text-xs font-bold text-slate-800 dark:text-white truncate">{exchangeResult.exchangeRecord.newArticleName || exchangeResult.exchangeRecord.newBarcode}</div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">₹{(exchangeResult.soldPrice || 0).toLocaleString('en-IN')}</div>
                </div>
              </div>

              {/* Price Difference */}
              <div className={`p-3 rounded-xl text-center font-black text-sm ${
                exchangeResult.diffType === 'even' ? 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300' :
                exchangeResult.diffType === 'extra' ? 'bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-700/40 text-amber-700 dark:text-amber-400' :
                'bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-700/40 text-blue-700 dark:text-blue-400'
              }`}>
                {exchangeResult.diffType === 'even' && '⚖️ Even Exchange — No payment needed'}
                {exchangeResult.diffType === 'extra' && `⬆️ Collect Extra ₹${Math.abs(exchangeResult.diff).toLocaleString('en-IN')} from customer`}
                {exchangeResult.diffType === 'refund' && `⬇️ Refund ₹${Math.abs(exchangeResult.diff).toLocaleString('en-IN')} to customer`}
              </div>

              {/* Action Buttons */}
              <div className="flex gap-2">

                <button
                  onClick={() => window.print()}
                  className="flex-1 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold text-xs flex items-center justify-center gap-1.5 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Print Slip
                </button>
              </div>

              <button
                onClick={() => setExchangeResult(null)}
                className="w-full py-2.5 rounded-xl border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-300 font-bold text-sm hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* --- B1G2 TRIPLET BILLING & DISCOUNT BREAKDOWN MODAL --- */}
      {tripletBreakdownModal && (
        <div className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-3 sm:p-4 animate-in fade-in duration-200">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl max-w-3xl w-full max-h-[92vh] flex flex-col overflow-hidden">
            {/* Modal Header */}
            <div className="px-6 py-5 border-b border-slate-200 dark:border-slate-800 bg-gradient-to-r from-amber-500/10 via-rose-500/10 to-transparent flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-2xl bg-gradient-to-tr from-amber-500 to-rose-500 text-white shadow-md shadow-amber-500/30">
                  <Receipt className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-lg font-black text-slate-900 dark:text-white tracking-tight">
                      B1G2 Triplet Discount Breakdown
                    </h2>
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-black bg-amber-500 text-slate-950">
                      3 Articles
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {tripletBreakdownModal.section} • Full itemized discount breakdown before billing
                  </p>
                </div>
              </div>
              <button
                onClick={() => setTripletBreakdownModal(null)}
                className="p-2 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                title="Close Breakdown"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Scrollable Body */}
            <div className="p-6 overflow-y-auto space-y-6">
              {/* Financial Bento Summary Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {/* Gross MRP */}
                <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/60">
                  <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1">
                    Gross 3-Pc MRP
                  </div>
                  <div className="text-xl font-black text-slate-900 dark:text-white">
                    ₹{tripletBreakdownModal.totalMrp.toLocaleString('en-IN')}
                  </div>
                  <div className="text-[10px] text-slate-400 mt-0.5">Sum of all 3 tags</div>
                </div>

                {/* Total B1G2 Discount */}
                <div className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/30 dark:bg-rose-950/20">
                  <div className="text-[11px] font-bold text-rose-600 dark:text-rose-400 uppercase tracking-wider mb-1 flex items-center justify-between">
                    <span>Total Discount</span>
                    <span className="text-[10px] font-black px-1.5 py-0.5 rounded bg-rose-500 text-white">
                      {tripletBreakdownModal.overallDiscountPct}% OFF
                    </span>
                  </div>
                  <div className="text-xl font-black text-rose-600 dark:text-rose-400">
                    -₹{tripletBreakdownModal.totalDiscount.toLocaleString('en-IN')}
                  </div>
                  <div className="text-[10px] text-rose-600/80 dark:text-rose-400/80 mt-0.5">2 lowest pieces free</div>
                </div>

                {/* Net Bill Payable */}
                <div className="p-3.5 rounded-2xl bg-gradient-to-br from-amber-500/20 to-amber-600/10 border border-amber-500/40 shadow-sm">
                  <div className="text-[11px] font-bold text-amber-700 dark:text-amber-300 uppercase tracking-wider mb-1">
                    Bill Payable (POS)
                  </div>
                  <div className="text-xl font-black text-amber-600 dark:text-amber-400">
                    ₹{tripletBreakdownModal.highestMrp.toLocaleString('en-IN')}
                  </div>
                  <div className="text-[10px] text-amber-600/80 dark:text-amber-400/80 mt-0.5 font-medium">
                    Highest MRP piece
                  </div>
                </div>

                {/* Counter Realization / Variance */}
                <div className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 dark:bg-emerald-950/20">
                  <div className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider mb-1">
                    Cash Realized
                  </div>
                  <div className="text-xl font-black text-emerald-600 dark:text-emerald-400">
                    ₹{tripletBreakdownModal.totalCollected.toLocaleString('en-IN')}
                  </div>
                  <div className="text-[10px] font-bold mt-0.5">
                    {tripletBreakdownModal.variance > 0 ? (
                      <span className="text-emerald-600 dark:text-emerald-400">
                        +₹{tripletBreakdownModal.variance.toLocaleString('en-IN')} Surplus
                      </span>
                    ) : tripletBreakdownModal.variance < 0 ? (
                      <span className="text-rose-600 dark:text-rose-400">
                        -₹{Math.abs(tripletBreakdownModal.variance).toLocaleString('en-IN')} Shortage
                      </span>
                    ) : (
                      <span className="text-slate-500 dark:text-slate-400">Exact 100% Match</span>
                    )}
                  </div>
                </div>
              </div>

              {/* Itemized Discount Breakdown Table */}
              <div>
                <div className="flex items-center justify-between mb-2.5">
                  <h3 className="text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5 text-amber-500" />
                    <span>Itemized Garment Breakdown ({tripletBreakdownModal.items.length} Articles)</span>
                  </h3>
                  <span className="text-[11px] text-slate-400 font-medium">
                    Sorted by MRP: Highest to Lowest
                  </span>
                </div>

                <div className="space-y-2.5">
                  {tripletBreakdownModal.items.map((item, idx) => (
                    <div
                      key={item.id || idx}
                      className={`p-3.5 rounded-2xl border transition-all ${
                        item.isPaid
                          ? 'bg-amber-500/5 dark:bg-amber-500/10 border-amber-500/30 shadow-sm'
                          : 'bg-slate-50/70 dark:bg-slate-800/40 border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        {/* Article Info */}
                        <div className="flex items-start gap-3">
                          <div className={`w-8 h-8 rounded-xl font-black text-xs flex items-center justify-center shrink-0 ${
                            item.isPaid
                              ? 'bg-gradient-to-tr from-amber-500 to-amber-600 text-slate-950 shadow-md shadow-amber-500/20'
                              : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300'
                          }`}>
                            #{idx + 1}
                          </div>
                          <div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-mono text-xs font-bold text-slate-900 dark:text-white">
                                {item.barcode}
                              </span>
                              <span className={`px-2 py-0.5 rounded-md text-[10px] font-black uppercase ${
                                item.isPaid
                                  ? 'bg-amber-500 text-slate-950'
                                  : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30'
                              }`}>
                                {item.isPaid ? 'Paid Piece (Full MRP)' : '100% Free Piece'}
                              </span>
                              {item.section && (
                                <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400">
                                  {item.section}
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 flex items-center gap-2">
                              <span>Size: <strong className="text-slate-700 dark:text-slate-200">{item.size || 'M'}</strong></span>
                              {item.color && (
                                <>
                                  <span>•</span>
                                  <span>Color: <strong className="text-slate-700 dark:text-slate-200">{item.color}</strong></span>
                                </>
                              )}
                              {item.customerName && (
                                <>
                                  <span>•</span>
                                  <span>Sold to: <strong className="text-slate-700 dark:text-slate-200">{item.customerName}</strong></span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Financial Columns */}
                        <div className="flex items-center gap-4 shrink-0 sm:text-right">
                          {/* Tag MRP */}
                          <div>
                            <div className="text-[10px] font-bold text-slate-400 uppercase">Tag MRP</div>
                            <div className="font-mono text-xs font-semibold text-slate-700 dark:text-slate-300">
                              ₹{(Number(item.mrp) || 0).toLocaleString('en-IN')}
                            </div>
                          </div>

                          {/* B1G2 Discount */}
                          <div>
                            <div className="text-[10px] font-bold text-slate-400 uppercase">B1G2 Discount</div>
                            <div className={`font-mono text-xs font-black ${
                              item.isPaid
                                ? 'text-slate-500 dark:text-slate-400'
                                : 'text-rose-500 dark:text-rose-400'
                            }`}>
                              {item.isPaid
                                ? '₹0 (0% Off)'
                                : `-₹${(Number(item.mrp) || 0).toLocaleString('en-IN')} (100% Free)`}
                            </div>
                          </div>

                          {/* Net Billed */}
                          <div>
                            <div className="text-[10px] font-bold text-slate-400 uppercase">Net Billed</div>
                            <div className="font-mono text-sm font-black text-slate-900 dark:text-white">
                              {item.isPaid ? `₹${item.b1g2Net.toLocaleString('en-IN')}` : '₹0.00'}
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Sub-bar: Proportional GST split + Counter Single Sale realized */}
                      <div className="mt-2.5 pt-2 border-t border-slate-200/60 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                        <div className="flex items-center gap-1.5">
                          <Receipt className="w-3.5 h-3.5 text-slate-400" />
                          <span>
                            Proportional GST Split: <strong>{tripletBreakdownModal.overallDiscountPct}% Off</strong> (-₹{item.propDiscFlat.toLocaleString('en-IN')}) = Net: <strong className="text-slate-700 dark:text-slate-200">₹{item.propNet.toLocaleString('en-IN')}</strong>
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <DollarSign className="w-3.5 h-3.5 text-emerald-500" />
                          <span>
                            Single sale collected: <strong className="text-emerald-600 dark:text-emerald-400 font-bold">₹{item.tagSoldPrice.toLocaleString('en-IN')}</strong> ({item.tagDiscount}% tag discount)
                          </span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Informative Rule Explainer */}
              <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-900 dark:text-amber-200 text-xs flex items-start gap-2.5">
                <Sparkles className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <div className="font-bold">How Buy 1 Get 2 Free billing works:</div>
                  <p className="text-[11px] leading-relaxed opacity-90">
                    The highest MRP garment (<strong>₹{tripletBreakdownModal.highestMrp.toLocaleString('en-IN')}</strong>) is billed as the payable item, while the other 2 garments are 100% discounted (free).
                    When billing into Busy POS or Speed Billing, the system maps this triplet as 1 complete B1G2 voucher so physical stock, sales invoices, and GST return remain perfectly balanced.
                  </p>
                </div>
              </div>
            </div>

            {/* Modal Actions Footer */}
            <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 flex flex-col sm:flex-row items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => {
                  const barcodes = tripletBreakdownModal.items.map(i => i.barcode).join('\n');
                  navigator.clipboard.writeText(barcodes);
                  showToastMsg('Copied 3 barcodes to clipboard!', 'success');
                }}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-all active:scale-95 w-full sm:w-auto justify-center"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Copy 3 Barcodes</span>
              </button>

              <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
                <button
                  type="button"
                  onClick={() => setTripletBreakdownModal(null)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-all"
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={() => handleMarkTripletBilled(tripletBreakdownModal.items)}
                  className="px-4 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 text-xs font-bold transition-all active:scale-95"
                  title="Mark all 3 tags as billed directly in Busy POS"
                >
                  Mark Billed Directly
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const items = tripletBreakdownModal.items;
                    setTripletBreakdownModal(null);
                    handleBillInSpeedBilling(items, 'b1g2');
                  }}
                  className="flex items-center gap-1.5 px-5 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-slate-950 font-black text-xs shadow-lg shadow-amber-500/30 transition-all active:scale-95"
                >
                  <Zap className="w-3.5 h-3.5 fill-current" />
                  <span>Open in Speed Billing</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* --- ADMIN TAILOR REPAIR & RESTOCK MODAL --- */}
      {repairNotesModal.isOpen && repairNotesModal.damage && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4 shadow-2xl animate-in zoom-in-95">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="p-2 rounded-xl bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                  <Scissors className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900 dark:text-white">
                    Tailor Repair & Restock
                  </h3>
                  <p className="text-xs text-slate-500">Restore garment to active sales rack</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setRepairNotesModal({ isOpen: false, damage: null, notes: '' })}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs space-y-1">
              <p className="font-bold text-slate-900 dark:text-white">
                Article #{repairNotesModal.damage.articleNo} ({repairNotesModal.damage.size})
              </p>
              <p className="text-slate-500">Defect: {repairNotesModal.damage.defectType} — {repairNotesModal.damage.defectDesc}</p>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                Tailor Work Notes
              </label>
              <textarea
                rows={3}
                value={repairNotesModal.notes}
                onChange={(e) => setRepairNotesModal(prev => ({ ...prev, notes: e.target.value }))}
                placeholder="e.g. In-house tailor stitched seam, replaced missing button, and pressed..."
                className="w-full p-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setRepairNotesModal({ isOpen: false, damage: null, notes: '' })}
                className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-semibold hover:bg-slate-200 dark:hover:bg-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleRepairRestock(repairNotesModal.damage.id, repairNotesModal.notes)}
                className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-lg shadow-emerald-500/25 flex items-center gap-1.5"
              >
                <Check className="w-4 h-4" />
                <span>Confirm Restock to Rack</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* --- ADMIN RTV BATCH DISPATCH MODAL --- */}
      {rtvBatchModal.isOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4 shadow-2xl animate-in zoom-in-95">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="p-2 rounded-xl bg-indigo-500/20 text-indigo-400 border border-indigo-500/30">
                  <Truck className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900 dark:text-white">
                    Dispatch RTV Return Batch
                  </h3>
                  <p className="text-xs text-slate-500">Return damaged pieces to Cobb HO / Factory</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setRtvBatchModal({ isOpen: false, itemIds: [], transportName: '', destination: '' })}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-3.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 text-xs space-y-1">
              <p className="font-extrabold text-indigo-700 dark:text-indigo-300">
                📦 {rtvBatchModal.itemIds.length} Defective Garment(s) Selected
              </p>
              <p className="text-indigo-600/80 dark:text-indigo-400/80 text-[11px]">
                These pieces will be bundled into an official RTV parcel for Head Office credit claim.
              </p>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Courier / Transport Name
                </label>
                <input
                  type="text"
                  value={rtvBatchModal.transportName}
                  onChange={(e) => setRtvBatchModal(prev => ({ ...prev, transportName: e.target.value }))}
                  placeholder="e.g. DTDC Air / Self Handover / Delhivery"
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Destination Address / Warehouse
                </label>
                <input
                  type="text"
                  value={rtvBatchModal.destination}
                  onChange={(e) => setRtvBatchModal(prev => ({ ...prev, destination: e.target.value }))}
                  placeholder="Cobb Head Office / Factory, Gurugram"
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setRtvBatchModal({ isOpen: false, itemIds: [], transportName: '', destination: '' })}
                className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-semibold hover:bg-slate-200 dark:hover:bg-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleCreateRtvBatch(rtvBatchModal.itemIds, rtvBatchModal.transportName, rtvBatchModal.destination)}
                className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-lg shadow-indigo-500/25 flex items-center gap-1.5"
              >
                <Truck className="w-4 h-4" />
                <span>Create RTV Dispatch</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* --- ADMIN CREDIT NOTE SETTLEMENT MODAL --- */}
      {settleModal.isOpen && settleModal.damage && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4 shadow-2xl animate-in zoom-in-95">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="p-2 rounded-xl bg-cyan-500/20 text-cyan-400 border border-cyan-500/30">
                  <FileCheck className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900 dark:text-white">
                    Settle via Credit Note
                  </h3>
                  <p className="text-xs text-slate-500">Record reimbursement from Cobb HO</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSettleModal({ isOpen: false, damage: null, creditNoteNo: '', settledAmount: '', notes: '' })}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Credit Note Number
                </label>
                <input
                  type="text"
                  value={settleModal.creditNoteNo}
                  onChange={(e) => setSettleModal(prev => ({ ...prev, creditNoteNo: e.target.value }))}
                  placeholder="CN-98210"
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Settled Amount (₹)
                </label>
                <input
                  type="number"
                  value={settleModal.settledAmount}
                  onChange={(e) => setSettleModal(prev => ({ ...prev, settledAmount: e.target.value }))}
                  placeholder="1999"
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Settlement Remarks
                </label>
                <input
                  type="text"
                  value={settleModal.notes}
                  onChange={(e) => setSettleModal(prev => ({ ...prev, notes: e.target.value }))}
                  placeholder="100% factory defect credit passed by HO"
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setSettleModal({ isOpen: false, damage: null, creditNoteNo: '', settledAmount: '', notes: '' })}
                className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-semibold hover:bg-slate-200 dark:hover:bg-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleSettleCreditNote(
                  settleModal.damage.id,
                  settleModal.creditNoteNo,
                  settleModal.settledAmount,
                  settleModal.notes
                )}
                className="px-5 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-700 text-white text-xs font-bold shadow-lg shadow-cyan-500/25 flex items-center gap-1.5"
              >
                <Check className="w-4 h-4" />
                <span>Confirm Settlement</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* --- CUSTOMER HOLD MODAL (FOR SELECTED TAGS) --- */}
      {showHoldModal && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-purple-500/30 rounded-3xl shadow-2xl overflow-hidden animate-in fade-in zoom-in-95">
            <div className="p-5 border-b border-slate-200 dark:border-slate-800 bg-gradient-to-r from-purple-500/15 via-indigo-500/10 to-transparent flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-purple-600 text-white shadow-md">
                  <Briefcase className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-extrabold text-base text-slate-900 dark:text-white">
                    Hold Tags for Customer
                  </h3>
                  <p className="text-[11px] text-purple-600 dark:text-purple-300 font-medium">
                    Reserve {selectedTagIds.length} garment(s) in a dedicated customer bag
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowHoldModal(false)}
                className="p-1.5 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateCustomerHold} className="p-5 space-y-4">
              <div className="p-3 rounded-2xl bg-purple-500/10 border border-purple-500/20 flex items-center justify-between text-xs">
                <span className="font-bold text-purple-900 dark:text-purple-200">
                  {selectedTagIds.length} Garments Selected
                </span>
                <span className="font-black text-slate-900 dark:text-white">
                  ₹{tags.filter(t => selectedTagIds.includes(t.id)).reduce((s, x) => s + (Number(x.mrp) || 0), 0).toLocaleString('en-IN')} MRP
                </span>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  Customer Full Name *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Vikram Sharma"
                  value={holdForm.customerName}
                  onChange={(e) => setHoldForm({ ...holdForm, customerName: e.target.value })}
                  className="w-full px-3.5 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-purple-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    Mobile Number (Optional)
                  </label>
                  <input
                    type="tel"
                    placeholder="10-digit mobile"
                    value={holdForm.customerPhone}
                    onChange={(e) => setHoldForm({ ...holdForm, customerPhone: e.target.value })}
                    className="w-full px-3.5 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-purple-500"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    Bag / Token #
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. BAG-1"
                    value={holdForm.bagNo}
                    onChange={(e) => setHoldForm({ ...holdForm, bagNo: e.target.value })}
                    className="w-full px-3.5 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-purple-500"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  Hold Notes (Optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. Trial room batch / customer trying shoes"
                  value={holdForm.notes}
                  onChange={(e) => setHoldForm({ ...holdForm, notes: e.target.value })}
                  className="w-full px-3.5 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-purple-500"
                />
              </div>

              <div className="pt-3 flex items-center justify-end gap-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowHoldModal(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-700 hover:to-indigo-700 text-white font-bold text-xs shadow-lg shadow-purple-500/25 active:scale-95 transition-all"
                >
                  Confirm & Hold Tags
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* --- NEW CUSTOMER HOLD BAG (DIRECT BULK SCAN) MODAL --- */}
      {showNewBagModal && (
        <div className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-3 sm:p-4">
          <div className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-purple-500/30 rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
            <div className="p-5 border-b border-slate-200 dark:border-slate-800 bg-gradient-to-r from-purple-600/15 via-indigo-600/10 to-transparent flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-2xl bg-purple-600 text-white shadow-md">
                  <Briefcase className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="font-black text-base text-slate-900 dark:text-white">
                    Create Customer Hold Bag (Direct Scan)
                  </h3>
                  <p className="text-xs text-purple-600 dark:text-purple-300 font-medium">
                    Scan customer garments in succession to isolate them into a dedicated bag
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowNewBagModal(false)}
                className="p-1.5 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4 overflow-y-auto flex-1">
              {/* Customer Info Row */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    Customer Name *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Amit Singla"
                    value={newBagForm.customerName}
                    onChange={(e) => {
                      setNewBagForm({ ...newBagForm, customerName: e.target.value });
                      if (newBagScanError) setNewBagScanError('');
                    }}
                    className="w-full px-3.5 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-purple-500"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    Mobile Number
                  </label>
                  <input
                    type="tel"
                    placeholder="10-digit mobile"
                    value={newBagForm.customerPhone}
                    onChange={(e) => setNewBagForm({ ...newBagForm, customerPhone: e.target.value })}
                    className="w-full px-3.5 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-purple-500"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    Bag / Token #
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. BAG-1"
                    value={newBagForm.bagNo}
                    onChange={(e) => setNewBagForm({ ...newBagForm, bagNo: e.target.value })}
                    className="w-full px-3.5 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-purple-500"
                  />
                </div>
              </div>

              {/* Barcode Scanner Input with Instant DB & Rack Verification */}
              <form onSubmit={handleFetchItemForNewBag} className="space-y-2 pt-1">
                <label className="text-xs font-bold text-purple-700 dark:text-purple-300 flex items-center justify-between flex-wrap gap-1">
                  <span>Scan / Enter Barcode to Add Garment:</span>
                  <span className="text-[10px] text-slate-400">Verified DB &amp; counter rack garments auto-add on Enter</span>
                </label>
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <Tag className="w-4 h-4 text-purple-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      autoFocus
                      placeholder="Scan barcode or type article / SKU..."
                      value={newBagScanQuery}
                      onChange={(e) => {
                        setNewBagScanQuery(e.target.value);
                        if (stagedBagItem) setStagedBagItem(null);
                        if (newBagScanError) setNewBagScanError('');
                      }}
                      className="w-full pl-10 pr-3 py-2.5 text-xs font-mono font-bold rounded-xl border-2 border-purple-500/40 bg-purple-500/5 dark:bg-purple-950/20 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-purple-500"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={newBagScanLoading || !newBagScanQuery.trim()}
                    className="px-4 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-700 disabled:opacity-50 text-white font-bold text-xs flex items-center gap-1.5 active:scale-95 transition-all shadow-md shadow-purple-500/20 shrink-0"
                    title="Lookup Barcode & Add to Bag"
                  >
                    {newBagScanLoading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
                    <span>Scan &amp; Add</span>
                  </button>
                </div>
                {newBagScanError && (
                  <p className="text-xs text-rose-500 font-semibold flex items-center gap-1 mt-1">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>{newBagScanError}</span>
                  </p>
                )}
              </form>

              {/* Staged Item Review Card */}
              {stagedBagItem && (
                <div className="p-3.5 rounded-2xl bg-purple-50 dark:bg-purple-950/40 border-2 border-purple-400 dark:border-purple-600 text-xs space-y-3 animate-in fade-in shadow-md">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <span className="font-black text-purple-900 dark:text-purple-200">
                        {stagedBagItem.fromDb ? 'Item Details Retrieved from Database' : 'Item Ready to Add'}
                      </span>
                    </div>
                    <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-purple-200 dark:bg-purple-900 text-purple-900 dark:text-purple-200">
                      Barcode: {stagedBagItem.barcode}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-slate-800 dark:text-slate-200 text-xs bg-white/80 dark:bg-slate-900/80 p-2.5 rounded-xl border border-purple-200 dark:border-purple-800">
                    <div>
                      <span className="text-[10px] text-slate-400 font-bold block uppercase">Article</span>
                      <strong className="text-slate-900 dark:text-white">{stagedBagItem.articleName}</strong>
                      <div className="text-[10px] text-slate-500 font-mono">({stagedBagItem.articleNo})</div>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-400 font-bold block uppercase">Size & Color</span>
                      <strong className="text-slate-900 dark:text-white">{stagedBagItem.size} • {stagedBagItem.color}</strong>
                      <div className="text-[10px] text-slate-500">{stagedBagItem.section}</div>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-400 font-bold block uppercase">Original MRP</span>
                      <strong className="text-slate-900 dark:text-white font-mono text-sm">₹{Number(stagedBagItem.mrp).toLocaleString('en-IN')}</strong>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-400 font-bold block uppercase">B1G2 Hold Deal</span>
                      <strong className="text-emerald-600 dark:text-emerald-400 font-mono text-sm">₹{Number(stagedBagItem.soldPrice).toLocaleString('en-IN')} ({stagedBagItem.discountPercent}% OFF)</strong>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={handleAddStagedItemToBag}
                      className="flex-1 py-2.5 px-4 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white font-black text-xs flex items-center justify-center gap-2 shadow-md shadow-emerald-500/25 active:scale-95 transition-all"
                    >
                      <Plus className="w-4 h-4" />
                      <span>+ Add This Verified Item to Customer Bag</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setStagedBagItem(null)}
                      className="px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              {/* Scanned Items Table */}
              <div className="space-y-2 pt-2">
                <div className="flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-300">
                  <span>Garments in this Bag ({newBagScannedItems.length})</span>
                  <span className="text-purple-600 dark:text-purple-400 font-extrabold font-mono text-sm">
                    Total MRP: ₹{newBagScannedItems.reduce((s, it) => s + (Number(it.mrp) || 0), 0).toLocaleString('en-IN')}
                  </span>
                </div>

                {newBagScannedItems.length === 0 ? (
                  <div className="py-8 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-2xl text-slate-400 text-xs">
                    Scan the first garment to start filling this customer hold bag.
                  </div>
                ) : (
                  <div className="space-y-1.5 max-h-56 overflow-y-auto">
                    {newBagScannedItems.map((item, idx) => (
                      <div
                        key={item.id || idx}
                        className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700/80 text-xs"
                      >
                        <div className="flex items-center gap-2.5">
                          <span className="w-5 h-5 rounded-full bg-purple-500/20 text-purple-700 dark:text-purple-300 font-black text-[10px] flex items-center justify-center">
                            {idx + 1}
                          </span>
                          <div>
                            <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5 flex-wrap">
                              <span>{item.articleName} ({item.articleNo})</span>
                              {item.fromRack && (
                                <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-600 dark:text-amber-300 text-[9px] font-black uppercase">
                                  From Rack
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-slate-400 font-mono">
                              Barcode: {item.barcode} • Size: {item.size} • Color: {item.color}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-3">
                          <div className="text-right">
                            <div className="font-black text-slate-900 dark:text-white">
                              ₹{Number(item.mrp || 0).toLocaleString('en-IN')}
                            </div>
                            <div className="text-[10px] text-emerald-600 dark:text-emerald-400 font-semibold">
                              ₹{Number(item.soldPrice || 0).toLocaleString('en-IN')}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleRemoveItemFromNewBag(item.id)}
                            className="p-1 rounded-lg hover:bg-rose-500/20 text-slate-400 hover:text-rose-500 transition-colors"
                            title="Remove piece from bag"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Footer Buttons */}
            <div className="p-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-800/50">
              <span className="text-xs text-slate-500 dark:text-slate-400">
                {newBagScannedItems.length} piece(s) ready to hold
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowNewBagModal(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSaveNewCustomerBag}
                  disabled={newBagScannedItems.length === 0 || savingNewBag}
                  className="px-5 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 disabled:opacity-50 text-white font-bold text-xs shadow-lg shadow-purple-500/25 active:scale-95 transition-all flex items-center gap-1.5"
                >
                  {savingNewBag && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                  <span>{savingNewBag ? 'Saving Bag...' : `Save & Hold Bag (${newBagScannedItems.length})`}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* --- REMOVE ITEM FROM CUSTOMER BAG MODAL --- */}
      {itemToRemoveFromBag && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="w-full max-w-md bg-[#0D0E12] border border-red-500/30 rounded-3xl shadow-2xl p-6 space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="p-3 rounded-2xl bg-red-600/20 text-red-500 border border-red-500/30">
                  <Trash2 className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="font-black text-base text-white">
                    Remove Garment from Bag
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    BAG #{itemToRemoveFromBag.bag.bagNo || 'HOLD'} • {itemToRemoveFromBag.bag.customerName}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setItemToRemoveFromBag(null)}
                className="p-1 rounded-full text-slate-400 hover:text-white hover:bg-white/10"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-3.5 rounded-xl bg-black/60 border border-white/10 space-y-1 text-xs">
              <div className="font-extrabold text-white text-sm">
                {itemToRemoveFromBag.item.articleName || itemToRemoveFromBag.item.articleNo}
              </div>
              <div className="flex items-center gap-2 text-slate-400 font-mono text-[11px]">
                <span>Barcode: {itemToRemoveFromBag.item.barcode}</span>
                <span>•</span>
                <span>Size: {itemToRemoveFromBag.item.size || 'Free'}</span>
                <span>•</span>
                <span className="text-white font-bold">₹{Number(itemToRemoveFromBag.item.mrp || 0).toLocaleString('en-IN')} MRP</span>
              </div>
              {itemToRemoveFromBag.bag.tags.length === 1 && (
                <div className="text-[11px] text-amber-400 font-bold mt-2 pt-2 border-t border-white/5">
                  ⚠️ Note: This is the only garment in this bag. Removing it will clear the customer hold.
                </div>
              )}
            </div>

            <div className="space-y-2.5">
              <button
                type="button"
                disabled={bagMutationLoading}
                onClick={() => handleRemoveItemFromBag(itemToRemoveFromBag.item, itemToRemoveFromBag.bag, 'release')}
                className="w-full py-2.5 px-4 rounded-xl bg-white/10 hover:bg-white/15 text-white font-bold text-xs flex items-center justify-center gap-2 border border-white/10 transition-all active:scale-98"
              >
                <RotateCcw className="w-4 h-4 text-emerald-400" />
                <span>Release to Counter Rack (Keep Active)</span>
              </button>
              <button
                type="button"
                disabled={bagMutationLoading}
                onClick={() => handleRemoveItemFromBag(itemToRemoveFromBag.item, itemToRemoveFromBag.bag, 'delete')}
                className="w-full py-2.5 px-4 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-lg shadow-red-600/30 transition-all active:scale-98"
              >
                <Trash2 className="w-4 h-4" />
                <span>Delete Tag Permanently</span>
              </button>
              <button
                type="button"
                onClick={() => setItemToRemoveFromBag(null)}
                className="w-full py-2 rounded-xl text-slate-400 hover:text-white text-xs font-semibold"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* --- ADD ITEMS TO CUSTOMER BAG MODAL --- */}
      {liveBagToAddItemTo && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="w-full max-w-2xl bg-[#0D0E12] border border-red-500/30 rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
            {/* Header */}
            <div className="p-5 border-b border-white/10 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-2xl bg-red-600 text-white shadow-md">
                  <ShoppingBag className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="font-black text-base text-white">
                    Add Garments to Bag #{liveBagToAddItemTo.bagNo || 'HOLD'}
                  </h3>
                  <p className="text-xs text-red-400 font-semibold mt-0.5">
                    Customer: {liveBagToAddItemTo.customerName} {liveBagToAddItemTo.customerPhone ? `(${liveBagToAddItemTo.customerPhone})` : ''} • Currently {liveBagToAddItemTo.tags.length} garments
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setBagToAddItemTo(null)}
                className="p-1.5 rounded-full hover:bg-white/10 text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Tabs: Scan New vs Pick from Rack */}
            <div className="px-5 pt-4 pb-2 border-b border-white/10 flex gap-2">
              <button
                type="button"
                onClick={() => setAddBagTab('scan')}
                className={`px-4 py-2 rounded-xl text-xs font-black transition-all ${
                  addBagTab === 'scan'
                    ? 'bg-red-600 text-white shadow-md shadow-red-600/30'
                    : 'bg-white/5 text-slate-400 hover:text-white hover:bg-white/10'
                }`}
              >
                ⚡ Scan New Garment
              </button>
              <button
                type="button"
                onClick={() => setAddBagTab('rack')}
                className={`px-4 py-2 rounded-xl text-xs font-black transition-all ${
                  addBagTab === 'rack'
                    ? 'bg-red-600 text-white shadow-md shadow-red-600/30'
                    : 'bg-white/5 text-slate-400 hover:text-white hover:bg-white/10'
                }`}
              >
                🏷️ Pick from Counter Rack ({unassignedRackTags.length} Available)
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-5 space-y-4 overflow-y-auto flex-1">
              {addBagTab === 'scan' ? (
                <div className="space-y-4">
                  <form onSubmit={handleScanItemForExistingBag} className="flex gap-2">
                    <div className="relative flex-1">
                      <Barcode className="w-5 h-5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                      <input
                        type="text"
                        autoFocus
                        placeholder="Scan or enter Barcode / Article No..."
                        value={addBagScanQuery}
                        onChange={(e) => setAddBagScanQuery(e.target.value)}
                        className="w-full pl-10 pr-3.5 py-2.5 text-xs rounded-xl border border-white/10 bg-black/60 text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-red-600"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={addBagScanLoading || !addBagScanQuery.trim()}
                      className="px-4 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white font-bold text-xs flex items-center gap-1.5 shadow-md shadow-red-600/20 active:scale-95 transition-all shrink-0"
                    >
                      {addBagScanLoading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
                      <span>Scan & Lookup</span>
                    </button>
                  </form>

                  {addBagScanError && (
                    <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-400 flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>{addBagScanError}</span>
                    </div>
                  )}

                  {addBagStagedItem && (
                    <div className="p-4 rounded-2xl bg-black/50 border border-red-500/30 space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-red-600/20 text-red-400 border border-red-500/30">
                            Garment Identified
                          </span>
                          <h4 className="text-sm font-extrabold text-white mt-1.5">
                            {addBagStagedItem.articleName}
                          </h4>
                          <div className="flex items-center gap-2 text-xs text-slate-400 font-mono mt-0.5">
                            <span>Barcode: {addBagStagedItem.barcode}</span>
                            <span>•</span>
                            <span>Size: {addBagStagedItem.size || 'Free'}</span>
                            {addBagStagedItem.color && <span>• Color: {addBagStagedItem.color}</span>}
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="text-sm font-black text-white">
                            ₹{addBagStagedItem.mrp.toLocaleString('en-IN')} MRP
                          </div>
                          <div className="text-xs text-emerald-400 font-bold">
                            ₹{addBagStagedItem.soldPrice.toLocaleString('en-IN')} ({addBagStagedItem.discountPercent}% Off)
                          </div>
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={bagMutationLoading}
                        onClick={handleAddStagedItemToExistingBag}
                        className="w-full py-2.5 px-4 rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white font-extrabold text-xs flex items-center justify-center gap-2 shadow-lg shadow-red-600/30 transition-all active:scale-98"
                      >
                        {bagMutationLoading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                        <span>+ Confirm & Add into Bag #{liveBagToAddItemTo.bagNo}</span>
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="relative">
                    <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      placeholder="Search rack garments by barcode, article, or size..."
                      value={rackSearchQuery}
                      onChange={(e) => setRackSearchQuery(e.target.value)}
                      className="w-full pl-9 pr-3.5 py-2 text-xs rounded-xl border border-white/10 bg-black/60 text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-red-600"
                    />
                  </div>

                  {filteredUnassignedRackTags.length === 0 ? (
                    <div className="py-10 text-center text-xs text-slate-400 border border-dashed border-white/10 rounded-2xl">
                      No unassigned garments found on counter rack matching query.
                    </div>
                  ) : (
                    <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                      {filteredUnassignedRackTags.map((tag) => (
                        <div
                          key={tag.id}
                          className="p-3 rounded-xl bg-black/40 border border-white/5 hover:border-white/15 flex items-center justify-between gap-3 transition-colors text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-bold text-white truncate">
                              {tag.articleName || tag.articleNo}
                            </div>
                            <div className="flex items-center gap-1.5 text-[11px] text-slate-400 font-mono mt-0.5">
                              <span className="text-white/80">{tag.barcode}</span>
                              <span>•</span>
                              <span>Size {tag.size || 'Free'}</span>
                              <span>•</span>
                              <span>₹{Number(tag.mrp || 0).toLocaleString('en-IN')} MRP</span>
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={bagMutationLoading}
                            onClick={() => handleAssignRackTagToExistingBag(tag, liveBagToAddItemTo)}
                            className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-[11px] font-bold flex items-center gap-1 shrink-0 transition-all active:scale-95 shadow-sm"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>Move to Bag</span>
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="p-4 border-t border-white/10 flex justify-end">
              <button
                type="button"
                onClick={() => setBagToAddItemTo(null)}
                className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-white text-xs font-bold transition-colors"
              >
                Done / Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* --- EDIT CUSTOMER HOLD BAG MODAL --- */}
      {editingHoldBag && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-amber-500/30 rounded-3xl shadow-2xl overflow-hidden">
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Pencil className="w-4 h-4 text-amber-500" />
                <h3 className="font-extrabold text-sm text-slate-900 dark:text-white">
                  Edit Customer Hold Bag ({editingHoldBag.count} pcs)
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setEditingHoldBag(null)}
                className="p-1 rounded-full text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleUpdateCustomerHold} className="p-5 space-y-3.5">
              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">Customer Name *</label>
                <input
                  type="text"
                  required
                  value={editHoldForm.customerName}
                  onChange={(e) => setEditHoldForm(f => ({ ...f, customerName: e.target.value }))}
                  className="w-full px-3.5 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300">Mobile Number</label>
                  <input
                    type="tel"
                    placeholder="10-digit mobile"
                    value={editHoldForm.customerPhone}
                    onChange={(e) => setEditHoldForm(f => ({ ...f, customerPhone: e.target.value }))}
                    className="w-full px-3.5 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-amber-500"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300">Bag / Token #</label>
                  <input
                    type="text"
                    placeholder="e.g. BAG-1"
                    value={editHoldForm.bagNo}
                    onChange={(e) => setEditHoldForm(f => ({ ...f, bagNo: e.target.value }))}
                    className="w-full px-3.5 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-amber-500"
                  />
                </div>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">Notes</label>
                <input
                  type="text"
                  placeholder="Optional hold note"
                  value={editHoldForm.notes}
                  onChange={(e) => setEditHoldForm(f => ({ ...f, notes: e.target.value }))}
                  className="w-full px-3.5 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>
              <div className="pt-3 flex items-center justify-end gap-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setEditingHoldBag(null)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEditBag}
                  className="px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-slate-950 font-black text-xs shadow-md active:scale-95 transition-all"
                >
                  {savingEditBag ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* --- CUSTOMER HOLD BAG THERMAL PRINT SLIP MODAL --- */}
      {customerBagModalData && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Printer className="w-5 h-5 text-purple-600" />
                <h3 className="font-bold text-sm text-slate-900 dark:text-white">
                  Customer Hold Bag Slip (Thermal Preview)
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setCustomerBagModalData(null)}
                className="p-1 rounded-full text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 overflow-y-auto flex-1 bg-slate-50 dark:bg-slate-950">
              <div className="p-4 rounded-xl bg-white text-black font-mono text-xs border border-slate-300 shadow-sm space-y-2">
                <div className="text-center border-b border-black pb-2">
                  <div className="font-black text-sm">{activeStoreDisplay}</div>
                  <div className="text-[10px]">{activeStoreBrand.toUpperCase()}</div>
                  <div className="font-black mt-1 text-xs uppercase">💼 CUSTOMER HOLD BAG SLIP</div>
                  <div className="text-sm font-black mt-1">
                    {customerBagModalData.bagNo ? `BAG #${customerBagModalData.bagNo}` : 'CUSTOMER HOLD'}
                  </div>
                </div>

                <div className="text-[11px] space-y-0.5 border-b border-dashed border-black pb-2">
                  <div><strong>Customer:</strong> {customerBagModalData.customerName}</div>
                  {customerBagModalData.customerPhone && (
                    <div><strong>Phone:</strong> {customerBagModalData.customerPhone}</div>
                  )}
                  <div><strong>Date:</strong> {new Date(customerBagModalData.createdAt).toLocaleString('en-IN')}</div>
                  {customerBagModalData.notes && (
                    <div><strong>Notes:</strong> {customerBagModalData.notes}</div>
                  )}
                </div>

                <div className="space-y-1 border-b border-black pb-2">
                  <div className="font-bold text-[10px] uppercase flex justify-between">
                    <span># Article</span>
                    <span>Size / MRP</span>
                  </div>
                  {customerBagModalData.tags.map((t, idx) => (
                    <div key={idx} className="flex justify-between text-[11px]">
                      <span>{idx + 1}. {t.articleNo || t.barcode}</span>
                      <span>{t.size} - ₹{Number(t.mrp || 0).toLocaleString('en-IN')}</span>
                    </div>
                  ))}
                </div>

                <div className="text-[11px] font-bold space-y-0.5 pt-1">
                  <div className="flex justify-between">
                    <span>Total Pieces:</span>
                    <span>{customerBagModalData.count} Garments</span>
                  </div>
                  <div className="flex justify-between text-sm font-black">
                    <span>Total MRP:</span>
                    <span>₹{customerBagModalData.totalMrp.toLocaleString('en-IN')}</span>
                  </div>
                  <div className="flex justify-between text-emerald-700">
                    <span>Estimated Combo Cash:</span>
                    <span>₹{customerBagModalData.totalCollected.toLocaleString('en-IN')}</span>
                  </div>
                </div>

                <div className="text-center text-[9px] pt-2 border-t border-dashed border-black">
                  *** ATTACH TO PHYSICAL GARMENT BAG ***<br/>
                  EXCLUSIVELY RESERVED FOR CUSTOMER CHECKOUT
                </div>
              </div>
            </div>

            <div className="p-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 bg-white dark:bg-slate-900 flex-wrap">
              <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl text-[11px] font-bold">
                {['58mm', '80mm'].map(sz => (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => setBagPrintPaperSize(sz)}
                    className={`px-2.5 py-1 rounded-lg transition-all ${
                      bagPrintPaperSize === sz
                        ? 'bg-purple-600 text-white shadow-xs'
                        : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {sz}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCustomerBagModalData(null)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={() => {
                    triggerCustomerHoldBagPrint(customerBagModalData, {
                      paperSize: bagPrintPaperSize,
                      storeName: activeStoreBrand,
                      storeBranch: activeStoreDisplay
                    });
                    showToastMsg(`Printed ${bagPrintPaperSize} customer hold slip!`, 'success');
                  }}
                  className="px-5 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white font-bold text-xs flex items-center gap-1.5 shadow-md shadow-purple-500/25 active:scale-95 transition-all"
                >
                  <Printer className="w-4 h-4" />
                  <span>Print Slip ({bagPrintPaperSize})</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* --- FULL-SCREEN PHOTO EVIDENCE VIEWER --- */}
      {photoPreviewUrl && (() => {
        const url = typeof photoPreviewUrl === 'object' ? photoPreviewUrl.url : photoPreviewUrl;
        const item = typeof photoPreviewUrl === 'object' ? photoPreviewUrl.item : null;
        return (
          <div
            className="fixed inset-0 z-50 bg-black/95 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6 cursor-pointer animate-in fade-in duration-200"
            onClick={() => setPhotoPreviewUrl(null)}
          >
            <div
              className="relative max-w-4xl w-full bg-slate-900 rounded-3xl overflow-hidden border border-slate-700/80 shadow-2xl flex flex-col md:flex-row cursor-default max-h-[90vh]"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Close Button */}
              <button
                type="button"
                onClick={() => setPhotoPreviewUrl(null)}
                className="absolute top-4 right-4 z-20 p-2.5 rounded-full bg-black/70 hover:bg-black text-white transition-all shadow-lg active:scale-90"
              >
                <X className="w-5 h-5" />
              </button>

              {/* Photo Display Area */}
              <div className="flex-1 bg-black/60 flex items-center justify-center p-4 min-h-[300px] overflow-hidden">
                <img
                  src={url}
                  alt="Defect Evidence Full"
                  className="max-h-[75vh] w-auto max-w-full object-contain rounded-2xl shadow-xl transition-transform hover:scale-105"
                />
              </div>

              {/* Item Evidence Details Sidebar */}
              {item && (
                <div className="w-full md:w-80 p-5 bg-slate-900 border-t md:border-t-0 md:border-l border-slate-800 flex flex-col justify-between space-y-4 overflow-y-auto">
                  <div className="space-y-3">
                    <div className="flex items-center gap-2">
                      <span className="p-2 rounded-xl bg-red-500/20 text-red-400 border border-red-500/30">
                        <ShieldAlert className="w-4 h-4" />
                      </span>
                      <div>
                        <span className="text-[10px] font-black uppercase tracking-wider text-red-400">Defect Evidence</span>
                        <h4 className="font-extrabold text-white text-sm">#{item.articleNo}</h4>
                      </div>
                    </div>

                    <div className="space-y-1.5 text-xs">
                      <div className="font-bold text-slate-200">{item.articleName}</div>
                      <div className="flex items-center gap-2 text-slate-400 text-[11px] font-mono">
                        <span>BC: {item.barcode}</span>
                        <span>•</span>
                        <span>Size: {item.size}</span>
                        <span>•</span>
                        <span>{item.color}</span>
                      </div>
                    </div>

                    <div className="p-3 rounded-2xl bg-slate-800/80 border border-slate-700/80 space-y-2 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="px-2 py-0.5 rounded text-[10px] font-black bg-red-500/20 text-red-300">
                          {DEFECT_TYPES[item.defectType]?.label || item.defectType?.replace('_', ' ')}
                        </span>
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          item.severity === 'minor' ? 'bg-amber-500/20 text-amber-300' : 'bg-purple-500/20 text-purple-300'
                        }`}>
                          {item.severity === 'minor' ? '🪡 Minor' : '🚚 Major RTV'}
                        </span>
                      </div>
                      {item.defectDesc && (
                        <p className="text-slate-300 italic text-[11px]">"{item.defectDesc}"</p>
                      )}
                      <div className="text-[10px] text-slate-400 pt-1 border-t border-slate-700/60">
                        Reported by: <strong className="text-white">{item.reportedBy || 'Floor Staff'}</strong>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2 pt-2 border-t border-slate-800">
                    <a
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                      download={`defect_${item.barcode || 'garment'}.jpg`}
                      className="w-full py-2 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors border border-slate-700"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>Open Original Image</span>
                    </a>
                  </div>
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* --- WHATSAPP BRIEF PREVIEW MODAL --- */}
      {whatsAppModal && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh] animate-in fade-in zoom-in-95">
            {/* Header */}
            <div className="p-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-gradient-to-r from-emerald-500/10 to-teal-500/10">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-emerald-600 text-white shadow-md">
                  <Copy className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-base text-slate-900 dark:text-white flex items-center gap-2">
                    <span>WhatsApp Pending Tags Brief</span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800">
                      {whatsAppModal.count} Articles
                    </span>
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Target: <span className="font-mono font-bold text-slate-800 dark:text-slate-200">+91 87087 88707</span>
                  </p>
                </div>
              </div>
              <button
                onClick={() => setWhatsAppModal(null)}
                className="p-1.5 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 transition-all cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Body */}
            <div className="p-5 space-y-4 overflow-y-auto flex-1">
              <div className="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200/80 dark:border-emerald-800/40 text-xs text-emerald-800 dark:text-emerald-300 font-medium">
                ✓ Message copied to clipboard! You can paste directly or click below to open WhatsApp chat with <strong>8708788707</strong>.
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                    WhatsApp Message Preview:
                  </label>
                  <span className="text-[10px] text-slate-400">Includes Barcodes & Article Details</span>
                </div>
                <textarea
                  readOnly
                  value={whatsAppModal.message}
                  rows={12}
                  className="w-full p-3 font-mono text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200 resize-none focus:outline-none"
                />
              </div>
            </div>

            {/* Footer */}
            <div className="p-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2.5 bg-slate-50 dark:bg-slate-900/60">
              <button
                type="button"
                onClick={() => setWhatsAppModal(null)}
                className="px-4 py-2 text-xs font-semibold rounded-xl text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                Close
              </button>

              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator?.clipboard?.writeText(whatsAppModal.message);
                    showToastMsg('Copied to clipboard!', 'success');
                  } catch (e) {
                    showToastMsg('Failed to copy', 'error');
                  }
                }}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition-all active:scale-95 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Copy Text</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const encoded = encodeURIComponent(whatsAppModal.message);
                  const phone = whatsAppModal.phone || '8708788707';
                  const waUrl = encoded.length < 3000
                    ? `https://wa.me/91${phone}?text=${encoded}`
                    : `https://wa.me/91${phone}`;
                  window.open(waUrl, '_blank');
                }}
                className="px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white text-xs font-bold shadow-md shadow-emerald-500/25 flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Open WhatsApp (8708788707)</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* BACKUP & RESTORE MODAL (Local + Cloud Daily Snapshots) */}
      {showBackupModal && (
        <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-[120] flex items-center justify-center p-4">
          <div className={`w-full max-w-2xl rounded-2xl border shadow-2xl overflow-hidden ${darkMode ? 'bg-[#0f1117] border-slate-700 text-white' : 'bg-white border-slate-200 text-slate-800'}`}>
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800/60">
              <div>
                <h3 className="text-base font-black flex items-center gap-2">
                  <Database className="w-5 h-5 text-amber-400" />
                  Pending Tags Backup & Restore
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Daily local snapshots (14-day retention) & Cloud Firestore archives. Restoring saves a safety copy first.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowBackupModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={handleCreateBackupNow}
                  disabled={backupActionLoading}
                  className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
                >
                  <Database className="w-3.5 h-3.5" />
                  <span>{backupActionLoading ? 'Saving...' : 'Create Backup Now'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportPendingTagsBackup}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download JSON + CSV</span>
                </button>
              </div>

              <div className="max-h-72 overflow-y-auto rounded-xl border border-slate-800/80 divide-y divide-slate-800/60">
                {backupsLoading ? (
                  <div className="p-6 text-center text-xs text-slate-400">Loading available snapshots...</div>
                ) : backupsList.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-400">No snapshots yet. Click "Create Backup Now" to create today's snapshot.</div>
                ) : (
                  backupsList.map((snap) => (
                    <div key={snap.id} className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-white/[0.02]">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold text-sm">{snap.date}</span>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${snap.source === 'cloud' ? 'bg-blue-500/20 text-blue-300' : 'bg-emerald-500/20 text-emerald-300'}`}>
                            {snap.source}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-400 mt-0.5">
                          {snap.totalCount} total records • {snap.activeCount} active
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={backupActionLoading}
                        onClick={() => handleRestoreBackup(snap)}
                        className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-rose-600 border border-slate-700 hover:border-rose-500 text-xs font-bold text-slate-200 hover:text-white transition cursor-pointer disabled:opacity-50"
                      >
                        Restore
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import axios from 'axios';
import {
  Search,
  Sparkles,
  Package,
  Store,
  Barcode,
  ChevronDown,
  ChevronUp,
  Copy,
  Check,
  RefreshCw,
  Filter,
  Layers,
  AlertCircle,
  RotateCcw,
  Table2,
  LayoutGrid,
  Download,
  ArrowUpDown,
  ArrowUp,
  ArrowDown
} from 'lucide-react';
import {
  runStockQuery,
  normalizeExplorerItem,
  getCascadingDropdownFacets,
  buildQueryFromDropdownFilters,
  buildSizeMatrixColumns,
  buildFlatBarcodeRows,
  serializeDelimitedTable
} from '../../utils/stockExplorerEngine';
import SearchableFilterDropdown from '../SearchableFilterDropdown';
import { resolveStoreDocId } from '../../utils/storeTarget';
import { db, authPromise } from '../../utils/firebase';
import { doc, getDoc } from 'firebase/firestore';

const STORE_LABELS = {
  STORE_NIGDHU_002: 'Cobb Nigdhu',
  DEMO_STORE_001: 'Cobb Pundri'
};

const QUICK_EXAMPLES = [
  'how much straight fit jeans do we have',
  'slim fit denim size 32',
  'formal shirts under 3000',
  'corduroy trouser',
  'black shirts L',
  'low stock jackets',
  'single piece blazers'
];

const PAGE_SIZE = 50;
const textCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const EMPTY_DROPDOWN_FILTERS = {
  category: '',
  fit: '',
  size: '',
  color: '',
  fabricPattern: '',
  mrpStock: ''
};

function extractDocItems(snap) {
  if (!snap || !snap.exists()) return [];
  const data = snap.data();
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.items)) return data.items;
  return [];
}

async function fetchStoreInventoryFromCloud(storeId) {
  if (!db) return [];
  if (authPromise) {
    await authPromise.catch(() => {});
  }
  const [invSnap, masterSnap] = await Promise.all([
    getDoc(doc(db, 'stores', storeId, 'data', 'inventory')),
    getDoc(doc(db, 'stores', storeId, 'data', 'inventory_master'))
  ]);
  const combined = [...extractDocItems(invSnap), ...extractDocItems(masterSnap)];
  const seen = new Set();
  const deduped = [];
  for (const raw of combined) {
    const norm = normalizeExplorerItem(raw);
    if (!norm) continue;
    const key = norm.sku || `${norm.articleNo}:${norm.color}:${norm.size}`;
    if (!seen.has(key)) {
      seen.add(key);
      deduped.push(norm);
    }
  }
  return deduped;
}

export default function StockExplorerTab({
  API_BASE = 'http://localhost:5000',
  activeStore = 'STORE_NIGDHU_002',
  inventory: propInventory = [],
  darkMode = true
}) {
  const activeStoreId = resolveStoreDocId(activeStore);
  const otherStoreId = activeStoreId === 'STORE_NIGDHU_002' ? 'DEMO_STORE_001' : 'STORE_NIGDHU_002';

  const isHostedWeb = typeof window !== 'undefined' && (
    window.location.hostname.endsWith('.web.app') ||
    window.location.hostname.endsWith('.firebaseapp.com')
  );

  const [queryInput, setQueryInput] = useState('how much straight fit jeans do we have');
  const [submittedQuery, setSubmittedQuery] = useState('how much straight fit jeans do we have');
  const [dropdownFilters, setDropdownFilters] = useState(EMPTY_DROPDOWN_FILTERS);
  const [storeScope, setStoreScope] = useState(activeStore === 'ALL' ? 'both' : 'active'); // 'active' | 'both'
  const [selectedSizeFilter, setSelectedSizeFilter] = useState('');
  const [expandedArticles, setExpandedArticles] = useState(() => new Set());
  const [copiedSku, setCopiedSku] = useState('');
  const [copiedTable, setCopiedTable] = useState(false);
  const [viewMode, setViewMode] = useState('matrix'); // 'matrix' | 'barcodes' | 'cards'
  const [matrixSort, setMatrixSort] = useState({ key: 'totalStock', dir: 'desc' });
  const [barcodeSort, setBarcodeSort] = useState({ key: 'articleNo', dir: 'asc' });
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  const [storeInventories, setStoreInventories] = useState(() => ({
    [activeStoreId]: Array.isArray(propInventory)
      ? propInventory.map(normalizeExplorerItem).filter(Boolean)
      : []
  }));
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [aiStatus, setAiStatus] = useState({ active: false, loading: false, hint: '', error: '', rows: null });

  const loadCatalogs = useCallback(async (forceRefresh = false) => {
    setLoading(true);
    setLoadError('');
    try {
      const next = { ...storeInventories };

      // 1. Load active store (refresh if empty or missing Fit attributes on local PC)
      const existingActive = next[activeStoreId] || [];
      const missingAttrs = !isHostedWeb && existingActive.length > 0 && !existingActive.some((it) => Boolean(it.fit));
      if (forceRefresh || existingActive.length === 0 || missingAttrs) {
        if (!isHostedWeb && API_BASE) {
          try {
            const res = await axios.get(`${API_BASE}/api/inventory`, { timeout: 12000 });
            const arr = Array.isArray(res.data) ? res.data : (res.data?.items || []);
            next[activeStoreId] = arr.map(normalizeExplorerItem).filter(Boolean);
          } catch (localErr) {
            next[activeStoreId] = await fetchStoreInventoryFromCloud(activeStoreId);
          }
        } else {
          next[activeStoreId] = await fetchStoreInventoryFromCloud(activeStoreId);
        }
      }

      // 2. Load other store when Both Stores is active
      if (storeScope === 'both' && (forceRefresh || !next[otherStoreId] || next[otherStoreId].length === 0)) {
        next[otherStoreId] = await fetchStoreInventoryFromCloud(otherStoreId);
      }

      setStoreInventories(next);
    } catch (err) {
      setLoadError(err.message || 'Could not load store inventory.');
    } finally {
      setLoading(false);
    }
  }, [API_BASE, activeStoreId, otherStoreId, isHostedWeb, storeScope, storeInventories]);

  useEffect(() => {
    loadCatalogs(false);
  }, [activeStoreId, storeScope]); // eslint-disable-line react-hooks/exhaustive-deps

  const activeItems = storeInventories[activeStoreId] || [];
  const otherItems = storeInventories[otherStoreId] || [];

  const facetSourceItems = useMemo(
    () => (storeScope === 'both' ? [...activeItems, ...otherItems] : activeItems),
    [storeScope, activeItems, otherItems]
  );

  const dropdownFacets = useMemo(
    () => getCascadingDropdownFacets(facetSourceItems, dropdownFilters),
    [facetSourceItems, dropdownFilters]
  );

  const hasActiveDropdowns = useMemo(
    () => Object.values(dropdownFilters).some(Boolean),
    [dropdownFilters]
  );

  const activeResult = useMemo(() => {
    if (aiStatus.active && Array.isArray(aiStatus.rows)) {
      return runStockQuery(aiStatus.rows, '');
    }
    return runStockQuery(activeItems, submittedQuery, dropdownFilters);
  }, [activeItems, submittedQuery, dropdownFilters, aiStatus]);

  const otherResult = useMemo(() => {
    if (storeScope !== 'both') return null;
    return runStockQuery(otherItems, submittedQuery, dropdownFilters);
  }, [otherItems, submittedQuery, dropdownFilters, storeScope]);

  // Combined articles list when comparing both stores side-by-side
  const displayArticles = useMemo(() => {
    if (storeScope !== 'both' || !otherResult) {
      const list = activeResult.articles.map((a) => ({
        ...a,
        storeBreakdown: { [activeStoreId]: a }
      }));
      if (!selectedSizeFilter) return list;
      return list.filter((a) => a.sizes.some((s) => s.size === selectedSizeFilter));
    }

    const mergedMap = new Map();
    const ingest = (res, sid) => {
      for (const a of res.articles) {
        const key = a.articleNo !== '-' ? a.articleNo : a.itemName;
        if (!mergedMap.has(key)) {
          mergedMap.set(key, {
            ...a,
            totalStock: 0,
            colors: [...a.colors],
            sizesMap: new Map(),
            barcodes: [],
            storeBreakdown: {}
          });
        }
        const m = mergedMap.get(key);
        m.totalStock += a.totalStock;
        m.storeBreakdown[sid] = a;
        if (!m.fit && a.fit) m.fit = a.fit;
        if (!m.fabric && a.fabric) m.fabric = a.fabric;
        if (!m.pattern && a.pattern) m.pattern = a.pattern;
        for (const c of a.colors) {
          if (!m.colors.includes(c)) m.colors.push(c);
        }
        for (const sz of a.sizes) {
          const prev = m.sizesMap.get(sz.size) || { ...sz, stock: 0 };
          prev.stock += sz.stock;
          m.sizesMap.set(sz.size, prev);
        }
        for (const bc of a.barcodes) {
          m.barcodes.push({ ...bc, storeId: sid, storeName: STORE_LABELS[sid] || sid });
        }
      }
    };

    ingest(activeResult, activeStoreId);
    ingest(otherResult, otherStoreId);

    let merged = Array.from(mergedMap.values()).map((m) => ({
      ...m,
      sizes: Array.from(m.sizesMap.values()).sort((x, y) => x.sizeOrder - y.sizeOrder || x.size.localeCompare(y.size))
    }));
    merged.sort((a, b) => b.totalStock - a.totalStock || a.articleNo.localeCompare(b.articleNo));
    if (selectedSizeFilter) {
      merged = merged.filter((a) => a.sizes.some((s) => s.size === selectedSizeFilter));
    }
    return merged;
  }, [activeResult, otherResult, storeScope, activeStoreId, otherStoreId, selectedSizeFilter]);

  const combinedSizeBreakdown = useMemo(() => {
    if (storeScope !== 'both' || !otherResult) return activeResult.sizeBreakdown;
    const map = new Map();
    for (const s of [...activeResult.sizeBreakdown, ...otherResult.sizeBreakdown]) {
      const prev = map.get(s.size) || { size: s.size, sizeOrder: s.sizeOrder, stock: 0 };
      prev.stock += s.stock;
      map.set(s.size, prev);
    }
    return Array.from(map.values()).sort((a, b) => a.sizeOrder - b.sizeOrder || a.size.localeCompare(b.size));
  }, [activeResult, otherResult, storeScope]);

  const totalCombinedPieces = storeScope === 'both' && otherResult
    ? activeResult.totalPieces + otherResult.totalPieces
    : activeResult.totalPieces;

  const matrixSizeCols = useMemo(() => buildSizeMatrixColumns(displayArticles), [displayArticles]);

  const sortedMatrixArticles = useMemo(() => {
    const list = [...displayArticles];
    const factor = matrixSort.dir === 'asc' ? 1 : -1;
    const key = matrixSort.key;
    list.sort((a, b) => {
      if (key.startsWith('size:')) {
        const targetSz = key.slice(5);
        const av = a.sizes.find((s) => s.size === targetSz)?.stock || 0;
        const bv = b.sizes.find((s) => s.size === targetSz)?.stock || 0;
        return factor * (av - bv);
      }
      if (key === 'mrp' || key === 'totalStock') {
        return factor * ((Number(a[key]) || 0) - (Number(b[key]) || 0));
      }
      if (key === 'nigdhu') {
        const av = a.storeBreakdown?.STORE_NIGDHU_002?.totalStock || 0;
        const bv = b.storeBreakdown?.STORE_NIGDHU_002?.totalStock || 0;
        return factor * (av - bv);
      }
      if (key === 'pundri') {
        const av = a.storeBreakdown?.DEMO_STORE_001?.totalStock || 0;
        const bv = b.storeBreakdown?.DEMO_STORE_001?.totalStock || 0;
        return factor * (av - bv);
      }
      if (key === 'colors') {
        return factor * textCollator.compare((a.colors || []).join(', '), (b.colors || []).join(', '));
      }
      if (key === 'fabric') {
        const af = [a.fabric, a.pattern].filter(Boolean).join(' ');
        const bf = [b.fabric, b.pattern].filter(Boolean).join(' ');
        return factor * textCollator.compare(af, bf);
      }
      return factor * textCollator.compare(String(a[key] || ''), String(b[key] || ''));
    });
    return list;
  }, [displayArticles, matrixSort]);

  const flatBarcodeRows = useMemo(
    () => buildFlatBarcodeRows(displayArticles, activeStoreId, STORE_LABELS),
    [displayArticles, activeStoreId]
  );

  const sortedBarcodeRows = useMemo(() => {
    const list = [...flatBarcodeRows];
    const factor = barcodeSort.dir === 'asc' ? 1 : -1;
    const key = barcodeSort.key;
    list.sort((a, b) => {
      if (key === 'mrp' || key === 'stock') {
        return factor * (a[key] - b[key]);
      }
      if (key === 'size') {
        return factor * ((a.sizeOrder - b.sizeOrder) || textCollator.compare(a.size, b.size));
      }
      return factor * textCollator.compare(String(a[key] || ''), String(b[key] || ''));
    });
    return list;
  }, [flatBarcodeRows, barcodeSort]);

  const toggleMatrixSort = (key) => {
    setMatrixSort((prev) => ({
      key,
      dir: prev.key === key && prev.dir === 'asc' ? 'desc' : (prev.key === key ? 'asc' : (key === 'totalStock' || key === 'mrp' || key === 'nigdhu' || key === 'pundri' || key.startsWith('size:') ? 'desc' : 'asc'))
    }));
  };

  const toggleBarcodeSort = (key) => {
    setBarcodeSort((prev) => ({
      key,
      dir: prev.key === key && prev.dir === 'asc' ? 'desc' : (prev.key === key ? 'asc' : (key === 'stock' || key === 'mrp' ? 'desc' : 'asc'))
    }));
  };

  const getExportTableData = () => {
    if (viewMode === 'barcodes') {
      const headers = ['Barcode / SKU', 'Article No', 'Item', 'Fit', 'Color', 'Size', 'Fabric / Pattern', 'MRP', ...(storeScope === 'both' ? ['Store'] : []), 'Qty'];
      const rows = sortedBarcodeRows.map((r) => [
        r.sku,
        r.articleNo,
        r.itemName,
        r.fit || '-',
        r.color,
        r.size,
        [r.fabric, r.pattern].filter(Boolean).join(' / ') || '-',
        r.mrp,
        ...(storeScope === 'both' ? [r.storeName] : []),
        r.stock
      ]);
      return { headers, rows };
    }
    const sizeHeaders = matrixSizeCols.map((c) => c.size);
    const headers = [
      'Article No',
      'Item / Category',
      'Fit',
      'Color',
      'Fabric / Pattern',
      'MRP',
      ...sizeHeaders,
      ...(storeScope === 'both' ? ['Nigdhu', 'Pundri'] : []),
      'Total'
    ];
    const rows = sortedMatrixArticles.map((art) => {
      const sizeMap = new Map(art.sizes.map((s) => [s.size, s.stock]));
      return [
        art.articleNo,
        art.itemName,
        art.fit || '-',
        (art.colors || []).join(', '),
        [art.fabric, art.pattern].filter(Boolean).join(' / ') || '-',
        art.mrp,
        ...sizeHeaders.map((sz) => sizeMap.get(sz) || 0),
        ...(storeScope === 'both'
          ? [art.storeBreakdown?.STORE_NIGDHU_002?.totalStock || 0, art.storeBreakdown?.DEMO_STORE_001?.totalStock || 0]
          : []),
        art.totalStock
      ];
    });
    return { headers, rows };
  };

  const handleExportCsv = () => {
    const { headers, rows } = getExportTableData();
    const csv = serializeDelimitedTable(headers, rows, ',');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cobb-stock-${viewMode}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCopyTable = async () => {
    const { headers, rows } = getExportTableData();
    const tsv = serializeDelimitedTable(headers, rows, '\t');
    try {
      await navigator.clipboard.writeText(tsv);
      setCopiedTable(true);
      setTimeout(() => setCopiedTable(false), 1800);
    } catch (_) {}
  };

  const hasFitData = useMemo(() => activeItems.some((it) => Boolean(it.fit)), [activeItems]);

  const handleDropdownChange = (key, value) => {
    const next = { ...dropdownFilters, [key]: value };
    setDropdownFilters(next);
    const builtQuery = buildQueryFromDropdownFilters(next);
    setQueryInput(builtQuery);
    setSubmittedQuery(builtQuery);
    setAiStatus({ active: false, loading: false, hint: '', error: '', rows: null });
    setSelectedSizeFilter('');
    setVisibleCount(PAGE_SIZE);
  };

  const handleClearDropdowns = () => {
    setDropdownFilters(EMPTY_DROPDOWN_FILTERS);
    setQueryInput('');
    setSubmittedQuery('');
    setAiStatus({ active: false, loading: false, hint: '', error: '', rows: null });
    setSelectedSizeFilter('');
    setVisibleCount(PAGE_SIZE);
  };

  const handleSubmitQuery = (e) => {
    if (e) e.preventDefault();
    const q = queryInput.trim();
    setDropdownFilters(EMPTY_DROPDOWN_FILTERS);
    setAiStatus({ active: false, loading: false, hint: '', error: '', rows: null });
    setSelectedSizeFilter('');
    setVisibleCount(PAGE_SIZE);
    setSubmittedQuery(q);
  };

  const handleAskGemini = async () => {
    const q = queryInput.trim();
    if (!q || isHostedWeb) return;
    setAiStatus({ active: false, loading: true, hint: '', error: '', rows: null });
    try {
      const res = await axios.post(`${API_BASE}/api/inventory/explore-query`, { query: q }, { timeout: 18000 });
      if (res.data?.success && Array.isArray(res.data.rows)) {
        setAiStatus({
          active: true,
          loading: false,
          hint: res.data.summaryHint || 'Live Gemini SQL Query',
          error: '',
          rows: res.data.rows
        });
        setSelectedSizeFilter('');
        setVisibleCount(PAGE_SIZE);
      } else {
        setAiStatus({
          active: false,
          loading: false,
          hint: '',
          error: res.data?.message || res.data?.error || 'Gemini fallback unavailable; showing local match.',
          rows: null
        });
      }
    } catch (err) {
      setAiStatus({
        active: false,
        loading: false,
        hint: '',
        error: err.message || 'Could not reach Gemini AI endpoint.',
        rows: null
      });
    }
  };

  const toggleExpandArticle = (artKey) => {
    setExpandedArticles((prev) => {
      const next = new Set(prev);
      if (next.has(artKey)) next.delete(artKey);
      else next.add(artKey);
      return next;
    });
  };

  const handleCopyBarcode = async (sku) => {
    if (!sku) return;
    try {
      await navigator.clipboard.writeText(sku);
      setCopiedSku(sku);
      setTimeout(() => setCopiedSku(''), 1500);
    } catch (_) {}
  };

  const activeFilterPills = useMemo(() => {
    const f = activeResult.filters;
    const pills = [];
    if (f.fits.length) pills.push({ label: 'Fit', value: f.fits.join(', ') });
    if (f.categories.length) pills.push({ label: 'Category', value: f.categories.join(', ') });
    if (f.sizes.length) pills.push({ label: 'Size', value: f.sizes.join(', ') });
    if (f.colors.length) pills.push({ label: 'Color', value: f.colors.join(', ') });
    if (f.fabricsPatterns.length) pills.push({ label: 'Fabric/Pattern', value: f.fabricsPatterns.join(', ') });
    if (f.minMrp !== null) pills.push({ label: 'Min MRP', value: `₹${f.minMrp}` });
    if (f.maxMrp !== null) pills.push({ label: 'Max MRP', value: `₹${f.maxMrp}` });
    if (f.stockMode !== 'in_stock') pills.push({ label: 'Filter', value: f.stockMode.replace('_', ' ') });
    if (f.articleOrBarcode) pills.push({ label: 'Code', value: f.articleOrBarcode });
    if (f.extraKeywords.length) pills.push({ label: 'Keywords', value: f.extraKeywords.join(', ') });
    return pills;
  }, [activeResult.filters]);

  const cardSurface = darkMode
    ? 'bg-[#0f1523] border-white/10 text-white'
    : 'bg-white border-slate-200 text-slate-900 shadow-xs';

  return (
    <div className="space-y-4 sm:space-y-5 max-w-[1440px] mx-auto pb-20 lg:pb-8 animate-in fade-in duration-300">
      {/* Header & Store Scope Toggle */}
      <div className={`p-4 sm:p-5 rounded-3xl border ${cardSurface}`}>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-tr from-teal-500 to-emerald-500 text-white flex items-center justify-center shadow-lg shadow-teal-500/25 shrink-0">
              <Search className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h1 className="text-lg sm:text-xl font-black tracking-tight flex items-center gap-2">
                <span>Stock Explorer</span>
                <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-teal-500/15 text-teal-400 border border-teal-500/30">
                  Query Runner
                </span>
              </h1>
              <p className={`text-xs ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                Ask plain-English questions about fits, sizes, colors, MRP, or barcodes — works live &amp; on Phone Link
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <div
              role="group"
              aria-label="Store query scope"
              className={`inline-flex p-1 rounded-xl border ${darkMode ? 'bg-slate-900/90 border-white/10' : 'bg-slate-100 border-slate-200'}`}
            >
              <button
                type="button"
                aria-pressed={storeScope === 'active'}
                onClick={() => setStoreScope('active')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                  storeScope === 'active'
                    ? 'bg-teal-600 text-white shadow-sm'
                    : (darkMode ? 'text-slate-300 hover:text-white' : 'text-slate-600 hover:text-slate-900')
                }`}
              >
                <Store className="w-3.5 h-3.5" />
                <span>{STORE_LABELS[activeStoreId] || 'Active Store'}</span>
              </button>
              <button
                type="button"
                aria-pressed={storeScope === 'both'}
                onClick={() => setStoreScope('both')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                  storeScope === 'both'
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : (darkMode ? 'text-slate-300 hover:text-white' : 'text-slate-600 hover:text-slate-900')
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                <span>Both Stores</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => loadCatalogs(true)}
              disabled={loading}
              className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer ${
                darkMode
                  ? 'bg-slate-900 border-white/10 text-slate-300 hover:text-white'
                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
              title="Refresh stock catalog"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Sync</span>
            </button>
          </div>
        </div>

        {/* Query Runner Form */}
        <form onSubmit={handleSubmitQuery} className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-teal-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              aria-label="Ask a stock question"
              value={queryInput}
              onChange={(e) => setQueryInput(e.target.value)}
              placeholder='e.g. "how much straight fit jeans do we have" or "navy shirts L under 3000"'
              className={`w-full pl-10 pr-4 py-3 rounded-2xl border text-sm font-semibold outline-none transition-all ${
                darkMode
                  ? 'bg-[#070b14] border-white/15 text-white placeholder-slate-500 focus:border-teal-400'
                  : 'bg-slate-50 border-slate-300 text-slate-900 placeholder-slate-400 focus:border-teal-600'
              }`}
            />
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="submit"
              className="px-5 py-3 rounded-2xl bg-gradient-to-r from-teal-600 to-emerald-600 hover:from-teal-500 hover:to-emerald-500 text-white font-black text-xs sm:text-sm shadow-lg shadow-teal-600/25 flex items-center gap-1.5 cursor-pointer transition-all"
            >
              <Search className="w-4 h-4" />
              <span>Run Query</span>
            </button>

            {!isHostedWeb && (
              <button
                type="button"
                onClick={handleAskGemini}
                disabled={aiStatus.loading || !queryInput.trim()}
                className={`px-4 py-3 rounded-2xl border font-bold text-xs flex items-center gap-1.5 cursor-pointer transition-all disabled:opacity-50 ${
                  darkMode
                    ? 'bg-purple-500/15 border-purple-500/35 text-purple-300 hover:bg-purple-500/25'
                    : 'bg-purple-50 border-purple-200 text-purple-700 hover:bg-purple-100'
                }`}
                title="Use Gemini AI SQL generator on POS PC for complex questions"
              >
                <Sparkles className={`w-4 h-4 ${aiStatus.loading ? 'animate-spin' : ''}`} />
                <span>{aiStatus.loading ? 'Thinking...' : 'Ask AI'}</span>
              </button>
            )}
          </div>
        </form>

        {/* 6 Searchable Cascading Dropdown Filters */}
        <div className="mt-3 pt-3 border-t border-white/10">
          <div className="flex items-center justify-between gap-2 mb-2">
            <span className={`text-[10.5px] font-black uppercase tracking-wider flex items-center gap-1.5 ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>
              <Filter className="w-3 h-3 text-teal-400" />
              <span>Filter by Dropdown (auto-updates query bar)</span>
            </span>
            {hasActiveDropdowns && (
              <button
                type="button"
                onClick={handleClearDropdowns}
                className="text-[11px] font-bold text-rose-400 hover:text-rose-300 flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Clear Filters</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
            <SearchableFilterDropdown
              label="Category"
              value={dropdownFilters.category}
              options={dropdownFacets.categories}
              onChange={(val) => handleDropdownChange('category', val)}
              placeholder="All Categories"
              darkMode={darkMode}
            />
            <SearchableFilterDropdown
              label="Fit / Cut"
              value={dropdownFilters.fit}
              options={dropdownFacets.fits}
              onChange={(val) => handleDropdownChange('fit', val)}
              placeholder="All Fits"
              darkMode={darkMode}
            />
            <SearchableFilterDropdown
              label="Size"
              value={dropdownFilters.size}
              options={dropdownFacets.sizes}
              onChange={(val) => handleDropdownChange('size', val)}
              placeholder="All Sizes"
              darkMode={darkMode}
            />
            <SearchableFilterDropdown
              label="Color"
              value={dropdownFilters.color}
              options={dropdownFacets.colors}
              onChange={(val) => handleDropdownChange('color', val)}
              placeholder="All Colors"
              darkMode={darkMode}
            />
            <SearchableFilterDropdown
              label="Fabric / Pattern"
              value={dropdownFilters.fabricPattern}
              options={dropdownFacets.fabricPatterns}
              onChange={(val) => handleDropdownChange('fabricPattern', val)}
              placeholder="All Fabrics"
              darkMode={darkMode}
            />
            <SearchableFilterDropdown
              label="MRP / Stock"
              value={dropdownFilters.mrpStock}
              options={dropdownFacets.mrpStock}
              onChange={(val) => handleDropdownChange('mrpStock', val)}
              placeholder="Any MRP / Stock"
              darkMode={darkMode}
            />
          </div>
        </div>

        {/* Example Query Chips */}
        <div className="flex flex-wrap gap-1.5 mt-3">
          {QUICK_EXAMPLES.map((ex) => (
            <button
              key={ex}
              type="button"
              onClick={() => {
                setDropdownFilters(EMPTY_DROPDOWN_FILTERS);
                setQueryInput(ex);
                setSubmittedQuery(ex);
                setAiStatus({ active: false, loading: false, hint: '', error: '', rows: null });
                setSelectedSizeFilter('');
                setVisibleCount(PAGE_SIZE);
              }}
              className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-colors cursor-pointer ${
                submittedQuery === ex && !aiStatus.active
                  ? 'bg-teal-500/20 border-teal-400/50 text-teal-300'
                  : (darkMode
                    ? 'bg-white/[0.04] border-white/10 text-slate-300 hover:bg-white/[0.08]'
                    : 'bg-slate-100 border-slate-200 text-slate-700 hover:bg-slate-200')
              }`}
            >
              {ex}
            </button>
          ))}
        </div>

        {loadError && (
          <div className="mt-3 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs font-semibold flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{loadError}</span>
          </div>
        )}

        {!hasFitData && !loading && activeItems.length > 0 && (
          <div className="mt-3 p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-400 text-[11px] font-semibold">
            Note: Fit attributes (e.g. Straight Fit / Slim Fit) populate automatically after the next POS cloud sync cycle.
          </div>
        )}

        {aiStatus.error && (
          <div className="mt-3 p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs font-semibold">
            {aiStatus.error}
          </div>
        )}
      </div>

      {/* Answer Summary Card */}
      <div className={`p-4 sm:p-5 rounded-3xl border ${cardSurface}`}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className={`text-[11px] font-black uppercase tracking-wider mb-1 ${darkMode ? 'text-teal-400' : 'text-teal-700'}`}>
              {aiStatus.active ? `✨ Gemini AI SQL Answer — ${aiStatus.hint}` : 'Live Stock Answer'}
            </div>
            <div className="flex items-baseline gap-2.5 flex-wrap">
              <span className="text-3xl sm:text-4xl font-black text-emerald-400 font-mono">
                {totalCombinedPieces.toLocaleString('en-IN')} pcs
              </span>
              <span className={`text-sm font-bold ${darkMode ? 'text-slate-300' : 'text-slate-600'}`}>
                across <strong className={darkMode ? 'text-white' : 'text-slate-900'}>{displayArticles.length}</strong> articles
                {submittedQuery ? ` matching "${submittedQuery}"` : ''}
              </span>
            </div>

            {activeFilterPills.length > 0 && !aiStatus.active && (
              <div className="flex flex-wrap items-center gap-1.5 mt-2.5">
                <span className={`text-[10px] font-bold uppercase flex items-center gap-1 ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                  <Filter className="w-3 h-3" /> Parsed:
                </span>
                {activeFilterPills.map((p) => (
                  <span
                    key={`${p.label}:${p.value}`}
                    className={`px-2 py-0.5 rounded-md text-[11px] font-bold border ${
                      darkMode ? 'bg-slate-800/80 border-white/10 text-slate-200' : 'bg-slate-100 border-slate-200 text-slate-700'
                    }`}
                  >
                    {p.label}: <span className="text-teal-400">{p.value}</span>
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Side-by-Side Store Comparison Tiles */}
          {storeScope === 'both' && otherResult ? (
            <div className="flex flex-wrap gap-2.5">
              <div className={`px-3.5 py-2 rounded-2xl border ${darkMode ? 'bg-slate-900/80 border-white/10' : 'bg-slate-50 border-slate-200'}`}>
                <div className="text-[10px] font-black uppercase text-slate-400">{STORE_LABELS[activeStoreId]}</div>
                <div className="text-lg font-black font-mono text-emerald-400">{activeResult.totalPieces} pcs</div>
                <div className="text-[10px] text-slate-400">{activeResult.articleCount} articles</div>
              </div>
              <div className={`px-3.5 py-2 rounded-2xl border ${darkMode ? 'bg-slate-900/80 border-white/10' : 'bg-slate-50 border-slate-200'}`}>
                <div className="text-[10px] font-black uppercase text-slate-400">{STORE_LABELS[otherStoreId]}</div>
                <div className="text-lg font-black font-mono text-sky-400">{otherResult.totalPieces} pcs</div>
                <div className="text-[10px] text-slate-400">{otherResult.articleCount} articles</div>
              </div>
            </div>
          ) : (
            <div className={`px-3.5 py-2 rounded-2xl border ${darkMode ? 'bg-slate-900/80 border-white/10' : 'bg-slate-50 border-slate-200'}`}>
              <div className="text-[10px] font-black uppercase text-slate-400">Stock MRP Value</div>
              <div className="text-lg font-black font-mono text-amber-400">
                ₹{activeResult.totalValueMrp.toLocaleString('en-IN')}
              </div>
              <div className="text-[10px] text-slate-400">{activeItems.length.toLocaleString('en-IN')} total active SKUs</div>
            </div>
          )}
        </div>

        {/* Size-by-Size Breakdown Chips */}
        {combinedSizeBreakdown.length > 0 && (
          <div className="mt-4 pt-3.5 border-t border-white/10">
            <div className="flex items-center justify-between mb-2">
              <span className={`text-[11px] font-black uppercase tracking-wider ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                Size Breakdown (click a size to filter articles)
              </span>
              {selectedSizeFilter && (
                <button
                  type="button"
                  onClick={() => setSelectedSizeFilter('')}
                  className="text-[11px] font-bold text-teal-400 hover:underline cursor-pointer"
                >
                  Clear size filter ({selectedSizeFilter})
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {combinedSizeBreakdown.map((sz) => {
                const isSelected = selectedSizeFilter === sz.size;
                return (
                  <button
                    key={sz.size}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => setSelectedSizeFilter(isSelected ? '' : sz.size)}
                    className={`px-2.5 py-1 rounded-xl border text-xs font-mono font-bold transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-teal-600 border-teal-400 text-white shadow-sm'
                        : (darkMode
                          ? 'bg-slate-900 border-white/10 text-slate-200 hover:border-teal-400/50'
                          : 'bg-slate-50 border-slate-200 text-slate-800 hover:border-teal-500')
                    }`}
                  >
                    <span>{sz.size}</span>
                    <span className={`ml-1.5 ${isSelected ? 'text-teal-100' : 'text-emerald-400'}`}>
                      {sz.stock}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Results View Bar & Content */}
      {displayArticles.length === 0 ? (
        <div className={`p-10 rounded-3xl border border-dashed text-center ${cardSurface}`}>
          <Package className="w-10 h-10 text-slate-500 mx-auto mb-2" />
          <div className="text-sm font-black">No matching stock found</div>
          <p className={`text-xs mt-1 ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>
            Try broadening your keywords, removing a size/price constraint, or switching to Both Stores.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {/* View Mode Switcher + Export Controls */}
          <div className={`p-3 rounded-2xl border flex flex-wrap items-center justify-between gap-2.5 ${cardSurface}`}>
            <div role="group" aria-label="Results display format" className={`inline-flex p-1 rounded-xl border ${darkMode ? 'bg-slate-900/90 border-white/10' : 'bg-slate-100 border-slate-200'}`}>
              <button
                type="button"
                aria-pressed={viewMode === 'matrix'}
                onClick={() => { setViewMode('matrix'); setVisibleCount(PAGE_SIZE); }}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-all ${
                  viewMode === 'matrix'
                    ? 'bg-teal-600 text-white shadow-sm'
                    : (darkMode ? 'text-slate-300 hover:text-white' : 'text-slate-600 hover:text-slate-900')
                }`}
              >
                <Table2 className="w-3.5 h-3.5" />
                <span>Size-Matrix Table</span>
              </button>
              <button
                type="button"
                aria-pressed={viewMode === 'barcodes'}
                onClick={() => { setViewMode('barcodes'); setVisibleCount(PAGE_SIZE); }}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-all ${
                  viewMode === 'barcodes'
                    ? 'bg-teal-600 text-white shadow-sm'
                    : (darkMode ? 'text-slate-300 hover:text-white' : 'text-slate-600 hover:text-slate-900')
                }`}
              >
                <Barcode className="w-3.5 h-3.5" />
                <span>Barcode Rows ({flatBarcodeRows.length})</span>
              </button>
              <button
                type="button"
                aria-pressed={viewMode === 'cards'}
                onClick={() => { setViewMode('cards'); setVisibleCount(PAGE_SIZE); }}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-all ${
                  viewMode === 'cards'
                    ? 'bg-teal-600 text-white shadow-sm'
                    : (darkMode ? 'text-slate-300 hover:text-white' : 'text-slate-600 hover:text-slate-900')
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span>Cards</span>
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopyTable}
                className={`px-3 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
                  darkMode
                    ? 'bg-slate-900 border-white/10 text-slate-200 hover:bg-slate-800'
                    : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                }`}
              >
                {copiedTable ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5 text-teal-400" />}
                <span>{copiedTable ? 'Copied!' : 'Copy Table'}</span>
              </button>
              <button
                type="button"
                onClick={handleExportCsv}
                className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-sm transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export CSV</span>
              </button>
            </div>
          </div>

          {/* 1. SIZE-MATRIX TABLE VIEW (Default) */}
          {viewMode === 'matrix' && (
            <div className={`rounded-3xl border overflow-hidden ${cardSurface}`}>
              <div
                tabIndex={0}
                role="region"
                aria-labelledby="stock-matrix-caption"
                className="overflow-x-auto max-h-[68vh] overflow-y-auto"
              >
                <table className="w-full text-left border-separate border-spacing-0 text-xs min-w-[780px]">
                  <caption id="stock-matrix-caption" className="sr-only">
                    Stock Explorer Size-Matrix Table
                  </caption>
                  <thead className={`sticky top-0 z-20 ${darkMode ? 'bg-[#0a101d] text-slate-300' : 'bg-slate-100 text-slate-700'}`}>
                    <tr>
                      {[
                        { key: 'articleNo', label: 'Article No', sticky: true },
                        { key: 'itemName', label: 'Item' },
                        { key: 'fit', label: 'Fit' },
                        { key: 'colors', label: 'Color' },
                        { key: 'fabric', label: 'Fabric / Pattern' },
                        { key: 'mrp', label: 'MRP', numeric: true }
                      ].map((col) => {
                        const isSorted = matrixSort.key === col.key;
                        return (
                          <th
                            key={col.key}
                            scope="col"
                            {...(isSorted ? { 'aria-sort': matrixSort.dir === 'asc' ? 'ascending' : 'descending' } : {})}
                            className={`border-b ${darkMode ? 'border-white/10' : 'border-slate-200'} ${
                              col.sticky
                                ? `sticky left-0 z-30 ${darkMode ? 'bg-[#0a101d]' : 'bg-slate-100'}`
                                : ''
                            }`}
                          >
                            <button
                              type="button"
                              aria-description="Sortable"
                              onClick={() => toggleMatrixSort(col.key)}
                              className={`w-full px-3 py-2.5 font-black uppercase tracking-wider text-[10.5px] flex items-center gap-1 cursor-pointer hover:text-teal-400 ${
                                col.numeric ? 'justify-end' : 'justify-start'
                              }`}
                            >
                              <span>{col.label}</span>
                              {isSorted ? (
                                matrixSort.dir === 'asc' ? <ArrowUp className="w-3 h-3 text-teal-400 shrink-0" aria-hidden="true" /> : <ArrowDown className="w-3 h-3 text-teal-400 shrink-0" aria-hidden="true" />
                              ) : (
                                <ArrowUpDown className="w-3 h-3 opacity-35 shrink-0" aria-hidden="true" />
                              )}
                            </button>
                          </th>
                        );
                      })}

                      {matrixSizeCols.map((sc) => {
                        const sKey = `size:${sc.size}`;
                        const isSorted = matrixSort.key === sKey;
                        return (
                          <th
                            key={sKey}
                            scope="col"
                            {...(isSorted ? { 'aria-sort': matrixSort.dir === 'asc' ? 'ascending' : 'descending' } : {})}
                            className={`border-b text-center ${darkMode ? 'border-white/10' : 'border-slate-200'}`}
                          >
                            <button
                              type="button"
                              aria-description="Sortable"
                              onClick={() => toggleMatrixSort(sKey)}
                              className="w-full px-2 py-2.5 font-mono font-black text-[11px] flex items-center justify-center gap-0.5 cursor-pointer hover:text-teal-400"
                            >
                              <span>{sc.size}</span>
                              {isSorted && (matrixSort.dir === 'asc' ? <ArrowUp className="w-2.5 h-2.5 text-teal-400" aria-hidden="true" /> : <ArrowDown className="w-2.5 h-2.5 text-teal-400" aria-hidden="true" />)}
                            </button>
                          </th>
                        );
                      })}

                      {storeScope === 'both' && (
                        <>
                          {[
                            { key: 'nigdhu', label: 'Nigdhu' },
                            { key: 'pundri', label: 'Pundri' }
                          ].map((stCol) => {
                            const isSorted = matrixSort.key === stCol.key;
                            return (
                              <th
                                key={stCol.key}
                                scope="col"
                                {...(isSorted ? { 'aria-sort': matrixSort.dir === 'asc' ? 'ascending' : 'descending' } : {})}
                                className={`border-b ${darkMode ? 'border-white/10' : 'border-slate-200'}`}
                              >
                                <button
                                  type="button"
                                  aria-description="Sortable"
                                  onClick={() => toggleMatrixSort(stCol.key)}
                                  className="w-full px-2.5 py-2.5 font-black uppercase text-[10.5px] flex items-center justify-end gap-1 cursor-pointer hover:text-teal-400"
                                >
                                  <span>{stCol.label}</span>
                                  {isSorted ? (matrixSort.dir === 'asc' ? <ArrowUp className="w-3 h-3 text-teal-400" aria-hidden="true" /> : <ArrowDown className="w-3 h-3 text-teal-400" aria-hidden="true" />) : <ArrowUpDown className="w-3 h-3 opacity-35" aria-hidden="true" />}
                                </button>
                              </th>
                            );
                          })}
                        </>
                      )}

                      <th
                        scope="col"
                        {...(matrixSort.key === 'totalStock' ? { 'aria-sort': matrixSort.dir === 'asc' ? 'ascending' : 'descending' } : {})}
                        className={`border-b ${darkMode ? 'border-white/10' : 'border-slate-200'}`}
                      >
                        <button
                          type="button"
                          aria-description="Sortable"
                          onClick={() => toggleMatrixSort('totalStock')}
                          className="w-full px-3 py-2.5 font-black uppercase text-[10.5px] flex items-center justify-end gap-1 cursor-pointer hover:text-teal-400"
                        >
                          <span>Total</span>
                          {matrixSort.key === 'totalStock' ? (
                            matrixSort.dir === 'asc' ? <ArrowUp className="w-3 h-3 text-teal-400" aria-hidden="true" /> : <ArrowDown className="w-3 h-3 text-teal-400" aria-hidden="true" />
                          ) : (
                            <ArrowUpDown className="w-3 h-3 opacity-35" aria-hidden="true" />
                          )}
                        </button>
                      </th>
                      <th scope="col" className={`px-3 py-2.5 font-black uppercase text-[10.5px] text-center border-b ${darkMode ? 'border-white/10' : 'border-slate-200'}`}>
                        Barcodes
                      </th>
                    </tr>
                  </thead>

                  <tbody className={darkMode ? 'divide-y divide-white/5' : 'divide-y divide-slate-100'}>
                    {sortedMatrixArticles.slice(0, visibleCount).map((art) => {
                      const artKey = `${art.articleNo}:${art.itemName}`;
                      const isExpanded = expandedArticles.has(artKey);
                      const szMap = new Map(art.sizes.map((s) => [s.size, s.stock]));
                      const totalCols = 6 + matrixSizeCols.length + (storeScope === 'both' ? 2 : 0) + 2;

                      return (
                        <React.Fragment key={artKey}>
                          <tr className={darkMode ? 'hover:bg-white/[0.04]' : 'hover:bg-slate-50'}>
                            <th
                              scope="row"
                              className={`sticky left-0 z-10 px-3 py-2.5 font-mono font-black text-teal-400 whitespace-nowrap border-b ${
                                darkMode ? 'bg-[#0f1523] border-white/5' : 'bg-white border-slate-100'
                              }`}
                            >
                              {art.articleNo}
                            </th>
                            <td className={`px-3 py-2.5 font-semibold whitespace-nowrap border-b ${darkMode ? 'border-white/5 text-slate-200' : 'border-slate-100 text-slate-800'}`}>
                              {art.itemName}
                            </td>
                            <td className={`px-3 py-2.5 whitespace-nowrap border-b ${darkMode ? 'border-white/5' : 'border-slate-100'}`}>
                              {art.fit ? (
                                <span className="px-2 py-0.5 rounded-md text-[10px] font-black uppercase bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
                                  {art.fit}
                                </span>
                              ) : (
                                <span className="text-slate-500">-</span>
                              )}
                            </td>
                            <td className={`px-3 py-2.5 whitespace-nowrap border-b ${darkMode ? 'border-white/5 text-slate-300' : 'border-slate-100 text-slate-700'}`}>
                              {(art.colors || []).join(', ') || '-'}
                            </td>
                            <td className={`px-3 py-2.5 whitespace-nowrap border-b ${darkMode ? 'border-white/5 text-slate-400' : 'border-slate-100 text-slate-600'}`}>
                              {[art.fabric, art.pattern].filter(Boolean).join(' • ') || '-'}
                            </td>
                            <td className={`px-3 py-2.5 font-mono font-bold text-right whitespace-nowrap border-b ${darkMode ? 'border-white/5 text-slate-200' : 'border-slate-100 text-slate-800'}`}>
                              {art.mrp > 0 ? `₹${art.mrp.toLocaleString('en-IN')}` : '-'}
                            </td>

                            {matrixSizeCols.map((sc) => {
                              const qty = szMap.get(sc.size) || 0;
                              return (
                                <td
                                  key={sc.size}
                                  className={`px-2 py-2.5 font-mono text-center border-b ${darkMode ? 'border-white/5' : 'border-slate-100'} ${
                                    qty > 0 ? 'font-black text-emerald-400' : 'text-slate-600'
                                  }`}
                                >
                                  {qty > 0 ? qty : '·'}
                                </td>
                              );
                            })}

                            {storeScope === 'both' && (
                              <>
                                <td className={`px-2.5 py-2.5 font-mono font-bold text-right border-b ${darkMode ? 'border-white/5 text-emerald-300' : 'border-slate-100 text-emerald-700'}`}>
                                  {art.storeBreakdown?.STORE_NIGDHU_002?.totalStock || 0}
                                </td>
                                <td className={`px-2.5 py-2.5 font-mono font-bold text-right border-b ${darkMode ? 'border-white/5 text-sky-300' : 'border-slate-100 text-sky-700'}`}>
                                  {art.storeBreakdown?.DEMO_STORE_001?.totalStock || 0}
                                </td>
                              </>
                            )}

                            <td className={`px-3 py-2.5 font-mono font-black text-right text-emerald-400 whitespace-nowrap border-b ${darkMode ? 'border-white/5' : 'border-slate-100'}`}>
                              {art.totalStock}
                            </td>
                            <td className={`px-3 py-2.5 text-center whitespace-nowrap border-b ${darkMode ? 'border-white/5' : 'border-slate-100'}`}>
                              <button
                                type="button"
                                aria-expanded={isExpanded}
                                onClick={() => toggleExpandArticle(artKey)}
                                className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                                  isExpanded
                                    ? 'bg-teal-600 border-teal-400 text-white'
                                    : (darkMode ? 'bg-slate-900 border-white/15 text-teal-300 hover:bg-slate-800' : 'bg-slate-100 border-slate-300 text-slate-800 hover:bg-slate-200')
                                }`}
                              >
                                <Barcode className="w-3 h-3" />
                                <span>{art.barcodes.length}</span>
                                {isExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                              </button>
                            </td>
                          </tr>

                          {isExpanded && (
                            <tr className={darkMode ? 'bg-[#070b14]' : 'bg-slate-50'}>
                              <td colSpan={totalCols} className="p-3 border-b border-white/10">
                                <div className="overflow-x-auto rounded-xl border border-white/10">
                                  <table className="w-full text-left text-[11px]">
                                    <thead>
                                      <tr className={darkMode ? 'bg-slate-900/90 text-slate-400' : 'bg-slate-100 text-slate-600'}>
                                        <th className="py-1.5 px-2.5 font-bold">Barcode / SKU</th>
                                        <th className="py-1.5 px-2 font-bold">Size</th>
                                        <th className="py-1.5 px-2 font-bold">Color</th>
                                        {storeScope === 'both' && <th className="py-1.5 px-2 font-bold">Store</th>}
                                        <th className="py-1.5 px-2 font-bold text-right">Qty</th>
                                        <th className="py-1.5 px-2 font-bold text-right">Copy</th>
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-white/5">
                                      {art.barcodes.map((bc, bIdx) => (
                                        <tr key={`${bc.sku}-${bc.storeId || ''}-${bIdx}`}>
                                          <td className="py-1.5 px-2.5 font-mono font-bold text-teal-400">{bc.sku || '-'}</td>
                                          <td className="py-1.5 px-2 font-mono">{bc.size}</td>
                                          <td className="py-1.5 px-2">{bc.color}</td>
                                          {storeScope === 'both' && (
                                            <td className="py-1.5 px-2">{bc.storeName || STORE_LABELS[activeStoreId]}</td>
                                          )}
                                          <td className="py-1.5 px-2 font-mono font-bold text-right text-emerald-400">{bc.stock}</td>
                                          <td className="py-1.5 px-2 text-right">
                                            <button
                                              type="button"
                                              onClick={() => handleCopyBarcode(bc.sku)}
                                              className="p-1 rounded hover:bg-white/10 cursor-pointer"
                                              title="Copy barcode"
                                              aria-label={`Copy barcode ${bc.sku}`}
                                            >
                                              {copiedSku === bc.sku ? (
                                                <Check className="w-3.5 h-3.5 text-emerald-400" />
                                              ) : (
                                                <Copy className="w-3.5 h-3.5 text-slate-400" />
                                              )}
                                            </button>
                                          </td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </tbody>

                  <tfoot className={`sticky bottom-0 z-20 ${darkMode ? 'bg-[#0a101d] text-white' : 'bg-slate-100 text-slate-900'}`}>
                    <tr>
                      <th scope="row" colSpan={6} className={`px-3 py-2.5 font-black uppercase text-[11px] border-t ${darkMode ? 'border-white/15' : 'border-slate-300'}`}>
                        Totals ({sortedMatrixArticles.length} articles)
                      </th>
                      {matrixSizeCols.map((sc) => (
                        <td key={sc.size} className={`px-2 py-2.5 font-mono font-black text-center text-emerald-400 border-t ${darkMode ? 'border-white/15' : 'border-slate-300'}`}>
                          {sc.total}
                        </td>
                      ))}
                      {storeScope === 'both' && (
                        <>
                          <td className={`px-2.5 py-2.5 font-mono font-black text-right text-emerald-300 border-t ${darkMode ? 'border-white/15' : 'border-slate-300'}`}>
                            {sortedMatrixArticles.reduce((s, a) => s + (a.storeBreakdown?.STORE_NIGDHU_002?.totalStock || 0), 0)}
                          </td>
                          <td className={`px-2.5 py-2.5 font-mono font-black text-right text-sky-300 border-t ${darkMode ? 'border-white/15' : 'border-slate-300'}`}>
                            {sortedMatrixArticles.reduce((s, a) => s + (a.storeBreakdown?.DEMO_STORE_001?.totalStock || 0), 0)}
                          </td>
                        </>
                      )}
                      <td className={`px-3 py-2.5 font-mono font-black text-right text-emerald-400 border-t ${darkMode ? 'border-white/15' : 'border-slate-300'}`}>
                        {sortedMatrixArticles.reduce((s, a) => s + a.totalStock, 0)}
                      </td>
                      <td className={`px-3 py-2.5 border-t ${darkMode ? 'border-white/15' : 'border-slate-300'}`} />
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          )}

          {/* 2. FLAT BARCODE / SKU ROWS TABLE VIEW */}
          {viewMode === 'barcodes' && (
            <div className={`rounded-3xl border overflow-hidden ${cardSurface}`}>
              <div
                tabIndex={0}
                role="region"
                aria-labelledby="stock-barcode-caption"
                className="overflow-x-auto max-h-[68vh] overflow-y-auto"
              >
                <table className="w-full text-left border-separate border-spacing-0 text-xs min-w-[760px]">
                  <caption id="stock-barcode-caption" className="sr-only">
                    Stock Explorer Individual Barcode Rows Table
                  </caption>
                  <thead className={`sticky top-0 z-20 ${darkMode ? 'bg-[#0a101d] text-slate-300' : 'bg-slate-100 text-slate-700'}`}>
                    <tr>
                      {[
                        { key: 'sku', label: 'Barcode / SKU', sticky: true },
                        { key: 'articleNo', label: 'Article No' },
                        { key: 'itemName', label: 'Item' },
                        { key: 'fit', label: 'Fit' },
                        { key: 'color', label: 'Color' },
                        { key: 'size', label: 'Size' },
                        { key: 'fabric', label: 'Fabric / Pattern' },
                        { key: 'mrp', label: 'MRP', numeric: true },
                        ...(storeScope === 'both' ? [{ key: 'storeName', label: 'Store' }] : []),
                        { key: 'stock', label: 'Qty', numeric: true }
                      ].map((col) => {
                        const isSorted = barcodeSort.key === col.key;
                        return (
                          <th
                            key={col.key}
                            scope="col"
                            {...(isSorted ? { 'aria-sort': barcodeSort.dir === 'asc' ? 'ascending' : 'descending' } : {})}
                            className={`border-b ${darkMode ? 'border-white/10' : 'border-slate-200'} ${
                              col.sticky ? `sticky left-0 z-30 ${darkMode ? 'bg-[#0a101d]' : 'bg-slate-100'}` : ''
                            }`}
                          >
                            <button
                              type="button"
                              aria-description="Sortable"
                              onClick={() => toggleBarcodeSort(col.key)}
                              className={`w-full px-3 py-2.5 font-black uppercase tracking-wider text-[10.5px] flex items-center gap-1 cursor-pointer hover:text-teal-400 ${
                                col.numeric ? 'justify-end' : 'justify-start'
                              }`}
                            >
                              <span>{col.label}</span>
                              {isSorted ? (
                                barcodeSort.dir === 'asc' ? <ArrowUp className="w-3 h-3 text-teal-400 shrink-0" aria-hidden="true" /> : <ArrowDown className="w-3 h-3 text-teal-400 shrink-0" aria-hidden="true" />
                              ) : (
                                <ArrowUpDown className="w-3 h-3 opacity-35 shrink-0" aria-hidden="true" />
                              )}
                            </button>
                          </th>
                        );
                      })}
                      <th scope="col" className={`px-3 py-2.5 font-black uppercase text-[10.5px] text-right border-b ${darkMode ? 'border-white/10' : 'border-slate-200'}`}>
                        Copy
                      </th>
                    </tr>
                  </thead>
                  <tbody className={darkMode ? 'divide-y divide-white/5' : 'divide-y divide-slate-100'}>
                    {sortedBarcodeRows.slice(0, visibleCount).map((row, idx) => (
                      <tr key={`${row.sku}-${row.storeId}-${idx}`} className={darkMode ? 'hover:bg-white/[0.04]' : 'hover:bg-slate-50'}>
                        <th
                          scope="row"
                          className={`sticky left-0 z-10 px-3 py-2 font-mono font-black text-teal-400 whitespace-nowrap border-b ${
                            darkMode ? 'bg-[#0f1523] border-white/5' : 'bg-white border-slate-100'
                          }`}
                        >
                          {row.sku}
                        </th>
                        <td className={`px-3 py-2 font-mono font-bold whitespace-nowrap border-b ${darkMode ? 'border-white/5 text-slate-200' : 'border-slate-100 text-slate-800'}`}>
                          {row.articleNo}
                        </td>
                        <td className={`px-3 py-2 font-semibold whitespace-nowrap border-b ${darkMode ? 'border-white/5 text-slate-200' : 'border-slate-100 text-slate-800'}`}>
                          {row.itemName}
                        </td>
                        <td className={`px-3 py-2 whitespace-nowrap border-b ${darkMode ? 'border-white/5' : 'border-slate-100'}`}>
                          {row.fit ? (
                            <span className="px-2 py-0.5 rounded-md text-[10px] font-black uppercase bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
                              {row.fit}
                            </span>
                          ) : '-'}
                        </td>
                        <td className={`px-3 py-2 whitespace-nowrap border-b ${darkMode ? 'border-white/5 text-slate-300' : 'border-slate-100 text-slate-700'}`}>
                          {row.color}
                        </td>
                        <td className={`px-3 py-2 font-mono font-bold whitespace-nowrap border-b ${darkMode ? 'border-white/5 text-slate-200' : 'border-slate-100 text-slate-800'}`}>
                          {row.size}
                        </td>
                        <td className={`px-3 py-2 whitespace-nowrap border-b ${darkMode ? 'border-white/5 text-slate-400' : 'border-slate-100 text-slate-600'}`}>
                          {[row.fabric, row.pattern].filter(Boolean).join(' • ') || '-'}
                        </td>
                        <td className={`px-3 py-2 font-mono font-bold text-right whitespace-nowrap border-b ${darkMode ? 'border-white/5 text-slate-200' : 'border-slate-100 text-slate-800'}`}>
                          {row.mrp > 0 ? `₹${row.mrp.toLocaleString('en-IN')}` : '-'}
                        </td>
                        {storeScope === 'both' && (
                          <td className={`px-3 py-2 whitespace-nowrap font-bold border-b ${darkMode ? 'border-white/5 text-sky-300' : 'border-slate-100 text-sky-700'}`}>
                            {row.storeName}
                          </td>
                        )}
                        <td className={`px-3 py-2 font-mono font-black text-right text-emerald-400 whitespace-nowrap border-b ${darkMode ? 'border-white/5' : 'border-slate-100'}`}>
                          {row.stock}
                        </td>
                        <td className={`px-3 py-2 text-right border-b ${darkMode ? 'border-white/5' : 'border-slate-100'}`}>
                          <button
                            type="button"
                            onClick={() => handleCopyBarcode(row.sku)}
                            className="p-1 rounded hover:bg-white/10 cursor-pointer"
                            title="Copy barcode"
                            aria-label={`Copy barcode ${row.sku}`}
                          >
                            {copiedSku === row.sku ? (
                              <Check className="w-3.5 h-3.5 text-emerald-400" />
                            ) : (
                              <Copy className="w-3.5 h-3.5 text-slate-400" />
                            )}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 3. CARDS VIEW */}
          {viewMode === 'cards' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {displayArticles.slice(0, visibleCount).map((art) => {
                const artKey = `${art.articleNo}:${art.itemName}`;
                const isExpanded = expandedArticles.has(artKey);

                return (
                  <div key={artKey} className={`p-4 rounded-2xl border flex flex-col gap-3 ${cardSurface}`}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono font-black text-sm text-teal-400">{art.articleNo}</span>
                          {art.fit && (
                            <span className="px-2 py-0.5 rounded-md text-[10px] font-black uppercase bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
                              {art.fit}
                            </span>
                          )}
                          {art.fabric && (
                            <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${darkMode ? 'bg-white/[0.04] border-white/10 text-slate-300' : 'bg-slate-100 border-slate-200 text-slate-700'}`}>
                              {art.fabric}
                            </span>
                          )}
                          {art.pattern && (
                            <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${darkMode ? 'bg-white/[0.04] border-white/10 text-slate-300' : 'bg-slate-100 border-slate-200 text-slate-700'}`}>
                              {art.pattern}
                            </span>
                          )}
                        </div>
                        <div className={`text-xs font-bold mt-1 truncate ${darkMode ? 'text-slate-200' : 'text-slate-800'}`}>
                          {art.itemName} {art.colors?.length ? `• ${art.colors.join(', ')}` : ''}
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <div className="text-base font-black font-mono text-emerald-400">{art.totalStock} pcs</div>
                        {art.mrp > 0 && (
                          <div className={`text-[11px] font-mono font-bold ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                            MRP ₹{art.mrp.toLocaleString('en-IN')}
                          </div>
                        )}
                      </div>
                    </div>

                    {storeScope === 'both' && (
                      <div className="flex flex-wrap gap-1.5 text-[11px] font-bold">
                        <span className={`px-2 py-0.5 rounded-md border ${darkMode ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300' : 'bg-emerald-50 border-emerald-200 text-emerald-800'}`}>
                          {STORE_LABELS[activeStoreId]}: {art.storeBreakdown?.[activeStoreId]?.totalStock || 0} pcs
                        </span>
                        <span className={`px-2 py-0.5 rounded-md border ${darkMode ? 'bg-sky-500/10 border-sky-500/25 text-sky-300' : 'bg-sky-50 border-sky-200 text-sky-800'}`}>
                          {STORE_LABELS[otherStoreId]}: {art.storeBreakdown?.[otherStoreId]?.totalStock || 0} pcs
                        </span>
                      </div>
                    )}

                    <div className="flex flex-wrap gap-1.5">
                      {art.sizes.map((sz) => (
                        <span
                          key={sz.size}
                          className={`px-2 py-0.5 rounded-lg border text-[11px] font-mono font-bold ${
                            darkMode ? 'bg-slate-900 border-white/10 text-slate-200' : 'bg-slate-50 border-slate-200 text-slate-800'
                          }`}
                        >
                          {sz.size}: <strong className="text-emerald-400">{sz.stock}</strong>
                        </span>
                      ))}
                    </div>

                    <div className="pt-1 border-t border-white/10">
                      <button
                        type="button"
                        aria-expanded={isExpanded}
                        onClick={() => toggleExpandArticle(artKey)}
                        className={`w-full flex items-center justify-between text-xs font-bold py-1 cursor-pointer ${
                          darkMode ? 'text-slate-300 hover:text-white' : 'text-slate-700 hover:text-slate-950'
                        }`}
                      >
                        <span className="flex items-center gap-1.5">
                          <Barcode className="w-3.5 h-3.5 text-teal-400" />
                          <span>{isExpanded ? 'Hide' : 'Show'} Exact Barcodes ({art.barcodes.length})</span>
                        </span>
                        {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                      </button>

                      {isExpanded && (
                        <div className="mt-2 overflow-x-auto rounded-xl border border-white/10">
                          <table className="w-full text-left text-[11px]">
                            <thead>
                              <tr className={darkMode ? 'bg-slate-900/90 text-slate-400' : 'bg-slate-100 text-slate-600'}>
                                <th className="py-1.5 px-2.5 font-bold">Barcode / SKU</th>
                                <th className="py-1.5 px-2 font-bold">Size</th>
                                <th className="py-1.5 px-2 font-bold">Color</th>
                                {storeScope === 'both' && <th className="py-1.5 px-2 font-bold">Store</th>}
                                <th className="py-1.5 px-2 font-bold text-right">Qty</th>
                                <th className="py-1.5 px-2 font-bold text-right">Copy</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-white/5">
                              {art.barcodes.map((bc, bIdx) => (
                                <tr key={`${bc.sku}-${bc.storeId || ''}-${bIdx}`}>
                                  <td className="py-1.5 px-2.5 font-mono font-bold text-teal-400">{bc.sku || '-'}</td>
                                  <td className="py-1.5 px-2 font-mono">{bc.size}</td>
                                  <td className="py-1.5 px-2">{bc.color}</td>
                                  {storeScope === 'both' && (
                                    <td className="py-1.5 px-2">{bc.storeName || STORE_LABELS[activeStoreId]}</td>
                                  )}
                                  <td className="py-1.5 px-2 font-mono font-bold text-right text-emerald-400">{bc.stock}</td>
                                  <td className="py-1.5 px-2 text-right">
                                    <button
                                      type="button"
                                      onClick={() => handleCopyBarcode(bc.sku)}
                                      className="p-1 rounded hover:bg-white/10 cursor-pointer"
                                      title="Copy barcode"
                                      aria-label={`Copy barcode ${bc.sku}`}
                                    >
                                      {copiedSku === bc.sku ? (
                                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                                      ) : (
                                        <Copy className="w-3.5 h-3.5 text-slate-400" />
                                      )}
                                    </button>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {(viewMode === 'barcodes' ? sortedBarcodeRows.length : displayArticles.length) > visibleCount && (
            <div className="flex justify-center pt-2">
              <button
                type="button"
                onClick={() => setVisibleCount((v) => v + PAGE_SIZE)}
                className={`px-5 py-2.5 rounded-2xl border text-xs font-black cursor-pointer transition-colors ${
                  darkMode
                    ? 'bg-slate-900 border-white/15 text-slate-200 hover:bg-slate-800'
                    : 'bg-white border-slate-300 text-slate-800 hover:bg-slate-50'
                }`}
              >
                Load More ({(viewMode === 'barcodes' ? sortedBarcodeRows.length : displayArticles.length) - visibleCount} remaining)
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

import React, { useState, useEffect, useRef, useCallback } from 'react';
import axios from 'axios';
import { doc, getDoc } from 'firebase/firestore';
import {
  Search,
  Send,
  Sparkles,
  RefreshCw,
  Copy,
  Check,
  Package,
  AlertCircle,
  Key,
  X,
  Trash2,
  Database
} from 'lucide-react';
import { db, hasConfig } from '../../utils/firebase';
import {
  resolveStoreDocId,
  PUNDRI_STORE_ID,
  NIGDHU_STORE_ID
} from '../../utils/storeTarget';
import { extractCatalogItems } from '../../utils/branchCatalog';
import {
  mergeBranchInventoryItems,
  parseInventoryQuery,
  mergeAiParsedQuery,
  runInventoryAgentSearch,
  getBranchDisplayLabel
} from '../../utils/inventorySearchAgent';
import { useToast } from '../../context/ToastContext';

const QUICK_PROMPTS = [
  'Black formal shirt size 40 under 1500',
  'Which denim articles are out of size 32',
  'White polo T-shirt size L',
  'Low stock trousers size 34',
  'Check blue jeans size 32 in Nigdhu',
  'Check black blazer in Pundri'
];

const PILL_TONES = {
  sky: 'bg-sky-500/15 text-sky-400 border-sky-500/30',
  rose: 'bg-rose-500/15 text-rose-400 border-rose-500/30',
  amber: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
  purple: 'bg-purple-500/15 text-purple-400 border-purple-500/30',
  emerald: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
  indigo: 'bg-indigo-500/15 text-indigo-400 border-indigo-500/30',
  fuchsia: 'bg-fuchsia-500/15 text-fuchsia-400 border-fuchsia-500/30',
  teal: 'bg-teal-500/15 text-teal-400 border-teal-500/30',
  slate: 'bg-slate-500/15 text-slate-300 border-slate-500/30'
};

const INITIAL_PAGE_SIZE = 40;
const CATALOG_CACHE_TTL_MS = 2 * 60 * 1000;

function formatINR(val) {
  const n = Number(val) || 0;
  return '₹' + n.toLocaleString('en-IN', { maximumFractionDigits: 0 });
}

export default function InventorySearchAgentTab({
  API_BASE = '',
  activeStore,
  darkMode = true
}) {
  const { addToast } = useToast();
  const activeBranchId = resolveStoreDocId(activeStore);
  const activeBranchLabel = getBranchDisplayLabel(activeBranchId);

  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [loadingCatalog, setLoadingCatalog] = useState(false);
  const [catalogStatus, setCatalogStatus] = useState({
    count: 0,
    source: '',
    syncedAt: null
  });
  const [messages, setMessages] = useState(() => [
    {
      id: 'welcome',
      role: 'agent',
      text: `Ready to search ${activeBranchLabel} inventory. Ask naturally for products, colors, sizes, prices, stockouts/size gaps, or add "in Nigdhu" / "in Pundri" to check another branch.`,
      ts: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    }
  ]);
  const [expandedRowsByMsg, setExpandedRowsByMsg] = useState({});
  const [copiedKey, setCopiedKey] = useState('');

  // Optional browser-stored Gemini key for Phone Link users who want live LLM parsing without a local server
  const [showKeyModal, setShowKeyModal] = useState(false);
  const [geminiKey, setGeminiKey] = useState(() => {
    try {
      return localStorage.getItem('cobb_inv_agent_gemini_key') || '';
    } catch {
      return '';
    }
  });

  const catalogCacheRef = useRef({});
  const feedEndRef = useRef(null);
  const inputRef = useRef(null);

  const loadBranchInventory = useCallback(
    async (branchId, { forceRefresh = false } = {}) => {
      const cached = catalogCacheRef.current[branchId];
      if (!forceRefresh && cached && Date.now() - cached.ts < CATALOG_CACHE_TTL_MS) {
        return cached;
      }

      let items = [];
      let source = 'cloud';

      // Prefer local POS API when available and requesting the active store
      if (API_BASE && branchId === activeBranchId) {
        try {
          const res = await axios.get(`${API_BASE}/api/inventory`, { timeout: 8000 });
          const raw = Array.isArray(res.data) ? res.data : Array.isArray(res.data?.items) ? res.data.items : [];
          if (raw.length > 0) {
            items = mergeBranchInventoryItems(raw, [], branchId);
            source = 'local-pos';
          }
        } catch {
          // Silently fall through to Firestore
        }
      }

      // Firestore cloud fallback (and primary source on Phone Link / sister branch lookups)
      if (items.length === 0 && hasConfig && db) {
        const [invSnap, masterSnap] = await Promise.allSettled([
          getDoc(doc(db, 'stores', branchId, 'data', 'inventory')),
          getDoc(doc(db, 'stores', branchId, 'data', 'inventory_master'))
        ]);
        const primary = extractCatalogItems(invSnap);
        const overflow = extractCatalogItems(masterSnap);
        items = mergeBranchInventoryItems(primary, overflow, branchId);
        source = 'firestore';
      }

      const entry = { items, source, ts: Date.now() };
      catalogCacheRef.current[branchId] = entry;
      return entry;
    },
    [API_BASE, activeBranchId]
  );

  const preloadActiveStore = useCallback(
    async (forceRefresh = false) => {
      setLoadingCatalog(true);
      try {
        const entry = await loadBranchInventory(activeBranchId, { forceRefresh });
        setCatalogStatus({
          count: entry.items.length,
          source: entry.source,
          syncedAt: new Date(entry.ts)
        });
        if (forceRefresh) {
          addToast?.(
            `Refreshed ${entry.items.length.toLocaleString('en-IN')} SKUs from ${
              entry.source === 'local-pos' ? 'Local POS' : 'Cloud Sync'
            }`,
            'success'
          );
        }
      } catch (err) {
        console.warn('Inventory agent catalog load failed:', err);
        addToast?.('Could not load inventory right now. Check connection.', 'error');
      } finally {
        setLoadingCatalog(false);
      }
    },
    [activeBranchId, loadBranchInventory, addToast]
  );

  useEffect(() => {
    preloadActiveStore(false);
  }, [preloadActiveStore]);

  useEffect(() => {
    feedEndRef.current?.scrollIntoView?.({ behavior: 'smooth' });
  }, [messages.length]);

  const tryAiQueryParse = async (rawQuery) => {
    // 1. Local CobbDashboard server Gemini endpoint (offline/desktop app)
    if (API_BASE) {
      try {
        const res = await axios.post(
          `${API_BASE}/api/inventory/ai-search`,
          { query: rawQuery, defaultBranchId: activeBranchId },
          { timeout: 8500 }
        );
        if (res.data?.engine === 'gemini' && res.data?.parsed) {
          return res.data.parsed;
        }
      } catch {
        // Gracefully fall back to browser key or local NLP
      }
    }

    // 2. Optional BYOK Gemini key in browser localStorage (Phone Link upgrade)
    if (geminiKey.trim()) {
      try {
        const prompt = `Convert this menswear retail inventory query into raw JSON ONLY (no markdown):
{"intent":"lookup"|"stockout"|"low_stock","branches":["${PUNDRI_STORE_ID}"|"${NIGDHU_STORE_ID}"],"categories":[],"colors":[],"sizes":[],"minPrice":null,"maxPrice":null,"maxQty":null,"barcode":"","articleToken":"","keywords":[],"sortBy":"relevance"|"mrp_asc"|"mrp_desc"|"qty_desc"}
Rules: ${PUNDRI_STORE_ID}=Pundri, ${NIGDHU_STORE_ID}=Nigdhu. Default branches to ["${activeBranchId}"] unless Pundri/Nigdhu/both is explicitly mentioned.
Query: ${JSON.stringify(rawQuery)}`;

        const resp = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(
            geminiKey.trim()
          )}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] })
          }
        );
        const data = await resp.json();
        const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
        const cleaned = text.replace(/```json\s*/gi, '').replace(/```/g, '').trim();
        if (cleaned) return JSON.parse(cleaned);
      } catch {
        // Fall back silently to instant local NLP parser
      }
    }

    return null;
  };

  const handleCopy = (value, key, label) => {
    if (!value || value === '-') return;
    navigator.clipboard?.writeText(String(value));
    setCopiedKey(key);
    addToast?.(`Copied ${label}: ${value}`, 'success');
    setTimeout(() => setCopiedKey((prev) => (prev === key ? '' : prev)), 1600);
  };

  const handleSearch = async (promptOverride = null) => {
    const rawQuery = String(promptOverride ?? query).trim();
    if (!rawQuery || searching) return;

    const userMsgId = `u_${Date.now()}`;
    const ts = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    setMessages((prev) => [...prev, { id: userMsgId, role: 'user', text: rawQuery, ts }]);
    if (promptOverride === null) setQuery('');
    setSearching(true);

    try {
      // Parse with local NLP immediately; upgrade via Gemini if available
      const localParsed = parseInventoryQuery(rawQuery, { defaultBranchId: activeBranchId });
      let finalParsed = localParsed;

      if (API_BASE || geminiKey.trim()) {
        const aiParsed = await tryAiQueryParse(rawQuery);
        if (aiParsed) {
          finalParsed = mergeAiParsedQuery(rawQuery, aiParsed, activeBranchId);
        }
      }

      // Ensure all requested branch catalogs are loaded
      const branchCatalogMap = {};
      await Promise.all(
        finalParsed.branches.map(async (bId) => {
          const entry = await loadBranchInventory(bId);
          branchCatalogMap[bId] = entry.items;
        })
      );

      const result = runInventoryAgentSearch(finalParsed, branchCatalogMap);
      const totalScanned = finalParsed.branches.reduce((s, bId) => s + (branchCatalogMap[bId]?.length || 0), 0);

      setMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: 'agent',
          text: result.summary,
          engine: finalParsed.engine,
          pills: result.pills,
          rows: result.rows,
          stats: {
            skus: result.rows.length,
            articles: result.uniqueArticles,
            totalQty: result.totalQty,
            totalMrpValue: result.totalMrpValue,
            scanned: totalScanned
          },
          intent: result.intent,
          ts: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        }
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `err_${Date.now()}`,
          role: 'agent',
          isError: true,
          text: `Search hit an error: ${err?.message || 'Unable to query inventory.'}`,
          ts: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        }
      ]);
    } finally {
      setSearching(false);
    }
  };

  const handleSaveKey = () => {
    try {
      if (geminiKey.trim()) {
        localStorage.setItem('cobb_inv_agent_gemini_key', geminiKey.trim());
        addToast?.('Gemini key saved in this browser.', 'success');
      } else {
        localStorage.removeItem('cobb_inv_agent_gemini_key');
        addToast?.('Gemini key cleared — using instant local NLP.', 'info');
      }
    } catch {}
    setShowKeyModal(false);
  };

  const cardBg = darkMode
    ? 'bg-slate-900/85 border-slate-800 text-slate-100'
    : 'bg-white border-slate-200 text-slate-900';
  const mutedText = darkMode ? 'text-slate-400' : 'text-slate-500';
  const subtleBg = darkMode ? 'bg-slate-950/60 border-slate-800' : 'bg-slate-50 border-slate-200';

  return (
    <div className="max-w-6xl mx-auto p-3 sm:p-5 flex flex-col gap-4 min-h-[calc(100vh-140px)]">
      {/* Header */}
      <div className={`rounded-2xl border p-4 shadow-sm ${cardBg}`}>
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-cyan-500 via-sky-500 to-indigo-600 flex items-center justify-center shadow-md shadow-sky-500/20 shrink-0">
              <Sparkles className="w-5 h-5 text-white" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-lg sm:text-xl font-extrabold tracking-tight">Inventory Search Agent</h1>
                <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-400 border border-sky-500/30">
                  {activeBranchLabel}
                </span>
                <span
                  className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full border ${
                    API_BASE || geminiKey
                      ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                      : 'bg-slate-500/15 text-slate-400 border-slate-500/30'
                  }`}
                >
                  {API_BASE ? 'Hybrid (Local AI + NLP)' : geminiKey ? 'Hybrid (Gemini + NLP)' : 'Instant Local NLP'}
                </span>
              </div>
              <p className={`text-xs mt-0.5 flex items-center gap-1.5 flex-wrap ${mutedText}`}>
                <Database className="w-3 h-3" />
                {loadingCatalog
                  ? 'Loading store inventory...'
                  : `${catalogStatus.count.toLocaleString('en-IN')} live SKUs indexed (${
                      catalogStatus.source === 'local-pos' ? 'Local POS' : 'Firestore'
                    })`}
                {catalogStatus.syncedAt && (
                  <span>• {catalogStatus.syncedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                )}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => preloadActiveStore(true)}
              disabled={loadingCatalog}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition ${
                darkMode
                  ? 'bg-slate-800 border-slate-700 hover:bg-slate-700 text-slate-200'
                  : 'bg-slate-100 border-slate-200 hover:bg-slate-200 text-slate-800'
              }`}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingCatalog ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button
              type="button"
              onClick={() => setShowKeyModal(true)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition ${
                geminiKey
                  ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400'
                  : darkMode
                  ? 'bg-slate-800 border-slate-700 hover:bg-slate-700 text-slate-200'
                  : 'bg-slate-100 border-slate-200 hover:bg-slate-200 text-slate-800'
              }`}
              title="Optional Gemini API key for Phone Link"
            >
              <Key className="w-3.5 h-3.5" />
              {geminiKey ? 'Gemini Key Set' : 'AI Key'}
            </button>
            {messages.length > 1 && (
              <button
                type="button"
                onClick={() => setMessages((prev) => prev.slice(0, 1))}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-semibold border transition ${
                  darkMode
                    ? 'bg-slate-800 border-slate-700 hover:bg-rose-500/20 hover:text-rose-300 text-slate-300'
                    : 'bg-slate-100 border-slate-200 hover:bg-rose-50 hover:text-rose-600 text-slate-700'
                }`}
                title="Clear conversation"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Quick prompts */}
        <div className="flex flex-wrap gap-1.5 mt-3 pt-3 border-t border-slate-800/30">
          {QUICK_PROMPTS.map((chip) => (
            <button
              key={chip}
              type="button"
              onClick={() => handleSearch(chip)}
              disabled={searching}
              className={`text-[11px] sm:text-xs px-2.5 py-1 rounded-full border font-medium transition ${
                darkMode
                  ? 'bg-slate-950/60 border-slate-700/80 hover:border-sky-500/50 hover:text-sky-300 text-slate-300'
                  : 'bg-slate-50 border-slate-200 hover:border-sky-400 hover:text-sky-700 text-slate-700'
              }`}
            >
              {chip}
            </button>
          ))}
        </div>
      </div>

      {/* Chat & Results Feed */}
      <div className="flex-1 space-y-4 overflow-y-auto pr-0.5">
        {messages.map((msg) => {
          if (msg.role === 'user') {
            return (
              <div key={msg.id} className="flex justify-end">
                <div className="max-w-[85%] sm:max-w-[70%] rounded-2xl rounded-tr-sm px-4 py-2.5 bg-gradient-to-r from-sky-600 to-indigo-600 text-white shadow-md">
                  <div className="text-sm font-medium">{msg.text}</div>
                  <div className="text-[10px] opacity-70 mt-1 text-right">{msg.ts}</div>
                </div>
              </div>
            );
          }

          const rows = Array.isArray(msg.rows) ? msg.rows : null;
          const isExpanded = Boolean(expandedRowsByMsg[msg.id]);
          const visibleRows = rows ? (isExpanded ? rows : rows.slice(0, INITIAL_PAGE_SIZE)) : [];

          return (
            <div key={msg.id} className="flex justify-start">
              <div className={`w-full rounded-2xl border p-3.5 sm:p-4 shadow-sm space-y-3 ${cardBg}`}>
                {/* Answer summary */}
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2">
                    {msg.isError ? (
                      <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                    ) : (
                      <Package className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
                    )}
                    <div className="text-sm font-semibold leading-relaxed">{msg.text}</div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {msg.engine && (
                      <span
                        className={`text-[9px] font-bold uppercase px-1.5 py-0.5 rounded border ${
                          msg.engine === 'gemini'
                            ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                            : 'bg-slate-500/15 text-slate-400 border-slate-500/30'
                        }`}
                      >
                        {msg.engine === 'gemini' ? 'Gemini' : 'NLP'}
                      </span>
                    )}
                    <span className={`text-[10px] ${mutedText}`}>{msg.ts}</span>
                  </div>
                </div>

                {/* Understood filter pills */}
                {msg.pills?.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {msg.pills.map((p, idx) => (
                      <span
                        key={idx}
                        className={`text-[10px] sm:text-[11px] px-2 py-0.5 rounded-full border font-semibold ${
                          PILL_TONES[p.tone] || PILL_TONES.slate
                        }`}
                      >
                        <span className="opacity-70">{p.label}:</span> {p.value}
                      </span>
                    ))}
                  </div>
                )}

                {/* Stats strip */}
                {msg.stats && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <div className={`rounded-xl border px-3 py-2 ${subtleBg}`}>
                      <div className={`text-[10px] uppercase font-bold ${mutedText}`}>
                        {msg.intent === 'stockout' ? 'Gap Rows' : 'Matched SKUs'}
                      </div>
                      <div className="text-base font-extrabold text-sky-400">{msg.stats.skus}</div>
                    </div>
                    <div className={`rounded-xl border px-3 py-2 ${subtleBg}`}>
                      <div className={`text-[10px] uppercase font-bold ${mutedText}`}>Articles</div>
                      <div className="text-base font-extrabold text-indigo-400">{msg.stats.articles}</div>
                    </div>
                    <div className={`rounded-xl border px-3 py-2 ${subtleBg}`}>
                      <div className={`text-[10px] uppercase font-bold ${mutedText}`}>Total Qty</div>
                      <div className="text-base font-extrabold text-emerald-400">{msg.stats.totalQty} pcs</div>
                    </div>
                    <div className={`rounded-xl border px-3 py-2 ${subtleBg}`}>
                      <div className={`text-[10px] uppercase font-bold ${mutedText}`}>MRP Value</div>
                      <div className="text-base font-extrabold text-amber-400">
                        {formatINR(msg.stats.totalMrpValue)}
                      </div>
                    </div>
                  </div>
                )}

                {/* Flat SKU Table */}
                {rows && rows.length > 0 && (
                  <div className={`rounded-xl border overflow-hidden ${darkMode ? 'border-slate-800' : 'border-slate-200'}`}>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead className={darkMode ? 'bg-slate-950/90 text-slate-300' : 'bg-slate-100 text-slate-700'}>
                          <tr>
                            <th className="px-2.5 py-2 font-bold whitespace-nowrap">Barcode</th>
                            <th className="px-2.5 py-2 font-bold whitespace-nowrap">Article</th>
                            <th className="px-2.5 py-2 font-bold min-w-[160px]">Item Name</th>
                            <th className="px-2.5 py-2 font-bold whitespace-nowrap">Category</th>
                            <th className="px-2.5 py-2 font-bold whitespace-nowrap">Color</th>
                            <th className="px-2.5 py-2 font-bold whitespace-nowrap">Size</th>
                            <th className="px-2.5 py-2 font-bold text-right whitespace-nowrap">MRP</th>
                            <th className="px-2.5 py-2 font-bold text-right whitespace-nowrap">Qty</th>
                            <th className="px-2.5 py-2 font-bold whitespace-nowrap">Branch</th>
                            {msg.intent === 'stockout' && (
                              <th className="px-2.5 py-2 font-bold whitespace-nowrap">Available Sizes</th>
                            )}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/40">
                          {visibleRows.map((row, rIdx) => {
                            const bcKey = `${msg.id}_bc_${rIdx}`;
                            const artKey = `${msg.id}_art_${rIdx}`;
                            return (
                              <tr
                                key={`${row.branchId}_${row.barcode}_${row.articleNo}_${row.size}_${rIdx}`}
                                className={darkMode ? 'hover:bg-slate-800/50 transition' : 'hover:bg-slate-50 transition'}
                              >
                                <td className="px-2.5 py-2 font-mono whitespace-nowrap">
                                  <div className="inline-flex items-center gap-1">
                                    <span>{row.barcode || '-'}</span>
                                    {row.barcode && row.barcode !== '-' && (
                                      <button
                                        type="button"
                                        onClick={() => handleCopy(row.barcode, bcKey, 'Barcode')}
                                        className="p-0.5 rounded hover:bg-sky-500/20 text-sky-400"
                                        title="Copy Barcode"
                                      >
                                        {copiedKey === bcKey ? (
                                          <Check className="w-3 h-3 text-emerald-400" />
                                        ) : (
                                          <Copy className="w-3 h-3" />
                                        )}
                                      </button>
                                    )}
                                  </div>
                                </td>
                                <td className="px-2.5 py-2 font-mono font-semibold whitespace-nowrap">
                                  <div className="inline-flex items-center gap-1">
                                    <span>{row.articleNo || '-'}</span>
                                    {row.articleNo && row.articleNo !== '-' && (
                                      <button
                                        type="button"
                                        onClick={() => handleCopy(row.articleNo, artKey, 'Article')}
                                        className="p-0.5 rounded hover:bg-indigo-500/20 text-indigo-400"
                                        title="Copy Article No"
                                      >
                                        {copiedKey === artKey ? (
                                          <Check className="w-3 h-3 text-emerald-400" />
                                        ) : (
                                          <Copy className="w-3 h-3" />
                                        )}
                                      </button>
                                    )}
                                  </div>
                                </td>
                                <td className="px-2.5 py-2 font-medium">{row.itemName}</td>
                                <td className={`px-2.5 py-2 whitespace-nowrap ${mutedText}`}>{row.category}</td>
                                <td className="px-2.5 py-2 whitespace-nowrap">{row.color}</td>
                                <td className="px-2.5 py-2 font-bold whitespace-nowrap">
                                  <span
                                    className={`px-1.5 py-0.5 rounded border text-[11px] ${
                                      row.status === 'OUT_OF_STOCK'
                                        ? 'bg-rose-500/15 text-rose-400 border-rose-500/30'
                                        : darkMode
                                        ? 'bg-slate-800 border-slate-700 text-slate-200'
                                        : 'bg-slate-100 border-slate-200 text-slate-800'
                                    }`}
                                  >
                                    {row.size}
                                  </span>
                                </td>
                                <td className="px-2.5 py-2 text-right font-semibold whitespace-nowrap">
                                  {formatINR(row.mrp)}
                                </td>
                                <td className="px-2.5 py-2 text-right font-extrabold whitespace-nowrap">
                                  <span
                                    className={
                                      row.qty === 0
                                        ? 'text-rose-400'
                                        : row.qty === 1
                                        ? 'text-amber-400'
                                        : 'text-emerald-400'
                                    }
                                  >
                                    {row.qty}
                                  </span>
                                </td>
                                <td className="px-2.5 py-2 whitespace-nowrap">
                                  <span
                                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                                      row.branchId === NIGDHU_STORE_ID
                                        ? 'bg-purple-500/15 text-purple-400 border-purple-500/30'
                                        : 'bg-sky-500/15 text-sky-400 border-sky-500/30'
                                    }`}
                                  >
                                    {row.branchId === NIGDHU_STORE_ID ? 'Nigdhu' : 'Pundri'}
                                  </span>
                                </td>
                                {msg.intent === 'stockout' && (
                                  <td className={`px-2.5 py-2 whitespace-nowrap ${mutedText}`}>
                                    {row.availableSizes || 'None'}
                                  </td>
                                )}
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    {rows.length > INITIAL_PAGE_SIZE && (
                      <div className={`px-3 py-2 border-t flex items-center justify-between text-xs ${subtleBg}`}>
                        <span className={mutedText}>
                          Showing {visibleRows.length} of {rows.length} rows
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedRowsByMsg((prev) => ({
                              ...prev,
                              [msg.id]: !isExpanded
                            }))
                          }
                          className="font-bold text-sky-400 hover:text-sky-300"
                        >
                          {isExpanded ? 'Show fewer' : `Show all ${rows.length} rows`}
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          );
        })}

        {searching && (
          <div className="flex justify-start">
            <div className={`rounded-2xl border px-4 py-3 text-xs flex items-center gap-2 ${cardBg}`}>
              <RefreshCw className="w-3.5 h-3.5 animate-spin text-sky-400" />
              Searching live inventory...
            </div>
          </div>
        )}
        <div ref={feedEndRef} />
      </div>

      {/* Bottom Search Input Bar */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          handleSearch();
        }}
        className={`sticky bottom-0 rounded-2xl border p-2.5 shadow-lg flex items-center gap-2 ${cardBg}`}
      >
        <Search className={`w-4 h-4 ml-2 shrink-0 ${mutedText}`} />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder='Ask e.g. "black formal shirt size 40 under 1500" or "denim out of size 32 in Nigdhu"'
          className={`flex-1 bg-transparent text-sm py-1.5 focus:outline-none ${
            darkMode ? 'text-white placeholder:text-slate-500' : 'text-slate-900 placeholder:text-slate-400'
          }`}
        />
        <button
          type="submit"
          disabled={!query.trim() || searching}
          className="px-4 py-2 rounded-xl bg-gradient-to-r from-sky-600 to-indigo-600 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 hover:opacity-90 disabled:opacity-40 transition shrink-0"
        >
          <Send className="w-3.5 h-3.5" />
          Search
        </button>
      </form>

      {/* Optional Gemini Key Modal */}
      {showKeyModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className={`w-full max-w-md rounded-2xl border p-5 shadow-2xl space-y-4 ${cardBg}`}>
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold flex items-center gap-2">
                <Key className="w-4 h-4 text-emerald-400" />
                Optional Gemini API Key
              </h3>
              <button
                type="button"
                onClick={() => setShowKeyModal(false)}
                className="p-1 rounded-lg hover:bg-slate-800/60"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className={`text-xs leading-relaxed ${mutedText}`}>
              The Inventory Search Agent works immediately using instant in-browser NLP on{' '}
              <span className="font-semibold">cobb-store.web.app</span>, and automatically uses Gemini via{' '}
              <span className="font-mono">/api/inventory/ai-search</span> on the store PC. On Phone Link, you can
              optionally add a Gemini API key here (saved only in this browser).
            </p>
            <input
              type="password"
              value={geminiKey}
              onChange={(e) => setGeminiKey(e.target.value)}
              placeholder="AIza..."
              className={`w-full px-3 py-2 rounded-xl border text-sm ${
                darkMode ? 'bg-slate-950 border-slate-800 text-white' : 'bg-slate-50 border-slate-200 text-slate-900'
              }`}
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowKeyModal(false)}
                className="px-3 py-2 rounded-xl text-xs font-semibold border border-slate-700 hover:bg-slate-800/60"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveKey}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-emerald-600 text-white hover:bg-emerald-500"
              >
                Save Key
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

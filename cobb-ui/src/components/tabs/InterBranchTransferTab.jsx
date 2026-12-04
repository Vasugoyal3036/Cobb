import React, { useState, useEffect } from 'react';
import {
  Search,
  MapPin,
  Truck,
  CheckCircle2,
  Clock,
  ArrowRight,
  Package,
  Printer,
  Plus,
  Minus,
  Building2,
} from 'lucide-react';
import { db } from '../../utils/firebase';
import { doc, getDoc, setDoc, updateDoc, collection, query, onSnapshot } from 'firebase/firestore';
import { AVAILABLE_STORES } from '../../context/AuthContext';
import { PUNDRI_STORE_ID, NIGDHU_STORE_ID, HQ_STORE_ID, getStoreMeta, resolveStoreDocId } from '../../utils/storeTarget';
import { unwrapDocArray } from '../../utils/multiStoreAggregator';
import { searchCrossStoreInventory, printIbtGatePass } from '../../utils/ibtHelpers';

export default function InterBranchTransferTab({ API_BASE, darkMode, activeStore }) {
  const [activeTab, setActiveTab] = useState('lookup'); // 'lookup', 'intransit'
  const [searchQuery, setSearchQuery] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [groupedResults, setGroupedResults] = useState([]);
  const [selectedSizeMap, setSelectedSizeMap] = useState({}); // groupKey -> sizeStr
  const [requestQtyMap, setRequestQtyMap] = useState({}); // groupKey -> qty
  const [directionMap, setDirectionMap] = useState({}); // groupKey -> 'P2N' | 'N2P'
  const [requestNoteMap, setRequestNoteMap] = useState({}); // groupKey -> note
  const [feedbackBanner, setFeedbackBanner] = useState(null);
  const [inTransit, setInTransit] = useState([]);

  const isAllMode = activeStore === HQ_STORE_ID;
  const currentStoreId = resolveStoreDocId(activeStore);

  // Subscribe to live IBT gate passes from Firestore
  useEffect(() => {
    if (!db) return;
    const q = query(collection(db, 'ibt_requests'));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const passes = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
      const filtered = isAllMode
        ? passes
        : passes.filter((p) => p.from === currentStoreId || p.to === currentStoreId);
      setInTransit(filtered.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0)));
    }, (err) => {
      console.warn('[IBT] Snapshot note:', err.message);
    });
    return () => unsubscribe();
  }, [currentStoreId, isAllMode]);

  const handleSearch = async (e) => {
    e.preventDefault();
    if (!searchQuery.trim() || !db) return;
    setIsSearching(true);
    setGroupedResults([]);
    setFeedbackBanner(null);

    try {
      const [p1, p2, n1, n2] = await Promise.allSettled([
        getDoc(doc(db, 'stores', PUNDRI_STORE_ID, 'data', 'inventory')),
        getDoc(doc(db, 'stores', PUNDRI_STORE_ID, 'data', 'inventory_master')),
        getDoc(doc(db, 'stores', NIGDHU_STORE_ID, 'data', 'inventory')),
        getDoc(doc(db, 'stores', NIGDHU_STORE_ID, 'data', 'inventory_master')),
      ]);

      const pundriItems = [
        ...(p1.status === 'fulfilled' && p1.value.exists() ? unwrapDocArray(p1.value.data()) : []),
        ...(p2.status === 'fulfilled' && p2.value.exists() ? unwrapDocArray(p2.value.data()) : []),
      ];
      const nigdhuItems = [
        ...(n1.status === 'fulfilled' && n1.value.exists() ? unwrapDocArray(n1.value.data()) : []),
        ...(n2.status === 'fulfilled' && n2.value.exists() ? unwrapDocArray(n2.value.data()) : []),
      ];

      const matches = searchCrossStoreInventory(searchQuery, {
        [PUNDRI_STORE_ID]: pundriItems,
        [NIGDHU_STORE_ID]: nigdhuItems,
      });

      const nextSize = {};
      const nextQty = {};
      const nextDir = {};
      matches.forEach((g) => {
        const defaultDir = !isAllMode
          ? (currentStoreId === PUNDRI_STORE_ID ? 'N2P' : 'P2N')
          : (g.totalPundri >= g.totalNigdhu ? 'P2N' : 'N2P');
        const preferredSize = g.sizes.find((s) => (defaultDir === 'P2N' ? s.pundriQty > 0 : s.nigdhuQty > 0)) || g.sizes[0];
        nextSize[g.key] = preferredSize?.size || 'FREE';
        nextQty[g.key] = 1;
        nextDir[g.key] = defaultDir;
      });
      setSelectedSizeMap(nextSize);
      setRequestQtyMap(nextQty);
      setDirectionMap(nextDir);
      setGroupedResults(matches);

      if (matches.length === 0) {
        setFeedbackBanner({ type: 'info', text: `No cross-store stock found matching "${searchQuery}".` });
      }
    } catch (err) {
      console.error('IBT Search Error:', err);
      setFeedbackBanner({ type: 'error', text: `Search failed: ${err.message}` });
    } finally {
      setIsSearching(false);
    }
  };

  const handleRequestStock = async (group) => {
    if (!db) return;
    const chosenSizeName = selectedSizeMap[group.key] || group.sizes?.[0]?.size || 'FREE';
    const chosenSizeObj = group.sizes?.find((s) => s.size === chosenSizeName) || group.sizes?.[0] || {};
    const dir = directionMap[group.key] || (currentStoreId === PUNDRI_STORE_ID ? 'N2P' : 'P2N');
    const fromStoreId = dir === 'P2N' ? PUNDRI_STORE_ID : NIGDHU_STORE_ID;
    const toStoreId = dir === 'P2N' ? NIGDHU_STORE_ID : PUNDRI_STORE_ID;
    const fromMeta = getStoreMeta(fromStoreId);
    const toMeta = getStoreMeta(toStoreId);
    const qty = Math.max(1, Number(requestQtyMap[group.key] || 1));
    const note = String(requestNoteMap[group.key] || '').trim();
    const reqId = `IBT-${Date.now().toString().slice(-6)}`;

    try {
      await setDoc(doc(db, 'ibt_requests', reqId), {
        article: group.article,
        title: group.title,
        barcode: chosenSizeObj.barcode || '',
        color: group.color || 'Standard',
        size: chosenSizeName,
        mrp: Number(chosenSizeObj.mrp || group.mrp || 0),
        category: group.category || 'Apparel',
        from: fromStoreId,
        fromName: fromMeta.shortName,
        to: toStoreId,
        toName: toMeta.shortName,
        qty,
        reason: note || `Cross-branch request (${fromMeta.shortName} → ${toMeta.shortName})`,
        status: 'requested',
        date: new Date().toISOString(),
        timestamp: Date.now(),
      });
      setFeedbackBanner({
        type: 'success',
        text: `Gate Pass ${reqId} created: ${qty}× ${group.article} (Size ${chosenSizeName}) from ${fromMeta.shortName} → ${toMeta.shortName}`,
      });
      setActiveTab('intransit');
    } catch (err) {
      console.error('IBT Request Error:', err);
      setFeedbackBanner({ type: 'error', text: `Failed to create request: ${err.message}` });
    }
  };

  const handleDispatchTransfer = async (reqId) => {
    if (!db) return;
    try {
      await updateDoc(doc(db, 'ibt_requests', reqId), {
        status: 'dispatched',
        dispatchedAt: new Date().toISOString(),
      });
      setFeedbackBanner({ type: 'success', text: `Pass ${reqId} marked Packed & Dispatched.` });
    } catch (err) {
      console.error('Dispatch Error:', err);
      setFeedbackBanner({ type: 'error', text: `Dispatch failed: ${err.message}` });
    }
  };

  const handleInwardTransfer = async (reqId) => {
    if (!db) return;
    try {
      await updateDoc(doc(db, 'ibt_requests', reqId), {
        status: 'received',
        inwardedAt: new Date().toISOString(),
      });
      setFeedbackBanner({ type: 'success', text: `Pass ${reqId} marked Inwarded & Received.` });
    } catch (err) {
      console.error('Inward Error:', err);
      setFeedbackBanner({ type: 'error', text: `Inward failed: ${err.message}` });
    }
  };

  const getStoreName = (id, explicitName) => {
    if (explicitName) return explicitName;
    const found = AVAILABLE_STORES.find((s) => s.id === id);
    return found?.shortName || found?.name || getStoreMeta(id).shortName;
  };

  const renderLookup = () => (
    <div className={`p-6 rounded-2xl border ${darkMode ? 'bg-[#0d0e12] border-white/10' : 'bg-white border-slate-200'} shadow-sm`}>
      <h2 className={`text-xl font-black mb-2 flex items-center gap-1 ${darkMode ? 'text-white' : 'text-slate-900'}`}>
        <span className={darkMode ? 'text-white' : 'text-slate-900'}>COB</span>
        <span className="text-red-600">B</span>
        <span className={`ml-1 font-extrabold ${darkMode ? 'text-zinc-100' : 'text-slate-800'}`}>Live Branch Stock &amp; IBT Request</span>
      </h2>
      <p className={`text-sm mb-5 ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>
        Search any article or barcode to view size-wise stock at Pundri &amp; Nigdhu and issue an exact size Gate Pass.
      </p>

      <form onSubmit={handleSearch} className="flex gap-3 mb-6">
        <div className="relative flex-1">
          <Search className="w-5 h-5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            placeholder="Scan Barcode or Type Article (e.g. FSRE4214, Navy Blazer, Denim)..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className={`w-full pl-10 pr-4 py-3 rounded-xl border focus:outline-none focus:ring-2 focus:ring-red-600 font-medium ${
              darkMode ? 'bg-[#08080a] border-white/10 text-white' : 'bg-slate-50 border-slate-200 text-slate-900'
            }`}
          />
        </div>
        <button
          type="submit"
          className="px-6 py-3 bg-red-600 hover:bg-red-700 text-white font-bold rounded-xl transition-colors shadow-lg shadow-red-600/30 cursor-pointer"
        >
          {isSearching ? 'Checking...' : 'Find Stock'}
        </button>
      </form>

      {groupedResults.length > 0 && (
        <div className="space-y-4">
          <h3 className={`font-bold ${darkMode ? 'text-slate-300' : 'text-slate-700'}`}>
            Matching Articles Across Pundri &amp; Nigdhu ({groupedResults.length})
          </h3>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {groupedResults.map((group) => {
              const selectedSize = selectedSizeMap[group.key] || group.sizes?.[0]?.size || 'FREE';
              const sizeObj = group.sizes?.find((s) => s.size === selectedSize) || group.sizes?.[0] || {};
              const dir = directionMap[group.key] || 'P2N';
              const maxAvail = dir === 'P2N' ? (sizeObj.pundriQty || 0) : (sizeObj.nigdhuQty || 0);
              const qty = requestQtyMap[group.key] || 1;

              return (
                <div
                  key={group.key}
                  className={`p-4 rounded-2xl border flex flex-col gap-3 ${darkMode ? 'bg-[#0a0a0a] border-white/10' : 'bg-slate-50 border-slate-200'}`}
                >
                  <div className="flex justify-between items-start gap-2">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-mono font-bold px-2 py-0.5 rounded bg-blue-500/15 text-blue-400 border border-blue-500/30">
                          {group.article}
                        </span>
                        <span className="text-xs text-slate-400">{group.color}</span>
                        {group.mrp > 0 && <span className="text-xs font-bold text-amber-400">₹{group.mrp}</span>}
                      </div>
                      <h4 className={`font-bold mt-1 ${darkMode ? 'text-white' : 'text-slate-900'}`}>{group.title}</h4>
                    </div>
                    <div className="text-right text-xs shrink-0 space-y-1">
                      <div className="px-2 py-0.5 rounded bg-blue-500/10 text-blue-400 font-bold">Pundri: {group.totalPundri}</div>
                      <div className="px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-400 font-bold">Nigdhu: {group.totalNigdhu}</div>
                    </div>
                  </div>

                  {/* Size selector pills */}
                  <div>
                    <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">Select Size</div>
                    <div className="flex flex-wrap gap-1.5">
                      {group.sizes.map((s) => {
                        const isSelected = s.size === selectedSize;
                        return (
                          <button
                            key={s.size}
                            type="button"
                            onClick={() => setSelectedSizeMap((prev) => ({ ...prev, [group.key]: s.size }))}
                            className={`px-2.5 py-1 rounded-lg text-xs font-bold border transition-all cursor-pointer ${
                              isSelected
                                ? 'bg-red-600 text-white border-red-500 shadow-sm'
                                : darkMode
                                  ? 'bg-white/5 text-slate-300 border-white/10 hover:border-white/30'
                                  : 'bg-white text-slate-700 border-slate-300'
                            }`}
                          >
                            <span>{s.size}</span>
                            <span className="ml-1.5 opacity-80 text-[10px]">P:{s.pundriQty} • N:{s.nigdhuQty}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Direction, Qty & Note */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/10">
                    <div className="flex items-center gap-1.5 text-xs font-bold">
                      <Building2 className="w-3.5 h-3.5 text-slate-400" />
                      {isAllMode ? (
                        <select
                          aria-label={`Transfer route for ${group.article}`}
                          value={dir}
                          onChange={(e) => setDirectionMap((prev) => ({ ...prev, [group.key]: e.target.value }))}
                          className={`px-2 py-1 rounded-lg border text-xs font-bold ${darkMode ? 'bg-[#12131a] border-white/15 text-white' : 'bg-white border-slate-300 text-slate-900'}`}
                        >
                          <option value="P2N">Pundri → Nigdhu</option>
                          <option value="N2P">Nigdhu → Pundri</option>
                        </select>
                      ) : (
                        <span className="text-slate-300">
                          {dir === 'P2N' ? 'Pundri → Nigdhu' : 'Nigdhu → Pundri'}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setRequestQtyMap((prev) => ({ ...prev, [group.key]: Math.max(1, (prev[group.key] || 1) - 1) }))}
                        className="p-1 rounded bg-white/10 hover:bg-white/20 text-white cursor-pointer"
                        aria-label="Decrease quantity"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="w-8 text-center font-bold text-sm text-white">{qty}</span>
                      <button
                        type="button"
                        onClick={() => setRequestQtyMap((prev) => ({ ...prev, [group.key]: Math.min(Math.max(maxAvail, 10), (prev[group.key] || 1) + 1) }))}
                        className="p-1 rounded bg-white/10 hover:bg-white/20 text-white cursor-pointer"
                        aria-label="Increase quantity"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="flex gap-2">
                    <input
                      type="text"
                      placeholder="Optional note / customer urgent..."
                      value={requestNoteMap[group.key] || ''}
                      onChange={(e) => setRequestNoteMap((prev) => ({ ...prev, [group.key]: e.target.value }))}
                      className={`flex-1 px-3 py-1.5 rounded-lg border text-xs ${
                        darkMode ? 'bg-[#12131a] border-white/10 text-white' : 'bg-white border-slate-200 text-slate-900'
                      }`}
                    />
                    <button
                      type="button"
                      disabled={maxAvail <= 0}
                      onClick={() => handleRequestStock(group)}
                      className="px-4 py-2 bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-white text-xs font-bold rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer"
                    >
                      <Truck className="w-3.5 h-3.5" />
                      <span>{maxAvail > 0 ? `Request Size ${selectedSize}` : 'Source 0 Stock'}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );

  const renderInTransit = () => (
    <div className={`p-6 rounded-2xl border ${darkMode ? 'bg-[#000000] border-white/10' : 'bg-white border-slate-200'} shadow-sm`}>
      <div className="flex justify-between items-center mb-6">
        <div>
          <h2 className={`text-xl font-black ${darkMode ? 'text-white' : 'text-slate-900'}`}>Active Gate Passes</h2>
          <p className={`text-sm ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>
            Track requested &amp; dispatched items, confirm receipt, and print Gate Passes.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setActiveTab('lookup')}
          className="px-4 py-2 bg-blue-500/10 text-blue-500 border border-blue-500/20 font-bold rounded-lg text-sm flex items-center gap-2 cursor-pointer"
        >
          <Plus className="w-4 h-4" /> New Transfer Request
        </button>
      </div>

      {inTransit.length === 0 ? (
        <div className="py-12 text-center text-sm text-slate-400">
          No active or past Inter-Branch Gate Passes yet. Search stock to issue your first pass.
        </div>
      ) : (
        <div className="space-y-4">
          {inTransit.map((tr) => {
            const canDispatch = tr.status === 'requested' && (isAllMode || tr.from === currentStoreId);
            const canInward = tr.status === 'dispatched' && (isAllMode || tr.to === currentStoreId);

            return (
              <div
                key={tr.id}
                className={`p-4 rounded-xl border flex flex-col md:flex-row gap-4 items-center justify-between ${
                  darkMode ? 'bg-[#0a0a0a] border-white/10' : 'bg-slate-50 border-slate-200'
                }`}
              >
                <div className="flex items-center gap-4 w-full md:w-auto">
                  <div className={`w-11 h-11 rounded-full flex items-center justify-center shrink-0 ${
                    tr.status === 'received'
                      ? 'bg-emerald-500/10 text-emerald-500'
                      : tr.status === 'requested'
                        ? 'bg-amber-500/10 text-amber-500'
                        : 'bg-blue-500/10 text-blue-500'
                  }`}>
                    {tr.status === 'received' ? <CheckCircle2 className="w-5 h-5" /> : tr.status === 'requested' ? <Clock className="w-5 h-5" /> : <Package className="w-5 h-5" />}
                  </div>
                  <div>
                    <h4 className={`font-bold ${darkMode ? 'text-white' : 'text-slate-900'}`}>
                      {tr.article} {tr.title ? `• ${tr.title}` : ''}
                    </h4>
                    <div className="flex items-center flex-wrap gap-2 text-xs font-mono mt-1 text-slate-400">
                      <span>{tr.id}</span>
                      <span>•</span>
                      <span>Size: {tr.size || 'Any'}</span>
                      {tr.color && <><span>•</span><span>{tr.color}</span></>}
                      <span>•</span>
                      <span className="font-bold text-slate-200">Qty: {tr.qty || 1}</span>
                      {tr.barcode && <><span>•</span><span>BC: {tr.barcode}</span></>}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 text-sm font-bold text-slate-400">
                  <MapPin className="w-3.5 h-3.5 text-slate-500" />
                  <span>{getStoreName(tr.from, tr.fromName)}</span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                  <span>{getStoreName(tr.to, tr.toName)}</span>
                </div>

                <div className="flex flex-wrap items-center gap-2 w-full md:w-auto justify-end">
                  <button
                    type="button"
                    onClick={() => printIbtGatePass(tr)}
                    className="px-3 py-2 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 text-slate-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" /> Gate Pass
                  </button>

                  {canDispatch && (
                    <button
                      type="button"
                      onClick={() => handleDispatchTransfer(tr.id)}
                      className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer"
                    >
                      <Package className="w-3.5 h-3.5" /> Pack &amp; Dispatch
                    </button>
                  )}

                  {!canDispatch && tr.status === 'requested' && (
                    <span className="px-3 py-1.5 rounded bg-amber-500/10 text-amber-500 font-bold text-xs uppercase border border-amber-500/20">
                      Awaiting Dispatch
                    </span>
                  )}

                  {canInward && (
                    <button
                      type="button"
                      onClick={() => handleInwardTransfer(tr.id)}
                      className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" /> Scan &amp; Inward
                    </button>
                  )}

                  {!canInward && tr.status === 'dispatched' && (
                    <span className="px-3 py-1.5 rounded bg-blue-500/10 text-blue-500 font-bold text-xs uppercase border border-blue-500/20">
                      In Transit
                    </span>
                  )}

                  {tr.status === 'received' && (
                    <span className="px-3 py-1.5 rounded bg-emerald-500/10 text-emerald-500 font-bold text-xs uppercase border border-emerald-500/20">
                      Received
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );

  return (
    <div className="max-w-6xl mx-auto space-y-6 pb-20 animate-in fade-in duration-500">
      {/* Tab Header */}
      <div className={`p-4 rounded-2xl flex flex-wrap items-center justify-between gap-4 shadow-sm border ${darkMode ? 'bg-[#0d0e12] border-white/10' : 'bg-white border-slate-200'}`}>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('lookup')}
            className={`px-4 py-2 rounded-xl font-bold text-sm transition-colors cursor-pointer ${
              activeTab === 'lookup'
                ? 'bg-red-600 text-white shadow-md shadow-red-600/30'
                : darkMode ? 'text-zinc-400 hover:text-white hover:bg-white/5' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            Live Lookup
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('intransit')}
            className={`px-4 py-2 rounded-xl font-bold text-sm transition-colors flex items-center gap-2 cursor-pointer ${
              activeTab === 'intransit'
                ? 'bg-red-600 text-white shadow-md shadow-red-600/30'
                : darkMode ? 'text-zinc-400 hover:text-white hover:bg-white/5' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            In-Transit / Gate Passes
            <span className="w-5 h-5 rounded-full bg-red-600 text-white text-[10px] flex items-center justify-center border border-white/20">
              {inTransit.length}
            </span>
          </button>
        </div>

        <span className="text-xs font-bold text-slate-400">
          {isAllMode ? 'Chain HQ Mode (Both Routes Enabled)' : `Viewing as ${getStoreName(currentStoreId)}`}
        </span>
      </div>

      {feedbackBanner && (
        <div
          className={`p-3 rounded-xl border text-xs font-bold ${
            feedbackBanner.type === 'error'
              ? 'bg-rose-500/10 border-rose-500/30 text-rose-400'
              : feedbackBanner.type === 'success'
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                : 'bg-blue-500/10 border-blue-500/30 text-blue-400'
          }`}
        >
          {feedbackBanner.text}
        </div>
      )}

      {activeTab === 'lookup' && renderLookup()}
      {activeTab === 'intransit' && renderInTransit()}
    </div>
  );
}

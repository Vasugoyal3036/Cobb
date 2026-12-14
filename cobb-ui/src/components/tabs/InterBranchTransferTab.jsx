import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import axios from 'axios';
import {
  Search,
  MapPin,
  Truck,
  CheckCircle2,
  Clock,
  ArrowRight,
  Package,
  Printer,
  Share2,
  Plus,
  Trash2,
  X,
  History,
  Layers,
  Camera,
  RefreshCw,
  ArrowLeftRight,
  ScanLine,
  Sparkles,
  ChevronDown,
  ChevronRight
} from 'lucide-react';
import { db, authPromise } from '../../utils/firebase';
import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  collection,
  query,
  onSnapshot
} from 'firebase/firestore';
import { DEFAULT_STORES, useAuth } from '../../context/AuthContext';
import { resolveStoreDocId, PUNDRI_STORE_ID, NIGDHU_STORE_ID } from '../../utils/storeTarget';
import { getNativeBarcodeDetector } from '../../utils/tagScannerEngine';
import {
  getBranchCatalog,
  normalizeBranchItem,
  computeRebalancingSuggestions,
  extractCatalogItems as extractItems,
  resolveTransferCategory,
  groupTransfersByDirectionAndCategory,
  computeIbtNetBalance,
  buildDirectionChallanText
} from '../../utils/branchCatalog';
import { reconcileReturnedBarcodes } from '../../utils/ibtHelpers';

export function normalizeIbtBarcode(code) {
  const clean = String(code || '').trim().toUpperCase();
  return clean ? (clean.replace(/^0+/, '') || clean) : '';
}

/**
 * Check if any bill in sales_live (with net qty > 0 after item timestamp) billed a barcode
 */
export function findBilledMatchInBills(bills = [], targetBarcodes = [], sinceTimestampMs = 0) {
  const codes = new Set(targetBarcodes.map(normalizeIbtBarcode).filter(Boolean));
  if (codes.size === 0 || !Array.isArray(bills) || bills.length === 0) return null;

  const sinceMs = Number(sinceTimestampMs || 0) - (5 * 60 * 1000);
  let netQty = 0;
  let matchedBill = null;

  for (const b of bills) {
    if (Number(b.Cancelled || 0) === 1) continue;
    const bMs = b.BillTime ? new Date(b.BillTime).getTime() : 0;
    if (sinceMs > 0 && bMs > 0 && bMs < sinceMs) continue;

    for (const bi of (b.Items || [])) {
      const code = normalizeIbtBarcode(bi.Barcode || bi.barcode || bi.SKU);
      if (code && codes.has(code)) {
        const q = Number(bi.Quantity ?? bi.qty ?? 1);
        netQty += q;
        if (q > 0 && !matchedBill) {
          matchedBill = b;
        }
      }
    }
  }

  if (netQty > 0 && matchedBill) {
    return {
      billNo: String(matchedBill.BillNumber || matchedBill.BillId || 'POS').trim(),
      billTime: matchedBill.BillTime || new Date().toISOString()
    };
  }
  return null;
}

export function buildGatePassWhatsAppText(pass, storesList) {
  const fromName = storesList.find(s => s.id === pass.from)?.name || pass.from;
  const toName = storesList.find(s => s.id === pass.to)?.name || pass.to;
  const lines = [
    `🏷️ *【 COBB INTER-BRANCH TRANSFER 】*`,
    `━━━━━━━━━━━━━━━━━━━━`,
    `📄 *Ref:* #${pass.id}`,
    `📤 *From:* ${fromName}`,
    `📥 *To:* ${toName}`,
    `📌 *Status:* ${String(pass.status || 'active').toUpperCase()}`,
    pass.runnerName ? `🚚 *Runner / Courier:* ${pass.runnerName}` : null,
    ``,
    `*Items:*`
  ].filter(Boolean);

  const itemsList = Array.isArray(pass.items) && pass.items.length > 0
    ? pass.items
    : [{ articleNo: pass.articleNo || pass.article, itemName: pass.article, size: pass.size, color: pass.color, barcode: pass.barcode, qty: pass.qty }];

  itemsList.forEach((it, idx) => {
    const label = it.itemName || it.articleNo || 'Garment';
    const meta = [it.articleNo, it.color, it.size ? `Size ${it.size}` : null, it.barcode].filter(Boolean).join(' • ');
    lines.push(`${idx + 1}. *${label}* x${it.qty || 1}${meta ? ` (${meta})` : ''}`);
  });

  if (pass.notes) {
    lines.push(``, `📝 *Note:* ${pass.notes}`);
  }
  return lines.join('\n');
}

export default function InterBranchTransferTab({ API_BASE = '', darkMode, activeStore: propActiveStore }) {
  const auth = useAuth?.() || {};
  const storesList = (auth.AVAILABLE_STORES && auth.AVAILABLE_STORES.length > 0) ? auth.AVAILABLE_STORES : DEFAULT_STORES;
  const currentStoreId = resolveStoreDocId(propActiveStore || auth.activeStore);
  const otherBranches = useMemo(
    () => storesList.filter(s => s.id !== currentStoreId && s.id !== 'ALL'),
    [storesList, currentStoreId]
  );

  const [activeTab, setActiveTab] = useState('brought'); // 'brought', 'lookup', 'history'
  const [transferDirection, setTransferDirection] = useState('brought_in'); // 'brought_in' | 'sent_out'
  const [partnerBranchId, setPartnerBranchId] = useState(() => otherBranches[0]?.id || 'DEMO_STORE_001');

  // Rapid scan input for Brought / Sent items
  const [scanInput, setScanInput] = useState('');
  const [isAddingScan, setIsAddingScan] = useState(false);
  const [scanError, setScanError] = useState('');
  const [unfoundCandidate, setUnfoundCandidate] = useState(null);

  // Camera scanner state
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const html5QrRef = useRef(null);
  const nativeRafRef = useRef(null);
  const isResolvingCameraRef = useRef(false);
  const clearedIdsRef = useRef(new Set());
  const cameraContainerId = 'ibt-camera-viewfinder';

  // Lookup tab state
  const [searchQuery, setSearchQuery] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [searchResults, setSearchResults] = useState([]);
  const [hasSearched, setHasSearched] = useState(false);
  const [requestQtyByKey, setRequestQtyByKey] = useState({});

  // Smart Rebalancing state
  const [rebalanceLoading, setRebalanceLoading] = useState(false);
  const [rebalanceData, setRebalanceData] = useState({ bringInCount: 0, sendOutCount: 0, suggestions: [] });
  const [rebalanceFilter, setRebalanceFilter] = useState('ALL'); // 'ALL' | 'bring_in' | 'send_out'
  const [rebalanceSearch, setRebalanceSearch] = useState('');

  // Live passes + branch sales cache for auto-clearing billed items
  const [passes, setPasses] = useState([]);
  const [salesByStore, setSalesByStore] = useState({});
  const [isCheckingPos, setIsCheckingPos] = useState(false);
  const [listDirectionFilter, setListDirectionFilter] = useState('ALL'); // 'ALL' | 'pundri_to_nigdhu' | 'nigdhu_to_pundri'
  const [expandedGroups, setExpandedGroups] = useState({});
  const toggleGroupKey = useCallback((key) => {
    setExpandedGroups(prev => ({ ...prev, [key]: !prev[key] }));
  }, []);
  const [toast, setToast] = useState(null);

  // Scan-to-Match Return Modal state
  const [showReturnModal, setShowReturnModal] = useState(false);
  const [returnScopePassId, setReturnScopePassId] = useState(null);
  const [returnScanInput, setReturnScanInput] = useState('');
  const [returnScannedCodes, setReturnScannedCodes] = useState([]);
  const [returnSubmitting, setReturnSubmitting] = useState(false);

  const handleOpenReturnModal = (passId = null) => {
    setReturnScopePassId(passId);
    setReturnScanInput('');
    setReturnScannedCodes([]);
    setShowReturnModal(true);
  };

  const handleAddReturnBarcodes = (e) => {
    if (e) e.preventDefault();
    const parts = returnScanInput.split(/[\s,;\n\r]+/).map((s) => s.trim()).filter(Boolean);
    if (parts.length === 0) return;
    setReturnScannedCodes((prev) => [...prev, ...parts]);
    setReturnScanInput('');
  };

  // Outgoing Gate Pass Modal state
  const [showGatePassModal, setShowGatePassModal] = useState(false);
  const [gpTargetStore, setGpTargetStore] = useState(() => otherBranches[0]?.id || 'DEMO_STORE_001');
  const [gpRunnerName, setGpRunnerName] = useState('');
  const [gpNotes, setGpNotes] = useState('');
  const [gpScanQuery, setGpScanQuery] = useState('');
  const [gpScanning, setGpScanning] = useState(false);
  const [gpScanError, setGpScanError] = useState('');
  const [gpItems, setGpItems] = useState([]);
  const [gpSubmitting, setGpSubmitting] = useState(false);

  const sourceStoreId = transferDirection === 'brought_in' ? partnerBranchId : currentStoreId;
  const destStoreId = transferDirection === 'brought_in' ? currentStoreId : partnerBranchId;
  const sourceStoreName = storesList.find(s => s.id === sourceStoreId)?.shortName || sourceStoreId;
  const destStoreName = storesList.find(s => s.id === destStoreId)?.shortName || destStoreId;

  useEffect(() => {
    if (otherBranches.length > 0) {
      if (!otherBranches.some(b => b.id === partnerBranchId)) setPartnerBranchId(otherBranches[0].id);
      if (!otherBranches.some(b => b.id === gpTargetStore)) setGpTargetStore(otherBranches[0].id);
    }
  }, [otherBranches, partnerBranchId, gpTargetStore]);

  const showNotice = useCallback((msg, type = 'success') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 4000);
  }, []);

  // 1. Subscribe to live IBT records in Firestore
  useEffect(() => {
    if (!db) return;
    let unsub = null;
    let mounted = true;
    (async () => {
      if (authPromise) await authPromise.catch(() => {});
      if (!mounted) return;
      const q = query(collection(db, 'ibt_requests'));
      unsub = onSnapshot(q, (snapshot) => {
        const list = snapshot.docs.map(d => ({ id: d.id, ...d.data() }));
        setPasses(
          list
            .filter(p => p.from === currentStoreId || p.to === currentStoreId)
            .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0))
        );
      }, (err) => {
        console.warn('[IBT] Snapshot note:', err.message);
      });
    })();
    return () => {
      mounted = false;
      if (unsub) unsub();
    };
  }, [currentStoreId]);

  const watchedStoreIdsKey = useMemo(
    () => storesList.filter(s => s.id && s.id !== 'ALL').map(s => s.id).sort().join(','),
    [storesList]
  );

  // 2. Subscribe to source branches' sales_live in Firestore for instant cross-branch auto-removal when billed
  useEffect(() => {
    if (!db || !watchedStoreIdsKey) return;
    const unsubs = [];
    const watchedStores = watchedStoreIdsKey.split(',').filter(Boolean);

    for (const storeId of watchedStores) {
      const unsub = onSnapshot(
        doc(db, 'stores', storeId, 'data', 'sales_live'),
        (snap) => {
          const items = extractItems(snap);
          setSalesByStore(prev => ({ ...prev, [storeId]: items }));
        },
        () => {}
      );
      unsubs.push(unsub);
    }
    return () => unsubs.forEach(u => u && u());
  }, [watchedStoreIdsKey]);

  const activeItems = useMemo(
    () => passes.filter(p => ['active_brought', 'requested', 'dispatched'].includes(p.status)),
    [passes]
  );
  const historyItems = useMemo(
    () => passes
      .filter(p => ['billed', 'received', 'cancelled'].includes(p.status))
      .sort((a, b) => {
        const aTime = new Date(a.billedAt || a.receivedAt || a.cancelledAt || a.timestamp || 0).getTime() || 0;
        const bTime = new Date(b.billedAt || b.receivedAt || b.cancelledAt || b.timestamp || 0).getTime() || 0;
        return bTime - aTime;
      }),
    [passes]
  );

  const returnPreview = useMemo(
    () => reconcileReturnedBarcodes(activeItems, returnScannedCodes, { scopePassId: returnScopePassId }),
    [activeItems, returnScannedCodes, returnScopePassId]
  );

  const handleConfirmReturnMatch = async () => {
    if (!db || returnPreview.updates.length === 0) return;
    setReturnSubmitting(true);
    try {
      for (const u of returnPreview.updates) {
        await updateDoc(doc(db, 'ibt_requests', u.passId), u.payload);
      }
      showNotice(
        `Matched & returned ${returnPreview.matched.length} piece(s) across ${returnPreview.updates.length} IBT record(s)!`
      );
      setShowReturnModal(false);
      setReturnScannedCodes([]);
    } catch (err) {
      showNotice('Return match failed: ' + err.message, 'error');
    } finally {
      setReturnSubmitting(false);
    }
  };

  // 3. Auto-clear active brought/sent items as soon as billed in source (`from`) branch POS!
  const reconcileActiveWithSales = useCallback(async (salesMap = salesByStore, manual = false) => {
    if (!db || activeItems.length === 0) {
      if (manual) showNotice('All active inter-branch items checked — none billed yet.');
      return;
    }

    let localBills = null;
    if (API_BASE) {
      try {
        const res = await axios.get(`${API_BASE}/api/sales/live?days=14`, { timeout: 6000 });
        if (Array.isArray(res.data)) localBills = res.data;
      } catch { }
    }

    let clearedCount = 0;
    for (const item of activeItems) {
      if (clearedIdsRef.current.has(item.id)) continue;
      const targetCodes = [
        item.barcode,
        ...(Array.isArray(item.items) ? item.items.map(it => it.barcode) : [])
      ].filter(Boolean);
      if (targetCodes.length === 0) continue;

      const sourceBills = (item.from === currentStoreId && localBills)
        ? localBills
        : (salesMap[item.from] || []);

      const billed = findBilledMatchInBills(sourceBills, targetCodes, item.timestamp || 0);
      if (billed) {
        clearedIdsRef.current.add(item.id);
        try {
          await updateDoc(doc(db, 'ibt_requests', item.id), {
            status: 'billed',
            autoCleared: true,
            billedInBillNo: billed.billNo,
            billedBranch: item.from,
            billedAt: billed.billTime || new Date().toISOString(),
            billedSyncedAt: new Date().toISOString()
          });
          clearedCount++;
        } catch (err) {
          clearedIdsRef.current.delete(item.id);
          console.warn('[IBT Auto-Clear Error]:', err.message);
        }
      }
    }

    if (clearedCount > 0) {
      showNotice(`Auto-cleared ${clearedCount} item(s) billed in source branch POS!`);
    } else if (manual) {
      showNotice(`Checked ${activeItems.length} active item(s) — 0 billed yet.`);
    }
  }, [activeItems, salesByStore, API_BASE, currentStoreId, showNotice]);

  useEffect(() => {
    if (activeItems.length > 0 && (Object.keys(salesByStore).length > 0 || API_BASE)) {
      reconcileActiveWithSales(salesByStore, false);
    }
  }, [salesByStore, activeItems.length, API_BASE, reconcileActiveWithSales]);

  // Add a scanned/entered barcode into Brought / Sent items list
  const addBroughtBarcode = async (rawCode, forceAllowManual = false) => {
    const candidate = String(rawCode || '').trim();
    if (!candidate || !db) return;

    const normCandidate = normalizeIbtBarcode(candidate);
    const dup = activeItems.find(it =>
      normalizeIbtBarcode(it.barcode) === normCandidate ||
      (Array.isArray(it.items) && it.items.some(sub => normalizeIbtBarcode(sub.barcode) === normCandidate))
    );
    if (dup) {
      setScanError(`Already active: "${candidate}" is already in Brought / Sent list (${dup.id}).`);
      return;
    }

    setIsAddingScan(true);
    setScanError('');
    setUnfoundCandidate(null);

    try {
      if (authPromise) await authPromise.catch(() => {});
      let matched = null;

      // 1. If source is local branch and API_BASE is available, check live POS quick-scan first
      if (sourceStoreId === currentStoreId && API_BASE) {
        try {
          const res = await axios.get(`${API_BASE}/api/inventory/quick-scan?q=${encodeURIComponent(candidate)}&mode=single`, { timeout: 8000 });
          const v = res.data?.variants?.find(it => normalizeIbtBarcode(it.barcode) === normCandidate) || res.data?.variants?.[0];
          if (res.data?.isBilled || v?.isBilled) {
            setScanError(`Already Billed in ${sourceStoreName}: "${candidate}" cannot be added.`);
            setIsAddingScan(false);
            return;
          }
          if (res.data?.success && v) {
            matched = normalizeBranchItem(v);
          }
        } catch { }
      }

      // 2. Lookup in source branch Firestore catalog (inventory + inventory_master)
      if (!matched) {
        const srcCatalog = await getBranchCatalog(sourceStoreId);
        matched = srcCatalog.find(it =>
          normalizeIbtBarcode(it.barcode) === normCandidate ||
          it.articleNo.toLowerCase() === candidate.toLowerCase()
        ) || null;
      }

      // 3. Fallback: check current store catalog in case item hasn't synced on source yet
      if (!matched && sourceStoreId !== currentStoreId) {
        const curCatalog = await getBranchCatalog(currentStoreId);
        matched = curCatalog.find(it =>
          normalizeIbtBarcode(it.barcode) === normCandidate ||
          it.articleNo.toLowerCase() === candidate.toLowerCase()
        ) || null;
      }

      if (!matched && !forceAllowManual) {
        setUnfoundCandidate(candidate);
        setScanError(`Barcode "${candidate}" not found in ${sourceStoreName} catalog.`);
        setIsAddingScan(false);
        return;
      }

      const itemObj = matched || {
        barcode: candidate,
        articleNo: candidate,
        itemName: `Article ${candidate}`,
        color: 'Standard',
        size: 'Free',
        mrp: 0,
        qty: 1
      };

      const prefix = transferDirection === 'brought_in' ? 'BR' : 'SNT';
      const reqId = `${prefix}-${Math.floor(Math.random() * 90000) + 10000}`;

      await setDoc(doc(db, 'ibt_requests', reqId), {
        entryType: 'brought_stock',
        direction: transferDirection,
        article: itemObj.itemName,
        articleNo: itemObj.articleNo || candidate,
        barcode: itemObj.barcode || candidate,
        category: itemObj.category || resolveTransferCategory({ article: itemObj.itemName, articleNo: itemObj.articleNo }),
        color: itemObj.color || 'Standard',
        size: itemObj.size || 'Free',
        mrp: Number(itemObj.mrp || 0),
        qty: 1,
        totalQty: 1,
        items: [{ ...itemObj, qty: 1 }],
        from: sourceStoreId,
        to: destStoreId,
        status: 'active_brought',
        date: new Date().toISOString(),
        timestamp: Date.now()
      });

      setScanInput('');
      setUnfoundCandidate(null);
      showNotice(`Added ${itemObj.itemName} (${itemObj.size}) • ${sourceStoreName} → ${destStoreName}`);
    } catch (err) {
      setScanError('Failed to add item: ' + err.message);
    } finally {
      setIsAddingScan(false);
    }
  };

  // Stop & start live Camera Scanner for IBT
  const stopCamera = useCallback(async () => {
    if (nativeRafRef.current) {
      cancelAnimationFrame(nativeRafRef.current);
      nativeRafRef.current = null;
    }
    if (html5QrRef.current) {
      try {
        if (html5QrRef.current.isScanning) await html5QrRef.current.stop();
        await html5QrRef.current.clear();
      } catch { }
      html5QrRef.current = null;
    }
    setIsCameraOpen(false);
    setCameraError('');
  }, []);

  const handleCameraDetected = useCallback(async (code) => {
    if (!code || isResolvingCameraRef.current) return;
    isResolvingCameraRef.current = true;
    await stopCamera();
    setScanInput(code);
    await addBroughtBarcode(code, false);
    setTimeout(() => { isResolvingCameraRef.current = false; }, 800);
  }, [stopCamera, sourceStoreId, destStoreId, transferDirection]);

  const startCamera = useCallback(async () => {
    setCameraError('');
    isResolvingCameraRef.current = false;
    setIsCameraOpen(true);

    if (typeof window !== 'undefined' && !window.isSecureContext && window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1') {
      setCameraError('Camera requires HTTPS. Open https://cobb-nigdhu.web.app or scan with a USB scanner.');
      return;
    }

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setCameraError('Camera API unavailable in this browser.');
      return;
    }

    await new Promise(r => setTimeout(r, 120));

    try {
      const { Html5Qrcode, Html5QrcodeSupportedFormats } = await import('html5-qrcode');
      const formats = [
        Html5QrcodeSupportedFormats.CODE_128,
        Html5QrcodeSupportedFormats.EAN_13,
        Html5QrcodeSupportedFormats.EAN_8,
        Html5QrcodeSupportedFormats.CODE_39,
        Html5QrcodeSupportedFormats.UPC_A,
        Html5QrcodeSupportedFormats.QR_CODE
      ].filter(Boolean);

      const scanner = new Html5Qrcode(cameraContainerId, {
        formatsToSupport: formats,
        useBarCodeDetectorIfSupported: true,
        experimentalFeatures: { useBarCodeDetectorIfSupported: true }
      });
      html5QrRef.current = scanner;

      let cam = { facingMode: 'environment' };
      if (typeof Html5Qrcode.getCameras === 'function') {
        try {
          const cams = await Html5Qrcode.getCameras();
          const back = cams.filter(c => /back|rear|environment/i.test(c.label || ''));
          const main = back.find(c => !/ultra|wide|macro|depth/i.test(c.label || '')) || back[0];
          if (main?.id) cam = main.id;
        } catch { }
      }

      const onDecoded = (txt) => {
        const clean = String(txt || '').trim();
        if (clean) handleCameraDetected(clean);
      };

      await scanner.start(
        cam,
        { fps: 20, disableFlip: false, videoConstraints: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } } },
        onDecoded,
        () => { }
      );

      const videoEl = document.querySelector(`#${cameraContainerId} video`);
      const nativeDetector = getNativeBarcodeDetector();
      if (nativeDetector && videoEl) {
        const loop = async () => {
          if (isResolvingCameraRef.current || !html5QrRef.current?.isScanning) return;
          try {
            if (videoEl.readyState >= 2) {
              const res = await nativeDetector.detect(videoEl);
              const raw = res?.[0]?.rawValue?.trim();
              if (raw) {
                handleCameraDetected(raw);
                return;
              }
            }
          } catch { }
          nativeRafRef.current = requestAnimationFrame(loop);
        };
        nativeRafRef.current = requestAnimationFrame(loop);
      }
    } catch (err) {
      setCameraError(err.message || 'Unable to start camera.');
    }
  }, [handleCameraDetected]);

  useEffect(() => () => { stopCamera(); }, [stopCamera]);

  // Search sister branch inventory (both inventory & inventory_master)
  const handleSearch = async (e) => {
    if (e) e.preventDefault();
    const sq = searchQuery.trim().toLowerCase();
    if (!sq || !db) return;

    setIsSearching(true);
    setHasSearched(true);
    setSearchResults([]);

    try {
      const results = [];
      for (const store of otherBranches) {
        const items = await getBranchCatalog(store.id);
        const matches = items.filter(it =>
          it.itemName.toLowerCase().includes(sq) ||
          it.articleNo.toLowerCase().includes(sq) ||
          it.barcode.toLowerCase().includes(sq)
        );
        const totalQty = matches.reduce((sum, it) => sum + it.qty, 0);
        const sortedVariants = [...matches].sort((a, b) => (b.qty !== a.qty ? b.qty - a.qty : a.size.localeCompare(b.size)));

        results.push({
          storeId: store.id,
          name: store.name,
          distance: store.location || 'Sister Branch',
          qty: totalQty,
          variants: sortedVariants.slice(0, 60)
        });
      }
      setSearchResults(results.sort((a, b) => b.qty - a.qty));
    } catch (err) {
      showNotice('Branch lookup failed: ' + err.message, 'error');
    } finally {
      setIsSearching(false);
    }
  };

  const handleRequestVariant = async (storeId, variant) => {
    if (!db) return;
    const key = `${storeId}:${variant.barcode || variant.articleNo}:${variant.size}`;
    const reqQty = Math.max(1, Number(requestQtyByKey[key] || 1));
    const reqId = `TR-${Math.floor(Math.random() * 90000) + 10000}`;

    try {
      await setDoc(doc(db, 'ibt_requests', reqId), {
        article: variant.itemName || variant.articleNo || searchQuery.trim(),
        articleNo: variant.articleNo || '',
        barcode: variant.barcode || '',
        category: variant.category || resolveTransferCategory(variant),
        color: variant.color || 'Standard',
        size: variant.size || 'Any',
        mrp: Number(variant.mrp || 0),
        items: [{
          barcode: variant.barcode || '',
          articleNo: variant.articleNo || '',
          itemName: variant.itemName || variant.articleNo || searchQuery.trim(),
          color: variant.color || 'Standard',
          size: variant.size || 'Free',
          mrp: Number(variant.mrp || 0),
          qty: reqQty
        }],
        totalQty: reqQty,
        from: storeId,
        to: currentStoreId,
        status: 'requested',
        date: new Date().toISOString(),
        timestamp: Date.now(),
        qty: reqQty
      });
      const storeName = storesList.find(s => s.id === storeId)?.name || storeId;
      showNotice(`Transfer request ${reqId} (${reqQty}x ${variant.size}) sent to ${storeName}`);
      setActiveTab('brought');
    } catch (err) {
      showNotice('Failed to send transfer request: ' + err.message, 'error');
    }
  };

  const handleMarkClearedManually = async (reqId) => {
    if (!db) return;
    try {
      await updateDoc(doc(db, 'ibt_requests', reqId), {
        status: 'received',
        inwardedAt: new Date().toISOString()
      });
      showNotice(`Item ${reqId} marked Returned / Cleared!`);
    } catch (err) {
      showNotice('Update failed: ' + err.message, 'error');
    }
  };

  const handleDispatchTransfer = async (reqId) => {
    if (!db) return;
    try {
      await updateDoc(doc(db, 'ibt_requests', reqId), {
        status: 'dispatched',
        dispatchedAt: new Date().toISOString()
      });
      showNotice(`Gate Pass ${reqId} marked Dispatched!`);
    } catch (err) {
      showNotice('Dispatch failed: ' + err.message, 'error');
    }
  };

  const handleDeleteEntry = async (reqId) => {
    if (!db) return;
    try {
      await deleteDoc(doc(db, 'ibt_requests', reqId));
      showNotice(`Removed ${reqId}`);
    } catch (err) {
      showNotice('Remove failed: ' + err.message, 'error');
    }
  };

  // Outgoing Gate Pass Modal item scan
  const handleAddGatePassItem = async (e) => {
    if (e) e.preventDefault();
    const q = gpScanQuery.trim();
    if (!q) return;

    setGpScanning(true);
    setGpScanError('');

    let matched = null;
    if (API_BASE) {
      try {
        const res = await axios.get(`${API_BASE}/api/inventory/quick-scan?q=${encodeURIComponent(q)}&mode=single`, { timeout: 10000 });
        if (res.data?.success && res.data.variants?.length > 0) {
          const v = res.data.variants[0];
          matched = {
            barcode: v.barcode || q,
            articleNo: v.articleNo || q,
            itemName: v.itemName || 'Cobb Apparel Item',
            color: v.color || 'Standard',
            size: v.size || 'Free',
            mrp: Number(v.mrp || 0),
            qty: 1
          };
        }
      } catch { }
    }

    if (!matched && db) {
      try {
        const ownItems = await getBranchCatalog(currentStoreId);
        const sq = q.toLowerCase();
        const found = ownItems.find(it =>
          it.barcode.toLowerCase() === sq ||
          it.articleNo.toLowerCase() === sq ||
          it.itemName.toLowerCase().includes(sq)
        );
        if (found) matched = { ...found, qty: 1 };
      } catch { }
    }

    if (!matched) {
      setGpScanError(`No item found matching "${q}" in current store inventory.`);
      setGpScanning(false);
      return;
    }

    setGpItems(prev => {
      const idx = prev.findIndex(it => it.barcode && it.barcode === matched.barcode);
      if (idx >= 0) return prev.map((it, i) => i === idx ? { ...it, qty: (it.qty || 1) + 1 } : it);
      return [matched, ...prev];
    });
    setGpScanQuery('');
    setGpScanning(false);
  };

  const handleSubmitGatePass = async () => {
    if (!db || gpItems.length === 0 || gpSubmitting) return;
    setGpSubmitting(true);
    const gpId = `GP-${Math.floor(Math.random() * 90000) + 10000}`;
    const totalQty = gpItems.reduce((s, it) => s + (Number(it.qty) || 1), 0);
    const summaryLabel = gpItems.length === 1
      ? `${gpItems[0].itemName} (${gpItems[0].size})`
      : `${gpItems[0].itemName} + ${gpItems.length - 1} more item(s)`;

    try {
      await setDoc(doc(db, 'ibt_requests', gpId), {
        article: summaryLabel,
        barcode: gpItems[0].barcode || '',
        category: gpItems[0].category || resolveTransferCategory(gpItems[0]),
        size: gpItems.length === 1 ? gpItems[0].size : 'Multi',
        items: gpItems,
        totalQty,
        qty: totalQty,
        from: currentStoreId,
        to: gpTargetStore,
        runnerName: gpRunnerName.trim(),
        notes: gpNotes.trim(),
        status: 'dispatched',
        date: new Date().toISOString(),
        dispatchedAt: new Date().toISOString(),
        timestamp: Date.now()
      });
      showNotice(`Gate Pass ${gpId} created & dispatched (${totalQty} pcs)!`);
      setShowGatePassModal(false);
      setGpItems([]);
      setGpRunnerName('');
      setGpNotes('');
      setGpScanQuery('');
      setActiveTab('brought');
    } catch (err) {
      showNotice('Failed to create Gate Pass: ' + err.message, 'error');
    } finally {
      setGpSubmitting(false);
    }
  };

  const handleShareWhatsApp = (pass) => {
    const text = buildGatePassWhatsAppText(pass, storesList);
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
  };

  const loadRebalancingGaps = useCallback(async (forceRefresh = false) => {
    if (!db || !currentStoreId || !partnerBranchId) return;
    setRebalanceLoading(true);
    try {
      const [curItems, ptrItems] = await Promise.all([
        getBranchCatalog(currentStoreId, { forceRefresh }),
        getBranchCatalog(partnerBranchId, { forceRefresh })
      ]);
      setRebalanceData(computeRebalancingSuggestions(curItems, ptrItems, { minSurplus: 2, limit: 60 }));
    } catch (err) {
      showNotice('Could not scan branch inventory gaps: ' + err.message, 'error');
    } finally {
      setRebalanceLoading(false);
    }
  }, [currentStoreId, partnerBranchId, showNotice]);

  useEffect(() => {
    if (activeTab === 'rebalance') {
      loadRebalancingGaps(false);
    }
  }, [activeTab, loadRebalancingGaps]);

  const handleQueueRebalanceToGatePass = (item) => {
    setGpTargetStore(partnerBranchId);
    setGpItems(prev => {
      const code = normalizeIbtBarcode(item.barcode || item.articleNo);
      if (prev.some(p => normalizeIbtBarcode(p.barcode || p.articleNo) === code && p.size === item.size)) {
        return prev;
      }
      return [{
        barcode: item.barcode || item.articleNo || '',
        articleNo: item.articleNo || '',
        itemName: item.itemName || item.articleNo || 'Garment',
        color: item.color || 'Standard',
        size: item.size || 'Free',
        mrp: Number(item.mrp || 0),
        qty: 1
      }, ...prev];
    });
    setShowGatePassModal(true);
  };

  const filteredRebalanceSuggestions = useMemo(() => {
    const q = rebalanceSearch.trim().toLowerCase();
    return (rebalanceData.suggestions || []).filter(item => {
      if (rebalanceFilter !== 'ALL' && item.direction !== rebalanceFilter) return false;
      if (!q) return true;
      return `${item.articleNo} ${item.itemName} ${item.color} ${item.size} ${item.barcode}`.toLowerCase().includes(q);
    });
  }, [rebalanceData.suggestions, rebalanceFilter, rebalanceSearch]);

  const renderRebalancing = () => {
    const currentLabel = storesList.find(s => s.id === currentStoreId)?.shortName || 'This Branch';
    const partnerLabel = storesList.find(s => s.id === partnerBranchId)?.shortName || 'Sister Branch';
    return (
      <div className="space-y-4">
        <div className={`p-5 rounded-2xl border ${darkMode ? 'bg-[#0d0e12] border-white/10' : 'bg-white border-slate-200'} shadow-sm`}>
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <h2 className={`text-lg font-black flex items-center gap-2 ${darkMode ? 'text-white' : 'text-slate-900'}`}>
                <Sparkles className="w-5 h-5 text-amber-400" />
                <span>Smart Stock Rebalancing ({currentLabel} ↔ {partnerLabel})</span>
              </h2>
              <p className={`text-xs mt-1 ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                Bidirectional size &amp; article gap match: zero-stock sizes with 2+ surplus at the sister branch.
              </p>
            </div>
            <button
              type="button"
              onClick={() => loadRebalancingGaps(true)}
              disabled={rebalanceLoading}
              className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-black text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${rebalanceLoading ? 'animate-spin' : ''}`} />
              <span>{rebalanceLoading ? 'Scanning...' : 'Scan Gaps Now'}</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2">
              {[
                { id: 'ALL', label: `All Gaps (${rebalanceData.bringInCount + rebalanceData.sendOutCount})` },
                { id: 'bring_in', label: `Bring to ${currentLabel} (${rebalanceData.bringInCount})` },
                { id: 'send_out', label: `Send to ${partnerLabel} (${rebalanceData.sendOutCount})` }
              ].map(tab => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setRebalanceFilter(tab.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                    rebalanceFilter === tab.id
                      ? 'bg-red-600 text-white'
                      : (darkMode ? 'bg-white/5 text-slate-300 hover:bg-white/10' : 'bg-slate-100 text-slate-700 hover:bg-slate-200')
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <div className="relative flex-1 min-w-[200px] max-w-xs">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={rebalanceSearch}
                onChange={e => setRebalanceSearch(e.target.value)}
                placeholder="Filter article, size, color..."
                className={`w-full pl-8 pr-3 py-1.5 rounded-xl text-xs border outline-none ${darkMode ? 'bg-black/40 border-white/10 text-white' : 'bg-slate-50 border-slate-200 text-slate-900'}`}
              />
            </div>
          </div>
        </div>

        {rebalanceLoading ? (
          <div className={`p-8 rounded-2xl border text-center text-sm font-bold ${darkMode ? 'bg-[#0d0e12] border-white/10 text-slate-400' : 'bg-white border-slate-200 text-slate-500'}`}>
            Comparing {currentLabel} and {partnerLabel} inventories...
          </div>
        ) : filteredRebalanceSuggestions.length === 0 ? (
          <div className={`p-8 rounded-2xl border text-center text-sm font-bold ${darkMode ? 'bg-[#0d0e12] border-white/10 text-slate-400' : 'bg-white border-slate-200 text-slate-500'}`}>
            No balancing gaps found for this filter.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {filteredRebalanceSuggestions.map(item => {
              const isBringIn = item.direction === 'bring_in';
              return (
                <div
                  key={item.key}
                  className={`p-4 rounded-2xl border flex items-center justify-between gap-3 ${darkMode ? 'bg-[#0d0e12] border-white/10' : 'bg-white border-slate-200'}`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap mb-1">
                      <span className={`px-2 py-0.5 rounded-md text-[10px] font-black uppercase ${
                        isBringIn
                          ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                          : 'bg-sky-500/15 text-sky-400 border border-sky-500/30'
                      }`}>
                        {isBringIn ? `Bring to ${currentLabel}` : `Send to ${partnerLabel}`}
                      </span>
                      <span className="text-[11px] font-mono text-slate-400">{item.articleNo || item.barcode}</span>
                    </div>
                    <p className={`text-sm font-black truncate ${darkMode ? 'text-white' : 'text-slate-900'}`}>
                      {item.itemName}
                    </p>
                    <p className="text-xs text-slate-400 mt-0.5">
                      {item.color} • Size <strong className={darkMode ? 'text-white' : 'text-slate-900'}>{item.size}</strong>
                      {item.mrp > 0 ? ` • ₹${item.mrp.toLocaleString('en-IN')}` : ''}
                    </p>
                    <p className="text-[11px] mt-1 text-slate-400">
                      {currentLabel}: <strong className={isBringIn ? 'text-rose-400' : 'text-emerald-400'}>{item.currentQty}</strong>
                      {' • '}
                      {partnerLabel}: <strong className={isBringIn ? 'text-emerald-400' : 'text-rose-400'}>{item.partnerQty}</strong>
                    </p>
                  </div>

                  {isBringIn ? (
                    <button
                      type="button"
                      onClick={() => handleRequestVariant(partnerBranchId, item)}
                      className="shrink-0 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Request</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleQueueRebalanceToGatePass(item)}
                      className="shrink-0 px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Truck className="w-3.5 h-3.5" />
                      <span>Gate Pass</span>
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  const handlePrintGatePass = (pass) => {
    const fromName = storesList.find(s => s.id === pass.from)?.name || pass.from;
    const toName = storesList.find(s => s.id === pass.to)?.name || pass.to;
    const itemsList = Array.isArray(pass.items) && pass.items.length > 0
      ? pass.items
      : [{ articleNo: pass.articleNo || pass.article, itemName: pass.article, size: pass.size, color: pass.color, barcode: pass.barcode, qty: pass.qty }];

    const rowsHtml = itemsList.map((it, i) => `
      <tr>
        <td style="padding:6px;border:1px solid #ccc;">${i + 1}</td>
        <td style="padding:6px;border:1px solid #ccc;">${it.itemName || it.articleNo || 'Garment'}</td>
        <td style="padding:6px;border:1px solid #ccc;">${it.barcode || '-'}</td>
        <td style="padding:6px;border:1px solid #ccc;">${it.color || '-'} / ${it.size || '-'}</td>
        <td style="padding:6px;border:1px solid #ccc;text-align:right;font-weight:bold;">${it.qty || 1}</td>
      </tr>
    `).join('');

    const win = window.open('', '_blank', 'width=720,height=640');
    if (!win) return;
    win.document.write(`
      <html>
        <head><title>Transfer Slip ${pass.id}</title></head>
        <body style="font-family:sans-serif;padding:24px;color:#111;">
          <h2 style="margin:0 0 4px 0;">COBB APPARELS — INTER-BRANCH TRANSFER SLIP</h2>
          <p style="margin:0 0 16px 0;color:#555;">Ref: <strong>${pass.id}</strong> • Date: ${new Date(pass.date || Date.now()).toLocaleString('en-IN')}</p>
          <div style="display:flex;justify-content:space-between;margin-bottom:16px;padding:10px;background:#f5f5f5;border-radius:6px;">
            <div><strong>From (Source Billing):</strong> ${fromName}</div>
            <div><strong>To (Physically At):</strong> ${toName}</div>
            <div><strong>Status:</strong> ${String(pass.status || '').toUpperCase()}</div>
          </div>
          ${pass.runnerName ? `<p><strong>Runner / Courier:</strong> ${pass.runnerName}</p>` : ''}
          <table style="width:100%;border-collapse:collapse;margin-bottom:16px;font-size:13px;">
            <thead>
              <tr style="background:#eee;">
                <th style="padding:6px;border:1px solid #ccc;text-align:left;">#</th>
                <th style="padding:6px;border:1px solid #ccc;text-align:left;">Article</th>
                <th style="padding:6px;border:1px solid #ccc;text-align:left;">Barcode</th>
                <th style="padding:6px;border:1px solid #ccc;text-align:left;">Color / Size</th>
                <th style="padding:6px;border:1px solid #ccc;text-align:right;">Qty</th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
          <script>window.onload = function() { window.print(); };</script>
        </body>
      </html>
    `);
    win.document.close();
  };

  const handleShareDirectionWhatsApp = (section) => {
    const text = buildDirectionChallanText(section);
    if (!text) return;
    const url = `https://wa.me/?text=${encodeURIComponent(text)}`;
    if (window.electronAPI?.openExternal) {
      window.electronAPI.openExternal(url);
    } else {
      window.open(url, '_blank');
    }
  };

  const handlePrintDirectionChallan = (section) => {
    if (!section || !section.items?.length) return;
    const win = window.open('', '_blank', 'width=800,height=600');
    if (!win) return;
    const rowsHtml = (section.categories || []).map(cat =>
      (cat.subGroups || []).map(sub =>
        (sub.colors || []).map(col => `
          <tr>
            <td style="padding:8px;border-bottom:1px solid #eee;">${cat.category}</td>
            <td style="padding:8px;border-bottom:1px solid #eee;"><strong>${sub.name}</strong></td>
            <td style="padding:8px;border-bottom:1px solid #eee;">${col.color}</td>
            <td style="padding:8px;border-bottom:1px solid #eee;text-align:center;"><strong>${col.totalQty}</strong></td>
            <td style="padding:8px;border-bottom:1px solid #eee;text-align:right;">₹${col.totalMrp.toLocaleString('en-IN')}</td>
          </tr>
        `).join('')
      ).join('')
    ).join('');
    win.document.write(`
      <html>
        <head><title>COBB Transfer Challan — ${section.label}</title></head>
        <body style="font-family:Arial,sans-serif;padding:24px;color:#111;">
          <h2 style="margin:0 0 4px;">COBB ITALY — INTER-BRANCH CHALLAN</h2>
          <p style="margin:0 0 16px;color:#555;font-size:13px;">Route: <strong>${section.label}</strong> • Total: <strong>${section.totalQty} pcs</strong> • Total MRP: <strong>₹${section.totalMrp.toLocaleString('en-IN')}</strong></p>
          <table style="width:100%;border-collapse:collapse;font-size:12px;">
            <thead>
              <tr style="background:#f4f4f5;text-align:left;">
                <th style="padding:8px;">Category</th>
                <th style="padding:8px;">Product / Style</th>
                <th style="padding:8px;">Color</th>
                <th style="padding:8px;text-align:center;">Qty</th>
                <th style="padding:8px;text-align:right;">MRP Value</th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
          <script>window.onload = function() { window.print(); };</script>
        </body>
      </html>
    `);
    win.document.close();
  };

  const renderGroupedTransferList = (items, renderCard, emptyMsg) => {
    const grouped = groupTransfersByDirectionAndCategory(items, {
      pundriId: PUNDRI_STORE_ID,
      nigdhuId: NIGDHU_STORE_ID
    });
    const netBalance = computeIbtNetBalance(items, {
      pundriId: PUNDRI_STORE_ID,
      nigdhuId: NIGDHU_STORE_ID
    });
    const visibleSections = [grouped.pundri_to_nigdhu, grouped.nigdhu_to_pundri, grouped.other]
      .filter(sec => sec.items.length > 0)
      .filter(sec => listDirectionFilter === 'ALL' || sec.id === listDirectionFilter);

    return (
      <div className="space-y-4">
        {items.length > 0 && (
          <div className={`rounded-2xl border p-3 flex flex-wrap items-center justify-between gap-3 ${
            darkMode ? 'bg-white/[0.03] border-white/10' : 'bg-slate-50 border-slate-200'
          }`}>
            <div className="flex flex-wrap items-center gap-4 text-xs">
              <div>
                <span className="text-slate-400 font-semibold">Pundri → Nigdhu: </span>
                <span className="font-black text-emerald-400">{netBalance.pundriToNigdhuQty} pcs</span>
                {netBalance.pundriToNigdhuMrp > 0 && <span className="text-slate-400"> (₹{netBalance.pundriToNigdhuMrp.toLocaleString('en-IN')})</span>}
              </div>
              <div>
                <span className="text-slate-400 font-semibold">Nigdhu → Pundri: </span>
                <span className="font-black text-amber-400">{netBalance.nigdhuToPundriQty} pcs</span>
                {netBalance.nigdhuToPundriMrp > 0 && <span className="text-slate-400"> (₹{netBalance.nigdhuToPundriMrp.toLocaleString('en-IN')})</span>}
              </div>
            </div>
            <div className={`px-2.5 py-1 rounded-xl text-xs font-black ${
              netBalance.netQty === 0
                ? 'bg-slate-500/20 text-slate-300'
                : 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/30'
            }`}>
              Net Balance: {netBalance.summaryLabel}
              {netBalance.netMrp !== 0 ? ` (₹${Math.abs(netBalance.netMrp).toLocaleString('en-IN')})` : ''}
            </div>
          </div>
        )}
        {items.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {[
              { id: 'ALL', label: `All (${items.length})` },
              { id: 'pundri_to_nigdhu', label: `📥 Pundri → Nigdhu (${grouped.pundri_to_nigdhu.totalQty} pcs)` },
              { id: 'nigdhu_to_pundri', label: `📤 Nigdhu → Pundri (${grouped.nigdhu_to_pundri.totalQty} pcs)` }
            ].map(btn => (
              <button
                key={btn.id}
                type="button"
                onClick={() => setListDirectionFilter(btn.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                  listDirectionFilter === btn.id
                    ? 'bg-red-600 text-white'
                    : (darkMode ? 'bg-white/5 text-slate-300 hover:bg-white/10' : 'bg-slate-100 text-slate-700 hover:bg-slate-200')
                }`}
              >
                {btn.label}
              </button>
            ))}
          </div>
        )}

        {visibleSections.length === 0 ? (
          <div className="py-12 text-center text-sm text-slate-500">{emptyMsg}</div>
        ) : (
          <div className="space-y-6">
            {visibleSections.map(section => {
              const isPundriToNigdhu = section.id === 'pundri_to_nigdhu';
              return (
                <div
                  key={section.id}
                  className={`rounded-2xl border p-4 space-y-4 ${
                    isPundriToNigdhu
                      ? (darkMode ? 'bg-emerald-950/10 border-emerald-500/25' : 'bg-emerald-50/40 border-emerald-200')
                      : (darkMode ? 'bg-amber-950/10 border-amber-500/25' : 'bg-amber-50/40 border-amber-200')
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-white/10">
                    <div className="flex items-center gap-2">
                      <span className={`px-2.5 py-1 rounded-lg text-xs font-black ${
                        isPundriToNigdhu ? 'bg-emerald-500/20 text-emerald-400' : 'bg-amber-500/20 text-amber-400'
                      }`}>
                        {section.label}
                      </span>
                      <span className="text-xs font-bold text-slate-400">
                        {section.items.length} entr{section.items.length === 1 ? 'y' : 'ies'} • {section.totalQty} pcs
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {section.totalMrp > 0 && (
                        <span className={`text-xs font-black ${darkMode ? 'text-slate-200' : 'text-slate-800'}`}>
                          Total MRP: ₹{section.totalMrp.toLocaleString('en-IN')}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => handleShareDirectionWhatsApp(section)}
                        className="px-2.5 py-1 rounded-lg bg-emerald-600/90 hover:bg-emerald-500 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                        title={`Share ${section.label} challan on WhatsApp`}
                      >
                        <Share2 className="w-3 h-3" />
                        <span>WhatsApp</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handlePrintDirectionChallan(section)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer ${
                          darkMode ? 'bg-white/10 hover:bg-white/20 text-white' : 'bg-slate-200 hover:bg-slate-300 text-slate-800'
                        }`}
                        title={`Print ${section.label} transfer slip`}
                      >
                        <Printer className="w-3 h-3" />
                        <span>Print Slip</span>
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2">
                    {section.categories.map(catGroup => {
                      const catKey = `${section.id}::${catGroup.category}`;
                      const isCatOpen = Boolean(expandedGroups[catKey]);
                      return (
                        <div
                          key={catKey}
                          className={`rounded-xl border overflow-hidden ${
                            darkMode ? 'bg-black/25 border-white/10' : 'bg-white/80 border-slate-200'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => toggleGroupKey(catKey)}
                            className={`w-full flex items-center justify-between px-3 py-2.5 text-left transition-colors cursor-pointer ${
                              darkMode ? 'hover:bg-white/5' : 'hover:bg-slate-50'
                            }`}
                          >
                            <span className={`text-xs font-black uppercase tracking-wider flex items-center gap-2 ${darkMode ? 'text-slate-100' : 'text-slate-800'}`}>
                              {isCatOpen ? <ChevronDown className="w-4 h-4 text-red-400 shrink-0" /> : <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />}
                              <Layers className="w-3.5 h-3.5 text-red-400 shrink-0" />
                              <span>{catGroup.category}</span>
                            </span>
                            <span className="text-[11px] font-bold text-slate-400">
                              {catGroup.totalQty} pcs{catGroup.totalMrp > 0 ? ` • ₹${catGroup.totalMrp.toLocaleString('en-IN')}` : ''}
                            </span>
                          </button>

                          {isCatOpen && (
                            <div className="px-3 pb-3 pt-1 space-y-1.5 border-t border-white/10">
                              {(catGroup.subGroups || []).map(subGroup => {
                                const subKey = `${catKey}::${subGroup.name}`;
                                const isSubOpen = Boolean(expandedGroups[subKey]);
                                return (
                                  <div
                                    key={subKey}
                                    className={`rounded-lg border overflow-hidden ${
                                      darkMode ? 'bg-white/[0.03] border-white/10' : 'bg-slate-50/80 border-slate-200'
                                    }`}
                                  >
                                    <button
                                      type="button"
                                      onClick={() => toggleGroupKey(subKey)}
                                      className={`w-full flex items-center justify-between px-2.5 py-2 text-left transition-colors cursor-pointer ${
                                        darkMode ? 'hover:bg-white/5' : 'hover:bg-slate-100'
                                      }`}
                                    >
                                      <span className={`text-xs font-extrabold flex items-center gap-1.5 ${darkMode ? 'text-amber-300' : 'text-amber-700'}`}>
                                        {isSubOpen ? <ChevronDown className="w-3.5 h-3.5 shrink-0" /> : <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />}
                                        <span>{subGroup.name}</span>
                                      </span>
                                      <span className="text-[11px] font-bold text-slate-400">
                                        {subGroup.totalQty} pcs{subGroup.totalMrp > 0 ? ` • ₹${subGroup.totalMrp.toLocaleString('en-IN')}` : ''}
                                      </span>
                                    </button>

                                    {isSubOpen && (
                                      <div className="px-2.5 pb-2.5 pt-1 space-y-1.5 border-t border-white/10">
                                        {(subGroup.colors || []).map(colorGroup => {
                                          const colorKey = `${subKey}::${colorGroup.color}`;
                                          const isColorOpen = Boolean(expandedGroups[colorKey]);
                                          return (
                                            <div
                                              key={colorKey}
                                              className={`rounded-lg border overflow-hidden ${
                                                darkMode ? 'bg-black/25 border-white/10' : 'bg-white border-slate-200'
                                              }`}
                                            >
                                              <button
                                                type="button"
                                                onClick={() => toggleGroupKey(colorKey)}
                                                className={`w-full flex items-center justify-between px-2.5 py-1.5 text-left transition-colors cursor-pointer ${
                                                  darkMode ? 'hover:bg-white/5' : 'hover:bg-slate-50'
                                                }`}
                                              >
                                                <span className={`inline-flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wide ${
                                                  darkMode ? 'text-slate-200' : 'text-slate-700'
                                                }`}>
                                                  {isColorOpen ? <ChevronDown className="w-3 h-3 shrink-0" /> : <ChevronRight className="w-3 h-3 text-slate-400 shrink-0" />}
                                                  <span>🎨 {colorGroup.color}</span>
                                                </span>
                                                <span className="text-[11px] font-bold text-slate-400">
                                                  {colorGroup.totalQty} pcs{colorGroup.totalMrp > 0 ? ` • ₹${colorGroup.totalMrp.toLocaleString('en-IN')}` : ''}
                                                </span>
                                              </button>

                                              {isColorOpen && (
                                                <div className="p-2 pt-1.5 space-y-2 border-t border-white/10">
                                                  {colorGroup.items.map(renderCard)}
                                                </div>
                                              )}
                                            </div>
                                          );
                                        })}
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  const renderBroughtAndSent = () => (
    <div className="space-y-6">
      {/* Fast Scan & Direction Panel */}
      <div className={`p-6 rounded-2xl border ${darkMode ? 'bg-[#0d0e12] border-white/10' : 'bg-white border-slate-200'} shadow-sm`}>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h2 className={`text-xl font-black flex items-center gap-2 ${darkMode ? 'text-white' : 'text-slate-900'}`}>
              <ArrowLeftRight className="w-5 h-5 text-red-500" />
              <span>Scan Inter-Branch Articles</span>
            </h2>
            <p className={`text-xs mt-1 ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>
              Scan items brought from or sent to another branch. They <strong>auto-clear</strong> as soon as billed in the source branch POS.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={async () => {
                setIsCheckingPos(true);
                await reconcileActiveWithSales(salesByStore, true);
                setIsCheckingPos(false);
              }}
              disabled={isCheckingPos}
              className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-white/10 text-xs font-bold text-slate-200 flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isCheckingPos ? 'animate-spin' : ''}`} />
              <span>Sync POS Now</span>
            </button>
            <button
              type="button"
              onClick={() => handleOpenReturnModal(null)}
              disabled={activeItems.length === 0}
              className="px-3.5 py-2 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-xs font-bold text-emerald-300 flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
              title="Scan or paste barcodes of items brought back to match against sent transfers"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Match Returned</span>
            </button>
            <button
              type="button"
              onClick={() => setShowGatePassModal(true)}
              className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl text-xs flex items-center gap-1.5 cursor-pointer"
            >
              <Truck className="w-3.5 h-3.5" /> Multi-Item Gate Pass
            </button>
          </div>
        </div>

        {/* Direction Switcher */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4">
          <button
            type="button"
            onClick={() => { setTransferDirection('brought_in'); setScanError(''); setUnfoundCandidate(null); }}
            className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
              transferDirection === 'brought_in'
                ? 'bg-emerald-500/15 border-emerald-500 text-emerald-300 shadow-lg shadow-emerald-500/10'
                : 'bg-black/30 border-white/10 text-slate-400 hover:text-white'
            }`}
          >
            <div className="text-xs font-black uppercase tracking-wider">📥 Brought FROM {storesList.find(s => s.id === partnerBranchId)?.shortName || 'Other Branch'}</div>
            <div className="text-[11px] opacity-80 mt-0.5">
              Items brought here • Auto-removes once billed in {storesList.find(s => s.id === partnerBranchId)?.shortName || 'source'} POS
            </div>
          </button>

          <button
            type="button"
            onClick={() => { setTransferDirection('sent_out'); setScanError(''); setUnfoundCandidate(null); }}
            className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
              transferDirection === 'sent_out'
                ? 'bg-amber-500/15 border-amber-500 text-amber-300 shadow-lg shadow-amber-500/10'
                : 'bg-black/30 border-white/10 text-slate-400 hover:text-white'
            }`}
          >
            <div className="text-xs font-black uppercase tracking-wider">📤 Sent TO {storesList.find(s => s.id === partnerBranchId)?.shortName || 'Other Branch'}</div>
            <div className="text-[11px] opacity-80 mt-0.5">
              Items taken from here • Auto-removes once billed in {storesList.find(s => s.id === currentStoreId)?.shortName || 'this'} POS
            </div>
          </button>
        </div>

        {/* Scanner Form */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            addBroughtBarcode(scanInput, false);
          }}
          className="flex flex-wrap sm:flex-nowrap gap-2.5"
        >
          <div className="relative flex-1 min-w-[200px]">
            <ScanLine className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder={`Scan barcode (${sourceStoreName} → ${destStoreName}) and press Enter...`}
              value={scanInput}
              onChange={(e) => { setScanInput(e.target.value); setScanError(''); setUnfoundCandidate(null); }}
              className={`w-full pl-10 pr-4 py-3 rounded-xl border focus:outline-none focus:ring-2 focus:ring-red-600 text-sm font-medium ${
                darkMode ? 'bg-[#08080a] border-white/15 text-white' : 'bg-slate-50 border-slate-200 text-slate-900'
              }`}
            />
          </div>
          <button
            type="button"
            onClick={startCamera}
            className="px-4 py-3 bg-amber-500 hover:bg-amber-400 text-black font-black rounded-xl text-xs flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <Camera className="w-4 h-4" /> Scan Camera
          </button>
          <button
            type="submit"
            disabled={isAddingScan || !scanInput.trim()}
            className="px-5 py-3 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white font-bold rounded-xl text-sm flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <Plus className="w-4 h-4" /> {isAddingScan ? 'Adding...' : 'Add Article'}
          </button>
        </form>

        {scanError && (
          <div className="mt-3 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs font-bold flex flex-wrap items-center justify-between gap-2">
            <span>{scanError}</span>
            {unfoundCandidate && (
              <button
                type="button"
                onClick={() => addBroughtBarcode(unfoundCandidate, true)}
                className="px-3 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold cursor-pointer"
              >
                Add "{unfoundCandidate}" Anyway
              </button>
            )}
          </div>
        )}
      </div>

      {/* Active Brought / Sent Items List */}
      <div className={`p-6 rounded-2xl border ${darkMode ? 'bg-[#000000] border-white/10' : 'bg-white border-slate-200'} shadow-sm`}>
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className={`text-lg font-black ${darkMode ? 'text-white' : 'text-slate-900'}`}>
              Active Brought / Sent Stock ({activeItems.length})
            </h3>
            <p className="text-xs text-slate-400">
              Automatically clears when billed in the source branch POS.
            </p>
          </div>
        </div>

        {renderGroupedTransferList(
          activeItems,
          (tr) => {
            const fromLabel = storesList.find(s => s.id === tr.from)?.shortName || tr.from;
            const toLabel = storesList.find(s => s.id === tr.to)?.shortName || tr.to;
            const isBroughtHere = tr.to === currentStoreId;
            return (
              <div key={tr.id} className={`p-4 rounded-xl border flex flex-col md:flex-row gap-3 items-start md:items-center justify-between ${darkMode ? 'bg-[#0a0a0a] border-white/10' : 'bg-white border-slate-200'}`}>
                <div className="flex items-start gap-3">
                  <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                    isBroughtHere ? 'bg-emerald-500/15 text-emerald-400' : 'bg-amber-500/15 text-amber-400'
                  }`}>
                    <Package className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 className={`font-bold text-sm ${darkMode ? 'text-white' : 'text-slate-900'}`}>{tr.article}</h4>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-700/40 text-slate-300 border border-white/10">
                        {resolveTransferCategory(tr)}
                      </span>
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                        isBroughtHere ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30' : 'bg-amber-500/15 text-amber-400 border border-amber-500/30'
                      }`}>
                        {fromLabel} → {toLabel}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs font-mono mt-1 text-slate-400">
                      {tr.barcode && <span>{tr.barcode}</span>}
                      <span>• Size {tr.size || 'Free'}</span>
                      {tr.color && <span>• {tr.color}</span>}
                      {tr.mrp > 0 && <span>• MRP ₹{Number(tr.mrp).toLocaleString('en-IN')}</span>}
                      <span>• Qty: {tr.totalQty || tr.qty || 1}</span>
                    </div>
                    <div className="text-[11px] text-blue-400 mt-1 flex items-center gap-1">
                      <Clock className="w-3 h-3" /> Auto-clears once billed in {fromLabel} POS
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleShareWhatsApp(tr)}
                    className="px-2.5 py-1.5 bg-emerald-600/15 hover:bg-emerald-600/25 text-emerald-400 border border-emerald-500/30 font-bold rounded-lg text-xs flex items-center gap-1 cursor-pointer"
                  >
                    <Share2 className="w-3.5 h-3.5" /> WhatsApp
                  </button>
                  <button
                    type="button"
                    onClick={() => handlePrintGatePass(tr)}
                    className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-white/10 font-bold rounded-lg text-xs flex items-center gap-1 cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" /> Print
                  </button>
                  {tr.status === 'requested' && tr.from === currentStoreId && (
                    <button
                      type="button"
                      onClick={() => handleDispatchTransfer(tr.id)}
                      className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-lg text-xs cursor-pointer"
                    >
                      Dispatch
                    </button>
                  )}
                  {Array.isArray(tr.items) && tr.items.length > 0 && (
                    <button
                      type="button"
                      onClick={() => handleOpenReturnModal(tr.id)}
                      className="px-2.5 py-1.5 bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 font-bold rounded-lg text-xs flex items-center gap-1 cursor-pointer"
                      title="Scan only the items brought back from this Gate Pass"
                    >
                      <ScanLine className="w-3.5 h-3.5" /> Match Return
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleMarkClearedManually(tr.id)}
                    className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg text-xs flex items-center gap-1 cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" /> Returned / Clear
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteEntry(tr.id)}
                    className="p-1.5 text-rose-400 hover:bg-rose-500/15 rounded-lg cursor-pointer"
                    title="Delete entry"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          },
          'No active articles brought from or sent to sister branches. Scan a barcode above to add!'
        )}
      </div>
    </div>
  );

  const renderLookup = () => (
    <div className={`p-6 rounded-2xl border ${darkMode ? 'bg-[#0d0e12] border-white/10' : 'bg-white border-slate-200'} shadow-sm`}>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div>
          <h2 className={`text-xl font-black flex items-center gap-1 ${darkMode ? 'text-white' : 'text-slate-900'}`}>
            <span>COB</span><span className="text-red-600">B</span>
            <span className="ml-1 font-extrabold">Live Branch Stock Lookup</span>
          </h2>
          <p className={`text-sm mt-1 ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>
            Search sister branch inventory by barcode, article number, or product name.
          </p>
        </div>
      </div>

      <form onSubmit={handleSearch} className="flex gap-3 mb-8">
        <div className="relative flex-1">
          <Search className="w-5 h-5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            placeholder="Scan Barcode, Article No (e.g. CSH-101), or Name..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className={`w-full pl-10 pr-4 py-3 rounded-xl border focus:outline-none focus:ring-2 focus:ring-red-600 font-medium ${
              darkMode ? 'bg-[#08080a] border-white/10 text-white' : 'bg-slate-50 border-slate-200 text-slate-900'
            }`}
          />
        </div>
        <button
          type="submit"
          disabled={isSearching || !searchQuery.trim()}
          className="px-6 py-3 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white font-bold rounded-xl transition-colors shadow-lg shadow-red-600/30 cursor-pointer"
        >
          {isSearching ? 'Checking...' : 'Find Stock'}
        </button>
      </form>

      {hasSearched && searchResults.length > 0 && (
        <div className="space-y-6">
          {searchResults.map(res => (
            <div key={res.storeId} className={`p-5 rounded-2xl border ${darkMode ? 'bg-[#0a0a0a] border-white/10' : 'bg-slate-50 border-slate-200'}`}>
              <div className="flex flex-wrap justify-between items-center gap-3 pb-4 border-b border-white/10">
                <div>
                  <h4 className={`text-lg font-bold ${darkMode ? 'text-white' : 'text-slate-900'}`}>{res.name}</h4>
                  <span className="text-xs text-slate-500 flex items-center gap-1 mt-0.5"><MapPin className="w-3 h-3" /> {res.distance}</span>
                </div>
                <div className={`px-3 py-1.5 rounded-lg font-black text-sm ${res.qty > 0 ? 'bg-emerald-500/15 text-emerald-500' : 'bg-red-500/15 text-red-500'}`}>
                  {res.qty} Units Available
                </div>
              </div>

              {res.variants.length === 0 ? (
                <p className="text-sm text-slate-500 pt-4">No matching articles found at {res.name}.</p>
              ) : (
                <div className="mt-4 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="text-slate-400 border-b border-white/10">
                        <th className="py-2 pr-3">Article / Name</th>
                        <th className="py-2 pr-3">Barcode</th>
                        <th className="py-2 pr-3">Color</th>
                        <th className="py-2 pr-3">Size</th>
                        <th className="py-2 pr-3">MRP</th>
                        <th className="py-2 pr-3">Stock</th>
                        <th className="py-2 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {res.variants.map((v, idx) => {
                        const key = `${res.storeId}:${v.barcode || v.articleNo}:${v.size}`;
                        const reqQty = requestQtyByKey[key] ?? 1;
                        return (
                          <tr key={`${key}-${idx}`} className={darkMode ? 'text-slate-200' : 'text-slate-800'}>
                            <td className="py-2.5 pr-3">
                              <div className="font-bold">{v.itemName}</div>
                              {v.articleNo && <div className="text-[11px] text-slate-500 font-mono">{v.articleNo}</div>}
                            </td>
                            <td className="py-2.5 pr-3 font-mono text-[11px]">{v.barcode || '-'}</td>
                            <td className="py-2.5 pr-3">{v.color}</td>
                            <td className="py-2.5 pr-3 font-bold">{v.size}</td>
                            <td className="py-2.5 pr-3">₹{v.mrp.toLocaleString('en-IN')}</td>
                            <td className="py-2.5 pr-3">
                              <span className={`px-2 py-0.5 rounded font-bold ${v.qty > 0 ? 'bg-emerald-500/15 text-emerald-400' : 'bg-slate-700/40 text-slate-500'}`}>
                                {v.qty}
                              </span>
                            </td>
                            <td className="py-2.5 text-right">
                              {v.qty > 0 ? (
                                <div className="inline-flex items-center gap-1.5">
                                  <input
                                    type="number"
                                    min="1"
                                    max={v.qty}
                                    value={reqQty}
                                    onChange={(e) => setRequestQtyByKey(prev => ({ ...prev, [key]: Math.max(1, Number(e.target.value) || 1) }))}
                                    className="w-12 px-1.5 py-1 rounded border border-white/15 bg-black/40 text-center text-xs"
                                    aria-label={`Quantity for ${v.barcode || v.articleNo}`}
                                  />
                                  <button
                                    type="button"
                                    onClick={() => handleRequestVariant(res.storeId, v)}
                                    className="px-2.5 py-1.5 bg-red-600 hover:bg-red-700 text-white font-bold rounded-lg text-[11px] inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    <Truck className="w-3 h-3" /> Request
                                  </button>
                                </div>
                              ) : (
                                <span className="text-[11px] text-slate-500">Out of Stock</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );

  const renderHistory = () => (
    <div className={`p-6 rounded-2xl border ${darkMode ? 'bg-[#000000] border-white/10' : 'bg-white border-slate-200'} shadow-sm`}>
      <div className="mb-6">
        <h2 className={`text-xl font-black ${darkMode ? 'text-white' : 'text-slate-900'}`}>Billed & Cleared Transfers</h2>
        <p className={`text-sm ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>
          Items automatically removed after billing in source POS, or manually cleared/returned.
        </p>
      </div>

      {renderGroupedTransferList(
        historyItems,
        (tr) => {
          const fromLabel = storesList.find(s => s.id === tr.from)?.shortName || tr.from;
          const toLabel = storesList.find(s => s.id === tr.to)?.shortName || tr.to;
          return (
            <div key={tr.id} className={`p-4 rounded-xl border flex flex-col md:flex-row gap-3 items-start md:items-center justify-between ${darkMode ? 'bg-[#0a0a0a] border-white/10' : 'bg-white border-slate-200'}`}>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h4 className={`font-bold text-sm ${darkMode ? 'text-white' : 'text-slate-900'}`}>{tr.article}</h4>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-700/40 text-slate-300 border border-white/10">
                    {resolveTransferCategory(tr)}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs font-mono mt-1 text-slate-500">
                  <span>{tr.id}</span>
                  {tr.barcode && <span>• {tr.barcode}</span>}
                  <span>• Size {tr.size || 'Any'}</span>
                  <span>• {fromLabel} → {toLabel}</span>
                </div>
              </div>
              <div className="flex flex-col items-start md:items-end gap-1">
                {tr.status === 'billed' ? (
                  <>
                    <span className="px-3 py-1.5 rounded-lg bg-emerald-500/15 text-emerald-400 font-bold text-xs border border-emerald-500/30">
                      ✅ Auto-Cleared • Billed at {fromLabel} {tr.billedInBillNo ? `(#${tr.billedInBillNo})` : ''}
                    </span>
                    {tr.billedAt && (
                      <span className="text-[11px] font-semibold text-slate-400 px-1">
                        🕒 Billed on {new Date(tr.billedAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true })}
                      </span>
                    )}
                  </>
                ) : (
                  <span className="px-3 py-1.5 rounded-lg bg-slate-700/40 text-slate-300 font-bold text-xs border border-white/10 uppercase">
                    {tr.status}
                  </span>
                )}
              </div>
            </div>
          );
        },
        'No billed or cleared transfer history yet.'
      )}
    </div>
  );

  return (
    <div className="max-w-6xl mx-auto space-y-6 pb-20">
      {toast && (
        <div className={`fixed bottom-5 right-5 z-50 px-4 py-3 rounded-xl font-bold text-sm shadow-xl border ${
          toast.type === 'error'
            ? 'bg-rose-950 text-rose-200 border-rose-500/40'
            : 'bg-emerald-950 text-emerald-200 border-emerald-500/40'
        }`}>
          {toast.msg}
        </div>
      )}

      {/* Tab Header */}
      <div className={`p-4 rounded-2xl flex flex-wrap items-center justify-between gap-4 shadow-sm border ${darkMode ? 'bg-[#0d0e12] border-white/10' : 'bg-white border-slate-200'}`}>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('brought')}
            className={`px-4 py-2 rounded-xl font-bold text-sm transition-colors flex items-center gap-2 cursor-pointer ${activeTab === 'brought' ? 'bg-red-600 text-white shadow-md shadow-red-600/30' : (darkMode ? 'text-zinc-400 hover:text-white hover:bg-white/5' : 'text-slate-600 hover:bg-slate-100')}`}
          >
            <ArrowLeftRight className="w-4 h-4" />
            <span>Brought / Sent Stock</span>
            <span className="px-2 py-0.5 rounded-full bg-black/30 text-white text-[11px] font-black">
              {activeItems.length}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('lookup')}
            className={`px-4 py-2 rounded-xl font-bold text-sm transition-colors cursor-pointer ${activeTab === 'lookup' ? 'bg-red-600 text-white shadow-md shadow-red-600/30' : (darkMode ? 'text-zinc-400 hover:text-white hover:bg-white/5' : 'text-slate-600 hover:bg-slate-100')}`}
          >
            Live Lookup
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('rebalance')}
            className={`px-4 py-2 rounded-xl font-bold text-sm transition-colors flex items-center gap-1.5 cursor-pointer ${activeTab === 'rebalance' ? 'bg-red-600 text-white shadow-md shadow-red-600/30' : (darkMode ? 'text-zinc-400 hover:text-white hover:bg-white/5' : 'text-slate-600 hover:bg-slate-100')}`}
          >
            <Sparkles className="w-4 h-4" />
            <span>Smart Rebalancing</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('history')}
            className={`px-4 py-2 rounded-xl font-bold text-sm transition-colors flex items-center gap-2 cursor-pointer ${activeTab === 'history' ? 'bg-red-600 text-white shadow-md shadow-red-600/30' : (darkMode ? 'text-zinc-400 hover:text-white hover:bg-white/5' : 'text-slate-600 hover:bg-slate-100')}`}
          >
            <History className="w-4 h-4" /> Billed / History ({historyItems.length})
          </button>
        </div>
      </div>

      {activeTab === 'brought' && renderBroughtAndSent()}
      {activeTab === 'lookup' && renderLookup()}
      {activeTab === 'rebalance' && renderRebalancing()}
      {activeTab === 'history' && renderHistory()}

      {/* Camera Scanner Overlay */}
      {isCameraOpen && (
        <div className="fixed inset-0 z-50 bg-black/95 flex flex-col justify-between">
          <div className="p-4 bg-slate-900 border-b border-white/10 flex items-center justify-between text-white">
            <div className="font-bold text-sm flex items-center gap-2">
              <Camera className="w-4 h-4 text-amber-400" />
              <span>Scan Inter-Branch Barcode ({sourceStoreName} → {destStoreName})</span>
            </div>
            <button type="button" onClick={stopCamera} className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex-1 flex flex-col items-center justify-center p-4 relative">
            <div
              id={cameraContainerId}
              style={{ width: '100%', minHeight: '300px', maxWidth: '480px' }}
              className="rounded-2xl overflow-hidden [&_video]:w-full [&_video]:h-full [&_video]:object-cover [&>#qr-shaded-region]:hidden"
            />
            {cameraError && (
              <div className="mt-4 p-3 rounded-xl bg-rose-950 border border-rose-500/40 text-rose-200 text-xs font-bold max-w-md text-center">
                {cameraError}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Outgoing Multi-Item Gate Pass Modal */}
      {showGatePassModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className={`w-full max-w-2xl rounded-2xl border shadow-2xl overflow-hidden ${darkMode ? 'bg-[#0d0e12] border-white/15 text-white' : 'bg-white border-slate-200 text-slate-900'}`}>
            <div className="p-5 border-b border-white/10 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Layers className="w-5 h-5 text-blue-500" />
                <h3 className="text-lg font-black">Generate Outgoing Gate Pass</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowGatePassModal(false)}
                className="p-1.5 rounded-lg hover:bg-white/10 cursor-pointer"
                aria-label="Close Gate Pass Modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-bold text-slate-400 block mb-1">Send To Branch</label>
                  <select
                    value={gpTargetStore}
                    onChange={(e) => setGpTargetStore(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-white/15 bg-black/40 text-sm"
                  >
                    {otherBranches.map(b => (
                      <option key={b.id} value={b.id}>{b.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-400 block mb-1">Courier / Runner Name (Optional)</label>
                  <input
                    type="text"
                    placeholder="e.g. Raju / Self Courier"
                    value={gpRunnerName}
                    onChange={(e) => setGpRunnerName(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-white/15 bg-black/40 text-sm"
                  />
                </div>
              </div>

              <form onSubmit={handleAddGatePassItem} className="flex gap-2">
                <input
                  type="text"
                  placeholder="Scan barcode or article no from this store..."
                  value={gpScanQuery}
                  onChange={(e) => setGpScanQuery(e.target.value)}
                  className="flex-1 px-3 py-2.5 rounded-xl border border-white/15 bg-black/40 text-sm"
                />
                <button
                  type="submit"
                  disabled={gpScanning || !gpScanQuery.trim()}
                  className="px-4 py-2.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-bold rounded-xl text-sm flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4" /> {gpScanning ? 'Adding...' : 'Add Item'}
                </button>
              </form>

              {gpScanError && (
                <div className="text-xs font-bold text-rose-400 bg-rose-500/10 border border-rose-500/30 rounded-xl px-3 py-2">
                  {gpScanError}
                </div>
              )}

              <div className="space-y-2">
                {gpItems.length === 0 ? (
                  <p className="text-xs text-slate-500 text-center py-6 border border-dashed border-white/10 rounded-xl">
                    Scan or add items above to include them in this Gate Pass.
                  </p>
                ) : (
                  gpItems.map((it, idx) => (
                    <div key={`${it.barcode}-${idx}`} className="flex items-center justify-between gap-3 p-3 rounded-xl bg-white/5 border border-white/10 text-xs">
                      <div>
                        <div className="font-bold">{it.itemName}</div>
                        <div className="text-slate-400 font-mono">{it.barcode} • {it.color} • Size {it.size}</div>
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min="1"
                          value={it.qty}
                          onChange={(e) => {
                            const val = Math.max(1, Number(e.target.value) || 1);
                            setGpItems(prev => prev.map((row, i) => i === idx ? { ...row, qty: val } : row));
                          }}
                          className="w-14 px-2 py-1 rounded border border-white/15 bg-black/40 text-center"
                        />
                        <button
                          type="button"
                          onClick={() => setGpItems(prev => prev.filter((_, i) => i !== idx))}
                          className="p-1.5 text-rose-400 hover:bg-rose-500/15 rounded-lg cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>

              <div>
                <label className="text-xs font-bold text-slate-400 block mb-1">Notes (Optional)</label>
                <input
                  type="text"
                  placeholder="Any packing or urgent customer order notes..."
                  value={gpNotes}
                  onChange={(e) => setGpNotes(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-white/15 bg-black/40 text-sm"
                />
              </div>
            </div>

            <div className="p-5 border-t border-white/10 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowGatePassModal(false)}
                className="px-4 py-2 rounded-xl border border-white/15 text-sm font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSubmitGatePass}
                disabled={gpItems.length === 0 || gpSubmitting}
                className="px-5 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-bold rounded-xl text-sm cursor-pointer"
              >
                {gpSubmitting ? 'Creating...' : `Dispatch Gate Pass (${gpItems.reduce((s, it) => s + (Number(it.qty) || 1), 0)} pcs)`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SCAN-TO-MATCH RETURN MODAL */}
      {showReturnModal && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className={`w-full max-w-2xl rounded-2xl border shadow-2xl overflow-hidden ${darkMode ? 'bg-[#121216] border-white/10 text-white' : 'bg-white border-slate-200 text-slate-900'}`}>
            <div className="p-5 border-b border-white/10 flex items-center justify-between">
              <div>
                <h3 className="font-bold text-lg flex items-center gap-2">
                  <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                  Match Returned / Brought Back Items
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  {returnScopePassId
                    ? `Matching against Gate Pass ${returnScopePassId}. Unscanned pieces remain active.`
                    : 'Scan or paste barcodes you brought back. Only matched pieces are marked returned.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowReturnModal(false)}
                className="p-1.5 rounded-lg hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 max-h-[70vh] overflow-y-auto">
              <form onSubmit={handleAddReturnBarcodes} className="flex gap-2">
                <input
                  type="text"
                  autoFocus
                  placeholder="Scan barcode or paste multiple (comma / space / newline)..."
                  value={returnScanInput}
                  onChange={(e) => setReturnScanInput(e.target.value)}
                  className="flex-1 px-3 py-2.5 rounded-xl border border-white/15 bg-black/40 text-sm font-mono outline-none focus:border-emerald-500"
                />
                <button
                  type="submit"
                  className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs cursor-pointer"
                >
                  Match Barcode
                </button>
              </form>

              <div className="grid grid-cols-3 gap-2.5 text-center">
                <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25">
                  <div className="text-lg font-black text-emerald-400">{returnPreview.matched.length}</div>
                  <div className="text-[11px] text-slate-400">Matched to Return</div>
                </div>
                <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/25">
                  <div className="text-lg font-black text-amber-400">{returnPreview.unmatched.length}</div>
                  <div className="text-[11px] text-slate-400">Not in Active IBT</div>
                </div>
                <div className="p-3 rounded-xl bg-blue-500/10 border border-blue-500/25">
                  <div className="text-lg font-black text-blue-400">{returnPreview.updates.length}</div>
                  <div className="text-[11px] text-slate-400">IBT Records Updated</div>
                </div>
              </div>

              {returnPreview.matched.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-xs font-bold text-emerald-400 uppercase tracking-wider">Matched Items</div>
                  <div className="max-h-44 overflow-y-auto space-y-1.5">
                    {returnPreview.matched.map((m, idx) => (
                      <div key={`${m.passId}-${m.barcode}-${idx}`} className="flex items-center justify-between px-3 py-2 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-xs">
                        <div>
                          <span className="font-bold">{m.article}</span>
                          <span className="text-slate-400 font-mono ml-2">{m.barcode} • {m.color} • {m.size}</span>
                        </div>
                        <span className="text-[10px] font-bold text-emerald-300">{m.passId}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {returnPreview.unmatched.length > 0 && (
                <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 text-xs">
                  <div className="font-bold text-amber-300 mb-1">Unmatched Barcodes (not open in IBT):</div>
                  <div className="font-mono text-amber-200">{returnPreview.unmatched.join(', ')}</div>
                </div>
              )}
            </div>

            <div className="p-5 border-t border-white/10 flex justify-between items-center gap-2">
              {returnScannedCodes.length > 0 ? (
                <button
                  type="button"
                  onClick={() => setReturnScannedCodes([])}
                  className="px-3 py-2 rounded-xl border border-white/15 text-xs font-bold text-slate-300 hover:bg-white/10 cursor-pointer"
                >
                  Clear Scanned
                </button>
              ) : <span />}
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setShowReturnModal(false)}
                  className="px-4 py-2 rounded-xl border border-white/15 text-sm font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirmReturnMatch}
                  disabled={returnPreview.updates.length === 0 || returnSubmitting}
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold rounded-xl text-sm cursor-pointer"
                >
                  {returnSubmitting ? 'Updating...' : `Confirm Return Match (${returnPreview.matched.length} pcs)`}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

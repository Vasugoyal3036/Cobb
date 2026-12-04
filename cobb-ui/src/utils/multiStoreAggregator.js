import { doc, getDoc } from 'firebase/firestore';
import { PUNDRI_STORE_ID, NIGDHU_STORE_ID, getStoreMeta } from './storeTarget';

export const ALL_CHAIN_STORE_IDS = [PUNDRI_STORE_ID, NIGDHU_STORE_ID];

const OVERVIEW_BUCKETS = ['today', 'yesterday', 'thisWeek', 'lastWeek', 'thisMonth', 'lastMonth'];
const SUM_KEYS = [
  'TotalSales',
  'GrossSales',
  'NetSales',
  'BillCount',
  'TotalBills',
  'CashAmount',
  'UPIAmount',
  'CardAmount',
  'TotalItems',
  'TotalUnits',
  'DiscountAmount',
  'Target',
];

export function unwrapDocArray(data) {
  if (!data) return [];
  if (Array.isArray(data)) return data;
  if (Array.isArray(data.items)) return data.items;
  return [];
}

/**
 * Merges multiple store `sales_overview` documents into one consolidated chain overview.
 */
export function mergeOverviewPayloads(storePayloads = []) {
  const valid = (storePayloads || []).filter(Boolean);
  if (valid.length === 0) return null;

  const combined = {
    isAggregatedAll: true,
    storeCount: valid.length,
    storesIncluded: valid.map((p, idx) => p.storeId || ALL_CHAIN_STORE_IDS[idx]).filter(Boolean),
  };

  for (const bucket of OVERVIEW_BUCKETS) {
    const bucketEntries = valid.map((p) => p[bucket]).filter((b) => b && typeof b === 'object');
    if (bucketEntries.length === 0) {
      combined[bucket] = { TotalSales: 0, BillCount: 0, CashAmount: 0, UPIAmount: 0, CardAmount: 0 };
      continue;
    }

    const summed = {};
    for (const key of SUM_KEYS) {
      let hasKey = false;
      let total = 0;
      for (const entry of bucketEntries) {
        if (entry[key] !== undefined && entry[key] !== null) {
          hasKey = true;
          total += Number(entry[key]) || 0;
        }
      }
      if (hasKey || ['TotalSales', 'BillCount', 'CashAmount', 'UPIAmount', 'CardAmount'].includes(key)) {
        summed[key] = total;
      }
    }
    const bills = Number(summed.BillCount || summed.TotalBills || 0);
    summed.AverageOrderValue = bills > 0 ? Math.round((Number(summed.TotalSales) || 0) / bills) : 0;
    combined[bucket] = summed;
  }

  return combined;
}

/**
 * Merges live bills from multiple branches, tagging each with storeId/storeShortName and sorting newest first.
 */
export function mergeLiveBillsByStore(storeBillEntries = []) {
  const merged = [];
  const seen = new Set();

  for (const entry of storeBillEntries || []) {
    const storeId = entry?.storeId || PUNDRI_STORE_ID;
    const meta = getStoreMeta(storeId);
    const bills = unwrapDocArray(entry?.data || entry?.bills || entry);
    for (const b of bills) {
      if (!b || typeof b !== 'object') continue;
      const billKey = `${storeId}:${String(b.BillId || b.BillNumber || b.id || Math.random())}`;
      if (seen.has(billKey)) continue;
      seen.add(billKey);
      merged.push({
        ...b,
        storeId,
        storeShortName: meta.shortName,
      });
    }
  }

  return merged.sort((a, b) => {
    const ta = new Date(a.BillTime || a.BillDate || 0).getTime() || 0;
    const tb = new Date(b.BillTime || b.BillDate || 0).getTime() || 0;
    return tb - ta;
  });
}

/**
 * Merges `analytics_hourly` arrays across branches by SaleHour (0-23).
 */
export function mergeHourlySalesByStore(storeHourlyEntries = []) {
  const hourMap = new Map();

  for (const entry of storeHourlyEntries || []) {
    const list = unwrapDocArray(entry?.data || entry);
    for (const h of list) {
      const hourNum = parseInt(h.SaleHour ?? h.hour, 10);
      if (Number.isNaN(hourNum)) continue;
      const existing = hourMap.get(hourNum) || {
        SaleHour: hourNum,
        TotalRevenue: 0,
        TotalBills: 0,
        TotalUnits: 0,
      };
      existing.TotalRevenue += Number(h.TotalRevenue || 0);
      existing.TotalBills += Number(h.TotalBills || h.BillCount || 0);
      existing.TotalUnits += Number(h.TotalUnits || 0);
      hourMap.set(hourNum, existing);
    }
  }

  return Array.from(hourMap.values()).sort((a, b) => a.SaleHour - b.SaleHour);
}

/**
 * Merges `sales_daily-month` arrays across branches by calendar date.
 */
export function mergeDailySalesByStore(storeDailyEntries = []) {
  const dateMap = new Map();

  for (const entry of storeDailyEntries || []) {
    const list = unwrapDocArray(entry?.data || entry);
    for (const d of list) {
      const rawDate = d.SaleDate || d.Date;
      if (!rawDate) continue;
      const dateKey = String(rawDate).split('T')[0];
      const existing = dateMap.get(dateKey) || {
        SaleDate: dateKey,
        TotalSales: 0,
        BillCount: 0,
        TotalUnits: 0,
        CashAmount: 0,
        UPIAmount: 0,
        CardAmount: 0,
      };
      existing.TotalSales += Number(d.TotalSales || 0);
      existing.BillCount += Number(d.BillCount || d.TotalBills || 0);
      existing.TotalUnits += Number(d.TotalUnits || 0);
      existing.CashAmount += Number(d.CashAmount || 0);
      existing.UPIAmount += Number(d.UPIAmount || 0);
      existing.CardAmount += Number(d.CardAmount || 0);
      dateMap.set(dateKey, existing);
    }
  }

  return Array.from(dateMap.values()).sort((a, b) => String(a.SaleDate).localeCompare(String(b.SaleDate)));
}

/**
 * Merges `/api/financials/pnl` summaries across both branches when viewing ALL Chain HQ.
 */
export function mergePnlByStore(storePnlEntries = []) {
  const valid = (storePnlEntries || []).map((e) => e?.data || e).filter((d) => d && typeof d === 'object' && !d.error);
  if (valid.length === 0) return null;
  if (valid.length === 1) return valid[0];

  const base = { ...valid[0] };
  const numericFields = ['totalRevenue', 'grossSales', 'netSales', 'totalCogs', 'grossProfit', 'netProfit', 'totalExpenses'];
  for (const field of numericFields) {
    if (valid.some((v) => v[field] !== undefined)) {
      base[field] = valid.reduce((sum, v) => sum + (Number(v[field]) || 0), 0);
    }
  }

  if (valid.some((v) => v.operatingExpenses)) {
    const opExKeys = ['rent', 'staffSalaries', 'electricity', 'miscExpenses', 'franchiseRoyalty', 'totalExpenses', 'dailyExpense', 'dailyOpEx', 'dailyTargetSales', 'monthlyTargetSales'];
    const mergedOpEx = { ...(valid[0].operatingExpenses || {}) };
    for (const k of opExKeys) {
      mergedOpEx[k] = valid.reduce((sum, v) => sum + (Number(v?.operatingExpenses?.[k]) || 0), 0);
    }
    base.operatingExpenses = mergedOpEx;
  }

  if (valid.some((v) => v.posReconciliation)) {
    base.posReconciliation = {
      ...(valid[0].posReconciliation || {}),
      location: 'ALL GOYAL & COBB OUTLETS',
      totalSale: valid.reduce((s, v) => s + (Number(v?.posReconciliation?.totalSale) || 0), 0),
      totalBills: valid.reduce((s, v) => s + (Number(v?.posReconciliation?.totalBills) || 0), 0),
      totalQuantity: valid.reduce((s, v) => s + (Number(v?.posReconciliation?.totalQuantity) || 0), 0),
      totalLocation: valid.length,
    };
  }

  return base;
}

function indexInventoryByArticleSize(items = []) {
  const map = new Map();
  for (const it of items || []) {
    if (!it || typeof it !== 'object') continue;
    const stock = Number(it.StockQty ?? it.Qty ?? it.ClosingStock ?? it.stock ?? it.InStock ?? 0);
    const article = String(it.ArticleNo || it.articleNo || it.ArticleName || '').trim();
    const itemName = String(it.ItemName || it.itemName || it.Description || article || '').trim();
    const size = String(it.Size || it.size || 'FREE').trim().toUpperCase();
    const color = String(it.Color || it.color || 'STD').trim();
    const category = String(it.ProductType || it.Category || it.sectionName || 'Apparel').trim();
    const barcode = String(it.SKU || it.sku || it.Barcode || it.barcode || '').trim();
    const mrp = Number(it.MRP || it.mrp || 0);
    if (!article && !itemName) continue;

    const key = `${(article || itemName).toUpperCase()}__${color.toUpperCase()}__${size}`;
    const prev = map.get(key) || {
      key,
      article: article || itemName,
      title: itemName || article,
      color,
      size,
      category,
      barcode,
      mrp,
      qty: 0,
    };
    prev.qty += Math.max(0, stock);
    if (!prev.barcode && barcode) prev.barcode = barcode;
    if (!prev.mrp && mrp) prev.mrp = mrp;
    map.set(key, prev);
  }
  return map;
}

/**
 * Dynamically computes cross-store stock rebalance suggestions from real Pundri + Nigdhu inventories.
 * Flags SKUs where one branch has <= maxDestQty (e.g. 1) while the sister branch has >= minSourceQty (e.g. 4).
 */
export function computeRebalanceOpportunities(pundriItems = [], nigdhuItems = [], options = {}) {
  const minSourceQty = options.minSourceQty ?? 4;
  const maxDestQty = options.maxDestQty ?? 1;
  const maxResults = options.maxResults ?? 8;

  const pMap = indexInventoryByArticleSize(pundriItems);
  const nMap = indexInventoryByArticleSize(nigdhuItems);
  const allKeys = new Set([...pMap.keys(), ...nMap.keys()]);

  const opps = [];
  for (const key of allKeys) {
    const p = pMap.get(key);
    const n = nMap.get(key);
    const pQty = p ? p.qty : 0;
    const nQty = n ? n.qty : 0;

    if (pQty >= minSourceQty && nQty <= maxDestQty) {
      const sample = p || n;
      const suggestedQty = Math.max(1, Math.min(4, Math.floor((pQty - nQty) / 2)));
      opps.push({
        id: `IBT-REC-${key}`,
        article: sample.article,
        barcode: sample.barcode || n?.barcode || '',
        title: `${sample.title} (${sample.color} • ${sample.size})`,
        size: sample.size,
        color: sample.color,
        category: sample.category,
        mrp: sample.mrp || 0,
        store1Stock: pQty,
        store2Stock: nQty,
        store1Velocity: pQty >= 8 ? `Surplus (${pQty} pcs)` : `Healthy (${pQty} pcs)`,
        store2Velocity: nQty === 0 ? 'Out of Stock!' : `Low Stock (${nQty} pc)`,
        suggestedTransferQty: suggestedQty,
        from: PUNDRI_STORE_ID,
        fromName: 'Cobb Pundri',
        to: NIGDHU_STORE_ID,
        toName: 'Cobb Nigdhu',
        reason: nQty === 0
          ? `Nigdhu stocked out in size ${sample.size}; Pundri holds ${pQty} pcs`
          : `Nigdhu low (${nQty} pc left); Pundri holds ${pQty} pcs`,
        score: pQty - nQty + (nQty === 0 ? 5 : 0),
      });
    } else if (nQty >= minSourceQty && pQty <= maxDestQty) {
      const sample = n || p;
      const suggestedQty = Math.max(1, Math.min(4, Math.floor((nQty - pQty) / 2)));
      opps.push({
        id: `IBT-REC-${key}`,
        article: sample.article,
        barcode: sample.barcode || p?.barcode || '',
        title: `${sample.title} (${sample.color} • ${sample.size})`,
        size: sample.size,
        color: sample.color,
        category: sample.category,
        mrp: sample.mrp || 0,
        store1Stock: pQty,
        store2Stock: nQty,
        store1Velocity: pQty === 0 ? 'Out of Stock!' : `Low Stock (${pQty} pc)`,
        store2Velocity: nQty >= 8 ? `Surplus (${nQty} pcs)` : `Healthy (${nQty} pcs)`,
        suggestedTransferQty: suggestedQty,
        from: NIGDHU_STORE_ID,
        fromName: 'Cobb Nigdhu',
        to: PUNDRI_STORE_ID,
        toName: 'Cobb Pundri',
        reason: pQty === 0
          ? `Pundri stocked out in size ${sample.size}; Nigdhu holds ${nQty} pcs`
          : `Pundri low (${pQty} pc left); Nigdhu holds ${nQty} pcs`,
        score: nQty - pQty + (pQty === 0 ? 5 : 0),
      });
    }
  }

  return opps.sort((a, b) => b.score - a.score).slice(0, maxResults);
}

/**
 * Reads a doc across all chain stores from Firestore and aggregates when activeStore === 'ALL'.
 */
export async function fetchAggregatedChainDoc(db, docName) {
  if (!db) return null;

  const altNames = [docName];
  if (docName.includes('-')) altNames.push(docName.replace(/-/g, '_'));
  else if (docName.includes('_')) altNames.push(docName.replace(/_/g, '-'));

  const readStoreDoc = async (storeId) => {
    for (const candidate of altNames) {
      try {
        const snap = await getDoc(doc(db, 'stores', storeId, 'data', candidate));
        if (snap.exists()) return { storeId, data: snap.data() };
      } catch {}
    }
    return null;
  };

  const results = (await Promise.all(ALL_CHAIN_STORE_IDS.map(readStoreDoc))).filter(Boolean);
  if (results.length === 0) return null;

  if (docName === 'sales_overview') {
    return mergeOverviewPayloads(results.map((r) => ({ ...r.data, storeId: r.storeId })));
  }
  if (docName === 'sales_live') {
    return mergeLiveBillsByStore(results);
  }
  if (docName === 'analytics_hourly') {
    return mergeHourlySalesByStore(results);
  }
  if (docName === 'sales_daily-month' || docName === 'sales_daily_month') {
    return mergeDailySalesByStore(results);
  }
  if (docName === 'financials_pnl') {
    return mergePnlByStore(results);
  }

  // Generic array merge (e.g., inventory, dead-stock, bills)
  const allArrayItems = results.flatMap((r) =>
    unwrapDocArray(r.data).map((item) =>
      item && typeof item === 'object' ? { ...item, storeId: r.storeId, storeShortName: getStoreMeta(r.storeId).shortName } : item
    )
  );
  if (allArrayItems.length > 0) {
    return allArrayItems;
  }

  return results[0].data;
}

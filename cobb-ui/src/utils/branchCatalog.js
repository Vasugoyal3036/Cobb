import { doc, getDoc } from 'firebase/firestore';
import { db } from './firebase';
import { extractItemStock } from './storeTarget';

const branchCatalogCache = new Map();
const BRANCH_CACHE_TTL_MS = 2 * 60 * 1000;

export function extractCatalogItems(snapOrDoc) {
  if (!snapOrDoc) return [];
  const snap = snapOrDoc.status ? (snapOrDoc.status === 'fulfilled' ? snapOrDoc.value : null) : snapOrDoc;
  if (!snap || typeof snap.exists !== 'function' || !snap.exists()) return [];
  const d = snap.data();
  return Array.isArray(d) ? d : (Array.isArray(d?.items) ? d.items : []);
}

/**
 * Normalizes a raw POS/Firestore inventory record into a consistent branch catalog item.
 */
export function normalizeBranchItem(raw = {}) {
  const barcode = String(raw.SKU || raw.sku || raw.barcode || raw.Barcode || raw.code || '').trim();
  const articleNo = String(raw.ArticleNo || raw.articleNo || raw.article || '').trim();
  const itemName = String(raw.ItemName || raw.itemName || raw.Description || raw.desc || 'Cobb Apparel Item').trim();
  const color = String(raw.Color || raw.color || raw.p1 || 'Standard').trim() || 'Standard';
  const size = String(raw.Size || raw.size || raw.p2 || 'Free').trim() || 'Free';
  const category = String(
    raw.Category || raw.category || raw.SectionName || raw.sectionName || raw.SECTION_NAME || raw.ProductType || raw.SubCategory || raw.subCategory || ''
  ).trim() || inferCategoryFromText(`${itemName} ${articleNo}`);
  const mrp = Number(raw.MRP ?? raw.mrp ?? 0) || 0;
  const qty = extractItemStock(raw, 0);
  return { barcode, articleNo, itemName, color, size, category, mrp, qty };
}

const CATEGORY_PATTERNS = [
  { label: 'Shirts', regex: /\b(shirt|formal sh|casual sh|half sl|full sl|check sh)\b/i },
  { label: 'T-Shirts & Polos', regex: /\b(t-?shirt|tshirt|polo|tee)\b/i },
  { label: 'Denims & Jeans', regex: /\b(denims?|jeans?)\b/i },
  { label: 'Trousers & Chinos', regex: /\b(trouser|chino|pant|cotton pant|formal tr)\b/i },
  { label: 'Lowers & Joggers', regex: /\b(lower|jogger|track)\b/i },
  { label: 'Blazers & Suits', regex: /\b(blazer|suit|waistcoat|nehru|modi)\b/i },
  { label: 'Jackets & Winterwear', regex: /\b(jacket|sweater|pullover|hoodie|sweatshirt|cardigan|muffler|windcheater)\b/i },
  { label: 'Footwear', regex: /\b(shoe|sneaker|loafer|slipper|sandal|footwear)\b/i },
  { label: 'Accessories', regex: /\b(belt|wallet|sock|tie|perfume|deo|cap|inner|brief|vest)\b/i }
];

export function inferCategoryFromText(text = '') {
  const s = String(text || '').trim();
  if (!s) return 'General';
  for (const { label, regex } of CATEGORY_PATTERNS) {
    if (regex.test(s)) return label;
  }
  return 'General';
}

export function resolveTransferCategory(tr = {}) {
  const explicit = String(
    tr.category || tr.section || tr.items?.[0]?.category || tr.items?.[0]?.section || ''
  ).trim();
  if (explicit && explicit.toUpperCase() !== 'APPAREL' && explicit.toUpperCase() !== 'GENERAL') {
    return explicit;
  }
  return inferCategoryFromText(`${tr.itemName || ''} ${tr.name || ''} ${tr.article || ''} ${tr.articleNo || ''} ${tr.items?.[0]?.itemName || ''}`);
}

export function resolveTransferStyle(tr = {}) {
  const raw = String(
    tr.itemName || tr.name || tr.items?.[0]?.itemName || tr.article || tr.articleNo || ''
  ).trim().replace(/\s+/g, ' ');
  return raw || 'Standard Item';
}

export function resolveTransferColor(tr = {}) {
  const raw = String(
    tr.color || tr.items?.[0]?.color || ''
  ).trim().replace(/\s+/g, ' ');
  return raw || 'Standard';
}

export function groupTransfersByDirectionAndCategory(items = [], { pundriId = 'DEMO_STORE_001', nigdhuId = 'STORE_NIGDHU_002' } = {}) {
  const directions = {
    pundri_to_nigdhu: { id: 'pundri_to_nigdhu', from: pundriId, to: nigdhuId, label: 'Pundri → Nigdhu', items: [], totalQty: 0, totalMrp: 0, categories: [] },
    nigdhu_to_pundri: { id: 'nigdhu_to_pundri', from: nigdhuId, to: pundriId, label: 'Nigdhu → Pundri', items: [], totalQty: 0, totalMrp: 0, categories: [] },
    other: { id: 'other', from: '', to: '', label: 'Other Branch Transfers', items: [], totalQty: 0, totalMrp: 0, categories: [] }
  };

  for (const tr of items) {
    const qty = Math.max(1, Number(tr.totalQty || tr.qty || 1));
    const mrp = (Number(tr.mrp || tr.items?.[0]?.mrp || 0) || 0) * qty;
    const from = tr.from || tr.sourceStore || '';
    const to = tr.to || tr.targetStore || '';
    let bucket = directions.other;
    if (from === pundriId && to === nigdhuId) bucket = directions.pundri_to_nigdhu;
    else if (from === nigdhuId && to === pundriId) bucket = directions.nigdhu_to_pundri;

    bucket.items.push(tr);
    bucket.totalQty += qty;
    bucket.totalMrp += mrp;
  }

  for (const dir of Object.values(directions)) {
    const catMap = new Map();
    for (const tr of dir.items) {
      const cat = resolveTransferCategory(tr);
      const styleLabel = resolveTransferStyle(tr);
      const styleKey = styleLabel.toUpperCase();
      const colorLabel = resolveTransferColor(tr);
      const colorKey = colorLabel.toUpperCase();
      const qty = Math.max(1, Number(tr.totalQty || tr.qty || 1));
      const mrp = (Number(tr.mrp || tr.items?.[0]?.mrp || 0) || 0) * qty;

      if (!catMap.has(cat)) {
        catMap.set(cat, { category: cat, items: [], totalQty: 0, totalMrp: 0, _subMap: new Map() });
      }
      const catGroup = catMap.get(cat);
      catGroup.items.push(tr);
      catGroup.totalQty += qty;
      catGroup.totalMrp += mrp;

      if (!catGroup._subMap.has(styleKey)) {
        catGroup._subMap.set(styleKey, { name: styleLabel, items: [], totalQty: 0, totalMrp: 0, _colorMap: new Map() });
      }
      const subGroup = catGroup._subMap.get(styleKey);
      subGroup.items.push(tr);
      subGroup.totalQty += qty;
      subGroup.totalMrp += mrp;

      if (!subGroup._colorMap.has(colorKey)) {
        subGroup._colorMap.set(colorKey, { color: colorLabel, items: [], totalQty: 0, totalMrp: 0 });
      }
      const colorGroup = subGroup._colorMap.get(colorKey);
      colorGroup.items.push(tr);
      colorGroup.totalQty += qty;
      colorGroup.totalMrp += mrp;
    }

    dir.categories = Array.from(catMap.values())
      .map(catGroup => {
        const subGroups = Array.from(catGroup._subMap.values())
          .map(subGroup => ({
            name: subGroup.name,
            items: subGroup.items,
            totalQty: subGroup.totalQty,
            totalMrp: subGroup.totalMrp,
            colors: Array.from(subGroup._colorMap.values()).sort(
              (a, b) => b.totalQty - a.totalQty || a.color.localeCompare(b.color)
            )
          }))
          .sort((a, b) => b.totalQty - a.totalQty || a.name.localeCompare(b.name));

        return {
          category: catGroup.category,
          items: catGroup.items,
          totalQty: catGroup.totalQty,
          totalMrp: catGroup.totalMrp,
          subGroups
        };
      })
      .sort((a, b) => b.totalQty - a.totalQty || a.category.localeCompare(b.category));
  }

  return directions;
}

/**
 * Computes active inter-branch net balance between Pundri and Nigdhu.
 */
export function computeIbtNetBalance(items = [], { pundriId = 'DEMO_STORE_001', nigdhuId = 'STORE_NIGDHU_002' } = {}) {
  const grouped = groupTransfersByDirectionAndCategory(items, { pundriId, nigdhuId });
  const pundriToNigdhuQty = grouped.pundri_to_nigdhu.totalQty;
  const pundriToNigdhuMrp = grouped.pundri_to_nigdhu.totalMrp;
  const nigdhuToPundriQty = grouped.nigdhu_to_pundri.totalQty;
  const nigdhuToPundriMrp = grouped.nigdhu_to_pundri.totalMrp;
  const netQty = pundriToNigdhuQty - nigdhuToPundriQty;
  const netMrp = pundriToNigdhuMrp - nigdhuToPundriMrp;

  let summaryLabel = 'Both branches balanced (0 net pcs)';
  if (netQty > 0) {
    summaryLabel = `Nigdhu holds +${netQty} pcs from Pundri`;
  } else if (netQty < 0) {
    summaryLabel = `Pundri holds +${Math.abs(netQty)} pcs from Nigdhu`;
  }

  return {
    pundriToNigdhuQty,
    pundriToNigdhuMrp,
    nigdhuToPundriQty,
    nigdhuToPundriMrp,
    netQty,
    netMrp,
    summaryLabel
  };
}

/**
 * Formats a concise WhatsApp Challan summary for a direction's grouped transfers.
 */
export function buildDirectionChallanText(section) {
  if (!section || !section.items || section.items.length === 0) return '';
  const lines = [
    `*COBB INTER-BRANCH CHALLAN*`,
    `Route: *${section.label}*`,
    `Total: *${section.totalQty} pcs*${section.totalMrp > 0 ? ` • MRP ₹${section.totalMrp.toLocaleString('en-IN')}` : ''}`,
    ``
  ];
  for (const cat of (section.categories || [])) {
    lines.push(`*${cat.category}* (${cat.totalQty} pcs)`);
    for (const sub of (cat.subGroups || [])) {
      const colorText = (sub.colors || []).map(c => `${c.color}: ${c.totalQty}`).join(', ');
      lines.push(`  • ${sub.name} — ${sub.totalQty} pcs${colorText ? ` (${colorText})` : ''}`);
    }
  }
  lines.push(``, `_Generated from Cobb Showroom Command Center_`);
  return lines.join('\n');
}

/**
 * Loads a branch's normalized inventory catalog from Firestore with a 2-minute TTL cache.
 */
export async function getBranchCatalog(storeId, options = {}) {
  if (!storeId || !db) return [];
  const forceRefresh = Boolean(options.forceRefresh);
  const cached = branchCatalogCache.get(storeId);
  if (!forceRefresh && cached && (Date.now() - cached.ts) < BRANCH_CACHE_TTL_MS) {
    return cached.items;
  }
  const [invSnap, masterSnap] = await Promise.allSettled([
    getDoc(doc(db, 'stores', storeId, 'data', 'inventory')),
    getDoc(doc(db, 'stores', storeId, 'data', 'inventory_master'))
  ]);
  const combined = [...extractCatalogItems(invSnap), ...extractCatalogItems(masterSnap)].map(normalizeBranchItem);
  branchCatalogCache.set(storeId, { ts: Date.now(), items: combined });
  return combined;
}

function buildVariantKey(item) {
  const art = String(item.articleNo || item.itemName || '').trim().toUpperCase();
  const col = String(item.color || 'STANDARD').trim().toUpperCase();
  const sz = String(item.size || 'FREE').trim().toUpperCase();
  return art ? `${art}::${col}::${sz}` : '';
}

function aggregateByVariant(items = []) {
  const map = new Map();
  for (const raw of items) {
    const item = raw.articleNo !== undefined && raw.qty !== undefined ? raw : normalizeBranchItem(raw);
    const key = buildVariantKey(item);
    if (!key) continue;
    const existing = map.get(key);
    if (!existing) {
      map.set(key, { ...item });
    } else {
      existing.qty += item.qty;
      if (!existing.barcode && item.barcode) existing.barcode = item.barcode;
      if (!existing.mrp && item.mrp) existing.mrp = item.mrp;
    }
  }
  return map;
}

/**
 * Computes bidirectional size/article gap rebalancing suggestions between current and partner branches.
 * - bring_in: 0 stock at current branch, >= minSurplus at partner branch
 * - send_out: >= minSurplus at current branch, 0 stock at partner branch
 */
export function computeRebalancingSuggestions(currentItems = [], partnerItems = [], options = {}) {
  const minSurplus = Math.max(1, Number(options.minSurplus ?? 2));
  const limit = Math.max(1, Number(options.limit ?? 60));

  const currentMap = aggregateByVariant(currentItems);
  const partnerMap = aggregateByVariant(partnerItems);
  const allKeys = new Set([...currentMap.keys(), ...partnerMap.keys()]);

  const suggestions = [];
  let bringInCount = 0;
  let sendOutCount = 0;

  for (const key of allKeys) {
    const cur = currentMap.get(key);
    const ptr = partnerMap.get(key);
    const curQty = cur ? cur.qty : 0;
    const ptrQty = ptr ? ptr.qty : 0;

    if (curQty === 0 && ptrQty >= minSurplus && ptr) {
      bringInCount++;
      suggestions.push({
        key,
        direction: 'bring_in',
        articleNo: ptr.articleNo,
        itemName: ptr.itemName,
        color: ptr.color,
        size: ptr.size,
        category: ptr.category || 'General',
        barcode: ptr.barcode,
        mrp: ptr.mrp,
        currentQty: 0,
        partnerQty: ptrQty,
        surplusQty: ptrQty,
        score: ptrQty * 1000 + ptr.mrp
      });
    } else if (ptrQty === 0 && curQty >= minSurplus && cur) {
      sendOutCount++;
      suggestions.push({
        key,
        direction: 'send_out',
        articleNo: cur.articleNo,
        itemName: cur.itemName,
        color: cur.color,
        size: cur.size,
        category: cur.category || 'General',
        barcode: cur.barcode,
        mrp: cur.mrp,
        currentQty: curQty,
        partnerQty: 0,
        surplusQty: curQty,
        score: curQty * 1000 + cur.mrp
      });
    }
  }

  suggestions.sort((a, b) => b.score - a.score);
  return {
    bringInCount,
    sendOutCount,
    suggestions: suggestions.slice(0, limit)
  };
}

/**
 * Finds matching in-stock variants at the sister branch for a StaffStockCheckerPage lookup result.
 * Flags variants that are out of stock locally so floor staff can request them in 1 tap.
 */
export function findSisterBranchMatches(stockData, partnerItems = []) {
  if (!stockData || !Array.isArray(partnerItems) || partnerItems.length === 0) return [];

  const targetArticle = String(stockData.articleNo || '').trim().toUpperCase();
  const targetName = String(stockData.itemName || '').trim().toUpperCase();
  if (!targetArticle && !targetName) return [];

  const localStockByColorSize = new Map();
  for (const c of (stockData.colors || [])) {
    const colKey = String(c.color || 'STANDARD').trim().toUpperCase();
    for (const s of (c.sizes || [])) {
      const szKey = String(s.size || 'FREE').trim().toUpperCase();
      const prev = localStockByColorSize.get(`${colKey}::${szKey}`) || 0;
      localStockByColorSize.set(`${colKey}::${szKey}`, prev + Math.max(0, Number(s.stock || 0)));
    }
  }

  const matchedMap = new Map();
  for (const raw of partnerItems) {
    const item = raw.articleNo !== undefined && raw.qty !== undefined ? raw : normalizeBranchItem(raw);
    if (item.qty <= 0) continue;

    const itemArt = String(item.articleNo || '').trim().toUpperCase();
    const itemNm = String(item.itemName || '').trim().toUpperCase();
    const isMatch = targetArticle ? itemArt === targetArticle : (targetName && itemNm === targetName);
    if (!isMatch) continue;

    const colKey = String(item.color || 'STANDARD').trim().toUpperCase();
    const szKey = String(item.size || 'FREE').trim().toUpperCase();
    const variantKey = `${colKey}::${szKey}`;
    const existing = matchedMap.get(variantKey);
    if (!existing) {
      const localQty = localStockByColorSize.get(variantKey) || 0;
      matchedMap.set(variantKey, {
        ...item,
        localQty,
        isOutLocally: localQty === 0
      });
    } else {
      existing.qty += item.qty;
      if (!existing.barcode && item.barcode) existing.barcode = item.barcode;
    }
  }

  return Array.from(matchedMap.values()).sort((a, b) => {
    if (a.isOutLocally !== b.isOutLocally) return a.isOutLocally ? -1 : 1;
    return b.qty - a.qty;
  });
}

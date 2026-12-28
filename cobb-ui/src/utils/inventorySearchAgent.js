import { PUNDRI_STORE_ID, NIGDHU_STORE_ID, STORE_METADATA } from './storeTarget';
import { inferCategoryFromText } from './branchCatalog';

const COLOR_SYNONYMS = [
  { canonical: 'off white', aliases: ['off white', 'off-white', 'offwhite', 'ivory', 'cream'] },
  { canonical: 'sky blue', aliases: ['sky blue', 'skyblue', 'light blue', 'powder blue'] },
  { canonical: 'navy', aliases: ['navy', 'navy blue', 'dark blue'] },
  { canonical: 'royal blue', aliases: ['royal blue', 'cobalt'] },
  { canonical: 'black', aliases: ['black', 'blk', 'jet black'] },
  { canonical: 'white', aliases: ['white', 'wht'] },
  { canonical: 'grey', aliases: ['grey', 'gray', 'charcoal', 'ash', 'slate'] },
  { canonical: 'blue', aliases: ['blue', 'blu', 'indigo'] },
  { canonical: 'beige', aliases: ['beige', 'khaki', 'sand', 'fawn', 'stone', 'biscuit'] },
  { canonical: 'brown', aliases: ['brown', 'brn', 'tan', 'coffee', 'chocolate', 'camel', 'mocha'] },
  { canonical: 'olive', aliases: ['olive', 'army green', 'mehandi', 'sage'] },
  { canonical: 'green', aliases: ['green', 'grn', 'bottle green', 'mint', 'teal', 'emerald', 'pista'] },
  { canonical: 'maroon', aliases: ['maroon', 'wine', 'burgundy', 'oxblood'] },
  { canonical: 'red', aliases: ['red', 'crimson', 'scarlet'] },
  { canonical: 'pink', aliases: ['pink', 'peach', 'coral', 'rose', 'salmon', 'rani'] },
  { canonical: 'yellow', aliases: ['yellow', 'mustard', 'lemon', 'gold', 'golden'] },
  { canonical: 'orange', aliases: ['orange', 'rust', 'copper', 'terracotta'] },
  { canonical: 'purple', aliases: ['purple', 'lavender', 'violet', 'plum', 'mauve'] },
  { canonical: 'silver', aliases: ['silver'] }
];

const PRODUCT_RULES = [
  { key: 'tshirt', label: 'T-Shirt / Polo', match: ['t-shirt', 'tshirt', 't shirt', 'tee', 'tees', 'polo', 'polos'], regex: /\b(t-?shirt|tshirt|tee|polo)s?\b/i },
  { key: 'shirt', label: 'Shirt', match: ['shirt', 'shirts', 'shrt'], regex: /\bshirt\b/i, excludeRegex: /\bt-?shirt\b/i },
  { key: 'denim', label: 'Denim / Jeans', match: ['denim', 'denims', 'jeans', 'jean'], regex: /\b(denim|jean)s?\b/i },
  { key: 'trouser', label: 'Trouser / Chino', match: ['trouser', 'trousers', 'chino', 'chinos', 'pant', 'pants', 'cotton pant'], regex: /\b(trouser|chino|pant)s?\b/i },
  { key: 'lower', label: 'Lower / Jogger', match: ['lower', 'lowers', 'jogger', 'joggers', 'track', 'trackpant'], regex: /\b(lower|jogger|track\s*pant|track)s?\b/i },
  { key: 'short', label: 'Shorts', match: ['short', 'shorts', 'bermuda', 'capri'], regex: /\b(short|shorts|bermuda|capri)\b/i },
  { key: 'cargo', label: 'Cargo', match: ['cargo', 'cargos'], regex: /\bcargos?\b/i },
  { key: 'blazer', label: 'Blazer / Suit', match: ['blazer', 'blazers', 'suit', 'suits', 'coat', 'waistcoat', 'nehru', 'modi'], regex: /\b(blazer|suit|coat|waistcoat|nehru|modi)s?\b/i },
  { key: 'jacket', label: 'Jacket / Winter', match: ['jacket', 'jackets', 'sweater', 'pullover', 'hoodie', 'sweatshirt', 'cardigan', 'winter', 'windcheater', 'muffler'], regex: /\b(jacket|sweater|pullover|hoodie|sweatshirt|cardigan|windcheater|muffler)s?\b/i },
  { key: 'kurta', label: 'Kurta / Ethnic', match: ['kurta', 'kurtas', 'ethnic', 'pyjama', 'sherwani'], regex: /\b(kurta|ethnic|pyjama|sherwani)s?\b/i },
  { key: 'footwear', label: 'Footwear', match: ['shoe', 'shoes', 'sneaker', 'sneakers', 'loafer', 'loafers', 'slipper', 'sandal', 'footwear'], regex: /\b(shoe|sneaker|loafer|slipper|sandal|footwear)s?\b/i },
  { key: 'belt', label: 'Belt', match: ['belt', 'belts'], regex: /\bbelts?\b/i },
  { key: 'wallet', label: 'Wallet', match: ['wallet', 'wallets'], regex: /\bwallets?\b/i },
  { key: 'socks', label: 'Socks', match: ['sock', 'socks'], regex: /\bsocks?\b/i },
  { key: 'tie', label: 'Tie', match: ['tie', 'ties'], regex: /\bties?\b/i },
  { key: 'innerwear', label: 'Innerwear', match: ['inner', 'innerwear', 'brief', 'trunk', 'vest', 'boxer'], regex: /\b(inner|brief|trunk|vest|boxer)s?\b/i },
  { key: 'perfume', label: 'Perfume / Deo', match: ['perfume', 'deo', 'deodorant', 'fragrance'], regex: /\b(perfume|deo|deodorant|fragrance)s?\b/i },
  { key: 'cap', label: 'Cap', match: ['cap', 'caps', 'hat'], regex: /\b(cap|hat)s?\b/i }
];

const STYLE_TOKENS = [
  'formal', 'casual', 'slim', 'regular', 'straight', 'baggy', 'comfort', 'relaxed', 'stretch',
  'half', 'full', 'check', 'checks', 'checked', 'plain', 'solid', 'printed', 'print', 'striped',
  'stripe', 'linen', 'cotton', 'denim', 'cargo', 'collar', 'round', 'oversized', 'party', 'wedding'
];

const ALPHA_SIZES = new Set(['XS', 'S', 'M', 'L', 'XL', 'XXL', '2XL', '3XL', '4XL', '5XL', 'XXXL', 'FREE', 'FS']);
const NUMERIC_SIZES = new Set(['28', '29', '30', '31', '32', '33', '34', '35', '36', '38', '39', '40', '41', '42', '44', '46', '48', '50', '52']);

const STOP_WORDS = new Set([
  'show', 'me', 'find', 'get', 'list', 'search', 'check', 'if', 'is', 'are', 'in', 'at', 'on', 'of',
  'for', 'the', 'a', 'an', 'and', 'or', 'with', 'without', 'all', 'any', 'have', 'has', 'we', 'my',
  'our', 'store', 'branch', 'branches', 'stock', 'available', 'availability', 'item', 'items', 'article',
  'articles', 'product', 'products', 'piece', 'pieces', 'pcs', 'qty', 'quantity', 'size', 'sizes', 'sz',
  'no', 'number', 'color', 'colour', 'mrp', 'price', 'rs', 'inr', 'rupees', 'under', 'below', 'above',
  'over', 'between', 'from', 'to', 'upto', 'less', 'more', 'than', 'min', 'max', 'only', 'left', 'which',
  'what', 'where', 'do', 'does', 'not', 'out', 'missing', 'zero', 'broken', 'gap', 'gaps', 'low', 'few',
  'running', 'this', 'that', 'these', 'those', 'please', 'pls', 'hai', 'kya', 'mein', 'me', 'ka', 'ke',
  'ki', 'nahi', 'khatam', 'dikhao', 'batao', 'pundri', 'pundry', 'nigdhu', 'nigdu', 'both', 'cheapest',
  'expensive', 'highest', 'lowest', 'costliest', 'most', 'sort', 'by', 'starting', 'about', 'around'
]);

export function canonicalBarcode(val) {
  const s = String(val || '').trim().toUpperCase();
  if (!s) return '';
  if (/^\d+$/.test(s)) return s.replace(/^0+/, '') || '0';
  return s;
}

export function normalizeSize(rawSize) {
  const s = String(rawSize || '').trim().toUpperCase().replace(/\s+/g, '');
  if (!s) return '';
  if (s === 'XXL') return '2XL';
  if (s === 'XXXL') return '3XL';
  if (s === 'XXXXL') return '4XL';
  return s;
}

export function sizesMatch(itemSize, querySize) {
  const a = normalizeSize(itemSize);
  const b = normalizeSize(querySize);
  if (!a || !b) return false;
  if (a === b) return true;
  // Match compound sizes like "40 / L" or "M (38)" or "32-32"
  const tokens = String(itemSize || '')
    .toUpperCase()
    .split(/[^A-Z0-9]+/)
    .map(normalizeSize)
    .filter(Boolean);
  return tokens.includes(b);
}

function parsePriceToken(rawNum, kSuffix) {
  const cleaned = Number(String(rawNum || '').replace(/,/g, ''));
  if (!Number.isFinite(cleaned)) return null;
  return Math.round(kSuffix ? cleaned * 1000 : cleaned);
}

export function getBranchDisplayLabel(storeId) {
  if (storeId === NIGDHU_STORE_ID) return 'Cobb Nigdhu';
  if (storeId === PUNDRI_STORE_ID) return 'Cobb Pundri';
  return STORE_METADATA[storeId]?.shortName || storeId || 'Store';
}

export function normalizeInventoryItemForSearch(raw = {}, storeId = PUNDRI_STORE_ID) {
  const barcode = String(raw.SKU || raw.sku || raw.barcode || raw.Barcode || raw.code || '').trim();
  const articleNo = String(raw.ArticleNo || raw.articleNo || raw.article || '').trim();
  const itemName = String(raw.ItemName || raw.itemName || raw.Description || raw.desc || '').trim() || 'Cobb Apparel Item';
  const productType = String(raw.ProductType || raw.productType || raw.sectionName || raw.SectionName || raw.SECTION_NAME || raw.category || raw.Category || '').trim();
  const subSectionName = String(raw.subSectionName || raw.SubSectionName || raw.subCategory || raw.SubCategory || '').trim();
  const category = productType || subSectionName || inferCategoryFromText(`${itemName} ${articleNo}`);
  const color = String(raw.Color || raw.color || raw.p1 || 'Standard').trim() || 'Standard';
  const size = String(raw.Size || raw.size || raw.p2 || 'Free').trim() || 'Free';
  const mrp = Number(raw.MRP ?? raw.mrp ?? 0) || 0;
  const qtyRaw =
    raw.CurrentStock ??
    raw.qty ??
    raw.StockQty ??
    raw.Stock ??
    raw.Qty ??
    raw.ClosingStock ??
    raw.InStock ??
    raw.stock ??
    raw.quantity ??
    0;
  const qty = Math.max(0, Number(qtyRaw) || 0);
  const vendorEan = String(raw.vendorEan || raw.VENDOR_EAN_NO || '').trim();

  const haystack = `${barcode} ${vendorEan} ${articleNo} ${itemName} ${productType} ${subSectionName} ${category} ${color} ${size}`.toLowerCase();

  return {
    barcode,
    vendorEan,
    articleNo,
    itemName,
    productType,
    subSectionName,
    category: category || 'General',
    color,
    size,
    mrp,
    qty,
    branchId: storeId,
    branchLabel: getBranchDisplayLabel(storeId),
    _haystack: haystack
  };
}

/**
 * Deduplicates SKU items within a branch, preferring earlier entries (live `inventory` before `inventory_master`).
 */
export function mergeBranchInventoryItems(primary = [], overflow = [], storeId = PUNDRI_STORE_ID) {
  const seen = new Set();
  const result = [];
  const pushAll = (arr) => {
    if (!Array.isArray(arr)) return;
    for (const raw of arr) {
      const item = normalizeInventoryItemForSearch(raw, storeId);
      const key = item.barcode ? canonicalBarcode(item.barcode) : `${item.articleNo}::${item.color}::${item.size}::${item.mrp}`.toUpperCase();
      if (!key) continue;
      if (seen.has(key)) continue;
      seen.add(key);
      result.push(item);
    }
  };
  pushAll(primary);
  pushAll(overflow);
  return result;
}

/**
 * Natural-language parser for retail inventory questions.
 */
export function parseInventoryQuery(rawQuery = '', { defaultBranchId = PUNDRI_STORE_ID } = {}) {
  const original = String(rawQuery || '').trim();
  const lower = original.toLowerCase();

  // 1. Branch scope (active store unless user explicitly types "pundri" or "nigdhu" or "both")
  const wantsNigdhu = /\bnigd?hu\b/i.test(lower);
  const wantsPundri = /\bpundr[iy]\b/i.test(lower);
  const wantsBoth = /\bboth\s+branch|\ball\s+branch|\bboth\s+store|\ball\s+store/i.test(lower);

  let branches;
  if (wantsBoth || (wantsNigdhu && wantsPundri)) {
    branches = [PUNDRI_STORE_ID, NIGDHU_STORE_ID];
  } else if (wantsNigdhu) {
    branches = [NIGDHU_STORE_ID];
  } else if (wantsPundri) {
    branches = [PUNDRI_STORE_ID];
  } else {
    const safeDefault = defaultBranchId === NIGDHU_STORE_ID ? NIGDHU_STORE_ID : PUNDRI_STORE_ID;
    branches = [safeDefault];
  }

  // 2. Intent
  let intent = 'lookup';
  let maxQty = null;
  if (
    /\b(out\s*of\s*(?:stock|size)?|missing|zero\s*stock|no\s*stock|stock\s*out|stockout|size\s*gap|broken\s*size|without\s*size|not\s*available|nahi\s*hai|khatam)\b/i.test(lower)
  ) {
    intent = 'stockout';
  } else if (
    /\b(low\s*stock|running\s*low|last\s*piece|only\s*1|only\s*one|single\s*piece|1\s*left|1\s*pc|few\s*left)\b/i.test(lower)
  ) {
    intent = 'low_stock';
    maxQty = /\b(only\s*1|only\s*one|last\s*piece|single\s*piece|1\s*left|1\s*pc)\b/i.test(lower) ? 1 : 2;
  } else {
    const lowNumMatch = lower.match(/\b(?:under|below|less\s*than|<=?|at\s*most)\s*(\d+)\s*(?:pcs?|pieces?|qty|units?)\b/i);
    if (lowNumMatch) {
      intent = 'low_stock';
      maxQty = Math.max(1, Number(lowNumMatch[1]));
    }
  }

  // 3. Price bounds (strip matched price phrases so numbers don't get misread as sizes)
  let minPrice = null;
  let maxPrice = null;
  let remainder = lower;

  const betweenMatch = remainder.match(
    /\bbetween\s*(?:₹|rs\.?|inr)?\s*(\d+(?:[.,]\d+)?)\s*(k)?\s*(?:and|to|-)\s*(?:₹|rs\.?|inr)?\s*(\d+(?:[.,]\d+)?)\s*(k)?\b/i
  );
  if (betweenMatch) {
    const a = parsePriceToken(betweenMatch[1], betweenMatch[2]);
    const b = parsePriceToken(betweenMatch[3], betweenMatch[4]);
    if (a !== null && b !== null) {
      minPrice = Math.min(a, b);
      maxPrice = Math.max(a, b);
      remainder = remainder.replace(betweenMatch[0], ' ');
    }
  }

  const rangeMatch = remainder.match(
    /(?:₹|rs\.?|inr)?\s*(\d{3,6}(?:,\d{3})*|\d+(?:\.\d+)?k)\s*(?:-|to)\s*(?:₹|rs\.?|inr)?\s*(\d{3,6}(?:,\d{3})*|\d+(?:\.\d+)?k)/i
  );
  if (minPrice === null && maxPrice === null && rangeMatch) {
    const rawA = rangeMatch[1];
    const rawB = rangeMatch[2];
    const a = parsePriceToken(rawA.replace(/k$/i, ''), /k$/i.test(rawA));
    const b = parsePriceToken(rawB.replace(/k$/i, ''), /k$/i.test(rawB));
    if (a !== null && b !== null && (a >= 100 || b >= 100)) {
      minPrice = Math.min(a, b);
      maxPrice = Math.max(a, b);
      remainder = remainder.replace(rangeMatch[0], ' ');
    }
  }

  const underRe = /\b(?:under|below|less\s*than|upto|up\s*to|max|maximum|<=|<)\s*(?:₹|rs\.?|inr)?\s*(\d+(?:[.,]\d+)?)\s*(k)?\b(?!\s*(?:pcs?|pieces?|qty|units?))/i;
  const underMatch = remainder.match(underRe);
  if (underMatch) {
    const val = parsePriceToken(underMatch[1], underMatch[2]);
    if (val !== null && (val >= 100 || underMatch[2] || /₹|rs|inr/i.test(underMatch[0]))) {
      maxPrice = val;
      remainder = remainder.replace(underMatch[0], ' ');
    }
  }

  const aboveRe = /\b(?:above|over|more\s*than|min|minimum|starting|>=|>)\s*(?:₹|rs\.?|inr)?\s*(\d+(?:[.,]\d+)?)\s*(k)?\b(?!\s*(?:pcs?|pieces?|qty|units?))/i;
  const aboveMatch = remainder.match(aboveRe);
  if (aboveMatch) {
    const val = parsePriceToken(aboveMatch[1], aboveMatch[2]);
    if (val !== null && (val >= 100 || aboveMatch[2] || /₹|rs|inr/i.test(aboveMatch[0]))) {
      minPrice = val;
      remainder = remainder.replace(aboveMatch[0], ' ');
    }
  }

  // Standalone currency price (e.g., "rs 1999" or "₹1500")
  const exactPriceMatch = remainder.match(/(?:₹|rs\.?|inr)\s*(\d+(?:[.,]\d+)?)\s*(k)?\b/i);
  if (minPrice === null && maxPrice === null && exactPriceMatch) {
    const val = parsePriceToken(exactPriceMatch[1], exactPriceMatch[2]);
    if (val !== null) {
      minPrice = Math.max(0, val - 150);
      maxPrice = val + 150;
      remainder = remainder.replace(exactPriceMatch[0], ' ');
    }
  }

  // 4. Barcode (6+ consecutive digits)
  let barcode = '';
  const barcodeMatch = original.match(/\b(\d{6,})\b/);
  if (barcodeMatch) {
    barcode = barcodeMatch[1];
    remainder = remainder.replace(barcode.toLowerCase(), ' ');
  }

  // 5. Article code token (contains both letters & digits, e.g., CSH123, DNM-402)
  let articleToken = '';
  const artMatches = original.match(/\b(?=[A-Za-z0-9_-]*[A-Za-z])(?=[A-Za-z0-9_-]*\d)[A-Za-z0-9_-]{3,24}\b/g) || [];
  for (const tok of artMatches) {
    const up = tok.toUpperCase();
    // Skip sizes like 2XL/3XL/4XL or price tokens like 2k/1500rs
    if (ALPHA_SIZES.has(up)) continue;
    if (/^\d+(?:\.\d+)?K$/i.test(tok)) continue;
    if (/^(?:RS|INR)\d+$/i.test(tok)) continue;
    articleToken = tok.trim();
    remainder = remainder.replace(tok.toLowerCase(), ' ');
    break;
  }

  // 6. Explicit size phrases ("size 40", "sz 32", "size xl", "no 34")
  const sizesSet = new Set();
  const explicitSizeRe = /\b(?:size|sz|no\.?)\s*[:=-]?\s*(xs|s|m|l|xl|xxl|2xl|3xl|4xl|5xl|xxxl|free|\d{2})\b/gi;
  let sm;
  while ((sm = explicitSizeRe.exec(remainder)) !== null) {
    sizesSet.add(normalizeSize(sm[1]));
  }
  remainder = remainder.replace(explicitSizeRe, ' ');

  // 7. Colors (match multi-word phrases first)
  const colors = [];
  let colorWork = remainder;
  for (const group of COLOR_SYNONYMS) {
    for (const alias of group.aliases) {
      const re = new RegExp(`\\b${alias.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&')}\\b`, 'i');
      if (re.test(colorWork)) {
        if (!colors.includes(group.canonical)) colors.push(group.canonical);
        colorWork = colorWork.replace(re, ' ');
      }
    }
  }
  remainder = colorWork;

  // 8. Product categories
  const categories = [];
  let catWork = remainder;
  for (const rule of PRODUCT_RULES) {
    for (const alias of rule.match) {
      const re = new RegExp(`\\b${alias.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&')}\\b`, 'i');
      if (re.test(catWork)) {
        if (!categories.some((c) => c.key === rule.key)) {
          categories.push({ key: rule.key, label: rule.label });
        }
        catWork = catWork.replace(re, ' ');
      }
    }
  }
  remainder = catWork;

  // 9. Standalone sizes & remaining keywords
  const keywords = [];
  const tokens = remainder.replace(/[^\w\s-]/g, ' ').split(/\s+/).filter(Boolean);
  for (const tok of tokens) {
    const up = tok.toUpperCase();
    // Only treat single-letter S/M/L as size when explicitly written as uppercase or preceded by context,
    // or standard sizes like XL/2XL/30/32/34/36/38/40/42/44
    if (NUMERIC_SIZES.has(tok)) {
      sizesSet.add(normalizeSize(tok));
      continue;
    }
    if (['XS', 'XL', 'XXL', '2XL', '3XL', '4XL', '5XL', 'XXXL'].includes(up)) {
      sizesSet.add(normalizeSize(up));
      continue;
    }
    if (['S', 'M', 'L'].includes(up) && (tokens.length <= 5 || /\b(shirt|t-?shirt|polo|jacket|blazer|kurta|lower|coat)\b/i.test(lower))) {
      sizesSet.add(normalizeSize(up));
      continue;
    }
    if (STOP_WORDS.has(tok)) continue;
    if (/^\d+$/.test(tok) && Number(tok) >= 100 && minPrice === null && maxPrice === null) {
      // ignore stray unlabelled numbers
      continue;
    }
    if (STYLE_TOKENS.includes(tok) || tok.length >= 2) {
      if (!keywords.includes(tok)) keywords.push(tok);
    }
  }

  // 10. Sort hint
  let sortBy = 'relevance';
  if (/\b(cheapest|lowest\s*price|low\s*to\s*high|budget)\b/i.test(lower)) sortBy = 'mrp_asc';
  else if (/\b(expensive|costliest|highest\s*price|high\s*to\s*low|premium)\b/i.test(lower)) sortBy = 'mrp_desc';
  else if (/\b(highest\s*stock|most\s*stock|most\s*qty|max\s*stock)\b/i.test(lower)) sortBy = 'qty_desc';

  return {
    rawQuery: original,
    intent,
    branches,
    explicitBranchMention: wantsNigdhu || wantsPundri || wantsBoth,
    categories,
    colors,
    sizes: Array.from(sizesSet),
    minPrice,
    maxPrice,
    maxQty,
    barcode,
    articleToken,
    keywords,
    sortBy,
    engine: 'local'
  };
}

/**
 * Merges a structured AI-parsed filter object (from /api/inventory/ai-search) with safe defaults
 * from the local parser so branches/normalization stay consistent.
 */
export function mergeAiParsedQuery(rawQuery, aiParsed, defaultBranchId = PUNDRI_STORE_ID) {
  const local = parseInventoryQuery(rawQuery, { defaultBranchId });
  if (!aiParsed || typeof aiParsed !== 'object') return local;

  const validBranches = Array.isArray(aiParsed.branches)
    ? aiParsed.branches.filter((b) => b === PUNDRI_STORE_ID || b === NIGDHU_STORE_ID)
    : [];

  const categories = Array.isArray(aiParsed.categories)
    ? aiParsed.categories
        .map((c) => {
          const key = String(c?.key || c || '').trim().toLowerCase();
          const rule = PRODUCT_RULES.find((r) => r.key === key || r.match.includes(key));
          return rule ? { key: rule.key, label: rule.label } : null;
        })
        .filter(Boolean)
    : [];

  const colors = Array.isArray(aiParsed.colors)
    ? aiParsed.colors.map((c) => String(c || '').trim().toLowerCase()).filter(Boolean)
    : [];

  const sizes = Array.isArray(aiParsed.sizes)
    ? aiParsed.sizes.map(normalizeSize).filter(Boolean)
    : [];

  const keywords = Array.isArray(aiParsed.keywords)
    ? aiParsed.keywords.map((k) => String(k || '').trim().toLowerCase()).filter(Boolean)
    : [];

  const intent = ['lookup', 'stockout', 'low_stock'].includes(aiParsed.intent) ? aiParsed.intent : local.intent;
  const sortBy = ['relevance', 'mrp_asc', 'mrp_desc', 'qty_desc'].includes(aiParsed.sortBy) ? aiParsed.sortBy : local.sortBy;

  return {
    ...local,
    intent,
    branches: local.explicitBranchMention
      ? local.branches
      : (validBranches.length > 0 ? validBranches : local.branches),
    categories: categories.length > 0 ? categories : local.categories,
    colors: colors.length > 0 ? colors : local.colors,
    sizes: sizes.length > 0 ? sizes : local.sizes,
    minPrice: Number.isFinite(Number(aiParsed.minPrice)) && aiParsed.minPrice !== null ? Number(aiParsed.minPrice) : local.minPrice,
    maxPrice: Number.isFinite(Number(aiParsed.maxPrice)) && aiParsed.maxPrice !== null ? Number(aiParsed.maxPrice) : local.maxPrice,
    maxQty: Number.isFinite(Number(aiParsed.maxQty)) && aiParsed.maxQty !== null ? Number(aiParsed.maxQty) : local.maxQty,
    barcode: String(aiParsed.barcode || local.barcode || '').trim(),
    articleToken: String(aiParsed.articleToken || local.articleToken || '').trim(),
    keywords: keywords.length > 0 ? keywords : local.keywords,
    sortBy,
    engine: 'gemini'
  };
}

function itemMatchesAttributes(item, parsed) {
  // Exact barcode / vendor EAN match takes priority
  if (parsed.barcode) {
    const qCanon = canonicalBarcode(parsed.barcode);
    const bCanon = canonicalBarcode(item.barcode);
    const eCanon = canonicalBarcode(item.vendorEan);
    const exactOrSuffix =
      bCanon === qCanon ||
      eCanon === qCanon ||
      (qCanon.length >= 5 && (bCanon.endsWith(qCanon) || eCanon.endsWith(qCanon)));
    if (!exactOrSuffix) return false;
  }

  // Article code match
  if (parsed.articleToken) {
    const tok = parsed.articleToken.toLowerCase();
    const art = (item.articleNo || '').toLowerCase();
    const name = (item.itemName || '').toLowerCase();
    const sku = (item.barcode || '').toLowerCase();
    if (!art.includes(tok) && !name.includes(tok) && !sku.includes(tok)) return false;
  }

  // Price bounds
  if (parsed.minPrice !== null && item.mrp < parsed.minPrice) return false;
  if (parsed.maxPrice !== null && item.mrp > parsed.maxPrice) return false;

  // Categories (OR across requested categories)
  if (parsed.categories && parsed.categories.length > 0) {
    const catText = `${item.productType} ${item.subSectionName} ${item.category} ${item.itemName} ${item.articleNo}`;
    const catOk = parsed.categories.some((catObj) => {
      const rule = PRODUCT_RULES.find((r) => r.key === catObj.key);
      if (!rule) return catText.toLowerCase().includes(catObj.key);
      if (rule.excludeRegex && rule.excludeRegex.test(catText) && !rule.regex.test(catText.replace(rule.excludeRegex, ''))) {
        return false;
      }
      return rule.regex.test(catText);
    });
    if (!catOk) return false;
  }

  // Colors (OR across requested colors, matching canonical or any synonym alias)
  if (parsed.colors && parsed.colors.length > 0) {
    const colorText = `${item.color} ${item.itemName}`.toLowerCase();
    const colorOk = parsed.colors.some((c) => {
      const group = COLOR_SYNONYMS.find((g) => g.canonical === c);
      const aliases = group ? group.aliases : [c];
      return aliases.some((a) => colorText.includes(a));
    });
    if (!colorOk) return false;
  }

  // Extra keywords (AND across remaining keywords)
  if (parsed.keywords && parsed.keywords.length > 0) {
    const kwOk = parsed.keywords.every((kw) => item._haystack.includes(kw));
    if (!kwOk) return false;
  }

  return true;
}

function buildFilterPills(parsed) {
  const pills = [];
  const branchNames = (parsed.branches || []).map(getBranchDisplayLabel).join(' + ');
  pills.push({ label: 'Branch', value: branchNames, tone: 'sky' });
  if (parsed.intent === 'stockout') pills.push({ label: 'Mode', value: 'Size-Gap / Out of Stock', tone: 'rose' });
  if (parsed.intent === 'low_stock') pills.push({ label: 'Mode', value: `Low Stock (≤ ${parsed.maxQty || 2} pcs)`, tone: 'amber' });
  if (parsed.barcode) pills.push({ label: 'Barcode', value: parsed.barcode, tone: 'purple' });
  if (parsed.articleToken) pills.push({ label: 'Article', value: parsed.articleToken.toUpperCase(), tone: 'purple' });
  for (const c of parsed.categories || []) pills.push({ label: 'Category', value: c.label, tone: 'emerald' });
  for (const col of parsed.colors || []) pills.push({ label: 'Color', value: col, tone: 'indigo' });
  if (parsed.sizes?.length) pills.push({ label: 'Size', value: parsed.sizes.join(', '), tone: 'fuchsia' });
  if (parsed.minPrice !== null && parsed.maxPrice !== null) {
    pills.push({ label: 'MRP', value: `₹${parsed.minPrice.toLocaleString('en-IN')} – ₹${parsed.maxPrice.toLocaleString('en-IN')}`, tone: 'teal' });
  } else if (parsed.maxPrice !== null) {
    pills.push({ label: 'MRP', value: `≤ ₹${parsed.maxPrice.toLocaleString('en-IN')}`, tone: 'teal' });
  } else if (parsed.minPrice !== null) {
    pills.push({ label: 'MRP', value: `≥ ₹${parsed.minPrice.toLocaleString('en-IN')}`, tone: 'teal' });
  }
  if (parsed.keywords?.length) pills.push({ label: 'Keywords', value: parsed.keywords.join(', '), tone: 'slate' });
  return pills;
}

/**
 * Executes a parsed query across the provided branch catalogs and returns flat SKU rows + chat summary.
 */
export function runInventoryAgentSearch(parsed, branchCatalogMap = {}) {
  const targetBranches = parsed.branches?.length ? parsed.branches : [PUNDRI_STORE_ID];
  const branchNames = targetBranches.map(getBranchDisplayLabel).join(' & ');
  const pills = buildFilterPills(parsed);

  const pool = [];
  for (const bId of targetBranches) {
    const list = branchCatalogMap[bId] || [];
    for (const item of list) pool.push(item);
  }

  if (parsed.intent === 'stockout') {
    // Group in-stock items by branch + articleNo (matching non-size attributes)
    const articleMap = new Map();
    for (const item of pool) {
      if (!itemMatchesAttributes(item, parsed)) continue;
      const artKey = `${item.branchId}::${(item.articleNo || item.itemName).toUpperCase()}`;
      if (!articleMap.has(artKey)) {
        articleMap.set(artKey, {
          branchId: item.branchId,
          branchLabel: item.branchLabel,
          articleNo: item.articleNo || '-',
          itemName: item.itemName,
          category: item.category,
          color: item.color,
          mrp: item.mrp,
          barcode: item.barcode,
          sizesInStock: new Set(),
          colors: new Set(),
          totalQty: 0
        });
      }
      const grp = articleMap.get(artKey);
      if (item.qty > 0) {
        grp.sizesInStock.add(normalizeSize(item.size));
        grp.totalQty += item.qty;
      }
      if (item.color) grp.colors.add(item.color);
      if (!grp.mrp && item.mrp) grp.mrp = item.mrp;
    }

    const rows = [];
    const targetSizes = parsed.sizes || [];

    for (const grp of articleMap.values()) {
      const availList = Array.from(grp.sizesInStock).filter(Boolean).sort();
      if (targetSizes.length > 0) {
        for (const reqSize of targetSizes) {
          const hasSize = Array.from(grp.sizesInStock).some((sz) => sizesMatch(sz, reqSize));
          if (!hasSize) {
            rows.push({
              barcode: grp.barcode || '-',
              articleNo: grp.articleNo,
              itemName: grp.itemName,
              category: grp.category,
              color: Array.from(grp.colors).slice(0, 2).join(', ') || grp.color,
              size: reqSize,
              mrp: grp.mrp,
              qty: 0,
              status: 'OUT_OF_STOCK',
              availableSizes: availList.join(', '),
              branchId: grp.branchId,
              branchLabel: grp.branchLabel
            });
          }
        }
      } else if (availList.length > 0 && availList.length <= 2) {
        // No specific size asked: flag broken size runs (only 1-2 sizes left in stock)
        rows.push({
          barcode: grp.barcode || '-',
          articleNo: grp.articleNo,
          itemName: grp.itemName,
          category: grp.category,
          color: Array.from(grp.colors).slice(0, 2).join(', ') || grp.color,
          size: `Only: ${availList.join(', ')}`,
          mrp: grp.mrp,
          qty: grp.totalQty,
          status: 'BROKEN_RUN',
          availableSizes: availList.join(', '),
          branchId: grp.branchId,
          branchLabel: grp.branchLabel
        });
      }
    }

    rows.sort((a, b) => a.articleNo.localeCompare(b.articleNo));
    const uniqueArticles = new Set(rows.map((r) => `${r.branchId}::${r.articleNo}`)).size;

    const summary =
      rows.length === 0
        ? targetSizes.length > 0
          ? `Good news — every matching article in ${branchNames} currently has size ${targetSizes.join(', ')} in stock (or no articles matched the other filters).`
          : `No broken size runs found matching your filters in ${branchNames}.`
        : targetSizes.length > 0
        ? `Found ${uniqueArticles} article${uniqueArticles === 1 ? '' : 's'} out of stock in size ${targetSizes.join(', ')} at ${branchNames} (${rows.length} missing size row${rows.length === 1 ? '' : 's'}).`
        : `Found ${rows.length} broken-size article${rows.length === 1 ? '' : 's'} (only 1–2 sizes remaining) at ${branchNames}.`;

    return {
      rows,
      summary,
      pills,
      totalQty: rows.reduce((s, r) => s + r.qty, 0),
      totalMrpValue: rows.reduce((s, r) => s + r.mrp * Math.max(1, r.qty), 0),
      uniqueArticles,
      matchedBranches: targetBranches,
      intent: 'stockout'
    };
  }

  // Standard lookup or low_stock
  const matched = [];
  for (const item of pool) {
    if (!itemMatchesAttributes(item, parsed)) continue;
    if (parsed.sizes && parsed.sizes.length > 0) {
      const szOk = parsed.sizes.some((sz) => sizesMatch(item.size, sz));
      if (!szOk) continue;
    }
    if (parsed.intent === 'low_stock') {
      const cap = parsed.maxQty || 2;
      if (item.qty <= 0 || item.qty > cap) continue;
    } else if (item.qty <= 0) {
      continue;
    }
    matched.push({
      barcode: item.barcode,
      articleNo: item.articleNo,
      itemName: item.itemName,
      category: item.category,
      color: item.color,
      size: item.size,
      mrp: item.mrp,
      qty: item.qty,
      status: item.qty <= 1 ? 'LOW_STOCK' : 'IN_STOCK',
      branchId: item.branchId,
      branchLabel: item.branchLabel
    });
  }

  if (parsed.sortBy === 'mrp_asc') {
    matched.sort((a, b) => a.mrp - b.mrp || b.qty - a.qty);
  } else if (parsed.sortBy === 'mrp_desc') {
    matched.sort((a, b) => b.mrp - a.mrp || b.qty - a.qty);
  } else if (parsed.sortBy === 'qty_desc') {
    matched.sort((a, b) => b.qty - a.qty || a.mrp - b.mrp);
  } else {
    matched.sort((a, b) => {
      if (parsed.barcode) {
        const qa = canonicalBarcode(a.barcode) === canonicalBarcode(parsed.barcode) ? 0 : 1;
        const qb = canonicalBarcode(b.barcode) === canonicalBarcode(parsed.barcode) ? 0 : 1;
        if (qa !== qb) return qa - qb;
      }
      return b.qty - a.qty || a.mrp - b.mrp || a.articleNo.localeCompare(b.articleNo);
    });
  }

  const totalQty = matched.reduce((s, r) => s + r.qty, 0);
  const totalMrpValue = matched.reduce((s, r) => s + r.mrp * r.qty, 0);
  const uniqueArticles = new Set(matched.map((r) => `${r.branchId}::${r.articleNo || r.itemName}`)).size;

  const summary =
    matched.length === 0
      ? `No in-stock SKUs matched in ${branchNames}. Try removing a color/size filter, raising the price cap, or adding "in Nigdhu" / "in Pundri" to check the other branch.`
      : `Found ${matched.length} SKU${matched.length === 1 ? '' : 's'} (${totalQty} pcs across ${uniqueArticles} article${uniqueArticles === 1 ? '' : 's'}) in ${branchNames}.`;

  return {
    rows: matched,
    summary,
    pills,
    totalQty,
    totalMrpValue,
    uniqueArticles,
    matchedBranches: targetBranches,
    intent: parsed.intent
  };
}

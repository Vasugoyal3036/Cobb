/**
 * Pure deterministic natural-language Stock Explorer query parser & aggregator.
 * Works identically on Local POS data (/api/inventory) and Cloud Firestore (inventory + inventory_master).
 */

const FIT_SYNONYMS = [
  { canonical: 'STRAIGHT FIT', patterns: ['straight fit', 'straight-fit', 'straight'] },
  { canonical: 'SLIM FIT', patterns: ['slim fit', 'slim-fit', 'slim'] },
  { canonical: 'SMART FIT', patterns: ['smart fit', 'smart-fit', 'smart'] },
  { canonical: 'NARROW FIT', patterns: ['narrow fit', 'narrow-fit', 'narrow'] },
  { canonical: 'ULTRA FIT', patterns: ['ultra fit', 'ultra-fit', 'ultra'] },
  { canonical: 'COMFORT FIT', patterns: ['comfort fit', 'comfort-fit', 'comfort', 'relaxed fit', 'relaxed'] },
  { canonical: 'REGULAR FIT', patterns: ['regular fit', 'regular-fit', 'regular'] },
  { canonical: 'BOOT CUT', patterns: ['boot cut', 'bootcut', 'boot-cut'] },
  { canonical: 'HALF ANKLE', patterns: ['half ankle', 'ankle fit', 'ankle'] },
  { canonical: 'FULL ZIPPER', patterns: ['full zipper', 'zipper', 'zip'] },
  { canonical: 'ROUND NECK', patterns: ['round neck', 'crew neck'] },
  { canonical: 'HOODY', patterns: ['hoody', 'hoodie', 'hooded'] },
  { canonical: 'WAIST RIB', patterns: ['waist rib'] },
  { canonical: 'OVERSIZED', patterns: ['oversized', 'over sized', 'baggy'] }
];

const CATEGORY_SYNONYMS = [
  { label: 'Jeans / Denim', tokens: ['DENIM'], patterns: ['jeans', 'jean', 'denim', 'denims'] },
  { label: 'Formal Shirts', tokens: ['SHIRTS FULL SL', 'SHIRT'], patterns: ['formal shirt', 'formal shirts'] },
  { label: 'Casual Shirts', tokens: ['CASUAL FULL SL', 'CASUAL'], patterns: ['casual shirt', 'casual shirts'] },
  { label: 'Shirts', tokens: ['SHIRT', 'CASUAL FULL SL', 'SHIRTS FULL SL'], patterns: ['shirts', 'shirt'] },
  { label: 'T-Shirts', tokens: ['T SHIRT', 'T-SHIRT', 'TSHIRT'], patterns: ['t-shirts', 't-shirt', 'tshirts', 'tshirt', 't shirt', 't shirts', 'tees', 'tee'] },
  { label: 'Formal Trousers', tokens: ['TROUSER- FORMAL', 'SUIT TROUSER'], patterns: ['formal trouser', 'formal trousers', 'formal pant', 'formal pants'] },
  { label: 'Casual Trousers', tokens: ['CASUAL TROUSER'], patterns: ['casual trouser', 'casual trousers', 'chino', 'chinos'] },
  { label: 'Corduroy Trousers', tokens: ['CORDUROY TROUSER'], patterns: ['corduroy', 'cord trouser', 'corduroy trouser'] },
  { label: 'Trousers / Pants', tokens: ['TROUSER', 'CASUAL TROUSER', 'TROUSER- FORMAL', 'CORDUROY TROUSER'], patterns: ['trousers', 'trouser', 'pants', 'pant'] },
  { label: 'Jackets', tokens: ['JACKET', 'SHACKET'], patterns: ['jackets', 'jacket', 'shacket', 'shackets'] },
  { label: 'Blazers & Suits', tokens: ['BLAZER', 'SUIT'], patterns: ['blazers', 'blazer', 'suits', 'suit', 'coat', 'coats'] },
  { label: 'Sweatshirts & Hoodies', tokens: ['SWEAT SHIRT'], patterns: ['sweatshirts', 'sweatshirt', 'sweat shirt', 'hoodies', 'hoodie'] },
  { label: 'Woolens & Sweaters', tokens: ['WOOLEN'], patterns: ['woolens', 'woolen', 'sweaters', 'sweater', 'pullover', 'cardigan'] },
  { label: 'Lowers & Track Pants', tokens: ['LOWER', 'TRACK LOWER'], patterns: ['lowers', 'lower', 'joggers', 'jogger', 'track pant', 'track pants'] },
  { label: 'Track Uppers', tokens: ['TRACK UPPER'], patterns: ['track upper', 'track uppers', 'tracksuit'] },
  { label: 'Shoes & Footwear', tokens: ['SHOES', 'SLIPPERS'], patterns: ['shoes', 'shoe', 'footwear', 'sneakers', 'slippers', 'slipper'] },
  { label: 'Socks', tokens: ['SOCKS'], patterns: ['socks', 'sock'] },
  { label: 'Belts', tokens: ['BELTS'], patterns: ['belts', 'belt'] },
  { label: 'Ties', tokens: ['TIE'], patterns: ['ties', 'tie'] },
  { label: 'Handkerchiefs', tokens: ['HANKEY'], patterns: ['hankey', 'handkerchief', 'handkerchiefs'] },
  { label: 'Innerwear', tokens: ['UNDER GARMENT', 'BRIEF', 'TRUNK'], patterns: ['innerwear', 'brief', 'briefs', 'trunk', 'trunks', 'undergarment'] }
];

const COLOR_SYNONYMS = [
  { canonical: ['LIGHT BLUE', 'L.BLUE', 'L BLUE', 'SKY BLUE', 'SKY'], patterns: ['light blue', 'l.blue', 'l blue', 'sky blue', 'ice blue'] },
  { canonical: ['D.BLUE', 'DARK BLUE', 'NAVY', 'NAVY BLUE'], patterns: ['dark blue', 'd.blue', 'd blue', 'navy blue', 'navy'] },
  { canonical: ['BLUE'], patterns: ['blue'] },
  { canonical: ['BLACK', 'BLK'], patterns: ['black', 'blk'] },
  { canonical: ['OFF WHITE', 'OFF-WHITE'], patterns: ['off white', 'off-white'] },
  { canonical: ['WHITE', 'WHT'], patterns: ['white', 'wht'] },
  { canonical: ['GREY', 'GRAY', 'CHARCOAL', 'ASH'], patterns: ['grey', 'gray', 'charcoal', 'ash'] },
  { canonical: ['OLIVE'], patterns: ['olive'] },
  { canonical: ['GREEN', 'GRN', 'MEHNDI'], patterns: ['green', 'mehndi', 'grn'] },
  { canonical: ['MAROON', 'WINE', 'BURGUNDY'], patterns: ['maroon', 'wine', 'burgundy'] },
  { canonical: ['RED'], patterns: ['red'] },
  { canonical: ['BEIGE', 'CREAM', 'FAWN', 'KHAKI', 'CHIKOO'], patterns: ['beige', 'cream', 'fawn', 'khaki', 'chikoo'] },
  { canonical: ['BROWN', 'COFFEE', 'TAN'], patterns: ['brown', 'coffee', 'tan'] },
  { canonical: ['PINK', 'PEACH'], patterns: ['pink', 'peach'] },
  { canonical: ['YELLOW', 'MUSTARD'], patterns: ['yellow', 'mustard'] }
];

const FABRIC_PATTERN_TERMS = [
  'cotton', 'lycra', 'linen', 'cord', 'corduroy', 'knit', 'satin', 'dobby', 'twill',
  'checks', 'check', 'checked', 'stripes', 'stripe', 'striped', 'plain', 'solid', 'print', 'printed', 'basic'
];

const ALPHA_SIZES = ['3XL', '2XL', 'XXL', 'XL', 'XS', 'L', 'M', 'S', 'FREE'];

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function hasPhrase(text, phrase) {
  const rx = new RegExp(`(^|[^a-z0-9])${escapeRegex(phrase)}($|[^a-z0-9])`, 'i');
  return rx.test(text);
}

/**
 * Normalize raw SKU row from SQL API or Firestore inventory / inventory_master.
 */
export function normalizeExplorerItem(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const sku = String(raw.SKU || raw.sku || raw.barcode || raw.product_Code || '').trim();
  const articleNo = String(raw.ArticleNo || raw.articleNo || raw.article_no || '').trim();
  const itemName = String(raw.ItemName || raw.itemName || raw.article_name || '').trim();
  const productType = String(raw.ProductType || raw.productType || raw.sectionName || raw.section_name || '').trim();
  const subSectionName = String(raw.subSectionName || raw.sub_section_name || '').trim();
  const color = String(raw.Color || raw.color || raw.para1_name || 'Standard').trim() || 'Standard';
  const size = String(raw.Size || raw.size || raw.para2_name || 'Standard').trim() || 'Standard';
  const sizeOrder = Number(raw.sizeOrder ?? raw.para2_order ?? 99) || 99;
  const mrp = Number(raw.MRP ?? raw.mrp ?? 0) || 0;
  const stock = Number(raw.CurrentStock ?? raw.currentStock ?? raw.stock ?? raw.quantity_in_stock ?? 0) || 0;
  const fit = String(raw.Fit || raw.fit || raw.ATTR2_KEY_NAME || '').trim();
  const wash = String(raw.Wash || raw.wash || raw.ATTR4_KEY_NAME || '').trim();
  const fabric = String(raw.Fabric || raw.fabric || raw.ATTR5_KEY_NAME || '').trim();
  const pattern = String(raw.Pattern || raw.pattern || raw.ATTR6_KEY_NAME || '').trim();

  const cleanFit = fit && fit.toUpperCase() !== 'NA' ? fit : '';
  const cleanWash = wash && wash.toUpperCase() !== 'NA' ? wash : '';
  const cleanFabric = fabric && fabric.toUpperCase() !== 'NA' ? fabric : '';
  const cleanPattern = pattern && pattern.toUpperCase() !== 'NA' ? pattern : '';

  const searchBlob = [
    sku,
    articleNo,
    itemName,
    productType,
    subSectionName,
    color,
    size,
    cleanFit,
    cleanWash,
    cleanFabric,
    cleanPattern
  ]
    .filter(Boolean)
    .join(' ')
    .toUpperCase();

  return {
    sku,
    articleNo,
    itemName,
    productType,
    subSectionName,
    color,
    size,
    sizeOrder,
    mrp,
    stock,
    fit: cleanFit,
    wash: cleanWash,
    fabric: cleanFabric,
    pattern: cleanPattern,
    searchBlob
  };
}

/**
 * Parse a natural language stock question into structured filters.
 */
export function parseStockQuery(rawQuery) {
  const original = String(rawQuery || '').trim();
  let remaining = original.toLowerCase();

  const filters = {
    raw: original,
    fits: [],
    categories: [],
    categoryTokens: [],
    colors: [],
    colorTokens: [],
    sizes: [],
    fabricsPatterns: [],
    minMrp: null,
    maxMrp: null,
    stockMode: 'in_stock', // 'in_stock' | 'low_stock' | 'single_piece' | 'broken_sizes' | 'all'
    articleOrBarcode: null,
    extraKeywords: []
  };

  if (!original) return filters;

  // 1. Price / MRP filters
  const betweenMatch = remaining.match(/\b(?:between|from)\s*₹?\s*(\d{3,6})\s*(?:and|to|-)\s*₹?\s*(\d{3,6})\b/i)
    || remaining.match(/\b(\d{3,6})\s*-\s*(\d{3,6})\b/);
  if (betweenMatch) {
    const a = Number(betweenMatch[1]);
    const b = Number(betweenMatch[2]);
    filters.minMrp = Math.min(a, b);
    filters.maxMrp = Math.max(a, b);
    remaining = remaining.replace(betweenMatch[0], ' ');
  }

  const underMatch = remaining.match(/\b(?:under|below|less\s+than|upto|up\s+to|max)\s*₹?\s*(\d{3,6})\b/i)
    || remaining.match(/(?:<=|<)\s*₹?\s*(\d{3,6})\b/);
  if (underMatch) {
    filters.maxMrp = Number(underMatch[1]);
    remaining = remaining.replace(underMatch[0], ' ');
  }

  const aboveMatch = remaining.match(/\b(?:above|over|more\s+than|min|minimum|starting)\s*₹?\s*(\d{3,6})\b/i)
    || remaining.match(/(?:>=|>)\s*₹?\s*(\d{3,6})\b/);
  if (aboveMatch) {
    filters.minMrp = Number(aboveMatch[1]);
    remaining = remaining.replace(aboveMatch[0], ' ');
  }

  // 2. Stock condition modes
  if (/\b(broken\s*size|broken\s*sizes|missing\s*size)\b/i.test(remaining)) {
    filters.stockMode = 'broken_sizes';
    remaining = remaining.replace(/\b(broken\s*sizes?|missing\s*sizes?)\b/gi, ' ');
  } else if (/\b(low\s*stock|running\s*low|less\s*stock|reorder)\b/i.test(remaining)) {
    filters.stockMode = 'low_stock';
    remaining = remaining.replace(/\b(low\s*stock|running\s*low|less\s*stock|reorder)\b/gi, ' ');
  } else if (/\b(single\s*piece|1\s*piece|1\s*pc|last\s*piece)\b/i.test(remaining)) {
    filters.stockMode = 'single_piece';
    remaining = remaining.replace(/\b(single\s*piece|1\s*piece|1\s*pc|last\s*piece)\b/gi, ' ');
  }

  // 3. Barcode or Article code (6+ digits or alphanumeric code with letters+digits)
  const barcodeMatch = original.match(/\b(\d{6,14})\b/);
  if (barcodeMatch) {
    filters.articleOrBarcode = barcodeMatch[1].toUpperCase();
    remaining = remaining.replace(barcodeMatch[0], ' ');
  } else {
    const tokens = original.split(/\s+/);
    for (const tok of tokens) {
      const clean = tok.replace(/[^a-zA-Z0-9-]/g, '');
      if (clean.length >= 4 && /[a-zA-Z]/.test(clean) && /\d/.test(clean) && !/^(2XL|3XL|\d{2}CM)$/i.test(clean)) {
        filters.articleOrBarcode = clean.toUpperCase();
        remaining = remaining.replace(new RegExp(escapeRegex(clean), 'i'), ' ');
        break;
      }
    }
  }

  // 4. Fits / Cuts
  for (const f of FIT_SYNONYMS) {
    for (const p of f.patterns) {
      if (hasPhrase(remaining, p)) {
        if (!filters.fits.includes(f.canonical)) filters.fits.push(f.canonical);
        remaining = remaining.replace(new RegExp(escapeRegex(p), 'ig'), ' ');
      }
    }
  }

  // 5. Categories
  for (const c of CATEGORY_SYNONYMS) {
    for (const p of c.patterns) {
      if (hasPhrase(remaining, p)) {
        if (!filters.categories.includes(c.label)) filters.categories.push(c.label);
        for (const t of c.tokens) {
          if (!filters.categoryTokens.includes(t)) filters.categoryTokens.push(t);
        }
        remaining = remaining.replace(new RegExp(escapeRegex(p), 'ig'), ' ');
      }
    }
  }

  // 6. Colors
  for (const col of COLOR_SYNONYMS) {
    for (const p of col.patterns) {
      if (hasPhrase(remaining, p)) {
        if (!filters.colors.includes(p.toUpperCase())) filters.colors.push(p.toUpperCase());
        for (const ct of col.canonical) {
          if (!filters.colorTokens.includes(ct)) filters.colorTokens.push(ct);
        }
        remaining = remaining.replace(new RegExp(escapeRegex(p), 'ig'), ' ');
      }
    }
  }

  // 7. Sizes (numeric waist/chest 28..48 or alpha S/M/L/XL/XXL/3XL)
  const sizeKeywordMatches = [...remaining.matchAll(/\b(?:size|sz)\s*(28|30|32|34|36|38|40|42|44|46|48|3XL|2XL|XXL|XL|XS|L|M|S|FREE)\b/gi)];
  for (const m of sizeKeywordMatches) {
    const sz = m[1].toUpperCase();
    if (!filters.sizes.includes(sz)) filters.sizes.push(sz);
    remaining = remaining.replace(m[0], ' ');
  }

  const numSizes = [...remaining.matchAll(/(?<![xX×]\s*)\b(28|30|32|34|36|38|40|42|44|46|48)\b(?!\s*[xX×])/g)];
  for (const m of numSizes) {
    const sz = m[1];
    if (!filters.sizes.includes(sz)) filters.sizes.push(sz);
    remaining = remaining.replace(m[0], ' ');
  }

  for (const sz of ALPHA_SIZES) {
    if (hasPhrase(remaining, sz.toLowerCase())) {
      // Avoid single-letter 'S'/'M'/'L' false match unless standalone uppercase or explicit context
      if (sz.length === 1) {
        const explicitUpper = new RegExp(`(^|[^a-z0-9])${sz}($|[^a-z0-9])`).test(original);
        if (!explicitUpper) continue;
      }
      if (!filters.sizes.includes(sz)) filters.sizes.push(sz);
      remaining = remaining.replace(new RegExp(`\\b${escapeRegex(sz)}\\b`, 'ig'), ' ');
    }
  }

  // 8. Fabrics & Patterns
  for (const term of FABRIC_PATTERN_TERMS) {
    if (hasPhrase(remaining, term)) {
      const upper = term === 'checked' ? 'CHECK' : term === 'striped' ? 'STRIPE' : term === 'printed' ? 'PRINT' : term.toUpperCase();
      if (!filters.fabricsPatterns.includes(upper)) filters.fabricsPatterns.push(upper);
      remaining = remaining.replace(new RegExp(`\\b${escapeRegex(term)}\\b`, 'ig'), ' ');
    }
  }

  // 9. Remaining meaningful keywords (filter out conversational stop words)
  const STOP_WORDS = new Set([
    'how', 'many', 'much', 'do', 'we', 'have', 'has', 'are', 'is', 'in', 'the', 'a', 'an',
    'of', 'for', 'with', 'without', 'and', 'or', 'to', 'at', 'on', 'show', 'me', 'find',
    'get', 'list', 'check', 'tell', 'give', 'what', 'which', 'where', 'stock', 'inventory',
    'items', 'item', 'pcs', 'pieces', 'piece', 'units', 'unit', 'available', 'present',
    'currently', 'right', 'now', 'there', 'store', 'nigdhu', 'pundri', 'both', 'all', 'any',
    'price', 'mrp', 'rs', 'inr', 'rupees', 'fit', 'size', 'sizes', 'color', 'colour', 'colors',
    'total', 'count', 'please', 'pls', 'cobb'
  ]);

  const leftovers = remaining
    .split(/[^a-z0-9]+/i)
    .map((w) => w.trim().toLowerCase())
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w));

  filters.extraKeywords = [...new Set(leftovers.map((w) => w.toUpperCase()))];
  return filters;
}

function sizeMatches(itemSize, targetSize) {
  const s = String(itemSize || '').trim().toUpperCase();
  const t = String(targetSize || '').trim().toUpperCase();
  if (!s || !t) return false;
  if (s === t) return true;
  // Match "32" against "32 (81 CM.)" or "XL" against "XL (42)"
  const prefixToken = s.split(/[\s(/]/)[0];
  if (prefixToken === t) return true;
  // Handle 2XL <-> XXL equivalence
  if ((t === 'XXL' && prefixToken === '2XL') || (t === '2XL' && prefixToken === 'XXL')) return true;
  return false;
}

export function formatShortSize(rawSize) {
  const s = String(rawSize || '').trim();
  if (!s) return 'Std';
  const m = s.match(/^([A-Z0-9.-]+)\s*\(/i);
  return m ? m[1] : s;
}

/**
 * Filter and aggregate normalized inventory rows using parsed query filters.
 */
export function runStockQuery(rawItems = [], rawQuery = '', structuredFilters = null) {
  const filters = parseStockQuery(rawQuery);
  const items = rawItems
    .map((it) => (it && typeof it.searchBlob === 'string' ? it : normalizeExplorerItem(it)))
    .filter(Boolean);

  const hasDropdownOverrides = structuredFilters && Object.values(structuredFilters).some(Boolean);

  const matchedSkus = items.filter((it) => {
    if (it.stock <= 0) return false;

    if (hasDropdownOverrides) {
      return itemMatchesDropdownFilters(it, structuredFilters, null);
    }

    if (filters.articleOrBarcode) {
      const target = filters.articleOrBarcode;
      const hit =
        it.articleNo.toUpperCase().includes(target) ||
        it.sku.toUpperCase().includes(target);
      if (!hit) return false;
    }

    if (filters.categoryTokens.length > 0) {
      const catText = `${it.itemName} ${it.subSectionName} ${it.productType}`.toUpperCase();
      const catHit = filters.categoryTokens.some((tok) => catText.includes(tok));
      if (!catHit) return false;
    }

    if (filters.fits.length > 0) {
      const fitText = `${it.fit} ${it.itemName} ${it.subSectionName}`.toUpperCase();
      const fitHit = filters.fits.some((f) => fitText.includes(f));
      if (!fitHit) return false;
    }

    if (filters.colorTokens.length > 0) {
      const colUpper = it.color.toUpperCase();
      const colHit = filters.colorTokens.some((ct) => colUpper.includes(ct));
      if (!colHit) return false;
    }

    if (filters.sizes.length > 0) {
      const szHit = filters.sizes.some((sz) => sizeMatches(it.size, sz));
      if (!szHit) return false;
    }

    if (filters.fabricsPatterns.length > 0) {
      const fpText = `${it.fabric} ${it.pattern} ${it.wash} ${it.itemName}`.toUpperCase();
      const fpHit = filters.fabricsPatterns.every((fp) => fpText.includes(fp));
      if (!fpHit) return false;
    }

    if (filters.minMrp !== null && it.mrp < filters.minMrp) return false;
    if (filters.maxMrp !== null && it.mrp > filters.maxMrp) return false;

    if (filters.extraKeywords.length > 0) {
      const kwHit = filters.extraKeywords.every((kw) => it.searchBlob.includes(kw));
      if (!kwHit) return false;
    }

    return true;
  });

  // Group matched SKUs into Article groups with size breakdown & exact barcode list
  const articleMap = new Map();
  const sizeTotalsMap = new Map();
  const colorTotalsMap = new Map();
  const fitTotalsMap = new Map();

  for (const it of matchedSkus) {
    const artKey = it.articleNo || it.sku || it.itemName;
    if (!articleMap.has(artKey)) {
      articleMap.set(artKey, {
        articleNo: it.articleNo || '-',
        itemName: it.itemName || 'Apparel',
        subSectionName: it.subSectionName || '',
        productType: it.productType || '',
        fit: it.fit || '',
        fabric: it.fabric || '',
        pattern: it.pattern || '',
        wash: it.wash || '',
        mrp: it.mrp,
        totalStock: 0,
        colors: new Set(),
        sizeCounts: new Map(),
        barcodes: []
      });
    }
    const art = articleMap.get(artKey);
    art.totalStock += it.stock;
    if (!art.fit && it.fit) art.fit = it.fit;
    if (!art.fabric && it.fabric) art.fabric = it.fabric;
    if (!art.pattern && it.pattern) art.pattern = it.pattern;
    if (!art.wash && it.wash) art.wash = it.wash;
    if (it.mrp > art.mrp) art.mrp = it.mrp;
    art.colors.add(it.color);

    const shortSz = formatShortSize(it.size);
    const prevSz = art.sizeCounts.get(shortSz) || { size: shortSz, rawSize: it.size, sizeOrder: it.sizeOrder, stock: 0 };
    prevSz.stock += it.stock;
    art.sizeCounts.set(shortSz, prevSz);

    art.barcodes.push({
      sku: it.sku,
      color: it.color,
      size: shortSz,
      rawSize: it.size,
      mrp: it.mrp,
      stock: it.stock
    });

    // Global aggregates
    const gSz = sizeTotalsMap.get(shortSz) || { size: shortSz, sizeOrder: it.sizeOrder, stock: 0 };
    gSz.stock += it.stock;
    sizeTotalsMap.set(shortSz, gSz);

    colorTotalsMap.set(it.color, (colorTotalsMap.get(it.color) || 0) + it.stock);
    if (it.fit) {
      fitTotalsMap.set(it.fit, (fitTotalsMap.get(it.fit) || 0) + it.stock);
    }
  }

  let articles = Array.from(articleMap.values()).map((a) => ({
    ...a,
    colors: Array.from(a.colors),
    sizes: Array.from(a.sizeCounts.values()).sort((x, y) => x.sizeOrder - y.sizeOrder || x.size.localeCompare(y.size)),
    barcodes: a.barcodes.sort((x, y) => x.size.localeCompare(y.size) || x.sku.localeCompare(y.sku))
  }));

  if (filters.stockMode === 'low_stock') {
    articles = articles.filter((a) => a.totalStock <= 3);
  } else if (filters.stockMode === 'single_piece') {
    articles = articles.filter((a) => a.totalStock === 1);
  } else if (filters.stockMode === 'broken_sizes') {
    articles = articles.filter((a) => a.sizes.length <= 2);
  }

  articles.sort((a, b) => b.totalStock - a.totalStock || a.articleNo.localeCompare(b.articleNo));

  const finalSizeMap = new Map();
  const finalColorMap = new Map();
  const finalFitMap = new Map();

  for (const art of articles) {
    for (const sz of art.sizes) {
      const prev = finalSizeMap.get(sz.size) || { size: sz.size, sizeOrder: sz.sizeOrder, stock: 0 };
      prev.stock += sz.stock;
      finalSizeMap.set(sz.size, prev);
    }
    for (const bc of art.barcodes) {
      finalColorMap.set(bc.color, (finalColorMap.get(bc.color) || 0) + bc.stock);
    }
    if (art.fit) {
      finalFitMap.set(art.fit, (finalFitMap.get(art.fit) || 0) + art.totalStock);
    }
  }

  const totalPieces = articles.reduce((sum, a) => sum + a.totalStock, 0);
  const totalValueMrp = articles.reduce(
    (sum, a) => sum + a.barcodes.reduce((s2, b) => s2 + (Number(b.mrp) || 0) * (Number(b.stock) || 0), 0),
    0
  );

  const sizeBreakdown = Array.from(finalSizeMap.values()).sort(
    (a, b) => a.sizeOrder - b.sizeOrder || a.size.localeCompare(b.size)
  );
  const colorBreakdown = Array.from(finalColorMap.entries())
    .map(([color, stock]) => ({ color, stock }))
    .sort((a, b) => b.stock - a.stock);
  const fitBreakdown = Array.from(finalFitMap.entries())
    .map(([fit, stock]) => ({ fit, stock }))
    .sort((a, b) => b.stock - a.stock);

  return {
    filters,
    totalPieces,
    articleCount: articles.length,
    skuCount: articles.reduce((sum, a) => sum + a.barcodes.length, 0),
    totalValueMrp,
    sizeBreakdown,
    colorBreakdown,
    fitBreakdown,
    articles
  };
}

export const MRP_STOCK_PRESETS = [
  { value: 'under 1500', label: 'Under ₹1,500' },
  { value: 'under 2000', label: 'Under ₹2,000' },
  { value: 'under 3000', label: 'Under ₹3,000' },
  { value: 'above 3000', label: '₹3,000 & Above' },
  { value: 'low stock', label: 'Low Stock (≤3 pcs/article)' },
  { value: 'single piece', label: 'Single Piece Only (1 pc)' },
  { value: 'broken sizes', label: 'Broken Sizes (≤2 sizes)' }
];

function itemMatchesDropdownFilters(item, filters, excludeKey = null) {
  if (!item || item.stock <= 0) return false;

  if (excludeKey !== 'category' && filters.category) {
    const cat = (item.itemName || item.subSectionName || '').trim().toUpperCase();
    if (cat !== filters.category.toUpperCase()) return false;
  }
  if (excludeKey !== 'fit' && filters.fit) {
    if ((item.fit || '').toUpperCase() !== filters.fit.toUpperCase()) return false;
  }
  if (excludeKey !== 'size' && filters.size) {
    if (!sizeMatches(item.size, filters.size)) return false;
  }
  if (excludeKey !== 'color' && filters.color) {
    if ((item.color || '').toUpperCase() !== filters.color.toUpperCase()) return false;
  }
  if (excludeKey !== 'fabricPattern' && filters.fabricPattern) {
    const fp = filters.fabricPattern.toUpperCase();
    const matchesFp =
      (item.fabric || '').toUpperCase() === fp ||
      (item.pattern || '').toUpperCase() === fp ||
      (item.wash || '').toUpperCase() === fp;
    if (!matchesFp) return false;
  }
  if (excludeKey !== 'mrpStock' && filters.mrpStock) {
    const m = filters.mrpStock.toLowerCase();
    if (m === 'under 1500' && item.mrp > 1500) return false;
    if (m === 'under 2000' && item.mrp > 2000) return false;
    if (m === 'under 3000' && item.mrp > 3000) return false;
    if (m === 'above 3000' && item.mrp < 3000) return false;
  }
  return true;
}

/**
 * Compute smart cascading dropdown options with live piece counts for all 6 Stock Explorer dropdowns.
 */
export function getCascadingDropdownFacets(rawItems = [], selectedFilters = {}) {
  const items = rawItems
    .map((it) => (it && typeof it.searchBlob === 'string' ? it : normalizeExplorerItem(it)))
    .filter((it) => it && it.stock > 0);

  const countMap = (excludeKey, extractor) => {
    const map = new Map();
    for (const it of items) {
      if (!itemMatchesDropdownFilters(it, selectedFilters, excludeKey)) continue;
      const vals = extractor(it);
      for (const v of vals) {
        if (!v) continue;
        const prev = map.get(v.value) || { value: v.value, label: v.label || v.value, count: 0, order: v.order ?? 999 };
        prev.count += it.stock;
        map.set(v.value, prev);
      }
    }
    return Array.from(map.values());
  };

  const categories = countMap('category', (it) => {
    const c = (it.itemName || it.subSectionName || '').trim();
    return c ? [{ value: c, label: c }] : [];
  }).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));

  const fits = countMap('fit', (it) => (it.fit ? [{ value: it.fit, label: it.fit }] : []))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));

  const sizes = countMap('size', (it) => {
    const sz = formatShortSize(it.size);
    return sz ? [{ value: sz, label: sz, order: it.sizeOrder }] : [];
  }).sort((a, b) => a.order - b.order || a.label.localeCompare(b.label));

  const colors = countMap('color', (it) => (it.color ? [{ value: it.color, label: it.color }] : []))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));

  const fabricPatterns = countMap('fabricPattern', (it) => {
    const seen = new Set();
    const out = [];
    for (const attr of [it.fabric, it.pattern, it.wash]) {
      if (attr && !seen.has(attr.toUpperCase())) {
        seen.add(attr.toUpperCase());
        out.push({ value: attr, label: attr });
      }
    }
    return out;
  }).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));

  const matchingForMrp = items.filter((it) => itemMatchesDropdownFilters(it, selectedFilters, 'mrpStock'));
  const mrpStock = MRP_STOCK_PRESETS.map((preset) => {
    let count = 0;
    if (preset.value === 'under 1500') count = matchingForMrp.filter((i) => i.mrp <= 1500).reduce((s, i) => s + i.stock, 0);
    else if (preset.value === 'under 2000') count = matchingForMrp.filter((i) => i.mrp <= 2000).reduce((s, i) => s + i.stock, 0);
    else if (preset.value === 'under 3000') count = matchingForMrp.filter((i) => i.mrp <= 3000).reduce((s, i) => s + i.stock, 0);
    else if (preset.value === 'above 3000') count = matchingForMrp.filter((i) => i.mrp >= 3000).reduce((s, i) => s + i.stock, 0);
    else count = matchingForMrp.reduce((s, i) => s + i.stock, 0);
    return { ...preset, count };
  }).filter((p) => p.count > 0);

  return { categories, fits, sizes, colors, fabricPatterns, mrpStock };
}

/**
 * Build a natural-language query string from selected dropdown filters so the query bar stays in sync.
 */
export function buildQueryFromDropdownFilters(selectedFilters = {}) {
  const parts = [];
  if (selectedFilters.fit) parts.push(selectedFilters.fit);
  if (selectedFilters.category) parts.push(selectedFilters.category);
  if (selectedFilters.color) parts.push(selectedFilters.color);
  if (selectedFilters.fabricPattern) parts.push(selectedFilters.fabricPattern);
  if (selectedFilters.size) parts.push(`size ${selectedFilters.size}`);
  if (selectedFilters.mrpStock) parts.push(selectedFilters.mrpStock);
  return parts.join(' ').trim();
}

/**
 * Derive ordered size columns across matched articles for the Size-Matrix Table view.
 */
export function buildSizeMatrixColumns(articles = []) {
  const colMap = new Map();
  for (const art of articles) {
    for (const sz of (art.sizes || [])) {
      if (!colMap.has(sz.size)) {
        colMap.set(sz.size, { size: sz.size, sizeOrder: sz.sizeOrder ?? 99, total: 0 });
      }
      colMap.get(sz.size).total += sz.stock || 0;
    }
  }
  return Array.from(colMap.values()).sort(
    (a, b) => a.sizeOrder - b.sizeOrder || a.size.localeCompare(b.size, undefined, { numeric: true })
  );
}

/**
 * Flatten matched articles into individual SKU / Barcode table rows.
 */
export function buildFlatBarcodeRows(articles = [], defaultStoreId = '', storeLabels = {}) {
  const rows = [];
  for (const art of articles) {
    for (const bc of (art.barcodes || [])) {
      const sid = bc.storeId || defaultStoreId;
      rows.push({
        sku: bc.sku || '-',
        articleNo: art.articleNo || '-',
        itemName: art.itemName || 'Apparel',
        fit: art.fit || '',
        color: bc.color || '',
        size: bc.size || 'Std',
        sizeOrder: art.sizes?.find((s) => s.size === bc.size)?.sizeOrder ?? 99,
        fabric: art.fabric || '',
        pattern: art.pattern || '',
        mrp: Number(bc.mrp || art.mrp || 0),
        storeId: sid,
        storeName: bc.storeName || storeLabels[sid] || sid || 'Store',
        stock: Number(bc.stock || 0)
      });
    }
  }
  return rows;
}

function escapeCsvCell(val) {
  const s = String(val ?? '');
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function serializeDelimitedTable(headers = [], rows = [], delimiter = ',') {
  const formatCell = delimiter === '\t'
    ? (v) => String(v ?? '').replace(/[\t\r\n]+/g, ' ')
    : escapeCsvCell;
  const headerLine = headers.map(formatCell).join(delimiter);
  const bodyLines = rows.map((row) => row.map(formatCell).join(delimiter));
  return [headerLine, ...bodyLines].join('\n');
}

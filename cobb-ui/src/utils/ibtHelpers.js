import { PUNDRI_STORE_ID, NIGDHU_STORE_ID, getStoreMeta } from './storeTarget';

function canonBarcode(code) {
  const s = String(code || '').trim().toUpperCase();
  return s ? (s.replace(/^0+/, '') || s) : '';
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Groups matching inventory items across Pundri & Nigdhu by (ArticleNo, Color) and per-size stock counts.
 */
export function searchCrossStoreInventory(queryStr, storeInventories = {}) {
  const rawQ = String(queryStr || '').trim();
  if (!rawQ) return [];

  const qLower = rawQ.toLowerCase();
  const qCanon = canonBarcode(rawQ);
  const articleMap = new Map();

  for (const [storeId, items] of Object.entries(storeInventories || {})) {
    if (!Array.isArray(items)) continue;

    for (const item of items) {
      if (!item || typeof item !== 'object') continue;
      const sku = String(item.SKU || item.sku || item.Barcode || item.barcode || '').trim();
      const vendorEan = String(item.vendorEan || item.VENDOR_EAN || '').trim();
      const article = String(item.ArticleNo || item.articleNo || '').trim();
      const title = String(item.ItemName || item.itemName || item.Description || article || '').trim();
      const color = String(item.Color || item.color || 'Standard').trim();
      const size = String(item.Size || item.size || 'FREE').trim().toUpperCase();
      const category = String(item.ProductType || item.Category || item.sectionName || 'Apparel').trim();
      const mrp = Number(item.MRP || item.mrp || 0);
      const qty = Math.max(0, Number(item.StockQty ?? item.Qty ?? item.ClosingStock ?? item.stock ?? item.InStock ?? 0));

      const matched =
        title.toLowerCase().includes(qLower) ||
        article.toLowerCase().includes(qLower) ||
        color.toLowerCase().includes(qLower) ||
        (sku && (sku.toLowerCase().includes(qLower) || (qCanon && canonBarcode(sku) === qCanon))) ||
        (vendorEan && (vendorEan.toLowerCase().includes(qLower) || (qCanon && canonBarcode(vendorEan) === qCanon)));

      if (!matched) continue;

      const groupKey = `${(article || title).toUpperCase()}__${color.toUpperCase()}`;
      if (!articleMap.has(groupKey)) {
        articleMap.set(groupKey, {
          key: groupKey,
          article: article || title,
          title: title || article || 'Apparel Item',
          color,
          category,
          mrp,
          totalPundri: 0,
          totalNigdhu: 0,
          sizesMap: new Map(),
        });
      }

      const group = articleMap.get(groupKey);
      if (!group.mrp && mrp) group.mrp = mrp;
      if (storeId === PUNDRI_STORE_ID) group.totalPundri += qty;
      if (storeId === NIGDHU_STORE_ID) group.totalNigdhu += qty;

      const sizeEntry = group.sizesMap.get(size) || {
        size,
        barcode: sku,
        vendorEan,
        mrp: mrp || group.mrp || 0,
        pundriQty: 0,
        nigdhuQty: 0,
      };
      if (!sizeEntry.barcode && sku) sizeEntry.barcode = sku;
      if (!sizeEntry.vendorEan && vendorEan) sizeEntry.vendorEan = vendorEan;
      if (!sizeEntry.mrp && mrp) sizeEntry.mrp = mrp;

      if (storeId === PUNDRI_STORE_ID) sizeEntry.pundriQty += qty;
      if (storeId === NIGDHU_STORE_ID) sizeEntry.nigdhuQty += qty;

      group.sizesMap.set(size, sizeEntry);
    }
  }

  return Array.from(articleMap.values())
    .map((g) => ({
      key: g.key,
      article: g.article,
      title: g.title,
      color: g.color,
      category: g.category,
      mrp: g.mrp,
      totalPundri: g.totalPundri,
      totalNigdhu: g.totalNigdhu,
      sizes: Array.from(g.sizesMap.values()).sort((a, b) => a.size.localeCompare(b.size, undefined, { numeric: true })),
    }))
    .filter((g) => g.totalPundri > 0 || g.totalNigdhu > 0)
    .sort((a, b) => (b.totalPundri + b.totalNigdhu) - (a.totalPundri + a.totalNigdhu))
    .slice(0, 40);
}

/**
 * Generates printable HTML for an Inter-Branch Transfer Gate Pass slip.
 */
export function renderIbtGatePassHtml(transfer = {}) {
  const fromMeta = getStoreMeta(transfer.from || PUNDRI_STORE_ID);
  const toMeta = getStoreMeta(transfer.to || NIGDHU_STORE_ID);
  const fromName = transfer.fromName || fromMeta.shortName;
  const toName = transfer.toName || toMeta.shortName;
  const statusLabel = String(transfer.status || 'requested').toUpperCase();
  const createdStr = transfer.date ? new Date(transfer.date).toLocaleString('en-IN') : new Date().toLocaleString('en-IN');

  return `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8" />
        <title>IBT Gate Pass - ${escapeHtml(transfer.id || 'NEW')}</title>
        <style>
          * { box-sizing: border-box; font-family: 'Segoe UI', Arial, sans-serif; }
          body { margin: 0; padding: 14px; color: #111; max-width: 380px; }
          .card { border: 2px solid #111; border-radius: 8px; padding: 12px; }
          .header { text-align: center; border-bottom: 1px dashed #444; padding-bottom: 8px; margin-bottom: 10px; }
          .brand { font-size: 16px; font-weight: 900; letter-spacing: 0.5px; }
          .sub { font-size: 11px; font-weight: 700; color: #444; margin-top: 2px; }
          .pass-pill { display: inline-block; margin-top: 6px; padding: 3px 10px; background: #111; color: #fff; font-weight: 800; font-size: 12px; border-radius: 4px; }
          .route { display: flex; justify-content: space-between; align-items: center; background: #f3f4f6; padding: 8px; border-radius: 6px; margin-bottom: 10px; font-size: 12px; font-weight: 800; }
          table { width: 100%; border-collapse: collapse; font-size: 12px; margin-bottom: 10px; }
          td { padding: 4px 2px; border-bottom: 1px dotted #ccc; vertical-align: top; }
          td.lbl { font-weight: 700; color: #444; width: 34%; }
          td.val { font-weight: 800; text-align: right; }
          .sigs { display: flex; justify-content: space-between; margin-top: 24px; padding-top: 8px; border-top: 1px dashed #444; font-size: 10px; font-weight: 700; }
          .sig-box { width: 46%; text-align: center; padding-top: 18px; border-top: 1px solid #888; }
          @media print { body { padding: 4px; } }
        </style>
      </head>
      <body>
        <div class="card">
          <div class="header">
            <div class="brand">COBB APPARELS • IBT GATE PASS</div>
            <div class="sub">INTER-BRANCH STOCK TRANSFER SLIP</div>
            <div class="pass-pill">${escapeHtml(transfer.id || 'IBT-PASS')} • ${escapeHtml(statusLabel)}</div>
          </div>

          <div class="route">
            <span>FROM: ${escapeHtml(fromName)}</span>
            <span>→</span>
            <span>TO: ${escapeHtml(toName)}</span>
          </div>

          <table>
            <tr><td class="lbl">Article:</td><td class="val">${escapeHtml(transfer.article || '-')}</td></tr>
            ${transfer.title ? `<tr><td class="lbl">Item:</td><td class="val">${escapeHtml(transfer.title)}</td></tr>` : ''}
            ${transfer.barcode ? `<tr><td class="lbl">Barcode:</td><td class="val">${escapeHtml(transfer.barcode)}</td></tr>` : ''}
            <tr><td class="lbl">Size / Color:</td><td class="val">${escapeHtml(transfer.size || 'Any')} • ${escapeHtml(transfer.color || 'Std')}</td></tr>
            <tr><td class="lbl">Quantity:</td><td class="val">${escapeHtml(transfer.qty || 1)} Pcs</td></tr>
            ${transfer.mrp ? `<tr><td class="lbl">MRP:</td><td class="val">₹${Number(transfer.mrp).toLocaleString('en-IN')}</td></tr>` : ''}
            <tr><td class="lbl">Issued:</td><td class="val">${escapeHtml(createdStr)}</td></tr>
            ${transfer.reason ? `<tr><td class="lbl">Note:</td><td class="val">${escapeHtml(transfer.reason)}</td></tr>` : ''}
          </table>

          <div class="sigs">
            <div class="sig-box">Dispatched By</div>
            <div class="sig-box">Received & Checked By</div>
          </div>
        </div>
      </body>
    </html>
  `;
}

export function printIbtGatePass(transfer) {
  if (typeof window === 'undefined') return false;
  const html = renderIbtGatePassHtml(transfer);
  const w = window.open('', '_blank', 'width=440,height=640');
  if (!w) return false;
  w.document.open();
  w.document.write(html);
  w.document.close();
  w.focus();
  setTimeout(() => {
    try { w.print(); } catch {}
  }, 250);
  return true;
}

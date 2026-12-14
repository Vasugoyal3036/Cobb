import { describe, it, expect } from 'vitest';
import { searchCrossStoreInventory, renderIbtGatePassHtml, reconcileReturnedBarcodes } from './ibtHelpers';
import { PUNDRI_STORE_ID, NIGDHU_STORE_ID } from './storeTarget';

describe('ibtHelpers', () => {
  it('groups matching articles across Pundri and Nigdhu with per-size breakdown', () => {
    const pundri = [
      { SKU: 'BC001', ArticleNo: 'FSRE4214', ItemName: 'Formal Shirt', Color: 'Navy', Size: '40', StockQty: 6, MRP: 2499 },
      { SKU: 'BC002', ArticleNo: 'FSRE4214', ItemName: 'Formal Shirt', Color: 'Navy', Size: '42', StockQty: 0, MRP: 2499 },
    ];
    const nigdhu = [
      { SKU: 'BC001', ArticleNo: 'FSRE4214', ItemName: 'Formal Shirt', Color: 'Navy', Size: '40', StockQty: 1, MRP: 2499 },
      { SKU: 'BC002', ArticleNo: 'FSRE4214', ItemName: 'Formal Shirt', Color: 'Navy', Size: '42', StockQty: 5, MRP: 2499 },
    ];

    const grouped = searchCrossStoreInventory('FSRE4214', {
      [PUNDRI_STORE_ID]: pundri,
      [NIGDHU_STORE_ID]: nigdhu,
    });

    expect(grouped).toHaveLength(1);
    expect(grouped[0].totalPundri).toBe(6);
    expect(grouped[0].totalNigdhu).toBe(6);
    expect(grouped[0].sizes).toEqual([
      { size: '40', barcode: 'BC001', vendorEan: '', mrp: 2499, pundriQty: 6, nigdhuQty: 1 },
      { size: '42', barcode: 'BC002', vendorEan: '', mrp: 2499, pundriQty: 0, nigdhuQty: 5 },
    ]);
  });

  it('matches padded/unpadded barcodes and renders printable gate pass HTML safely', () => {
    const html = renderIbtGatePassHtml({
      id: 'IBT-123456',
      article: 'FSRE4214',
      title: 'Formal Shirt',
      barcode: '0080727340',
      size: '40',
      color: 'Navy',
      qty: 3,
      mrp: 2499,
      from: PUNDRI_STORE_ID,
      fromName: 'Cobb Pundri',
      to: NIGDHU_STORE_ID,
      toName: 'Cobb Nigdhu',
      status: 'dispatched',
    });

    expect(html).toContain('IBT-123456');
    expect(html).toContain('DISPATCHED');
    expect(html).toContain('Cobb Pundri');
    expect(html).toContain('Cobb Nigdhu');
    expect(html).toContain('3 Pcs');
  });

  it('reads Firestore CurrentStock field across both branches', () => {
    const grouped = searchCrossStoreInventory('PONF2104', {
      [PUNDRI_STORE_ID]: [
        { SKU: '0028533871', ArticleNo: 'PONF2104', ItemName: 'WOOLEN F/S', Color: 'RED', Size: '44', MRP: 2499, CurrentStock: 3 },
      ],
      [NIGDHU_STORE_ID]: [
        { SKU: '0028533872', ArticleNo: 'PONF2104', ItemName: 'WOOLEN F/S', Color: 'RED', Size: '44', MRP: 2499, CurrentStock: 2 },
      ],
    });
    expect(grouped).toHaveLength(1);
    expect(grouped[0].totalPundri).toBe(3);
    expect(grouped[0].totalNigdhu).toBe(2);
  });

  it('matches brought-back barcodes across single entries and partial Gate Passes', () => {
    const activePasses = [
      {
        id: 'GP-1',
        status: 'dispatched',
        from: PUNDRI_STORE_ID,
        to: NIGDHU_STORE_ID,
        qty: 3,
        totalQty: 3,
        items: [
          { barcode: '0078998803', itemName: 'CASUAL FULL SL', size: '42', color: 'WHITE', qty: 2, mrp: 2699 },
          { barcode: '0080762009', itemName: 'CASUAL FULL SL', size: '42', color: 'WHITE', qty: 1, mrp: 2699 },
        ],
      },
      {
        id: 'IBT-2',
        status: 'active_brought',
        from: PUNDRI_STORE_ID,
        to: NIGDHU_STORE_ID,
        barcode: '0081277808',
        article: 'SHIRTS FULL SL',
        size: '42',
        color: 'WHITE',
        qty: 1,
        mrp: 2999,
      },
    ];

    const res = reconcileReturnedBarcodes(activePasses, ['78998803', '0081277808', '99999999'], {
      nowIso: '2026-12-14T11:00:00.000Z',
    });

    expect(res.matched).toHaveLength(2);
    expect(res.unmatched).toEqual(['99999999']);
    expect(res.updates).toHaveLength(2);

    const gpUpdate = res.updates.find((u) => u.passId === 'GP-1');
    expect(gpUpdate.fullyCleared).toBe(false);
    expect(gpUpdate.remainingQty).toBe(2);
    expect(gpUpdate.payload.status).toBeUndefined();
    expect(gpUpdate.payload.items[0].returnedQty).toBe(1);

    const singleUpdate = res.updates.find((u) => u.passId === 'IBT-2');
    expect(singleUpdate.fullyCleared).toBe(true);
    expect(singleUpdate.payload.status).toBe('received');
  });
});

import { describe, it, expect } from 'vitest';
import {
  normalizeBranchItem,
  computeRebalancingSuggestions,
  findSisterBranchMatches,
  resolveTransferCategory,
  groupTransfersByDirectionAndCategory,
  computeIbtNetBalance,
  buildDirectionChallanText
} from './branchCatalog';

describe('branchCatalog rebalancing & sister-branch matching', () => {
  it('computes bidirectional bring_in and send_out gap suggestions ranked by surplus and MRP', () => {
    const currentItems = [
      normalizeBranchItem({ ArticleNo: 'ART-101', ItemName: 'Linen Shirt', Color: 'WHITE', Size: '40', MRP: 2499, Stock: 0 }),
      normalizeBranchItem({ ArticleNo: 'ART-202', ItemName: 'Formal Trouser', Color: 'NAVY', Size: '32', MRP: 2999, Stock: 4 }),
      normalizeBranchItem({ ArticleNo: 'ART-303', ItemName: 'Polo Tee', Color: 'BLACK', Size: 'L', MRP: 1499, Stock: 1 })
    ];
    const partnerItems = [
      normalizeBranchItem({ ArticleNo: 'ART-101', ItemName: 'Linen Shirt', Color: 'WHITE', Size: '40', MRP: 2499, Stock: 3, SKU: 'BC-101-40' }),
      normalizeBranchItem({ ArticleNo: 'ART-202', ItemName: 'Formal Trouser', Color: 'NAVY', Size: '32', MRP: 2999, Stock: 0, SKU: 'BC-202-32' }),
      normalizeBranchItem({ ArticleNo: 'ART-303', ItemName: 'Polo Tee', Color: 'BLACK', Size: 'L', MRP: 1499, Stock: 1 })
    ];

    const res = computeRebalancingSuggestions(currentItems, partnerItems, { minSurplus: 2 });
    expect(res.bringInCount).toBe(1);
    expect(res.sendOutCount).toBe(1);
    expect(res.suggestions).toHaveLength(2);
    // ART-202 has surplus 4 vs ART-101 surplus 3, so it ranks first
    expect(res.suggestions[0]).toMatchObject({
      direction: 'send_out',
      articleNo: 'ART-202',
      currentQty: 4,
      partnerQty: 0
    });
    expect(res.suggestions[1]).toMatchObject({
      direction: 'bring_in',
      articleNo: 'ART-101',
      barcode: 'BC-101-40',
      currentQty: 0,
      partnerQty: 3
    });
  });

  it('finds sister-branch matches and prioritizes sizes with 0 local stock', () => {
    const stockData = {
      articleNo: 'CFSR-99',
      itemName: 'Slim Casual Shirt',
      colors: [
        {
          color: 'OLIVE',
          sizes: [
            { size: '38', stock: 2 },
            { size: '40', stock: 0 }
          ]
        }
      ]
    };

    const partnerItems = [
      normalizeBranchItem({ ArticleNo: 'CFSR-99', ItemName: 'Slim Casual Shirt', Color: 'OLIVE', Size: '38', Stock: 5, SKU: 'OLV-38' }),
      normalizeBranchItem({ ArticleNo: 'CFSR-99', ItemName: 'Slim Casual Shirt', Color: 'OLIVE', Size: '40', Stock: 2, SKU: 'OLV-40' }),
      normalizeBranchItem({ ArticleNo: 'CFSR-99', ItemName: 'Slim Casual Shirt', Color: 'OLIVE', Size: '42', Stock: 0, SKU: 'OLV-42' }),
      normalizeBranchItem({ ArticleNo: 'OTHER-1', ItemName: 'Other Shirt', Color: 'RED', Size: '40', Stock: 4 })
    ];

    const matches = findSisterBranchMatches(stockData, partnerItems);
    expect(matches).toHaveLength(2);
    // Size 40 has 0 locally so it comes first even though size 38 has more qty at partner
    expect(matches[0]).toMatchObject({ size: '40', qty: 2, localQty: 0, isOutLocally: true, barcode: 'OLV-40' });
    expect(matches[1]).toMatchObject({ size: '38', qty: 5, localQty: 2, isOutLocally: false, barcode: 'OLV-38' });
  });

  it('separates Pundri -> Nigdhu vs Nigdhu -> Pundri and groups by Category -> Style -> Color', () => {
    const transfers = [
      {
        id: 't1',
        sourceStore: 'DEMO_STORE_001',
        targetStore: 'STORE_NIGDHU_002',
        category: 'Shirts',
        itemName: 'Casual Full Sl',
        color: 'White',
        qty: 2,
        mrp: 2499
      },
      {
        id: 't1b',
        sourceStore: 'DEMO_STORE_001',
        targetStore: 'STORE_NIGDHU_002',
        category: 'Shirts',
        itemName: 'CASUAL FULL SL',
        color: 'Navy',
        qty: 1,
        mrp: 2499
      },
      {
        id: 't2',
        sourceStore: 'DEMO_STORE_001',
        targetStore: 'STORE_NIGDHU_002',
        // Legacy transfer without explicit category -> inferred from name
        name: 'Slim Fit Denim Jeans',
        color: 'Blue',
        qty: 1,
        mrp: 3299
      },
      {
        id: 't3',
        sourceStore: 'DEMO_STORE_001',
        targetStore: 'STORE_NIGDHU_002',
        itemName: 'Shirt Full Sl',
        color: 'Black',
        qty: 2,
        mrp: 1999
      },
      {
        id: 't4',
        sourceStore: 'STORE_NIGDHU_002',
        targetStore: 'DEMO_STORE_001',
        category: 'Trousers & Chinos',
        itemName: 'Formal Trouser',
        color: 'Charcoal',
        qty: 2,
        mrp: 2999
      }
    ];

    expect(resolveTransferCategory(transfers[0])).toBe('Shirts');
    expect(resolveTransferCategory(transfers[2])).toBe('Denims & Jeans');

    const grouped = groupTransfersByDirectionAndCategory(transfers, {
      pundriId: 'DEMO_STORE_001',
      nigdhuId: 'STORE_NIGDHU_002'
    });

    expect(grouped.pundri_to_nigdhu.totalQty).toBe(6);
    expect(grouped.pundri_to_nigdhu.totalMrp).toBe(3 * 2499 + 1 * 3299 + 2 * 1999);
    expect(grouped.pundri_to_nigdhu.categories.map((c) => c.category)).toEqual([
      'Shirts',
      'Denims & Jeans'
    ]);

    const shirtsCat = grouped.pundri_to_nigdhu.categories[0];
    expect(shirtsCat.totalQty).toBe(5);
    expect(shirtsCat.subGroups.map((s) => s.name)).toEqual(['Casual Full Sl', 'Shirt Full Sl']);
    expect(shirtsCat.subGroups[0].totalQty).toBe(3);
    expect(shirtsCat.subGroups[0].colors.map((c) => c.color)).toEqual(['White', 'Navy']);
    expect(shirtsCat.subGroups[0].colors[0].totalQty).toBe(2);
    expect(shirtsCat.subGroups[0].colors[1].totalQty).toBe(1);

    expect(grouped.nigdhu_to_pundri.totalQty).toBe(2);
    expect(grouped.nigdhu_to_pundri.totalMrp).toBe(2 * 2999);
    expect(grouped.nigdhu_to_pundri.categories).toHaveLength(1);
    expect(grouped.nigdhu_to_pundri.categories[0].category).toBe('Trousers & Chinos');
    expect(grouped.nigdhu_to_pundri.categories[0].subGroups[0].colors[0].color).toBe('Charcoal');
    expect(grouped.other.totalQty).toBe(0);
  });

  it('computes net balance between Pundri & Nigdhu and formats WhatsApp challan text', () => {
    const transfers = [
      { id: '1', from: 'DEMO_STORE_001', to: 'STORE_NIGDHU_002', category: 'Shirts', itemName: 'Casual Full Sl', color: 'White', qty: 4, mrp: 2000 },
      { id: '2', from: 'STORE_NIGDHU_002', to: 'DEMO_STORE_001', category: 'Shirts', itemName: 'Formal Full Sl', color: 'Blue', qty: 1, mrp: 2500 }
    ];

    const balance = computeIbtNetBalance(transfers);
    expect(balance.pundriToNigdhuQty).toBe(4);
    expect(balance.nigdhuToPundriQty).toBe(1);
    expect(balance.netQty).toBe(3);
    expect(balance.netMrp).toBe(8000 - 2500);
    expect(balance.summaryLabel).toBe('Nigdhu holds +3 pcs from Pundri');

    const grouped = groupTransfersByDirectionAndCategory(transfers);
    const challan = buildDirectionChallanText(grouped.pundri_to_nigdhu);
    expect(challan).toContain('COBB INTER-BRANCH CHALLAN');
    expect(challan).toContain('Pundri → Nigdhu');
    expect(challan).toContain('Casual Full Sl — 4 pcs (White: 4)');
  });
});

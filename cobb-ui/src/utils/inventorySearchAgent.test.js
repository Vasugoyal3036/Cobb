import { describe, it, expect } from 'vitest';
import {
  parseInventoryQuery,
  mergeBranchInventoryItems,
  runInventoryAgentSearch,
  mergeAiParsedQuery
} from './inventorySearchAgent';
import { PUNDRI_STORE_ID, NIGDHU_STORE_ID } from './storeTarget';

const pundriRaw = [
  { SKU: '8901001', ArticleNo: 'CSH-101', ItemName: 'Formal Cotton Shirt', ProductType: 'Shirts', Color: 'Black', Size: '40', MRP: 1299, CurrentStock: 3 },
  { SKU: '8901002', ArticleNo: 'CSH-101', ItemName: 'Formal Cotton Shirt', ProductType: 'Shirts', Color: 'Black', Size: '42', MRP: 1299, CurrentStock: 1 },
  { SKU: '8901003', ArticleNo: 'CSH-102', ItemName: 'Formal Cotton Shirt', ProductType: 'Shirts', Color: 'Black', Size: '40', MRP: 1999, CurrentStock: 2 },
  { SKU: '8902001', ArticleNo: 'DNM-201', ItemName: 'Slim Fit Denim Jeans', ProductType: 'Denims', Color: 'Blue', Size: '32', MRP: 2499, CurrentStock: 4 },
  { SKU: '8902002', ArticleNo: 'DNM-202', ItemName: 'Regular Fit Denim Jeans', ProductType: 'Denims', Color: 'Dark Blue', Size: '34', MRP: 2299, CurrentStock: 2 },
  { SKU: '8903001', ArticleNo: 'PL-301', ItemName: 'Polo T-Shirt', ProductType: 'T-Shirts', Color: 'White', Size: 'L', MRP: 999, CurrentStock: 5 }
];

const nigdhuRaw = [
  { SKU: '8909001', ArticleNo: 'DNM-202', ItemName: 'Regular Fit Denim Jeans', ProductType: 'Denims', Color: 'Dark Blue', Size: '32', MRP: 2299, CurrentStock: 2 },
  { SKU: '8909002', ArticleNo: 'BLZ-401', ItemName: 'Party Wear Blazer', ProductType: 'Blazers', Color: 'Black', Size: '40', MRP: 5999, CurrentStock: 1 }
];

const branchMap = {
  [PUNDRI_STORE_ID]: mergeBranchInventoryItems(pundriRaw, [], PUNDRI_STORE_ID),
  [NIGDHU_STORE_ID]: mergeBranchInventoryItems(nigdhuRaw, [], NIGDHU_STORE_ID)
};

describe('inventorySearchAgent', () => {
  it('parses natural-language color, category, size, and maxPrice', () => {
    const parsed = parseInventoryQuery('black formal shirt size 40 under 1500', { defaultBranchId: PUNDRI_STORE_ID });
    expect(parsed.branches).toEqual([PUNDRI_STORE_ID]);
    expect(parsed.colors).toContain('black');
    expect(parsed.categories.map((c) => c.key)).toContain('shirt');
    expect(parsed.sizes).toEqual(['40']);
    expect(parsed.maxPrice).toBe(1500);
    expect(parsed.intent).toBe('lookup');

    const res = runInventoryAgentSearch(parsed, branchMap);
    expect(res.rows).toHaveLength(1);
    expect(res.rows[0].barcode).toBe('8901001');
  });

  it('does not confuse shirt and t-shirt', () => {
    const shirtRes = runInventoryAgentSearch(parseInventoryQuery('shirt'), branchMap);
    expect(shirtRes.rows.every((r) => r.articleNo.startsWith('CSH'))).toBe(true);

    const teeRes = runInventoryAgentSearch(parseInventoryQuery('white polo tshirt size L'), branchMap);
    expect(teeRes.rows).toHaveLength(1);
    expect(teeRes.rows[0].barcode).toBe('8903001');
  });

  it('finds stockout / missing sizes for an article category', () => {
    const parsed = parseInventoryQuery('which denim articles are out of size 32');
    expect(parsed.intent).toBe('stockout');
    expect(parsed.sizes).toEqual(['32']);

    const res = runInventoryAgentSearch(parsed, branchMap);
    expect(res.rows).toHaveLength(1);
    expect(res.rows[0].articleNo).toBe('DNM-202');
    expect(res.rows[0].qty).toBe(0);
    expect(res.rows[0].status).toBe('OUT_OF_STOCK');
  });

  it('defaults to active store and switches branch only when explicitly named', () => {
    const defaultRes = runInventoryAgentSearch(
      parseInventoryQuery('black blazer', { defaultBranchId: PUNDRI_STORE_ID }),
      branchMap
    );
    expect(defaultRes.rows).toHaveLength(0);

    const nigdhuRes = runInventoryAgentSearch(
      parseInventoryQuery('black blazer in nigdhu', { defaultBranchId: PUNDRI_STORE_ID }),
      branchMap
    );
    expect(nigdhuRes.rows).toHaveLength(1);
    expect(nigdhuRes.rows[0].branchId).toBe(NIGDHU_STORE_ID);
  });

  it('handles low stock queries and price k-suffixes', () => {
    const parsed = parseInventoryQuery('low stock shirts under 1.5k');
    expect(parsed.intent).toBe('low_stock');
    expect(parsed.maxPrice).toBe(1500);

    const res = runInventoryAgentSearch(parsed, branchMap);
    expect(res.rows).toHaveLength(1);
    expect(res.rows[0].barcode).toBe('8901002');
  });

  it('preserves explicit branch mention when merging AI parsed output', () => {
    const merged = mergeAiParsedQuery(
      'check blue jeans size 32 in nigdhu',
      { intent: 'lookup', branches: [PUNDRI_STORE_ID], colors: ['blue'], categories: ['denim'], sizes: ['32'] },
      PUNDRI_STORE_ID
    );
    expect(merged.branches).toEqual([NIGDHU_STORE_ID]);
    expect(merged.engine).toBe('gemini');
  });

  it('deduplicates barcode preferring live inventory over overflow master', () => {
    const merged = mergeBranchInventoryItems(
      [{ SKU: '008901001', ArticleNo: 'A1', ItemName: 'Live', MRP: 1000, CurrentStock: 5 }],
      [{ SKU: '8901001', ArticleNo: 'A1', ItemName: 'Stale', MRP: 1000, CurrentStock: 1 }],
      PUNDRI_STORE_ID
    );
    expect(merged).toHaveLength(1);
    expect(merged[0].itemName).toBe('Live');
    expect(merged[0].qty).toBe(5);
  });
});

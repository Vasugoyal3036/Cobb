import { describe, it, expect } from 'vitest';
import {
  parseStockQuery,
  runStockQuery,
  getCascadingDropdownFacets,
  buildQueryFromDropdownFilters,
  buildSizeMatrixColumns,
  buildFlatBarcodeRows,
  serializeDelimitedTable
} from './stockExplorerEngine';

const SAMPLE_INVENTORY = [
  {
    SKU: '0080757681',
    ArticleNo: 'FJME15518',
    ItemName: 'DENIM',
    ProductType: 'MENSWEAR',
    subSectionName: 'DENIM',
    Color: 'BLUE',
    Size: '30 (76 CM.)',
    sizeOrder: 3,
    MRP: 4599,
    CurrentStock: 2,
    Fit: 'STRAIGHT FIT',
    Fabric: 'DOBBY LYCRA',
    Pattern: 'PLAIN'
  },
  {
    SKU: '0080757777',
    ArticleNo: 'FJME15518',
    ItemName: 'DENIM',
    ProductType: 'MENSWEAR',
    subSectionName: 'DENIM',
    Color: 'BLUE',
    Size: '32 (81 CM.)',
    sizeOrder: 4,
    MRP: 4599,
    CurrentStock: 3,
    Fit: 'STRAIGHT FIT',
    Fabric: 'DOBBY LYCRA',
    Pattern: 'PLAIN'
  },
  {
    SKU: '0079808938',
    ArticleNo: 'FJAAA40002',
    ItemName: 'DENIM',
    ProductType: 'MENSWEAR',
    subSectionName: 'DENIM',
    Color: 'LIGHT BLUE',
    Size: '34 (87 CM.)',
    sizeOrder: 5,
    MRP: 4299,
    CurrentStock: 1,
    Fit: 'SLIM FIT',
    Fabric: 'COTTON',
    Pattern: 'BASIC'
  },
  {
    SKU: '0081315805',
    ArticleNo: 'FSSD6285',
    ItemName: 'SHIRTS FULL SL',
    ProductType: 'MENSWEAR',
    subSectionName: 'SHIRTS FULL SL',
    Color: 'NAVY',
    Size: '42 (1.07 MTR.)',
    sizeOrder: 9,
    MRP: 2699,
    CurrentStock: 4,
    Fit: 'SMART FIT',
    Fabric: '40X40 COTTON',
    Pattern: 'CHECKS'
  }
];

describe('stockExplorerEngine', () => {
  it('parses natural-language query "how much straight fit jeans do we have"', () => {
    const f = parseStockQuery('how much straight fit jeans do we have');
    expect(f.fits).toContain('STRAIGHT FIT');
    expect(f.categoryTokens).toContain('DENIM');
  });

  it('answers "how much straight fit jeans do we have" accurately with sizes & barcodes', () => {
    const res = runStockQuery(SAMPLE_INVENTORY, 'how much straight fit jeans do we have');
    expect(res.totalPieces).toBe(5);
    expect(res.articleCount).toBe(1);
    expect(res.articles[0].articleNo).toBe('FJME15518');
    expect(res.articles[0].barcodes.map(b => b.sku)).toEqual(['0080757681', '0080757777']);
    expect(res.sizeBreakdown.map(s => `${s.size}:${s.stock}`)).toEqual(['30:2', '32:3']);
  });

  it('filters by size, color, MRP ceiling, and pattern', () => {
    const res = runStockQuery(SAMPLE_INVENTORY, 'navy checked shirts under 3000 size 42');
    expect(res.totalPieces).toBe(4);
    expect(res.articles[0].articleNo).toBe('FSSD6285');
  });

  it('filters single piece / broken sizes cleanly', () => {
    const res = runStockQuery(SAMPLE_INVENTORY, 'single piece jeans');
    expect(res.totalPieces).toBe(1);
    expect(res.articles[0].articleNo).toBe('FJAAA40002');
    expect(res.sizeBreakdown).toEqual([{ size: '34', sizeOrder: 5, stock: 1 }]);
  });

  it('computes cascading dropdown facets with live piece counts', () => {
    const facets = getCascadingDropdownFacets(SAMPLE_INVENTORY, { category: 'DENIM' });
    expect(facets.fits.map(f => `${f.value}:${f.count}`)).toEqual(['STRAIGHT FIT:5', 'SLIM FIT:1']);
    expect(facets.sizes.map(s => s.value)).toEqual(['30', '32', '34']);
    expect(facets.colors.map(c => c.value)).toEqual(['BLUE', 'LIGHT BLUE']);
  });

  it('builds synced query string from dropdown filters and ignores yarn counts like 30 X 30', () => {
    const q = buildQueryFromDropdownFilters({
      category: 'DENIM',
      fit: 'STRAIGHT FIT',
      size: '32',
      color: 'BLUE'
    });
    expect(q).toBe('STRAIGHT FIT DENIM BLUE size 32');
    const parsed = parseStockQuery('30 X 30 COTTON');
    expect(parsed.sizes).toEqual([]);
    expect(parsed.fabricsPatterns).toContain('COTTON');
  });

  it('builds size-matrix columns, flat barcode rows, and CSV output accurately', () => {
    const res = runStockQuery(SAMPLE_INVENTORY, 'jeans');
    const cols = buildSizeMatrixColumns(res.articles);
    expect(cols.map(c => `${c.size}:${c.total}`)).toEqual(['30:2', '32:3', '34:1']);

    const flat = buildFlatBarcodeRows(res.articles, 'STORE_NIGDHU_002', { STORE_NIGDHU_002: 'Cobb Nigdhu' });
    expect(flat.length).toBe(3);
    expect(flat[0].storeName).toBe('Cobb Nigdhu');

    const csv = serializeDelimitedTable(['Article', 'MRP'], [['FJME15518', 4599]]);
    expect(csv).toBe('Article,MRP\nFJME15518,4599');
  });
});
